import { FORMATS, sceneId, timeline, type EditOp, type VideoSpec } from "./spec";

/**
 * בדיקת איכות לפני ששולחים: כללים שמבוססים על מה שעובד ברילס ובמודעות וידאו.
 * תיקונים בטוחים מתבצעים אוטומטית; השאר מוצגים כהמלצה. אחר כך "מבקר" (Claude עם 3 פריימים מהסרטון)
 * יכול להציע עוד סבב תיקונים אחד.
 */

export interface QaReport {
  score: number;
  fixed: string[];
  advice: string[];
  critic?: { score: number; notes: string[]; applied: string[] };
}

/** קצב קריאה: כ-12 תווים לשנייה בעברית, ועוד חצי שנייה להתמצאות */
const readSeconds = (text: string) => text.length / 12 + 0.6;

export function autoFix(spec0: VideoSpec, ctx: { speechClips: Set<string>; defaultCta: string }): { spec: VideoSpec; report: QaReport } {
  const spec: VideoSpec = structuredClone(spec0);
  const fixed: string[] = [];
  const advice: string[] = [];
  let score = 100;
  const sc = spec.scenes;
  if (!sc.length) return { spec, report: { score: 0, fixed, advice: ["אין סצנות"] } };

  // 1. פתיח: 85% צופים בלי קול. בלי טקסט בפתיח הם לא יודעים למה להישאר
  const first = sc[0];
  if (!first.text && first.kind !== "end" && !(ctx.speechClips.has(first.id) && spec.captions)) {
    advice.push("הפתיח בלי טקסט: רוב הצופים גוללים בלי קול. כדאי משפט קצר שמבטיח משהו");
    score -= 15;
  }
  if (first.duration > 3.5 && first.kind !== "clip") {
    first.duration = 3;
    fixed.push("הפתיח קוצר ל-3 שניות (הפתיח צריך להיות מהיר)");
  }

  // 2. טקסט שלא מספיקים לקרוא
  sc.forEach((s, i) => {
    const t = s.kind === "end" ? `${s.text ?? ""} ${s.cta ?? ""}` : s.text ?? "";
    if (!t.trim()) return;
    const need = Math.min(6, readSeconds(t));
    if (s.duration < need) {
      if (s.kind === "clip" && s.trim_end !== undefined) {
        advice.push(`סצנה ${i + 1}: הטקסט ארוך מדי לזמן שעל המסך. כדאי לקצר אותו`);
        score -= 5;
      } else {
        s.duration = Math.round(need * 10) / 10;
        fixed.push(`סצנה ${i + 1} הוארכה ל-${s.duration} שנ' כדי שיספיקו לקרוא`);
      }
    }
  });

  // 3. תמונה סטטית ארוכה מדי = משעמם
  sc.forEach((s, i) => {
    if (s.kind === "image" && s.duration > 4 && !s.voice) {
      s.duration = 3.5;
      fixed.push(`תמונה בסצנה ${i + 1} קוצרה ל-3.5 שנ'`);
    }
  });

  // 4. דיבור בלי כתוביות
  if (!spec.captions && sc.some((s) => ctx.speechClips.has(s.id) && !s.mute)) {
    spec.captions = true;
    fixed.push("הופעלו כתוביות (יש דיבור, ורוב הצפייה בלי קול)");
  }

  // 5. סיום עם קריאה לפעולה
  if (!sc.some((s) => s.kind === "end")) {
    sc.push({ id: sceneId(), kind: "end", duration: 2.5, cta: ctx.defaultCta });
    fixed.push(`נוסף כרטיס סיום עם "${ctx.defaultCta}"`);
  } else {
    const end = sc.find((s) => s.kind === "end")!;
    if (!end.cta) {
      end.cta = ctx.defaultCta;
      fixed.push(`נוסף כפתור "${ctx.defaultCta}" לסיום`);
    }
  }

  // 6. אורך
  const { total } = timeline(spec);
  if (spec.aspect === "9:16" && total > 35) {
    advice.push(`הסרטון ${Math.round(total)} שניות. במודעות, 15-30 שניות מחזיקות הכי טוב`);
    score -= 10;
  }
  if (spec.aspect !== "9:16" && total > 25) {
    advice.push("בפיד, סרטון קצר מ-20 שניות עובד טוב יותר");
    score -= 5;
  }
  if (total < 5) {
    advice.push("הסרטון קצר מאוד (פחות מ-5 שניות)");
    score -= 10;
  }

  // 7. קטעי AI שנכשלו
  sc.forEach((s, i) => {
    if (s.kind === "ai" && s.ai_status === "failed") {
      advice.push(`סצנה ${i + 1}: קטע ה-AI נכשל${s.ai_error ? ` (${s.ai_error})` : ""}. אפשר לנסות שוב או להחליף בתמונה`);
      score -= 10;
    }
  });

  score -= fixed.length * 2;
  return { spec, report: { score: Math.max(0, Math.min(100, score)), fixed, advice } };
}

/** פעולות שהמבקר רשאי להציע (שינויים בטוחים, בלי מחיקה ובלי עלות) */
const CRITIC_OPS = new Set(["set_text", "set_duration", "set_motion", "set_transition", "move", "set_captions", "set_cta"]);

export function filterCriticOps(ops: unknown): EditOp[] {
  if (!Array.isArray(ops)) return [];
  return ops.filter((o): o is EditOp => !!o && typeof o === "object" && CRITIC_OPS.has((o as { op: string }).op)).slice(0, 4);
}

export function criticPrompt(spec: VideoSpec, desc: string, business: { name: string; what_we_sell?: string }) {
  return `אתה עורך וידאו בכיר לרשתות חברתיות בישראל. לפניך 3 פריימים מסרטון שיווקי (פתיח, אמצע, סוף) ותיאור המבנה שלו.
העסק: ${business.name}${business.what_we_sell ? ` (${business.what_we_sell})` : ""}. פורמט: ${FORMATS[spec.format].name}.

מבנה הסרטון (מספרי סצנות מ-1):
${desc}

בדוק: האם הפתיח עוצר גלילה? האם הטקסט קריא (גודל, ניגודיות, לא מכסה את המוצר)? האם ברור מה מציעים ומה עושים בסוף? האם הקצב נכון?
החזר JSON בלבד, בלי טקסט נוסף:
{"score": 0-100, "notes": ["עד 3 הערות קצרות בעברית"], "ops": [עד 4 תיקונים]}
תיקונים אפשריים בלבד:
{"op":"set_text","scene":N,"text":"...","position":"top|center|bottom","style":"bold|label|subtle"}
{"op":"set_duration","scene":N,"seconds":X}
{"op":"set_motion","scene":N,"motion":"zoom_in|zoom_out|pan|none"}
{"op":"set_transition","scene":N,"transition":"cut|fade|slide"}
{"op":"move","scene":N,"to":M}
{"op":"set_cta","text":"..."}
אם הסרטון טוב (75 ומעלה), החזר ops ריק. אל תשנה עובדות, מחירים או הבטחות. טקסט על המסך: קצר, מדובר, בלי סימני קריאה מרובים.`;
}

export function parseCritic(text: string): { score: number; notes: string[]; ops: EditOp[] } | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { score?: number; notes?: string[]; ops?: unknown };
    return {
      score: Math.max(0, Math.min(100, Number(j.score) || 0)),
      notes: Array.isArray(j.notes) ? j.notes.map(String).slice(0, 3) : [],
      ops: filterCriticOps(j.ops),
    };
  } catch {
    return null;
  }
}
