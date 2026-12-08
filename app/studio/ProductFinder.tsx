"use client";

import Link from "next/link";
import { Icon } from "../_brand/Icon";
import { useEffect, useRef, useState } from "react";
import type { CatalogProduct } from "@/lib/catalog";

interface Resp {
  status: { status: string; total: number };
  total: number;
  items: CatalogProduct[];
}

const ils = (n: number | null) => (n == null ? "" : `₪${n.toLocaleString("he-IL", { maximumFractionDigits: 2 })}`);
export const imgUrl = (u: string) => (u.startsWith("/") ? u : `/api/img?url=${encodeURIComponent(u)}`);

/** חיפוש מוצר מהאתר שנסרק, בתוך הסטודיו. לחיצה על מוצר פותחת את סביבת העבודה שלו */
export function ProductFinder({ businessId, limit = 8, autoFocus, current }: { businessId: string; limit?: number; autoFocus?: boolean; current?: string }) {
  const [q, setQ] = useState("");
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!businessId) return;
    const n = ++seq.current;
    const t = setTimeout(() => {
      fetch(`/api/admin/products?business_id=${businessId}&limit=${limit}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("החיפוש נכשל"))))
        .then((j: Resp) => n === seq.current && (setD(j), setErr(null)))
        .catch((e: Error) => n === seq.current && setErr(e.message));
    }, 220);
    return () => clearTimeout(t);
  }, [businessId, q, limit]);

  async function scan() {
    setMsg(null);
    const r = await fetch("/api/admin/products", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? "הסריקה התחילה. זה לוקח כמה דקות, המוצרים יופיעו כאן." : j.error ?? "הסריקה לא התחילה");
  }

  const empty = d && !d.status.total;
  return (
    <div className="pfind">
      <div className="pfind-bar">
        <span aria-hidden><Icon name="search" size={17} /></span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={empty ? "הקטלוג עוד לא נסרק" : `חיפוש מוצר מהאתר${d?.status.total ? ` (${d.status.total.toLocaleString("he-IL")} מוצרים)` : ""}: שם, קטגוריה, מק״ט…`}
          aria-label="חיפוש מוצר מהאתר"
          autoFocus={autoFocus}
          disabled={!!empty}
        />
      </div>
      {err && <p className="small bad">{err}</p>}
      {empty && (
        <div className="pfind-empty">
          {d.status.status === "running" ? (
            <p className="small muted"><span className="spinner" /> סורק את האתר… המוצרים יופיעו כאן בעוד כמה דקות.</p>
          ) : (
            <>
              <p className="small muted" style={{ margin: 0 }}>עוד לא סרקנו את המוצרים באתר של הלקוח.</p>
              <button type="button" className="sm" onClick={scan}>לסרוק את כל המוצרים באתר</button>
              <Link href={`/dashboard/${businessId}#products`} className="small">או להוסיף כתובת אתר בכרטיס הלקוח</Link>
            </>
          )}
          {msg && <p className="small">{msg}</p>}
        </div>
      )}
      {d && d.items.length > 0 && (
        <>
          <div className="pfind-grid">
            {d.items.map((p) => (
              <Link key={p.id} href={`/studio/product?b=${businessId}&p=${encodeURIComponent(p.id)}`} className={`pfind-item${current === p.id ? " on" : ""}`} title={p.name}>
                <span className="pfind-img">
                  {p.images[0] ? <img src={imgUrl(p.images[0])} alt="" loading="lazy" /> : <span aria-hidden><Icon name="bag" size={26} /></span>}
                  {p.sale_price != null && <i className="prod-badge">מבצע</i>}
                </span>
                <b>{p.name}</b>
                <small>{p.sale_price != null ? <><s>{ils(p.price)}</s> {ils(p.sale_price)}</> : ils(p.price)}</small>
              </Link>
            ))}
          </div>
          {d.total > d.items.length && <p className="small muted" style={{ margin: "6px 0 0" }}>מוצגים {d.items.length} מתוך {d.total.toLocaleString("he-IL")}. אפשר לחדד את החיפוש.</p>}
        </>
      )}
      {d && d.status.total > 0 && d.items.length === 0 && <p className="small muted">לא מצאתי מוצר כזה. אפשר לנסות מילה אחרת.</p>}
    </div>
  );
}
