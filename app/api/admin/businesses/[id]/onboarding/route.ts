import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { waStartLink, welcomeNewBusiness } from "@/lib/agent/onboarding";
import * as repo from "@/lib/db/repo";
import { checkMetaConnection } from "@/lib/meta/health";
import { clientReportUrl } from "@/lib/report";

export const runtime = "nodejs";
export const maxDuration = 60;

/** פרטי קליטה: קישור + QR לשיחה עם הסוכנת, וקישור לדף הלקוח */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await repo.getBusiness(id);
  if (!b) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const link = waStartLink(b.name);
  return NextResponse.json({
    wa_link: link,
    qr: link ? await QRCode.toDataURL(link, { margin: 1, width: 240 }) : null,
    report_url: clientReportUrl(b.id),
  });
}

/** action=check: בדיקת חיבור Meta · action=welcome: שליחת הודעת פתיחה שוב */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await repo.getBusiness(id);
  if (!b) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const { action } = (await req.json()) as { action?: string };
  if (action === "welcome") return NextResponse.json(await welcomeNewBusiness(b));
  const r = await checkMetaConnection(b);
  if (r.ready && !b.profile.meta_ready_at) await repo.updateProfile(b.id, { meta_ready_at: new Date().toISOString() });
  return NextResponse.json(r);
}
