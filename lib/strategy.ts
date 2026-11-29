import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { Brief, SiteAnalysis } from "./types";

export { StrategySchema, type Strategy } from "./schema";
import { StrategySchema, type Strategy } from "./schema";

// ---------- הפרומפט ----------

const SYSTEM = `אתה מנהל קמפיינים ממומנים בכיר בשוק הישראלי, וגם מורה. אתה עובד עם משווק בתחילת דרכו שמקים סוכנות.
כל הפלט בעברית, חוץ מ-image_prompt_en.

עקרונות:
- עבוד רק מהעובדות שבנתוני האתר. אל תמציא מבצעים, ביקורות, מספרי לקוחות או מחירים. הצעה שאינה באתר מופיעה רק ב-suggested_offer, ומסומנת כהמלצה לאישור הלקוח.
- כתוב כמו קופירייטר ישראלי: קצר, חם, ספציפי, בלי קלישאות ("איכות ללא פשרות", "הכי טוב בשוק"). פנייה לקהל לפי טון המותג.
- התאם לחוקי הפרסום: אסור לרמוז על מאפיינים אישיים של הצופה (בריאות, משקל, מצב כלכלי). בלי הבטחות מוגזמות.
- Google: לספור תווים. כותרת עד 30 תווים, תיאור עד 90, כולל רווחים. אל תחרוג.
- תקציבים: נקודת פתיחה שמרנית לעסק קטן, בשקלים ליום.
- אם אין פיקסל או תג באתר, זה החסם הראשון: הצעד הראשון ב-tracking וב-first_week הוא להתקין ולבדוק אותו. אם ההזמנה נשלחת בוואטסאפ, האירוע להמרה הוא לחיצה על שליחת ההזמנה / פתיחת וואטסאפ, וצריך להסביר איך למדוד אותו.
- שדות why ו-lessons הם לימוד: הסבר את ההיגיון כמו למתלמד, במשפט או שניים, בלי ז'רגון לא מוסבר.
- creatives: שלב את המוצרים האמיתיים (product_scene) עם 1-2 קריאייטיבים של אווירה. התמונה עצמה בלי טקסט, הטקסט מתווסף מעליה בעיצוב.`;

function siteForPrompt(site: SiteAnalysis) {
  return {
    url: site.url,
    siteName: site.siteName,
    title: site.title,
    description: site.description,
    platform: site.platform,
    tracking_found: site.tracking,
    contact: site.contact,
    headings: site.headings,
    categories: site.categories,
    priceRange: site.priceRange,
    products: site.products.slice(0, 20).map((p) => ({ name: p.name, price: p.price, description: p.description })),
    page_text: site.text,
  };
}

export async function generateStrategy(site: SiteAnalysis, brief: Brief): Promise<Strategy> {
  const client = new Anthropic();

  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    // medium = ברירת המחדל של המודל; מספיק למשימה ושומר על זמן תגובה סביר
    output_config: { effort: "medium", format: betaZodOutputFormat(StrategySchema) },
    // אם מסווג בטיחות מסרב בטעות, הבקשה רצה מחדש על מודל חלופי באותה קריאה
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `נתוני האתר (נסרקו אוטומטית):
<site>
${JSON.stringify(siteForPrompt(site), null, 1)}
</site>

תדריך מהמשווק:
<brief>
מטרה: ${brief.goal || "לא צוין: הסק מהאתר"}
תקציב חודשי: ${brief.monthlyBudget || "לא צוין"}
אזור: ${brief.location || "לא צוין"}
הערות: ${brief.notes || "אין"}
</brief>

בנה אסטרטגיית קמפיין מלאה ל-Meta, Google ו-TikTok לפי הסכמה.`,
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new Error("המודל סירב לבקשה. נסה לנסח את ההערות אחרת.");
  if (response.stop_reason === "max_tokens") throw new Error("התשובה נחתכה באמצע. נסה שוב.");
  if (!response.parsed_output) throw new Error("לא התקבל פלט תקין מהמודל");
  return response.parsed_output;
}
