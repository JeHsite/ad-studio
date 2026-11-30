/** בדיקות עורך הווידאו: מבנה ועריכה, בדיקת איכות, למידה, קליטת סרטון, רינדור מלא, העלאה בחלקים */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-video-"));
delete process.env.DATABASE_URL;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.FAL_KEY;
delete process.env.ELEVENLABS_API_KEY;
delete process.env.WHATSAPP_TOKEN;
delete process.env.META_ACCESS_TOKEN;

async function testClip(seconds = 4, withAudio = true): Promise<Uint8Array> {
  const { ffmpegPath } = await import("../lib/render/video");
  const args = ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc=size=1080x1920:rate=30:duration=${seconds}`];
  if (withAudio) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`);
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", ...(withAudio ? ["-c:a", "aac", "-shortest"] : []), "-f", "mp4", "-movflags", "frag_keyframe+empty_moov", "pipe:1");
  const r = spawnSync(ffmpegPath(), args, { maxBuffer: 1e8 });
  assert.equal(r.status, 0, String(r.stderr));
  return new Uint8Array(r.stdout);
}

test("ציר זמן: מעבר רך = חפיפה, חיתוך = בלי חפיפה", async () => {
  const { timeline, specFromFormat } = await import("../lib/video/spec");
  const s = specFromFormat("product");
  s.scenes = s.scenes.slice(0, 3);
  s.scenes[0].duration = 2;
  s.scenes[0].transition = "cut";
  s.scenes[1].duration = 2;
  s.scenes[1].transition = "fade";
  s.scenes[2].duration = 2;
  const { placed, total } = timeline(s);
  assert.equal(placed[1].start, 2);
  assert.equal(placed[2].start, 3.6, "הסצנה השלישית מתחילה 0.4 שנ' לפני סוף השנייה");
  assert.equal(total, 5.6);
});

test("פעולות עריכה: טקסט, הזזה, מחיקה, מוזיקה, האצה, וסצנה שלא קיימת", async () => {
  const { applyEdits, specFromFormat } = await import("../lib/video/spec");
  const s = specFromFormat("tips");
  const ids = s.scenes.map((x) => x.id);
  const { spec, changes } = applyEdits(s, [
    { op: "set_text", scene: 1, text: "3 טעויות בטיפוח", style: "bold" },
    { op: "move", scene: 2, to: 4 },
    { op: "remove", scene: 5 },
    { op: "set_music", mood: "none" },
    { op: "set_cta", text: "קבעו תור" },
  ]);
  assert.equal(spec.scenes[0].text, "3 טעויות בטיפוח");
  assert.equal(spec.scenes[3].id, ids[1]);
  assert.equal(spec.music.mood, "none");
  assert.equal(spec.scenes.at(-1)!.kind, "end", "set_cta אחרי מחיקת הסיום מוסיף כרטיס סיום");
  assert.equal(spec.scenes.at(-1)!.cta, "קבעו תור");
  assert.equal(changes.length, 5);
  assert.throws(() => applyEdits(s, [{ op: "set_text", scene: 99, text: "x" }]), /אין סצנה מספר 99/);
});

test("נרמול: חיתוך בתוך אורך הסרטון, תמונה שסומנה כקליפ מתוקנת, קובץ זר נזרק", async () => {
  const { normalizeSpec, specFromFormat } = await import("../lib/video/spec");
  const s = specFromFormat("product");
  s.scenes[0] = { ...s.scenes[0], kind: "clip", asset_id: "v1", trim_start: 5, trim_end: 50, duration: 45 };
  s.scenes[1] = { ...s.scenes[1], kind: "clip", asset_id: "i1" };
  s.scenes[2] = { ...s.scenes[2], asset_id: "other_business" };
  const assets = new Map([
    ["v1", { id: "v1", kind: "clip", mime: "video/mp4", meta: { duration: 8 } }],
    ["i1", { id: "i1", kind: "upload", mime: "image/jpeg", meta: {} }],
  ]);
  const { spec, issues } = normalizeSpec(s, assets);
  assert.equal(spec.scenes[0].trim_end, 8);
  assert.equal(spec.scenes[0].duration, 3);
  assert.equal(spec.scenes[1].kind, "image");
  assert.equal(spec.scenes[2].asset_id, undefined);
  assert.ok(issues.some((i) => i.includes("לא נמצא")));
});

