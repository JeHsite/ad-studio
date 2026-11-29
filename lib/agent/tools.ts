import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import { campaignInsights, searchCity, setCampaignStatus, type CampaignDraft } from "../meta/ads";
import { metaLive } from "../meta/client";
import { formatLead } from "../meta/leads";
import { analyzeSite } from "../scrape";
import { approvalButtons, describeAction, notifyTeam } from "./approvals";
import { buildAd, buildReel } from "./creative";
import { setLeadStatus } from "./leads";
import { searchAdLibrary } from "../meta/adlibrary";

/** כלים שזמינים רק בחבילה שכוללת את היכולת */
export const PACKAGE_GATED_TOOLS: Record<string, "video" | "competitors" | "content_calendar"> = {
  create_video_ad: "video",
  competitor_research: "competitors",
  plan_content_week: "content_calendar",
};

export interface ToolContext {
  business: repo.Business;
  out: Outbox;
}

const json = (v: unknown) => JSON.stringify(v, null, 1);

/** בודק מילים אסורות מתיק העסק לפני שמשהו יוצא החוצה */
function forbiddenHits(business: repo.Business, ...texts: (string | undefined)[]): string[] {
  const words = business.profile.forbidden ?? [];
  const all = texts.filter(Boolean).join(" ");
  return words.filter((w) => w && all.includes(w));
}

