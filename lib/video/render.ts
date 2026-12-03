import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createCanvas, ImageData, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { drawCover, drawLogo, normalizePlacement, onColor, roundRect, wrap, type LogoPlacement } from "../compose-core";
import { ffmpegPath } from "../render/video";
import { ensureFonts } from "../render/server";
import { ff, FrameReader, workDir } from "./media";
import { DIMS, FPS, timeline, type Caption, type Placed, type Scene, type VideoSpec } from "./spec";

/**
 * רינדור סרטון מהמבנה: ffmpeg מפענח את הקטעים, הקנבס שלנו מרכיב כל פריים (תמונות בתנועה, מעברים,
 * טקסט עברי, כתוביות, לוגו, כרטיס סיום), ו-ffmpeg מקודד ל-MP4 עם פס קול מעורבב (קול מקורי, קריינות, מוזיקה).
 */

export interface LoadedAsset {
  data: Uint8Array;
  mime: string;
  meta: Record<string, unknown>;
}

export interface RenderDeps {
  loadAsset: (id: string) => Promise<LoadedAsset | null>;
  brand: { name: string; color: string; logo?: Uint8Array | null; logoPlacement?: Partial<LogoPlacement> | null };
}

/** הלוגו על כל סצנה, באותו מיקום וגודל שהוגדרו לעסק (ברירת מחדל: פינה עליונה, קטן) */
function cornerLogo(ctx: SKRSContext2D, logo: Image, W: number, H: number, aspect: string, placement?: Partial<LogoPlacement> | null) {
  const p = normalizePlacement(placement ?? { size: 14 });
  const tall = aspect === "9:16";
  ctx.globalAlpha = 0.95;
  drawLogo(ctx, logo, W, H, p, { top: H * (tall ? 0.06 : 0.04), bottom: H * (tall ? 0.2 : 0.06) }, W * 0.05);
  ctx.globalAlpha = 1;
}

export interface RenderResult {
  mp4: Buffer;
  poster: Buffer;
  seconds: number;
  /** 3 פריימים מייצגים (פתיח, אמצע, סוף) לבדיקת האיכות */
  frames: Buffer[];
  warnings: string[];
}

type Source =
  | { type: "video"; path: string; start: number; hasAudio: boolean }
  | { type: "image"; img: Image }
  | { type: "solid" };

interface Prepared {
  p: Placed;
  src: Source;
  reader?: FrameReader;
  last?: Buffer;
}

/** אזורים בטוחים: ברילס/טיקטוק הכפתורים מכסים את התחתית ואת הצד */
function zones(spec: VideoSpec, H: number) {
  const tall = spec.aspect === "9:16";
  return { top: H * (tall ? 0.16 : 0.1), center: H * 0.44, bottom: H * (tall ? 0.66 : 0.76), captions: H * (tall ? 0.74 : 0.84) };
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function fontOf(spec: VideoSpec, weight: number, size: number) {
  return `${weight} ${Math.round(size)}px "${spec.font}"`;
}

/** טקסט על הסצנה, בשלושה סגנונות. נכנס בעדינות בחצי השנייה הראשונה */
function drawSceneText(ctx: SKRSContext2D, spec: VideoSpec, scene: Scene, localT: number, W: number, H: number, color: string) {
  if (!scene.text || scene.kind === "end") return;
  const style = scene.text_style ?? (scene.kind === "title" ? "bold" : "label");
  const pos = scene.text_pos ?? (scene.kind === "title" ? "center" : "bottom");
  const z = zones(spec, H);
  const a = ease(localT / 0.35);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const size = style === "bold" ? W * 0.082 : style === "label" ? W * 0.058 : W * 0.048;
  ctx.font = fontOf(spec, style === "subtle" ? 700 : 800, size);
  const lines = wrap(ctx, scene.text, W * 0.82).slice(0, 4);
  const lh = size * 1.28;
  const blockH = lines.length * lh;
  let y0 = pos === "top" ? z.top : pos === "center" ? z.center - blockH / 2 : z.bottom - blockH;
  y0 += (1 - a) * 18;
  lines.forEach((line, i) => {
    const y = y0 + i * lh + lh / 2;
    const tw = ctx.measureText(line).width;
    if (style === "bold" || style === "label") {
      const padX = size * 0.38;
      const bg = style === "bold" ? color : "#ffffff";
      ctx.fillStyle = bg;
      roundRect(ctx as never, W / 2 - tw / 2 - padX, y - lh / 2 + 2, tw + padX * 2, lh - 4, size * 0.22);
      ctx.fill();
      ctx.fillStyle = style === "bold" ? onColor(color) : "#111111";
      ctx.fillText(line, W / 2, y + 1);
    } else {
      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line, W / 2, y);
      ctx.shadowBlur = 0;
    }
  });
  ctx.restore();
}

