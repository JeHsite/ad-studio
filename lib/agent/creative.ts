import type { Aspect, Template } from "../compose-core";
import * as repo from "../db/repo";
import { generateImage } from "../fal";
import { loadImageFrom, renderAdPng } from "../render/server";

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
    const a = await repo.getAsset(req.image_asset_id);
    if (!a || a.business_id !== business.id) throw new Error("התמונה לא נמצאה בתיק העסק");
    base = a.data;
    mime = a.mime;
  } else if (req.image_url) {
    const { safeFetch } = await import("../safeFetch");
    const res = await safeFetch(req.image_url);
    if (!res.ok) throw new Error(`לא הצלחתי להוריד את התמונה (${res.status})`);
    base = new Uint8Array(await res.arrayBuffer());
    mime = res.headers.get("content-type") ?? "image/jpeg";
  }

  let usedAi = false;
  if (req.ai_scene_prompt) {
    if (!process.env.FAL_KEY) throw new Error("יצירת סצנה ב-AI דורשת FAL_KEY. אפשר בינתיים להשתמש בתמונת המוצר כמו שהיא.");
    const img = await generateImage({
      prompt: req.ai_scene_prompt,
      aspect: req.aspect,
      referenceImageUrl: base ? dataUri(base, mime) : undefined,
    });
    const res = await fetch(img.url, { signal: AbortSignal.timeout(60000) });
    base = new Uint8Array(await res.arrayBuffer());
    usedAi = true;
  }

  const png = renderAdPng({
    aspect: req.aspect,
    template: req.template,
    font: req.font,
    color: business.profile.brand_color ?? "#1f3a33",
    brand: business.name,
    overlay: { headline: req.headline, subline: req.subline ?? "", cta: req.cta ?? "", badge: req.badge ?? "" },
    image: base ? await loadImageFrom(base) : null,
  });
  const assetId = await repo.saveAsset(business.id, "ad", "image/png", new Uint8Array(png), {
    headline: req.headline,
    aspect: req.aspect,
    template: req.template,
    ai: usedAi,
  });
  return { assetId, usedAi };
}
