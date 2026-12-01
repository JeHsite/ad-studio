/**
 * מייצר את נכסי המותג: לוגו SVG, אייקון לאתר, אייקון אפל, תמונת פרופיל לוואטסאפ, ותמונת שיתוף (OG).
 * שימוש: npx tsx scripts/brand-assets.ts
 */
import { createCanvas, loadImage, Path2D } from "@napi-rs/canvas";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { BRAND, MARK_STROKE_WIDTH, MARK_STROKES, markSvg } from "../lib/brand";
import { ensureFonts } from "../lib/render/server";

ensureFonts();
mkdirSync("public/brand", { recursive: true });
const { night, dusk, moon } = BRAND.colors;
const strokes = MARK_STROKES.map((d) => new Path2D(d));

function drawMark(g: ReturnType<ReturnType<typeof createCanvas>["getContext"]>, x: number, y: number, size: number, color: string = moon) {
  g.save();
  g.translate(x, y);
  g.scale(size / 64, size / 64);
  g.strokeStyle = color;
  g.lineWidth = MARK_STROKE_WIDTH;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const p of strokes) g.stroke(p);
  g.restore();
}

function icon(px: number, rounded: boolean) {
  const c = createCanvas(px, px);
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, px, px);
  grad.addColorStop(0, dusk);
  grad.addColorStop(1, night);
  g.fillStyle = grad;
  if (rounded) {
    g.beginPath();
    g.roundRect(0, 0, px, px, px * 0.22);
    g.fill();
  } else g.fillRect(0, 0, px, px);
  drawMark(g, px * 0.17, px * 0.15, px * 0.66);
  return c;
}

(async () => {
  // SVG: סמל, סמל באייקון, ולוגו מלא (הטקסט כ-text עם גופן חלופי; באתר עצמו משתמשים ברכיב)
  writeFileSync("public/brand/saar-mark.svg", markSvg({ size: 256 }));
  writeFileSync("app/icon.svg", markSvg({ size: 64, bg: night, pad: 8, radius: 16 }));
  writeFileSync(
    "public/brand/saar-logo.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="160" viewBox="0 0 560 160"><g transform="translate(396 14) scale(2.05)" fill="none" stroke="#b8862f" stroke-width="${MARK_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${MARK_STROKES.map((d) => `<path d="${d}"/>`).join("")}</g><text x="376" y="112" text-anchor="end" font-family="'Frank Ruhl Libre', 'David Libre', serif" font-weight="800" font-size="104" fill="${night}" direction="rtl">${BRAND.name}</text></svg>`,
  );

  // PNG: אייקון אפל, אייקונים לאפליקציה, ופרופיל וואטסאפ (ריבוע מלא; וואטסאפ חותך לעיגול)
  writeFileSync("app/apple-icon.png", icon(180, false).toBuffer("image/png"));
  writeFileSync("public/brand/icon-512.png", icon(512, true).toBuffer("image/png"));
  writeFileSync("public/brand/whatsapp-profile.png", icon(640, false).toBuffer("image/png"));

  // לוגו PNG בשני צבעים (לדוחות, למצגות, לחתימה במייל)
  for (const [name, bg, ink] of [["saar-logo-dark.png", night, "#f4f1ea"], ["saar-logo-light.png", "#f4f1ea", night]] as const) {
    const c = createCanvas(1200, 400);
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, 1200, 400);
    drawMark(g, 820, 70, 250, bg === night ? moon : "#c9973f");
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
  drawMark(g, 1000, 120, 130);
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