/** כתוביות: לבן עבה עם קו מתאר שחור, עד שתי שורות */
function drawCaption(ctx: SKRSContext2D, spec: VideoSpec, text: string, W: number, H: number) {
  ctx.save();
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const size = W * 0.056;
  ctx.font = fontOf(spec, 800, size);
  const lines = wrap(ctx, text, W * 0.8).slice(-2);
  const y0 = zones(spec, H).captions;
  lines.forEach((line, i) => {
    const y = y0 + i * size * 1.25;
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.2;
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.strokeText(line, W / 2, y);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(line, W / 2, y);
  });
  ctx.restore();
}

/** כרטיס סיום: צבע המותג, לוגו, משפט אחרון וכפתור */
function drawEndCard(ctx: SKRSContext2D, spec: VideoSpec, scene: Scene, localT: number, W: number, H: number, brand: RenderDeps["brand"], logo: Image | null) {
  const c = brand.color;
  const ink = onColor(c);
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, W, H);
  const a = ease(localT / 0.5);
  ctx.save();
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let y = H * (spec.aspect === "9:16" ? 0.33 : 0.26);
  if (logo) {
    const s = Math.min((W * 0.32) / logo.width, (H * 0.16) / logo.height);
    const lw = logo.width * s * (0.9 + 0.1 * a);
    const lh = logo.height * s * (0.9 + 0.1 * a);
    ctx.globalAlpha = a;
    ctx.drawImage(logo, W / 2 - lw / 2, y - lh / 2, lw, lh);
    y += lh / 2 + W * 0.09;
  } else {
    ctx.globalAlpha = a;
    ctx.fillStyle = ink;
    ctx.font = fontOf(spec, 800, W * 0.095);
    ctx.fillText(brand.name, W / 2, y);
    y += W * 0.14;
  }
  if (scene.text) {
    ctx.fillStyle = ink;
    ctx.font = fontOf(spec, 700, W * 0.068);
    for (const line of wrap(ctx, scene.text, W * 0.8).slice(0, 3)) {
      ctx.fillText(line, W / 2, y);
      y += W * 0.088;
    }
    y += W * 0.03;
  }
  if (scene.cta) {
    const b = ease((localT - 0.25) / 0.45);
    ctx.globalAlpha = b;
    ctx.font = fontOf(spec, 800, W * 0.066);
    const tw = ctx.measureText(scene.cta).width;
    const bw = tw + W * 0.16;
    const bh = W * 0.135;
    const by = y + (1 - b) * 20;
    ctx.fillStyle = ink;
    roundRect(ctx as never, W / 2 - bw / 2, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.fillStyle = c;
    ctx.fillText(scene.cta, W / 2, by + bh / 2 + 1);
  }
  ctx.restore();
}

/** סצנת כותרת: רקע בצבע המותג עם הבהרה עדינה */
function drawTitleBg(ctx: SKRSContext2D, W: number, H: number, color: string, localT: number) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.5, H * (0.35 + 0.05 * Math.sin(localT)), 0, W * 0.5, H * 0.4, H * 0.7);
  g.addColorStop(0, "rgba(255,255,255,0.18)");
  g.addColorStop(1, "rgba(0,0,0,0.18)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawImageMotion(ctx: SKRSContext2D, img: Image, motion: Scene["motion"], p: number, W: number, H: number) {
  const k = ease(p);
  const scale = motion === "zoom_in" ? 1 + 0.1 * k : motion === "zoom_out" ? 1.1 - 0.1 * k : motion === "pan" ? 1.12 : 1;
  ctx.save();
  ctx.translate(W / 2 + (motion === "pan" ? (k - 0.5) * W * 0.08 : 0), H / 2);
  ctx.scale(scale, scale);
  ctx.translate(-W / 2, -H / 2);
  drawCover(ctx as never, img as never, W, H);
  ctx.restore();
}

