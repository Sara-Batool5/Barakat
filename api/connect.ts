/**
 * POST /api/connect
 *
 * Lets a restaurant (the "venue" account) connect its kitchen data to the agent. The agent works out which food is
 * likely to be left over, checks it can still be rescued safely, and writes a proposal. A member of staff checks
 * the proposal and approves or declines it. Nothing is donated without that approval.
 *
 * Signed-in restaurant account (Authorization: Bearer <token>):
 *   { action: "settings",  closesAt: "23:00", minPortions: 5 }
 *   { action: "create_key" }                                  a key for a point-of-sale or kitchen system (shown once)
 *   { action: "analyze",   items: [ ... ] }                   rows from an uploaded CSV
 *   { action: "demo_feed" }                                   simulated kitchen data, for demonstrations
 *   { action: "decide",    proposalId, decision: "approve" | "decline", ... }
 * A kitchen or point-of-sale system (header x-api-key: brk_...):
 *   { items: [ ... ] }                                        pushes an inventory snapshot
 *
 * Self-contained (no imports), like the other functions.
 */
type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status(code: number): Res; json(body: unknown): void; setHeader(name: string, value: string): void };
type Db = { get(path: string): Promise<any[]>; post(table: string, body: unknown): Promise<any[]>; patch(path: string, body: unknown): Promise<any[]> };

export class DbError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function sbHeaders(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json", ...extra };
}
function httpDb(url: string, key: string): Db {
  const call = async (path: string, init: RequestInit) => {
    const r = await fetch(`${url}/rest/v1/${path}`, init);
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      json = null;
    }
    if (!r.ok) throw new DbError(r.status, String(json?.message ?? `HTTP ${r.status}`));
    return Array.isArray(json) ? json : [];
  };
  return {
    get: (path) => call(path, { headers: sbHeaders(key) }),
    post: (table, body) => call(table, { method: "POST", headers: sbHeaders(key, { Prefer: "return=representation" }), body: JSON.stringify(body) }),
    patch: (path, body) => call(path, { method: "PATCH", headers: sbHeaders(key, { Prefer: "return=representation" }), body: JSON.stringify(body) }),
  };
}
function fail(res: Res, status: number, code: string, message: string) {
  res.status(status).json({ ok: false, code, message });
}

// ================================================================ reading the data
const HOUR = 3600_000;
const MIN_LEAD_MIN = 90; // a rescue needs at least this much safe time left
const RESERVE = 1.1; // keep 10% back for sales we cannot predict
const MAX_ROWS = 300;
const DUBAI_OFFSET_H = 4;

export type NormItem = {
  name: string;
  prepared: number | null;
  sold: number | null;
  remaining: number | null;
  preparedAtMs: number | null;
  rate: number | null;
  category: string | null;
  storage: string | null;
  shelfLife: number | null;
};

const ALIASES: Record<string, string[]> = {
  name: ["name", "item", "itemname", "product", "dish", "description"],
  prepared: ["prepared", "quantityprepared", "qtyprepared", "produced", "made", "portionsprepared", "batchsize"],
  sold: ["sold", "quantitysold", "qtysold", "served", "portionssold", "consumed"],
  remaining: ["remaining", "left", "instock", "stock", "onhand", "quantityremaining", "qtyleft", "leftover", "available"],
  preparedAt: ["preparedat", "cookedat", "madeat", "preptime", "producedat", "timeprepared", "time"],
  rate: ["expectedperhour", "demandperhour", "salesperhour", "rate", "forecastperhour", "perhour"],
  category: ["category", "type"],
  storage: ["storage", "holding"],
  shelfLife: ["shelflifehours", "shelflife", "holdhours", "maxhours"],
};
const keyOf = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Today's date in Dubai, as year, month, day, hour. */
function dubaiParts(ms: number) {
  const d = new Date(ms + DUBAI_OFFSET_H * HOUR);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours() };
}