export function makeTools(ctx: ToolContext) {
  const b = () => ctx.business;
  const refresh = async () => {
    ctx.business = (await repo.getBusiness(ctx.business.id))!;
  };

  return [
    // ---------- תיק העסק ----------
    betaZodTool({
      name: "update_business_file",
      description:
        "שומר פרטים בתיק העסק. קרא לזה בכל פעם שבעל העסק מספר משהו יציב על העסק: מה מוכרים, למי, אזור, טון, הצעות, מילים אסורות, קישורים, צבע מותג. שדות שלא נשלחים לא משתנים.",
      inputSchema: z.object({
        what_we_sell: z.string().optional(),
        audience: z.string().optional(),
        area: z.string().optional(),
        tone: z.string().optional(),
        offers: z.string().optional(),
        forbidden: z.array(z.string()).optional().describe("רשימה מלאה של מילים והבטחות אסורות (מחליפה את הקודמת)"),
        links: z
          .object({ website: z.string().optional(), landing: z.string().optional(), facebook: z.string().optional(), instagram: z.string().optional(), whatsapp: z.string().optional() })
          .optional(),
        brand_color: z.string().optional().describe("hex, למשל #1f3a33"),
      }),
      run: async (input) => {
        const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
        if (patch.links) patch.links = { ...(b().profile.links ?? {}), ...(patch.links as object) };
        await repo.updateProfile(b().id, patch);
        await refresh();
        return "נשמר בתיק העסק";
      },
    }),

    betaZodTool({
      name: "remember",
      description: 'שומר הערה חופשית לזיכרון ארוך טווח ("תזכור את זה", החלטות, העדפות).',
      inputSchema: z.object({ note: z.string() }),
      run: async ({ note }) => {
        await repo.addNote(b().id, note);
        await refresh();
        return "נשמר בזיכרון";
      },
    }),

    betaZodTool({
      name: "scan_website",
      description: "סורק את אתר העסק: מוצרים עם מחירים ותמונות, ערוצי קשר, צבע מותג, ובדיקת פיקסלים. שומר את הממצאים בתיק העסק ומחזיר סיכום.",
      inputSchema: z.object({ url: z.string() }),
      run: async ({ url }) => {
        const s = await analyzeSite(url);
        await repo.updateProfile(b().id, {
          products: s.products.slice(0, 30).map((p) => ({ name: p.name, price: p.price, url: p.url, image: p.images[0] })),
          links: { ...(b().profile.links ?? {}), website: s.url, instagram: s.contact.instagram, facebook: s.contact.facebook, whatsapp: s.contact.whatsapp?.split("?")[0] },
          ...(s.themeColor && !b().profile.brand_color ? { brand_color: s.themeColor } : {}),
          website_scan_at: new Date().toISOString(),
        });
        await refresh();
        return json({
          site: s.siteName,
          description: s.description,
          platform: s.platform,
          tracking: s.tracking,
          products: s.products.slice(0, 15).map((p) => ({ name: p.name, price: p.price, image: p.images[0] })),
          price_range: s.priceRange,
          headings: s.headings.slice(0, 12),
          text_excerpt: s.text.slice(0, 3000),
        });
      },
    }),

    betaZodTool({
      name: "fetch_page",
      description: "קורא דף אינטרנט (דף נחיתה, מתחרה) ומחזיר כותרות וטקסט, כדי לתת משוב או ללמוד ממנו.",
      inputSchema: z.object({ url: z.string() }),
      run: async ({ url }) => {
        const s = await analyzeSite(url);
        return json({ title: s.title, description: s.description, headings: s.headings, tracking: s.tracking, text: s.text.slice(0, 6000) });
      },
    }),

    betaZodTool({
      name: "list_assets",
      description: "מציג את התמונות השמורות בתיק העסק (לוגו, תמונות שבעל העסק שלח, מודעות שנוצרו).",
      inputSchema: z.object({ kind: z.enum(["logo", "photo", "upload", "ad"]).optional() }),
      run: async ({ kind }) => json(await repo.listAssets(b().id, kind)),
    }),

    betaZodTool({
      name: "mark_asset",
      description: "מסמן תמונה ששמורה בתיק כלוגו או כתמונת מוצר/עסק.",
      inputSchema: z.object({ asset_id: z.string(), kind: z.enum(["logo", "photo"]) }),
      run: async ({ asset_id, kind }) => {
        await repo.setAssetKind(asset_id, kind);
        if (kind === "logo") await repo.updateProfile(b().id, { logo_asset_id: asset_id });
        await refresh();
        return "סומן";
      },
    }),

    // ---------- קריאייטיב ----------
    betaZodTool({
      name: "create_ad_image",
      description:
        "מעצב מודעה עם טקסט עברי חד ושולח אותה לבעל העסק. תמונת בסיס: image_asset_id (תמונה שנשלחה) או image_url (תמונת מוצר מהאתר). ai_scene_prompt (באנגלית, בלי טקסט בתמונה) מייצר סצנה חדשה עם המוצר כרפרנס. לגרסאות שונות קרא כמה פעמים.",
      inputSchema: z.object({
        headline: z.string().describe("עד 6 מילים"),
        subline: z.string().optional(),
        cta: z.string().optional().describe("טקסט כפתור, עד 3 מילים"),
        badge: z.string().optional().describe("תווית קטנה, למשל מחיר או משלוח חינם"),
        aspect: z.enum(["9:16", "4:5", "1:1"]).describe("9:16 לסטורי ורילס, 4:5 לפיד, 1:1 לריבוע"),
        template: z.enum(["gradient", "card", "minimal"]),
        font: z.enum(["Heebo", "Frank Ruhl Libre"]).optional().describe("Frank Ruhl Libre לסגנון יוקרתי/אלגנטי"),
        image_asset_id: z.string().optional(),
        image_url: z.string().optional(),
        ai_scene_prompt: z.string().optional(),
        caption: z.string().optional().describe("הודעה קצרה שתישלח עם התמונה"),
      }),
      run: async (input) => {
        const hits = forbiddenHits(b(), input.headline, input.subline, input.badge);
        if (hits.length) return `לא נוצר: המודעה מכילה מילים אסורות מתיק העסק: ${hits.join(", ")}`;
        const { assetId, usedAi } = await buildAd(b(), input);
        await ctx.out.image(assetId, input.caption);
        return json({ asset_id: assetId, sent_to_owner: true, used_ai: usedAi });
      },
    }),

    // ---------- קמפיינים ----------
    betaZodTool({
      name: "search_city",
      description: "מוצא מזהה עיר לטירגוט גאוגרפי ב-Meta (לשימוש ב-geo.cities של draft_campaign).",
      inputSchema: z.object({ name: z.string() }),
      run: async ({ name }) => json(await searchCity(name)),
    }),

    betaZodTool({
      name: "draft_campaign",
      description:
        "מכין טיוטת קמפיין ב-Meta ושולח לבעל העסק לאישור עם כפתורים. שום דבר לא עולה לפני שהוא לוחץ 'אשר הפעלה'. חובה להכין קודם את המודעות עם create_ad_image ולהעביר את מזהי הנכסים.",
      inputSchema: z.object({
        name: z.string(),
        destination: z.enum(["website", "whatsapp", "lead_form"]),
        daily_budget_ils: z.number().positive(),
        countries: z.array(z.string()).optional(),
        cities: z.array(z.object({ key: z.string(), radius_km: z.number().optional() })).optional(),
        age_min: z.number().int().min(18).max(65),
        age_max: z.number().int().min(18).max(65),
        genders: z.array(z.enum(["male", "female"])).optional(),
        link: z.string().optional(),
        primary_text: z.string(),
        headline: z.string(),
        description: z.string().optional(),
        cta: z.string().describe("SHOP_NOW / LEARN_MORE / SIGN_UP / CONTACT_US / BOOK_TRAVEL"),
        image_asset_ids: z.array(z.string()).min(1).describe("מזהי מודעות: תמונות מ-create_ad_image ו/או סרטונים מ-create_video_ad. מודעה לכל נכס"),
        privacy_url: z.string().optional(),
      }),
      run: async (input) => {
        const max = b().settings.max_daily_budget;
        if (max && input.daily_budget_ils > max) return `התקציב חורג מהתקרה שהוגדרה לעסק (${max} ₪ ליום). שאל את בעל העסק או הצע תקציב נמוך יותר.`;
        if (input.destination === "website" && !input.link) return "חסר link לקמפיין לאתר";
        if (input.destination === "lead_form" && !input.privacy_url) return "טופס לידים מחייב privacy_url (מדיניות פרטיות באתר)";
        const hits = forbiddenHits(b(), input.primary_text, input.headline, input.description);
        if (hits.length) return `לא נוצר: מילים אסורות מתיק העסק: ${hits.join(", ")}`;
        for (const id of input.image_asset_ids) {
          const a = await repo.getAsset(id);
          if (!a || a.business_id !== b().id) return `התמונה ${id} לא נמצאה`;
        }
        const draft: CampaignDraft = {
          name: input.name,
          destination: input.destination,
          daily_budget_ils: input.daily_budget_ils,
          geo: { countries: input.countries, cities: input.cities },
          age_min: input.age_min,
          age_max: input.age_max,
          genders: input.genders,
          link: input.link,
          primary_text: input.primary_text,
          headline: input.headline,
          description: input.description,
          cta: input.cta,
          image_asset_ids: input.image_asset_ids,
          privacy_url: input.privacy_url,
        };
        const action = await repo.createPending(b().id, "campaign_launch", draft as unknown as Record<string, unknown>);
        const connected = metaLive() && b().meta.ad_account_id && b().meta.page_id;
        const note = connected ? "" : "\n\n🧪 (חשבון המודעות עוד לא מחובר: אישור יריץ הדגמה בלבד)";
        const first = await repo.getAsset(input.image_asset_ids[0]);
        const headerId = first?.mime.startsWith("video/") ? (first.meta.poster_asset_id as string | undefined) : input.image_asset_ids[0];
        await ctx.out.buttons(`הקמפיין מוכן לאישור:\n\n${describeAction(action)}${note}`, approvalButtons(action.id), headerId);
        return json({ action_id: action.id, status: "waiting_for_owner_approval" });
      },
    }),

    betaZodTool({
      name: "list_campaigns",
      description: "רשימת הקמפיינים של העסק עם סטטוס ותקציב.",
      inputSchema: z.object({}),
      run: async () => json(await repo.listCampaigns(b().id)),
    }),

    betaZodTool({
      name: "campaign_report",
      description: "נתוני ביצועים מ-Meta לקמפיין (הוצאה, חשיפות, קליקים, תוצאות ועלות לתוצאה).",
      inputSchema: z.object({ campaign_id: z.string(), period: z.enum(["today", "yesterday", "last_7d", "last_30d"]) }),
      run: async ({ campaign_id, period }) => {
        const c = await repo.getCampaign(campaign_id);
        if (!c || c.business_id !== b().id) return "קמפיין לא נמצא";
        const stats = await campaignInsights(c.meta_campaign_id ?? "demo_", period);
        const days = { today: 1, yesterday: 2, last_7d: 7, last_30d: 30 }[period];
        const deals = await repo.leadStats(b().id, new Date(Date.now() - days * 86400000).toISOString());
        return json({
          name: c.name,
          status: c.status,
          daily_budget: c.daily_budget,
          ...stats,
          leads_in_period: deals.total,
          deals_won: deals.won,
          revenue_ils: deals.revenue,
          cost_per_deal_ils: deals.won && stats.spend ? Math.round(stats.spend / deals.won) : null,
          roas: stats.spend && deals.revenue ? Math.round((deals.revenue / stats.spend) * 100) / 100 : null,
        });
      },
    }),

    betaZodTool({
      name: "pause_campaign",
      description: "עוצר קמפיין מיד. עצירה לא דורשת אישור, כי היא רק חוסכת כסף.",
      inputSchema: z.object({ campaign_id: z.string() }),
      run: async ({ campaign_id }) => {
        const c = await repo.getCampaign(campaign_id);
        if (!c || c.business_id !== b().id) return "קמפיין לא נמצא";
        await setCampaignStatus(c.meta_campaign_id ?? "demo_", "PAUSED");
        await repo.updateCampaign(c.id, { status: "paused" });
        return `הקמפיין "${c.name}" נעצר`;
      },
    }),

    betaZodTool({
      name: "resume_campaign_request",
      description: "מבקש מבעל העסק אישור להפעיל מחדש קמפיין שנעצר.",
      inputSchema: z.object({ campaign_id: z.string() }),
      run: async ({ campaign_id }) => {
        const c = await repo.getCampaign(campaign_id);
        if (!c || c.business_id !== b().id) return "קמפיין לא נמצא";
        const action = await repo.createPending(b().id, "budget_change", { campaign_id: c.id, campaign_name: c.name, from: c.daily_budget, to: c.daily_budget, resume: true });
        await ctx.out.buttons(`להפעיל מחדש את "${c.name}" ב-${c.daily_budget} ₪ ליום?`, approvalButtons(action.id, "▶️ הפעל"));
        return "נשלח לאישור";
      },
    }),

    betaZodTool({
      name: "change_budget",
      description: "משנה תקציב יומי. הורדה מתבצעת מיד; העלאה נשלחת לאישור בעל העסק.",
      inputSchema: z.object({ campaign_id: z.string(), daily_budget_ils: z.number().positive() }),
      run: async ({ campaign_id, daily_budget_ils }) => {
        const c = await repo.getCampaign(campaign_id);
        if (!c || c.business_id !== b().id) return "קמפיין לא נמצא";
        const max = b().settings.max_daily_budget;
        if (max && daily_budget_ils > max) return `חורג מהתקרה שהוגדרה (${max} ₪ ליום)`;
        if (daily_budget_ils <= c.daily_budget) {
          const { setCampaignBudget } = await import("../meta/ads");
          await setCampaignBudget(c.meta_campaign_id ?? "demo_", daily_budget_ils);
          await repo.updateCampaign(c.id, { daily_budget: daily_budget_ils });
          return `התקציב הורד ל-${daily_budget_ils} ₪ ליום`;
        }
        const action = await repo.createPending(b().id, "budget_change", { campaign_id: c.id, campaign_name: c.name, from: c.daily_budget, to: daily_budget_ils });
        await ctx.out.buttons(describeAction(action), approvalButtons(action.id, "✅ אשר"));
        return json({ action_id: action.id, status: "waiting_for_owner_approval" });
      },
    }),

    // ---------- פוסטים ----------
    betaZodTool({
      name: "draft_post",
      description: "מכין פוסט לפייסבוק ו/או אינסטגרם ושולח לאישור. מתפרסם רק אחרי לחיצה על אישור.",
      inputSchema: z.object({
        text: z.string(),
        image_asset_id: z.string().optional(),
        platforms: z.array(z.enum(["facebook", "instagram"])).min(1),
      }),
      run: async (input) => {
        if (input.platforms.includes("instagram") && !input.image_asset_id) return "פוסט באינסטגרם חייב תמונה";
        const hits = forbiddenHits(b(), input.text);
        if (hits.length) return `לא נוצר: מילים אסורות: ${hits.join(", ")}`;
        const action = await repo.createPending(b().id, "post_publish", input);
        await ctx.out.buttons(describeAction(action), approvalButtons(action.id, "✅ פרסם"), input.image_asset_id);
        return json({ action_id: action.id, status: "waiting_for_owner_approval" });
      },
    }),

    // ---------- לידים ----------
    betaZodTool({
      name: "list_leads",
      description: "לידים שנכנסו מהקמפיינים.",
      inputSchema: z.object({ days: z.number().int().min(1).max(90) }),
      run: async ({ days }) => {
        const leads = await repo.listLeads(b().id, new Date(Date.now() - days * 86400000).toISOString());
        const he = { new: "חדש", open: "בטיפול", won: "סגר", lost: "לא סגר" };
        return leads.length
          ? leads.map((l) => `${l.id} · ${l.created_at.slice(0, 16).replace("T", " ")} · ${he[l.status]}${l.deal_value ? ` · ${l.deal_value} ₪` : ""}\n${formatLead(l.data)}`).join("\n\n")
          : "אין לידים בתקופה הזו";
      },
    }),

    betaZodTool({
      name: "update_lead",
      description: "מעדכן אם ליד סגר עסקה (won), לא סגר (lost) או עדיין בטיפול (open), כולל סכום העסקה. סגירה נשלחת ל-Meta כדי לשפר את איכות הלידים.",
      inputSchema: z.object({ lead_id: z.string(), status: z.enum(["won", "lost", "open"]), deal_value_ils: z.number().nonnegative().optional() }),
      run: async ({ lead_id, status, deal_value_ils }) => {
        const { lead, capi } = await setLeadStatus(b(), lead_id, status, deal_value_ils);
        if (!lead) return "ליד לא נמצא";
        return json({ updated: true, status: lead.status, deal_value: lead.deal_value, sent_to_meta: capi.sent, meta_note: capi.reason });
      },
    }),

    betaZodTool({
      name: "add_lead",
      description: "רושם ליד שהגיע מחוץ לטפסים של Meta (וואטסאפ, טלפון, הודעה בפייסבוק), כדי שייכלל במעקב הסגירות ובדוחות.",
      inputSchema: z.object({
        name: z.string(),
        phone: z.string().optional(),
        source: z.string().describe("מאיפה הגיע: whatsapp / phone / instagram_dm / facebook_dm / referral / other"),
        note: z.string().optional(),
        status: z.enum(["new", "open", "won", "lost"]).optional(),
        deal_value_ils: z.number().nonnegative().optional(),
      }),
      run: async (input) => {
        const lead = await repo.saveLead(b().id, input.source, { full_name: input.name, phone_number: input.phone, note: input.note });
        if (input.status && input.status !== "new") await setLeadStatus(b(), lead.id, input.status, input.deal_value_ils);
        return json({ lead_id: lead.id });
      },
    }),

    betaZodTool({
      name: "create_video_ad",
      description:
        "מייצר סרטון מודעה אנכי (רילס/סטורי/טיקטוק, 8-12 שניות) מתמונות המוצר עם טקסט עברי, ושולח לבעל העסק. סצנה לכל תמונה: הראשונה היא ההוק, האחרונה עם כפתור והצעה. 2-4 סצנות.",
      inputSchema: z.object({
        scenes: z
          .array(z.object({ headline: z.string().describe("עד 6 מילים"), subline: z.string().optional(), image_asset_id: z.string().optional(), image_url: z.string().optional() }))
          .min(2)
          .max(4),
        cta: z.string().describe("טקסט כפתור בסצנה האחרונה, עד 3 מילים"),
        badge: z.string().optional(),
        font: z.enum(["Heebo", "Frank Ruhl Libre"]).optional(),
        caption: z.string().optional(),
      }),
      run: async (input) => {
        const hits = forbiddenHits(b(), ...input.scenes.flatMap((x) => [x.headline, x.subline]), input.badge);
        if (hits.length) return `לא נוצר: מילים אסורות מתיק העסק: ${hits.join(", ")}`;
        const r = await buildReel(b(), input);
        await ctx.out.video(r.videoAssetId, input.caption);
        return json({ asset_id: r.videoAssetId, seconds: r.seconds, sent_to_owner: true, note: "אפשר להשתמש ב-asset_id הזה ב-draft_campaign" });
      },
    }),

    betaZodTool({
      name: "competitor_research",
      description:
        "מחפש מודעות פעילות של מתחרים בספריית המודעות של Meta ומחזיר קישור לצפייה. בישראל ה-API לעיתים לא מחזיר תוצאות, אז השלם גם ב-web_search ובקריאת אתרי המתחרים (fetch_page).",
      inputSchema: z.object({ search_terms: z.string().describe("שם מתחרה או קטגוריה, למשל 'תכשיטי כסף'") }),
      run: async ({ search_terms }) => json(await searchAdLibrary(search_terms)),
    }),

    betaZodTool({
      name: "plan_content_week",
      description:
        "שומר לוח תוכן שבועי (3-7 פוסטים) ושולח לבעל העסק אישור אחד לכל השבוע. קודם מעצבים תמונה לכל פוסט עם create_ad_image (1:1 או 4:5). כל פוסט מאושר מתפרסם בבוקר היום שלו.",
      inputSchema: z.object({
        posts: z
          .array(
            z.object({
              date: z.string().describe("YYYY-MM-DD"),
              text: z.string(),
              image_asset_id: z.string().optional(),
              platforms: z.array(z.enum(["facebook", "instagram"])).min(1),
            }),
          )
          .min(1)
          .max(7),
      }),
      run: async ({ posts }) => {
        for (const p of posts) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return `תאריך לא תקין: ${p.date}`;
          if (p.platforms.includes("instagram") && !p.image_asset_id) return `פוסט ל-${p.date}: באינסטגרם חובה תמונה`;
          const hits = forbiddenHits(b(), p.text);
          if (hits.length) return `פוסט ל-${p.date} מכיל מילים אסורות: ${hits.join(", ")}`;
        }
        const created = [];
        for (const p of posts) created.push(await repo.createScheduledPost(b().id, { scheduled_for: p.date, text: p.text, asset_id: p.image_asset_id, platforms: p.platforms }));
        const days = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
        const summary = created.map((p) => `• יום ${days[new Date(p.scheduled_for + "T12:00:00Z").getUTCDay()]} ${p.scheduled_for.slice(5).split("-").reverse().join("/")}: ${p.text.split("\n")[0].slice(0, 60)}${p.asset_id ? " 🖼️" : ""}`);
        const action = await repo.createPending(b().id, "content_week", { post_ids: created.map((p) => p.id), summary });
        await ctx.out.buttons(describeAction(action), approvalButtons(action.id, "✅ אשר את השבוע"));
        return json({ action_id: action.id, posts: created.length, status: "waiting_for_owner_approval" });
      },
    }),

    // ---------- משימות ותזכורות ----------
    betaZodTool({
      name: "create_reminder",
      description: "יוצר תזכורת או משימה. due_at בפורמט ISO עם אזור זמן ישראל (למשל 2026-12-01T10:00:00+02:00), או בלי זמן למשימה פתוחה.",
      inputSchema: z.object({ text: z.string(), due_at: z.string().optional() }),
      run: async ({ text, due_at }) => {
        if (due_at && Number.isNaN(Date.parse(due_at))) return "זמן לא תקין";
        const t = await repo.createTask(b().id, text, due_at ?? null);
        return json({ task_id: t.id, due_at: t.due_at });
      },
    }),

    betaZodTool({
      name: "list_tasks",
      description: 'משימות ותזכורות פתוחות ("מה פתוח אצלנו?").',
      inputSchema: z.object({}),
      run: async () => json(await repo.listTasks(b().id, "open")),
    }),

    betaZodTool({
      name: "complete_task",
      description: "מסמן משימה כבוצעה.",
      inputSchema: z.object({ task_id: z.string() }),
      run: async ({ task_id }) => ((await repo.setTaskStatus(task_id, b().id, "done")) ? "סומן כבוצע" : "משימה לא נמצאה"),
    }),

    // ---------- צוות ----------
    betaZodTool({
      name: "handoff_to_team",
      description: "מעביר לצוות האנושי של הסוכנות: חיבורים (Meta, וואטסאפ), חיוב, תקלה שלא נפתרת, או כשבעל העסק מבקש לדבר עם אדם.",
      inputSchema: z.object({ reason: z.string() }),
      run: async ({ reason }) => {
        await notifyTeam(b(), reason);
        return "הצוות קיבל הודעה";
      },
    }),
  ];
}
