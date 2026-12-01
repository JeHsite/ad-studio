import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * חיבור של משתמש: עוגייה חתומה (HMAC) עם מזהה המשתמש ותאריך תפוגה.
 * "זכור אותי" = 30 יום, אחרת יום אחד. החתימה עם AGENT_SECRET, ולכן אי אפשר לזייף משתמש אחר.
 */
export const SESSION_COOKIE = "saar_session";
export const SESSION_DAYS = 30;

const key = () => {
  const s = process.env.AGENT_SECRET;
  if (s) return `session|${s}`;
  if (process.env.NODE_ENV === "production") throw new Error("AGENT_SECRET לא הוגדר");
  return "session|dev";
};
const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function createSessionToken(userId: string, days = SESSION_DAYS, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + Math.round(days * 86400);
  const payload = `${userId}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

/** מחזיר את מזהה המשתמש אם העוגייה תקינה ובתוקף */
export function verifySessionToken(token: string | undefined | null, now = Date.now()): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [uid, exp, sig] = parts;
  if (!/^usr_[\w]+$/.test(uid) || !/^\d+$/.test(exp) || Number(exp) < now / 1000) return null;
  let expected: Buffer;
  try {
    expected = Buffer.from(sign(`${uid}.${exp}`));
  } catch {
    return null;
  }
  const got = Buffer.from(sig);
  return got.length === expected.length && timingSafeEqual(got, expected) ? uid : null;
}

/** רק נתיב פנימי באתר (לא //evil.com ולא https://), כדי שאחרי כניסה לא יפנו החוצה */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
  return next;
}

export function sessionCookie(token: string, days: number) {
  return {
    name: SESSION_COOKIE,
    value: token,
    options: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: Math.round(days * 86400) },
  };
}