/** "HH:MM" means that time today in Dubai (or yesterday, if that would be in the future). An ISO date is used as is. */
export function parseTime(v: unknown, nowMs: number): number | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const hm = v.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hm) {
    const hh = Number(hm[1]);
    const mm = Number(hm[2]);
    if (hh > 23 || mm > 59) return null;
    const p = dubaiParts(nowMs);
    let ms = Date.UTC(p.y, p.m, p.d, hh - DUBAI_OFFSET_H, mm);
    if (ms > nowMs + 10 * 60000) ms -= 24 * HOUR;
    return ms;
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.min(100000, Math.max(0, n));
};

export type RowProblem = { row: number; code: "no_name" };

export function normalizeRows(rows: Record<string, unknown>[], nowMs: number): { items: NormItem[]; problems: RowProblem[] } {
  const items: NormItem[] = [];
  const problems: RowProblem[] = [];
  rows.slice(0, MAX_ROWS).forEach((row, i) => {
    const byKey: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row ?? {})) byKey[keyOf(k)] = v;
    const pick = (field: string): unknown => {
      for (const a of ALIASES[field]) if (byKey[a] !== undefined && byKey[a] !== "") return byKey[a];
      return undefined;
    };
    const name = String(pick("name") ?? "").trim().slice(0, 120);
    if (!name) {
      problems.push({ row: i + 1, code: "no_name" });
      return;
    }
    const cat = String(pick("category") ?? "").trim().toLowerCase().replace(/\s+/g, "_");
    const sto = String(pick("storage") ?? "").trim().toLowerCase();
    items.push({
      name,
      prepared: num(pick("prepared")),
      sold: num(pick("sold")),
      remaining: num(pick("remaining")),
      preparedAtMs: parseTime(pick("preparedAt"), nowMs),
      rate: num(pick("rate")),
      category: cat || null,
      storage: sto === "chilled" || sto === "ambient" ? sto : null,
      shelfLife: num(pick("shelfLife")),
    });
  });
  return { items, problems };
}

// ================================================================ naming the food
const KEYWORDS: [string, RegExp][] = [
  ["plate_leftovers", /(leftover|left over|returned|half[- ]eaten|plate waste|customer plate|from plates)/],
  ["raw_meat_fish", /(\braw\b|uncooked|نيء)/],
  ["packaged_chilled", /((sealed|packaged|packed|boxed)\b.*(yog(h)?urt|sandwich|salad|wrap|dessert|pudding|milk|cheese|hummus))|((yog(h)?urt|sandwich|salad|wrap|dessert|hummus).*(sealed|packaged|packed|\bcups?\b|\btubs?\b|\bpots?\b))/],
  ["beverages_sealed", /(bottled|\bbottles?\b|soda|juice box|water bottle|sealed drink|soft drink|\bcola\b|\bwater\b)/],
  ["packaged_sealed", /(packaged|sealed|canned|\bchips\b|crisps|biscuit|cracker|snack bar|granola|cereal|chocolate bar)/],
  ["dairy_desserts", /(pudding|cheesecake|tiramisu|kunafa|knafeh|muhallab|umm ali|um ali|custard|mousse|panna cotta|ice cream|trifle|dessert|مهلبية|كنافة|أم علي|حلوى)/],
  ["sandwiches_salads", /(sandwich|\bwrap\b|salad|tabbouleh|tabouleh|fattoush|coleslaw|\bsub\b|panini|burger|سلطة|ساندويتش|فتوش|تبولة)/],
  ["bakery_ambient", /(bread|\brolls?\b|croissant|\bbuns?\b|muffin|cookie|baguette|\bpita\b|khubz|pastry|pastries|donut|doughnut|scone|brioche|danish|\bloaf\b|manakish|خبز|معجنات|كرواسون)/],
  ["produce_whole", /(\bapples?\b|banana|\boranges?\b|whole fruit|fruit basket|grapes|melon)/],
  ["cooked_chilled", /(biryani|\brice\b|pilau|pilaf|machboos|curry|stew|kebab|kabab|taouk|tawook|shish|grill|chicken|lamb|beef|mutton|fish|prawn|shrimp|pasta|lasagn|noodle|soup|\bdal\b|lentil|falafel|samosa|hummus|mutabal|moutabal|baba|ouzi|harees|mandi|kabsa|stir[- ]fry|roast|tagine|fries|vegetables?|beans|برياني|ارز|أرز|دجاج|لحم|سمك|كبسة|مندي|شوربة|مكرونة)/],
];
export function classifyName(name: string): string | null {
  const n = name.toLowerCase();
  for (const [cat, re] of KEYWORDS) if (re.test(n)) return cat;
  return null;
}

