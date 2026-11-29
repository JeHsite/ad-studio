/** בדיקות: התאמה לתיעוד הרשמי של Meta ו-fal (נבדק מול התיעוד בנובמבר 2026) */
import { test } from "node:test";
import assert from "node:assert/strict";

test("Advantage+ audience: גיל מינימום עד 25, מקסימום 65, הטווח המבוקש כהצעה", async () => {
  const { advantageAges } = await import("../lib/meta/ads");
  assert.deepEqual(advantageAges(30, 50), { age_min: 25, age_max: 65, age_range: [30, 50] });
  assert.deepEqual(advantageAges(18, 65), { age_min: 18, age_max: 65, age_range: [18, 65] });
  assert.deepEqual(advantageAges(21, 35), { age_min: 21, age_max: 65, age_range: [21, 35] });
  assert.deepEqual(advantageAges(70, 40), { age_min: 25, age_max: 65, age_range: [65, 65] }, "קלט לא הגיוני לא שובר");
});

test("תמלול: הודעה קולית של וואטסאפ (OGG) מומרת ל-WAV, פורמט נתמך עובר כמו שהוא", async () => {
  const { spawnSync } = await import("node:child_process");
  const { ffmpegPath } = await import("../lib/render/video");
  const { toWhisperFormat } = await import("../lib/transcribe");
  const r = spawnSync(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "libopus", "-ac", "1", "-f", "ogg", "pipe:1"], { maxBuffer: 1e7 });
  assert.equal(r.status, 0);
  const out = await toWhisperFormat(new Uint8Array(r.stdout), "audio/ogg; codecs=opus");
  assert.equal(out.mime, "audio/wav");
  assert.equal(Buffer.from(out.data.slice(0, 4)).toString(), "RIFF");
  const mp3 = new Uint8Array([1, 2, 3]);
  assert.equal((await toWhisperFormat(mp3, "audio/mpeg")).data, mp3);
});
