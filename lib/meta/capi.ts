import { createHash } from "node:crypto";
import type { Business, Lead } from "../db/repo";
import { normalizePhone } from "../db/repo";
import { graph, metaLive } from "./client";

/**
 * Conversions API: מדווח ל-Meta שליד הפך לעסקה (Conversion Leads).
 * כך האלגוריתם לומד להביא אנשים שדומים לאלה שסגרו בפועל, ולא רק לאלה שהשאירו פרטים.
 * דורש dataset_id (Pixel / Dataset) בחיבורי העסק.
 */
const sha256 = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

/** Meta דורשת טלפון עם קידומת מדינה ובלי 0 מוביל: 03-1234567 → 97231234567, 050... → 97250... */
export function intlPhone(p: string) {
  const d = normalizePhone(p).replace(/^00/, "");
  return d.startsWith("0") ? `972${d.slice(1)}` : d;
}

/** JSON של האירועים, כש-lead_id יוצא כמספר שלם בלי עיגול (JSON.parse/Number היו מעגלים מעל 2^53) */
export function serializeEvents(events: ReturnType<typeof buildConversionEvent>[]) {
  return JSON.stringify(events).replace(/"lead_id":"(\d+)"/g, '"lead_id":$1');
}

export function buildConversionEvent(lead: Lead, status: "won" | "lost") {
  const data = lead.data as Record<string, string | undefined>;
  const user_data: Record<string, unknown> = {};
  // מזהה ליד של Meta הוא 15-17 ספרות: נשמר כמחרוזת כדי לא לאבד דיוק, ונשלח כמספר גולמי ב-serializeEvents
  if (data.leadgen_id && /^\d+$/.test(data.leadgen_id)) user_data.lead_id = data.leadgen_id;
  const phone = data.phone_number ?? data.phone;
  if (phone) user_data.ph = [sha256(intlPhone(phone))];
  const name = (data.full_name ?? data.name ?? "").trim();
  if (name) user_data.fn = [sha256(name.split(/\s+/)[0])];
  return {
    event_name: status === "won" ? "Purchase" : "lead_disqualified",
    event_time: Math.floor(Date.now() / 1000),
    action_source: "system_generated",
    user_data,
    custom_data: {
      event_source: "crm",
      lead_event_source: "marketing-agent",
      ...(status === "won" && lead.deal_value ? { value: lead.deal_value, currency: "ILS" } : {}),
    },
  };
}

export async function sendLeadConversion(business: Business, lead: Lead, status: "won" | "lost"): Promise<{ sent: boolean; reason?: string }> {
  const datasetId = business.meta.dataset_id;
  if (!datasetId) return { sent: false, reason: "no_dataset" };
  const event = buildConversionEvent(lead, status);
  if (!Object.keys(event.user_data).length) return { sent: false, reason: "no_identifiers" };
  if (!metaLive()) return { sent: false, reason: "demo" };
  await graph(`/${datasetId}/events`, { method: "POST", params: { data: serializeEvents([event]) } });
  return { sent: true };
}
