import type { VideoPrefs } from "../db/repo";
import type { EditOp, VideoSpec } from "./spec";

/**
 * למידה עצמית: (1) מעריכות של בעל העסק — דפוס שחוזר פעמיים הופך להעדפה, והסרטון הבא כבר יוצא ככה.
 * (2) מביצועים בקמפיינים — אחוז שעוצרים על הפתיח, אחוז שצופים עד הסוף, עלות לתוצאה. מה שעבד הופך ל"לקח"
 * שהמתכנן מקבל בפעם הבאה.
 */

const THRESHOLD = 2;

/** מתרגם פעולות עריכה לסימנים של טעם */
export function signalsFromOps(ops: EditOp[], before: VideoSpec): string[] {
  const out: string[] = [];
  for (const o of ops) {
    if (o.op === "speed_up") out.push(o.factor > 1 ? "pace:faster" : "pace:slower");
    if (o.op === "set_duration") {
      const s = before.scenes[Math.round(o.scene) - 1];
      if (s) out.push(o.seconds < s.duration ? "pace:faster" : "pace:slower");
    }
    if (o.op === "set_music") out.push(`music:${o.mood}`);
    if (o.op === "set_voiceover" && o.voice) out.push(`voice:${o.voice}`);
    if (o.op === "set_voiceover" && !o.enabled) out.push("voice:off");
    if (o.op === "set_captions") out.push(o.enabled ? "captions:on" : "captions:off");
    if (o.op === "set_font") out.push(`font:${o.font}`);
  }
  return [...new Set(out)];
}

export function learnFromEdits(prefs: VideoPrefs | undefined, signals: string[]): { prefs: VideoPrefs; learned: string[] } {
  const p: VideoPrefs = structuredClone(prefs ?? {});
  p.counts = p.counts ?? {};
  const learned: string[] = [];
  for (const s of signals) {
    p.counts[s] = (p.counts[s] ?? 0) + 1;
    // סימן הפוך מאפס את הנגדי, כדי שהעדפה ישנה לא תיתקע
    const [k, v] = s.split(":");
    for (const other of Object.keys(p.counts)) if (other.startsWith(`${k}:`) && other !== s) p.counts[other] = 0;
    if (p.counts[s] < THRESHOLD) continue;
    if (k === "pace" && p.pace !== v) {
      p.pace = v as "faster" | "slower";
      learned.push(v === "faster" ? "מעדיפים קצב מהיר" : "מעדיפים קצב רגוע");
    }
    if (k === "music" && p.music !== v) {
      p.music = v;
      learned.push(v === "none" ? "מעדיפים בלי מוזיקה" : `מעדיפים מוזיקה ${v}`);
    }
    if (k === "voice" && v !== "off" && p.voice !== v) {
      p.voice = v as "female" | "male";
      learned.push(v === "male" ? "מעדיפים קול גברי" : "מעדיפים קול נשי");
    }
    if (k === "captions" && p.captions !== (v === "on")) {
      p.captions = v === "on";
      learned.push(v === "on" ? "תמיד עם כתוביות" : "בלי כתוביות");
    }
    if (k === "font" && p.font !== v) {
      p.font = v as VideoPrefs["font"];
      learned.push("גופן קבוע");
    }
  }
  if (learned.length) p.updated_at = new Date().toISOString();
  return { prefs: p, learned };
}

/** מחיל את מה שנלמד על סרטון חדש */
export function applyPrefs(spec: VideoSpec, prefs?: VideoPrefs): VideoSpec {
  if (!prefs) return spec;
  const s = structuredClone(spec);
  if (prefs.voice) s.voiceover.voice = prefs.voice;
  if (prefs.music) s.music.mood = prefs.music as VideoSpec["music"]["mood"];
  if (prefs.captions !== undefined) s.captions = prefs.captions;
  if (prefs.font) s.font = prefs.font;
  if (prefs.pace) {
    const f = prefs.pace === "faster" ? 0.85 : 1.15;
    for (const sc of s.scenes) if (sc.kind !== "clip" || sc.trim_start === undefined) sc.duration = Math.round(sc.duration * f * 10) / 10;
  }
  return s;
}

