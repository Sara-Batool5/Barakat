/** Real-usage numbers for the pitch (sample data is excluded before this runs). Pure functions, tested. */
export type EvBatch = { id: string; status: string; submittedAt: string; categories: string[] };
export type EvEvent = { batchId: string; type: string; at: string };
export type EvAnalysis = { batchId: string | null; confidence: number | null; categories: string[] };

export type Evidence = {
  tasks: number;
  closed: number;
  rejected: number;
  expired: number;
  escalatedNow: number;
  inProgress: number;
  /** delivered / batches the safety gate let through, or null when there are none */
  completionRate: number | null;
  humanBatches: number;
  humanShare: number | null;
  matchMin: { median: number | null; n: number };
  deliveredMin: { median: number | null; n: number };
  reading: { analyses: number; linked: number; avgConfidence: number | null; items: number; kept: number; keptRate: number | null };
  readingsPerTask: number | null;
  aiCostPerTask: number | null;
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** How many items of `a` also appear in `b`, counting repeats. */
function overlap(a: string[], b: string[]): number {
  const pool = new Map<string, number>();
  for (const c of b) pool.set(c, (pool.get(c) ?? 0) + 1);
  let n = 0;
  for (const c of a) {
    const left = pool.get(c) ?? 0;
    if (left > 0) {
      n++;
      pool.set(c, left - 1);
    }
  }
  return n;
}

export function computeEvidence(batches: EvBatch[], events: EvEvent[], analyses: EvAnalysis[], pricePerReading: number): Evidence {
  const tasks = batches.length;
  const count = (...s: string[]) => batches.filter((b) => s.includes(b.status)).length;
  const closed = count("closed", "delivered");
  const rejected = count("rejected");
  const expired = count("expired");
  const escalatedNow = count("escalated");
  const inProgress = count("screened", "listed", "matched", "dispatched", "picked_up");
  const passed = tasks - rejected;

  const first = new Map<string, Map<string, number>>();
  const human = new Set<string>();
  for (const e of events) {
    const t = new Date(e.at).getTime();
    if (e.type === "escalated" || e.type === "coordinator_decision") human.add(e.batchId);
    const m = first.get(e.batchId) ?? new Map<string, number>();
    m.set(e.type, Math.min(m.get(e.type) ?? t, t));
    first.set(e.batchId, m);
  }
  const gaps = (to: string) => {
    const out: number[] = [];
    for (const b of batches) {
      const m = first.get(b.id);
      const a = m?.get("photo_received");
      const z = m?.get(to);
      if (a !== undefined && z !== undefined && z >= a) out.push((z - a) / 60000);
    }
    return out;
  };
  const matchGaps = gaps("fridge_matched");
  const deliveredGaps = gaps("delivered");

  const byId = new Map(batches.map((b) => [b.id, b]));
  const linked = analyses.filter((a) => a.batchId && byId.has(a.batchId));
  let items = 0;
  let kept = 0;
  for (const a of linked) {
    const final = byId.get(a.batchId as string)!.categories;
    items += final.length;
    kept += overlap(final, a.categories);
  }
  const confs = linked.map((a) => a.confidence).filter((c): c is number => c !== null && c !== undefined);
  const avg = confs.length ? confs.reduce((s, c) => s + c, 0) / confs.length : null;
  const perTask = tasks > 0 ? analyses.length / tasks : null;

  return {
    tasks, closed, rejected, expired, escalatedNow, inProgress,
    completionRate: passed > 0 ? closed / passed : null,
    humanBatches: human.size,
    humanShare: tasks > 0 ? [...human].filter((id) => byId.has(id)).length / tasks : null,
    matchMin: { median: round1(median(matchGaps)), n: matchGaps.length },
    deliveredMin: { median: round1(median(deliveredGaps)), n: deliveredGaps.length },
    reading: { analyses: analyses.length, linked: linked.length, avgConfidence: avg === null ? null : Math.round(avg * 100) / 100, items, kept, keptRate: items > 0 ? kept / items : null },
    readingsPerTask: perTask === null ? null : Math.round(perTask * 100) / 100,
    aiCostPerTask: perTask === null ? null : perTask * pricePerReading,
  };
}
