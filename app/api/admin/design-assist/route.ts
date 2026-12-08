import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import { getProduct } from "@/lib/catalog";
import * as repo from "@/lib/db/repo";
import { designAssist, type AssistTurn } from "@/lib/design-assist";
import type { AssistImage, EditorSpec } from "@/lib/design-assist-core";

export const runtime = "nodejs";
export const maxDuration = 120;

/** עיצוב ביחד עם סער: הודעה מהעורך + העיצוב הנוכחי, בחזרה תשובה ושינויים */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    business_id?: string;
    product_id?: string;
    message?: string;
    spec?: EditorSpec;
    images?: AssistImage[];
    history?: AssistTurn[];
    snapshot?: string;
  } | null;
  const business = body?.business_id ? await repo.getBusiness(body.business_id) : null;
  if (!business) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, business.id);
  if (deny) return deny;
  const message = String(body?.message ?? "").trim();
  if (!message) return NextResponse.json({ error: "הודעה ריקה" }, { status: 400 });
  if (!body?.spec?.overlay) return NextResponse.json({ error: "חסר העיצוב הנוכחי" }, { status: 400 });

  // צילום ה-canvas: data URL של JPEG/PNG, עד בערך 1.5MB
  let snapshot: { data: string; mime: "image/jpeg" | "image/png" } | null = null;
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(body.snapshot ?? "");
  if (m && m[2].length < 2_000_000) snapshot = { mime: m[1] as "image/jpeg" | "image/png", data: m[2] };

  const images = (Array.isArray(body.images) ? body.images : [])
    .slice(0, 30)
    .map((i) => ({ asset_id: typeof i.asset_id === "string" ? i.asset_id : undefined, url: typeof i.url === "string" ? i.url : undefined, label: String(i.label ?? "").slice(0, 120) }));
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .slice(-8);
  const product = body.product_id ? await getProduct(business.id, body.product_id) : null;

  try {
    const r = await designAssist({ business, spec: body.spec, message, images, product, history, snapshot });
    return NextResponse.json(r);
  } catch (e) {
    console.error("design assist failed", e);
    return NextResponse.json({ error: "סער לא הצליח לענות כרגע. אפשר לנסות שוב בעוד רגע." }, { status: 502 });
  }
}
