"use client";

import Link from "next/link";
import { Icon } from "../../_brand/Icon";
import { useEffect, useState } from "react";
import type { AssetInfo } from "@/lib/db/repo";
import { VideoTab } from "./VideoTab";

/** מרכז היצירה: מודעות ותמונות + סרטונים, במקום אחד */
export function CreateTab({ businessId }: { businessId: string }) {
  const [ads, setAds] = useState<AssetInfo[] | null>(null);
  useEffect(() => {
    fetch(`/api/admin/ads?business_id=${businessId}`).then((r) => r.json()).then((d) => setAds(d.ads ?? [])).catch(() => setAds([]));
  }, [businessId]);
  const saar = (text: string) => dispatchEvent(new CustomEvent("saar:open", { detail: { text } }));

  return (
    <>
      <div className="create-hero">
        <Link href={`/dashboard/${businessId}/design`} className="create-big">
          <span aria-hidden className="cb-ico"><Icon name="image" size={22} /></span>
          <b>מודעה / תמונה חדשה</b>
          <small>תבניות, תמונות מהקטלוג, טקסט וצבעי המותג. תצוגה חיה.</small>
        </Link>
        <a href="#new-video" className="create-big" onClick={(e) => { e.preventDefault(); document.getElementById("new-video")?.scrollIntoView({ behavior: "smooth" }); }}>
          <span aria-hidden className="cb-ico"><Icon name="video" size={22} /></span>
          <b>סרטון חדש</b>
          <small>מרעיון, מפורמט או מסרטון שאוהבים. עריכה בציר זמן.</small>
        </a>
        <button type="button" className="create-big ai" onClick={() => saar("תכין לי ")}>
          <span aria-hidden className="cb-ico"><Icon name="spark" size={22} /></span>
          <b>לבקש מסער</b>
          <small>&quot;תכין מודעה למבצע של שישי&quot;: סער עושה הכל ושולח לאישור.</small>
        </button>
      </div>

      <div className="card">
        <h2>מודעות ותמונות {ads?.length ? <span className="count">({ads.length})</span> : null}</h2>
        {!ads ? <p className="muted">טוען…</p> : ads.length === 0 ? (
          <p className="muted">עוד אין מודעות. אפשר ליצור בעורך, או לבקש מסער.</p>
        ) : (
          <div className="ad-gallery">
            {ads.map((a) => (
              <figure key={a.id} className="ad-item">
                <img src={`/api/files/${a.id}`} alt={String(a.meta.headline ?? "")} loading="lazy" />
                <figcaption>
                  <span className="small" title={String(a.meta.headline ?? "")}>{String(a.meta.headline ?? "מודעה")}</span>
                  <span className="ad-actions">
                    {a.meta.editor ? <Link href={`/dashboard/${businessId}/design?asset=${a.id}`} title="עריכה" aria-label="עריכה"><Icon name="edit" size={15} /></Link> : null}
                    <a href={`/api/files/${a.id}`} download={`ad-${a.id}.png`} title="הורדה" aria-label="הורדה"><Icon name="download" size={15} /></a>
                    <button type="button" title="פרסום" aria-label="פרסום" onClick={() => saar(`תפרסם את המודעה (image_asset_id: ${a.id}) ב`)}><Icon name="megaphone" size={15} /></button>
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>

      <div id="new-video">
        <VideoTab businessId={businessId} />
      </div>
    </>
  );
}
