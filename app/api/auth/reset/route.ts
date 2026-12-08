import { NextResponse } from "next/server";
import { allowAttempt, clientIp, consumeToken, findUserByEmail, getUser, passwordProblem, peekToken, sessionScope, setPassword, setupCodeMatches } from "@/lib/auth";
import { createSessionToken, sessionCookie } from "@/lib/session";
import { audit } from "@/lib/audit";

export const runtime = "nodejs";

/**
 * סיסמה חדשה. שתי דרכים:
 *  - קישור איפוס (מהמייל, או שבעל החשבון יצר בדף הצוות)
 *  - קוד שחזור (ADMIN_PASSWORD מ-Vercel) + האימייל: לבעל החשבון שאין לו שירות מייל
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const email = String(form?.get("email") ?? "").trim();
  const code = String(form?.get("recovery_code") ?? "");
  const password = String(form?.get("password") ?? "");
  if (!(await allowAttempt(`reset:ip:${clientIp(req)}`, 8, 30))) return NextResponse.json({ error: "יותר מדי ניסיונות. נסו שוב בעוד חצי שעה" }, { status: 429 });
  const pwErr = passwordProblem(password);
  if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });

  let userId: string | null = null;
  if (token) {
    if (!(await peekToken(token, "reset"))) return NextResponse.json({ error: "הקישור פג תוקף או כבר שומש. אפשר לבקש קישור חדש" }, { status: 400 });
    userId = (await consumeToken(token, "reset"))?.user_id ?? null;
  } else {
    if (!setupCodeMatches(code)) return NextResponse.json({ error: "קוד השחזור לא נכון" }, { status: 403 });
    userId = (await findUserByEmail(email))?.id ?? null;
    if (!userId) return NextResponse.json({ error: "אין חשבון עם האימייל הזה" }, { status: 404 });
  }
  const user = userId ? await getUser(userId) : null;
  if (!user) return NextResponse.json({ error: "החשבון לא נמצא" }, { status: 404 });
  await setPassword(user.id, password);
  await audit({ id: user.id, label: user.name }, "password_reset", { details: { via: token ? "link" : "recovery_code" } });
  const c = sessionCookie(createSessionToken(user.id, 1, undefined, sessionScope(user)), 1);
  const res = NextResponse.json({ ok: true, next: user.role === "client" ? `/dashboard/${user.business_id}` : "/dashboard" });
  res.cookies.set(c.name, c.value, c.options);
  return res;
}
