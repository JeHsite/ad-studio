import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * כניסה לדשבורד: עוגייה חתומה (HMAC) עם תאריך תפוגה. המפתח נגזר מהסיסמה ומ-AGENT_SECRET,
 * כך ששינוי סיסמה מנתק את כל החיבורים הקיימים.
 */
export const SESSION_COOKIE = "sahar_session";
export const SESSION_DAYS = 14;

const key = () => `${process.env.ADMIN_PASSWORD ?? ""}|${process.env.AGENT_SECRET ?? ""}`;
const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function createSessionToken(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + SESSION_DAYS * 86400;
  return `${exp}.${sign(String(exp))}`;
}

export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token || !process.env.ADMIN_PASSWORD) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now / 1000) return false;
  const expected = Buffer.from(sign(exp));
  const got = Buffer.from(sig);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export function passwordMatches(input: string): boolean {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) return false;
  const a = createHmac("sha256", "cmp").update(input).digest();
  const b = createHmac("sha256", "cmp").update(pass).digest();
  return timingSafeEqual(a, b);
}

/** רק נתיב פנימי באתר (לא //evil.com ולא https://), כדי שאחרי כניסה לא יפנו החוצה */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
  return next;
}