const GEMINI_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-lite-latest"];

/** Asks Gemini to label item names the keywords did not recognise. Returns what it could label; never throws. */
export async function classifyWithGemini(names: string[], apiKey: string, categories: string[], fetchFn: typeof fetch = fetch): Promise<Record<string, string>> {
  if (names.length === 0 || !apiKey) return {};
  const prompt =
    "You label menu items for a food-rescue system in Dubai. For each item name choose exactly one category.\n" +
    "cooked_chilled = cooked dishes, rice, meat, curries, soups; sandwiches_salads = sandwiches, wraps, salads; dairy_desserts = puddings, cheesecakes, cream desserts; " +
    "bakery_ambient = bread, pastries, cookies; packaged_sealed = factory-sealed dry packs; beverages_sealed = sealed drinks; produce_whole = whole fruit and vegetables; " +
    "packaged_chilled = factory-sealed chilled packs; raw_meat_fish = raw or uncooked meat or fish; plate_leftovers = food returned from customers' plates; unlabelled_unknown = you cannot tell.\n" +
    "Items (JSON): " + JSON.stringify(names.slice(0, 40));
  const schema = { type: "ARRAY", items: { type: "OBJECT", properties: { name: { type: "STRING" }, category: { type: "STRING", enum: categories } }, required: ["name", "category"] } };
  for (const model of GEMINI_MODELS.slice(0, 2)) {
    for (const withSchema of [true, false]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const generationConfig: Record<string, unknown> = { temperature: 0, responseMimeType: "application/json" };
        if (withSchema) generationConfig.responseSchema = schema;
        generationConfig.thinkingConfig = model.startsWith("gemini-2.") ? { thinkingBudget: 0 } : { thinkingLevel: "minimal" };
        const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: controller.signal,
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
        });
        const json: any = await r.json().catch(() => null);
        if (!r.ok) continue;
        const text = (json?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
        const arr = JSON.parse(text.replace(/```json|```/g, "").trim());
        const out: Record<string, string> = {};
        if (Array.isArray(arr)) for (const e of arr) if (e && typeof e.name === "string" && categories.includes(e.category) && e.category !== "unlabelled_unknown") out[e.name] = e.category;
        return out;
      } catch {
        /* try the next variant or model */
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return {};
}

// ================================================================ finding the surplus
export type Candidate = {
  name: string; category: string; storage: string; tier: string; portions: number; remaining: number;
  expected: number; rate: number | null; basis: "forecast" | "trend" | "closing"; hoursToClose: number;
  preparedAt: string | null; safeUntil: string; minutesLeft: number; source: "given" | "keywords" | "ai"; confidence: number;
};
export type Skipped = { name: string; code: string; params?: Record<string, number | string> };
const NEEDS_PREP = new Set(["cooked_chilled", "sandwiches_salads", "dairy_desserts"]);
/** The safety check starts the clock at preparation only for these foods (same list as api/screen-batch.ts). */
const PREP_CLOCK = new Set(["cooked_chilled", "sandwiches_salads", "dairy_desserts", "bakery_ambient"]);

/** Closing time as a moment: "23:00" today in Dubai; a small hour such as 01:00 means after midnight. */
export function closingMs(closesAt: string, nowMs: number): number {
  const m = String(closesAt ?? "23:00").match(/^(\d{1,2}):(\d{2})/);
  const hh = m ? Math.min(23, Number(m[1])) : 23;
  const mm = m ? Math.min(59, Number(m[2])) : 0;
  const p = dubaiParts(nowMs);
  let ms = Date.UTC(p.y, p.m, p.d, hh - DUBAI_OFFSET_H, mm);
  if (hh < 6 && p.h >= 12) ms += 24 * HOUR;
  return ms;
}

export function detectSurplus(
  items: (NormItem & { source: "given" | "keywords" | "ai" })[],
  o: { nowMs: number; closesAtMs: number; rules: any }
): { candidates: Candidate[]; skipped: Skipped[] } {
  const candidates: Candidate[] = [];
  const skipped: Skipped[] = [];
  const hoursToClose = Math.max(0, (o.closesAtMs - o.nowMs) / HOUR);
  for (const it of items) {
    const cat = it.category;
    const def = cat ? o.rules.categories?.[cat] : null;
    if (!cat || !def || cat === "unlabelled_unknown") { skipped.push({ name: it.name, code: "unknown_category" }); continue; }
    if (def.tier === "red") { skipped.push({ name: it.name, code: "red_tier", params: { category: cat } }); continue; }
    const remaining = it.remaining ?? (it.prepared !== null ? Math.max(0, it.prepared - (it.sold ?? 0)) : null);
    if (remaining === null) { skipped.push({ name: it.name, code: "no_quantity" }); continue; }
    if (NEEDS_PREP.has(cat) && it.preparedAtMs === null) { skipped.push({ name: it.name, code: "need_prep_time", params: { category: cat } }); continue; }

    const sinceHours = it.preparedAtMs !== null ? Math.max(0.25, (o.nowMs - it.preparedAtMs) / HOUR) : null;
    let rate: number | null = it.rate;
    let basis: Candidate["basis"] = "forecast";
    if (rate === null && it.sold !== null && sinceHours !== null) { rate = it.sold / sinceHours; basis = "trend"; }
    let expected: number;
    if (hoursToClose <= 0) { expected = 0; basis = "closing"; }
    else if (rate !== null) expected = rate * hoursToClose;
    else if (hoursToClose <= 1) { expected = 0; basis = "closing"; }
    else { skipped.push({ name: it.name, code: "need_rate" }); continue; }

    const surplus = Math.floor(Math.max(0, remaining - expected * RESERVE));
    if (surplus < 1) { skipped.push({ name: it.name, code: "nothing_extra", params: { remaining: Math.round(remaining), expected: Math.round(expected) } }); continue; }

    // A kitchen can shorten the safe window, never extend it beyond the rule.
    const limit = Number(def.max_safe_hours ?? 4);
    const hours = it.shelfLife !== null ? Math.min(it.shelfLife, limit) : limit;
    // The safety check starts the clock at preparation only for some foods, so the proposal does the same.
    const startMs = PREP_CLOCK.has(cat) && it.preparedAtMs !== null ? it.preparedAtMs : o.nowMs;
    const safeUntilMs = startMs + hours * HOUR;
    const minutesLeft = Math.floor((safeUntilMs - o.nowMs) / 60000);
    if (minutesLeft < MIN_LEAD_MIN) { skipped.push({ name: it.name, code: "too_late", params: { minutes: Math.max(0, minutesLeft) } }); continue; }

    const confidence = Math.round((basis === "forecast" ? 0.85 : basis === "trend" ? 0.75 : 0.7) * (it.source === "ai" ? 0.9 : 1) * 100) / 100;
    candidates.push({
      name: it.name, category: cat, storage: it.storage ?? String(def.storage ?? "ambient"), tier: String(def.tier), portions: surplus, remaining: Math.round(remaining),
      expected: Math.round(expected * 10) / 10, rate: rate === null ? null : Math.round(rate * 10) / 10, basis, hoursToClose: Math.round(hoursToClose * 10) / 10,
      preparedAt: it.preparedAtMs === null ? null : new Date(it.preparedAtMs).toISOString(), safeUntil: new Date(safeUntilMs).toISOString(), minutesLeft, source: it.source, confidence,
    });
  }
  return { candidates, skipped };
}

/** Simulated end-of-service kitchen data, built around the current time, for demonstrations. */
export function demoRows(nowMs: number, hoursToClose: number): Record<string, unknown>[] {
  const ago = (h: number) => new Date(nowMs - h * HOUR).toISOString();
  const rate = (remaining: number, share = 0.45) => Math.round(((remaining * share) / Math.max(1, hoursToClose)) * 10) / 10;
  return [
    { name: "Chicken biryani", prepared: 120, sold: 74, prepared_at: ago(3.5), expected_per_hour: rate(46) },
    { name: "Lamb ouzi", prepared: 60, sold: 41, prepared_at: ago(3), expected_per_hour: rate(19) },
    { name: "Greek salad", prepared: 50, sold: 22, prepared_at: ago(1.5) },
    { name: "Mixed grill platter", prepared: 40, sold: 30, prepared_at: ago(2), expected_per_hour: rate(10) },
    { name: "Fresh croissants", prepared: 90, sold: 38, prepared_at: ago(6), expected_per_hour: rate(52) },
    { name: "Um Ali dessert", prepared: 45, sold: 21, prepared_at: ago(3.6), expected_per_hour: rate(24) },
    { name: "Bottled water 330ml", remaining: 150, expected_per_hour: rate(150, 0.3) },
    { name: "Lunch chicken curry", prepared: 40, sold: 20, prepared_at: ago(5.2), expected_per_hour: rate(20) },
    { name: "Shakshuka bowl", prepared: 30, sold: 11, prepared_at: ago(1.5), expected_per_hour: rate(19) },
    { name: "Raw marinated chicken", remaining: 25 },
    { name: "Returned plates (buffet)", remaining: 12 },
  ];
}

// ================================================================ saving what the agent found
type Connection = { restaurant_id: string; closes_at?: string; min_portions?: number };
export type Summary = { snapshotId: string | null; proposalId: string | null; candidates: number; skipped: number; totalPortions: number; belowThreshold: boolean; unreadRows: number; skippedList: Skipped[] };

export async function analyzeAndPropose(
  db: Db, rules: any, geminiKey: string | undefined, conn: Connection, rows: Record<string, unknown>[], source: "csv" | "api" | "demo", nowMs: number, fetchFn: typeof fetch = fetch
): Promise<Summary> {
  const { items, problems } = normalizeRows(rows, nowMs);
  const categories = Object.keys(rules.categories ?? {});
  const named = items.map((it) => {
    if (it.category && categories.includes(it.category)) return { ...it, source: "given" as const };
    const k = classifyName(it.name);
    return { ...it, category: k, source: "keywords" as const };
  });
  const unknown = [...new Set(named.filter((n) => !n.category).map((n) => n.name))];
  if (unknown.length > 0 && geminiKey) {
    const ai = await classifyWithGemini(unknown, geminiKey, categories, fetchFn);
    for (const n of named) if (!n.category && ai[n.name]) { n.category = ai[n.name]; n.source = "ai" as never; }
  }
  const minPortions = Number(conn.min_portions ?? 5);
  const det = detectSurplus(named as any, { nowMs, closesAtMs: closingMs(conn.closes_at ?? "23:00", nowMs), rules });
  const total = det.candidates.reduce((s, c) => s + c.portions, 0);

  const snap = (await db.post("inventory_snapshots", { restaurant_id: conn.restaurant_id, source, item_count: items.length, items: rows.slice(0, MAX_ROWS), is_sample: false }))[0];
  const stamp = { last_sync_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString() };
  const changed = await db.patch(`data_connections?restaurant_id=eq.${conn.restaurant_id}`, stamp);
  if (changed.length === 0) await db.post("data_connections", { restaurant_id: conn.restaurant_id, ...stamp });

  let proposalId: string | null = null;
  const belowThreshold = det.candidates.length > 0 && total < minPortions;
  if (det.candidates.length > 0 && !belowThreshold) {
    // the newest data replaces any earlier proposal that nobody has decided yet
    await db.patch(`surplus_proposals?restaurant_id=eq.${conn.restaurant_id}&status=eq.pending`, { status: "expired" });
    const safeUntil = det.candidates.map((c) => c.safeUntil).sort()[0];
    const created = (await db.post("surplus_proposals", {
      restaurant_id: conn.restaurant_id, snapshot_id: snap?.id ?? null, status: "pending", source, items: det.candidates, skipped: det.skipped,
      total_portions: total, safe_until: safeUntil, options: {}, is_sample: false,
    }))[0];
    proposalId = created?.id ?? null;
  }
  return { snapshotId: snap?.id ?? null, proposalId, candidates: det.candidates.length, skipped: det.skipped.length, totalPortions: total, belowThreshold, unreadRows: problems.length, skippedList: det.skipped.slice(0, 30) };
}

// ================================================================ the request handler
const ALLERGENS = ["gluten", "crustaceans", "eggs", "fish", "peanuts", "soy", "milk", "tree_nuts", "celery", "mustard", "sesame", "sulphites", "lupin", "molluscs"];

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((b) => b.toString(16).padStart(2, "0")).join("");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return fail(res, 405, "bad_request", "Use POST.");
  const env = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>;
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return fail(res, 503, "not_configured", "The server is missing SUPABASE_SERVICE_ROLE_KEY or the Supabase URL.");
  const db = httpDb(url, serviceKey);
  const body = (typeof req.body === "string" ? safeJson(req.body) : req.body ?? {}) as Record<string, any>;
  const now = new Date();
  const nowMs = now.getTime();

  try {
    const cfg = await db.get("app_config?key=eq.safety_rules&select=value");
    const rules = cfg[0]?.value;
    if (!rules) return fail(res, 500, "setup", "The safety rules are missing. Run the seed files first.");

    // ---------- a kitchen or point-of-sale system pushing data with its key
    const apiKey = String(req.headers["x-api-key"] ?? "");
    if (apiKey) {
      if (!apiKey.startsWith("brk_") || apiKey.length < 20) return fail(res, 401, "unauthorized", "The API key is not valid.");
      const conn = (await db.get(`data_connections?api_key_hash=eq.${await sha256Hex(apiKey)}&select=*`))[0];
      if (!conn) return fail(res, 401, "unauthorized", "The API key is not valid.");
      if (conn.last_sync_at && nowMs - new Date(conn.last_sync_at).getTime() < 10_000) return fail(res, 429, "too_fast", "Please wait a few seconds between pushes.");
      if (!Array.isArray(body.items) || body.items.length === 0) return fail(res, 400, "bad_request", "Send { \"items\": [ ... ] } with at least one item.");
      const summary = await analyzeAndPropose(db, rules, env.GEMINI_API_KEY, conn, body.items, "api", nowMs);
      return res.status(200).json({ ok: true, ...summary });
    }

    // ---------- a signed-in restaurant account
    const authHeader = String(req.headers["authorization"] ?? req.headers["Authorization"] ?? "");
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return fail(res, 401, "unauthorized", "Please sign in.");
    const u = await fetch(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: `Bearer ${token}` } });
    if (!u.ok) return fail(res, 401, "unauthorized", "Your session is not valid. Please sign in again.");
    const userId = String(((await u.json()) as { id?: string }).id ?? "");
    const profile = (await db.get(`profiles?id=eq.${encodeURIComponent(userId)}&select=role,restaurant_id`))[0];
    if (!profile || profile.role !== "venue" || !profile.restaurant_id) return fail(res, 403, "forbidden", "Only a restaurant account can connect kitchen data.");
    const rid: string = profile.restaurant_id;
    const action = String(body.action ?? "");

    const getConn = async (): Promise<Connection> => {
      const c = (await db.get(`data_connections?restaurant_id=eq.${rid}&select=*`))[0];
      return c ?? { restaurant_id: rid, closes_at: "23:00", min_portions: 5 };
    };

    if (action === "settings") {
      const closes = String(body.closesAt ?? "");
      const min = Number(body.minPortions);
      if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(closes) || !Number.isInteger(min) || min < 1 || min > 500) return fail(res, 400, "bad_request", "Send closesAt as HH:MM and minPortions from 1 to 500.");
      const change = { closes_at: closes, min_portions: min, updated_at: now.toISOString() };
      const changed = await db.patch(`data_connections?restaurant_id=eq.${rid}`, change);
      if (changed.length === 0) await db.post("data_connections", { restaurant_id: rid, ...change });
      return res.status(200).json({ ok: true });
    }

    if (action === "create_key") {
      const key = `brk_${hex(24)}`;
      const change = { api_key_hash: await sha256Hex(key), api_key_prefix: key.slice(0, 10), api_key_created_at: now.toISOString(), updated_at: now.toISOString() };
      const changed = await db.patch(`data_connections?restaurant_id=eq.${rid}`, change);
      if (changed.length === 0) await db.post("data_connections", { restaurant_id: rid, ...change });
      return res.status(200).json({ ok: true, key, prefix: change.api_key_prefix });
    }

    if (action === "analyze") {
      if (!Array.isArray(body.items) || body.items.length === 0) return fail(res, 400, "bad_request", "Send at least one row.");
      const summary = await analyzeAndPropose(db, rules, env.GEMINI_API_KEY, await getConn(), body.items, "csv", nowMs);
      return res.status(200).json({ ok: true, ...summary });
    }

    if (action === "demo_feed") {
      const conn = await getConn();
      const hours = Math.max(0, (closingMs(conn.closes_at ?? "23:00", nowMs) - nowMs) / HOUR);
      const summary = await analyzeAndPropose(db, rules, env.GEMINI_API_KEY, conn, demoRows(nowMs, hours), "demo", nowMs);
      return res.status(200).json({ ok: true, ...summary });
    }

    if (action === "decide") {
      const proposalId = String(body.proposalId ?? "");
      if (!uuid.test(proposalId)) return fail(res, 400, "bad_request", "Send a valid proposalId.");
      const proposal = (await db.get(`surplus_proposals?id=eq.${proposalId}&select=*`))[0];
      if (!proposal || proposal.restaurant_id !== rid) return fail(res, 404, "not_found", "Proposal not found.");
      if (proposal.status !== "pending") return fail(res, 409, "wrong_state", "This proposal has already been decided.");
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";

      if (body.decision === "decline") {
        const moved = await db.patch(`surplus_proposals?id=eq.${proposalId}&status=eq.pending`, { status: "declined", decided_by: userId, decided_at: now.toISOString(), decision_note: note || null });
        return moved.length ? res.status(200).json({ ok: true, status: "declined" }) : fail(res, 409, "wrong_state", "This proposal has already been decided.");
      }
      if (body.decision !== "approve") return fail(res, 400, "bad_request", "decision must be approve or decline.");

      if (proposal.safe_until && new Date(proposal.safe_until).getTime() < nowMs + 50 * 60000) {
        await db.patch(`surplus_proposals?id=eq.${proposalId}&status=eq.pending`, { status: "expired" });
        return fail(res, 409, "expired", "The safe window for this food has closed, so the proposal expired.");
      }
      if (body.attested !== true) return fail(res, 400, "attest_required", "Confirm that you have checked the food.");
      const sel = Array.isArray(body.selection) ? body.selection : [];
      const picked: { item: Candidate; portions: number }[] = [];
      const seen = new Set<number>();
      for (const s of sel) {
        const idx = Number(s?.index);
        const portions = Number(s?.portions);
        const item: Candidate | undefined = proposal.items?.[idx];
        if (!item || seen.has(idx) || !Number.isInteger(portions) || portions < 1 || portions > item.portions) return fail(res, 400, "bad_request", "The selection is not valid.");
        seen.add(idx);
        picked.push({ item, portions });
      }
      if (picked.length === 0) return fail(res, 400, "bad_request", "Choose at least one item.");
      const chilled = picked.some((p) => p.item.storage === "chilled");
      const tempC = body.tempC === null || body.tempC === undefined || body.tempC === "" ? null : Number(body.tempC);
      if (chilled && (tempC === null || !Number.isFinite(tempC) || tempC < -30 || tempC > 80)) return fail(res, 400, "temp_required", "Enter the storage temperature of the chilled food.");
      const allergens = (Array.isArray(body.allergens) ? body.allergens : []).filter((a: unknown) => typeof a === "string" && ALLERGENS.includes(a)) as string[];
      const pickupMin = Number.isInteger(Number(body.pickupMinutes)) ? Math.min(720, Math.max(30, Number(body.pickupMinutes))) : 120;

      const total = picked.reduce((s, p) => s + p.portions, 0);
      // The safety check gives a whole batch ONE preparation time. Choose it so the batch's safe window ends when the
      // first chosen item's does, which is the time the staff member was shown. (Using the oldest item's own time would
      // wrongly apply that age to the fresher ones.)
      const earliestExpiry = Math.min(...picked.map((p) => new Date(p.item.safeUntil).getTime()));
      if (earliestExpiry < nowMs + 50 * 60000) return fail(res, 409, "expired", "The safe window for the chosen food is too short to collect it.");
      const clockItems = picked.filter((p) => PREP_CLOCK.has(p.item.category));
      let preparedAt: string | null = null;
      if (clockItems.length > 0) {
        const shortest = Math.min(...clockItems.map((p) => Number(rules.categories?.[p.item.category]?.max_safe_hours ?? 4)));
        preparedAt = new Date(Math.min(nowMs, earliestExpiry - shortest * HOUR)).toISOString();
      }
      const pickupUntilMs = Math.min(nowMs + pickupMin * 60000, Math.max(nowMs + 30 * 60000, earliestExpiry - 45 * 60000));
      const batchId = crypto.randomUUID();
      await db.post("batches", {
        id: batchId, restaurant_id: rid, status: "draft", submitted_at: now.toISOString(), prepared_at: preparedAt,
        stored_temp_c: chilled ? tempC : null, storage: chilled ? "chilled" : "ambient", est_portions: total, allergens,
        notes: `Proposed by the agent from kitchen data (${proposal.source}) and approved by staff.${note ? " " + note : ""}`.slice(0, 500),
        pickup_from: now.toISOString(), pickup_until: new Date(pickupUntilMs).toISOString(), review_requested: false, is_sample: false,
      });
      await db.post("batch_items", picked.map((p) => ({ batch_id: batchId, name: p.item.name, category: p.item.category, portions: p.portions, storage: p.item.storage, allergens, is_sample: false })));
      await db.post("agent_events", [
        { batch_id: batchId, event_type: "surplus_detected", actor: "agent", tone: "green", title: "Surplus identified from kitchen data", detail: `${picked.length} item(s), ${total} portions, found in the ${proposal.source} data`, payload: { proposal_id: proposalId }, created_at: now.toISOString(), is_sample: false },
        { batch_id: batchId, event_type: "photo_received", actor: "restaurant", tone: "neutral", title: "Surplus submitted", detail: "A member of staff checked and approved the donation", payload: { proposal_id: proposalId, portions: total }, created_at: new Date(nowMs + 1).toISOString(), is_sample: false },
      ]);
      await db.patch(`surplus_proposals?id=eq.${proposalId}`, { status: "approved", decided_by: userId, decided_at: now.toISOString(), decision_note: note || null, batch_id: batchId });
      return res.status(200).json({ ok: true, status: "approved", batchId });
    }

    return fail(res, 400, "bad_request", "Unknown action.");
  } catch (err) {
    console.error("connect: failed", err);
    const msg = err instanceof Error ? err.message : "error";
    if (/surplus_proposals|inventory_snapshots|data_connections|does not exist|Could not find/i.test(msg)) return fail(res, 502, "setup", "The database is missing a setup step. Run supabase/16_roles.sql and then 17_connect.sql.");
    return fail(res, 502, "upstream", "The agent could not finish. Please try again.");
  }
}

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
