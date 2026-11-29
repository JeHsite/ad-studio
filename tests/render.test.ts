import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";

test("רינדור מודעה בשרת: עברית, שלושה גדלים, צילום מוצר על רקע לבן", async () => {
  const { renderAdPng, loadImageFrom } = await import("../lib/render/server");
  // צילום מוצר מדומה: עיגול זהב על רקע לבן
  const c = createCanvas(800, 800);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 800, 800);
  ctx.fillStyle = "#d4a373";
  ctx.beginPath();
  ctx.arc(400, 400, 160, 0, Math.PI * 2);
  ctx.fill();
  const img = await loadImageFrom(new Uint8Array(c.toBuffer("image/png")));

  const out = process.env.RENDER_OUT;
  const sizes = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080] } as const;
  for (const aspect of Object.keys(sizes) as (keyof typeof sizes)[]) {
    const png = renderAdPng({
      aspect,
      template: aspect === "1:1" ? "minimal" : aspect === "4:5" ? "card" : "gradient",
      color: "#1f3a33",
      brand: "Tami Jewelry",
      overlay: { headline: "התכשיט שלא תרצי להוריד", subline: "כסף 925 · מ-129 ₪", cta: "לקולקציה", badge: "משלוח חינם מעל 500 ₪" },
      image: img,
    });
    // PNG תקין במידות הנכונות
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), sizes[aspect][0]);
    assert.equal(png.readUInt32BE(20), sizes[aspect][1]);
    if (out) {
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, `server-${aspect.replace(":", "x")}.png`), png);
    }
  }
});
