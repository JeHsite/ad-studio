"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CatalogProduct } from "@/lib/catalog";
import { imgUrl, ProductFinder } from "../ProductFinder";
import { Icon } from "../../_brand/Icon";

const ils = (n: number | null) => (n == null ? "" : `₪${n.toLocaleString("he-IL", { maximumFractionDigits: 2 })}`);

const GOALS = [
  { id: "website", label: "מכירות באתר", he: "קנייה באתר (דף המוצר)" },
  { id: "whatsapp", label: "הודעות בוואטסאפ", he: "שיחות בוואטסאפ" },
  { id: "lead_form", label: "טופס לידים", he: "טופס לידים בפייסבוק" },
] as const;

/** שולח לסער בקשה מוכנה ופותח את החלון שלו */
const askSaar = (businessId: string, text: string) => dispatchEvent(new CustomEvent("saar:open", { detail: { text, send: true, businessId } }));

/** סביבת העבודה של מוצר אחד: מעצבים ביחד עם סער, מכינים קמפיין, סרטון או פוסט */
export function ProductStudio({ businessId, productId }: { businessId: string; productId?: string }) {
  const [p, setP] = useState<CatalogProduct | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [biz, setBiz] = useState<string>("");
  const [main, setMain] = useState(0);
  const [aspect, setAspect] = useState<"4:5" | "9:16" | "1:1">("4:5");
  const [goal, setGoal] = useState<(typeof GOALS)[number]["id"]>("website");
  const [budget, setBudget] = useState("40");
  const [area, setArea] = useState("כל הארץ");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/businesses")
      .then((r) => r.json())
      .then((d: { businesses: { id: string; name: string }[] }) => setBiz(d.businesses?.find((b) => b.id === businessId)?.name ?? ""))
      .catch(() => {});
    try {
      localStorage.setItem("saar_dock_biz", businessId);
    } catch {
      /* לא נורא */
    }
  }, [businessId]);

  useEffect(() => {
    setP(null);
    setErr(null);
    setMain(0);
    setSent(null);
    if (!productId) return;
    fetch(`/api/admin/products?business_id=${businessId}&id=${encodeURIComponent(productId)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "המוצר לא נמצא");
        setP(j.product);
      })
      .catch((e: Error) => setErr(e.message));
  }, [businessId, productId]);

  if (!productId)
    return (
      <main className="wrap">
        <div className="pagehead">
          <div>
            <h1>מוצר מהאתר</h1>
            <p>מחפשים מוצר{biz ? ` של ${biz}` : ""}, ומשם מעצבים ביחד עם סער או מכינים קמפיין</p>
          </div>
          <Link href="/studio" className="small">חזרה לסטודיו ←</Link>
        </div>
        <ProductFinder businessId={businessId} limit={24} autoFocus />
      </main>
    );

  const price = p ? p.sale_price ?? p.price : null;
  const g = GOALS.find((x) => x.id === goal)!;

  function campaign() {
    if (!p) return;
    const b = Math.max(10, Number(budget) || 40);
    const text = `תעשה קמפיין למוצר "${p.name}" (${p.url}). יעד: ${g.he}. תקציב: ${b} ₪ ליום. אזור: ${area.trim() || "כל הארץ"}.${note.trim() ? ` ${note.trim()}.` : ""} תכין 3 גרסאות שונות באמת עם תמונת המוצר מהאתר, ותשלח טיוטת קמפיין לאישור.`;
    askSaar(businessId, text);
    setSent("סער מכין את הקמפיין בחלון שנפתח. הגרסאות וכפתור האישור יופיעו שם.");
  }

  return (
    <main className="wrap pstudio">
      <div className="pagehead">
        <div>
          <p className="small muted" style={{ margin: 0 }}>
            <Link href="/studio">סטודיו</Link> · {biz || "לקוח"} · מוצר מהאתר
          </p>
          <h1>{p?.name ?? (err ? "המוצר לא נמצא" : "טוען…")}</h1>
        </div>
      </div>

      {err && (
        <div className="card">
          <p className="bad">{err}</p>
          <ProductFinder businessId={businessId} />
        </div>
      )}

      {p && (
        <>
          <section className="pstudio-top card">
            <div className="pstudio-gallery">
              <div className="pstudio-main">{p.images[main] ? <img src={imgUrl(p.images[main])} alt={p.name} /> : <span aria-hidden><Icon name="bag" size={40} /></span>}</div>
              {p.images.length > 1 && (
                <div className="pstudio-thumbs" role="group" aria-label="תמונות המוצר">
                  {p.images.slice(0, 8).map((u, i) => (
                    <button key={u} type="button" className={i === main ? "on" : ""} aria-pressed={i === main} onClick={() => setMain(i)}>
                      <img src={imgUrl(u)} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="pstudio-info">
              <div className="pstudio-price">
                {p.sale_price != null ? (
                  <>
                    <s>{ils(p.price)}</s> <b>{ils(p.sale_price)}</b> <span className="chip ok">מבצע</span>
                  </>
                ) : (
                  <b>{ils(p.price) || "בלי מחיר באתר"}</b>
                )}
                {p.in_stock === false && <span className="chip no">אזל מהמלאי</span>}
              </div>
              {p.category && <p className="small muted" style={{ margin: 0 }}>{p.category}</p>}
              {p.description && <p className="pstudio-desc">{p.description}</p>}
              <a href={p.url} target="_blank" rel="noreferrer" className="small">לדף המוצר באתר ↗</a>
            </div>
          </section>

          <h2 className="pstudio-h">מה עושים עם המוצר?</h2>
          <div className="pstudio-actions">
            <div className="card pstudio-card">
              <span className="hub-item-ico" aria-hidden><Icon name="image" size={18} /></span>
              <h3>לעצב ביחד עם סער</h3>
              <p className="small muted">העורך נפתח עם תמונת המוצר, השם והמחיר. כותבים לסער מה לשנות, והוא משנה על המסך. מבקשים 3 כיוונים ובוחרים.</p>
              <div className="row" style={{ gap: 6 }} role="group" aria-label="גודל">
                {(["4:5", "9:16", "1:1"] as const).map((a) => (
                  <button key={a} type="button" className={`ghost sm ${aspect === a ? "on" : ""}`} aria-pressed={aspect === a} onClick={() => setAspect(a)}>
                    {a === "4:5" ? "פיד 4:5" : a === "9:16" ? "סטורי 9:16" : "ריבוע 1:1"}
                  </button>
                ))}
              </div>
              <Link className="btn" href={`/dashboard/${businessId}/design?product=${encodeURIComponent(p.id)}&aspect=${aspect}&tool=saar${main ? `&image=${encodeURIComponent(p.images[main])}` : ""}`}>
                <Icon name="spark" size={15} /> פתיחת העורך עם סער
              </Link>
            </div>

            <div className="card pstudio-card">
              <span className="hub-item-ico" aria-hidden><Icon name="rocket" size={18} /></span>
              <h3>קמפיין למוצר</h3>
              <p className="small muted">סער מכין 3 גרסאות מודעה מהתמונה האמיתית, קהל ותקציב, ושולח טיוטה לאישור. שום דבר לא עולה בלי אישור.</p>
              <div className="pstudio-goal" role="radiogroup" aria-label="מטרת הקמפיין">
                {GOALS.map((x) => (
                  <label key={x.id} className={goal === x.id ? "on" : ""}>
                    <input type="radio" name="goal" value={x.id} checked={goal === x.id} onChange={() => setGoal(x.id)} />
                    {x.label}
                  </label>
                ))}
              </div>
              <div className="pstudio-row">
                <label className="f">
                  תקציב ליום (₪)
                  <input type="number" inputMode="numeric" min={10} value={budget} onChange={(e) => setBudget(e.target.value)} />
                </label>
                <label className="f">
                  אזור
                  <input type="text" value={area} onChange={(e) => setArea(e.target.value)} placeholder="כל הארץ / תל אביב" />
                </label>
              </div>
              <label className="f">
                משהו שחשוב להדגיש (רשות)
                <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={price ? `למשל: המחיר ${ils(price)}, משלוח מהיר` : "למשל: עבודת יד, מתנה לחג"} />
              </label>
              <button type="button" onClick={campaign}><Icon name="rocket" size={15} /> סער, תכין קמפיין</button>
              {sent && <p className="small" role="status">{sent}</p>}
            </div>

            <div className="card pstudio-card">
              <span className="hub-item-ico" aria-hidden><Icon name="spark" size={18} /></span>
              <h3>עוד דברים</h3>
              <div className="pstudio-more">
                <button type="button" className="ghost" onClick={() => askSaar(businessId, `תכין 3 גרסאות שונות של מודעה למוצר "${p.name}" ${p.url} עם תמונת המוצר מהאתר`)}>🧪 3 גרסאות מודעה</button>
                <button type="button" className="ghost" onClick={() => askSaar(businessId, `תעשה סרטון קצר לרילס על המוצר "${p.name}" ${p.url}`)}><Icon name="video" size={15} /> סרטון קצר לרילס</button>
                <button type="button" className="ghost" onClick={() => askSaar(businessId, `תכין פוסט לרשתות על המוצר "${p.name}" ${p.url} עם תמונת המוצר, ותשלח לאישור`)}><Icon name="megaphone" size={15} /> פוסט לכל הרשתות</button>
              </div>
            </div>
          </div>

          <h2 className="pstudio-h">מוצר אחר</h2>
          <ProductFinder businessId={businessId} current={p.id} />
        </>
      )}
    </main>
  );
}
