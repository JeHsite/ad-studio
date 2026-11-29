"use client";

import { useState } from "react";
import type { Strategy } from "@/lib/schema";
import { CharCount, CopyBlock, CopyButton, Why } from "./ui";

const TABS = ["סקירה", "זוויות ו-Meta", "Google", "TikTok", "מעקב ושבוע ראשון"] as const;
type Tab = (typeof TABS)[number];

export function StrategyPanel({ s }: { s: Strategy }) {
  const [tab, setTab] = useState<Tab>("סקירה");
  const angleName = (id: string) => s.angles.find((a) => a.id === id)?.name ?? id;

  return (
    <div className="card">
      <h2>אסטרטגיית קמפיין</h2>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === "סקירה" && (
        <div>
          <p style={{ fontSize: 18, marginTop: 0 }}>{s.business.one_liner}</p>
          <div className="grid2">
            <div>
              <label className="f">ההצעה באתר</label>
              <div>{s.business.offer}</div>
            </div>
            <div>
              <label className="f">הצעה מומלצת לקמפיין (לאשר עם הלקוח)</label>
              <div>{s.business.suggested_offer}</div>
            </div>
            <div>
              <label className="f">מיצוב מחיר</label>
              <div>{s.business.price_positioning}</div>
            </div>
            <div>
              <label className="f">טון</label>
              <div>{s.business.tone}</div>
            </div>
          </div>
          <h3>יתרונות ייחודיים</h3>
          <ul className="clean">{s.business.usps.map((u) => <li key={u}>{u}</li>)}</ul>
          <h3>מה חסר באתר ופוגע בהמרות</h3>
          <ul className="clean">{s.business.gaps.map((u) => <li key={u}>{u}</li>)}</ul>
          <h3>קהלים</h3>
          <div className="grid3">
            {s.audiences.map((a) => (
              <div key={a.name} className="copy" style={{ whiteSpace: "normal" }}>
                <b>{a.name}</b>
                <div className="small">{a.who}</div>
                <div className="small"><span className="muted">כאבים:</span> {a.pains.join(" · ")}</div>
                <div className="small"><span className="muted">רצונות:</span> {a.desires.join(" · ")}</div>
                <div className="small muted">{a.meta_targeting_hint}</div>
              </div>
            ))}
          </div>
          <h3>מה לומדים מהמקרה הזה</h3>
          <ul className="clean">{s.lessons.map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      )}

      {tab === "זוויות ו-Meta" && (
        <div>
          <h3 style={{ marginTop: 0 }}>זוויות שיווקיות</h3>
          <div className="grid2">
            {s.angles.map((a) => (
              <div key={a.id} className="copy" style={{ whiteSpace: "normal" }}>
                <b>{a.name}</b> <span className="muted small">· {a.audience}</span>
                <div>{a.idea}</div>
                <div style={{ marginTop: 6 }}>הוק: <i>{a.hook}</i></div>
                <Why>{a.why}</Why>
              </div>
            ))}
          </div>

          <h3>מבנה הקמפיין ב-Meta</h3>
          <table className="t">
            <tbody>
              <tr><th>מטרה</th><td>{s.meta.objective}</td></tr>
              <tr><th>אירוע המרה</th><td>{s.meta.conversion_event}</td></tr>
              <tr><th>מבנה</th><td>{s.meta.structure}</td></tr>
              <tr><th>תקציב יומי</th><td>{s.meta.daily_budget_ils.min}–{s.meta.daily_budget_ils.max} ₪</td></tr>
              <tr><th>טירגוט</th><td>{s.meta.targeting}</td></tr>
            </tbody>
          </table>
          <Why>{s.meta.why}</Why>

          <h3>מודעות</h3>
          {s.meta.ads.map((ad, i) => (
            <div key={i} className="card" style={{ background: "var(--bg)" }}>
              <div className="muted small">זווית: {angleName(ad.angle_id)} · כפתור: {ad.cta_button}</div>
              <label className="f" style={{ marginTop: 8 }}>טקסט ראשי</label>
              <CopyBlock text={ad.primary_text} />
              <div className="grid2">
                <div>
                  <label className="f">כותרת</label>
                  <CopyBlock text={ad.headline} limit={40} />
                </div>
                <div>
                  <label className="f">תיאור</label>
                  <CopyBlock text={ad.description} limit={30} />
                </div>
              </div>
              <div className="small muted">ויזואל: {ad.visual}</div>
            </div>
          ))}
        </div>
      )}

      {tab === "Google" && (
        <div>
          <table className="t">
            <tbody>
              <tr><th>סוג קמפיין</th><td>{s.google.campaign_type}</td></tr>
              <tr><th>תקציב יומי</th><td>{s.google.daily_budget_ils.min}–{s.google.daily_budget_ils.max} ₪</td></tr>
            </tbody>
          </table>
          <Why>{s.google.why}</Why>
          <h3>כותרות (עד 30 תווים)</h3>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <span style={{ position: "relative" }}><CopyButton text={s.google.headlines.join("\n")} /></span>
          </div>
          <table className="t">
            <tbody>
              {s.google.headlines.map((h, i) => (
                <tr key={i}><td>{h}</td><td style={{ width: 70 }}><CharCount text={h} limit={30} /></td></tr>
              ))}
            </tbody>
          </table>
          <h3>תיאורים (עד 90 תווים)</h3>
          {s.google.descriptions.map((d, i) => <CopyBlock key={i} text={d} limit={90} />)}
          <h3>מילות מפתח</h3>
          <div className="row">
            {s.google.keywords.map((k) => (
              <span className="chip" key={k.text}>
                {k.match === "exact" ? `[${k.text}]` : k.match === "phrase" ? `"${k.text}"` : k.text}
              </span>
            ))}
          </div>
          <p className="small muted">[סוגריים] = התאמה מדויקת · "מירכאות" = התאמת ביטוי · בלי סימון = רחבה</p>
          <h3>מילות שלילה</h3>
          <div className="row">{s.google.negative_keywords.map((k) => <span className="chip no" key={k}>-{k}</span>)}</div>
          <h3>קישורי אתר (Sitelinks)</h3>
          <ul className="clean">{s.google.sitelinks.map((l) => <li key={l.text}>{l.text} <span className="muted small">→ {l.url_hint}</span></li>)}</ul>
        </div>
      )}

      {tab === "TikTok" && (
        <div>
          <Why>{s.tiktok.fit}</Why>
          <h3>הוקים לשנייה הראשונה</h3>
          <ul className="clean">{s.tiktok.hooks.map((h) => <li key={h}>{h}</li>)}</ul>
          {s.tiktok.scripts.map((sc, i) => (
            <div key={i} className="card" style={{ background: "var(--bg)" }}>
              <b>{sc.title}</b> <span className="muted small">· {sc.duration_sec} שניות · זווית: {angleName(sc.angle_id)}</span>
              <table className="t" style={{ marginTop: 8 }}>
                <thead><tr><th>זמן</th><th>מה רואים</th><th>טקסט על המסך</th><th>קריינות</th></tr></thead>
                <tbody>
                  {sc.scenes.map((sn, j) => (
                    <tr key={j}><td>{sn.time}</td><td>{sn.visual}</td><td>{sn.on_screen_text}</td><td>{sn.voiceover}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="small muted" style={{ marginTop: 6 }}>טיפ צילום: {sc.shooting_tip}</div>
            </div>
          ))}
        </div>
      )}

      {tab === "מעקב ושבוע ראשון" && (
        <div>
          <p style={{ marginTop: 0 }}>{s.tracking.summary}</p>
          <h3>הקמת מעקב, לפי הסדר</h3>
          <ol>{s.tracking.steps.map((st) => <li key={st}>{st}</li>)}</ol>
          <h3>השבוע הראשון</h3>
          <ol>{s.first_week.map((st) => <li key={st}>{st}</li>)}</ol>
        </div>
      )}
    </div>
  );
}