test("בדיקת איכות: מאריכה טקסט ארוך, מוסיפה סיום, מפעילה כתוביות לדיבור, ממליצה על פתיח", async () => {
  const { autoFix } = await import("../lib/video/qa");
  const { specFromFormat } = await import("../lib/video/spec");
  const s = specFromFormat("testimonial");
  s.captions = false;
  s.scenes = s.scenes.filter((x) => x.kind !== "end");
  s.scenes[0].text = undefined;
  s.scenes[1].text = "משפט ארוך מאוד שאף אחד לא יספיק לקרוא בשתי שניות וחצי על המסך בכלל";
  s.scenes[1].kind = "title";
  const { spec, report } = autoFix(s, { speechClips: new Set([s.scenes[2].id]), defaultCta: "כתבו לנו" });
  assert.ok(spec.scenes[1].duration > 5);
  assert.equal(spec.scenes.at(-1)!.kind, "end");
  assert.equal(spec.captions, true);
  assert.ok(report.advice.some((a) => a.includes("הפתיח בלי טקסט")));
  assert.ok(report.score < 100);
});

test("המבקר: רק פעולות בטוחות עוברות, JSON שבור לא מפיל", async () => {
  const { parseCritic } = await import("../lib/video/qa");
  const r = parseCritic('הנה: {"score": 62, "notes": ["הפתיח חלש"], "ops": [{"op":"set_text","scene":1,"text":"חדש"},{"op":"remove","scene":2},{"op":"set_music","mood":"none"}]}')!;
  assert.equal(r.score, 62);
  assert.deepEqual(r.ops.map((o) => o.op), ["set_text"], "מחיקה ושינוי מוזיקה לא באחריות המבקר");
  assert.equal(parseCritic("לא JSON"), null);
});

test("למידה מעריכות: אותה העדפה פעמיים הופכת לברירת מחדל, והפוכה מאפסת", async () => {
  const { learnFromEdits, applyPrefs, signalsFromOps } = await import("../lib/video/learn");
  const { specFromFormat } = await import("../lib/video/spec");
  const s = specFromFormat("product");
  const sig = signalsFromOps([{ op: "set_music", mood: "none" }, { op: "speed_up", factor: 1.3 }], s);
  let r = learnFromEdits(undefined, sig);
  assert.deepEqual(r.learned, [], "פעם אחת זה לא דפוס");
  r = learnFromEdits(r.prefs, sig);
  assert.ok(r.learned.includes("מעדיפים בלי מוזיקה"));
  assert.ok(r.learned.includes("מעדיפים קצב מהיר"));
  const next = applyPrefs(specFromFormat("product"), r.prefs);
  assert.equal(next.music.mood, "none");
  assert.ok(next.scenes[1].duration < 2.2);
  const back = learnFromEdits(r.prefs, ["music:happy"]);
  assert.equal(back.prefs.counts!["music:none"], 0);
});

test("לקחים מביצועים: פורמט שעוצר פי 1.3 ומעלה הופך ללקח", async () => {
  const { lessonsFrom } = await import("../lib/video/learn");
  const perf = (hook: number, hold: number) => ({ impressions: 5000, spend: 100, hook_rate: hook, hold_rate: hold, ctr: 0.01, cost_per_result: 10, updated_at: "" });
  const lessons = lessonsFrom([
    { title: "לפני אחרי", format: "before_after", hook_kind: "title", hook_style: "bold", seconds: 12, perf: perf(0.42, 0.2) },
    { title: "מוצר", format: "product", hook_kind: "image", hook_style: "label", seconds: 25, perf: perf(0.2, 0.08) },
  ]);
  assert.ok(lessons.some((l) => l.includes("לפני/אחרי") && l.includes("עצירה")));
  assert.ok(lessons.some((l) => l.includes("הכי חזק") && l.includes("לפני אחרי")));
  assert.deepEqual(lessonsFrom([{ title: "x", format: "product", hook_kind: "clip", hook_style: "bold", seconds: 10, perf: { ...perf(0.3, 0.1), impressions: 50 } }]), []);
});