/** כתוביות פעילות ברגע מסוים (זמן גלובלי) */
export function captionAt(spec: VideoSpec, placed: Placed[], t: number): string | null {
  if (!spec.captions) return null;
  for (const p of placed) {
    if (t < p.start || t >= p.end) continue;
    const local = t - p.start;
    const c = (p.scene.captions ?? []).find((c: Caption) => local >= c.start && local < c.end);
    if (c) return c.text;
  }
  return null;
}

export async function renderVideo(spec: VideoSpec, deps: RenderDeps): Promise<RenderResult> {
  ensureFonts();
  const { w: W, h: H } = DIMS[spec.aspect];
  const { placed, total } = timeline(spec);
  if (!placed.length) throw new Error("אין סצנות בסרטון");
  const warnings: string[] = [];
  const work = workDir("render-");
  const readers: FrameReader[] = [];
  try {
    const logo = deps.brand.logo && spec.logo ? await loadImage(Buffer.from(deps.brand.logo)).catch(() => null) : null;

    // מקורות לכל סצנה
    const prepared: Prepared[] = [];
    for (const p of placed) {
      const sc = p.scene;
      let src: Source = { type: "solid" };
      const a = sc.asset_id ? await deps.loadAsset(sc.asset_id) : null;
      if (sc.asset_id && !a) warnings.push(`סצנה ${p.index + 1}: הקובץ חסר`);
      if (a && a.mime.startsWith("video/") && (sc.kind === "clip" || sc.kind === "ai")) {
        const f = work.file(`clip${p.index}.mp4`);
        writeFileSync(f, a.data);
        src = { type: "video", path: f, start: sc.trim_start ?? 0, hasAudio: a.meta.has_audio !== false };
      } else if (a && a.mime.startsWith("image/")) {
        src = { type: "image", img: await loadImage(Buffer.from(a.data)) };
      } else if (sc.kind === "ai" && sc.ai_status !== "ready") {
        warnings.push(`סצנה ${p.index + 1}: קטע ה-AI עוד לא מוכן`);
      }
      prepared.push({ p, src });
    }

    // פס קול
    const audioPath = await buildAudio(spec, prepared, total, deps, work.file.bind(work), warnings);

    // קידוד: פריימים גולמיים מהקנבס + פס הקול
    const out = work.file("out.mp4");
    const enc = spawn(
      /*turbopackIgnore: true*/ ffmpegPath(),
      ["-hide_banner", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-", "-i", audioPath,
        "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-t", String(total), "-movflags", "+faststart", out],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    let encErr = "";
    enc.stderr!.on("data", (d) => (encErr = (encErr + d).slice(-2000)));
    const done = new Promise<void>((resolve, reject) => {
      enc.on("error", reject);
      enc.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`קידוד הסרטון נכשל (${code}): ${encErr.slice(-400)}`))));
    });
    let pipeErr: Error | null = null;
    enc.stdin!.on("error", (e) => (pipeErr = e));

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const layer = createCanvas(W, H);
    const lctx = layer.getContext("2d");
    const frameCount = Math.max(1, Math.round(total * FPS));
    const posterFrame = Math.min(frameCount - 1, Math.round(Math.min(1, placed[0].scene.duration / 2) * FPS));
    const sampleAt = new Set([posterFrame, Math.round(frameCount / 2), Math.max(0, frameCount - Math.round(FPS * 0.8))]);
    const frames: Buffer[] = [];
    let poster: Buffer | null = null;

    /** מצייר סצנה אחת (רקע + טקסט) על ההקשר הנתון */
    const drawScene = async (pr: Prepared, t: number, target: SKRSContext2D) => {
      const sc = pr.p.scene;
      const local = t - pr.p.start;
      if (sc.kind === "end") {
        drawEndCard(target, spec, sc, local, W, H, deps.brand, logo);
        return;
      }
      if (pr.src.type === "video") {
        if (!pr.reader) {
          pr.reader = new FrameReader(pr.src.path, pr.src.start, sc.duration, W, H, FPS);
          readers.push(pr.reader);
        }
        const f = await pr.reader.read();
        if (f) pr.last = f;
        if (pr.last) target.putImageData(new ImageData(new Uint8ClampedArray(pr.last.buffer, pr.last.byteOffset, pr.last.length), W, H), 0, 0);
        else drawTitleBg(target, W, H, deps.brand.color, local);
      } else if (pr.src.type === "image") {
        target.fillStyle = "#000";
        target.fillRect(0, 0, W, H);
        drawImageMotion(target, pr.src.img, sc.motion ?? "zoom_in", local / sc.duration, W, H);
      } else {
        drawTitleBg(target, W, H, deps.brand.color, local);
      }
      // הכהיה עדינה מתחת לטקסט על צילום, שיהיה קריא
      if (sc.text && pr.src.type !== "solid" && (sc.text_style ?? "label") === "subtle") {
        const g = target.createLinearGradient(0, H * 0.45, 0, H);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0.45)");
        target.fillStyle = g;
        target.fillRect(0, 0, W, H);
      }
      drawSceneText(target, spec, sc, local, W, H, deps.brand.color);
    };

    for (let f = 0; f < frameCount; f++) {
      const t = f / FPS;
      // הסצנה הנוכחית = האחרונה שהתחילה; אם הקודמת עוד במעבר, היא מצוירת מתחת
      let cur = prepared.findIndex((pr) => t >= pr.p.start && t < pr.p.end);
      for (let i = prepared.length - 1; i >= 0; i--) if (t >= prepared[i].p.start) { cur = i; break; }
      const prev = cur > 0 && t < prepared[cur - 1].p.end ? prepared[cur - 1] : null;
      if (prev) {
        await drawScene(prev, t, ctx);
        const sc = prev.p.scene;
        const k = ease((t - prepared[cur].p.start) / Math.max(0.01, prev.p.out));
        await drawScene(prepared[cur], t, lctx);
        ctx.save();
        if (sc.transition === "slide") ctx.drawImage(layer, -(1 - k) * W, 0); // נכנס מימין לשמאל (כיוון קריאה בעברית)
        else {
          ctx.globalAlpha = k;
          ctx.drawImage(layer, 0, 0);
        }
        ctx.restore();
      } else {
        await drawScene(prepared[cur], t, ctx);
      }
      // לוגו קטן בפינה (לא בכרטיס הסיום, שם הוא גדול)
      if (logo && prepared[cur].p.scene.kind !== "end") cornerLogo(ctx, logo, W, H, spec.aspect, deps.brand.logoPlacement);
      const cap = captionAt(spec, placed, t);
      if (cap) drawCaption(ctx, spec, cap, W, H);

      if (f === posterFrame) poster = await canvas.encode("png");
      if (sampleAt.has(f)) frames.push(await canvas.encode("jpeg", 80));
      if (pipeErr) break;
      if (!enc.stdin!.write(canvas.data())) await Promise.race([new Promise((r) => enc.stdin!.once("drain", r)), done]);
    }
    enc.stdin!.end();
    await done;
    return { mp4: readFileSync(out), poster: poster ?? (await canvas.encode("png")), seconds: total, frames, warnings };
  } finally {
    for (const r of readers) r.close();
    work.cleanup();
  }
}

