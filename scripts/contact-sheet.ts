/** גיליון מגע: כל התמונות בתיקייה ברשת עם מספר ומזהה (כלי עזר לבחירת רקעים) */
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
const cols = 4, cw = 360, ch = 240, pad = 8;
const rows = Math.ceil(files.length / cols);
const c = createCanvas(cols * (cw + pad) + pad, rows * (ch + 30 + pad) + pad);
const g = c.getContext("2d");
g.fillStyle = "#222"; g.fillRect(0, 0, c.width, c.height);
(async () => {
  for (const [i, f] of files.entries()) {
    const img = await loadImage(path.join(dir, f));
    const x = pad + (i % cols) * (cw + pad), y = pad + Math.floor(i / cols) * (ch + 30 + pad);
    const s = Math.max(cw / img.width, ch / img.height);
    g.save(); g.beginPath(); g.rect(x, y, cw, ch); g.clip();
    g.drawImage(img, x + (cw - img.width * s) / 2, y + (ch - img.height * s) / 2, img.width * s, img.height * s); g.restore();
    g.fillStyle = "#fff"; g.font = "16px sans-serif"; g.fillText(`${i + 1}. ${f.replace(/^p-|\.jpg$/g, "").slice(0, 34)}`, x, y + ch + 20);
  }
  writeFileSync(process.argv[3], c.toBuffer("image/jpeg"));
})();
