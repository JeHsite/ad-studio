import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Data Deletion Callback של Meta (נדרש באישור אפליקציה).
 * Meta שולחת signed_request עם מזהה המשתמש; מאמתים בחתימה עם סוד האפליקציה,
 * רושמים בקשה לצוות, ומחזירים קישור סטטוס וקוד אישור.
 */
function parseSignedRequest(signed: string, secret: string): { user_id?: string } | null {
  const [sig, payload] = signed.split(".");
  if (!sig || !payload) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const got = Buffer.from(sig.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const secret = process.env.META_APP_SECRET;
  const form = await req.formData().catch(() => null);
  const signed = form?.get("signed_request");
  if (!secret || typeof signed !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });
  const data = parseSignedRequest(signed, secret);
  if (!data) return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  const code = randomUUID().slice(0, 8);
  // השירות לא שומר נתוני התחברות של משתמשי פייסבוק; הבקשה נרשמת לבדיקה ידנית של הצוות
  console.warn("meta data deletion request", { user_id: data.user_id, code });
  const base = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
  return NextResponse.json({ url: `${base}/data-deletion?code=${code}`, confirmation_code: code });
}
