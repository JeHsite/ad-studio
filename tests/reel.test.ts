import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

test("סרטון רילס: 3 סצנות, MP4 תקין עם פוסטר", { timeout: 120000 }, async () => {
  const { renderReel } = await import("../lib/render/video");
  const mk = async (color: string) => {
    const c = createCanvas(800, 800);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 800, 800);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(400, 400, 170, 0, Math.PI * 2);
    ctx.fill();
    return loadImage(c.toBuffer("image/png"));
  };
  const started = Date.now();
  const { mp4, poster, seconds } = await renderReel({
    color: "#1f3a33",
    brand: "Tami Jewelry",
    scenes: [
      { image: await mk("#d4a373"), template: "minimal", overlay: { headline: "התכשיט שלא תרצי להוריד", subline: "", cta: "", badge: "" } },
      { image: await mk("#c9ada7"), template: "gradient", overlay: { headline: "כסף 925 אמיתי", subline: "ציפוי זהב 14K", cta: "", badge: "" } },
      { image: await mk("#e9c46a"), template: "card", overlay: { headline: "מגיע בקופסת מתנה", subline: "משלוח חינם מעל 500 ₪", cta: "להזמנה בוואטסאפ", badge: "מ-129 ₪" } },
    ],
  });
  const ms = Date.now() - started;
  assert.equal(mp4.subarray(4, 8).toString(), "ftyp", "קובץ MP4");
  assert.ok(mp4.length > 50_000 && mp4.length < 16_000_000, `גודל סביר לוואטסאפ (${mp4.length})`);
  assert.equal(poster.subarray(1, 4).toString(), "PNG");
  assert.ok(Math.abs(seconds - 7.8) < 0.01);
  const out = process.env.RENDER_OUT;
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, "reel.mp4"), mp4);
    writeFileSync(path.join(out, "reel-poster.png"), poster);
  }
  console.log(`rendered ${seconds}s video in ${ms}ms, ${(mp4.length / 1e6).toFixed(2)}MB`);
});
