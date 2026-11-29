/**
 * יצירת תמונות דרך fal.ai (REST ישיר, בלי SDK).
 * שני מצבים:
 *  - edit: מקבל תמונת מוצר אמיתית ומצלם אותה מחדש בסצנה (שומר על המוצר)
 *  - t2i: יוצר רקע/אווירה מטקסט בלבד
 * שמות המודלים ניתנים להחלפה במשתני סביבה, כי fal מוסיפה מודלים חדשים כל הזמן.
 */

export type Aspect = "9:16" | "4:5" | "1:1";

const SIZES: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
};

/** מודל העריכה מקבל רק יחסים מסוימים (אין 4:5): לוקחים את הקרוב, והמנוע חותך למידה בעיצוב */
const KONTEXT_ASPECT: Record<Aspect, string> = { "9:16": "9:16", "4:5": "3:4", "1:1": "1:1" };

const T2I_MODEL = () => process.env.FAL_T2I_MODEL || "fal-ai/flux/dev";
const EDIT_MODEL = () => process.env.FAL_EDIT_MODEL || "fal-ai/flux-pro/kontext";

interface FalImage {
  url: string;
  width?: number;
  height?: number;
}

async function callFal(model: string, input: Record<string, unknown>): Promise<FalImage> {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("חסר FAL_KEY בהגדרות השרת");
  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error("fal.ai דחה את המפתח (401/403)");
    if (res.status === 402 || /balance|credit/i.test(text)) throw new Error("אין מספיק קרדיט בחשבון fal.ai");
    throw new Error(`fal.ai החזיר ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = JSON.parse(text) as { images?: FalImage[]; image?: FalImage };
  const img = data.images?.[0] ?? data.image;
  if (!img?.url) throw new Error("fal.ai לא החזיר תמונה");
  return img;
}

export async function generateImage(opts: {
  prompt: string;
  aspect: Aspect;
  referenceImageUrl?: string;
}): Promise<FalImage & { model: string }> {
  const { prompt, aspect, referenceImageUrl } = opts;
  const guard =
    " Photorealistic advertising photography. Absolutely no text, letters, numbers, logos or watermarks anywhere in the image.";
  if (referenceImageUrl) {
    const model = EDIT_MODEL();
    const img = await callFal(model, {
      prompt: `${prompt} Keep the product itself exactly as in the reference photo: same shape, metal color, stones and proportions.${guard}`,
      image_url: referenceImageUrl,
      aspect_ratio: KONTEXT_ASPECT[aspect],
      num_images: 1,
      output_format: "jpeg",
    });
    return { ...img, model };
  }
  const model = T2I_MODEL();
  const img = await callFal(model, {
    prompt: prompt + guard,
    image_size: SIZES[aspect],
    num_images: 1,
    enable_safety_checker: true,
  });
  return { ...img, model };
}
