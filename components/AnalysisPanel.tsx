"use client";

import type { SiteAnalysis } from "@/lib/types";

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`chip ${ok ? "ok" : "no"}`}>{ok ? "✓" : "✗"} {label}</span>;
}

export function AnalysisPanel({ site }: { site: SiteAnalysis }) {
  const t = site.tracking;
  const noTracking = !t.metaPixel && !t.googleTag && !t.googleTagManager && !t.tiktokPixel;
  return (
    <div className="card">
      <h2>מה מצאתי באתר: {site.siteName}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{site.description}</p>

      <div className="grid3">
        <div>
          <label className="f">פלטפורמה</label>
          <div>{site.platform}</div>
        </div>
        <div>
          <label className="f">מוצרים שנסרקו</label>
          <div>
            {site.products.length}
            {site.priceRange ? ` · ${site.priceRange.min}–${site.priceRange.max} ₪` : ""}
          </div>
        </div>
        <div>
          <label className="f">ערוצי קשר</label>
          <div className="row small">
            {site.contact.whatsapp && <span className="chip">WhatsApp</span>}
            {site.contact.instagram && <span className="chip">Instagram</span>}
            {site.contact.facebook && <span className="chip">Facebook</span>}
            {site.contact.tiktok && <span className="chip">TikTok</span>}
            {site.contact.phones.map((p) => (
              <span className="chip" key={p}>{p}</span>
            ))}
          </div>
        </div>
      </div>

      <h3>בדיקת מעקב המרות</h3>
      <div className="row">
        <Flag ok={t.metaPixel} label="Meta Pixel" />
        <Flag ok={t.googleTag} label="Google Tag / GA4" />
        <Flag ok={t.googleTagManager} label="Tag Manager" />
        <Flag ok={t.tiktokPixel} label="TikTok Pixel" />
      </div>
      {noTracking && (
        <div className="why">
          <b>זה החסם הראשון. </b>
          לא נמצא אף כלי מדידה באתר. בלי פיקסל, Meta ו-Google לא יודעים מי קנה, ולכן לא יכולים ללמוד למי להראות את המודעות.
          לפני שמוציאים שקל על פרסום מתקינים פיקסל ובודקים שהוא רושם אירועים. זו גם נקודת מכירה מצוינת מול הלקוח.
        </div>
      )}

      {site.products.length > 0 && (
        <>
          <h3>מוצרים</h3>
          <div className="products">
            {site.products.slice(0, 18).map((p) => (
              <a className="product" key={p.url} href={p.url} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "none" }}>
                {p.images[0] && <img src={p.images[0]} alt={p.name} loading="lazy" />}
                <div>
                  {p.name}
                  {p.price ? <div className="muted">{p.price} ₪</div> : null}
                </div>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
