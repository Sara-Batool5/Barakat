-- =====================================================================
-- Step 14, part 2 of 2: connect your data, surplus proposals, and the new Restaurant demo account.
-- Run AFTER 16_roles.sql has finished. Safe to run more than once.
--
-- 1. The new 'venue' account (shown as "Restaurant") can sign up, create its profile and submit photo batches too.
-- 2. data_connections: one row per restaurant (closing time, smallest donation, API key fingerprint).
-- 3. inventory_snapshots: every data upload or feed the agent has looked at.
-- 4. surplus_proposals: what the agent found, for a staff member to check and approve or decline.
-- 5. A demo account: venue.demo@barakat.test (password BarakatDemo#2026), linked to Skyline Grand Hotel.
-- 6. "Clear my test batches" (demo controls) also clears the proposals and uploads made while testing.
-- =====================================================================

-- 1. the new account type may sign up and submit
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  requested text := coalesce(new.raw_user_meta_data ->> 'role', 'volunteer');
begin
  insert into public.profiles (id, role, full_name, locale)
  values (
    new.id,
    case when requested in ('restaurant', 'venue', 'volunteer', 'fridge_host')
         then requested::public.user_role else 'volunteer'::public.user_role end,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    case when new.raw_user_meta_data ->> 'locale' = 'ar' then 'ar' else 'en' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles for insert to authenticated
  with check (id = auth.uid() and role in ('restaurant', 'venue', 'volunteer', 'fridge_host'));

drop policy if exists "items_insert_own" on public.batch_items;
create policy "items_insert_own" on public.batch_items for insert to authenticated
  with check (public.can_see_batch(batch_id) and public.current_app_role() in ('restaurant', 'venue', 'coordinator'));

create or replace function public.submit_surplus_batch(
  p_batch_id         uuid,
  p_prepared_at      timestamptz,
  p_storage          public.storage_type,
  p_temp             numeric,
  p_pickup_minutes   integer,
  p_notes            text,
  p_photo_path       text,
  p_items            jsonb,
  p_analysis_id      uuid default null,
  p_review_requested boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me        uuid := auth.uid();
  rid       uuid := public.my_restaurant_id();
  rules     jsonb;
  item      jsonb;
  cat       text;
  n         integer;
  total     integer := 0;
  item_alg  text[];
  all_alg   text[] := '{}';
  va        public.vision_analyses%rowtype;
  conf      numeric(3, 2) := null;
begin
  if me is null then
    raise exception 'You must be signed in.' using errcode = '28000';
  end if;
  if rid is null or public.current_app_role() not in ('restaurant', 'venue') then
    raise exception 'Only a donor or restaurant account with a venue record can submit surplus.' using errcode = '42501';
  end if;

  n := coalesce(jsonb_array_length(p_items), 0);
  if n < 1 or n > 8 then
    raise exception 'Between 1 and 8 items are required.';
  end if;
  if p_pickup_minutes is null or p_pickup_minutes < 30 or p_pickup_minutes > 720 then
    raise exception 'The pickup window must be between 30 and 720 minutes.';
  end if;
  if p_temp is not null and (p_temp < -30 or p_temp > 80) then
    raise exception 'The temperature is out of range.';
  end if;
  if p_prepared_at is not null and (p_prepared_at > now() + interval '5 minutes' or p_prepared_at < now() - interval '3 days') then
    raise exception 'The preparation time is out of range.';
  end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> me::text then
    raise exception 'The photo must be stored in your own folder.';
  end if;

  select value into rules from public.app_config where key = 'safety_rules';
  if rules is null then
    raise exception 'The safety rules are missing. Run the seed files first.';
  end if;

  if p_analysis_id is not null then
    select * into va from public.vision_analyses
    where id = p_analysis_id and user_id = me and used_in_batch is null;
    if found then
      conf := va.confidence;
    end if;
  end if;

  insert into public.batches (
    id, restaurant_id, status, submitted_at, prepared_at, stored_temp_c, storage,
    est_portions, confidence, photo_path, notes, pickup_from, pickup_until, review_requested, is_sample
  ) values (
    p_batch_id, rid, 'draft', now(), p_prepared_at, p_temp, p_storage,
    0, conf, p_photo_path, nullif(left(coalesce(p_notes, ''), 500), ''), now(),
    now() + make_interval(mins => p_pickup_minutes), coalesce(p_review_requested, false), false
  );

  for item in select * from jsonb_array_elements(p_items) loop
    cat := item ->> 'category';
    if (rules -> 'categories' -> cat) is null then
      raise exception 'Unknown food category: %', coalesce(cat, '(none)');
    end if;
    if coalesce((item ->> 'portions')::integer, 0) < 1 or (item ->> 'portions')::integer > 500 then
      raise exception 'Portions must be between 1 and 500.';
    end if;
    if length(coalesce(trim(item ->> 'name'), '')) < 1 then
      raise exception 'Each item needs a name.';
    end if;

    select coalesce(array_agg(x), '{}') into item_alg
    from jsonb_array_elements_text(coalesce(item -> 'allergens', '[]'::jsonb)) as x;

    insert into public.batch_items (batch_id, name, category, portions, storage, allergens, is_sample)
    values (
      p_batch_id, left(trim(item ->> 'name'), 120), cat, (item ->> 'portions')::integer,
      (rules -> 'categories' -> cat ->> 'storage')::public.storage_type, item_alg, false
    );

    total := total + (item ->> 'portions')::integer;
    all_alg := all_alg || item_alg;
  end loop;

  update public.batches
  set est_portions = total,
      allergens = (select coalesce(array_agg(distinct a), '{}') from unnest(all_alg) as a)
  where id = p_batch_id;

  insert into public.agent_events (batch_id, event_type, actor, tone, title, detail, payload, created_at, is_sample)
  values (
    p_batch_id, 'photo_received', 'restaurant', 'neutral', 'Surplus submitted',
    total::text || ' portions submitted by the restaurant', jsonb_build_object('portions', total), now(), false
  );

  if va.id is not null then
    update public.vision_analyses set used_in_batch = p_batch_id where id = va.id;
    insert into public.agent_events (batch_id, event_type, actor, tone, title, detail, payload, created_at, is_sample)
    values (
      p_batch_id, 'vision_read', 'agent',
      case when coalesce(conf, 0) >= 0.75 then 'green' else 'amber' end,
      'Items identified',
      'The photo was read by ' || va.model || ' with ' || round(coalesce(conf, 0) * 100)::text || '% confidence, then confirmed by the restaurant',
      jsonb_build_object('analysis_id', va.id, 'model', va.model, 'confidence', conf, 'photo_quality', va.result ->> 'photoQuality'),
      clock_timestamp(), false
    );
  end if;

  return p_batch_id;
end $$;

-- 2. one connection record per restaurant
create table if not exists public.data_connections (
  restaurant_id      uuid primary key references public.restaurants (id) on delete cascade,
  closes_at          time not null default '23:00',
  min_portions       integer not null default 5 check (min_portions >= 1),
  api_key_hash       text,
  api_key_prefix     text,
  api_key_created_at timestamptz,
  last_sync_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 3. everything the agent has been shown
create table if not exists public.inventory_snapshots (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  source        text not null check (source in ('csv', 'api', 'demo')),
  item_count    integer not null default 0,
  items         jsonb not null default '[]',
  created_at    timestamptz not null default now(),
  is_sample     boolean not null default false
);
create index if not exists idx_snapshots_restaurant on public.inventory_snapshots (restaurant_id, created_at desc);

-- 4. what the agent found and a person must check
create table if not exists public.surplus_proposals (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  snapshot_id   uuid references public.inventory_snapshots (id) on delete set null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'expired')),
  source        text not null default 'csv',
  items         jsonb not null default '[]',
  skipped       jsonb not null default '[]',
  total_portions integer not null default 0,
  safe_until    timestamptz,
  options       jsonb not null default '{}',
  decided_by    uuid references auth.users (id) on delete set null,
  decided_at    timestamptz,
  decision_note text,
  batch_id      uuid references public.batches (id) on delete set null,
  created_at    timestamptz not null default now(),
  is_sample     boolean not null default false
);
create index if not exists idx_proposals_restaurant on public.surplus_proposals (restaurant_id, status, created_at desc);

alter table public.data_connections enable row level security;
alter table public.inventory_snapshots enable row level security;
alter table public.surplus_proposals enable row level security;

-- Restaurants see their own records and coordinators see all. Only the server writes (it uses the service key).
drop policy if exists "connections_read" on public.data_connections;
create policy "connections_read" on public.data_connections for select to authenticated
  using (restaurant_id = public.my_restaurant_id() or public.is_coordinator());
drop policy if exists "snapshots_read" on public.inventory_snapshots;
create policy "snapshots_read" on public.inventory_snapshots for select to authenticated
  using (restaurant_id = public.my_restaurant_id() or public.is_coordinator());
drop policy if exists "proposals_read" on public.surplus_proposals;
create policy "proposals_read" on public.surplus_proposals for select to authenticated
  using (restaurant_id = public.my_restaurant_id() or public.is_coordinator());

-- 5. the demo account for the new Restaurant role (same password as the others)
do $$
declare
  uid uuid;
  em  text := 'venue.demo@barakat.test';
begin
  select id into uid from auth.users where email = em;
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
      crypt('BarakatDemo#2026', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'Demo Restaurant (hotel)', 'role', 'venue'),
      now(), now(), '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), uid, uid::text,
      jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true),
      'email', now(), now(), now()
    );
  end if;
