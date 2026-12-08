import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import { actorFrom, audit } from "@/lib/audit";
import { normalizePlacement, type Aspect, type FontFamily, type LogoPlacement, type Overlay, type Template } from "@/lib/compose-core";
import * as repo from "@/lib/db/repo";
import { businessLogo, loadImageFrom, normalizeImage, renderAdPng } from "@/lib/render/server";
import { fetchBytes } from "@/lib/safeFetch";

export const runtime = "nodejs";

export interface AdSpec {
  aspect: Aspect;
  template: Template;
  font: FontFamily;
  color: string;
  overlay: Overlay;
  image: { asset_id?: string; url?: string } | null;
  /** מיקום הלוגו למודעה הזאת בלבד. בלי: לפי ההגדרה של העסק */
  logo?: LogoPlacement;
}

/** המודעות של העסק + חומרים לעורך */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("business_id") ?? "";
  const b = await repo.getBusiness(id);
  if (!b) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, b.id);
  if (deny) return deny;
  const [ads, uploads] = await Promise.all([repo.listAssets(b.id, "ad"), repo.listAssets(b.id, "upload")]);
  return NextResponse.json({
    brand: {
      name: b.name,
      color: b.profile.brand_color ?? "#7a4a24",
      logo_asset_id: b.profile.logo_asset_id ?? null,
      logo: normalizePlacement(b.profile.logo_placement),
    },
    ads,
    images: uploads.filter((a) => a.mime.startsWith("image/")),
  });
}

/** שמירה: מרנדרים בשרת (אותו מנוע כמו בוואטסאפ) ושומרים כמודעה בתיק */
export async function POST(req: Request) {
  const { business_id, spec } = (await req.json()) as { business_id?: string; spec?: AdSpec };
  const b = business_id ? await repo.getBusiness(business_id) : null;
  if (!b || !spec) return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });
  const deny = denyOtherBusiness(req, b.id);
  if (deny) return deny;
  let image = null;
  try {
    // תמונה מהתיק שהגיעה ככתובת פנימית (למשל מוצר שתמונתו נשמרה אצלנו): טוענים ישר מהתיק של אותו עסק
    const own = spec.image?.url && !spec.image.asset_id ? /^\/api\/files\/([\w-]+)(?:\?|$)/.exec(spec.image.url)?.[1] : undefined;
    const assetId = spec.image?.asset_id ?? own;
    if (assetId) {
      const a = await repo.getAsset(assetId, b.id);
      if (!a && own) throw new Error("not found");
      if (a) image = await loadImageFrom(a.data);
    } else if (spec.image?.url) {
      const { data, contentType } = await fetchBytes(spec.image.url);
      const norm = await normalizeImage(data, contentType);
      image = await loadImageFrom(norm.data);
    }
  } catch {
    return NextResponse.json({ error: "לא הצלחתי לטעון את התמונה" }, { status: 400 });
  }
  // הלוגו של העסק, במיקום שנבחר למודעה הזאת (או ברירת המחדל של העסק)
  const brandLogo = await businessLogo({ id: b.id, profile: { ...b.profile, logo_placement: { ...normalizePlacement(b.profile.logo_placement), show: true } } });
  const placement = spec.logo ? normalizePlacement(spec.logo) : normalizePlacement(b.profile.logo_placement);
  const png = renderAdPng({ aspect: spec.aspect, template: spec.template, font: spec.font, color: spec.color, brand: b.name, overlay: spec.overlay, image, logo: brandLogo?.logo ?? null, logoPlacement: placement });
  const id = await repo.saveAsset(b.id, "ad", "image/png", new Uint8Array(png), {
    headline: spec.overlay.headline,
    aspect: spec.aspect,
    template: spec.template,
    editor: spec,
    source: "editor",
  });
  await repo.logActivity(b.id, "ad");
  await audit(await actorFrom(req), "ad_saved", { business_id: b.id, details: { headline: spec.overlay.headline, aspect: spec.aspect } });
  return NextResponse.json({ asset_id: id });
}
