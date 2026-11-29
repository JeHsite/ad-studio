import { z } from "zod";

// ---------- סכמת הפלט: כל מה שהכלי מציג נבנה מהמבנה הזה ----------

const Why = z.string().describe("הסבר קצר בעברית למתחיל: למה ההחלטה הזו נכונה לעסק הזה");

export const StrategySchema = z.object({
  business: z.object({
    name: z.string(),
    one_liner: z.string().describe("משפט אחד: מה העסק מוכר ולמי"),
    type: z.enum(["local_service", "ecommerce", "lead_gen", "other"]),
    offer: z.string().describe("ההצעה הקיימת באתר (משלוח, מחיר, מתנה). אם אין, כתוב 'אין הצעה ברורה באתר'"),
    suggested_offer: z.string().describe("הצעה מומלצת לקמפיין, מסומנת כהמלצה שצריך לאשר עם הלקוח"),
    price_positioning: z.string(),
    usps: z.array(z.string()).describe("3-5 יתרונות ייחודיים שמופיעים באתר בפועל"),
    tone: z.string().describe("טון המותג ואיך לכתוב לו"),
    gaps: z.array(z.string()).describe("חוסרים באתר שפוגעים בהמרות (אמון, ביקורות, הצעה, מעקב)"),
  }),
  audiences: z
    .array(
      z.object({
        name: z.string(),
        who: z.string(),
        pains: z.array(z.string()),
        desires: z.array(z.string()),
        meta_targeting_hint: z.string().describe("איך לגשת אליהם ב-Meta (ברירת מחדל: קהל רחב ונותנים לקריאייטיב לטרגט)"),
      }),
    )
    .describe("3 קהלים"),
  angles: z
    .array(
      z.object({
        id: z.string().describe("מזהה קצר באנגלית, למשל gift"),
        name: z.string(),
        idea: z.string(),
        hook: z.string().describe("משפט פתיחה שעוצר גלילה"),
        audience: z.string().describe("לאיזה קהל מהרשימה"),
        why: Why,
      }),
    )
    .describe("4 זוויות שיווקיות שונות באמת זו מזו"),
  meta: z.object({
    objective: z.string().describe("מטרת קמפיין ב-Meta Ads Manager, בשם שמופיע במערכת (Sales / Leads / Engagement)"),
    conversion_event: z.string(),
    structure: z.string().describe("מבנה קמפיין / קבוצות מודעות / מודעות"),
    daily_budget_ils: z.object({ min: z.number(), max: z.number() }),
    targeting: z.string(),
    why: Why,
    ads: z
      .array(
        z.object({
          angle_id: z.string(),
          primary_text: z.string().describe("טקסט ראשי, 2-5 שורות, עם שבירות שורה"),
          headline: z.string().describe("עד 40 תווים"),
          description: z.string().describe("עד 30 תווים"),
          cta_button: z.string().describe("שם כפתור ב-Meta, למשל Shop now / Send message"),
          visual: z.string().describe("מה רואים בתמונה או בווידאו"),
        }),
      )
      .describe("מודעה אחת לכל זווית"),
  }),
  google: z.object({
    campaign_type: z.string().describe("Search / Performance Max / Shopping"),
    why: Why,
    daily_budget_ils: z.object({ min: z.number(), max: z.number() }),
    keywords: z.array(z.object({ text: z.string(), match: z.enum(["exact", "phrase", "broad"]) })).describe("12-20 מילות מפתח"),
    negative_keywords: z.array(z.string()),
    headlines: z.array(z.string()).describe("15 כותרות למודעה רספונסיבית, כל אחת עד 30 תווים כולל רווחים"),
    descriptions: z.array(z.string()).describe("4 תיאורים, כל אחד עד 90 תווים כולל רווחים"),
    sitelinks: z.array(z.object({ text: z.string().describe("עד 25 תווים"), url_hint: z.string() })),
  }),
  tiktok: z.object({
    fit: z.string().describe("האם TikTok מתאים לעסק הזה עכשיו, ולמה"),
    hooks: z.array(z.string()).describe("8 הוקים לשנייה הראשונה"),
    scripts: z
      .array(
        z.object({
          angle_id: z.string(),
          title: z.string(),
          duration_sec: z.number(),
          scenes: z.array(
            z.object({ time: z.string(), visual: z.string(), on_screen_text: z.string(), voiceover: z.string() }),
          ),
          shooting_tip: z.string(),
        }),
      )
      .describe("2 תסריטים לסרטון 15-30 שניות שאפשר לצלם בטלפון"),
  }),
  tracking: z.object({
    summary: z.string(),
    steps: z.array(z.string()).describe("צעדים מעשיים, לפי סדר, לפלטפורמה של האתר"),
  }),
  creatives: z
    .array(
      z.object({
        angle_id: z.string(),
        product_name: z.string().describe("שם מוצר מהרשימה בדיוק כפי שהוא, או ריק אם הקריאייטיב לא על מוצר"),
        concept: z.string(),
        image_mode: z.enum(["product_scene", "background_only"]).describe(
          "product_scene: מצלמים מחדש את המוצר האמיתי בסצנה. background_only: רקע אווירה בלי מוצר",
        ),
        image_prompt_en: z
          .string()
          .describe(
            "Prompt in English for the image model. Photographic, specific lighting and setting. Never ask for text, letters, logos or words in the image. For product_scene, describe placing the product from the reference photo into the scene and say to keep the product unchanged.",
          ),
        overlay: z.object({
          headline: z.string().describe("כותרת על התמונה, עד 6 מילים"),
          subline: z.string().describe("שורת משנה, עד 10 מילים"),
          cta: z.string().describe("טקסט כפתור, עד 3 מילים"),
          badge: z.string().describe("תווית קטנה, למשל 'משלוח חינם מעל 500 ₪', או ריק"),
        }),
      }),
    )
    .describe("6 קריאייטיבים"),
  first_week: z.array(z.string()).describe("מה עושים ביום 1, 3, 7: צעדים קונקרטיים"),
  lessons: z.array(z.string()).describe("4-6 תובנות לימודיות למתחיל שנלמדות מהמקרה הזה"),
});

export type Strategy = z.infer<typeof StrategySchema>;