end $$;

insert into public.profiles (id, role, full_name, restaurant_id)
select u.id, 'venue', 'Demo Restaurant (hotel)', public._i('restaurant', '10')
from auth.users u where u.email = 'venue.demo@barakat.test'
on conflict (id) do update set role = excluded.role, full_name = excluded.full_name, restaurant_id = excluded.restaurant_id;

update public.restaurants
set owner_user_id = (select id from auth.users where email = 'venue.demo@barakat.test')
where id = public._i('restaurant', '10');

-- 6. "Clear my test batches" (demo controls) now also clears the proposals and uploads made while testing
create or replace function public.reset_demo_tests() returns text
language plpgsql security definer set search_path = public as $$
declare
  enabled   boolean := coalesce((select (value ->> 'enabled')::boolean from public.app_config where key = 'demo_mode'), false);
  n_batches integer;
begin
  if not enabled then
    raise exception 'Demo mode is switched off.';
  end if;

  select count(*) into n_batches from public.batches where is_sample = false;

  delete from public.surplus_proposals where is_sample = false;
  delete from public.inventory_snapshots where is_sample = false;
  delete from public.batches where is_sample = false;              -- items, jobs, events, checks and impact go with them
  delete from public.fridge_stock_log where is_sample = false;
  delete from public.vision_analyses;

  update public.fridges f
  set reserved_portions = 0,
      current_stock = coalesce((
        select greatest(0, least(f.capacity_portions, sum(l.delta_portions)))::integer
        from public.fridge_stock_log l where l.fridge_id = f.id
      ), 0)
  where f.is_sample;

  update public.restaurants r
  set esg_points = coalesce((select sum(i.esg_points)::integer from public.impact_logs i where i.restaurant_id = r.id), 0)
  where r.is_sample;

  update public.volunteers v
  set status = case
        when exists (select 1 from public.jobs j where j.volunteer_id = v.id and j.status in ('offered', 'accepted', 'picked_up'))
          then 'busy'::public.volunteer_status
        else 'available'::public.volunteer_status end
  where v.is_sample and v.status <> 'offline';

  -- volunteers played by a demo account must be free to receive offers
  update public.volunteers set status = 'available' where is_sample and user_id is not null;

  return 'Removed ' || n_batches::text || ' test batches and reset fridge stock, reservations, points and volunteers.';
end $$;
