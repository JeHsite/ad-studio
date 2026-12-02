"use client";

import Link from "next/link";
import type { AuditEntry } from "@/lib/audit";

const ACTION: Record<string, string> = {
  login: "🔑 נכנס/ה למערכת",
  login_failed: "⚠️ ניסיון כניסה שנכשל",
  signup: "🆕 נרשם/ה",
  password_changed: "🔒 שינה/תה סיסמה",
  password_reset: "🔒 איפס/ה סיסמה",
  invite_created: "✉️ יצר/ה קישור הזמנה",
  reset_link_created: "🔗 יצר/ה קישור איפוס",
  user_removed: "🚫 הסיר/ה משתמש",
  business_created: "➕ הוסיף/ה לקוח",
  business_updated: "✏️ עדכן/ה הגדרות לקוח",
  lead_status: "🙋 עדכן/ה ליד",
  video_approved: "🎬 אישר/ה סרטון",
  video_sent: "📤 שלח/ה סרטון לבעל העסק",
  approval_approved: "✅ אישר/ה",
  approval_rejected: "❌ ביטל/ה",
  approval_edit: "✏️ ביקש/ה שינוי",
  social_link_created: "🔗 יצר/ה קישור חיבור לרשת",
  social_disconnected: "🔌 ניתק/ה חשבון ברשת",
};

const FIELD: Record<string, string> = {
  name: "שם",
  owner_phones: "טלפונים",
  "settings.max_daily_budget": "תקרת תקציב יומי",
  "settings.package": "חבילה",
  "settings.weekly_report": "דוח שבועי",
  "settings.monthly_cost_cap_ils": "תקרת עלות חודשית",
  "meta.ad_account_id": "חשבון מודעות",
  "meta.page_id": "דף פייסבוק",
  "meta.ig_user_id": "אינסטגרם",
  "meta.dataset_id": "Dataset",
};
const STATUS: Record<string, string> = { won: "סגר", lost: "לא סגר", open: "פתוח", new: "חדש", contacted: "בטיפול" };

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? v.join(", ") : v === true ? "כן" : v === false ? "לא" : String(v));

function details(e: AuditEntry): string {
  const d = e.details ?? {};
  switch (e.action) {
    case "business_updated":
      return Object.entries((d.changed as Record<string, [unknown, unknown]>) ?? {})
        .map(([k, [a, b]]) => `${FIELD[k] ?? k}: ${show(a)} ← ${show(b)}`)
        .join(" · ");
    case "lead_status":
      return `${d.lead}: ${STATUS[String(d.from)] ?? d.from} ← ${STATUS[String(d.to)] ?? d.to}${d.deal_value ? ` (₪${d.deal_value})` : ""}`;
    case "approval_approved":
    case "approval_rejected":
    case "approval_edit":
      return String(d.summary ?? d.type ?? "");
    case "invite_created":
      return d.email ? `ל-${d.email}` : "קישור פתוח";
    case "reset_link_created":
    case "user_removed":
      return `${d.user ?? ""} ${d.email ? `(${d.email})` : ""}`;
    case "login":
    case "login_failed":
      return d.ip && d.ip !== "unknown" ? `IP ${d.ip}` : "";
    case "password_reset":
      return d.via === "link" ? "בקישור איפוס" : "בקוד שחזור";
    case "social_link_created":
    case "social_disconnected":
      return `${d.platform ?? ""}${d.username ? ` (${d.username})` : ""}`;
    case "business_created":
      return String(d.name ?? "");
    case "video_approved":
    case "video_sent":
      return String(d.title ?? "");
    default:
      return "";
  }
}

export function AuditTable({ entries, showBusiness = true }: { entries: AuditEntry[]; showBusiness?: boolean }) {
  if (!entries.length) return <p className="muted">עוד אין פעולות ביומן.</p>;
  return (
    <table className="t audit">
      <thead>
        <tr><th>מתי</th><th>מי</th><th>פעולה</th>{showBusiness && <th>לקוח</th>}<th>פרטים</th></tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id} className={e.action === "login_failed" ? "warnrow" : ""}>
            <td className="small muted nowrap">{new Date(e.at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</td>
            <td className="small">{e.actor}</td>
            <td className="small nowrap">{ACTION[e.action] ?? e.action}</td>
            {showBusiness && <td className="small">{e.business_id ? <Link href={`/dashboard/${e.business_id}`}>{e.business_name ?? "—"}</Link> : "—"}</td>}
            <td className="small">{details(e)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
