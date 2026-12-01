import { NextResponse } from "next/server";
import { getUser, issueToken, listUsers, passwordProblem, removeUser, setPassword, validEmail, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db/client";
import { emailConfigured } from "@/lib/email";
import { audit, listAudit } from "@/lib/audit";

export const runtime = "nodejs";

/** מי מבצע: משתמש מחובר, או מי שנכנס עם מפתח הניהול (Basic Auth לסקריפטים, נחשב כבעל החשבון) */
async function actor(req: Request) {
  const id = req.headers.get("x-user-id");
  const user = id ? await getUser(id) : null;
  const isOwner = user ? user.role === "owner" : req.headers.get("x-admin-ok") === "1";
  return { user, isOwner };
}

const base = (req: Request) => (process.env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, "");

export async function GET(req: Request) {
  const { user, isOwner } = await actor(req);
  return NextResponse.json({ me: user, is_owner: isOwner, users: await listUsers(), email_service: emailConfigured(), audit: isOwner ? await listAudit({ limit: 60 }) : [] });
}

export async function POST(req: Request) {
  const { user, isOwner } = await actor(req);
  const body = (await req.json().catch(() => ({}))) as { action?: string; email?: string; user_id?: string; current?: string; password?: string };
  const who = { id: user?.id ?? null, label: user?.name ?? "מפתח ניהול" };

  if (body.action === "change_password") {
    if (!user) return NextResponse.json({ error: "צריך להיות מחובר עם משתמש" }, { status: 401 });
    const db = await getDb();
    const [r] = await db.query<{ password_hash: string }>("select password_hash from users where id = $1", [user.id]);
    if (!r || !(await verifyPassword(body.current ?? "", r.password_hash))) return NextResponse.json({ error: "הסיסמה הנוכחית לא נכונה" }, { status: 403 });
    const err = passwordProblem(body.password ?? "");
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    await setPassword(user.id, body.password!);
    await audit(who, "password_changed");
    return NextResponse.json({ ok: true });
  }

  if (!isOwner) return NextResponse.json({ error: "רק בעל החשבון יכול לנהל את הצוות" }, { status: 403 });

  if (body.action === "invite") {
    if (body.email && !validEmail(body.email)) return NextResponse.json({ error: "האימייל לא נראה תקין" }, { status: 400 });
    const raw = await issueToken("invite", { email: body.email || undefined, hours: 72 });
    await audit(who, "invite_created", { details: { email: body.email || null } });
    return NextResponse.json({ link: `${base(req)}/signup?invite=${raw}`, hours: 72 });
  }
  if (body.action === "reset_link" && body.user_id) {
    const target = await getUser(body.user_id);
    if (!target) return NextResponse.json({ error: "המשתמש לא נמצא" }, { status: 404 });
    const raw = await issueToken("reset", { userId: target.id, hours: 24 });
    await audit(who, "reset_link_created", { details: { user: target.name, email: target.email } });
    return NextResponse.json({ link: `${base(req)}/reset?token=${raw}`, hours: 24 });
  }
  if (body.action === "remove" && body.user_id) {
    if (body.user_id === user?.id) return NextResponse.json({ error: "אי אפשר להסיר את עצמך" }, { status: 400 });
    const target = await getUser(body.user_id);
    if (!(await removeUser(body.user_id))) return NextResponse.json({ error: "אי אפשר להסיר את בעל החשבון" }, { status: 400 });
    await audit(who, "user_removed", { details: { user: target?.name, email: target?.email } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
}