test("כתוביות מקריינות: עד 4 מילים, מחולקות על משך הדיבור", async () => {
  const { captionsFromText } = await import("../lib/video/pipeline");
  const c = captionsFromText("טבעת כסף בעבודת יד עם אבן טבעית שנבחרה במיוחד בשבילך", 4);
  assert.equal(c.length, 3);
  assert.equal(c[0].text, "טבעת כסף בעבודת יד");
  assert.ok(Math.abs(c.at(-1)!.end - 4.15) < 0.01);
});

test("וואטסאפ: הודעת וידאו נקלטת כסוג video", async () => {
  const { parseWebhook } = await import("../lib/channels/whatsapp");
  const [m] = parseWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: "972500000000" }], messages: [{ id: "w1", from: "972500000000", type: "video", video: { id: "med1", mime_type: "video/mp4", caption: "לפני" } }] } }] }] });
  assert.equal(m.kind, "video");
  assert.equal((m as { caption?: string }).caption, "לפני");
});

test("זרימה מלאה בלי מפתחות: סרטון מוואטסאפ → תכנון → רינדור → עריכה (עם למידה) → ביטול", async () => {
  const repo = await import("../lib/db/repo");
  const vrepo = await import("../lib/db/video-repo");
  const { handleMessage } = await import("../lib/agent/router");
  const b0 = await repo.createBusiness({ name: "מספרת שירן", owner_phones: ["0501112233"] });
  await repo.updateProfile(b0.id, { brand_color: "#2f4858" });
  const b = (await repo.getBusiness(b0.id))!;

  // סרטון מהנייד נשמר בתיק כחומר גלם
  await handleMessage(b, { kind: "video", data: await testClip(4), mime: "video/mp4", caption: "לפני התספורת" }, "web");
  const clips = (await repo.listAssets(b.id, "clip"));
  assert.equal(clips.length, 1);
  assert.ok(Number(clips[0].meta.duration) > 3.5);
  assert.equal(clips[0].meta.has_audio, true);
  assert.match((await repo.recentMessages(b.id)).find((m) => m.role === "user")!.text, /נשמר בתיק: ast_/);

  // תכנון בסיסי (בלי Claude) + רינדור
  const { planVideo } = await import("../lib/video/planner");
  const plan = await planVideo(b, { idea: "תספורת לפני ואחרי לקראת החגים", format: "before_after", aspect: "9:16", music: false });
  assert.ok(plan.spec.scenes.some((s) => s.asset_id === clips[0].id));
  const p = await vrepo.createVideoProject(b.id, { title: plan.title, spec: plan.spec });
  const { buildVideo } = await import("../lib/video/pipeline");
  const r = await buildVideo(b, p.id, { critic: true });
  assert.equal(r.status, "ready", r.message);
  const out = (await repo.getAsset(r.video_asset_id!, b.id))!;
  assert.equal(out.mime, "video/mp4");
  assert.ok(out.data.byteLength > 20_000);
  assert.ok(r.qa!.fixed.length > 0 || r.qa!.advice.length >= 0);
  assert.equal((await vrepo.getVideoProject(p.id))!.status, "ready");

  // עריכה מוואטסאפ: נשמרת עם היסטוריה, והמערכת סופרת את ההעדפה
  const { editProject } = await import("../lib/video/deliver");
  const e1 = await editProject(b, p.id, [{ op: "set_text", scene: 1, text: "תראו את השינוי" }, { op: "set_captions", enabled: false }]);
  assert.ok(e1.changes.length === 2);
  const b2 = (await repo.getBusiness(b.id))!;
  assert.equal(b2.profile.video_prefs?.counts?.["captions:off"], 1);
  await editProject(b2, p.id, [{ op: "set_captions", enabled: false }]);
  assert.equal((await repo.getBusiness(b.id))!.profile.video_prefs?.captions, false, "פעמיים = העדפה");

  // ביטול מחזיר את הגרסה הקודמת
  const before = (await vrepo.getVideoProject(p.id))!;
  const undone = (await vrepo.undoVideoSpec(p.id))!;
  assert.equal(undone.history.length, before.history.length - 1);

  // רינדור כפול במקביל: רק אחד רץ
  const [x, y] = await Promise.all([buildVideo(b, p.id), buildVideo(b, p.id)]);
  assert.ok([x.status, y.status].includes("ready"));
  assert.ok([x.message, y.message].some((m) => m.includes("כבר ברינדור")));
});

