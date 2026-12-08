import { revokedClient } from "@/lib/access-server";
import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import { handleMessage, type IncomingMessage } from "@/lib/agent/router";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * סימולטור: אותו סוכן, אותם כלים ואותם כפתורי אישור כמו בוואטסאפ, רק בדפדפן.
 * מאפשר לבדוק הכל לפני שמחברים מספר וואטסאפ אמיתי.
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const businessId = String(form.get("business_id") ?? "");
  const deny = denyOtherBusiness(req, businessId);
  if (deny) return deny;
  const gone = await revokedClient(req);
  if (gone) return gone;
  const business = await repo.getBusiness(businessId);
  if (!business) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });

  let msg: IncomingMessage;
  const file = form.get("file");
  if (form.get("button_id")) msg = { kind: "button", buttonId: String(form.get("button_id")), title: String(form.get("button_title") ?? "") };
  else if (file instanceof File && file.size) {
    const data = new Uint8Array(await file.arrayBuffer());
    msg = file.type.startsWith("audio/") ? { kind: "audio", data, mime: file.type } : { kind: "image", data, mime: file.type, caption: String(form.get("text") ?? "") || undefined };
  } else {
    const text = String(form.get("text") ?? "").trim();
    if (!text) return NextResponse.json({ error: "הודעה ריקה" }, { status: 400 });
    msg = { kind: "text", text };
  }
  await handleMessage(business, msg, "web");
  return NextResponse.json({ messages: await repo.recentMessages(businessId, 200) });
}

/** ההודעות האחרונות עם סער (לחלון הצף) */
export async function GET(req: Request) {
  const businessId = new URL(req.url).searchParams.get("business_id") ?? "";
  const deny = denyOtherBusiness(req, businessId);
  if (deny) return deny;
  if (!(await repo.getBusiness(businessId))) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  return NextResponse.json({ messages: await repo.recentMessages(businessId, 80) });
}
