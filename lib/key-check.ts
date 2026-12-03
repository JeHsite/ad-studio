/**
 * בדיקה חיה של מפתחות: לא רק "מוגדר", אלא שהשירות באמת מקבל את המפתח.
 * כל בדיקה היא קריאת קריאה-בלבד זולה (בלי ליצור תוכן ובלי לחייב), עם זמן קצוב ומטמון קצר
 * כדי שרענון של דף ההגדרות לא יציף את השירותים.
 * לא מחזירה ערכים של מפתחות ולא הודעות שגיאה גולמיות, רק סטטוס.
 */

export type KeyStatus = "ok" | "invalid" | "no_credit" | "unreachable" | "missing";

export const KEY_STATUS_HE: Record<KeyStatus, string> = {
  ok: "✓ עובד",
  invalid: "המפתח נדחה",
  no_credit: "אין קרדיט",
  unreachable: "לא הצלחתי לבדוק",
  missing: "חסר",
};

interface Check {
  env: string[];
  run: (key: string) => Promise<KeyStatus>;
}

async function get(url: string, headers: Record<string, string>): Promise<{ status: number; text: string }> {
  const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  return { status: res.status, text: (await res.text()).slice(0, 2000) };
}

const byStatus = (s: number): KeyStatus => (s >= 200 && s < 300 ? "ok" : s === 401 || s === 403 ? "invalid" : s === 402 ? "no_credit" : "unreachable");

export const CHECKS: Record<string, Check> = {
  ZERNIO_API_KEY: {
    env: ["ZERNIO_API_KEY", "LATE_API_KEY"],
    run: async (k) => byStatus((await get(`${(process.env.ZERNIO_BASE_URL || "https://zernio.com/api").replace(/\/$/, "")}/v1/profiles`, { Authorization: `Bearer ${k}` })).status),
  },
  FAL_KEY: {
    env: ["FAL_KEY"],
    run: async (k) => {
      const r = await get("https://rest.alpha.fal.ai/billing/user_balance", { Authorization: `Key ${k}` });
      if (r.status === 401) return "invalid";
      // מפתח עם הרשאות API בלבד מקבל 403 על החיוב: הוא תקין
      if (r.status === 403) return "ok";
      if (r.status !== 200) return "unreachable";
      const bal = Number(r.text.trim());
      return Number.isFinite(bal) && bal <= 0 ? "no_credit" : "ok";
    },
  },
  ANTHROPIC_API_KEY: {
    env: ["ANTHROPIC_API_KEY"],
    run: async (k) => byStatus((await get("https://api.anthropic.com/v1/models?limit=1", { "x-api-key": k, "anthropic-version": "2023-06-01" })).status),
  },
  ELEVENLABS_API_KEY: {
    env: ["ELEVENLABS_API_KEY"],
    run: async (k) => {
      const r = await get("https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": k });
      // מפתח מוגבל (בלי הרשאת קריאת משתמש) עדיין תקין
      if (r.status === 401 && /missing_permissions/.test(r.text)) return "ok";
      return byStatus(r.status);
    },
  },
  RESEND_API_KEY: {
    env: ["RESEND_API_KEY"],
    run: async (k) => {
      const r = await get("https://api.resend.com/domains", { Authorization: `Bearer ${k}` });
      // מפתח "שליחה בלבד" לא יכול לקרוא דומיינים, אבל הוא תקין
      if (r.status === 401 && /restricted_api_key/.test(r.text)) return "ok";
      return byStatus(r.status);
    },
  },
};

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; status: KeyStatus }>();

export async function checkKey(name: string): Promise<KeyStatus> {
  const c = CHECKS[name];
  if (!c) return "unreachable";
  const key = c.env.map((e) => process.env[e]?.trim()).find(Boolean);
  if (!key) return "missing";
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.status;
  let status: KeyStatus;
  try {
    status = await c.run(key);
  } catch {
    status = "unreachable";
  }
  // תקלת רשת לא נשמרת במטמון: שננסה שוב ברענון הבא
  if (status !== "unreachable") cache.set(name, { at: Date.now(), status });
  return status;
}

export async function checkAllKeys(): Promise<Record<string, KeyStatus>> {
  const names = Object.keys(CHECKS);
  const out = await Promise.all(names.map((n) => checkKey(n)));
  return Object.fromEntries(names.map((n, i) => [n, out[i]]));
}

/** לבדיקות בלבד */
export function _clearKeyCache() {
  cache.clear();
}
