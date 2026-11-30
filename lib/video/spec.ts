/**
 * עורך הווידאו: תיאור הסרטון כרשימת סצנות (EDL). כל עריכה, מהדשבורד או מוואטסאפ, היא שינוי של המבנה הזה,
 * והרינדור בונה ממנו MP4. אין כאן גישה לרשת או לקבצים: רק נתונים, חוקים ופעולות עריכה.
 */

export type VAspect = "9:16" | "4:5" | "1:1";
export type FormatKey = "product" | "before_after" | "tips" | "testimonial" | "free";
export type SceneKind = "clip" | "image" | "ai" | "title" | "end";
export type TextPos = "top" | "center" | "bottom";
export type TextStyle = "bold" | "label" | "subtle";
export type Motion = "zoom_in" | "zoom_out" | "pan" | "none";
export type Transition = "cut" | "fade" | "slide";
export type MusicMood = "energetic" | "calm" | "luxury" | "happy" | "emotional" | "none";

export interface Caption {
  start: number; // שניות, יחסית לתחילת הסצנה
  end: number;
  text: string;
}

export interface Scene {
  id: string;
  kind: SceneKind;
  /** נכס מקור: סרטון (clip/ai אחרי שנוצר) או תמונה (image, או תמונת בסיס ל-ai) */
  asset_id?: string;
  /** clip: מאיפה לאיפה בסרטון המקור */
  trim_start?: number;
  trim_end?: number;
  duration: number;
  text?: string;
  text_pos?: TextPos;
  text_style?: TextStyle;
  /** שורת קריינות לסצנה (נקראת בקול AI בתחילת הסצנה) */
  voice?: string;
  motion?: Motion;
  /** המעבר לסצנה הבאה */
  transition?: Transition;
  /** clip: להשתיק את הקול המקורי */
  mute?: boolean;
  /** ai: תיאור התנועה בקטע (באנגלית עדיף), image_asset_id: תמונת הבסיס */
  ai_prompt?: string;
  ai_status?: "pending" | "ready" | "failed";
  ai_request?: { status_url: string; response_url: string };
  ai_error?: string;
  /** end: כפתור הנעה לפעולה */
  cta?: string;
  /** מטמון: קריינות שנוצרה (נכס אודיו) ולאיזה טקסט */
  voice_asset_id?: string;
  voice_for?: string;
  voice_seconds?: number;
  /** מטמון: כתוביות מהדיבור בקטע */
  captions?: Caption[];
  captions_for?: string;
}

export interface VideoSpec {
  aspect: VAspect;
  format: FormatKey;
  scenes: Scene[];
  music: { mood: MusicMood; volume: number; asset_id?: string; asset_seconds?: number; prompt?: string };
  voiceover: { enabled: boolean; voice: "female" | "male" };
  captions: boolean;
  font: "Heebo" | "Frank Ruhl Libre";
  /** מוסיף את הלוגו של העסק בפינה */
  logo: boolean;
}

export const MAX_SECONDS = 60;
export const MAX_SCENES = 20;
export const FPS = 25;
export const TRANSITION_SEC = 0.4;

/** רוחב 720 בכל הגדלים: מהיר לרינדור, חד מספיק לרילס ולמודעה */
export const DIMS: Record<VAspect, { w: number; h: number }> = {
  "9:16": { w: 720, h: 1280 },
  "4:5": { w: 720, h: 900 },
  "1:1": { w: 720, h: 720 },
};

// ---------- פורמטים מוכנים ----------

export interface FormatSlot {
  role: string;
  kind: SceneKind;
  seconds: number;
  hint: string;
  text_style?: TextStyle;
  text_pos?: TextPos;
  motion?: Motion;
  transition?: Transition;
}

export interface FormatDef {
  key: FormatKey;
  name: string;
  description: string;
  music: MusicMood;
  slots: FormatSlot[];
}

