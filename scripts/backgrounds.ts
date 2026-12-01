/**
 * מכין רקעים לאתר: מכל תמונת מקור (4K) נוצרים WebP ב-3 רוחבים (3840/1920/1080) ותצוגה מטושטשת זעירה
 * שנטענת מיד. שימוש: npx tsx scripts/backgrounds.ts <תיקיית מקור> public/backgrounds
 */
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [src, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const WIDTHS = [3840, 1920, 1080];
const manifest: Record<string, { w: number; h: number; widths: number[]; blur: string; color: string }> = {};

(async () => {
  for (const f of readdirSync(src).filter((x) => /\.jpe?g$/i.test(x)).sort()) {
    const name = f.replace(/\.jpe?g$/i, "");
    const img = await loadImage(readFileSync(path.join(src, f)));
    const widths: number[] = [];
    for (const w of WIDTHS) {
      const tw = Math.min(w, img.width);
      if (widths.includes(tw)) continue;
      const th = Math.round((img.height * tw) / img.width);
      const c = createCanvas(tw, th);
      c.getContext("2d").drawImage(img, 0, 0, tw, th);
      const q = tw >= 3000 ? 76 : 80;
      const buf = await c.encode("webp", q);
      writeFileSync(path.join(out, `${name}-${tw}.webp`), buf);
      widths.push(tw);
      console.log(`${name}-${tw}.webp ${(buf.length / 1024).toFixed(0)}KB`);
    }
    // תצוגה זעירה (24px) כ-data URI + הצבע הממוצע, לרקע עד שהתמונה נטענת
    const t = createCanvas(24, Math.max(1, Math.round((24 * img.height) / img.width)));
    const tc = t.getContext("2d");
    tc.drawImage(img, 0, 0, t.width, t.height);
    const px = tc.getImageData(0, 0, t.width, t.height).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
    const n = px.length / 4;
    const hex = (v: number) => Math.round(v / n).toString(16).padStart(2, "0");
    manifest[name] = { w: img.width, h: img.height, widths, blur: `data:image/webp;base64,${(await t.encode("webp", 50)).toString("base64")}`, color: `#${hex(r)}${hex(g)}${hex(b)}` };
  }
  writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
})();
