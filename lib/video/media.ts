import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ffmpegPath } from "../render/video";

/**
 * שכבת ffmpeg של העורך: קליטת סרטונים, מידע על קובץ, פענוח פריימים, זיהוי חיתוכים, חילוץ קול.
 * הבינארי מ-2018 (בלי xfade), ולכן המעברים והטקסט נעשים בקנבס שלנו, ו-ffmpeg רק מפענח ומקודד.
 */

export function workDir(prefix = "vid-") {
  const dir = mkdtempSync(path.join(/*turbopackIgnore: true*/ tmpdir(), prefix));
  return { dir, file: (name: string) => path.join(dir, name), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function ff(
  args: string[],
  opts: { input?: Uint8Array; allowFail?: boolean; timeoutMs?: number } = {},
): Promise<{ stdout: Buffer; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const p = spawn(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-nostdin", ...args.filter((a) => a !== "-nostdin")], {
      stdio: [opts.input ? "pipe" : "ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), opts.timeoutMs ?? 240_000);
    p.stdout!.on("data", (d: Buffer) => out.push(d));
    p.stderr!.on("data", (d) => (err = (err + d).slice(-20000)));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      const r = { stdout: Buffer.concat(out), stderr: err, code };
      if (code === 0 || opts.allowFail) resolve(r);
      else reject(new Error(`ffmpeg נכשל (${code}): ${err.slice(-500)}`));
    });
    if (opts.input) {
      p.stdin!.on("error", () => {});
      p.stdin!.end(Buffer.from(opts.input));
    }
  });
}

