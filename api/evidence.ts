/**
 * POST /api/evidence  (coordinators only)
 * Returns the raw rows behind the pitch numbers, for real (non-sample) batches only:
 * batches with their item categories, key timeline events, and the photo readings with the categories the AI saw.
 * The page does the arithmetic. Self-contained (no imports), like the other functions.
 */
type Req = { method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { status(code: number): Res; json(body: unknown): void; setHeader(name: string, value: string): void };

function fail(res: Res, status: number, code: string, message: string) {
  res.status(status).json({ ok: false, code, message });
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST" && req.method !== "GET") return fail(res, 405, "bad_request", "Use POST.");
  const env = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}) as Record<string, string | undefined>;
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return fail(res, 503, "not_configured", "The server is missing SUPABASE_SERVICE_ROLE_KEY or the Supabase URL.");
  const authHeader = String(req.headers["authorization"] ?? req.headers["Authorization"] ?? "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return fail(res, 401, "unauthorized", "Please sign in.");
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  try {
    const u = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!u.ok) return fail(res, 401, "unauthorized", "Your session is not valid. Please sign in again.");
    const userId = String(((await u.json()) as { id?: string }).id ?? "");
    const pr = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=role`, { headers });
    if (((await pr.json()) as { role?: string }[])[0]?.role !== "coordinator") return fail(res, 403, "forbidden", "Only a coordinator can see the evidence.");

    const get = async (path: string): Promise<any[]> => {
      const r = await fetch(`${url}/rest/v1/${path}`, { headers });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(String((body as any)?.message ?? `HTTP ${r.status}`));
      return Array.isArray(body) ? body : [];
    };
    const [batches, events, analyses] = await Promise.all([
      get("batches?is_sample=eq.false&status=neq.draft&select=id,status,submitted_at,batch_items(category)&order=submitted_at.desc&limit=1000"),
      get("agent_events?is_sample=eq.false&event_type=in.(photo_received,fridge_matched,delivered,escalated,coordinator_decision)&select=batch_id,event_type,created_at&limit=5000"),
      get("vision_analyses?select=confidence,result,used_in_batch&limit=2000"),
    ]);
    res.status(200).json({
      ok: true,
      batches: batches.map((b) => ({ id: b.id, status: b.status, submittedAt: b.submitted_at, categories: (b.batch_items ?? []).map((i: any) => i.category) })),
      events: events.map((e) => ({ batchId: e.batch_id, type: e.event_type, at: e.created_at })),
      analyses: analyses.map((a) => ({
        batchId: a.used_in_batch ?? null,
        confidence: a.confidence === null || a.confidence === undefined ? null : Number(a.confidence),
        categories: Array.isArray(a.result?.items) ? a.result.items.map((i: any) => String(i?.category ?? "")).filter(Boolean) : [],
      })),
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    console.error("evidence: failed", err);
    fail(res, 502, "upstream", "Could not read the data.");
  }
}
