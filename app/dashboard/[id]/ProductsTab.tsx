"use client";

import { getJson, LoadFail } from "../../_brand/load";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CatalogProduct, CatalogStatus } from "@/lib/catalog";
import { Icon } from "../../_brand/Icon";

interface Resp {
  status: CatalogStatus & { total: number };
  categories: string[];
  total: number;
  items: CatalogProduct[];
}

const METHOD: Record<string, string> = { shopify: "Shopify", woocommerce: "WooCommerce", sitemap: "מפת האתר", none: "לא נמצאו מוצרים" };
const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "עכשיו" : m < 60 ? `לפני ${m} דק׳` : m < 1440 ? `לפני ${Math.round(m / 60)} שע׳` : `לפני ${Math.round(m / 1440)} ימים`;
};
const ils = (n: number | null) => (n == null ? "" : `₪${n.toLocaleString("he-IL", { maximumFractionDigits: 2 })}`);

/** פותח את סער הצף עם בקשה מוכנה על המוצר */
const askSaar = (text: string) => dispatchEvent(new CustomEvent("saar:open", { detail: { text } }));

export function ProductsTab({ businessId, website }: { businessId: string; website?: string }) {
  const [d, setD] = useState<Resp | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [max, setMax] = useState("");
  const [sale, setSale] = useState(false);
  const [url, setUrl] = useState(website ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [limit, setLimit] = useState(48);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ business_id: businessId, limit: String(limit) });
    if (q.trim()) p.set("q", q.trim());
    if (cat) p.set("category", cat);
    if (max) p.set("max", max);
    if (sale) p.set("sale", "1");
    try {
      setD(await getJson<Resp>(`/api/admin/products?${p}`));
      setLoadErr(null);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "שגיאה");
    }
  }, [businessId, q, cat, max, sale, limit]);

  // חיפוש תוך כדי הקלדה (השהיה קצרה)
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, 250);
  }, [load]);

  // בזמן סריקה: רענון כל 5 שניות
  useEffect(() => {
    if (d?.status.status !== "running") return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [d?.status.status, load]);

  async function rescan() {
    setMsg(null);
    const r = await fetch("/api/admin/products", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId, url: url || undefined }) });
    const j = await r.json();
    if (!r.ok) return setMsg(j.error);
    setMsg(j.result === "already_running" ? "הסריקה כבר רצה" : "הסריקה התחילה. זה לוקח כמה דקות, הדף מתעדכן לבד.");
    load();
  }

  if (!d) return loadErr ? <LoadFail title="לא הצלחתי לטעון את המוצרים" msg={loadErr} onRetry={load} /> : <div className="card"><p className="muted">טוען…</p></div>;
  const st = d.status;
  const running = st.status === "running";

  return (
    <div className="card">
      <div className="prod-head">
        <div>
          <h2 style={{ margin: 0 }}>מוצרים {st.total ? <span className="count">({st.total.toLocaleString("he-IL")})</span> : null}</h2>
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            {running ? (
              <><span className="spinner" /> סורק את כל המוצרים באתר… ({st.total} עד עכשיו)</>
            ) : st.status === "done" ? (
              <>נסרק {ago(st.finished_at)} · {METHOD[st.method ?? ""] ?? st.method}</>
            ) : st.status === "failed" ? (
              <span className="bad">הסריקה נכשלה: {st.error}</span>
            ) : (
              "הקטלוג עוד לא נסרק"
            )}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {!website && <input type="text" dir="ltr" placeholder="כתובת האתר" value={url} onChange={(e) => setUrl(e.target.value)} style={{ width: 220 }} />}
          <button type="button" className={st.total ? "ghost" : ""} disabled={running} onClick={rescan}>{st.total ? "סריקה מחדש" : "לסרוק את כל המוצרים"}</button>
        </div>
      </div>
      {msg && <div className="why small">{msg}</div>}

      {st.total > 0 && (
        <>
          <div className="prod-filters">
            <input type="search" placeholder="חיפוש: שם, קטגוריה, מק״ט…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש מוצר" autoFocus />
            <input type="number" inputMode="numeric" placeholder="עד מחיר ₪" value={max} onChange={(e) => setMax(e.target.value)} aria-label="מחיר מקסימלי" />
            <label className="tog"><input type="checkbox" checked={sale} onChange={(e) => setSale(e.target.checked)} /> במבצע</label>
          </div>
          {d.categories.length > 0 && (
            <div className="prod-cats" role="group" aria-label="קטגוריות">
              <button type="button" className={!cat ? "on" : ""} onClick={() => setCat("")}>הכל</button>
              {d.categories.map((c) => (
                <button key={c} type="button" className={cat === c ? "on" : ""} onClick={() => setCat(cat === c ? "" : c)}>{c}</button>
              ))}
            </div>
          )}
          <p className="small muted">{d.total.toLocaleString("he-IL")} תוצאות</p>
          <div className="prod-grid">
            {d.items.map((p) => (
              <article key={p.id} className="prod">
                <a href={p.url} target="_blank" rel="noreferrer" className="prod-img" title="פתיחה באתר">
                  {p.images[0] ? <img src={p.images[0]} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span><Icon name="bag" size={24} /></span>}
                  {p.sale_price != null && <span className="prod-badge">מבצע</span>}
                  {p.in_stock === false && <span className="prod-badge out">אזל</span>}
                </a>
                <div className="prod-body">
                  <b title={p.name}>{p.name}</b>
                  <span className="prod-price">
                    {p.sale_price != null ? <><s>{ils(p.price)}</s> {ils(p.sale_price)}</> : ils(p.price)}
                  </span>
                  {p.category && <span className="small muted prod-cat">{p.category}</span>}
                </div>
                <div className="prod-actions">
                  <button type="button" onClick={() => askSaar(`תכין מודעה למוצר "${p.name}" ${p.url}`)} title="מודעה"><Icon name="image" size={14} /> מודעה</button>
                  <button type="button" onClick={() => askSaar(`תעשה סרטון קצר לרילס על המוצר "${p.name}" ${p.url}`)} title="סרטון"><Icon name="video" size={14} /> סרטון</button>
                  <button type="button" onClick={() => askSaar(`תפרסם פוסט על "${p.name}" ${p.url} ב`)} title="פוסט"><Icon name="megaphone" size={14} /> פוסט</button>
                </div>
              </article>
            ))}
          </div>
          {d.items.length < d.total && (
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <button type="button" className="ghost" onClick={() => setLimit((l) => l + 48)}>עוד מוצרים</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
