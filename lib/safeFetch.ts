import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * הכלי מוריד דפים ותמונות לפי כתובות שמגיעות מבחוץ (בעל העסק, אתרים, המודל),
 * לכן חוסמים כל כתובת שאינה ציבורית: localhost, רשתות פרטיות, metadata של ענן, ועוד.
 * BlockList של Node מזהה גם כתובות IPv4 שמוסוות כ-IPv6 (למשל [::ffff:7f00:1]).
 */
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2001:db8::", 32], ["2002::", 16],
] as const)
  blocked.addSubnet(net, prefix, "ipv6");

export function isBlockedIp(ip: string): boolean {
  const type = isIP(ip);
  if (!type) return true;
  return blocked.check(ip, type === 6 ? "ipv6" : "ipv4");
}

export function normalizeUrl(raw: string): URL {
  const trimmed = raw.trim();
  // סכמה אחרת מ-http/https (file://, ftp://, data:, javascript:) נדחית במפורש
  if ((/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) || /^(data|javascript|file|blob):/i.test(trimmed))
    throw new Error("רק כתובות http/https");
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(withProto);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("רק כתובות http/https");
  if (url.username || url.password) throw new Error("כתובת עם פרטי התחברות חסומה");
  return url;
}

const BLOCKED = "כתובת פנימית חסומה";

export async function assertPublicUrl(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.localhost|.*\.internal|.*\.local)$/i.test(host)) throw new Error(BLOCKED);
  if (isIP(host)) {
    if (isBlockedIp(host)) throw new Error(BLOCKED);
    return;
  }
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host, { all: true });
  } catch {
    // בייצור (Vercel) DNS עובד: כשל פירוש = חוסמים. בסביבת פיתוח מאחורי פרוקסי, ה-DNS המקומי לא תמיד פותר
    if (process.env.VERCEL) throw new Error("לא הצלחתי לאתר את הכתובת");
    return;
  }
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) throw new Error(BLOCKED);
}

const UA = "Mozilla/5.0 (compatible; MarketingAgent/0.2) AppleWebKit/537.36 (KHTML, like Gecko)";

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

/** קורא גוף תגובה עם תקרת גודל, כדי שקובץ ענק לא יפיל את השרת */
export async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new Error(`הקובץ גדול מדי (${Math.round(declared / 1e6)}MB)`);
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`הקובץ גדול מדי (מעל ${Math.round(maxBytes / 1e6)}MB)`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export const MAX_IMAGE_BYTES = 15_000_000;
export const MAX_PAGE_BYTES = 3_000_000;

export async function fetchBytes(url: string, maxBytes = MAX_IMAGE_BYTES): Promise<{ data: Uint8Array; contentType: string }> {
  const res = await safeFetch(url);
  if (!res.ok) throw new Error(`ההורדה נכשלה (${res.status})`);
  return { data: await readCapped(res, maxBytes), contentType: res.headers.get("content-type") ?? "application/octet-stream" };
}

export async function fetchText(url: string | URL, maxBytes = MAX_PAGE_BYTES, timeoutMs?: number): Promise<{ text: string; res: Response }> {
  const res = await safeFetch(url, timeoutMs ? { timeoutMs } : {});
  const data = await readCapped(res, maxBytes);
  return { text: new TextDecoder().decode(data), res };
}
