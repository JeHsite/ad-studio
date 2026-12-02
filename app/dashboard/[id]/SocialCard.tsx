"use client";

import { getJson } from "../../_brand/load";
import { useCallback, useEffect, useState } from "react";

interface Acc { id: string; platform: string; username?: string; name?: string; picture?: string | null; url?: string; needs_reconnect: boolean }
interface Data { configured: boolean; platforms: { id: string; name: string }[]; accounts: Acc[]; error?: string }

const ICON: Record<string, string> = { instagram: "📸", facebook: "📘", tiktok: "🎵", youtube: "▶️", linkedin: "💼", twitter: "𝕏", threads: "🧵", pinterest: "📌", googlebusiness: "📍", bluesky: "🦋" };

/** רשתות חברתיות של הלקוח: מה מחובר, וקישורי חיבור (פותחים כאן או שולחים לבעל העסק) */
export function SocialCard({ businessId }: { businessId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => getJson<Data>(`/api/admin/social?business_id=${businessId}`).then(setD).catch((e: Error) => setErr(e.message)), [businessId]);
  useEffect(() => {
    load();
    // חזרה מחלון החיבור: מרעננים
    const onFocus = () => load();
    addEventListener("focus", onFocus);
    return () => removeEventListener("focus", onFocus);
  }, [load]);

  async function connect(platform: string) {
    setBusy(platform);
    setErr(null);
    const r = await fetch("/api/admin/social", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId, action: "connect", platform }) });
    const j = await r.json();
    setBusy(null);
    if (!r.ok) return setErr(j.error);
    setLinks((x) => ({ ...x, [platform]: j.link }));
  }
  async function disconnect(a: Acc) {
    if (!confirm(`לנתק את ${a.username ?? a.platform}?`)) return;
    await fetch("/api/admin/social", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId, action: "disconnect", account_id: a.id }) });
    load();
  }

  if (!d) return <div className="card"><h2>רשתות חברתיות</h2>{err ? <p className="err">{err} <button type="button" className="ghost sm" onClick={() => (setErr(null), load())}>נסה שוב</button></p> : <p className="muted">טוען…</p>}</div>;
  const byPlatform = (p: string) => d.accounts.filter((a) => a.platform === p);

  return (
    <div className="card">
      <h2>רשתות חברתיות</h2>
      <p className="small muted">
        כאן מחברים את החשבונות של הלקוח, ואז מספיק לכתוב לסער &quot;תפרסם את הסרטון בטיקטוק ובאינסטגרם&quot;. כל פרסום עובר אישור של בעל העסק.
      </p>
      {!d.configured && (
        <div className="why small">
          חיבור הרשתות עוד לא הופעל בסוכנות. מוסיפים ב-Vercel את <code>ZERNIO_API_KEY</code> (חשבון ב-zernio.com) ועושים Redeploy. עד אז פייסבוק ואינסטגרם עובדים דרך חיבור Meta, ושאר הרשתות במצב הדגמה.
        </div>
      )}
      {d.error && <div className="err">{d.error}</div>}
      {err && <div className="err">{err}</div>}
      <div className="soc-grid">
        {d.platforms.map((p) => {
          const accs = byPlatform(p.id);
          return (
            <div key={p.id} className={`soc ${accs.length ? "on" : ""}`}>
              <div className="soc-top">
                <span className="soc-ico" aria-hidden>{ICON[p.id] ?? "•"}</span>
                <b>{p.name}</b>
                {accs.length ? <span className={`chip ${accs.some((a) => a.needs_reconnect) ? "no" : "ok"}`}>{accs.some((a) => a.needs_reconnect) ? "לחבר מחדש" : "מחובר"}</span> : null}
              </div>
              {accs.map((a) => (
                <div key={a.id} className="soc-acc">
                  {a.picture ? <img src={a.picture} alt="" referrerPolicy="no-referrer" /> : null}
                  <a href={a.url} target="_blank" rel="noreferrer" dir="ltr">{a.username ? `@${a.username.replace(/^@/, "")}` : a.name}</a>
                  <button type="button" className="ghost sm" onClick={() => disconnect(a)}>ניתוק</button>
                </div>
              ))}
              {d.configured && (
                links[p.id] ? (
                  <div className="soc-link">
                    <a className="btn sm" href={links[p.id]} target="_blank" rel="noreferrer">פתיחת החיבור ↗</a>
                    <button type="button" className="ghost sm" onClick={() => navigator.clipboard?.writeText(links[p.id])}>העתקה לשליחה ללקוח</button>
                  </div>
                ) : (
                  <button type="button" className={accs.length ? "ghost sm" : "sm"} disabled={busy === p.id} onClick={() => connect(p.id)}>
                    {busy === p.id ? "…" : accs.length ? "+ עוד חשבון" : "חיבור"}
                  </button>
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
