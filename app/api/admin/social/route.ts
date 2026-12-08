import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import { actorFrom, audit } from "@/lib/audit";
import * as repo from "@/lib/db/repo";
import { connectLink, disconnectAccount, listAccounts, PLATFORM_HE, SOCIAL_PLATFORMS, socialConfigured, type SocialPlatform } from "@/lib/social";

export const runtime = "nodejs";

/** החשבונות המחוברים של הלקוח ברשתות */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("business_id") ?? "";
  const deny = denyOtherBusiness(req, id);
  if (deny) return deny;
  const b = await repo.getBusiness(id);
  if (!b) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  try {
    return NextResponse.json({ configured: socialConfigured(), platforms: SOCIAL_PLATFORMS.map((p) => ({ id: p, name: PLATFORM_HE[p] })), accounts: await listAccounts(b) });
  } catch (e) {
    return NextResponse.json({ configured: true, platforms: SOCIAL_PLATFORMS.map((p) => ({ id: p, name: PLATFORM_HE[p] })), accounts: [], error: e instanceof Error ? e.message : "שגיאה" });
  }
}

/** connect: קישור חיבור לרשת · disconnect: ניתוק חשבון */
export async function POST(req: Request) {
  const body = (await req.json()) as { business_id?: string; action?: string; platform?: string; account_id?: string };
  const b = body.business_id ? await repo.getBusiness(body.business_id) : null;
  const deny = denyOtherBusiness(req, b?.id);
  if (deny) return deny;
  if (!b) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  try {
    if (body.action === "connect" && (SOCIAL_PLATFORMS as readonly string[]).includes(body.platform ?? "")) {
      const base = (process.env.PUBLIC_BASE_URL || new URL(req.url).origin).replace(/\/$/, "");
      const link = await connectLink(b, body.platform as SocialPlatform, `${base}/connected`);
      await audit(await actorFrom(req), "social_link_created", { business_id: b.id, details: { platform: body.platform } });
      return NextResponse.json({ link });
    }
    if (body.action === "disconnect" && body.account_id) {
      const own = (await listAccounts(b)).find((a) => a.id === body.account_id);
      if (!own) return NextResponse.json({ error: "החשבון לא שייך ללקוח הזה" }, { status: 404 });
      await disconnectAccount(own.id);
      await audit(await actorFrom(req), "social_disconnected", { business_id: b.id, details: { platform: own.platform, username: own.username } });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "שגיאה" }, { status: 502 });
  }
}
