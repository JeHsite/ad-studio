"use client";

/**
 * הבית של עסק: שורת בקשה לסער במרכז, מה מחכה עכשיו, המספרים של השבוע, ומה נוצר לאחרונה.
 * הכל כאן מוביל לפעולה אחת ברורה. שום דבר לא נשלח או מתפרסם בלי אישור.
 */
import { NavLink } from "../../_brand/NavLink";
import { useRef, useState } from "react";
import { Icon } from "../../_brand/Icon";
import type { AssetInfo, Business, Campaign, Lead, PendingAction } from "@/lib/db/repo";

const TYPE_HE: Record<string, string> = { campaign_launch: "הפעלת קמפיין", budget_change: "שינוי תקציב", post_publish: "פרסום פוסט", content_week: "לוח תוכן לשבוע" };

const CHIPS = [
  { icon: "image", label: "מודעה למוצר", text: "תכין מודעה למוצר " },
  { icon: "video", label: "סרטון לרילס", text: "תעשה סרטון קצר לרילס על " },
  { icon: "megaphone", label: "פוסט לכל הרשתות", text: "תכין פוסט לכל הרשתות על " },
  { icon: "rocket", label: "קמפיין", text: "תעשה קמפיין ל" },
  { icon: "chart", label: "מה המצב השבוע?", text: "איך הקמפיינים והלידים השבוע? מה היית משפר?", send: true },
];

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `לפני ${Math.max(1, m)} דק׳`;
  const h = Math.round(m / 60);
  if (h < 24) return `לפני ${h} שע׳`;
  const d = Math.round(h / 24);
  return d === 1 ? "אתמול" : `לפני ${d} ימים`;
};
const leadName = (l: Lead) => String(l.data.full_name ?? l.data.name ?? l.data.first_name ?? "ליד חדש");
const pendingTitle = (p: PendingAction) => {
  const x = p.payload as { name?: string; campaign_name?: string; text?: string; daily_budget_ils?: number; new_budget?: number };
  if (p.type === "budget_change") return `${TYPE_HE[p.type]}${x.new_budget ?? x.daily_budget_ils ? ` ל-${x.new_budget ?? x.daily_budget_ils} ₪ ליום` : ""}`;
  return `${TYPE_HE[p.type] ?? p.type}${x.name || x.campaign_name ? `: ${x.name ?? x.campaign_name}` : ""}`;
};

