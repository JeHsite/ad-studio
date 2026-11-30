import { readCapped, safeFetch } from "../safeFetch";

/**
 * ספקים חיצוניים של העורך. נבדק מול התיעוד הרשמי (נובמבר 2026):
 *  - קריינות: ElevenLabs POST /v1/text-to-speech/{voice_id}, מודל eleven_v3 (עברית נתמכת; multilingual_v2 לא תומך בעברית)
 *  - מוזיקה: fal CassetteAI/music-generator ({prompt, duration 10..180} → audio_file.url), $0.02 לדקה
 *  - קטעי AI: fal kling-video v2.5-turbo standard image-to-video ({prompt, image_url, duration "5"|"10"} → video.url), $0.21 ל-5 שניות
 *    דרך התור (queue.fal.run): status_url / response_url מתשובת השליחה
 *  - תמלול עם חותמות זמן: fal whisper → chunks[{timestamp:[start,end], text}]
 * כל הדגמים ניתנים להחלפה במשתני סביבה.
 */

const FAL_MUSIC_MODEL = () => process.env.FAL_MUSIC_MODEL || "CassetteAI/music-generator";
const FAL_I2V_MODEL = () => process.env.FAL_I2V_MODEL || "fal-ai/kling-video/v2.5-turbo/standard/image-to-video";
const ELEVEN_MODEL = () => process.env.ELEVENLABS_MODEL || "eleven_v3";

export const COSTS = {
  /** דולר לקטע AI של 5 שניות */
  aiClip: () => Number(process.env.FAL_I2V_COST_USD || 0.21),
  musicPerMinute: () => Number(process.env.FAL_MUSIC_COST_USD_PER_MIN || 0.02),
  /** הערכה: דולר לכל 1,000 תווי קריינות (תלוי בתוכנית ב-ElevenLabs) */
  ttsPer1k: () => Number(process.env.ELEVENLABS_USD_PER_1K_CHARS || 0.2),
};

export const ttsConfigured = () => !!process.env.ELEVENLABS_API_KEY;
export const falConfigured = () => !!process.env.FAL_KEY;

// ---------- קריינות ----------

/** קולות ברירת מחדל מהספרייה של ElevenLabs. כדאי לבחור בממשק שלהם קולות שנשמעים טוב בעברית ולהגדיר במשתנים */
const VOICES = {
  female: () => process.env.ELEVENLABS_VOICE_FEMALE || "21m00Tcm4TlvDq8ikWAM",
  male: () => process.env.ELEVENLABS_VOICE_MALE || "JBFqnCBsd6RMkjVDRZzb",
};

