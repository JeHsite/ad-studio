"use client";

import { useCallback, useEffect, useState } from "react";
import type { Business } from "@/lib/db/repo";
import { Icon } from "../../_brand/Icon";

interface ClientUser {
  id: string;
  name: string;
  email: string;
  last_login_at: string | null;
}

/**
 * כניסה של בעל העסק למערכת (לסוכנות בלבד). בעל העסק רואה רק את העסק שלו:
 * תוצאות ולידים, אישורים, שיחה ויצירה עם סער, ותיק העסק.
 */
export function OwnerAccess({ business }: { business: Business }) {
  const [users, setUsers] = useState<ClientUser[] | null>(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<{ url: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/admin/businesses/${business.id}/access`)
      .then((r) => r.json())
      .then((d: { users?: ClientUser[] }) => setUsers(d.users ?? []))
      .catch(() => setUsers([]));
  }, [business.id]);
  useEffect(load, [load]);

  async function post(body: Record<string, string>) {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/admin/businesses/${business.id}/access`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "לא הצליח");
      return d;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "לא הצליח");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const d = await post({ action: "invite", email });
    if (!d) return;
    setLink({ url: d.link, note: d.emailed ? `נשלח מייל ל-${email}. אפשר גם לשלוח את הקישור בוואטסאפ.` : "שלחו לבעל העסק את הקישור (בתוקף לשבוע). הוא בוחר סיסמה ונכנס." });
    setEmail("");
    setCopied(false);
  }

  const phone = business.owner_phones[0]?.replace(/\D/g, "").replace(/^0/, "972");
  const waText = link ? `היי! זה הקישור שלך להיכנס למערכת של ${business.name}: לראות לידים ותוצאות, לאשר מודעות ולדבר עם סער.\n${link.url}` : "";

  return (
    <div className="card owner-access">
      <h2><Icon name="user" size={18} /> כניסה של בעל העסק</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        בעל העסק נכנס עם אימייל וסיסמה ורואה רק את {business.name}: לידים ותוצאות, אישורים, שיחה ויצירה עם סער, ותיק העסק. בלי עלויות, חיבורים והגדרות.
      </p>

      {users && users.length > 0 && (
        <ul className="oa-list">
          {users.map((u) => (
            <li key={u.id}>
              <span className="oa-who"><b>{u.name}</b><span className="small muted" dir="ltr">{u.email}</span></span>
              <span className="small muted">{u.last_login_at ? `נכנס לאחרונה ${new Date(u.last_login_at).toLocaleDateString("he-IL")}` : "עוד לא נכנס"}</span>
              <span className="oa-acts">
                <button type="button" className="ghost sm" disabled={busy} onClick={async () => { const d = await post({ action: "reset_link", user_id: u.id }); if (d) { setLink({ url: d.link, note: `קישור לסיסמה חדשה ל-${u.name} (בתוקף 24 שעות)` }); setCopied(false); } }}>קישור לסיסמה חדשה</button>
                <button type="button" className="ghost sm danger" disabled={busy} onClick={async () => { if (confirm(`להסיר את הגישה של ${u.name}?`) && (await post({ action: "remove", user_id: u.id }))) load(); }}>הסרה</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={invite} className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input type="email" dir="ltr" required placeholder="owner@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="האימייל של בעל העסק" style={{ flex: "1 1 220px" }} />
        <button type="submit" disabled={busy}>הזמנה לבעל העסק</button>
      </form>

      {link && (
        <div className="oa-link" role="status">
          <p className="small" style={{ margin: "0 0 8px" }}>{link.note}</p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <input readOnly dir="ltr" value={link.url} onFocus={(e) => e.target.select()} aria-label="קישור" style={{ flex: "1 1 260px" }} />
            <button type="button" className="ghost sm" onClick={() => navigator.clipboard?.writeText(link.url).then(() => setCopied(true))}>{copied ? "הועתק ✓" : "העתקה"}</button>
            {phone && <a className="btn sm" href={`https://wa.me/${phone}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer">שליחה בוואטסאפ</a>}
          </div>
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </div>
  );
}
