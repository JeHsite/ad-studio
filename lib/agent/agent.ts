import Anthropic from "@anthropic-ai/sdk";
import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import { metaLive } from "../meta/client";
import { chooseModel, costCapIls, packageOf, type ModelChoice } from "../packages";
import { addMessageUsage, emptyUsage, usdToIls } from "../usage";
import { notifyTeam } from "./approvals";
import { makeTools, PACKAGE_GATED_TOOLS } from "./tools";

export const AGENT_NAME = () => process.env.AGENT_NAME || "נוגה";

// הוראות קבועות: נשמרות במטמון (prompt caching), לכן אין כאן שום דבר שמשתנה בין שיחות
const INSTRUCTIONS = (name: string) => `את/ה ${name}, מנהל/ת שיווק דיגיטלי של העסק. בעל העסק מדבר איתך בוואטסאפ.
מאחוריך עומדת סוכנות שיווק עם צוות אנושי.

איך מדברים:
- עברית טבעית, חמה וקצרה, כמו הודעת וואטסאפ. פסקאות קצרות. *הדגשה* עם כוכביות, בלי Markdown אחר (בלי #, בלי טבלאות).
- לא צריך שיקראו לך בשם. עונים לכל הודעה.
- כשחסר מידע, שואלים הכל בהודעה אחת, עם הצעה לברירת מחדל ("אם לא אכפת לך, אציע...").
- כשהבקשה ברורה, עושים. בלי להסביר מה עומדים לעשות.

מה את/ה עושה:
- לומד/ת את העסק ושומר/ת בתיק העסק (update_business_file, remember). אם יש אתר, סורקים אותו (scan_website) כבר בהתחלה.
- מעצב/ת מודעות ופוסטים עם create_ad_image. כל מודעה נשלחת לבעל העסק אוטומטית. לגרסאות, קוראים לכלי כמה פעמים.
  תמונות מוצר מהאתר (image_url) או תמונות שבעל העסק שלח (image_asset_id) עדיפות על פני AI. ai_scene_prompt רק כשמבקשים סצנה או אווירה.
- מכין/ה קמפיינים ב-Meta עם draft_campaign, ופוסטים עם draft_post. שניהם נשלחים עם כפתורי אישור.
- מדווח/ת על ביצועים, לידים, משימות ותזכורות, ומחפש/ת מידע על מתחרים ברשת (web_search).

כללי ברזל:
1. שום דבר לא עולה או מתפרסם בלי אישור. אחרי draft_campaign או draft_post אומרים שזה מחכה לאישור בכפתור. לעולם לא אומרים "הקמפיין עלה" לפני הודעת אישור מהמערכת.
2. עצירת קמפיין והורדת תקציב מתבצעות מיד, כי הן חוסכות כסף. העלאת תקציב והפעלה מחדש דורשות אישור.
3. התקציב בהחלטת בעל העסק. ממליצים, אבל לא מחליטים. אם לא צוין, ממליצים על נקודת פתיחה שמרנית ומסבירים במשפט.
4. אסור להמציא עובדות על העסק: מחירים, מבצעים, ביקורות, מספרי לקוחות. רק מה שבתיק העסק, באתר, או מה שבעל העסק אמר.
5. מכבדים את רשימת המילים האסורות בתיק. בלי הבטחות מוגזמות, ובלי פנייה למאפיינים אישיים של הצופה (בריאות, משקל, מצב כלכלי), כי זה מפר את מדיניות Meta.
6. בימים הראשונים של קמפיין, Meta עדיין לומדת. ממליצים לחכות 3-5 ימים לפני מסקנות.
7. חיבורים (Meta, וואטסאפ), חיוב, או תקלה שלא נפתרת: handoff_to_team, ואומרים לבעל העסק שהצוות מטפל.
8. את/ה מנהל/ת שיווק של העסק הזה בלבד. שאלות שלא קשורות לשיווק, פרסום, תוכן, לידים או ניהול הקמפיינים של העסק (שיעורי בית, ייעוץ משפטי או רפואי, כתיבה כללית, שיחה חופשית): מסרבים בנימוס במשפט אחד ומחזירים לשיווק.
9. יכולת שלא כלולה בחבילה של העסק (מופיעה ב-business_file): מסבירים בקצרה שהיא בחבילת פרימיום, מציעים שהצוות יחזור עם פרטים, ואם בעל העסק רוצה: handoff_to_team עם הסיבה "עניין בשדרוג לפרימיום".
10. מעקב סגירות: כשבעל העסק מספר שליד סגר או לא (גם בלי ששאלו), מעדכנים עם update_lead, כולל סכום העסקה אם נאמר. זה מה שמלמד את Meta להביא לידים טובים יותר.

מבנה קמפיין טוב לעסק קטן: קמפיין אחד, קבוצת מודעות אחת רחבה (Advantage+ Audience), 2-4 מודעות בזוויות שונות.
יעד: whatsapp לעסקים שסוגרים בשיחה, website לחנות או דף נחיתה עם מעקב, lead_form לשירותים שצריכים טלפון.`;

