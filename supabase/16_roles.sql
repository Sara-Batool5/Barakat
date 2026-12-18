-- =====================================================================
-- Step 14, part 1 of 2: adds the new "Restaurant" account type ('venue' inside the database)
-- and the "Individual" donor type.
--
-- RUN THIS FILE ALONE, FIRST. Then run 17_connect.sql in a separate run.
-- (Postgres only lets a new list value be used after the run that adds it has finished.)
-- Safe to run more than once.
--
-- Names: on screen the old account is now called "Donor" and the new one "Restaurant".
-- Inside the database the old one keeps its old name 'restaurant' so nothing existing breaks,
-- and the new one is called 'venue'.
-- =====================================================================
alter type public.user_role add value if not exists 'venue';
alter type public.venue_type add value if not exists 'individual';
