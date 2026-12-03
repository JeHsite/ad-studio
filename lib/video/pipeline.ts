import Anthropic from "@anthropic-ai/sdk";
import * as repo from "../db/repo";
import * as vrepo from "../db/video-repo";
import { packageOf, SMART_MODEL } from "../packages";
import { emptyUsage } from "../usage";
import { ff, ingestVideo, mediaSeconds, workDir, extractWav } from "./media";
import { autoFix, criticPrompt, parseCritic, type QaReport } from "./qa";
import { COSTS, checkAiClip, downloadMedia, falConfigured, generateMusic, submitAiClip, textToSpeech, transcribeSegments, ttsConfigured } from "./providers";
import { renderVideo, type LoadedAsset, type RenderDeps } from "./render";
import { applyEdits, describeSpec, DIMS, normalizeSpec, timeline, type AssetLite, type Caption, type Scene, type VideoSpec } from "./spec";

/**
 * מסלול מלא מסרטון-על-הנייר לסרטון מוכן:
 * קטעי AI (אם יש) → קריינות → כתוביות → בדיקת איכות ותיקון עצמי → מוזיקה → רינדור → מבקר (סבב תיקון אחד) → שמירה.
 * כל שלב שמושפע מספק חסר (בלי מפתח) מדלג עם אזהרה, והסרטון עדיין נוצר.
 */

export const AI_CLIP_QUOTA = () => Number(process.env.AI_CLIP_MONTHLY_QUOTA || 8);

export interface BuildResult {
  status: "ready" | "waiting_ai" | "failed";
  project: vrepo.VideoProject;
  video_asset_id?: string;
  poster_asset_id?: string;
  seconds?: number;
  warnings: string[];
  qa?: QaReport;
  message: string;
}

async function assetMap(businessId: string, spec: VideoSpec): Promise<Map<string, AssetLite>> {
  const ids = new Set<string>();
  for (const s of spec.scenes) {
    if (s.asset_id) ids.add(s.asset_id);
    if (s.voice_asset_id) ids.add(s.voice_asset_id);
  }
  if (spec.music.asset_id) ids.add(spec.music.asset_id);
  const m = new Map<string, AssetLite>();
  for (const id of ids) {
    const a = await repo.getAsset(id, businessId);
    if (a) m.set(id, { id, kind: a.kind, mime: a.mime, meta: a.meta });
  }
  return m;
}

export function renderDeps(business: repo.Business): RenderDeps {
  return {
    loadAsset: async (id: string): Promise<LoadedAsset | null> => {
      const a = await repo.getAsset(id, business.id);
      return a ? { data: a.data, mime: a.mime, meta: a.meta } : null;
    },
    brand: { name: business.name, color: business.profile.brand_color ?? "#1f3a33", logo: null },
  };
}

export async function withLogo(business: repo.Business, deps: RenderDeps) {
  const id = business.profile.logo_asset_id;
  const { normalizePlacement } = await import("../compose-core");
  const placement = normalizePlacement(business.profile.logo_placement);
  // הלוגו כבוי לעסק: לא בפינה ולא בכרטיס הסיום
  if (id && placement.show) {
    deps.brand.logo = (await repo.getAsset(id, business.id))?.data ?? null;
    deps.brand.logoPlacement = placement;
  }
  return deps;
}

// ---------- קטעי AI ----------

