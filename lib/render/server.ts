import path from "node:path";
import { createCanvas, GlobalFonts, loadImage, type Image } from "@napi-rs/canvas";
import { drawAd, type Aspect, type FontFamily, type Overlay, type Template } from "../compose-core";
import { safeFetch } from "../safeFetch";

let fontsReady = false;

/** רושם את הגופנים מתוך חבילות fontsource (עברית + לטינית, כל המשקלים שהמנוע משתמש בהם) */
function ensureFonts() {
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
  const res = await safeFetch(src, { timeoutMs: 20000 });
  if (!res.ok) throw new Error(`טעינת תמונה נכשלה (${res.status})`);
  return loadImage(Buffer.from(await res.arrayBuffer()));
}

export interface RenderInput {
  aspect: Aspect;
  template: Template;
  font?: FontFamily;
  color: string;
  brand: string;
  overlay: Overlay;
  image?: Image | null;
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
    },
    (w, h) => createCanvas(w, h),
  );
  return canvas.toBuffer("image/png");
}
