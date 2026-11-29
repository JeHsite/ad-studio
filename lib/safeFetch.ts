import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * הכלי מוריד דפים ותמונות לפי כתובת שהמשתמש מדביק, לכן חוסמים כתובות פנימיות
 * (localhost, רשתות פרטיות, metadata של ענן) כדי שהשרת לא ישמש כמתווך לרשת פנימית.
 */
function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) !== 4) return false;
  const [a, b] = v4.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function normalizeUrl(raw: string): URL {
  const trimmed = raw.trim();
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(withProto);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("רק כתובות http/https");
  return url;
}

export async function assertPublicUrl(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    throw new Error("כתובת פנימית חסומה");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error("כתובת פנימית חסומה");
    return;
  }
  try {
    const addrs = await lookup(host, { all: true });
    if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("כתובת פנימית חסומה");
  } catch (err) {
    if (err instanceof Error && err.message === "כתובת פנימית חסומה") throw err;
    // בסביבות עם פרוקסי ה-DNS המקומי לא תמיד פותר; ה-fetch עצמו יכשל אם הדומיין לא קיים.
  }
}

const UA =
  "Mozilla/5.0 (compatible; AdStudioBot/0.1; +https://github.com/) AppleWebKit/537.36 (KHTML, like Gecko)";

export async function safeFetch(rawUrl: string | URL, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  let url = typeof rawUrl === "string" ? normalizeUrl(rawUrl) : rawUrl;
  const { timeoutMs = 20000, ...rest } = init;
  // עוקבים אחרי הפניות ידנית כדי לבדוק גם את היעד של כל הפניה
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, {
      ...rest,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": UA, "accept-language": "he-IL,he;q=0.9,en;q=0.8", ...(rest.headers ?? {}) },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    return res;
  }
  throw new Error("יותר מדי הפניות");
}