/**
 * פס הקול: קול מקורי מהקטעים (אם לא הושתק), קריינות בתחילת כל סצנה, ומוזיקה לכל האורך (שקטה יותר מתחת לדיבור).
 * ffmpeg הישן מחלק את העוצמה במספר הערוצים ב-amix, ולכן מגבירים בחזרה בסוף.
 */
async function buildAudio(spec: VideoSpec, prepared: Prepared[], total: number, deps: RenderDeps, file: (n: string) => string, warnings: string[]): Promise<string> {
  const inputs: string[] = [];
  const chains: string[] = [];
  let n = 0;
  let speech = false;
  const ms = (s: number) => Math.max(0, Math.round(s * 1000));

  for (const pr of prepared) {
    if (pr.src.type !== "video" || !pr.src.hasAudio || pr.p.scene.mute) continue;
    inputs.push("-ss", String(pr.src.start), "-t", String(pr.p.scene.duration), "-i", pr.src.path);
    chains.push(`[${n}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d=0.08,adelay=${ms(pr.p.start)}|${ms(pr.p.start)}[a${n}]`);
    n++;
    speech = true;
  }
  if (spec.voiceover.enabled) {
    for (const pr of prepared) {
      const id = pr.p.scene.voice_asset_id;
      if (!pr.p.scene.voice || !id) continue;
      const a = await deps.loadAsset(id);
      if (!a) continue;
      const f = file(`voice${pr.p.index}.mp3`);
      writeFileSync(f, a.data);
      const at = pr.p.start + 0.15;
      inputs.push("-i", f);
      chains.push(`[${n}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.15,adelay=${ms(at)}|${ms(at)}[a${n}]`);
      n++;
      speech = true;
    }
  }
  if (spec.music.mood !== "none" && spec.music.asset_id) {
    const a = await deps.loadAsset(spec.music.asset_id);
    if (a) {
      const f = file("music.mp3");
      writeFileSync(f, a.data);
      const vol = spec.music.volume * (speech ? 0.35 : 0.9);
      inputs.push("-i", f);
      chains.push(`[${n}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${total},afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, total - 1.2)}:d=1.2,volume=${vol.toFixed(3)}[a${n}]`);
      n++;
    } else warnings.push("קובץ המוזיקה חסר");
  }

  // בסיס: שקט באורך המדויק של הסרטון. amix עם duration=first חותך הכל לאורך הזה
  // (בלי apad ו--t, שמפילים את ffmpeg הישן ב-assert של trim)
  const out = file("audio.m4a");
  const base = ["-f", "lavfi", "-t", String(total), "-i", "anullsrc=r=44100:cl=stereo"];
  if (!n) {
    await ff(["-y", ...base, "-c:a", "aac", "-b:a", "96k", out]);
    return out;
  }
  const shifted = chains.map((c) => c.replace(/\[(\d+):a\]/, (_, i) => `[${Number(i) + 1}:a]`));
  const labels = Array.from({ length: n }, (_, i) => `[a${i}]`).join("");
  const mix = `[0:a]${labels}amix=inputs=${n + 1}:duration=first:dropout_transition=0,volume=${n + 1}[out]`;
  await ff(["-y", ...base, ...inputs, "-filter_complex", `${shifted.join(";")};${mix}`, "-map", "[out]", "-c:a", "aac", "-b:a", "160k", out]);
  return out;
}