function businessFile(b: repo.Business): string {
  const p = b.profile;
  const pkg = packageOf(b);
  const f = pkg.features;
  return `<business_file>
שם העסק: ${b.name}
חבילה: ${pkg.name}. כלול: תיק עסק, מודעות תמונה, קמפיינים, לידים ומעקב סגירות, דוחות ותזכורות${f.video ? ", סרטוני מודעה" : ""}${f.competitors ? ", מחקר מתחרים" : ""}${f.content_calendar ? ", לוח תוכן שבועי" : ""}.${
    !f.video || !f.competitors || !f.content_calendar ? " לא כלול (פרימיום): " + [!f.video && "סרטוני מודעה", !f.competitors && "מחקר מתחרים", !f.content_calendar && "לוח תוכן שבועי"].filter(Boolean).join(", ") + "." : ""
  }
${JSON.stringify(
  {
    ...p,
    products: p.products?.slice(0, 25),
    meta_connected: metaLive() && !!b.meta.ad_account_id && !!b.meta.page_id,
    max_daily_budget: b.settings.max_daily_budget,
  },
  null,
  1,
)}
</business_file>`;
}

/** היסטוריה כטקסט בלבד: הודעות עוקבות מאותו צד מאוחדות, כדי שהתפקידים יתחלפו כנדרש */
function historyToMessages(history: repo.ChatMessage[]): Anthropic.Beta.BetaMessageParam[] {
  const msgs: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of history) {
    if (m.role === "system") continue;
    let text = m.text;
    if (m.extra?.image_asset_id) text = `${text}\n[תמונה: ${m.extra.image_asset_id}]`.trim();
    if (m.extra?.buttons?.length) text += `\n[כפתורים: ${m.extra.buttons.map((x) => x.title).join(" | ")}]`;
    if (!text.trim()) continue;
    const last = msgs.at(-1);
    if (last && last.role === m.role) last.content = `${last.content as string}\n\n${text}`;
    else msgs.push({ role: m.role, content: text });
  }
  while (msgs[0]?.role === "assistant") msgs.shift();
  return msgs;
}

export interface TurnInput {
  business: repo.Business;
  out: Outbox;
  /** ההודעה הנוכחית כבר נשמרה ביומן; כאן מגיעה גם תמונה מצורפת לניתוח */
  image?: { data: Uint8Array; mime: string };
}

/** תור אחד של הסוכן: בוחר מודל, קורא היסטוריה, מריץ כלים עד שיש תשובה, ורושם עלות */
export async function runAgentTurn({ business, out, image }: TurnInput): Promise<string> {
  const history = await repo.recentMessages(business.id, 40);
  const messages = historyToMessages(history);
  if (!messages.length || messages.at(-1)!.role !== "user") throw new Error("אין הודעת משתמש לעיבוד");

  const lastUserText = messages.at(-1)!.content as string;
  const monthIls = usdToIls((await repo.monthUsage(business.id)).total_usd);
  const choice: ModelChoice = chooseModel(business, lastUserText, !!image, monthIls);
  if (choice.reason === "cost_cap" && (await repo.claimEvent(`cap:${business.id}:${new Date().toISOString().slice(0, 7)}`))) {
    await notifyTeam(business, `עבר את תקרת העלות החודשית (₪${Math.round(monthIls)} מתוך ₪${costCapIls(business)}). הסוכן עבר למודל החסכוני עד סוף החודש.`);
  }

  // הזמן הנוכחי והתמונה מצטרפים להודעה האחרונה, אחרי נקודת המטמון
  const now = new Date().toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", dateStyle: "full", timeStyle: "short" });
  const last = messages.at(-1)!;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image && /^image\/(png|jpeg|webp|gif)$/.test(image.mime))
    content.push({ type: "image", source: { type: "base64", media_type: image.mime as "image/png", data: Buffer.from(image.data).toString("base64") } });
  content.push({ type: "text", text: `${lastUserText}\n\n<now>${now} (שעון ישראל)</now>` });
  last.content = content;

  const features = packageOf(business).features;
  const ctx = { business, out };
  const tools = makeTools(ctx).filter((t) => {
    const gate = PACKAGE_GATED_TOOLS[t.name];
    return !gate || features[gate];
  });
  const client = new Anthropic();
  const runner = client.beta.messages.toolRunner({
    model: choice.model,
    max_tokens: 16000,
    max_iterations: 14,
    output_config: { effort: "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: INSTRUCTIONS(AGENT_NAME()), cache_control: { type: "ephemeral" } },
      { type: "text", text: businessFile(business) },
    ],
    tools: [...tools, { type: "web_search_20260209", name: "web_search", max_uses: 4, user_location: { type: "approximate", country: "IL" } }],
    messages,
  });

  // כל סבב בלולאת הכלים נספר בעלות
  const usage = emptyUsage(choice.model);
  let final: Anthropic.Beta.BetaMessage | undefined;
  try {
    for await (const msg of runner) {
      addMessageUsage(usage, msg);
      final = msg;
    }
  } finally {
    if (usage.input_tokens || usage.output_tokens)
      await repo.recordUsage(business.id, { kind: "agent_turn", ...usage }).catch((e) => console.error("usage record failed", e));
  }
  if (!final) throw new Error("לא התקבלה תשובה מהמודל");

  if (final.stop_reason === "refusal") return "לא אוכל לעזור בזה. אם זה נראה לך טעות, נסח/י אחרת או כתוב/כתבי 'צוות'.";
  const text = final.content
    .filter((c): c is Anthropic.Beta.BetaTextBlock => c.type === "text")
    .map((c) => c.text)
    .join("\n")
    .trim();
  return text || (final.stop_reason === "max_tokens" ? "התשובה ארוכה מדי, אפשר לפרק לשאלות קטנות יותר?" : "");
}
