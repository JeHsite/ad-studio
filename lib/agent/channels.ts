import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";

/**
 * ערוצים נוספים מעבר ל-Meta, בלי צורך באישורי API:
 *  - ביקורות בגוגל: בקשת ביקורת מוכנה לשליחה ללקוח שסגר עסקה (קישור שפותח וואטסאפ עם ההודעה)
 *  - גוגל חיפוש: קמפיין מלא כקובץ לייבוא ל-Google Ads Editor (הצוות מעלה בדקה)
 *  - טיקטוק: חבילת סרטון + כיתוב + האשטגים להעלאה ע"י הצוות
 */

// ---------- ביקורות בגוגל ----------

export const reviewButtons = (leadId: string) => [
  { id: `review:${leadId}`, title: "⭐ כן, לבקש ביקורת" },
  { id: `noreview:${leadId}`, title: "לא עכשיו" },
];

export function parseReviewButton(id: string): { verb: "review" | "noreview"; leadId: string } | null {
  const m = id.match(/^(review|noreview):(lead_[\w]+)$/);
  return m ? { verb: m[1] as "review" | "noreview", leadId: m[2] } : null;
}

/** קישור שפותח שיחת וואטסאפ עם הלקוח, עם בקשת הביקורת כבר כתובה */
export function reviewRequest(business: repo.Business, customerName: string, customerPhone?: string) {
  const link = business.profile.google_review_url;
  if (!link) return null;
  const first = customerName.trim().split(/\s+/)[0] || "";
  const text = `היי${first ? ` ${first}` : ""}, תודה שבחרת ב${business.name}! 🙏\nנשמח מאוד אם תקדיש/י דקה לכתוב לנו ביקורת בגוגל, זה עוזר לנו המון:\n${link}`;
  const phone = customerPhone ? repo.normalizePhone(customerPhone) : "";
  const waLink = phone.length >= 11 ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null;
  return { text, waLink };
}

export async function handleReviewButton(business: repo.Business, verb: "review" | "noreview", leadId: string, out: Outbox) {
  if (verb === "noreview") return out.text("בסדר 👍");
  const lead = await repo.getLead(leadId);
  if (!lead || lead.business_id !== business.id) return out.text("לא מצאתי את הליד 🤔");
  const name = String(lead.data.full_name ?? lead.data.name ?? "");
  const r = reviewRequest(business, name, String(lead.data.phone_number ?? lead.data.phone ?? ""));
  if (!r) return out.text('כדי לבקש ביקורות צריך את הקישור לכתיבת ביקורת בגוגל של העסק. אפשר לשלוח לי אותו (בגוגל מפות: "בקשת ביקורות" ← העתקת קישור).');
  if (r.waLink) return out.text(`הנה, לחיצה אחת פותחת שיחה עם ${name || "הלקוח"} וההודעה כבר כתובה, רק לשלוח:\n${r.waLink}`);
  return out.text(`הנה הודעה מוכנה להעביר ל${name || "לקוח"}:\n\n${r.text}`);
}

// ---------- גוגל חיפוש: קובץ ל-Google Ads Editor ----------

export interface SearchCampaignSpec {
  campaign: string;
  daily_budget_ils: number;
  final_url: string;
  ad_groups: {
    name: string;
    keywords: { text: string; match: "exact" | "phrase" | "broad" }[];
    headlines: string[]; // 3-15, עד 30 תווים
    descriptions: string[]; // 2-4, עד 90 תווים
  }[];
  negative_keywords?: string[];
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** בודק מגבלות של Google (אורך כותרות ותיאורים, כמויות) ומחזיר שגיאות בעברית */
export function validateSearchSpec(spec: SearchCampaignSpec): string[] {
  const errors: string[] = [];
  const len = (t: string) => [...t].length;
  if (!/^https?:\/\//.test(spec.final_url)) errors.push("final_url חייב להתחיל ב-https://");
  for (const g of spec.ad_groups) {
    if (g.headlines.length < 3 || g.headlines.length > 15) errors.push(`${g.name}: צריך 3-15 כותרות`);
    if (g.descriptions.length < 2 || g.descriptions.length > 4) errors.push(`${g.name}: צריך 2-4 תיאורים`);
    g.headlines.forEach((h) => len(h) > 30 && errors.push(`${g.name}: כותרת ארוכה מ-30 תווים (${len(h)}): ${h}`));
    g.descriptions.forEach((d) => len(d) > 90 && errors.push(`${g.name}: תיאור ארוך מ-90 תווים (${len(d)}): ${d}`));
    if (!g.keywords.length) errors.push(`${g.name}: אין מילות מפתח`);
  }
  return errors;
}

/** CSV בפורמט ייבוא של Google Ads Editor (שורת קמפיין, שורות מילות מפתח, שורת מודעה רספונסיבית) */
export function searchSpecToCsv(spec: SearchCampaignSpec): string {
  const H = Array.from({ length: 15 }, (_, i) => `Headline ${i + 1}`);
  const D = Array.from({ length: 4 }, (_, i) => `Description ${i + 1}`);
  const cols = ["Campaign", "Campaign Daily Budget", "Campaign Type", "Networks", "Languages", "Location", "Ad Group", "Keyword", "Criterion Type", "Ad type", ...H, ...D, "Final URL"];
  const row = (o: Record<string, string | number>) => cols.map((c) => csvCell(o[c] ?? "")).join(",");
  const lines = [cols.join(",")];
  lines.push(row({ Campaign: spec.campaign, "Campaign Daily Budget": spec.daily_budget_ils, "Campaign Type": "Search", Networks: "Google search", Languages: "he", Location: "Israel" }));
  const matchName = { exact: "Exact", phrase: "Phrase", broad: "Broad" } as const;
  for (const g of spec.ad_groups) {
    for (const k of g.keywords) lines.push(row({ Campaign: spec.campaign, "Ad Group": g.name, Keyword: k.text, "Criterion Type": matchName[k.match] }));
    const ad: Record<string, string> = { Campaign: spec.campaign, "Ad Group": g.name, "Ad type": "Responsive search ad", "Final URL": spec.final_url };
    g.headlines.forEach((h, i) => (ad[`Headline ${i + 1}`] = h));
    g.descriptions.forEach((d, i) => (ad[`Description ${i + 1}`] = d));
    lines.push(row(ad));
  }
  for (const n of spec.negative_keywords ?? []) lines.push(row({ Campaign: spec.campaign, Keyword: n, "Criterion Type": "Campaign Negative Phrase" }));
  return "﻿" + lines.join("\n"); // BOM: עברית נפתחת נכון באקסל
}
