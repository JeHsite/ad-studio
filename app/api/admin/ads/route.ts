import { NextResponse } from "next/server";
import { actorFrom, audit } from "@/lib/audit";
import type { Aspect, FontFamily, Overlay, Template } from "@/lib/compose-core";
import * as repo from "@/lib/db/repo";
import { loadImageFrom, normalizeImage, renderAdPng } from "@/lib/render/server";
import { fetchBytes } from "@/lib/safeFetch";

export const runtime = "nodejs";

export interface AdSpec {
  aspect: Aspect;
  template: Template;
  font: FontFamily;
  color: string;
  overlay: Overlay;
  image: { asset_id?: string; url?: string } | null;
}

/** המודעות של העסק + חומרים לעורך */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("business_id") ?? "";
  const b = await repo.getBusiness(id);
  if (!b) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const [ads, uploads] = await Promise.all([repo.listAssets(b.id, "ad"), repo.listAssets(b.id, "upload")]);
  return NextResponse.json({
    brand: { name: b.name, color: b.profile.brand_color ?? "#7a4a24" },
    ads,
    images: uploads.filter((a) => a.mime.startsWith("image/")),
  });
}

/** שמירה: מרנדרים בשרת (אותו מנוע כמו בוואטסאפ) ושומרים כמודעה בתיק */
export async function POST(req: Request) {
  const { business_id, spec } = (await req.json()) as { business_id?: string; spec?: AdSpec };
  const b = business_id ? await repo.getBusiness(business_id) : null;
  if (!b || !spec) return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });
  let image = null;
  try {
    if (spec.image?.asset_id) {
      const a = await repo.getAsset(spec.image.asset_id, b.id);
      if (a) image = await loadImageFrom(a.data);
    } else if (spec.image?.url) {
      const { data, contentType } = await fetchBytes(spec.image.url);
      const norm = await normalizeImage(data, contentType);
      image = await loadImageFrom(norm.data);
    }
  } catch {
    return NextResponse.json({ error: "לא הצלחתי לטעון את התמונה" }, { status: 400 });
  }
  const png = renderAdPng({ aspect: spec.aspect, template: spec.template, font: spec.font, color: spec.color, brand: b.name, overlay: spec.overlay, image });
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