/** תמונת בסיס בגודל הנכון לקטע AI: חותכים לפורמט, ומחזירים קישור ש-fal יכול להוריד */
async function baseImageUrl(business: repo.Business, spec: VideoSpec, scene: Scene): Promise<string> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const { drawCover } = await import("../compose-core");
  let data: Uint8Array | null = null;
  if (scene.asset_id) {
    const a = await repo.getAsset(scene.asset_id, business.id);
    if (a?.mime.startsWith("image/")) data = a.data;
  }
  if (!data) {
    const { generateImage } = await import("../fal");
    const aspect = spec.aspect === "4:5" ? "4:5" : spec.aspect === "1:1" ? "1:1" : "9:16";
    const img = await generateImage({ prompt: scene.ai_prompt ?? scene.text ?? business.name, aspect });
    data = await downloadMedia(img.url, 15_000_000);
    const { recordFalUsage } = await import("../usage");
    await recordFalUsage(business.id, "image");
  }
  const d = DIMS[spec.aspect];
  const W = 1080;
  const H = Math.round((W * d.h) / d.w);
  const c = createCanvas(W, H);
  drawCover(c.getContext("2d") as never, (await loadImage(Buffer.from(data))) as never, W, H);
  const jpg = new Uint8Array(await c.encode("jpeg", 90));
  const base = process.env.PUBLIC_BASE_URL ?? "";
  if (/^https:\/\//.test(base) && !/localhost|127\.0\.0\.1/.test(base)) {
    const id = await repo.saveAsset(business.id, "ai_base", "image/jpeg", jpg, {});
    const { signAsset } = await import("../files");
    return signAsset(id, 7200);
  }
  return `data:image/jpeg;base64,${Buffer.from(jpg).toString("base64")}`;
}

