import { NextResponse, type NextRequest } from "next/server";

/**
 * הגנה על הדשבורד והסטודיו בסיסמה (ADMIN_PASSWORD, משתמש: admin).
 * פתוחים לעולם רק: webhooks של Meta, הקרון (מוגן בסוד משלו), דף הלקוח (מוגן בטוקן), וקבצים חתומים.
 */
export function proxy(req: NextRequest) {
  // אף פעם לא סומכים על הכותרת הזו כשהיא מגיעה מבחוץ
  const headers = new Headers(req.headers);
  headers.delete("x-admin-ok");
  const pass = process.env.ADMIN_PASSWORD;
  const path = req.nextUrl.pathname;
  const isFiles = path.startsWith("/api/files/");
  const signedFile = isFiles && req.nextUrl.searchParams.has("sig");

  // CSRF: הדפדפן שולח סיסמת Basic שמורה אוטומטית, לכן בקשות משנות-מצב מתקבלות רק מאותו אתר
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const site = req.headers.get("sec-fetch-site"); // דפדפנים מודרניים תמיד שולחים
    const origin = req.headers.get("origin");
    const crossSite = site ? site !== "same-origin" && site !== "none" : !!origin && safeHost(origin) !== req.nextUrl.host;
    if (crossSite) return new NextResponse("cross-site request blocked", { status: 403 });
  }

  if (signedFile) return NextResponse.next({ request: { headers } }); // החתימה נבדקת ב-route

  if (!pass) {
    if (process.env.NODE_ENV === "production") return new NextResponse("ADMIN_PASSWORD לא הוגדר", { status: 503 });
    headers.set("x-admin-ok", "1");
    return NextResponse.next({ request: { headers } });
  }

  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Basic ")) {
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
  return new NextResponse("נדרשת התחברות", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="agent", charset="UTF-8"' } });
}

function safeHost(u: string) {
  try {
    return new URL(u).host;
  } catch {
    return "";
  }
}

/** השוואה בזמן קבוע (בלי node:crypto, שלא זמין בכל סביבות ה-proxy) */
function timingSafeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = {
  matcher: ["/((?!api/whatsapp|api/meta/webhook|api/meta/data-deletion|api/cron|r/|privacy|terms|data-deletion|_next/static|_next/image|favicon.ico|samples/).*)"],
};