/** פריים בודד של סצנה (לתצוגה מקדימה בעורך, בלי לרנדר את כל הסרטון) */
export async function renderSceneFrame(spec: VideoSpec, sceneIndex: number, deps: RenderDeps): Promise<Buffer> {
  ensureFonts();
  const { w: W, h: H } = DIMS[spec.aspect];
  const { placed } = timeline(spec);
  const p = placed[sceneIndex];
  if (!p) throw new Error("אין סצנה כזו");
  const sc = p.scene;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const local = Math.min(sc.duration * 0.6, 1.2);
  const logo = deps.brand.logo && spec.logo ? await loadImage(Buffer.from(deps.brand.logo)).catch(() => null) : null;
  if (sc.kind === "end") {
    drawEndCard(ctx, spec, sc, 2, W, H, deps.brand, logo);
    return canvas.encode("png");
  }
  const a = sc.asset_id ? await deps.loadAsset(sc.asset_id) : null;
  if (a?.mime.startsWith("video/")) {
    const work = workDir("frame-");
    try {
      const f = work.file("c.mp4");
      writeFileSync(f, a.data);
      const r = new FrameReader(f, (sc.trim_start ?? 0) + local, 0.1, W, H, FPS);
      const fr = await r.read();
      r.close();
      if (fr) ctx.putImageData(new ImageData(new Uint8ClampedArray(fr.buffer, fr.byteOffset, fr.length), W, H), 0, 0);
    } finally {
      work.cleanup();
    }
  } else if (a?.mime.startsWith("image/")) {
    drawImageMotion(ctx, await loadImage(Buffer.from(a.data)), sc.motion ?? "zoom_in", local / sc.duration, W, H);
  } else drawTitleBg(ctx, W, H, deps.brand.color, local);
  drawSceneText(ctx, spec, sc, 2, W, H, deps.brand.color);
  if (logo) cornerLogo(ctx, logo, W, H, spec.aspect, deps.brand.logoPlacement);
  const cap = spec.captions ? (sc.captions ?? [])[0]?.text : null;
  if (cap) drawCaption(ctx, spec, cap, W, H);
  return canvas.encode("png");
}
