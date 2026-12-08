import { NextResponse } from "next/server";
import { actorFrom, audit } from "@/lib/audit";
import { getUser, issueToken, listClientUsers, removeUser, validEmail } from "@/lib/auth";
import { clientBiz } from "@/lib/access";
import * as repo from "@/lib/db/repo";
import { emailConfigured, sendEmail } from "@/lib/email";
import { BRAND } from "@/lib/brand";

export const runtime = "nodejs";

/**
 * כניסה של בעל העסק למערכת (אימייל + סיסמה). רק הסוכנות מנהלת את זה:
 * GET = מי נכנס לעסק, POST invite = קישור הרשמה לעסק הזה בלבד, reset_link / remove.
 */
type Ctx = { params: Promise<{ id: string }> };
const base = (req: Request) => (process.env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, "");

async function guard(req: Request, id: string) {
  if (clientBiz(req)) return { error: NextResponse.json({ error: "רק הסוכנות מנהלת גישה" }, { status: 403 }) };
  const business = await repo.getBusiness(id);
  if (!business) return { error: NextResponse.json({ error: "העסק לא נמצא" }, { status: 404 }) };
  return { business };
}

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const g = await guard(req, id);
  if (g.error) return g.error;
  const users = await listClientUsers(id);
  return NextResponse.json({ users: users.map((u) => ({ id: u.id, name: u.name, email: u.email, last_login_at: u.last_login_at })), email_service: emailConfigured() });
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const g = await guard(req, id);
  if (g.error) return g.error;
  const b = g.business!;
  const body = (await req.json().catch(() => ({}))) as { action?: string; email?: string; user_id?: string };
  const who = await actorFrom(req);

  if (body.action === "invite") {
    const email = (body.email ?? "").trim();
    if (!validEmail(email)) return NextResponse.json({ error: "צריך אימייל תקין של בעל העסק" }, { status: 400 });
    const raw = await issueToken("invite", { email, hours: 7 * 24, businessId: b.id });
    const link = `${base(req)}/signup?invite=${raw}`;
    let emailed = false;
    if (emailConfigured()) {
      emailed = await sendEmail(
        email,
        `הכניסה שלך ל${BRAND.name} · ${b.name}`,
        `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6"><p>שלום,</p><p>הוזמנת להיכנס ל${BRAND.name} של <b>${escapeHtml(b.name)}</b>: לראות לידים ותוצאות, לאשר מודעות ולדבר עם סער.</p><p><a href="${link}" style="display:inline-block;background:#111a1b;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none">בחירת סיסמה וכניסה</a></p><p style="color:#666;font-size:13px">הקישור בתוקף לשבוע.</p></div>`,
      ).catch(() => false);
    }
    await audit(who, "client_invite_created", { business_id: b.id, details: { email, emailed } });
    return NextResponse.json({ link, days: 7, emailed });
  }

  const target = body.user_id ? await getUser(body.user_id) : null;
  if (!target || target.role !== "client" || target.business_id !== b.id) return NextResponse.json({ error: "המשתמש לא נמצא בעסק הזה" }, { status: 404 });

  if (body.action === "reset_link") {
    const raw = await issueToken("reset", { userId: target.id, hours: 24 });
    await audit(who, "reset_link_created", { business_id: b.id, details: { user: target.name, email: target.email } });
    return NextResponse.json({ link: `${base(req)}/reset?token=${raw}`, hours: 24 });
  }
  if (body.action === "remove") {
    await removeUser(target.id);
    await audit(who, "client_access_removed", { business_id: b.id, details: { user: target.name, email: target.email } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
