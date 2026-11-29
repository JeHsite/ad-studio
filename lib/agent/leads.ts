import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import { formatLead } from "../meta/leads";
import { sendLeadConversion } from "../meta/capi";

/**
 * מעקב עד הסגירה: יממה אחרי שליד נכנס, הסוכן שואל את בעל העסק אם הוא סגר.
 * הלחיצה מתעדכנת בקוד (בלי המודל), נשלחת ל-Meta, ונכנסת לדוחות כעלות לעסקה.
 */

export const leadButtons = (leadId: string) => [
  { id: `lead:won:${leadId}`, title: "✅ כן, נסגרה" },
  { id: `lead:open:${leadId}`, title: "⏳ עוד בטיפול" },
  { id: `lead:lost:${leadId}`, title: "❌ לא נסגרה" },
];

export function parseLeadButton(id: string): { status: "won" | "open" | "lost"; leadId: string } | null {
  const m = id.match(/^lead:(won|open|lost):(lead_[\w]+)$/);
  return m ? { status: m[1] as "won" | "open" | "lost", leadId: m[2] } : null;
}

export async function setLeadStatus(
  business: repo.Business,
  leadId: string,
  status: "won" | "open" | "lost",
  dealValue?: number | null,
  opts: { sendCapi?: boolean } = {},
) {
  const lead = await repo.updateLead(leadId, business.id, { status, ...(dealValue !== undefined ? { deal_value: dealValue } : {}) });
  if (!lead) return { lead: null, capi: { sent: false, reason: "not_found" } };
  let capi: { sent: boolean; reason?: string } = { sent: false, reason: "not_final" };
  // דיווח ל-Meta רק מלחיצה של בעל העסק או מהדשבורד (לא מהחלטה של המודל)
  if (opts.sendCapi !== false && (status === "won" || status === "lost") && !lead.capi_sent) {
    capi = await sendLeadConversion(business, lead, status).catch((e) => ({ sent: false, reason: String(e) }));
    if (capi.sent) await repo.updateLead(lead.id, business.id, { capi_sent: true });
  }
  return { lead, capi };
}

export async function handleLeadButton(business: repo.Business, status: "won" | "open" | "lost", leadId: string, out: Outbox) {
  const { lead } = await setLeadStatus(business, leadId, status);
  if (!lead) return out.text("לא מצאתי את הליד הזה 🤔");
  const name = String(lead.data.full_name ?? lead.data.name ?? "הליד");
  if (status === "won") {
    await out.text(lead.deal_value ? `🎉 מעולה! עודכן: עסקה עם ${name} ב-₪${lead.deal_value.toLocaleString("he-IL")}.` : `🎉 מעולה! עודכן שנסגרה עסקה עם ${name}.\nעל כמה? (אפשר לכתוב סכום, או "דלג")`);
    // לקוח מרוצה הוא הרגע הכי טוב לבקש ביקורת בגוגל
    const { reviewButtons } = await import("./channels");
    if (business.profile.google_review_url) await out.buttons(`לשלוח ל${name} בקשה לביקורת בגוגל? אכין הודעה מוכנה.`, reviewButtons(lead.id));
    return;
  }
  if (status === "lost") return out.text(`עודכן שלא נסגרה עסקה עם ${name}. אם יש סיבה (מחיר, לא רלוונטי, לא ענה), כדאי לספר לי: זה עוזר לשפר את הקהל.`);
  return out.text(`עודכן: ${name} עדיין בטיפול. אשאל שוב בעוד כמה ימים.`);
}

/** שולח שאלת מעקב על לידים פתוחים. בתוך חלון 24 השעות: עם כפתורים; מחוצה לו: תבנית עם סיכום */
export async function sendLeadFollowups(business: repo.Business, out: Outbox, inWindow: boolean): Promise<number> {
  const leads = await repo.leadsNeedingFollowup(business.id);
  if (!leads.length) return 0;
  if (inWindow) {
    for (const lead of leads.slice(0, 3)) {
      const day = new Date(lead.created_at).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" });
      await out.buttons(`📋 מעקב ליד מ-${day}:\n${formatLead(lead.data)}\n\nנסגרה עסקה?`, leadButtons(lead.id));
      await repo.updateLead(lead.id, business.id, { followup_sent: true });
    }
    return Math.min(3, leads.length);
  }
  // מחוץ לחלון: אם יש תבנית מעקב עם כפתורים, שולחים אותה לכל ליד (עד 3); אחרת סיכום אחד
  const { sendProactive } = await import("../channels/outbox");
  if (process.env.WA_TPL_FOLLOWUP) {
    for (const lead of leads.slice(0, 3)) {
      const name = String(lead.data.full_name ?? lead.data.name ?? "הליד");
      await sendProactive(business, `📋 נסגרה עסקה עם ${name}?`, {
        kind: "followup",
        params: [name],
        quickReplies: leadButtons(lead.id).map((x) => x.id),
      });
      await repo.updateLead(lead.id, business.id, { followup_sent: true });
    }
    return Math.min(3, leads.length);
  }
  await sendProactive(business, `יש ${leads.length} לידים שמחכים לעדכון אם נסגרו. כתבו "לידים" ונעבור עליהם יחד.`);
  for (const lead of leads) await repo.updateLead(lead.id, business.id, { followup_sent: true });
  return leads.length;
}
