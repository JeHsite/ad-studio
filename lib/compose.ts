"use client";

import { drawAd as drawCore, type ComposeOptions, type FontFamily } from "./compose-core";

export * from "./compose-core";

const domCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** גרסת הדפדפן: מציירת על canvas של הדף */
export function drawAd(canvas: HTMLCanvasElement, o: ComposeOptions) {
  drawCore(canvas, o, domCanvas);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("טעינת התמונה נכשלה"));
    // דרך השרת, כדי שאפשר יהיה לייצא את ה-canvas
    img.src = src.startsWith("data:") || src.startsWith("blob:") ? src : `/api/img?url=${encodeURIComponent(src)}`;
  });
}

export async function ensureFonts(font: FontFamily) {
  await Promise.all([
    document.fonts.load(`800 80px "${font}"`, "אבג"),
    document.fonts.load(`500 40px "${font}"`, "אבג"),
    document.fonts.load(`700 40px "Heebo"`, "אבג"),
  ]);
}

export function downloadCanvas(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, "image/png");
}