export interface ProbeInfo {
  duration: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

/** קורא את הפלט של ffmpeg -i (אין ffprobe בחבילה). מטפל בסיבוב של סרטון מהנייד */
export function parseProbe(stderr: string): ProbeInfo {
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
  const v = /Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(stderr);
  let width = v ? Number(v[1]) : 0;
  let height = v ? Number(v[2]) : 0;
  const rot = /rotate\s*:\s*(-?\d+)/.exec(stderr) ?? /rotation of (-?\d+(?:\.\d+)?) degrees/.exec(stderr);
  if (rot && Math.abs(Math.round(Number(rot[1]))) % 180 === 90) [width, height] = [height, width];
  return { duration, width, height, hasVideo: !!v, hasAudio: /Stream #[^\n]*Audio:/.test(stderr) };
}

export async function probeFile(file: string): Promise<ProbeInfo> {
  const { stderr } = await ff(["-i", file], { allowFail: true, timeoutMs: 30_000 });
  return parseProbe(stderr);
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export const MAX_CLIP_SECONDS = 120;

/**
 * קליטת סרטון (מוואטסאפ או מהדשבורד): מקטין לצד ארוך של 1280, 25 פריימים, H.264 + AAC, עד 2 דקות.
 * כך הקבצים קטנים במסד הנתונים והרינדור מהיר. מחזיר גם פוסטר (JPEG) ומידע.
 */
export async function ingestVideo(data: Uint8Array): Promise<{ mp4: Buffer; poster: Buffer; info: ProbeInfo }> {
  const w = workDir("ingest-");
  try {
    const src = w.file("src");
    writeFileSync(src, data);
    const info = await probeFile(src);
    if (!info.hasVideo || !info.width) throw new Error("הקובץ לא נראה כמו סרטון תקין");
    const scale = Math.min(1, 1280 / Math.max(info.width, info.height));
    const W = even(info.width * scale);
    const H = even(info.height * scale);
    const out = w.file("out.mp4");
    await ff([
      "-y", "-i", src, "-t", String(MAX_CLIP_SECONDS),
      "-vf", `scale=${W}:${H},fps=25,setsar=1`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
      ...(info.hasAudio ? ["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "44100"] : ["-an"]),
      "-movflags", "+faststart", out,
    ]);
    const mp4 = await import("node:fs").then((fs) => fs.readFileSync(out));
    const outInfo = await probeFile(out);
    const poster = await frameJpeg(out, Math.min(1, outInfo.duration / 2));
    return { mp4, poster, info: { ...outInfo, width: W, height: H } };
  } finally {
    w.cleanup();
  }
}

/** פריים בודד כ-JPEG (פוסטר, ניתוח סרטון השראה) */
export async function frameJpeg(file: string, t: number, maxSide = 720): Promise<Buffer> {
  const { stdout } = await ff([
    "-ss", String(Math.max(0, t)), "-i", file, "-frames:v", "1",
    "-vf", `scale='min(${maxSide},iw)':-2`, "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "4", "pipe:1",
  ]);
  if (!stdout.length) throw new Error("לא הצלחתי לחלץ פריים מהסרטון");
  return stdout;
}

/** סינון ffmpeg שממלא את המסגרת (חותך עודפים), כמו object-fit: cover */
export const coverFilter = (W: number, H: number) => `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;

/**
 * מפענח קטע מסרטון לפריימים גולמיים (RGBA) בגודל W×H, בקצב FPS.
 * קריאה רציפה: כל read() מחזיר את הפריים הבא; בסוף הקטע מחזיר null.
 */
export class FrameReader {
  private proc: ReturnType<typeof spawn>;
  private chunks: Buffer[] = [];
  private buffered = 0;
  private ended = false;
  private waiter: (() => void) | null = null;
  private err = "";
  readonly frameSize: number;

  constructor(file: string, start: number, duration: number, W: number, H: number, fps: number) {
    this.frameSize = W * H * 4;
    this.proc = spawn(
      /*turbopackIgnore: true*/ ffmpegPath(),
      ["-hide_banner", "-nostdin", "-ss", String(Math.max(0, start)), "-t", String(duration + 0.2), "-i", file, "-an", "-vf", `${coverFilter(W, H)},fps=${fps}`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    this.proc.stdout!.on("data", (d: Buffer) => {
      this.chunks.push(d);
      this.buffered += d.length;
      // לא לצבור יותר מ-8 פריימים בזיכרון
      if (this.buffered > this.frameSize * 8) this.proc.stdout!.pause();
      this.wake();
    });
    this.proc.stderr!.on("data", (d) => (this.err = (this.err + d).slice(-2000)));
    this.proc.on("close", () => {
      this.ended = true;
      this.wake();
    });
    this.proc.on("error", () => {
      this.ended = true;
      this.wake();
    });
  }

  private wake() {
    const w = this.waiter;
    this.waiter = null;
    w?.();
  }

  async read(): Promise<Buffer | null> {
    while (this.buffered < this.frameSize) {
      if (this.ended) return null;
      this.proc.stdout!.resume();
      await new Promise<void>((r) => (this.waiter = r));
    }
    const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    const frame = all.subarray(0, this.frameSize);
    const rest = all.subarray(this.frameSize);
    this.chunks = rest.length ? [rest] : [];
    this.buffered = rest.length;
    if (this.buffered < this.frameSize * 4) this.proc.stdout!.resume();
    return Buffer.from(frame);
  }

  close() {
    if (!this.ended) this.proc.kill("SIGKILL");
  }
}

/** זמני חיתוך בסרטון (מעבר בין שוטים), לניתוח הקצב של סרטון השראה */
export async function detectCuts(file: string, threshold = 0.3): Promise<number[]> {
  const { stderr } = await ff(["-i", file, "-an", "-vf", `scale=160:-2,select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"], {
    allowFail: true,
    timeoutMs: 120_000,
  });
  const cuts: number[] = [];
  for (const m of stderr.matchAll(/pts_time:(\d+(?:\.\d+)?)/g)) {
    const t = Number(m[1]);
    if (!cuts.length || t - cuts[cuts.length - 1] > 0.25) cuts.push(Math.round(t * 100) / 100);
  }
  return cuts;
}

/** קטע קול כ-WAV מונו 16kHz (לתמלול עם חותמות זמן) */
export async function extractWav(file: string, start: number, duration: number): Promise<Buffer> {
  const { stdout } = await ff(["-ss", String(start), "-t", String(duration), "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", "pipe:1"]);
  return stdout;
}

/** משך קובץ קול/וידאו בשניות (קריינות שנוצרה, מוזיקה) */
export async function mediaSeconds(data: Uint8Array, ext = "mp3"): Promise<number> {
  const w = workDir("dur-");
  try {
    const f = w.file(`in.${ext}`);
    writeFileSync(f, data);
    return (await probeFile(f)).duration;
  } finally {
    w.cleanup();
  }
}