/** שולח קטעים חדשים ובודק את הממתינים, עד deadline. מחזיר כמה עוד ממתינים */
export async function advanceAiClips(business: repo.Business, spec: VideoSpec, deadline: number, warnings: string[]): Promise<{ spec: VideoSpec; pending: number; changed: boolean }> {
  const s = structuredClone(spec);
  let changed = false;
  const premium = packageOf(business).features.video_ai;
  for (const sc of s.scenes) {
    if (sc.kind !== "ai" || sc.ai_status === "ready" || sc.ai_status === "failed" || sc.ai_request) continue;
    if (!premium) {
      sc.ai_status = "failed";
      sc.ai_error = "קטעי AI זמינים בחבילת פרימיום";
      changed = true;
      continue;
    }
    if (!falConfigured()) {
      sc.ai_status = "failed";
      sc.ai_error = "חסר FAL_KEY";
      changed = true;
      continue;
    }
    const used = await vrepo.aiClipsThisMonth(business.id);
    if (used >= AI_CLIP_QUOTA()) {
      sc.ai_status = "failed";
      sc.ai_error = `נוצלה המכסה החודשית (${AI_CLIP_QUOTA()} קטעים)`;
      changed = true;
      continue;
    }
    try {
      const url = await baseImageUrl(business, s, sc);
      sc.ai_request = await submitAiClip(
        `${sc.ai_prompt ?? "slow cinematic camera push-in, soft natural light"}. Keep the product exactly as in the image. No text.`,
        url,
      );
      sc.ai_status = "pending";
      await repo.recordUsage(business.id, { kind: "ai_clip", cost_usd: COSTS.aiClip() });
    } catch (e) {
      sc.ai_status = "failed";
      sc.ai_error = e instanceof Error ? e.message.slice(0, 160) : "שגיאה";
    }
    changed = true;
  }
  const pendingScenes = () => s.scenes.filter((x) => x.kind === "ai" && x.ai_status === "pending" && x.ai_request);
  while (pendingScenes().length) {
    for (const sc of pendingScenes()) {
      try {
        const r = await checkAiClip(sc.ai_request!);
        if (r.state === "pending") continue;
        changed = true;
        if (r.state === "failed") {
          sc.ai_status = "failed";
          sc.ai_error = r.error;
          continue;
        }
        const ing = await ingestVideo(await downloadMedia(r.url));
        const posterId = await repo.saveAsset(business.id, "poster", "image/jpeg", new Uint8Array(ing.poster), {});
        sc.asset_id = await repo.saveAsset(business.id, "clip", "video/mp4", new Uint8Array(ing.mp4), {
          duration: ing.info.duration,
          width: ing.info.width,
          height: ing.info.height,
          has_audio: ing.info.hasAudio,
          poster_asset_id: posterId,
          ai: true,
          prompt: sc.ai_prompt,
        });
        sc.ai_status = "ready";
        sc.ai_request = undefined;
        sc.trim_start = 0;
        sc.trim_end = Math.min(sc.duration, ing.info.duration);
        sc.duration = sc.trim_end;
        sc.mute = true;
      } catch (e) {
        warnings.push(`קטע AI: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (!pendingScenes().length || Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  for (const sc of s.scenes) if (sc.kind === "ai" && sc.ai_status === "failed") warnings.push(`קטע AI לא נוצר: ${sc.ai_error ?? ""}`);
  return { spec: s, pending: pendingScenes().length, changed };
}

// ---------- קריינות וכתוביות ----------

/** מחלק טקסט לכתוביות קצרות (עד 4 מילים) לאורך משך הדיבור */
export function captionsFromText(text: string, seconds: number, offset = 0.15): Caption[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 4) chunks.push(words.slice(i, i + 4).join(" "));
  const per = seconds / chunks.length;
  return chunks.map((t, i) => ({ start: offset + i * per, end: offset + (i + 1) * per, text: t }));
}

async function prepareVoice(business: repo.Business, spec: VideoSpec, warnings: string[]): Promise<VideoSpec> {
  const s = structuredClone(spec);
  if (!s.voiceover.enabled || !s.scenes.some((x) => x.voice)) return s;
  if (!ttsConfigured()) {
    warnings.push("אין ELEVENLABS_API_KEY: הסרטון יצא בלי קריינות");
    return s;
  }
  const lines = s.scenes.filter((x) => x.voice);
  for (const [i, sc] of lines.entries()) {
    const key = `${s.voiceover.voice}:${sc.voice}`;
    if (sc.voice_asset_id && sc.voice_for === key) continue;
    try {
      const mp3 = await textToSpeech(sc.voice!, s.voiceover.voice, { previous: lines[i - 1]?.voice, next: lines[i + 1]?.voice });
      sc.voice_asset_id = await repo.saveAsset(business.id, "voice", "audio/mpeg", mp3, { text: sc.voice });
      sc.voice_for = key;
      sc.voice_seconds = Math.round((await mediaSeconds(mp3, "mp3")) * 100) / 100;
      await repo.recordUsage(business.id, { kind: "tts", cost_usd: (COSTS.ttsPer1k() * sc.voice!.length) / 1000 });
    } catch (e) {
      warnings.push(`קריינות בסצנה ${s.scenes.indexOf(sc) + 1}: ${e instanceof Error ? e.message : e}`);
    }
  }
  // סצנה שהקריינות שלה ארוכה ממנה מתארכת (סרטון מקור לא ניתן להאריך)
  for (const sc of s.scenes) {
    if (!sc.voice_seconds) continue;
    const need = Math.round((sc.voice_seconds + 0.45) * 10) / 10;
    if (sc.duration < need && !(sc.kind === "clip" && sc.trim_end !== undefined)) sc.duration = Math.min(15, need);
  }
  return s;
}

async function prepareCaptions(business: repo.Business, spec: VideoSpec, assets: Map<string, AssetLite>, warnings: string[]): Promise<VideoSpec> {
  const s = structuredClone(spec);
  if (!s.captions) return s;
  for (const sc of s.scenes) {
    if (sc.voice && sc.voice_seconds && s.voiceover.enabled) {
      sc.captions = captionsFromText(sc.voice, sc.voice_seconds);
      sc.captions_for = `voice:${sc.voice}`;
      continue;
    }
    const a = sc.asset_id ? assets.get(sc.asset_id) : undefined;
    if (sc.kind !== "clip" || !a || a.meta.has_audio === false || sc.mute) continue;
    const key = `${sc.asset_id}:${sc.trim_start ?? 0}:${sc.trim_end ?? sc.duration}`;
    if (sc.captions_for === key) continue;
    if (!falConfigured()) {
      warnings.push("אין FAL_KEY: בלי כתוביות אוטומטיות לדיבור");
      break;
    }
    const w = workDir("cap-");
    try {
      const full = await repo.getAsset(sc.asset_id!, business.id);
      if (!full) continue;
      const f = w.file("c.mp4");
      (await import("node:fs")).writeFileSync(f, full.data);
      const wav = await extractWav(f, sc.trim_start ?? 0, sc.duration);
      const segs = await transcribeSegments(wav);
      const { recordFalUsage } = await import("../usage");
      await recordFalUsage(business.id, "transcribe");
      // מקטעים ארוכים מתפצלים לכתוביות קצרות
      sc.captions = segs.flatMap((g) => captionsFromText(g.text, Math.max(0.5, g.end - g.start), g.start));
      sc.captions_for = key;
    } catch (e) {
      warnings.push(`כתוביות: ${e instanceof Error ? e.message : e}`);
    } finally {
      w.cleanup();
    }
  }
  return s;
}

async function prepareMusic(business: repo.Business, spec: VideoSpec, warnings: string[]): Promise<VideoSpec> {
  const s = structuredClone(spec);
  if (s.music.mood === "none") return s;
  const { total } = timeline(s);
  if (s.music.asset_id && (s.music.asset_seconds ?? 0) >= total) return s;
  if (!falConfigured()) {
    warnings.push("אין FAL_KEY: הסרטון יצא בלי מוזיקה");
    return s;
  }
  try {
    const m = await generateMusic(s.music.mood, total, s.music.prompt);
    // WAV → MP3 (קטן פי 10 במסד הנתונים)
    const w = workDir("mus-");
    let mp3: Uint8Array;
    try {
      const f = w.file("m.wav");
      (await import("node:fs")).writeFileSync(f, m.data);
      mp3 = new Uint8Array((await ff(["-i", f, "-c:a", "libmp3lame", "-b:a", "160k", "-f", "mp3", "pipe:1"])).stdout);
    } finally {
      w.cleanup();
    }
    s.music.asset_id = await repo.saveAsset(business.id, "music", "audio/mpeg", mp3, { mood: s.music.mood, seconds: m.seconds });
    s.music.asset_seconds = m.seconds;
    await repo.recordUsage(business.id, { kind: "music", cost_usd: m.cost_usd });
  } catch (e) {
    warnings.push(`מוזיקה: ${e instanceof Error ? e.message : e}`);
  }
  return s;
}

// ---------- מבקר ----------

async function runCritic(business: repo.Business, spec: VideoSpec, frames: Buffer[]) {
  if (!process.env.ANTHROPIC_API_KEY || !frames.length) return null;
  const client = new Anthropic();
  const msg = await client.messages.create({
    model: SMART_MODEL,
    max_tokens: 1200,
    messages: [
      {
        role: "user",
        content: [
          ...frames.map((f) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: f.toString("base64") } })),
          { type: "text" as const, text: criticPrompt(spec, describeSpec(spec), { name: business.name, what_we_sell: business.profile.what_we_sell }) },
        ],
      },
    ],
  });
  const { addMessageUsage } = await import("../usage");
  const u = addMessageUsage(emptyUsage(SMART_MODEL), msg as never);
  await repo.recordUsage(business.id, { kind: "video_qa", model: u.model, input_tokens: u.input_tokens, output_tokens: u.output_tokens, cost_usd: u.cost_usd });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return parseCritic(text);
}

// ---------- המסלול המלא ----------

export async function buildVideo(
  business: repo.Business,
  projectId: string,
  opts: { critic?: boolean; waitAiMs?: number } = {},
): Promise<BuildResult> {
  const project0 = await vrepo.getVideoProject(projectId, business.id);
  if (!project0) throw new Error("הפרויקט לא נמצא");
  if (!(await vrepo.claimVideoRender(projectId))) {
    return { status: "failed", project: project0, warnings: [], message: "הסרטון כבר ברינדור. עוד רגע הוא מוכן" };
  }
  const warnings: string[] = [];
  try {
    let spec = project0.spec;
    let assets = await assetMap(business.id, spec);
    spec = normalizeSpec(spec, assets).spec;

    // 1. קטעי AI
    if (spec.scenes.some((s) => s.kind === "ai" && s.ai_status !== "ready")) {
      const r = await advanceAiClips(business, spec, Date.now() + (opts.waitAiMs ?? 150_000), warnings);
      spec = r.spec;
      if (r.changed) await vrepo.saveVideoSpec(projectId, spec, { keepHistory: false });
      if (r.pending) {
        await vrepo.updateVideoProject(projectId, { status: "draft" });
        const project = (await vrepo.getVideoProject(projectId))!;
        return { status: "waiting_ai", project, warnings, message: `🎬 ${r.pending} קטעי AI עוד בהכנה (לוקח 1-3 דקות). אשלח את הסרטון ברגע שהוא מוכן.` };
      }
      assets = await assetMap(business.id, spec);
    }

    // 2. קריינות → 3. כתוביות → 4. תיקון עצמי → 5. מוזיקה
    spec = await prepareVoice(business, spec, warnings);
    assets = await assetMap(business.id, spec);
    spec = await prepareCaptions(business, spec, assets, warnings);
    const speechClips = new Set(spec.scenes.filter((s) => s.kind === "clip" && s.asset_id && assets.get(s.asset_id)?.meta.has_audio !== false && !s.mute).map((s) => s.id));
    const fixed = autoFix(spec, { speechClips, defaultCta: business.profile.links?.whatsapp ? "כתבו לנו בוואטסאפ" : "לפרטים נוספים" });
    spec = normalizeSpec(fixed.spec, assets).spec;
    spec = await prepareMusic(business, spec, warnings);
    await vrepo.saveVideoSpec(projectId, spec, { keepHistory: false });

    // 6. רינדור
    const deps = await withLogo(business, renderDeps(business));
    let out = await renderVideo(spec, deps);
    warnings.push(...out.warnings);
    const qa: QaReport = fixed.report;

    // 7. מבקר: סבב תיקון אחד אם הציון נמוך
    if (opts.critic) {
      try {
        const c = await runCritic(business, spec, out.frames);
        if (c) {
          qa.critic = { score: c.score, notes: c.notes, applied: [] };
          if (c.score < 75 && c.ops.length) {
            const { spec: edited, changes } = applyEdits(spec, c.ops);
            const next = normalizeSpec(edited, assets).spec;
            out = await renderVideo(next, deps);
            spec = next;
            qa.critic.applied = changes;
            await vrepo.saveVideoSpec(projectId, spec); // עם היסטוריה: אפשר לבטל את התיקון של המבקר
          }
        }
      } catch (e) {
        warnings.push(`בדיקת האיכות האוטומטית לא רצה: ${e instanceof Error ? e.message : e}`);
      }
    }

    // 8. שמירה
    const posterId = await repo.saveAsset(business.id, "poster", "image/png", new Uint8Array(out.poster), { project_id: projectId });
    const headline = spec.scenes.find((s) => s.text)?.text ?? project0.title;
    const videoId = await repo.saveAsset(business.id, "video", "video/mp4", new Uint8Array(out.mp4), {
      seconds: out.seconds,
      scenes: spec.scenes.length,
      poster_asset_id: posterId,
      headline,
      project_id: projectId,
      aspect: spec.aspect,
    });
    await vrepo.updateVideoProject(projectId, { status: "ready", output_asset_id: videoId, poster_asset_id: posterId, qa: qa as never, error: null });
    await repo.logActivity(business.id, "video");
    const project = (await vrepo.getVideoProject(projectId))!;
    return {
      status: "ready",
      project,
      video_asset_id: videoId,
      poster_asset_id: posterId,
      seconds: out.seconds,
      warnings: [...new Set(warnings)],
      qa,
      message: "הסרטון מוכן",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await vrepo.updateVideoProject(projectId, { status: "failed", error: msg.slice(0, 500) });
    const project = (await vrepo.getVideoProject(projectId))!;
    return { status: "failed", project, warnings, message: `הרינדור נכשל: ${msg.slice(0, 200)}` };
  }
}

/** סיכום קצר לבעל העסק: מה תוקן לבד ומה מומלץ */
export function qaSummary(qa?: QaReport, warnings: string[] = []): string {
  if (!qa) return "";
  const lines: string[] = [];
  // דוח שנשמר בגרסה ישנה, או בדיקה שנכשלה באמצע: כל שדה יכול לחסור
  const fixed = qa.fixed ?? [];
  const applied = qa.critic?.applied ?? [];
  const advice = qa.advice ?? [];
  if (fixed.length) lines.push(`🔧 תיקנתי לבד: ${fixed.slice(0, 3).join("; ")}`);
  if (applied.length) lines.push(`✨ שיפרתי אחרי בדיקה: ${applied.join("; ")}`);
  if (advice.length) lines.push(`💡 המלצה: ${advice[0]}`);
  if (warnings.length) lines.push(`⚠️ ${warnings[0]}`);
  return lines.join("\n");
}
