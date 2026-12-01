/**
 * מייצר את נכסי המותג: לוגו SVG, אייקון לאתר, אייקון אפל, תמונת פרופיל לוואטסאפ, ותמונת שיתוף (OG).
 * שימוש: npx tsx scripts/brand-assets.ts
 */
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { BRAND, markSvg } from "../lib/brand";
import { ensureFonts } from "../lib/render/server";

ensureFonts();
mkdirSync("public/brand", { recursive: true });
const { night } = BRAND.colors;
type Ctx = ReturnType<ReturnType<typeof createCanvas>["getContext"]>;

/** מצייר את כדור הסערה (מתוך ה-SVG, בחדות מלאה בכל גודל) */
async function drawMark(g: Ctx, x: number, y: number, size: number) {
  const img = await loadImage(Buffer.from(markSvg({ size: Math.round(size * 2) })));
  g.drawImage(img, x, y, size, size);
}

/** אייקון: אריח לילי עם הכדור. rounded = פינות מעוגלות (לאייקון 512), אחרת ריבוע מלא (אפל ווואטסאפ חותכים לבד) */
async function icon(px: number, rounded: boolean, scale = 0.78) {
  const c = createCanvas(px, px);
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(px * 0.35, px * 0.25, 0, px * 0.35, px * 0.25, px * 1.05);
  grad.addColorStop(0, "#34407a");
  grad.addColorStop(0.55, "#1b2246");
  grad.addColorStop(1, "#0d1129");
  g.fillStyle = grad;
  if (rounded) {
    g.beginPath();
    g.roundRect(0, 0, px, px, px * 0.22);
    g.fill();
  } else g.fillRect(0, 0, px, px);
  const m = px * scale;
  await drawMark(g, (px - m) / 2, (px - m) / 2, m);
  return c;
}

(async () => {
  // SVG: סמל, סמל באייקון, ולוגו מלא (הטקסט כ-text עם גופן חלופי; באתר עצמו משתמשים ברכיב)
  writeFileSync("public/brand/saar-mark.svg", markSvg({ size: 256 }));
  writeFileSync("app/icon.svg", markSvg({ size: 64, tile: true }));
  writeFileSync(
    "public/brand/saar-logo.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="160" viewBox="0 0 560 160"><svg x="404" y="8" width="144" height="144" viewBox="4 4 56 56">${markSvg({ prefix: "lg" }).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg><text x="390" y="112" text-anchor="end" font-family="'Frank Ruhl Libre', 'David Libre', serif" font-weight="800" font-size="104" fill="${night}" direction="rtl">${BRAND.name}</text></svg>`,
  );

  // PNG: אייקון אפל, אייקונים לאפליקציה, ופרופיל וואטסאפ (ריבוע מלא; וואטסאפ חותך לעיגול)
  writeFileSync("app/apple-icon.png", (await icon(180, false)).toBuffer("image/png"));
  writeFileSync("public/brand/icon-512.png", (await icon(512, true)).toBuffer("image/png"));
  // וואטסאפ חותך לעיגול: הכדור גדול ומרוכז
  writeFileSync("public/brand/whatsapp-profile.png", (await icon(640, false, 0.84)).toBuffer("image/png"));

  // לוגו PNG בשני צבעים (לדוחות, למצגות, לחתימה במייל)
  for (const [name, bg, ink] of [["saar-logo-dark.png", night, "#f4f1ea"], ["saar-logo-light.png", "#f4f1ea", night]] as const) {
    const c = createCanvas(1200, 400);
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, 1200, 400);
    await drawMark(g, 830, 75, 250);
    g.fillStyle = ink;
    g.direction = "rtl";
    g.textAlign = "right";
    g.textBaseline = "middle";
    g.font = `800 210px "Frank Ruhl Libre"`;
    g.fillText(BRAND.name, 790, 190);
    g.font = `500 44px "Heebo"`;
    g.fillText(BRAND.tagline, 790, 320);
    writeFileSync(`public/brand/${name}`, c.toBuffer("image/png"));
  }

  // תמונת שיתוף 1200x630: רקע הלילה + לוגו + משפט
  const og = createCanvas(1200, 630);
  const g = og.getContext("2d");
  const bg = await loadImage(readFileSync("public/backgrounds/hero-night-1920.webp"));
  const s = Math.max(1200 / bg.width, 630 / bg.height);
  g.drawImage(bg, (1200 - bg.width * s) / 2, (630 - bg.height * s) / 2, bg.width * s, bg.height * s);
  const shade = g.createLinearGradient(0, 0, 1200, 0);
  shade.addColorStop(0, "rgba(20,26,51,0.15)");
  shade.addColorStop(1, "rgba(20,26,51,0.85)");
  g.fillStyle = shade;
  g.fillRect(0, 0, 1200, 630);
  await drawMark(g, 1000, 110, 150);
  g.fillStyle = "#f4f1ea";
  g.direction = "rtl";
  g.textAlign = "right";
  g.font = `800 150px "Frank Ruhl Libre"`;
  g.fillText(BRAND.name, 980, 225);
  g.font = `700 54px "Heebo"`;
  g.fillText(BRAND.tagline, 1110, 370);
  g.font = `500 34px "Heebo"`;
  g.fillStyle = "rgba(244,241,234,0.85)";
  g.fillText("קמפיינים, לידים, תוכן וסרטונים. הכל בשיחה אחת.", 1110, 440);
  writeFileSync("app/opengraph-image.jpg", og.toBuffer("image/jpeg", 86));
  console.log("brand assets ready");
})();
