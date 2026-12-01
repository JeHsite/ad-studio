import { NextResponse } from "next/server";
import { createSessionToken, passwordMatches, safeNext, SESSION_COOKIE, SESSION_DAYS } from "@/lib/session";

export const runtime = "nodejs";

// הגנה בסיסית מניחוש סיסמה: עד 8 ניסיונות כושלים ל-IP בכל 10 דקות (בזיכרון של השרת)
const fails = new Map<string, { n: number; at: number }>();

export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const f = fails.get(ip);
  if (f && Date.now() - f.at < 10 * 60_000 && f.n >= 8) return NextResponse.json({ error: "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות" }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  const next = safeNext(String(form?.get("next") ?? ""));
  if (!process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "ADMIN_PASSWORD לא הוגדר בשרת" }, { status: 503 });
  if (!passwordMatches(password)) {
    fails.set(ip, { n: (f && Date.now() - f.at < 10 * 60_000 ? f.n : 0) + 1, at: Date.now() });
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "הסיסמה לא נכונה" }, { status: 401 });
  }
  fails.delete(ip);
  const res = NextResponse.json({ ok: true, next });
  res.cookies.set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  return res;
}