export const FORMATS: Record<FormatKey, FormatDef> = {
  product: {
    key: "product",
    name: "הצגת מוצר / מבצע",
    description: "פתיח שתופס עין, 3-4 צילומי מוצר, ההצעה, וקריאה לפעולה",
    music: "energetic",
    slots: [
      { role: "hook", kind: "clip", seconds: 2, hint: "פתיח: הרגע הכי מרשים, עם שאלה או הבטחה קצרה", text_style: "bold", text_pos: "center", transition: "cut" },
      { role: "product", kind: "image", seconds: 2.2, hint: "המוצר מקרוב, פרט אחד שמוכר", text_style: "label", text_pos: "bottom", motion: "zoom_in", transition: "fade" },
      { role: "product", kind: "image", seconds: 2.2, hint: "המוצר בשימוש או על אדם", text_style: "label", text_pos: "bottom", motion: "pan", transition: "fade" },
      { role: "product", kind: "image", seconds: 2.2, hint: "זווית נוספת או פריט נוסף מהקולקציה", text_style: "label", text_pos: "bottom", motion: "zoom_out", transition: "fade" },
      { role: "offer", kind: "title", seconds: 2.4, hint: "ההצעה: מחיר, הנחה או מתנה, בגדול", text_style: "bold", text_pos: "center", transition: "slide" },
      { role: "cta", kind: "end", seconds: 2.5, hint: "סיום: מה עושים עכשיו (כתבו לנו בוואטסאפ / הזמינו באתר)" },
    ],
  },
  before_after: {
    key: "before_after",
    name: "לפני / אחרי",
    description: "הבעיה, התהליך בקצרה, והתוצאה. מעולה למספרות, קוסמטיקה, שיפוצים וניקיון",
    music: "happy",
    slots: [
      { role: "hook", kind: "title", seconds: 1.6, hint: "שאלה או הבטחה: \"תראו מה קרה פה\"", text_style: "bold", text_pos: "center", transition: "cut" },
      { role: "before", kind: "clip", seconds: 2.5, hint: "לפני: המצב ההתחלתי, בלי ייפוי", text_style: "label", text_pos: "top", transition: "cut" },
      { role: "process", kind: "clip", seconds: 3, hint: "התהליך: 2-3 רגעים קצרים מהעבודה", text_style: "subtle", text_pos: "bottom", transition: "cut" },
      { role: "after", kind: "clip", seconds: 3, hint: "אחרי: התוצאה, לאט, מהזווית הכי טובה", text_style: "label", text_pos: "top", transition: "slide" },
      { role: "cta", kind: "end", seconds: 2.5, hint: "סיום: קביעת תור / הצעת מחיר" },
    ],
  },
  tips: {
    key: "tips",
    name: "3 טיפים / הסבר",
    description: "פתיח בשאלה, שלושה טיפים עם כותרת לכל אחד, וסיום עם הזמנה. בונה אמון ומומחיות",
    music: "calm",
    slots: [
      { role: "hook", kind: "clip", seconds: 2.4, hint: "פתיח: \"3 דברים שאף אחד לא מספר לכם על...\"", text_style: "bold", text_pos: "center", transition: "cut" },
      { role: "tip", kind: "clip", seconds: 4, hint: "טיפ 1: כותרת קצרה + הדגמה", text_style: "label", text_pos: "top", transition: "slide" },
      { role: "tip", kind: "clip", seconds: 4, hint: "טיפ 2", text_style: "label", text_pos: "top", transition: "slide" },
      { role: "tip", kind: "clip", seconds: 4, hint: "טיפ 3", text_style: "label", text_pos: "top", transition: "slide" },
      { role: "cta", kind: "end", seconds: 2.6, hint: "סיום: \"רוצים עוד? עקבו / כתבו לנו\"" },
    ],
  },
  testimonial: {
    key: "testimonial",
    name: "המלצת לקוח / מאחורי הקלעים",
    description: "אדם מדבר למצלמה עם כתוביות, וקטעי עבודה ביניהם. הכי אמין שיש",
    music: "emotional",
    slots: [
      { role: "hook", kind: "clip", seconds: 3, hint: "המשפט הכי חזק מההמלצה, כבר בהתחלה", text_style: "subtle", text_pos: "top", transition: "cut" },
      { role: "broll", kind: "clip", seconds: 2.5, hint: "קטע עבודה / העסק מבפנים", transition: "cut" },
      { role: "talk", kind: "clip", seconds: 6, hint: "המשך ההמלצה או ההסבר", transition: "cut" },
      { role: "broll", kind: "image", seconds: 2.2, hint: "התוצאה / המוצר", motion: "zoom_in", transition: "fade" },
      { role: "cta", kind: "end", seconds: 2.5, hint: "סיום: הזמנה לפנות" },
    ],
  },
  free: {
    key: "free",
    name: "חופשי / לפי סרטון השראה",
    description: "מבנה חופשי, או מבנה שמועתק מסרטון שהלקוח אהב",
    music: "energetic",
    slots: [],
  },
};

