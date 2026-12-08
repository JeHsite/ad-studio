import { NextResponse } from "next/server";

/**
 * הרשאות של בעל עסק (משתמש client). חסום כברירת מחדל: רק מה שכתוב כאן פתוח לו,
 * וכל route חדש נשאר של הסוכנות עד שמוסיפים אותו כאן במפורש.
 *
 * שתי שכבות:
 *  1. proxy.ts: clientMayRequest() קובע לאילו נתיבים בעל העסק מגיע בכלל
 *  2. בכל route שפתוח לו: denyOtherBusiness() בודק שהעסק המבוקש הוא שלו
 */

/** נתיבי API פתוחים לבעל עסק. "own" = רק כשהמזהה בנתיב הוא העסק שלו */
const API: { re: RegExp; methods: string[] | "*"; own?: boolean }[] = [
  { re: /^\/api\/auth\/me$/, methods: ["GET"] },
  { re: /^\/api\/admin\/businesses$/, methods: ["GET"] }, // הרשימה מסוננת לעסק שלו ב-route
  { re: /^\/api\/admin\/businesses\/([^/]+)$/, methods: ["GET", "PATCH"], own: true },
  { re: /^\/api\/admin\/simulate$/, methods: "*" },
  { re: /^\/api\/admin\/ads$/, methods: "*" },
  { re: /^\/api\/admin\/design-assist$/, methods: "*" },
  { re: /^\/api\/admin\/products$/, methods: "*" },
  { re: /^\/api\/admin\/social$/, methods: ["GET"] },
  { re: /^\/api\/admin\/videos$/, methods: "*" },
  { re: /^\/api\/admin\/videos\/[^/]+(\/frame)?$/, methods: "*" },
  { re: /^\/api\/admin\/uploads(\/[^/]+)?$/, methods: "*" },
  { re: /^\/api\/admin\/leads\/[^/]+$/, methods: ["PATCH"] },
  { re: /^\/api\/files\/[^/]+$/, methods: ["GET", "HEAD"] },
  { re: /^\/api\/img$/, methods: ["GET"] },
];

/** דפים פתוחים לבעל עסק (מעבר לדפים הציבוריים) */
function pageAllowed(path: string, biz: string): boolean {
  if (path === `/dashboard/${biz}` || path.startsWith(`/dashboard/${biz}/`)) return true;
  return path === "/studio" || path === "/studio/product";
}

export function clientMayRequest(path: string, method: string, biz: string): boolean {
  if (!path.startsWith("/api/")) return pageAllowed(path, biz);
  for (const r of API) {
    const m = r.re.exec(path);
    if (!m) continue;
    if (r.methods !== "*" && !r.methods.includes(method)) return false;
    if (r.own && decodeURIComponent(m[1]) !== biz) return false;
    return true;
  }
  return false;
}

/** העסק של בעל העסק המחובר (null = סוכנות / מפתח ניהול). הכותרת נקבעת רק ב-proxy */
export function clientBiz(req: Request): string | null {
  return req.headers.get("x-client-biz") || null;
}

/** null אם מותר; אחרת תשובת 403 מוכנה. לסוכנות תמיד מותר */
export function denyOtherBusiness(req: Request, businessId: string | null | undefined): NextResponse | null {
  const biz = clientBiz(req);
  if (!biz || (businessId && businessId === biz)) return null;
  return NextResponse.json({ error: "אין לך גישה לעסק הזה" }, { status: 403 });
}
