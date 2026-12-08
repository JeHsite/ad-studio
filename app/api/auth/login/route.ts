import { NextResponse } from "next/server";
import { allowAttempt, authenticate, clearAttempts, clientIp, countUsers, sessionScope } from "@/lib/auth";
import { createSessionToken, safeNext, sessionCookie } from "@/lib/session";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const email = String(form?.get("email") ?? "").trim();
  const password = String(form?.get("password") ?? "");
  const remember = form?.get("remember") === "on";
  const next = safeNext(String(form?.get("next") ?? ""));
  const ip = clientIp(req);
  // עד 10 ניסיונות ל-IP ו-6 לאימייל בכל 15 דקות
  const okIp = await allowAttempt(`login:ip:${ip}`, 10, 15);
  const okMail = await allowAttempt(`login:mail:${email.toLowerCase()}`, 6, 15);
  if (!okIp || !okMail) return NextResponse.json({ error: "יותר מדי ניסיונות. נסו שוב בעוד 15 דקות, או אפסו סיסמה" }, { status: 429 });
  if (!email || !password) return NextResponse.json({ error: "צריך אימייל וסיסמה" }, { status: 400 });

  if ((await countUsers()) === 0)
    return NextResponse.json({ error: "עוד לא נוצר אף חשבון. צריך קודם ליצור את החשבון הראשון (הסיסמה מ-Vercel משמשת שם כקוד ההקמה)", next: "/signup" }, { status: 409 });
  const user = await authenticate(email, password);
  if (!user) {
    await audit({ id: null, label: email.slice(0, 80) }, "login_failed", { details: { ip } });
    return NextResponse.json({ error: "האימייל או הסיסמה לא נכונים" }, { status: 401 });
  }
  await audit({ id: user.id, label: user.name }, "login", { details: { ip, remember } });

  await clearAttempts(`login:mail:${email.toLowerCase()}`);
  const days = remember ? 30 : 1;
  const c = sessionCookie(createSessionToken(user.id, days, undefined, sessionScope(user)), days);
  // כניסה ראשונה: מתחילים במדריך השימוש
  // בעל עסק נכנס ישר לעסק שלו; הסוכנות בכניסה ראשונה מתחילה במדריך
  const home = user.role === "client" ? `/dashboard/${user.business_id}` : null;
  const res = NextResponse.json({ ok: true, next: home ? (next.startsWith(home) ? next : home) : user.guide_seen_at ? next : "/dashboard/guide?welcome=1" });
  res.cookies.set(c.name, c.value, c.options);
  return res;
}