// ---------- ציר זמן ----------

export interface Placed {
  scene: Scene;
  index: number;
  start: number;
  end: number;
  /** משך המעבר לסצנה הבאה (0 = חיתוך) */
  out: number;
}

export function transitionSec(s: Scene, isLast: boolean) {
  if (isLast) return 0;
  return s.transition && s.transition !== "cut" ? TRANSITION_SEC : 0;
}

/** מיקום כל סצנה על הציר. מעבר רך = חפיפה בין סוף סצנה לתחילת הבאה */
export function timeline(spec: VideoSpec): { placed: Placed[]; total: number } {
  const placed: Placed[] = [];
  let t = 0;
  spec.scenes.forEach((scene, index) => {
    const out = Math.min(transitionSec(scene, index === spec.scenes.length - 1), scene.duration / 2);
    placed.push({ scene, index, start: t, end: t + scene.duration, out });
    t += scene.duration - out;
  });
  const total = placed.length ? placed[placed.length - 1].end : 0;
  return { placed, total: Math.round(total * 100) / 100 };
}

// ---------- בדיקות ותיקון ----------

const round = (n: number) => Math.round(n * 100) / 100;
let idSeq = 0;
export const sceneId = () => `s${Date.now().toString(36)}${(idSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export interface AssetLite {
  id: string;
  kind: string;
  mime: string;
  meta: Record<string, unknown>;
}

/** מתקן ערכים לא חוקיים (משכים, חיתוכים, טקסט ארוך) ומחזיר רשימת בעיות שהמשתמש צריך לדעת עליהן */
export function normalizeSpec(spec: VideoSpec, assets?: Map<string, AssetLite>): { spec: VideoSpec; issues: string[] } {
  const issues: string[] = [];
  const s: VideoSpec = structuredClone(spec);
  s.aspect = DIMS[s.aspect] ? s.aspect : "9:16";
  s.format = FORMATS[s.format] ? s.format : "free";
  s.font = s.font === "Frank Ruhl Libre" ? s.font : "Heebo";
  s.music = Object.assign({ mood: "energetic" as MusicMood, volume: 0.5 }, s.music ?? {});
  s.music.volume = Math.min(1, Math.max(0, Number(s.music.volume) || 0));
  s.voiceover = Object.assign({ enabled: false, voice: "female" as const }, s.voiceover ?? {});
  s.captions = !!s.captions;
  s.logo = s.logo !== false;
  if (s.scenes.length > MAX_SCENES) {
    issues.push(`יותר מ-${MAX_SCENES} סצנות: נשארו ${MAX_SCENES} הראשונות`);
    s.scenes = s.scenes.slice(0, MAX_SCENES);
  }
  const seen = new Set<string>();
  for (const sc of s.scenes) {
    if (!sc.id || seen.has(sc.id)) sc.id = sceneId();
    seen.add(sc.id);
    sc.duration = round(Math.min(15, Math.max(0.8, Number(sc.duration) || 2.5)));
    if (sc.text) sc.text = sc.text.trim().slice(0, 140);
    if (sc.voice) sc.voice = sc.voice.trim().slice(0, 400);
    const a = sc.asset_id ? assets?.get(sc.asset_id) : undefined;
    if (sc.asset_id && assets && !a) {
      issues.push(`סצנה ${s.scenes.indexOf(sc) + 1}: הקובץ לא נמצא בתיק העסק`);
      sc.asset_id = undefined;
    }
    if (sc.kind === "clip") {
      const len = a ? Number(a.meta.duration) || 0 : 0;
      if (a && !a.mime.startsWith("video/")) {
        sc.kind = "image";
      } else if (len > 0) {
        let st = Math.max(0, Number(sc.trim_start) || 0);
        if (st >= len - 0.5) st = Math.max(0, len - sc.duration);
        let en = Number(sc.trim_end) || st + sc.duration;
        en = Math.min(len, Math.max(st + 0.5, en));
        sc.trim_start = round(st);
        sc.trim_end = round(en);
        sc.duration = round(en - st);
      }
    }
    if (sc.kind === "image" && a && a.mime.startsWith("video/")) sc.kind = "clip";
    if (sc.kind === "ai" && sc.ai_status === "ready" && a && !a.mime.startsWith("video/")) sc.ai_status = undefined;
  }
  const { total } = timeline(s);
  if (total > MAX_SECONDS) issues.push(`הסרטון ${Math.round(total)} שניות, מעל המקסימום (${MAX_SECONDS}). כדאי לקצר סצנות`);
  return { spec: s, issues };
}

/** סרטון ריק לפי פורמט: סצנה לכל משבצת, עם רמזים במקום טקסט */
export function specFromFormat(format: FormatKey, aspect: VAspect = "9:16"): VideoSpec {
  const f = FORMATS[format];
  return {
    aspect,
    format,
    font: "Heebo",
    logo: true,
    captions: format === "testimonial" || format === "tips",
    voiceover: { enabled: false, voice: "female" },
    music: { mood: f.music, volume: format === "testimonial" ? 0.25 : 0.5 },
    scenes: f.slots.map((sl) => ({
      id: sceneId(),
      kind: sl.kind,
      duration: sl.seconds,
      text_style: sl.text_style,
      text_pos: sl.text_pos,
      motion: sl.motion,
      transition: sl.transition,
    })),
  };
}

// ---------- פעולות עריכה (משותפות לדשבורד ולוואטסאפ) ----------

export type EditOp =
  | { op: "set_text"; scene: number; text: string; position?: TextPos; style?: TextStyle }
  | { op: "set_voice_line"; scene: number; text: string }
  | { op: "set_duration"; scene: number; seconds: number }
  | { op: "trim"; scene: number; start: number; end: number }
  | { op: "move"; scene: number; to: number }
  | { op: "remove"; scene: number }
  | { op: "duplicate"; scene: number }
  | { op: "add_scene"; at: number; kind: SceneKind; asset_id?: string; text?: string; seconds?: number; ai_prompt?: string; cta?: string }
  | { op: "replace_media"; scene: number; asset_id?: string; ai_prompt?: string }
  | { op: "set_motion"; scene: number; motion: Motion }
  | { op: "set_transition"; scene: number; transition: Transition }
  | { op: "mute_clip"; scene: number; mute: boolean }
  | { op: "set_cta"; text: string }
  | { op: "set_music"; mood: MusicMood; volume?: number }
  | { op: "set_voiceover"; enabled: boolean; voice?: "female" | "male" }
  | { op: "set_captions"; enabled: boolean }
  | { op: "set_aspect"; aspect: VAspect }
  | { op: "set_font"; font: "Heebo" | "Frank Ruhl Libre" }
  | { op: "speed_up"; factor: number };

/** מספרי סצנות בפעולות הם 1..n (כמו שבעל העסק סופר). מחזיר מבנה חדש ותיאור קצר של מה השתנה */
export function applyEdits(spec: VideoSpec, ops: EditOp[]): { spec: VideoSpec; changes: string[] } {
  const s: VideoSpec = structuredClone(spec);
  const changes: string[] = [];
  const at = (n: number) => {
    const i = Math.round(n) - 1;
    if (i < 0 || i >= s.scenes.length) throw new Error(`אין סצנה מספר ${n} (יש ${s.scenes.length})`);
    return i;
  };
  for (const o of ops) {
    switch (o.op) {
      case "set_text": {
        const sc = s.scenes[at(o.scene)];
        sc.text = o.text;
        if (o.position) sc.text_pos = o.position;
        if (o.style) sc.text_style = o.style;
        changes.push(`טקסט בסצנה ${o.scene}`);
        break;
      }
      case "set_voice_line":
        s.scenes[at(o.scene)].voice = o.text;
        s.voiceover.enabled = s.voiceover.enabled || !!o.text;
        changes.push(`קריינות בסצנה ${o.scene}`);
        break;
      case "set_duration": {
        const sc = s.scenes[at(o.scene)];
        sc.duration = o.seconds;
        if (sc.kind === "clip" && sc.trim_start !== undefined) sc.trim_end = sc.trim_start + o.seconds;
        changes.push(`משך סצנה ${o.scene}: ${o.seconds} שנ'`);
        break;
      }
      case "trim": {
        const sc = s.scenes[at(o.scene)];
        sc.trim_start = o.start;
        sc.trim_end = o.end;
        sc.duration = o.end - o.start;
        sc.captions = undefined;
        changes.push(`חיתוך סצנה ${o.scene}`);
        break;
      }
      case "move": {
        const i = at(o.scene);
        const [sc] = s.scenes.splice(i, 1);
        const to = Math.min(s.scenes.length, Math.max(0, Math.round(o.to) - 1));
        s.scenes.splice(to, 0, sc);
        changes.push(`סצנה ${o.scene} הועברה למקום ${to + 1}`);
        break;
      }
      case "remove":
        if (s.scenes.length <= 1) throw new Error("אי אפשר למחוק את הסצנה האחרונה");
        s.scenes.splice(at(o.scene), 1);
        changes.push(`סצנה ${o.scene} נמחקה`);
        break;
      case "duplicate": {
        const i = at(o.scene);
        s.scenes.splice(i + 1, 0, { ...structuredClone(s.scenes[i]), id: sceneId() });
        changes.push(`סצנה ${o.scene} שוכפלה`);
        break;
      }
      case "add_scene": {
        const i = Math.min(s.scenes.length, Math.max(0, Math.round(o.at) - 1));
        s.scenes.splice(i, 0, {
          id: sceneId(),
          kind: o.kind,
          asset_id: o.asset_id,
          text: o.text,
          duration: o.seconds ?? (o.kind === "ai" ? 5 : 2.5),
          ai_prompt: o.ai_prompt,
          cta: o.cta,
          text_style: o.kind === "title" ? "bold" : "label",
          text_pos: o.kind === "title" ? "center" : "bottom",
          transition: "fade",
          motion: o.kind === "image" ? "zoom_in" : undefined,
        });
        changes.push(`נוספה סצנה במקום ${i + 1}`);
        break;
      }
      case "replace_media": {
        const sc = s.scenes[at(o.scene)];
        if (o.ai_prompt) {
          sc.kind = "ai";
          sc.ai_prompt = o.ai_prompt;
          sc.ai_status = undefined;
          sc.ai_request = undefined;
          if (o.asset_id) sc.asset_id = o.asset_id;
        } else if (o.asset_id) {
          sc.asset_id = o.asset_id;
          sc.kind = "clip"; // מתוקן ל-image ב-normalizeSpec אם זו תמונה
          sc.trim_start = undefined;
          sc.trim_end = undefined;
          sc.captions = undefined;
        }
        changes.push(`הוחלף התוכן בסצנה ${o.scene}`);
        break;
      }
      case "set_motion":
        s.scenes[at(o.scene)].motion = o.motion;
        changes.push(`תנועה בסצנה ${o.scene}`);
        break;
      case "set_transition":
        s.scenes[at(o.scene)].transition = o.transition;
        changes.push(`מעבר אחרי סצנה ${o.scene}`);
        break;
      case "mute_clip":
        s.scenes[at(o.scene)].mute = o.mute;
        changes.push(o.mute ? `הקול בסצנה ${o.scene} הושתק` : `הקול בסצנה ${o.scene} הוחזר`);
        break;
      case "set_cta": {
        const end = [...s.scenes].reverse().find((x) => x.kind === "end");
        if (end) end.cta = o.text;
        else s.scenes.push({ id: sceneId(), kind: "end", duration: 2.5, cta: o.text });
        changes.push("כפתור הסיום");
        break;
      }
      case "set_music":
        s.music = { ...s.music, mood: o.mood, volume: o.volume ?? s.music.volume };
        if (o.mood !== "none") s.music.asset_id = undefined;
        changes.push(o.mood === "none" ? "המוזיקה הוסרה" : "מוזיקה חדשה");
        break;
      case "set_voiceover":
        s.voiceover = { enabled: o.enabled, voice: o.voice ?? s.voiceover.voice };
        if (o.voice) for (const sc of s.scenes) sc.voice_asset_id = undefined;
        changes.push(o.enabled ? "קריינות פעילה" : "קריינות כבויה");
        break;
      case "set_captions":
        s.captions = o.enabled;
        changes.push(o.enabled ? "כתוביות פעילות" : "כתוביות כבויות");
        break;
      case "set_aspect":
        s.aspect = o.aspect;
        changes.push(`גודל ${o.aspect}`);
        break;
      case "set_font":
        s.font = o.font;
        changes.push("גופן");
        break;
      case "speed_up": {
        const f = Math.min(2, Math.max(0.5, o.factor));
        for (const sc of s.scenes) {
          if (sc.kind === "clip" && sc.trim_start !== undefined) {
            sc.duration = sc.duration / f;
            sc.trim_end = sc.trim_start + sc.duration;
          } else sc.duration = sc.duration / f;
        }
        changes.push(f > 1 ? "הקצב הואץ" : "הקצב הואט");
        break;
      }
      default:
        throw new Error(`פעולה לא מוכרת: ${(o as { op: string }).op}`);
    }
  }
  return { spec: s, changes };
}