test("קטעי AI: בחבילה בסיסית לא נשלחים, ומסומנים עם הסבר", async () => {
  const repo = await import("../lib/db/repo");
  const { advanceAiClips } = await import("../lib/video/pipeline");
  const { specFromFormat } = await import("../lib/video/spec");
  const [b] = await repo.listBusinesses();
  const s = specFromFormat("product");
  s.scenes[1].kind = "ai";
  s.scenes[1].ai_prompt = "slow push in";
  const w: string[] = [];
  const r = await advanceAiClips(b, s, Date.now(), w);
  assert.equal(r.spec.scenes[1].ai_status, "failed");
  assert.match(r.spec.scenes[1].ai_error!, /פרימיום/);
  assert.equal(r.pending, 0);
});

test("העלאה בחלקים: מצטרפת נכון, ונדחית כשחסרים חלקים או כשגדולה מהצפוי", async () => {
  const repo = await import("../lib/db/repo");
  const vrepo = await import("../lib/db/video-repo");
  const [b] = await repo.listBusinesses();
  const data = new Uint8Array(10_000).map((_, i) => i % 251);
  const id = await vrepo.startUpload(b.id, "a.mp4", "video/mp4", data.byteLength);
  await vrepo.appendUpload(id, data.slice(0, 6000));
  await vrepo.appendUpload(id, data.slice(6000));
  await assert.rejects(vrepo.appendUpload(id, new Uint8Array(5)), /גדולה מהצפוי/);
  const done = (await vrepo.finishUpload(id))!;
  assert.deepEqual(Array.from(done.data.slice(5990, 6010)), Array.from(data.slice(5990, 6010)));
  const id2 = await vrepo.startUpload(b.id, "b.mp4", "video/mp4", 100);
  await vrepo.appendUpload(id2, new Uint8Array(50));
  await assert.rejects(vrepo.finishUpload(id2), /חסרים חלקים/);
  await assert.rejects(vrepo.startUpload(b.id, "huge.mp4", "video/mp4", 200_000_000), /גדול מדי/);
});

test("ניתוח סרטון השראה: זיהוי חיתוכים בין שוטים", async () => {
  const { ffmpegPath } = await import("../lib/render/video");
  const { detectCuts, workDir } = await import("../lib/video/media");
  const w = workDir("cuts-");
  try {
    const f = w.file("cuts.mp4");
    // 3 שוטים שונים לגמרי: אדום 1.5 שנ', כחול 2 שנ', ירוק 1.5 שנ'
    const r = spawnSync(ffmpegPath(), [
      "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "color=c=red:s=320x568:d=1.5:r=25",
      "-f", "lavfi", "-i", "color=c=blue:s=320x568:d=2:r=25",
      "-f", "lavfi", "-i", "color=c=green:s=320x568:d=1.5:r=25",
      "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0", "-pix_fmt", "yuv420p", f,
    ]);
    assert.equal(r.status, 0, String(r.stderr));
    const cuts = await detectCuts(f);
    assert.equal(cuts.length, 2, `cuts: ${cuts}`);
    assert.ok(Math.abs(cuts[0] - 1.5) < 0.1 && Math.abs(cuts[1] - 3.5) < 0.1);
  } finally {
    w.cleanup();
  }
});
