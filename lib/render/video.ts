import { spawn } from "node:child_process";
import { accessSync, constants, copyFileSync, chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import type { FontFamily, LogoPlacement, Overlay, Template } from "../compose-core";
import { renderAdPng } from "./server";

/**
 * סרטון מודעה (רילס/סטורי/טיקטוק) מתמונות המוצר:
 * כל סצנה נבנית במנוע העיצוב שלנו (עברית חדה), ואז מונפשת: זום איטי ומעבר רך בין סצנות.
 * הקידוד ב-ffmpeg ל-MP4 (H.264), בפורמט שוואטסאפ ו-Meta מקבלים.
 */

export interface ReelScene {
  image: Image | null;
  overlay: Overlay;
  template: Template;
}

export interface ReelInput {
  scenes: ReelScene[];
  color: string;
  brand: string;
  font?: FontFamily;
  secondsPerScene?: number;
  logo?: Image | null;
  logoPlacement?: Partial<LogoPlacement> | null;
}

const W = 720;
const H = 1280;
const FPS = 25;
const FADE = 0.45; // שניות של מעבר בין סצנות

export function ffmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p: string = require("@ffmpeg-installer/ffmpeg").path;
  try {
    accessSync(p, constants.X_OK);
    return p;
  } catch {
    // כשסקריפט ההתקנה לא רץ (למשל ב-Vercel), הקובץ בלי הרשאת הרצה: מעתיקים ל-/tmp ומתקנים
    const tmp = path.join(tmpdir(), "ffmpeg-bin");
    if (!existsSync(tmp)) {
      copyFileSync(p, tmp);
      chmodSync(tmp, 0o755);
    }
    return tmp;
  }
}

export async function renderReel(input: ReelInput): Promise<{ mp4: Buffer; poster: Buffer; seconds: number }> {
  if (!input.scenes.length) throw new Error("צריך לפחות סצנה אחת");
  const dur = input.secondsPerScene ?? 2.6;

  // סצנות סטטיות ב-1080x1920 (אותו מנוע כמו במודעות)
  const stillsPng = input.scenes.map((s) =>
    renderAdPng({ aspect: "9:16", template: s.template, font: input.font, color: input.color, brand: input.brand, overlay: s.overlay, image: s.image, logo: input.logo, logoPlacement: input.logoPlacement }),
  );
  const stills = await Promise.all(stillsPng.map((b) => loadImage(b)));

  const total = dur * stills.length;
  const frames = Math.round(total * FPS);
  const out = path.join(tmpdir(), `reel-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
  // הקובץ הבינארי כבר נכלל בפריסה דרך outputFileTracingIncludes; בלי ההערה Turbopack עוקב אחרי כל הפרויקט
  const ff = spawn(
    /*turbopackIgnore: true*/ ffmpegPath(),
    ["-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let stderr = "";
  ff.stderr.on("data", (d) => (stderr = (stderr + d).slice(-2000)));
  const done = new Promise<void>((resolve, reject) => {
    ff.on("error", reject);
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg נכשל (${code}): ${stderr.slice(-400)}`))));
  });

  // אם ffmpeg נסגר באמצע, כתיבה לצינור זורקת EPIPE: תופסים אותה, והשגיאה האמיתית מגיעה מ-done
  let pipeError: Error | null = null;
  ff.stdin.on("error", (e) => (pipeError = e));
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const drawScene = (i: number, t: number, alpha: number) => {
    const zoom = 1 + 0.07 * Math.min(1, t / (dur + FADE)); // זום איטי לכל אורך הסצנה
    const dw = W * zoom;
    const dh = H * zoom;
    ctx.globalAlpha = alpha;
    ctx.drawImage(stills[i], (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
  };

  for (let f = 0; f < frames; f++) {
    const T = f / FPS;
    const i = Math.min(stills.length - 1, Math.floor(T / dur));
    const t = T - i * dur;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    // בלי פייד-אין: הפריים הראשון הוא ההוק, והוא חייב להיראות מיד
    drawScene(i, t, 1);
    // מעבר רך לסצנה הבאה
    if (i < stills.length - 1 && t > dur - FADE) drawScene(i + 1, 0, (t - (dur - FADE)) / FADE);
    if (pipeError) break;
    const buf = canvas.data();
    if (!ff.stdin.write(buf)) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done]);
  }
  ff.stdin.end();
  await done;
  const mp4 = readFileSync(out);
  rmSync(out, { force: true });
  return { mp4, poster: stillsPng[0], seconds: total };
}
