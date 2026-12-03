import type { Aspect, Template } from "../compose-core";
import * as repo from "../db/repo";
import { generateImage } from "../fal";
import { businessLogo, loadImageFrom, renderAdPng } from "../render/server";

export interface AdRequest {
  headline: string;
  subline?: string;
  cta?: string;
  badge?: string;
  aspect: Aspect;
  template: Template;
  font?: "Heebo" | "Frank Ruhl Libre";
  /** תמונת בסיס: נכס ששמור אצלנו (תמונה שבעל העסק שלח), או תמונת מוצר מהאתר */
  image_asset_id?: string;
  image_url?: string;
  /** אם מוגדר: מייצרים סצנה ב-AI (עם תמונת הבסיס כרפרנס, אם יש) */
  ai_scene_prompt?: string;
}

const dataUri = (data: Uint8Array, mime: string) => `data:${mime};base64,${Buffer.from(data).toString("base64")}`;

/** בונה מודעה: תמונת בסיס (אופציונלית, אופציונלית דרך AI) + טקסט עברי במנוע שלנו. מחזיר מזהה נכס */
export async function buildAd(business: repo.Business, req: AdRequest): Promise<{ assetId: string; usedAi: boolean }> {
  let base: Uint8Array | null = null;
  let mime = "image/png";
  if (req.image_asset_id) {
    const a = await repo.getAsset(req.image_asset_id, business.id);
    if (!a || a.business_id !== business.id) throw new Error("התמונה לא נמצאה בתיק העסק");
    base = a.data;
    mime = a.mime;
  } else if (req.image_url) {
    const { fetchBytes } = await import("../safeFetch");
    const r = await fetchBytes(req.image_url);
    base = r.data;
    mime = r.contentType.startsWith("image/") ? r.contentType : "image/jpeg";
  }

  let usedAi = false;
  if (req.ai_scene_prompt) {
    if (!process.env.FAL_KEY) throw new Error("יצירת סצנה ב-AI דורשת FAL_KEY. אפשר בינתיים להשתמש בתמונת המוצר כמו שהיא.");
    const img = await generateImage({
      prompt: req.ai_scene_prompt,
      aspect: req.aspect,
      referenceImageUrl: base ? dataUri(base, mime) : undefined,
    });
    const { fetchBytes } = await import("../safeFetch");
    base = (await fetchBytes(img.url)).data;
    usedAi = true;
    const { recordFalUsage } = await import("../usage");
    await recordFalUsage(business.id, "image");
  }

  const png = renderAdPng({
    aspect: req.aspect,
    template: req.template,
    font: req.font,
    color: business.profile.brand_color ?? "#1f3a33",
    brand: business.name,
    overlay: { headline: req.headline, subline: req.subline ?? "", cta: req.cta ?? "", badge: req.badge ?? "" },
    image: base ? await loadImageFrom(base) : null,
    ...(await businessLogo(business)),
  });
  await repo.logActivity(business.id, "ad");
  const assetId = await repo.saveAsset(business.id, "ad", "image/png", new Uint8Array(png), {
    headline: req.headline,
    aspect: req.aspect,
    template: req.template,
    ai: usedAi,
  });
  return { assetId, usedAi };
}

export interface ReelRequest {
  scenes: { headline: string; subline?: string; image_asset_id?: string; image_url?: string }[];
  cta: string;
  badge?: string;
  font?: "Heebo" | "Frank Ruhl Libre";
}

async function loadBase(business: repo.Business, s: { image_asset_id?: string; image_url?: string }): Promise<Uint8Array | null> {
  if (s.image_asset_id) {
    const a = await repo.getAsset(s.image_asset_id, business.id);
    if (!a || a.business_id !== business.id) throw new Error("התמונה לא נמצאה בתיק העסק");
    if (a.mime.startsWith("video/")) throw new Error("סצנה צריכה תמונה, לא סרטון");
    return a.data;
  }
  if (s.image_url) {
    const { fetchBytes } = await import("../safeFetch");
    return (await fetchBytes(s.image_url)).data;
  }
  return null;
}

/** סרטון רילס: סצנה לכל תמונה, הסצנה האחרונה עם כפתור והצעה. מחזיר מזהה נכס וידאו (ופוסטר) */
export async function buildReel(business: repo.Business, req: ReelRequest): Promise<{ videoAssetId: string; posterAssetId: string; seconds: number }> {
  const { renderReel } = await import("../render/video");
  const n = req.scenes.length;
  const scenes = [];
  for (const [i, s] of req.scenes.entries()) {
    const data = await loadBase(business, s);
    const last = i === n - 1;
    scenes.push({
      image: data ? await loadImageFrom(data) : null,
      template: (i === 0 ? "minimal" : last ? "card" : "gradient") as Template,
      overlay: { headline: s.headline, subline: s.subline ?? "", cta: last ? req.cta : "", badge: last ? req.badge ?? "" : "" },
    });
  }
  const { businessLogo } = await import("../render/server");
  const { mp4, poster, seconds } = await renderReel({ scenes, color: business.profile.brand_color ?? "#1f3a33", brand: business.name, font: req.font, ...(await businessLogo(business)) });
  await repo.logActivity(business.id, "video");
  const posterAssetId = await repo.saveAsset(business.id, "poster", "image/png", new Uint8Array(poster), {});
  const videoAssetId = await repo.saveAsset(business.id, "video", "video/mp4", new Uint8Array(mp4), { seconds, scenes: n, poster_asset_id: posterAssetId, headline: req.scenes[0]?.headline });
  return { videoAssetId, posterAssetId, seconds };
}
