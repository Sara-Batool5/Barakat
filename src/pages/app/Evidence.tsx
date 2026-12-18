import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCopy, RefreshCw } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { fetchEvidence, type RawEvidence } from "../../data/evidence";
import { useLang } from "../../i18n/LanguageContext";
import { fill } from "../../lib/format";
import { computeEvidence } from "../../lib/evidence";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

export default function Evidence() {
  const { t } = useLang();
  const E = t.evidence;
  const { user } = useAuth();
  const [raw, setRaw] = useState<RawEvidence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [price, setPrice] = useState("0.0013");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    const r = await fetchEvidence();
    setBusy(false);
    if (r.ok) setRaw({ batches: r.data.batches, events: r.data.events, analyses: r.data.analyses });
    else setError(E.errors[r.code] ?? E.errors.upstream);
  }, [E]);

  useEffect(() => {
    if (user?.mode === "supabase") void load();
  }, [user?.id, user?.mode]);

  const price$ = Number(price);
  const ev = useMemo(() => (raw ? computeEvidence(raw.batches, raw.events, raw.analyses, Number.isFinite(price$) && price$ >= 0 ? price$ : 0) : null), [raw, price$]);
  if (!user) return null;

  const copy = async () => {
    if (!ev) return;
    const lines = [
      `BARAKAT real-usage numbers (sample data excluded), ${new Date().toISOString().slice(0, 10)}`,
      `Test rescues submitted: ${ev.tasks}`,
      `Delivered: ${ev.closed} of ${ev.tasks - ev.rejected} that passed the safety gate (${pct(ev.completionRate)})`,
      `Rejected by the safety rules: ${ev.rejected}; expired: ${ev.expired}; waiting for a coordinator: ${ev.escalatedNow}`,
      `Needed a person (escalation or coordinator decision): ${ev.humanBatches} of ${ev.tasks} (${pct(ev.humanShare)})`,
      `Median time to match a fridge: ${ev.matchMin.median ?? "n/a"} min (n=${ev.matchMin.n})`,
      `Median time to delivery: ${ev.deliveredMin.median ?? "n/a"} min (n=${ev.deliveredMin.n}; demo volunteers move faster than real ones)`,
      `Photo reading: items kept as read ${ev.reading.kept} of ${ev.reading.items} (${pct(ev.reading.keptRate)}), average confidence ${ev.reading.avgConfidence ?? "n/a"} (${ev.reading.linked} readings used)`,
      `AI cost per task: $${ev.aiCostPerTask === null ? "n/a" : ev.aiCostPerTask.toFixed(5)} (${ev.readingsPerTask ?? "n/a"} readings per task at $${price$} each, an estimate); hosting: free plans`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(E.errors.copy);
    }
  };

  const cards = ev
    ? [
        { label: E.cards.tasks, value: String(ev.tasks), note: fill(E.cards.tasksNote, { closed: ev.closed, rejected: ev.rejected, expired: ev.expired }) },
        { label: E.cards.completion, value: pct(ev.completionRate), note: fill(E.cards.completionNote, { closed: ev.closed, passed: ev.tasks - ev.rejected }) },
        { label: E.cards.human, value: pct(ev.humanShare), note: fill(E.cards.humanNote, { n: ev.humanBatches, total: ev.tasks }) },
        { label: E.cards.match, value: ev.matchMin.median === null ? "—" : `${ev.matchMin.median} ${E.min}`, note: fill(E.cards.sampleNote, { n: ev.matchMin.n }) },
        { label: E.cards.delivery, value: ev.deliveredMin.median === null ? "—" : `${ev.deliveredMin.median} ${E.min}`, note: fill(E.cards.deliveryNote, { n: ev.deliveredMin.n }) },
        { label: E.cards.kept, value: pct(ev.reading.keptRate), note: fill(E.cards.keptNote, { kept: ev.reading.kept, items: ev.reading.items, n: ev.reading.linked }) },
        { label: E.cards.confidence, value: ev.reading.avgConfidence === null ? "—" : String(ev.reading.avgConfidence), note: fill(E.cards.confidenceNote, { n: ev.reading.linked }) },
        { label: E.cards.cost, value: ev.aiCostPerTask === null ? "—" : `$${ev.aiCostPerTask.toFixed(4)}`, note: fill(E.cards.costNote, { r: ev.readingsPerTask ?? 0 }) },
      ]
    : [];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-[-0.04em]">{E.title}</h1>
          <p className="mt-2 max-w-[680px] text-[14px] font-light leading-[1.8] text-muted-foreground">{E.sub}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" disabled={busy || user.mode !== "supabase"} onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-[13px] font-semibold text-foreground transition-colors hover:border-foreground disabled:opacity-60">
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} aria-hidden="true" />
            {busy ? E.loading : E.refresh}
          </button>
          <button type="button" disabled={!ev} onClick={() => void copy()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-60">
            <ClipboardCopy size={14} aria-hidden="true" />
            {copied ? E.copied : E.copy}
          </button>
        </div>
      </div>

      {user.mode !== "supabase" && <p className="mt-5 rounded-lg bg-amber-light px-4 py-3 text-[13px] text-amber">{E.errors.local}</p>}
      {error && <p role="alert" className="mt-5 rounded-lg bg-danger-light px-4 py-3 text-[13px] text-danger">{error}</p>}
      <p className="mt-5 rounded-lg bg-primary-light/60 px-4 py-3 text-[12px] font-light leading-[1.7] text-foreground">{E.realOnly}</p>

      {ev && ev.tasks === 0 && <p className="mt-6 rounded-[14px] border-[1.5px] border-dashed border-primary-muted bg-white p-5 text-[13px] text-muted-foreground">{E.empty}</p>}

      {ev && ev.tasks > 0 && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((c) => (
              <div key={c.label} className="rounded-[14px] border-[1.5px] border-border bg-white p-5">
                <p className="text-[12px] font-medium text-muted-foreground">{c.label}</p>
                <p className="mt-3 text-[28px] font-extrabold tracking-[-0.04em] text-foreground"><bdi>{c.value}</bdi></p>
                <p className="mt-1 text-[11px] font-light leading-[1.6] text-muted-foreground">{c.note}</p>
              </div>
            ))}
          </div>

          <section className="mt-6 rounded-[14px] border-[1.5px] border-border bg-white p-5">
            <h2 className="text-[14px] font-bold">{E.costTitle}</h2>
            <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{E.costHelp}</p>
            <label className="mt-3 flex flex-wrap items-center gap-3 text-[12px] font-medium">
              {E.priceLabel}
              <input type="number" min={0} step={0.0001} dir="ltr" value={price} onChange={(e) => setPrice(e.target.value)} className="w-32 rounded-lg border-[1.5px] border-border bg-white px-3 py-2 text-[12px] focus:border-primary focus:outline-none" />
            </label>
          </section>
        </>
      )}
    </>
  );
}
