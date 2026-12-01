import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { allowAttempt, clientIp, consumeToken, countUsers, createUser, passwordProblem, peekToken, setupCodeMatches, validEmail } from "@/lib/auth";
import { createSessionToken, sessionCookie } from "@/lib/session";

export const runtime = "nodejs";

/**
 * הרשמה: החשבון הראשון = בעל החשבון, ודורש קוד הקמה (ADMIN_PASSWORD מ-Vercel) כדי שזר לא יקדים.
 * אחריו: רק עם קישור הזמנה מדף הצוות.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const get = (k: string) => String(form?.get(k) ?? "").trim();
  const name = get("name");
  const email = get("email");
  const password = String(form?.get("password") ?? "");
  const invite = get("invite");
  const setupCode = String(form?.get("setup_code") ?? "");

  if (!(await allowAttempt(`signup:ip:${clientIp(req)}`, 10, 60))) return NextResponse.json({ error: "יותר מדי ניסיונות. נסו שוב בעוד שעה" }, { status: 429 });
  if (!name) return NextResponse.json({ error: "איך קוראים לך?" }, { status: 400 });
  if (!validEmail(email)) return NextResponse.json({ error: "האימייל לא נראה תקין" }, { status: 400 });
  const pwErr = passwordProblem(password);
  if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });

  const first = (await countUsers()) === 0;
  let role: "owner" | "staff" = "staff";
  if (first) {
    if (!setupCodeMatches(setupCode)) return NextResponse.json({ error: "קוד ההקמה לא נכון. זו הסיסמה שמוגדרת ב-Vercel תחת ADMIN_PASSWORD" }, { status: 403 });
    role = "owner";
  } else {
    const t = await peekToken(invite, "invite");
    if (!t) return NextResponse.json({ error: "ההרשמה פתוחה רק בהזמנה. בקשו מבעל החשבון קישור הזמנה" }, { status: 403 });
    if (t.email && t.email !== email.toLowerCase()) return NextResponse.json({ error: `ההזמנה הזו נשלחה לאימייל ${t.email}` }, { status: 403 });
  }

  try {
    const user = await createUser({ email, name, password, role });
    if (!first) await consumeToken(invite, "invite");
    await audit({ id: user.id, label: user.name }, "signup", { details: { email: user.email, role } });
    const c = sessionCookie(createSessionToken(user.id, 30), 30);
    const res = NextResponse.json({ ok: true, next: "/dashboard/guide?welcome=1", role });
    res.cookies.set(c.name, c.value, c.options);
    return res;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ההרשמה נכשלה" }, { status: 400 });
  }
}

/** מצב ההרשמה לטופס: האם זה החשבון הראשון, והאם ההזמנה בתוקף */
export async function GET(req: Request) {
  const invite = new URL(req.url).searchParams.get("invite") ?? "";
  const first = (await countUsers()) === 0;
  const t = invite ? await peekToken(invite, "invite") : null;
  return NextResponse.json({ first, invite_valid: !!t, invite_email: t?.email ?? null });
}
