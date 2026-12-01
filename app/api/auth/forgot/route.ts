import { NextResponse } from "next/server";
import { allowAttempt, clientIp, findUserByEmail, issueToken } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { emailConfigured, resetEmailHtml, sendEmail } from "@/lib/email";

export const runtime = "nodejs";

/** שכחתי סיסמה: שולחים קישור למייל (אם יש שירות מייל). התשובה זהה תמיד, כדי לא לחשוף אילו חשבונות קיימים */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const email = String(form?.get("email") ?? "").trim();
  if (!(await allowAttempt(`forgot:ip:${clientIp(req)}`, 5, 30))) return NextResponse.json({ error: "יותר מדי בקשות. נסו שוב בעוד חצי שעה" }, { status: 429 });
  const mail = emailConfigured();
  if (mail && email) {
    const user = await findUserByEmail(email);
    if (user) {
      const raw = await issueToken("reset", { userId: user.id, hours: 1 });
      const base = (process.env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, "");
      await sendEmail(user.email, `איפוס סיסמה · ${BRAND.name}`, resetEmailHtml(user.name, `${base}/reset?token=${raw}`, BRAND.name));
    }
  }
  return NextResponse.json({ ok: true, email_service: mail });
}
