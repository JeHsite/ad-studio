import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * קישור קבוע ופרטי לדף הלקוח (דוח חי שאפשר גם להדפיס כדוח חודשי).
 * הטוקן הוא חתימה על מזהה העסק: מי שאין לו את הקישור לא יכול לנחש אותו.
 */
const secret = () => process.env.AGENT_SECRET || process.env.META_APP_SECRET || (process.env.VERCEL ? "" : "dev-secret");

export function reportToken(businessId: string): string | null {
  const s = secret();
  if (!s) return null;
  return `${businessId}.${createHmac("sha256", s).update(`report:${businessId}`).digest("base64url").slice(0, 22)}`;
}

export function verifyReportToken(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 1) return null;
  const id = token.slice(0, i);
  const expected = reportToken(id);
  if (!expected || expected.length !== token.length) return null;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(token)) ? id : null;
}

/** period: "current" (החודש) או "previous" (החודש שעבר, לדוח החודשי) */
export function clientReportUrl(businessId: string, period: "current" | "previous" = "current"): string | null {
  const base = process.env.PUBLIC_BASE_URL;
  const token = reportToken(businessId);
  if (!base || !token) return null;
  return `${base.replace(/\/$/, "")}/r/${token}${period === "previous" ? "?m=previous" : ""}`;
}
