import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSessionToken } from "./lib/session";
import { clientMayRequest } from "./lib/access";

/**
 * הגנה על הדשבורד והסטודיו: משתמש מחובר (עוגייה חתומה), או Basic Auth (admin + ADMIN_PASSWORD) לסקריפטים.
 * פתוחים לעולם: דף הבית, מסך הכניסה, webhooks של Meta, הקרון (סוד משלו), דף הלקוח (טוקן), קבצים חתומים,
 * דפים משפטיים, ונכסים סטטיים (רקעים, לוגו, אייקונים).
 */
const PUBLIC_EXACT = new Set(["/", "/login", "/signup", "/forgot", "/reset", "/connected", "/api/auth/login", "/api/auth/logout", "/api/auth/signup", "/api/auth/forgot", "/api/auth/reset", "/api/health", "/robots.txt"]);
const PUBLIC_PREFIX = ["/backgrounds/", "/brand/", "/icon", "/apple-icon", "/opengraph-image"];

export function proxy(req: NextRequest) {
  // אף פעם לא סומכים על הכותרת הזו כשהיא מגיעה מבחוץ
  const headers = new Headers(req.headers);
  headers.delete("x-admin-ok");
  headers.delete("x-user-id");
  headers.delete("x-client-biz");
  const pass = process.env.ADMIN_PASSWORD;
  const path = req.nextUrl.pathname;
  const isFiles = path.startsWith("/api/files/");
  const signedFile = isFiles && req.nextUrl.searchParams.has("sig");

  // CSRF: הדפדפן שולח עוגייה / סיסמה שמורה אוטומטית, לכן בקשות משנות-מצב מתקבלות רק מאותו אתר
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const site = req.headers.get("sec-fetch-site"); // דפדפנים מודרניים תמיד שולחים
    const origin = req.headers.get("origin");
    const crossSite = site ? site !== "same-origin" && site !== "none" : !!origin && safeHost(origin) !== req.nextUrl.host;
    if (crossSite) return new NextResponse("cross-site request blocked", { status: 403 });
  }

  if (PUBLIC_EXACT.has(path) || PUBLIC_PREFIX.some((p) => path.startsWith(p))) return NextResponse.next({ request: { headers } });
  if (signedFile) return NextResponse.next({ request: { headers } }); // החתימה נבדקת ב-route

  // משתמש מחובר (עוגייה חתומה עם מזהה המשתמש, ולבעל עסק גם העסק שלו)
  const sess = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (sess && !sess.biz) {
    headers.set("x-admin-ok", "1");
    headers.set("x-user-id", sess.uid);
    return NextResponse.next({ request: { headers } });
  }
  if (sess?.biz) {
    // בעל עסק: רק העסק שלו, וחסום כברירת מחדל (lib/access.ts)
    headers.set("x-user-id", sess.uid);
    headers.set("x-client-biz", sess.biz);
    if (clientMayRequest(path, req.method, sess.biz)) return NextResponse.next({ request: { headers } });
    if (!path.startsWith("/api/")) return NextResponse.redirect(new URL(`/dashboard/${sess.biz}`, req.url));
    return NextResponse.json({ error: "אין לך גישה לזה" }, { status: 403 });
  }

  // מפתח ניהול לסקריפטים: Basic Auth עם admin + ADMIN_PASSWORD
  const auth = req.headers.get("authorization") ?? "";
  if (pass && auth.startsWith("Basic ")) {
    let decoded = "";
    try {
      decoded = atob(auth.slice(6));
    } catch {
      /* כותרת פגומה */
    }
    const i = decoded.indexOf(":");
    if (i > 0 && decoded.slice(0, i) === "admin" && timingSafeEq(decoded.slice(i + 1), pass)) {
      headers.set("x-admin-ok", "1");
      return NextResponse.next({ request: { headers } });
    }
  }
  // בפיתוח בלי סיסמה מוגדרת: פתוח (נוח לבדיקות מקומיות)
  if (!pass && process.env.NODE_ENV !== "production" && !req.cookies.get(SESSION_COOKIE)) {
    headers.set("x-admin-ok", "1");
    return NextResponse.next({ request: { headers } });
  }

  // דפדפן שמנווט לדף: למסך הכניסה. בקשת API: 401
  const wantsPage = req.method === "GET" && !path.startsWith("/api/") && (req.headers.get("accept") ?? "").includes("text/html");
  if (wantsPage) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.json({ error: "נדרשת התחברות" }, { status: 401 });
}

function safeHost(u: string) {
  try {
    return new URL(u).host;
  } catch {
    return "";
  }
}

function timingSafeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = {
  matcher: ["/((?!api/whatsapp|api/meta/webhook|api/meta/data-deletion|api/cron|r/|privacy|terms|data-deletion|_next/static|_next/image|favicon.ico|samples/).*)"],
};
