/**
 * תמלול הודעות קוליות (Whisper דרך fal.ai, אותו מפתח של יצירת התמונות).
 * האודיו נשלח כ-data URI, כך שלא צריך כתובת ציבורית לקובץ.
 */
export async function transcribe(data: Uint8Array, mime: string): Promise<string> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("תמלול הקלטות דורש FAL_KEY");
  const model = process.env.FAL_STT_MODEL || "fal-ai/whisper";
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      audio_url: `data:${mime.split(";")[0]};base64,${Buffer.from(data).toString("base64")}`,
      task: "transcribe",
      language: "he",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const json = (await res.json().catch(() => ({}))) as { text?: string; detail?: unknown };
  if (!res.ok || typeof json.text !== "string") throw new Error(`התמלול נכשל (${res.status})`);
  return json.text.trim();
}
