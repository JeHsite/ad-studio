/**
 * תמלול הודעות קוליות (Whisper דרך fal.ai, אותו מפתח של יצירת התמונות).
 * האודיו נשלח כ-data URI, כך שלא צריך כתובת ציבורית לקובץ.
 * Whisper ב-fal מקבל רק mp3, mp4, mpeg, mpga, m4a, wav, webm. הודעה קולית בוואטסאפ מגיעה כ-OGG/Opus,
 * לכן כל פורמט אחר מומר קודם ל-WAV מונו 16kHz (הפורמט שהמודל עובד בו ממילא).
 */
const WHISPER_OK = /^audio\/(mpeg|mp3|mp4|m4a|x-m4a|wav|x-wav|webm)$|^video\/(mp4|webm)$/;

export async function toWhisperFormat(data: Uint8Array, mime: string): Promise<{ data: Uint8Array; mime: string }> {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (WHISPER_OK.test(base)) return { data, mime: base };
  const { spawn } = await import("node:child_process");
  const { ffmpegPath } = await import("./render/video");
  return new Promise((resolve, reject) => {
    const ff = spawn(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "wav", "pipe:1"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let err = "";
    ff.stdout.on("data", (d: Buffer) => out.push(d));
    ff.stderr.on("data", (d) => (err = (err + d).slice(-500)));
    ff.stdin.on("error", () => {}); // השגיאה האמיתית מגיעה מ-close
    ff.on("error", reject);
    ff.on("close", (code) => (code === 0 && out.length ? resolve({ data: new Uint8Array(Buffer.concat(out)), mime: "audio/wav" }) : reject(new Error(`המרת האודיו נכשלה (${code}): ${err}`))));
    ff.stdin.end(Buffer.from(data));
  });
}

export async function transcribe(data0: Uint8Array, mime0: string): Promise<string> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("תמלול הקלטות דורש FAL_KEY");
  const { data, mime } = await toWhisperFormat(data0, mime0);
  const model = process.env.FAL_STT_MODEL || "fal-ai/whisper";
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      audio_url: `data:${mime};base64,${Buffer.from(data).toString("base64")}`,
      task: "transcribe",
      language: "he",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; detail?: unknown };
  if (!res.ok || typeof json.text !== "string") throw new Error(`התמלול נכשל (${res.status})`);
  return json.text.trim();
}
