import { NextResponse, type NextRequest } from "next/server";

/**
 * הגנה על הדשבורד והסטודיו בסיסמה (ADMIN_PASSWORD, משתמש: admin).
 * פתוחים לעולם רק: webhooks של Meta, הקרון (מוגן בסוד משלו), וקבצים חתומים.
 */
export function proxy(req: NextRequest) {
  const pass = process.env.ADMIN_PASSWORD;
  const isFiles = req.nextUrl.pathname.startsWith("/api/files/");
  if (!pass) {
    if (process.env.NODE_ENV === "production" && !isFiles) return new NextResponse("ADMIN_PASSWORD לא הוגדר", { status: 503 });
    return withAdmin(req);
  }
  const header = req.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const [user, pwd] = atob(encoded).split(":");
    if (user === "admin" && pwd === pass) return withAdmin(req);
  }
  // קבצים חתומים עוברים בלי סיסמה; החתימה נבדקת ב-route. מוחקים x-admin-ok שהגיע מבחוץ
  if (isFiles && req.nextUrl.searchParams.has("sig")) {
    const headers = new Headers(req.headers);
    headers.delete("x-admin-ok");
    return NextResponse.next({ request: { headers } });
  }
  return new NextResponse("נדרשת התחברות", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="agent", charset="UTF-8"' } });
}

function withAdmin(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-admin-ok", "1");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!api/whatsapp|api/meta/webhook|api/cron|_next/static|_next/image|favicon.ico|samples/).*)"],
};
