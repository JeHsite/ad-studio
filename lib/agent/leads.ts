import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import { formatLead } from "../meta/leads";
import { sendLeadConversion } from "../meta/capi";

/**
 * מעקב עד הסגירה: יממה אחרי שליד נכנס, הסוכן שואל את בעל העסק אם הוא סגר.
 * הלחיצה מתעדכנת בקוד (בלי המודל), נשלחת ל-Meta, ונכנסת לדוחות כעלות לעסקה.
 */

export const leadButtons = (leadId: string) => [
  { id: `lead:won:${leadId}`, title: "✅ סגר" },
  { id: `lead:open:${leadId}`, title: "⏳ עוד בטיפול" },
  { id: `lead:lost:${leadId}`, title: "❌ לא סגר" },
];

export function parseLeadButton(id: string): { status: "won" | "open" | "lost"; leadId: string } | null {
  const m = id.match(/^lead:(won|open|lost):(lead_[\w]+)$/);
  return m ? { status: m[1] as "won" | "open" | "lost", leadId: m[2] } : null;
}

export async function setLeadStatus(business: repo.Business, leadId: string, status: "won" | "open" | "lost", dealValue?: number | null) {
  const lead = await repo.updateLead(leadId, business.id, { status, ...(dealValue !== undefined ? { deal_value: dealValue } : {}) });
  if (!lead) return { lead: null, capi: { sent: false, reason: "not_found" } };
  let capi: { sent: boolean; reason?: string } = { sent: false, reason: "not_final" };
  if ((status === "won" || status === "lost") && !lead.capi_sent) {
    capi = await sendLeadConversion(business, lead, status).catch((e) => ({ sent: false, reason: String(e) }));
    if (capi.sent) await repo.updateLead(lead.id, business.id, { capi_sent: true });
  }
  return { lead, capi };
}

export async function handleLeadButton(business: repo.Business, status: "won" | "open" | "lost", leadId: string, out: Outbox) {
  const { lead } = await setLeadStatus(business, leadId, status);
  if (!lead) return out.text("לא מצאתי את הליד הזה 🤔");
  const name = String(lead.data.full_name ?? lead.data.name ?? "הליד");
  if (status === "won") return out.text(`🎉 איזה יופי! סימנתי ש${name} סגר.\nעל כמה נסגרה העסקה? (כתבו סכום, או "דלג")`);
  if (status === "lost") return out.text(`סימנתי ש${name} לא סגר. אם יש סיבה (מחיר, לא רלוונטי, לא ענה), ספרו לי. זה עוזר לשפר את הקהל.`);
  return out.text(`סימנתי ש${name} עוד בטיפול. אשאל שוב בעוד כמה ימים.`);
}

/** שולח שאלת מעקב על לידים פתוחים. בתוך חלון 24 השעות: עם כפתורים; מחוצה לו: תבנית עם סיכום */
export async function sendLeadFollowups(business: repo.Business, out: Outbox, inWindow: boolean): Promise<number> {
  const leads = await repo.leadsNeedingFollowup(business.id);
  if (!leads.length) return 0;
  if (inWindow) {
    for (const lead of leads.slice(0, 3)) {
      await out.buttons(`📋 מעקב ליד מ-${lead.created_at.slice(0, 10)}:\n${formatLead(lead.data)}\n\nהוא סגר?`, leadButtons(lead.id));
      await repo.updateLead(lead.id, business.id, { followup_sent: true });
    }
    return Math.min(3, leads.length);
  }
  const { sendProactive } = await import("../channels/outbox");
  await sendProactive(business, `יש ${leads.length} לידים שמחכים לעדכון אם סגרו. כתבו "לידים" ואעבור איתך עליהם.`);
  for (const lead of leads) await repo.updateLead(lead.id, business.id, { followup_sent: true });
  return leads.length;
}
