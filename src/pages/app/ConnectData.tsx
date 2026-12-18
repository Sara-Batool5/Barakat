import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ClipboardCopy, Download, FileUp, KeyRound, Sparkles } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { analyzeRows, createKey, demoFeed, loadConnection, saveSettings, type Connection, type Summary } from "../../data/connect";
import { useLang } from "../../i18n/LanguageContext";
import { fill, timeAgo } from "../../lib/format";
import { parseCsv, sampleCsv, type CsvTable } from "../../lib/csv";

const card = "rounded-[14px] border-[1.5px] border-border bg-white p-6";
const input = "rounded-lg border-[1.5px] border-border bg-white px-3.5 py-2.5 text-[13px] focus:border-primary focus:outline-none";
const primary = "inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-60";
const secondary = "inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-[13px] font-semibold text-foreground transition-colors hover:border-foreground disabled:opacity-60";

export default function ConnectData() {
  const { t, lang } = useLang();
  const C = t.connect;
  const { user } = useAuth();
  const [conn, setConn] = useState<Connection | null>(null);
  const [closesAt, setClosesAt] = useState("23:00");
  const [minPortions, setMinPortions] = useState("5");
  const [table, setTable] = useState<CsvTable | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ from: string; summary: Summary } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const live = user?.mode === "supabase";

  const load = useCallback(async () => {
    if (!user || user.mode !== "supabase") return;
    try {
      const c = await loadConnection(user);
      setConn(c);
      if (c) {
        setClosesAt(c.closesAt);
        setMinPortions(String(c.minPortions));
      }
    } catch (e) {
      console.error(e);
    }
  }, [user?.id, user?.restaurantId, user?.mode]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!user) return null;
  const fail = (code: string) => setError(C.errors[code] ?? C.errors.upstream);

  const onFile = async (file: File | undefined) => {
    setError(null);
    setResult(null);
    if (!file) return;
    if (file.size > 2_000_000) return setError(C.errors.tooBig);
    const parsed = parseCsv(await file.text());
    if (parsed.rows.length === 0) return setError(C.errors.emptyFile);
    setFileName(file.name);
    setTable(parsed);
  };

  const find = async () => {
    if (!table) return;
    setBusy("file");
    setError(null);
    const r = await analyzeRows(table.rows.slice(0, 300));
    setBusy(null);
    if (r.ok) setResult({ from: "file", summary: r.data });
    else fail(r.code);
    void load();
  };
  const simulate = async () => {
    setBusy("demo");
    setError(null);
    setResult(null);
    const r = await demoFeed();
    setBusy(null);
    if (r.ok) setResult({ from: "demo", summary: r.data });
    else fail(r.code);
    void load();
  };
  const makeKey = async () => {
    setBusy("key");
    setError(null);
    const r = await createKey();
    setBusy(null);
    if (r.ok) setNewKey(r.data.key);
    else fail(r.code);
    void load();
  };
  const saveSet = async () => {
    setBusy("settings");
    setError(null);
    setMessage(null);
    const r = await saveSettings(closesAt, Number(minPortions));
    setBusy(null);
    if (r.ok) setMessage(C.settings.saved);
    else fail(r.code);
    void load();
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([sampleCsv()], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "kitchen-data-sample.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const copyKey = async () => {
    if (!newKey) return;
    try {
      await navigator.clipboard.writeText(newKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* the key is on screen to copy by hand */
    }
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const curl = `curl -X POST ${origin}/api/connect \\\n  -H "x-api-key: ${newKey ?? "brk_your_key"}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"items":[{"name":"Chicken biryani","prepared":120,"sold":74,"prepared_at":"15:30","expected_per_hour":5}]}'`;

  return (
    <>
      <h1 className="text-[28px] font-extrabold tracking-[-0.04em]">{C.title}</h1>
      <p className="mt-2 max-w-[700px] text-[14px] font-light leading-[1.8] text-muted-foreground">{C.sub}</p>

      <ol className="mt-5 grid gap-3 sm:grid-cols-3">
        {C.steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-[14px] border border-border bg-white p-4">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-[12px] font-bold text-white">{i + 1}</span>
            <div>
              <p className="text-[13px] font-bold">{s.title}</p>
              <p className="mt-0.5 text-[12px] font-light leading-[1.6] text-muted-foreground">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>

      {!live && <p className="mt-5 rounded-lg bg-amber-light px-4 py-3 text-[13px] text-amber">{C.errors.local}</p>}
      {error && <p role="alert" className="mt-5 rounded-lg bg-danger-light px-4 py-3 text-[13px] text-danger">{error}</p>}

      {result && (
        <section role="status" className={`mt-5 rounded-[14px] border-[1.5px] p-5 ${result.summary.proposalId ? "border-primary bg-primary-light/50" : "border-amber bg-amber-light"}`}>
          <p className="flex items-center gap-2 text-[14px] font-bold">
            {result.summary.proposalId && <CheckCircle2 size={16} className="text-primary" aria-hidden="true" />}
            {result.summary.proposalId ? fill(C.result.found, { portions: result.summary.totalPortions, items: result.summary.candidates }) : result.summary.belowThreshold ? fill(C.result.below, { portions: result.summary.totalPortions, min: minPortions }) : C.result.none}
          </p>
          {result.summary.unreadRows > 0 && <p className="mt-1 text-[12px] text-muted-foreground">{fill(C.result.unread, { n: result.summary.unreadRows })}</p>}
          {result.summary.proposalId ? (
            <Link to="/app/proposals" className={`${primary} mt-3`}>{C.result.review}</Link>
          ) : (
            result.summary.skippedList.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {result.summary.skippedList.slice(0, 6).map((s, i) => (
                  <li key={i} className="text-[12px] font-light text-muted-foreground"><span className="font-semibold text-foreground">{s.name}:</span> {fill(C.skipped[s.code] ?? s.code, s.params as Record<string, string | number>)}</li>
                ))}
              </ul>
            )
          )}
        </section>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <h2 className="flex items-center gap-2 text-[15px] font-bold"><FileUp size={16} className="text-primary" aria-hidden="true" />{C.file.title}</h2>
          <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{C.file.help}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="sr-only" id="csvfile" onChange={(e) => void onFile(e.target.files?.[0])} />
            <label htmlFor="csvfile" className={`${secondary} cursor-pointer`}>{C.file.choose}</label>
            <button type="button" onClick={download} className={secondary}><Download size={14} aria-hidden="true" />{C.file.sample}</button>
          </div>
          {table && (
            <div className="mt-4">
              <p className="text-[12px] font-medium">{fileName} · {fill(C.file.rows, { n: table.rows.length })}</p>
              <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[420px] text-start text-[11px]">
                  <thead><tr className="bg-surface-raised">{table.headers.slice(0, 7).map((h) => <th key={h} scope="col" className="px-2.5 py-1.5 text-start font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{table.rows.slice(0, 4).map((r, i) => <tr key={i} className="border-t border-border/70">{table.headers.slice(0, 7).map((h) => <td key={h} className="px-2.5 py-1.5 font-light">{r[h]}</td>)}</tr>)}</tbody>
                </table>
              </div>
              <button type="button" disabled={busy !== null || !live} onClick={() => void find()} className={`${primary} mt-3`}><Sparkles size={14} aria-hidden="true" />{busy === "file" ? C.working : C.file.find}</button>
            </div>
          )}
          <p className="mt-4 text-[11px] font-light leading-[1.7] text-muted-foreground">{C.file.columns}</p>
        </section>

        <section className={card}>
          <h2 className="flex items-center gap-2 text-[15px] font-bold"><KeyRound size={16} className="text-primary" aria-hidden="true" />{C.api.title}</h2>
          <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{C.api.help}</p>
          <button type="button" disabled={busy !== null || !live} onClick={() => void makeKey()} className={`${secondary} mt-4`}>{conn?.keyPrefix || newKey ? C.api.regenerate : C.api.create}</button>
          {conn?.keyPrefix && !newKey && <p className="mt-2 text-[11px] text-muted-foreground">{fill(C.api.existing, { prefix: conn.keyPrefix })}</p>}
          {newKey && (
            <div className="mt-3 rounded-lg border border-primary bg-primary-light/50 p-3">
              <p className="text-[11px] font-semibold text-primary">{C.api.once}</p>
              <p className="mt-1 break-all font-mono-label text-[12px]" dir="ltr">{newKey}</p>
              <button type="button" onClick={() => void copyKey()} className={`${secondary} mt-2 !px-3 !py-1.5 !text-[11px]`}><ClipboardCopy size={12} aria-hidden="true" />{copied ? C.api.copied : C.api.copy}</button>
            </div>
          )}
          <p className="mt-4 text-[11px] font-semibold">{C.api.example}</p>
          <pre className="mt-1 overflow-x-auto rounded-lg bg-surface-raised p-3 text-[10.5px] leading-[1.6]" dir="ltr">{curl}</pre>
          <p className="mt-2 text-[11px] font-light leading-[1.7] text-muted-foreground">{C.api.note}</p>
        </section>

        <section className={card}>
          <h2 className="flex items-center gap-2 text-[15px] font-bold"><Sparkles size={16} className="text-primary" aria-hidden="true" />{C.demo.title}</h2>
          <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{C.demo.help}</p>
          <button type="button" disabled={busy !== null || !live} onClick={() => void simulate()} className={`${primary} mt-4`}>{busy === "demo" ? C.working : C.demo.run}</button>
        </section>

        <section className={card}>
          <h2 className="text-[15px] font-bold">{C.settings.title}</h2>
          <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{C.settings.help}</p>
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <div>
              <label htmlFor="closes" className="mb-1.5 block text-[12px] font-medium">{C.settings.closes}</label>
              <input id="closes" type="time" dir="ltr" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} className={input} />
            </div>
            <div>
              <label htmlFor="minp" className="mb-1.5 block text-[12px] font-medium">{C.settings.min}</label>
              <input id="minp" type="number" min={1} max={500} dir="ltr" value={minPortions} onChange={(e) => setMinPortions(e.target.value)} className={`${input} w-24`} />
            </div>
            <button type="button" disabled={busy !== null || !live} onClick={() => void saveSet()} className={secondary}>{busy === "settings" ? C.working : C.settings.save}</button>
          </div>
          {message && <p role="status" className="mt-2 text-[12px] font-medium text-primary">{message}</p>}
          {conn?.lastSyncAt && <p className="mt-3 text-[11px] text-muted-foreground">{fill(C.settings.lastSync, { when: timeAgo(conn.lastSyncAt, lang) })}</p>}
        </section>
      </div>
    </>
  );
}
