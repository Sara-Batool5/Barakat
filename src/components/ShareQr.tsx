import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useLang } from "../i18n/LanguageContext";

/** Coordinator home: a link and QR code for judges, ready to paste into a slide. */
export function ShareQr() {
  const { t } = useLang();
  const Q = t.shareQr;
  const url = typeof window === "undefined" ? "" : window.location.origin;
  const [img, setImg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Loaded on demand so the QR library does not weigh on every page.
    import("qrcode")
      .then((m) => ((m as { default?: typeof m }).default ?? m).toDataURL(url, { width: 720, margin: 2, color: { dark: "#14532d", light: "#ffffff" } }))
      .then((u: string) => alive && setImg(u))
      .catch(() => alive && setImg(null));
    return () => {
      alive = false;
    };
  }, [url]);

  if (!url) return null;
  return (
    <section className="mt-6 flex flex-wrap items-center gap-5 rounded-[14px] border-[1.5px] border-border bg-white p-5" aria-label={Q.title}>
      <div className="grid h-[132px] w-[132px] shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-white">
        {img ? <img src={img} alt={Q.alt} width={132} height={132} /> : <span className="text-[11px] text-muted-foreground">…</span>}
      </div>
      <div className="min-w-[220px] flex-1">
        <p className="text-[14px] font-bold">{Q.title}</p>
        <p className="mt-1 text-[12px] font-light leading-[1.7] text-muted-foreground">{Q.help}</p>
        <p className="mt-2 break-all text-[12px] font-semibold text-primary" dir="ltr">{url}</p>
        {img && (
          <a href={img} download="barakat-demo-qr.png" className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3.5 py-2 text-[12px] font-semibold text-foreground transition-colors hover:border-foreground">
            <Download size={14} aria-hidden="true" />
            {Q.download}
          </a>
        )}
      </div>
    </section>
  );
}
