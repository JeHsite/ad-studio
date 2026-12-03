import path from "node:path";
import { createCanvas, GlobalFonts, loadImage, type Image } from "@napi-rs/canvas";
import { drawAd, normalizePlacement, type Aspect, type FontFamily, type LogoPlacement, type Overlay, type Template } from "../compose-core";
import { fetchBytes } from "../safeFetch";

let fontsReady = false;

/** רושם את הגופנים מתוך חבילות fontsource (עברית + לטינית, כל המשקלים שהמנוע משתמש בהם) */
export function ensureFonts() {
  if (fontsReady) return;
  const dir = (pkg: string) => path.join(process.cwd(), "node_modules/@fontsource", pkg, "files");
  const reg = (pkg: string, family: string, weights: number[]) => {
    for (const w of weights)
      for (const subset of ["hebrew", "latin"]) GlobalFonts.registerFromPath(path.join(dir(pkg), `${pkg}-${subset}-${w}-normal.woff2`), family);
  };
  reg("heebo", "Heebo", [500, 700, 800]);
  reg("frank-ruhl-libre", "Frank Ruhl Libre", [500, 800]);
  fontsReady = true;
}

export async function loadImageFrom(src: string | Uint8Array): Promise<Image> {
  if (typeof src !== "string") return loadImage(Buffer.from(src));
  return loadImage(Buffer.from((await fetchBytes(src)).data));
}

/**
 * מקטין תמונה גדולה (צילום מהטלפון יכול להגיע ל-10MB): נשמרת קטנה יותר ב-DB,
 * ועוברת את מגבלת 5MB של Claude לתמונות. תמונה קטנה מספיק חוזרת כמו שהיא.
 */
export async function normalizeImage(data: Uint8Array, mime: string, maxSide = 1600): Promise<{ data: Uint8Array; mime: string }> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(mime)) return { data, mime };
  try {
    const img = await loadImage(Buffer.from(data));
    const side = Math.max(img.width, img.height);
    if (side <= maxSide && data.byteLength <= 3_000_000) return { data, mime };
    const scale = Math.min(1, maxSide / side);
    const c = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { data: new Uint8Array(c.toBuffer("image/jpeg", 85)), mime: "image/jpeg" };
  } catch {
    return { data, mime };
  }
}

export interface RenderInput {
  aspect: Aspect;
  template: Template;
  font?: FontFamily;
  color: string;
  brand: string;
  overlay: Overlay;
  image?: Image | null;
  logo?: Image | null;
  logoPlacement?: Partial<LogoPlacement> | null;
}

/** הלוגו של העסק והגדרות המיקום שלו, מוכן לציור. null: אין לוגו או שהוא כבוי */
export async function businessLogo(b: { id: string; profile: { logo_asset_id?: string | null; logo_placement?: Partial<LogoPlacement> } }): Promise<{ logo: Image; logoPlacement: LogoPlacement } | null> {
  const id = b.profile.logo_asset_id;
  const placement = normalizePlacement(b.profile.logo_placement);
  if (!id || !placement.show) return null;
  try {
    const { getAsset } = await import("../db/repo");
    const a = await getAsset(id, b.id);
    if (!a) return null;
    return { logo: await loadImage(Buffer.from(a.data)), logoPlacement: placement };
  } catch (e) {
    console.error("logo load failed", b.id, e instanceof Error ? e.message : e);
    return null;
  }
}

/** מרנדר מודעה ל-PNG בשרת. אותו מנוע בדיוק כמו בסטודיו בדפדפן */
export function renderAdPng(input: RenderInput): Buffer {
  ensureFonts();
  const canvas = createCanvas(10, 10);
  drawAd(
    canvas,
    {
      aspect: input.aspect,
      template: input.template,
      font: input.font ?? "Heebo",
      color: input.color,
      brand: input.brand,
      overlay: input.overlay,
      image: input.image ?? null,
      logo: input.logo ?? null,
      logoPlacement: input.logoPlacement ?? null,
    },
    (w, h) => createCanvas(w, h),
  );
  return canvas.toBuffer("image/png");
}
