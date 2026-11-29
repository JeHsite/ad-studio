/**
 * Meta Graph API: קמפיינים, פוסטים ולידים.
 * מודל הסוכנות: טוקן אחד של System User בחשבון העסקי של הסוכנות (META_ACCESS_TOKEN),
 * שקיבל גישת שותף לנכסים של כל לקוח (חשבון מודעות, דף, אינסטגרם). לכל עסק שומרים רק את המזהים.
 * בלי טוקן: מצב הדגמה. כל הזרימה רצה ומחזירה מזהים מדומים, כדי לבדוק בלי חשבון אמיתי.
 */

const GRAPH = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`;

export const metaLive = () => !!process.env.META_ACCESS_TOKEN && process.env.META_DEMO !== "1";

export class MetaError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly userMessage?: string,
  ) {
    super(message);
  }
}

export async function graph<T = Record<string, unknown>>(
  path: string,
  opts: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, unknown>; form?: FormData; token?: string } = {},
): Promise<T> {
  const token = opts.token ?? process.env.META_ACCESS_TOKEN!;
  const method = opts.method ?? "GET";
  const url = new URL(`${GRAPH()}${path}`);
  let body: BodyInit | undefined;
  if (method === "GET" && opts.params)
    for (const [k, v] of Object.entries(opts.params)) url.searchParams.set(k, typeof v === "string" ? v : JSON.stringify(v));
  else if (opts.form) body = opts.form;
  else if (opts.params) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.params)) if (v !== undefined) p.set(k, typeof v === "string" ? v : JSON.stringify(v));
    body = p;
  }
  const res = await fetch(url, { method, body, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45000) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message: string; code: number; error_user_msg?: string } };
  if (!res.ok || data.error) throw new MetaError(data.error?.message ?? `Meta API ${res.status}`, data.error?.code, data.error?.error_user_msg);
  return data;
}

/** טוקן דף נדרש לפרסום פוסטים ולקריאת לידים */
const pageTokens = new Map<string, string>();
export async function pageToken(pageId: string): Promise<string> {
  const cached = pageTokens.get(pageId);
  if (cached) return cached;
  const r = await graph<{ access_token: string }>(`/${pageId}`, { params: { fields: "access_token" } });
  pageTokens.set(pageId, r.access_token);
  return r.access_token;
}

export const demoId = (kind: string) => `demo_${kind}_${Math.random().toString(36).slice(2, 10)}`;
