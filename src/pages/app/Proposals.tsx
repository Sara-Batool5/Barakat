import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown, MapPin, ShieldCheck, Truck } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { SafeClock } from "../../components/SafeClock";
import rules from "../../config/safetyRules.json";
import { decideProposal, fetchOptions, listProposals, type Options, type Proposal, type ProposalItem } from "../../data/connect";
import { matchBatch, type MatchData } from "../../data/dispatch";
import { runSafetyCheck, type Outcome } from "../../data/screen";
import { useLang } from "../../i18n/LanguageContext";
import { fill, timeAgo } from "../../lib/format";
import { nowMs } from "../../lib/serverTime";

const ALLERGENS = ["gluten", "crustaceans", "eggs", "fish", "peanuts", "soy", "milk", "tree_nuts", "celery", "mustard", "sesame", "sulphites", "lupin", "molluscs"];
const tierStyle: Record<string, string> = { green: "bg-primary-light text-primary", amber: "bg-amber-light text-amber", red: "bg-danger-light text-danger" };
const input = "rounded-lg border-[1.5px] border-border bg-white px-3 py-2 text-[12px] focus:border-primary focus:outline-none";

export default function Proposals() {
  const { t, lang } = useLang();
  const P = t.proposals;
  const { user } = useAuth();
  const [list, setList] = useState<Proposal[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setList(await listProposals(user));
      setError(false);
    } catch (e) {
      console.error(e);
      setError(true);
    }
  }, [user?.id, user?.restaurantId, user?.mode]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => window.clearInterval(id);
  }, [load]);

  if (!user) return null;
  const live = (p: Proposal) => p.status === "pending" && (!p.safeUntil || new Date(p.safeUntil).getTime() > nowMs());
  const pending = (list ?? []).filter(live);
  const history = (list ?? []).filter((p) => !live(p)).slice(0, 8);

  return (
    <>
      <h1 className="text-[28px] font-extrabold tracking-[-0.04em]">{P.title}</h1>
      <p className="mt-2 max-w-[700px] text-[14px] font-light leading-[1.8] text-muted-foreground">{P.sub}</p>
      {user.mode === "local" && <p className="mt-5 rounded-lg bg-amber-light px-4 py-3 text-[13px] text-amber">{P.errors.local}</p>}
      {error && <p role="alert" className="mt-5 text-[13px] text-danger">{P.loadError}</p>}

      {list && pending.length === 0 && (
        <div className="mt-6 rounded-[14px] border-[1.5px] border-dashed border-primary-muted bg-white p-6">
          <p className="text-[13px] text-muted-foreground">{P.empty}</p>
          <Link to="/app/connect" className="mt-3 inline-block rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark">{P.goConnect}</Link>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-5">
        {pending.map((p) => <ProposalCard key={p.id} proposal={p} onChanged={() => void load()} />)}
      </div>

      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[15px] font-bold">{P.history}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {history.map((p) => {
              const status = p.status === "pending" ? "expired" : p.status;
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white px-4 py-3 text-[12px]">
                  <span><span className="font-semibold">{fill(P.historyLine, { portions: p.totalPortions, items: p.items.length })}</span> <span className="font-light text-muted-foreground">· {P.sources[p.source] ?? p.source} · {timeAgo(p.createdAt, lang)}</span></span>
                  <span className="flex items-center gap-3">
                    <span className={`font-medium ${status === "approved" ? "text-primary" : status === "declined" ? "text-danger" : "text-muted-foreground"}`}>{P.status[status]}</span>
                    {p.batchId && <Link to="/app/batches" className="font-semibold text-primary">{P.seeBatches}</Link>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

type Done = { batchId: string | null; screen: Outcome | null; match: MatchData | null };

function ProposalCard({ proposal, onChanged }: { proposal: Proposal; onChanged: () => void }) {
  const { t, lang } = useLang();
  const P = t.proposals;
  const S = t.surplus;
  const [sel, setSel] = useState<Record<number, { on: boolean; portions: string }>>(() => Object.fromEntries(proposal.items.map((it, i) => [i, { on: true, portions: String(it.portions) }])));
  const [temp, setTemp] = useState("");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [pickup, setPickup] = useState("120");
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [stage, setStage] = useState<"decide" | "screen" | "match" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [declining, setDeclining] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [options, setOptions] = useState<Options | null>(proposal.options);
  const [optionsError, setOptionsError] = useState(false);

  useEffect(() => {
    const fresh = options && nowMs() - new Date(options.computedAt).getTime() < 180_000;
    if (fresh) return;
    let alive = true;
    fetchOptions(proposal.id).then((r) => {
      if (!alive) return;
      if (r.ok) setOptions(r.data.options);
      else setOptionsError(true);
    });
    return () => {
      alive = false;
    };
  }, [proposal.id]);

  const categoryLabel = (key: string) => (rules.categories as Record<string, { label: { en: string; ar: string } }>)[key]?.label[lang] ?? key;
  const included = proposal.items.map((it, i) => ({ it, i, ...sel[i] })).filter((x) => x.on);
  const total = included.reduce((s, x) => s + (Number(x.portions) || 0), 0);
  const portionsOk = included.every((x) => Number.isInteger(Number(x.portions)) && Number(x.portions) >= 1 && Number(x.portions) <= x.it.portions);
  const needsTemp = included.some((x) => x.it.storage === "chilled");
  const tempOk = !needsTemp || (temp.trim() !== "" && Number.isFinite(Number(temp)));
  const ready = included.length > 0 && portionsOk && tempOk && attested && busy === null && !done;
  const minutesLeft = (it: ProposalItem) => Math.max(0, Math.round((new Date(it.safeUntil).getTime() - nowMs()) / 60000));
  const span = (m: number) => (m >= 120 ? `${Math.floor(m / 60)} ${P.hours} ${m % 60} ${P.min}` : `${m} ${P.min}`);

  const approve = async () => {
    setBusy("approve");
    setMessage(null);
    setStage("decide");
    const r = await decideProposal({
      proposalId: proposal.id, decision: "approve", attested, tempC: needsTemp ? Number(temp) : null, allergens, pickupMinutes: Number(pickup), note,
      selection: included.map((x) => ({ index: x.i, portions: Number(x.portions) })),
    });
    if (!r.ok) {
      setBusy(null);
      setStage(null);
      setMessage(P.errors[r.code] ?? P.errors.upstream);
      if (r.code === "wrong_state" || r.code === "expired") onChanged();
      return;
    }
    const batchId = r.data.batchId ?? null;
    let screen: Outcome | null = null;
    let match: MatchData | null = null;
    if (batchId) {
      setStage("screen");
      const sc = await runSafetyCheck(batchId);
      if (sc.ok) {
        screen = sc.data;
        if (sc.data.outcome === "listed") {
          setStage("match");
          const m = await matchBatch(batchId);
          if (m.ok) match = m.data;
        }
      }
    }
    setStage(null);
    setBusy(null);
    setDone({ batchId, screen, match });
    onChanged();
  };

  const decline = async () => {
    setBusy("decline");
    setMessage(null);
    const r = await decideProposal({ proposalId: proposal.id, decision: "decline", note });
    setBusy(null);
    if (r.ok) onChanged();
    else setMessage(P.errors[r.code] ?? P.errors.upstream);
  };

  return (
    <article className="rounded-[14px] border-[1.5px] border-primary bg-white">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-[15px] font-bold tracking-[-0.01em]">
            <ShieldCheck size={16} className="text-primary" aria-hidden="true" />
            {fill(P.found, { portions: proposal.totalPortions, items: proposal.items.length })}
            <span className="rounded-full bg-primary-light px-2.5 py-0.5 text-[10px] font-semibold text-primary">{P.sources[proposal.source] ?? proposal.source}</span>
          </p>
          <p className="mt-1 text-[12px] font-light text-muted-foreground">{timeAgo(proposal.createdAt, lang)} · {P.humanNote}</p>
        </div>
        {proposal.safeUntil && <div className="w-full max-w-[280px]"><SafeClock safeUntil={proposal.safeUntil} startedAt={proposal.createdAt} /></div>}
      </header>

      <div className="p-5">
        <h3 className="text-[13px] font-bold">{P.itemsTitle}</h3>
        <ul className="mt-3 flex flex-col gap-2.5">
          {proposal.items.map((it, i) => {
            const row = sel[i];
            return (
              <li key={`${it.name}-${i}`} className={`rounded-xl border p-3.5 transition-colors ${row.on ? "border-border bg-white" : "border-border/60 bg-surface opacity-70"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <input type="checkbox" checked={row.on} onChange={(e) => setSel((c) => ({ ...c, [i]: { ...c[i], on: e.target.checked } }))} aria-label={fill(P.include, { name: it.name })} className="h-4 w-4 accent-[hsl(140_55%_38%)]" />
                  <div className="min-w-[150px] flex-1">
                    <p className="text-[13px] font-semibold">{it.name}</p>
                    <p className="text-[11px] font-light text-muted-foreground">{categoryLabel(it.category)} · {it.storage === "chilled" ? P.chilled : P.ambient}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tierStyle[it.tier] ?? ""}`}>{t.safety.cards[it.tier === "green" ? 0 : it.tier === "amber" ? 1 : 2].name}</span>
                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    {P.portions}
                    <input type="number" min={1} max={it.portions} dir="ltr" disabled={!row.on} value={row.portions} onChange={(e) => setSel((c) => ({ ...c, [i]: { ...c[i], portions: e.target.value } }))} className={`${input} w-20`} />
                    <span>{fill(P.ofFound, { n: it.portions })}</span>
                  </label>
                </div>
                <p className="mt-2 text-[12px] font-light leading-[1.7] text-foreground">{fill(P.why[it.basis], { remaining: it.remaining, expected: it.expected, rate: it.rate ?? 0, hours: it.hoursToClose, portions: it.portions })}</p>
                <p className="mt-1 text-[11px] font-light text-muted-foreground">
                  {fill(P.safeTime, { time: span(minutesLeft(it)) })} · {fill(P.confidence, { n: Math.round(it.confidence * 100) })}{it.source === "ai" ? ` · ${P.byAi}` : ""}
                </p>
              </li>
            );
          })}
        </ul>

        {proposal.skipped.length > 0 && (
          <div className="mt-3">
            <button type="button" onClick={() => setShowSkipped((v) => !v)} aria-expanded={showSkipped} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary">
              {fill(P.notProposed, { n: proposal.skipped.length })}
              <ChevronDown size={14} className={`transition-transform ${showSkipped ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {showSkipped && (
              <ul className="mt-2 flex flex-col gap-1.5">
                {proposal.skipped.map((s, i) => (
                  <li key={i} className="text-[12px] font-light text-muted-foreground"><span className="font-semibold text-foreground">{s.name}:</span> {fill(P.skipped[s.code] ?? s.code, { ...(s.params ?? {}), category: s.params?.category ? categoryLabel(String(s.params.category)) : "" } as Record<string, string | number>)}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-5 rounded-xl bg-surface p-4">
          <h3 className="text-[13px] font-bold">{P.optionsTitle}</h3>
          {!options && !optionsError && <p className="mt-2 text-[12px] text-muted-foreground" role="status">{P.optionsLoading}</p>}
          {optionsError && !options && <p className="mt-2 text-[12px] text-muted-foreground">{P.optionsError}</p>}
          {options && (
            <div className="mt-2 grid gap-4 md:grid-cols-2">
              <div>
                <p className="flex items-center gap-1.5 text-[12px] font-semibold"><MapPin size={13} className="text-primary" aria-hidden="true" />{P.fridges}</p>
                {options.fridges.length === 0 ? <p className="mt-1 text-[12px] font-light text-muted-foreground">{P.noFridge}</p> : (
                  <ul className="mt-1 flex flex-col gap-1">
                    {options.fridges.map((f) => <li key={f.id} className="text-[12px] font-light"><span className="font-semibold">{f.code}</span> {f.name} · {f.area} · <bdi>{f.distanceKm}</bdi> {P.km} · {fill(P.room, { n: f.room })}</li>)}
                  </ul>
                )}
              </div>
              <div>
                <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Truck size={13} className="text-primary" aria-hidden="true" />{P.volunteers}</p>
                {options.volunteers.length === 0 ? <p className="mt-1 text-[12px] font-light text-muted-foreground">{P.noVolunteer}</p> : (
                  <ul className="mt-1 flex flex-col gap-1">
                    {options.volunteers.map((v, i) => <li key={i} className="text-[12px] font-light"><span className="font-semibold">{v.name}</span> · {t.onboarding.transports[v.transport] ?? v.transport} · {fill(P.eta, { n: v.etaMin })}</li>)}
                  </ul>
                )}
                {options.volunteerCount > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{fill(P.moreVolunteers, { n: options.volunteerCount })}</p>}
              </div>
            </div>
          )}
          <p className="mt-3 text-[11px] font-light text-muted-foreground">{P.optionsNote}</p>
        </div>

        {done ? (
          <div role="status" className="mt-5 rounded-xl border border-primary bg-primary-light/50 p-4">
            <p className="flex items-center gap-2 text-[14px] font-bold"><Check size={16} strokeWidth={3} className="text-primary" aria-hidden="true" />{P.done.title}</p>
            {done.screen && <p className="mt-1 text-[12px] font-medium">{done.screen.outcome === "listed" ? S.outcome.listedTitle : done.screen.outcome === "rejected" ? S.outcome.rejectedTitle : S.outcome.escalatedTitle}: <span className="font-light">{done.screen.outcome === "listed" ? S.outcome.listedText : done.screen.outcome === "rejected" ? S.outcome.rejectedText : S.outcome.escalatedText}</span></p>}
            {!done.screen && <p className="mt-1 text-[12px] font-light">{P.done.screenLater}</p>}
            {done.match && (
              <p className="mt-1 text-[12px] font-light">
                {done.match.fridge ? fill(S.match.fridgeLine, { code: done.match.fridge.code, name: done.match.fridge.name, km: done.match.fridge.distanceKm.toFixed(1) }) : S.match.noFridge}
                {done.match.fridge && ` ${done.match.offer?.sent ? S.match.offered : done.match.offer?.reason === "escalated" ? S.match.escalated : S.match.noVolunteer}`}
              </p>
            )}
            <Link to="/app/batches" className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-primary-dark">{P.seeBatches}</Link>
          </div>
        ) : (
          <fieldset className="mt-5 rounded-xl border-[1.5px] border-border p-4" disabled={busy !== null}>
            <legend className="px-2 text-[13px] font-bold">{P.checkTitle}</legend>
            <div className="flex flex-wrap gap-4">
              {needsTemp && (
                <div>
                  <label htmlFor={`t-${proposal.id}`} className="mb-1 block text-[12px] font-medium">{P.temp}<span className="text-danger"> *</span></label>
                  <input id={`t-${proposal.id}`} type="number" step="0.1" dir="ltr" value={temp} onChange={(e) => setTemp(e.target.value)} className={`${input} w-28`} />
                </div>
              )}
              <div>
                <label htmlFor={`p-${proposal.id}`} className="mb-1 block text-[12px] font-medium">{P.pickup}</label>
                <select id={`p-${proposal.id}`} value={pickup} onChange={(e) => setPickup(e.target.value)} className={input}>
                  {["60", "120", "180", "240"].map((m) => <option key={m} value={m}>{fill(P.pickupOption, { n: Number(m) / 60 })}</option>)}
                </select>
              </div>
            </div>
            <p className="mb-1.5 mt-4 text-[12px] font-medium">{P.allergens}</p>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => (
                <label key={a} className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-primary ${allergens.includes(a) ? "border-amber bg-amber-light text-amber" : "border-border bg-white text-muted-foreground"}`}>
                  <input type="checkbox" className="sr-only" checked={allergens.includes(a)} onChange={() => setAllergens((c) => (c.includes(a) ? c.filter((x) => x !== a) : [...c, a]))} />
                  {P.allergenNames[a] ?? a}
                </label>
              ))}
            </div>
            <label htmlFor={`n-${proposal.id}`} className="mb-1 mt-4 block text-[12px] font-medium">{P.note}</label>
            <textarea id={`n-${proposal.id}`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${input} w-full`} />
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg bg-surface p-3 text-[12px] leading-[1.6]">
              <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(140_55%_38%)]" />
              <span>{P.attest}</span>
            </label>
            {message && <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg bg-danger-light px-3 py-2 text-[12px] text-danger"><AlertTriangle size={14} aria-hidden="true" />{message}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" disabled={!ready} onClick={() => void approve()} className="rounded-lg bg-primary px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50">
                {busy === "approve" ? (stage === "screen" ? P.stage.screen : stage === "match" ? P.stage.match : P.stage.decide) : fill(P.approve, { n: total })}
              </button>
              <button type="button" onClick={() => setDeclining((v) => !v)} className="rounded-lg border border-danger px-5 py-2.5 text-[13px] font-semibold text-danger transition-colors hover:bg-danger-light">{P.decline}</button>
              {!attested && <span className="text-[11px] text-muted-foreground">{P.needAttest}</span>}
            </div>
            {declining && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-danger bg-danger-light/60 p-3">
                <p className="text-[12px] text-danger">{P.declineHelp}</p>
                <button type="button" disabled={busy !== null} onClick={() => void decline()} className="rounded-lg bg-danger px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-60">{busy === "decline" ? P.working : P.confirmDecline}</button>
              </div>
            )}
          </fieldset>
        )}
      </div>
    </article>
  );
}
