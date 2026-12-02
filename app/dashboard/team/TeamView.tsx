"use client";

import { getJson, LoadFail } from "../../_brand/load";
import { useCallback, useEffect, useState } from "react";
import { PasswordField } from "../../_brand/AuthFields";
import { AuditTable } from "../../_brand/AuditTable";
import type { AuditEntry } from "@/lib/audit";

interface U {
  id: string;
  email: string;
  name: string;
  role: "owner" | "staff";
  created_at: string;
  last_login_at: string | null;
}
interface Data {
  me: U | null;
  is_owner: boolean;
  users: U[];
  email_service: boolean;
  audit: AuditEntry[];
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : "עוד לא נכנס/ה");

/** קישור שאפשר להעתיק (הזמנה / איפוס) */
function LinkBox({ link, note }: { link: string; note: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="linkbox">
      <code dir="ltr">{link}</code>
      <button
        type="button"
        className="ghost sm"
        onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false))}
      >
        {copied ? "הועתק ✓" : "העתקה"}
      </button>
      <span className="small muted">{note}</span>
    </div>
  );
}

export function TeamView() {
  const [d, setD] = useState<Data | null>(null);
  const [invite, setInvite] = useState({ email: "", link: "" });
  const [resetLinks, setResetLinks] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = useCallback(() => getJson<Data>("/api/admin/team").then((x) => (setD(x), setLoadErr(null))).catch((e: Error) => setLoadErr(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (body: Record<string, unknown>) => {
    setMsg(null);
    const r = await fetch("/api/admin/team", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setMsg({ text: j.error ?? "הפעולה נכשלה", bad: true });
    return r.ok ? j : null;
  };

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ok = await act({ action: "change_password", current: f.get("current"), password: f.get("password") });
    if (ok) {
      setMsg({ text: "הסיסמה עודכנה ✓" });
      e.currentTarget.reset();
    }
  }

  if (!d) return <main className="wrap">{loadErr ? <LoadFail msg={loadErr} onRetry={() => (setLoadErr(null), load())} /> : <p className="muted">טוען…</p>}</main>;

  return (
    <main className="wrap">
      <div className="pagehead">
        <div>
          <h1>צוות</h1>
          <p>מי נכנס לדשבורד, הזמנות, ואיפוס סיסמאות</p>
        </div>
      </div>
      {msg && <div className={msg.bad ? "err" : "why small"}>{msg.text}</div>}

      <div className="card">
        <h2>משתמשים ({d.users.length})</h2>
        <table className="t">
          <thead>
            <tr><th>שם</th><th>אימייל</th><th>תפקיד</th><th>כניסה אחרונה</th>{d.is_owner && <th />}</tr>
          </thead>
          <tbody>
            {d.users.map((u) => (
              <tr key={u.id}>
                <td>
                  <span className="bizcell"><span className="avatar" style={{ background: "#2a2f5c" }} aria-hidden>{u.name.charAt(0)}</span>{u.name}{u.id === d.me?.id ? " (את/ה)" : ""}</span>
                </td>
                <td dir="ltr" style={{ textAlign: "right" }}>{u.email}</td>
                <td><span className={`chip ${u.role === "owner" ? "ok" : ""}`}>{u.role === "owner" ? "בעל החשבון" : "צוות"}</span></td>
                <td className="small muted">{fmt(u.last_login_at)}</td>
                {d.is_owner && (
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <button className="ghost sm" onClick={async () => { const j = await act({ action: "reset_link", user_id: u.id }); if (j) setResetLinks((x) => ({ ...x, [u.id]: j.link })); }}>קישור איפוס</button>
                      {u.role !== "owner" && (
                        <button className="ghost sm" onClick={async () => { if (await act({ action: "remove", user_id: u.id })) load(); }}>הסרה</button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {Object.entries(resetLinks).map(([id, link]) => (
          <LinkBox key={id} link={link} note={`קישור איפוס ל-${d.users.find((u) => u.id === id)?.name ?? ""}, תקף 24 שעות ולשימוש אחד. שולחים לו/ה בוואטסאפ.`} />
        ))}
      </div>

      {d.is_owner && (
        <div className="card">
          <h2>הזמנת משתמש</h2>
          <p className="small muted">יוצרים קישור הרשמה ושולחים אותו (בוואטסאפ או במייל). הקישור תקף 72 שעות ולשימוש אחד.</p>
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault();
              const j = await act({ action: "invite", email: invite.email || undefined });
              if (j) setInvite({ email: "", link: j.link });
            }}
          >
            <input type="text" dir="ltr" placeholder="אימייל (רשות: נועל את ההזמנה לאימייל הזה)" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} style={{ flex: "1 1 260px", width: "auto" }} />
            <button type="submit">יצירת קישור הזמנה</button>
          </form>
          {invite.link && <LinkBox link={invite.link} note="הקישור מוכן. מי שיפתח אותו יבחר שם וסיסמה ויצטרף כחבר/ת צוות." />}
        </div>
      )}

      {d.me && (
        <div className="card">
          <h2>שינוי הסיסמה שלי</h2>
          <form onSubmit={changePassword} className="pwform">
            <PasswordField id="cur" name="current" label="הסיסמה הנוכחית" />
            <PasswordField id="new" name="password" label="סיסמה חדשה" autoComplete="new-password" hint="לפחות 8 תווים, לא רק מספרים" minLength={8} />
            <div><button type="submit">עדכון סיסמה</button></div>
          </form>
        </div>
      )}

      {d.is_owner && (
        <div className="card">
          <h2>יומן פעולות</h2>
          <p className="small muted">מי נכנס, מי שינה מה, ומה בעלי העסקים אישרו. נשמר גם אחרי שמשתמש הוסר.</p>
          <div className="tscroll"><AuditTable entries={d.audit ?? []} /></div>
        </div>
      )}

      <p className="small muted">
        {d.email_service
          ? "שירות המייל מחובר: \"שכחתי סיסמה\" שולח קישור למייל."
          : "שירות המייל עוד לא מחובר: \"שכחתי סיסמה\" עובד עם קוד שחזור, או עם קישור איפוס מהדף הזה. לחיבור מייל: RESEND_API_KEY ו-EMAIL_FROM ב-Vercel."}
      </p>
    </main>
  );
}
