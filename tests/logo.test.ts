/** הלוגו של העסק: מיקום, גודל, הסתרה, ונכנס באמת לתמונה שהשרת מייצר */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { logoBox, normalizePlacement, safeZones } from "../lib/compose-core";
import { renderAdPng } from "../lib/render/server";

const square = { width: 200, height: 200 };
const wide = { width: 600, height: 150 };

test("normalizePlacement: ברירות מחדל וגבולות", () => {
  assert.deepEqual(normalizePlacement(undefined), { show: true, pos: "tl", size: 16, plate: false });
  assert.equal(normalizePlacement({ size: 99 }).size, 40);
  assert.equal(normalizePlacement({ size: 1 }).size, 5);
  assert.equal(normalizePlacement({ pos: "zz" as never }).pos, "tl");
  assert.equal(normalizePlacement({ show: false }).show, false);
  const free = normalizePlacement({ x: 1.7, y: -2 });
  assert.equal(free.x, 1);
  assert.equal(free.y, 0);
});

test("logoBox: פינות, גודל באחוזים ושמירה בתוך התמונה", () => {
  const W = 1080, H = 1350;
  const tl = logoBox(square, W, H, normalizePlacement({ pos: "tl", size: 20 }), safeZones("4:5"));
  assert.equal(Math.round(tl.w), Math.round(W * 0.2 * 0.8)); // לוגו ריבועי: הגובה מוגבל ל-80% מהרוחב המרבי
  assert.ok(tl.x < W / 3 && tl.y < H / 4, "למעלה משמאל");
  const br = logoBox(square, W, H, normalizePlacement({ pos: "br" }), safeZones("4:5"));
  assert.ok(br.x > W / 2 && br.y > H / 2, "למטה מימין");
  const wideBox = logoBox(wide, W, H, normalizePlacement({ size: 30 }));
  assert.equal(Math.round(wideBox.w), Math.round(W * 0.3), "לוגו רחב: לפי הרוחב");
  const edge = logoBox(square, W, H, normalizePlacement({ x: 1, y: 1, size: 30 }));
  assert.ok(edge.x + edge.w <= W && edge.y + edge.h <= H, "גרירה לקצה לא מוציאה את הלוגו מהתמונה");
  // סטורי: לא נכנס לאזור שהממשק מכסה למעלה
  const story = logoBox(square, 1080, 1920, normalizePlacement({ pos: "tc" }), safeZones("9:16"));
  assert.ok(story.y >= 250);
});

async function redLogo() {
  const c = createCanvas(200, 200);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, 200, 200);
  return loadImage(c.toBuffer("image/png"));
}

async function pixelAt(png: Buffer, x: number, y: number) {
  const img = await loadImage(png);
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return Array.from(ctx.getImageData(x, y, 1, 1).data);
}

const base = { aspect: "4:5" as const, template: "gradient" as const, color: "#141a33", brand: "מאפיית שקד", overlay: { headline: "חלות טריות", subline: "", cta: "להזמנה", badge: "" } };

test("השרת מצייר את הלוגו במקום שנבחר, ולא מצייר כשהוא כבוי", async () => {
  const logo = await redLogo();
  const placement = normalizePlacement({ pos: "br", size: 20 });
  const box = logoBox(logo, 1080, 1350, placement, safeZones("4:5"));
  const cx = Math.round(box.x + box.w / 2), cy = Math.round(box.y + box.h / 2);

  const on = renderAdPng({ ...base, logo, logoPlacement: placement });
  const [r, g, b] = await pixelAt(on, cx, cy);
  assert.ok(r > 200 && g < 60 && b < 60, `לוגו אדום במרכז המלבן (${r},${g},${b})`);

  const off = renderAdPng({ ...base, logo, logoPlacement: { ...placement, show: false } });
  const [r2] = await pixelAt(off, cx, cy);
  assert.ok(r2 < 150, "כבוי: אין לוגו");

  const moved = renderAdPng({ ...base, logo, logoPlacement: normalizePlacement({ pos: "tl", size: 20 }) });
  const [r3] = await pixelAt(moved, cx, cy);
  assert.ok(r3 < 150, "הוזז: המקום הקודם ריק");
});