export function BusinessHome({
  business,
  pending,
  leads,
  campaigns,
  assets,
  deals,
  greeting,
  agency = true,
}: {
  business: Business;
  pending: PendingAction[];
  leads: Lead[];
  campaigns: Campaign[];
  assets: AssetInfo[];
  deals: { total: number; won: number; lost: number; revenue: number };
  greeting?: string;
  /** false = בעל העסק מחובר: בלי מסכי הסוכנות (חיבורים) */
  agency?: boolean;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const ask = (t: string, send = true) => dispatchEvent(new CustomEvent("saar:open", { detail: { text: t, send, businessId: business.id } }));

  const open = pending.filter((p) => p.status === "pending");
  const fresh = leads.filter((l) => l.status === "new").slice(0, 4);
  const week = Date.now() - 7 * 864e5;
  const leadsWeek = leads.filter((l) => new Date(l.created_at).getTime() > week).length;
  const active = campaigns.filter((c) => c.status === "active");
  const budget = active.reduce((s, c) => s + (Number(c.daily_budget) || 0), 0);
  const made = assets.filter((a) => a.kind === "ad" || a.kind === "video").slice(0, 8);
  const noMeta = !business.meta.ad_account_id;
  const noLogo = !business.profile.logo_asset_id;

  return (
    <div className="home">
      <section className="home-hero">
        <h1>{greeting ?? `מה נעשה היום ל${business.name}?`}</h1>
        <p>סער מכיר את המותג, המוצרים והקמפיינים. כותבים מה צריך, והוא מכין לאישור.</p>
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            ask(text.trim());
            setText("");
          }}
        >
          <Icon name="spark" size={20} />
          <textarea
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="למשל: תכין מודעה למבצע של שישי עם המחמצת"
            aria-label="בקשה לסער"
          />
          <button type="submit" disabled={!text.trim()} aria-label="שליחה לסער">
            <Icon name="send" size={18} />
          </button>
        </form>
        <div className="ask-chips" role="group" aria-label="בקשות מוכנות">
          {CHIPS.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => {
                if (c.send) return ask(c.text);
                setText(c.text);
                ref.current?.focus();
              }}
            >
              <Icon name={c.icon} size={16} />
              {c.label}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="h-wait">
        <div className="sec-h">
          <h2 id="h-wait">מחכה עכשיו</h2>
        </div>
        {open.length + fresh.length + (noMeta ? 1 : 0) + (noLogo ? 1 : 0) === 0 ? (
          <p className="empty">אין שום דבר שמחכה. אפשר לבקש מסער משהו חדש.</p>
        ) : (
          <div className="att-grid">
            {open.slice(0, 3).map((p) => (
              <div key={p.id} className="att">
                <span className="att-ico warn"><Icon name="clock" size={20} /></span>
                <div className="att-body">
                  <b>{pendingTitle(p)}</b>
                  <p>ממתין לאישור של בעל העסק · {ago(p.created_at)}</p>
                  <div className="att-acts">
                    <NavLink className="btn sm" href={`/dashboard/${business.id}#approvals`}>לפרטים</NavLink>
                    <button type="button" className="ghost sm" onClick={() => ask("מה מחכה לאישור שלי? תזכיר לי את הפרטים", true)}>לשאול את סער</button>
                  </div>
                </div>
              </div>
            ))}
            {fresh.map((l) => (
              <div key={l.id} className="att">
                <span className="att-ico mint"><Icon name="user" size={20} /></span>
                <div className="att-body">
                  <b>{leadName(l)}</b>
                  <p>ליד חדש · {ago(l.created_at)}</p>
                  <div className="att-acts">
                    <NavLink className="btn sm" href={`/dashboard/${business.id}#leads`}>לטפל</NavLink>
                  </div>
                </div>
              </div>
            ))}
            {noMeta && (
              <div className="att">
                <span className="att-ico gold"><Icon name="link" size={20} /></span>
                <div className="att-body">
                  <b>לחבר את פייסבוק ואינסטגרם</b>
                  <p>בלי החיבור סער יכול להכין מודעות, אבל לא להעלות קמפיינים.</p>
                  <div className="att-acts">
                    {agency ? (
                      <NavLink className="btn sm" href={`/dashboard/${business.id}#connections`}>לחיבור</NavLink>
                    ) : (
                      <button type="button" className="btn sm" onClick={() => ask("איך מחברים את הפייסבוק והאינסטגרם שלי?")}>סער ידריך אותי</button>
                    )}
                  </div>
                </div>
              </div>
            )}
            {noLogo && (
              <div className="att">
                <span className="att-ico gold"><Icon name="tag" size={20} /></span>
                <div className="att-body">
                  <b>להוסיף לוגו</b>
                  <p>הלוגו נכנס לבד לכל מודעה, פוסט וסרטון.</p>
                  <div className="att-acts">
                    <NavLink className="btn sm ghost" href={`/dashboard/${business.id}#logo`}>להעלאת לוגו</NavLink>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="h-week">
        <div className="sec-h">
          <h2 id="h-week">השבוע</h2>
          <NavLink href={`/dashboard/${business.id}#campaigns`}>לקמפיינים</NavLink>
        </div>
        <div className="stats">
          <div className="stat"><b>{leadsWeek}</b><span>לידים ב-7 ימים</span></div>
          <div className="stat"><b>{active.length}</b><span>קמפיינים פעילים</span></div>
          <div className="stat"><b>{budget ? `₪${budget}` : "—"}</b><span>תקציב יומי כולל</span></div>
          <div className="stat"><b>{deals.won ? `₪${Math.round(deals.revenue).toLocaleString("he-IL")}` : "—"}</b><span>{deals.won ? `${deals.won} עסקאות שנסגרו` : "עסקאות שנסגרו"}</span></div>
        </div>
      </section>

      <section aria-labelledby="h-made">
        <div className="sec-h">
          <h2 id="h-made">נוצר לאחרונה</h2>
          <NavLink href={`/dashboard/${business.id}#create`}>לכל היצירות</NavLink>
        </div>
        {made.length === 0 ? (
          <p className="empty">עוד לא נוצרו מודעות או סרטונים. אפשר להתחיל מהשורה למעלה, או מ<NavLink href={`/studio?b=${business.id}`}>הסטודיו</NavLink>.</p>
        ) : (
          <div className="recent">
            {made.map((a) => (
              <NavLink key={a.id} href={a.kind === "ad" ? `/dashboard/${business.id}/design?asset=${a.id}` : `/dashboard/${business.id}#create`} title="לפתיחה">
                {a.kind === "video" ? <video src={`/api/files/${a.id}`} muted playsInline preload="metadata" /> : <img src={`/api/files/${a.id}`} alt="" loading="lazy" />}
                <span>{String(a.meta.headline ?? a.meta.title ?? (a.kind === "video" ? "סרטון" : "מודעה"))}</span>
              </NavLink>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