export async function textToSpeech(text: string, voice: "female" | "male", ctx?: { previous?: string; next?: string }): Promise<Uint8Array> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("קריינות דורשת ELEVENLABS_API_KEY");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICES[voice]()}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: ELEVEN_MODEL(),
      language_code: "he",
      ...(ctx?.previous ? { previous_text: ctx.previous } : {}),
      ...(ctx?.next ? { next_text: ctx.next } : {}),
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 401) throw new Error("ElevenLabs דחה את המפתח (401)");
    if (/quota|credits|limit/i.test(body)) throw new Error("נגמרו התווים בחשבון ElevenLabs");
    throw new Error(`הקריינות נכשלה (${res.status}): ${body.slice(0, 200)}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

// ---------- fal ----------

async function falRun<T>(model: string, input: Record<string, unknown>, timeoutMs = 120_000): Promise<T> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("חסר FAL_KEY");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 402 || /balance|credit/i.test(text)) throw new Error("אין מספיק קרדיט בחשבון fal.ai");
    throw new Error(`fal.ai החזיר ${res.status}: ${text.slice(0, 200)}`);
  }
  return JSON.parse(text) as T;
}

export async function downloadMedia(url: string, maxBytes = 60_000_000): Promise<Uint8Array> {
  const res = await safeFetch(url, { timeoutMs: 90_000 });
  if (!res.ok) throw new Error(`הורדה נכשלה (${res.status})`);
  return readCapped(res, maxBytes);
}

const MOOD_PROMPTS: Record<string, string> = {
  energetic: "upbeat modern pop instrumental, punchy drums, catchy synth, energetic, 120 bpm, social media ad",
  calm: "calm lo-fi instrumental, soft piano and warm pads, relaxed, 80 bpm",
  luxury: "elegant minimal instrumental, soft strings and deep bass, luxury fashion, slow and classy",
  happy: "happy acoustic instrumental, ukulele, claps and whistles, bright and positive",
  emotional: "emotional cinematic instrumental, gentle piano and strings, inspiring build",
};

/** מוזיקת רקע מקורית (בלי בעיות זכויות). מחזיר MP3/WAV ואורך */
export async function generateMusic(mood: string, seconds: number, extra?: string): Promise<{ data: Uint8Array; seconds: number; cost_usd: number }> {
  const duration = Math.min(180, Math.max(10, Math.ceil(seconds + 1)));
  const prompt = `${MOOD_PROMPTS[mood] ?? MOOD_PROMPTS.energetic}${extra ? `, ${extra}` : ""}, no vocals`;
  const r = await falRun<{ audio_file?: { url: string } }>(FAL_MUSIC_MODEL(), { prompt, duration });
  if (!r.audio_file?.url) throw new Error("fal.ai לא החזיר מוזיקה");
  return { data: await downloadMedia(r.audio_file.url, 20_000_000), seconds: duration, cost_usd: (COSTS.musicPerMinute() * duration) / 60 };
}

/** תמלול עם חותמות זמן (לכתוביות). האודיו נשלח כ-data URI */
export async function transcribeSegments(wav: Uint8Array): Promise<{ start: number; end: number; text: string }[]> {
  const r = await falRun<{ chunks?: { timestamp: [number, number | null]; text: string }[]; text?: string }>(
    process.env.FAL_STT_MODEL || "fal-ai/whisper",
    { audio_url: `data:audio/wav;base64,${Buffer.from(wav).toString("base64")}`, task: "transcribe", language: "he", chunk_level: "segment" },
  );
  return (r.chunks ?? [])
    .filter((c) => c.text?.trim())
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? (c.timestamp[0] ?? 0) + 2, text: c.text.trim() }));
}

// ---------- קטעי וידאו ב-AI (דרך התור, כי לוקח 1-3 דקות) ----------

export interface QueuedJob {
  status_url: string;
  response_url: string;
}

export async function submitAiClip(prompt: string, imageUrl: string): Promise<QueuedJob> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("קטעי AI דורשים FAL_KEY");
  const res = await fetch(`https://queue.fal.run/${FAL_I2V_MODEL()}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, image_url: imageUrl, duration: "5", negative_prompt: "blur, distort, low quality, text, watermark, deformed product" }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await res.json().catch(() => ({}))) as { status_url?: string; response_url?: string; detail?: unknown };
  if (!res.ok || !data.status_url || !data.response_url) {
    if (res.status === 402) throw new Error("אין מספיק קרדיט בחשבון fal.ai");
    throw new Error(`שליחת קטע ה-AI נכשלה (${res.status})`);
  }
  return { status_url: data.status_url, response_url: data.response_url };
}

/** בודק קטע שנשלח: מוכן (עם קישור), עדיין בעבודה, או נכשל */
export async function checkAiClip(job: QueuedJob): Promise<{ state: "pending" } | { state: "ready"; url: string } | { state: "failed"; error: string }> {
  const key = process.env.FAL_KEY;
  if (!key) return { state: "failed", error: "חסר FAL_KEY" };
  const headers = { Authorization: `Key ${key}` };
  const st = await fetch(job.status_url, { headers, signal: AbortSignal.timeout(20_000) });
  const s = (await st.json().catch(() => ({}))) as { status?: string; error?: string };
  if (s.status !== "COMPLETED") return { state: "pending" };
  if (s.error) return { state: "failed", error: String(s.error).slice(0, 200) };
  const rr = await fetch(job.response_url, { headers, signal: AbortSignal.timeout(30_000) });
  const r = (await rr.json().catch(() => ({}))) as { video?: { url?: string }; detail?: unknown };
  if (!rr.ok || !r.video?.url) return { state: "failed", error: `לא התקבל סרטון (${rr.status})` };
  return { state: "ready", url: r.video.url };
}