export function prefsSummary(prefs?: VideoPrefs): string {
  if (!prefs) return "";
  const parts: string[] = [];
  if (prefs.pace) parts.push(prefs.pace === "faster" ? "קצב מהיר" : "קצב רגוע");
  if (prefs.music) parts.push(prefs.music === "none" ? "בלי מוזיקה" : `מוזיקה: ${prefs.music}`);
  if (prefs.voice) parts.push(`קול ${prefs.voice === "male" ? "גברי" : "נשי"}`);
  if (prefs.captions !== undefined) parts.push(prefs.captions ? "עם כתוביות" : "בלי כתוביות");
  const lessons = (prefs.lessons ?? []).slice(0, 5);
  return [parts.length ? `העדפות שנלמדו: ${parts.join(", ")}` : "", lessons.length ? `לקחים מביצועים קודמים:\n- ${lessons.join("\n- ")}` : ""]
    .filter(Boolean)
    .join("\n");
}

// ---------- ביצועים ----------

export interface VideoPerf {
  impressions: number;
  spend: number;
  /** צפיות של 3 שניות / חשיפות: כמה עצרו על הפתיח */
  hook_rate: number | null;
  /** ThruPlay / חשיפות: כמה צפו עד הסוף (או 15 שניות) */
  hold_rate: number | null;
  ctr: number | null;
  cost_per_result: number | null;
  updated_at: string;
}

export interface PerfRow {
  title: string;
  format: string;
  hook_kind: string;
  hook_style: string;
  seconds: number;
  perf: VideoPerf;
}

/**
 * מסיק לקחים מהשוואה בין סרטונים שרצו (לפחות 1,000 חשיפות כל אחד).
 * לא מסקנות מנתון אחד: צריך הבדל של 30% ומעלה בין קבוצות.
 */
export function lessonsFrom(rows: PerfRow[]): string[] {
  const valid = rows.filter((r) => r.perf.impressions >= 1000 && r.perf.hook_rate != null);
  if (valid.length < 2) return [];
  const lessons: string[] = [];
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const compare = (key: (r: PerfRow) => string, label: (k: string) => string, metric: (r: PerfRow) => number | null, what: string) => {
    const groups = new Map<string, number[]>();
    for (const r of valid) {
      const m = metric(r);
      if (m == null) continue;
      groups.set(key(r), [...(groups.get(key(r)) ?? []), m]);
    }
    const ranked = [...groups.entries()].map(([k, xs]) => [k, avg(xs)] as const).sort((a, b) => b[1] - a[1]);
    if (ranked.length < 2) return;
    const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
    if (worst[1] > 0 && best[1] / worst[1] >= 1.3) lessons.push(`${label(best[0])} הביא ${what} גבוה פי ${(best[1] / worst[1]).toFixed(1)} מ${label(worst[0])}`);
  };
  const formatName: Record<string, string> = { product: "הצגת מוצר", before_after: "לפני/אחרי", tips: "טיפים", testimonial: "המלצה", free: "פורמט חופשי" };
  compare((r) => r.format, (k) => `פורמט ${formatName[k] ?? k}`, (r) => r.perf.hook_rate, "עצירה על הפתיח");
  compare((r) => `${r.hook_kind}/${r.hook_style}`, (k) => `פתיח ${k.startsWith("clip") ? "מסרטון" : k.startsWith("title") ? "עם כותרת על רקע" : "מתמונה"}${k.endsWith("bold") ? " עם טקסט גדול" : ""}`, (r) => r.perf.hook_rate, "עצירה");
  compare((r) => (r.seconds <= 15 ? "short" : "long"), (k) => (k === "short" ? "סרטון קצר (עד 15 שנ')" : "סרטון ארוך"), (r) => r.perf.hold_rate, "צפייה עד הסוף");
  const best = [...valid].sort((a, b) => (b.perf.hook_rate ?? 0) - (a.perf.hook_rate ?? 0))[0];
  if (best) lessons.push(`הסרטון הכי חזק עד עכשיו: "${best.title}" (${Math.round((best.perf.hook_rate ?? 0) * 100)}% עצרו על הפתיח)`);
  return lessons.slice(0, 5);
}
