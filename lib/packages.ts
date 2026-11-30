import type { Business, PackageName } from "./db/repo";

/**
 * שתי חבילות. "בסיסית" מתחרה במחיר בשוק; "פרימיום" מוסיפה את השדרוגים.
 * המחירים כאן לתצוגה בלבד. הגבייה מתבצעת מחוץ למערכת.
 */
export interface PackageDef {
  name: string;
  price_hint: string;
  /** תקרת עלות פנימית לחודש (₪). מעליה הסוכן עובר למודל הזול ומתריע לצוות */
  default_cost_cap_ils: number;
  /** basic: מודל זול לשיחה רגילה, החזק רק למשימות כבדות. premium: החזק תמיד (עד התקרה) */
  routing: "smart" | "strongest";
  features: { video: boolean; competitors: boolean; content_calendar: boolean; video_ai: boolean };
  /** עורך הווידאו (סרטונים מצילומים ותמונות) זמין בשתי החבילות; קטעי AI רק בפרימיום, עם מכסה */
}

export const PACKAGES: Record<PackageName, PackageDef> = {
  basic: {
    name: "בסיסית",
    price_hint: "₪1,200 הקמה + ₪299 לחודש",
    default_cost_cap_ils: 60,
    routing: "smart",
    features: { video: false, competitors: false, content_calendar: false, video_ai: false },
  },
  premium: {
    name: "פרימיום",
    price_hint: "₪1,500 הקמה + ₪590 לחודש",
    default_cost_cap_ils: 150,
    routing: "strongest",
    features: { video: true, competitors: true, content_calendar: true, video_ai: true },
  },
};

export const packageOf = (b: Business): PackageDef => PACKAGES[b.settings.package ?? "basic"];
export const costCapIls = (b: Business) => b.settings.monthly_cost_cap_ils ?? packageOf(b).default_cost_cap_ils;

export const STRONG_MODEL = "claude-opus-5-5";
export const SMART_MODEL = "claude-sonnet-5-5";

/** משימות שמצדיקות את המודל החזק: יצירה, תכנון, ניתוח */
const HEAVY = /קמפיין|מודע|אסטרטג|סרטון|רילס|וידאו|תקציב|מתחר|לוח תוכן|תוכן לשבוע|פוסט|דוח|ביצועים|תסריט|קופי|טקסט שיווקי|נכיר|האתר שלנו|מה היית משפר|תנתח|ניתוח|למה .*(יקר|לא עובד)/;

export interface ModelChoice {
  model: string;
  reason: "premium" | "heavy_task" | "light_chat" | "cost_cap";
}

export function chooseModel(b: Business, userText: string, hasImage: boolean, monthCostIls: number): ModelChoice {
  if (monthCostIls >= costCapIls(b)) return { model: SMART_MODEL, reason: "cost_cap" };
  if (packageOf(b).routing === "strongest") return { model: STRONG_MODEL, reason: "premium" };
  if (hasImage || HEAVY.test(userText)) return { model: STRONG_MODEL, reason: "heavy_task" };
  return { model: SMART_MODEL, reason: "light_chat" };
}