/** תיאור קצר של הסרטון לבעל העסק / למודל */
export function describeSpec(spec: VideoSpec): string {
  const { placed, total } = timeline(spec);
  const kindName: Record<SceneKind, string> = { clip: "סרטון", image: "תמונה", ai: "קטע AI", title: "כותרת", end: "סיום" };
  const lines = placed.map(
    (p) =>
      `${p.index + 1}. ${kindName[p.scene.kind]} · ${p.scene.duration.toFixed(1)} שנ'${p.scene.text ? ` · "${p.scene.text}"` : ""}${p.scene.voice ? ` · קריינות: "${p.scene.voice}"` : ""}${p.scene.kind === "end" && p.scene.cta ? ` · כפתור: "${p.scene.cta}"` : ""}${p.scene.kind === "ai" && p.scene.ai_status !== "ready" ? ` · (${p.scene.ai_status === "failed" ? "נכשל" : "בהכנה"})` : ""}`,
  );
  return `${FORMATS[spec.format].name} · ${spec.aspect} · ${Math.round(total)} שניות · מוזיקה: ${spec.music.mood === "none" ? "בלי" : spec.music.mood} · קריינות: ${spec.voiceover.enabled ? "כן" : "לא"} · כתוביות: ${spec.captions ? "כן" : "לא"}\n${lines.join("\n")}`;
}
