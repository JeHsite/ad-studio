import { demoId, graph, metaLive } from "./client";

/** טיוטת קמפיין כפי שהסוכן מכין אותה. נשמרת אצלנו עד האישור; רק אז נוצרת ב-Meta */
export interface CampaignDraft {
  name: string;
  /** לאן הפונים מגיעים */
  destination: "website" | "whatsapp" | "lead_form";
  daily_budget_ils: number;
  geo: { countries?: string[]; cities?: { key: string; name?: string; radius_km?: number }[] };
  age_min: number;
  age_max: number;
  genders?: ("male" | "female")[];
  link?: string;              // לאתר / דף נחיתה
  primary_text: string;
  headline: string;
  description?: string;
  cta: string;                // SHOP_NOW, LEARN_MORE, SIGN_UP, WHATSAPP_MESSAGE...
  image_asset_ids: string[];  // מודעה לכל תמונה
  privacy_url?: string;       // חובה לטופס לידים
}

export interface MetaIds {
  ad_account_id: string;
  page_id: string;
  ig_user_id?: string;
  pixel_id?: string;
}

const OBJECTIVE: Record<CampaignDraft["destination"], string> = {
  website: "OUTCOME_TRAFFIC",
  whatsapp: "OUTCOME_ENGAGEMENT",
  lead_form: "OUTCOME_LEADS",
};

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);

/**
 * עם Advantage+ audience, Meta מקבלת age_min בין 18 ל-25 בלבד ו-age_max קבוע 65 (אחרת שגיאה).
 * הטווח שבעל העסק ביקש נשלח כהצעה ב-age_range, ו-Meta מרחיבה ממנו כשזה משתלם.
 */
export function advantageAges(min: number, max: number) {
  const lo = Math.max(18, Math.min(65, Math.round(min || 18)));
  const hi = Math.max(lo, Math.min(65, Math.round(max || 65)));
  return { age_min: Math.min(lo, 25), age_max: 65, age_range: [lo, hi] as [number, number] };
}

/**
 * התקציב נשלח ביחידות של מטבע החשבון. החשבון חייב להיות בשקלים, אחרת 50 ₪ היו הופכים ל-50$.
 */
const currencyCache = new Map<string, string>();
export async function assertIlsAccount(adAccountId: string) {
  const id = act(adAccountId);
  let cur = currencyCache.get(id);
  if (!cur) {
    cur = (await graph<{ currency: string }>(`/${id}`, { params: { fields: "currency" } })).currency;
    currencyCache.set(id, cur);
  }
  if (cur !== "ILS") {
    const { MetaError } = await import("./client");
    throw new MetaError(`ad account currency is ${cur}`, undefined, `חשבון המודעות מוגדר במטבע ${cur} ולא בשקלים. כדי למנוע טעות בתקציב, לא הפעלתי. הצוות יטפל.`);
  }
}

export async function uploadAdImage(ids: MetaIds, png: Uint8Array): Promise<string> {
  if (!metaLive()) return demoId("hash");
  const form = new FormData();
  form.append("filename", new Blob([Buffer.from(png)], { type: "image/png" }), "ad.png");
  const r = await graph<{ images: Record<string, { hash: string }> }>(`/${act(ids.ad_account_id)}/adimages`, { method: "POST", form });
  return Object.values(r.images)[0].hash;
}

/** סרטון למודעה: העלאה לחשבון המודעות, מחזיר video_id */
export async function uploadAdVideo(ids: MetaIds, mp4: Uint8Array, title: string): Promise<string> {
  if (!metaLive()) return demoId("video");
  const form = new FormData();
  form.append("title", title);
  form.append("source", new Blob([Buffer.from(mp4)], { type: "video/mp4" }), "ad.mp4");
  const r = await graph<{ id: string }>(`/${act(ids.ad_account_id)}/advideos`, { method: "POST", form });
  return r.id;
}

export type CreativeMedia = { kind: "image"; hash: string } | { kind: "video"; video_id: string; thumb_hash: string };

async function createLeadForm(ids: MetaIds, draft: CampaignDraft): Promise<string> {
  if (!draft.privacy_url) throw new Error("לטופס לידים חובה קישור למדיניות פרטיות");
  const { pageToken } = await import("./client");
  const r = await graph<{ id: string }>(`/${ids.page_id}/leadgen_forms`, {
    method: "POST",
    token: await pageToken(ids.page_id),
    params: {
      name: `${draft.name} · טופס`,
      locale: "HE_IL",
      questions: [{ type: "FULL_NAME", key: "full_name" }, { type: "PHONE", key: "phone" }],
      privacy_policy: { url: draft.privacy_url, link_text: "מדיניות פרטיות" },
      thank_you_page: draft.link
        ? { title: "תודה!", body: "נחזור אליך בהקדם", button_type: "VIEW_WEBSITE", button_text: "לאתר שלנו", website_url: draft.link }
        : { title: "תודה!", body: "נחזור אליך בהקדם", button_type: "NONE" },
    },
  });
  return r.id;
}

/**
 * יוצר קמפיין מלא (קמפיין → קבוצת מודעות → קריאייטיב → מודעה לכל תמונה) ומפעיל אותו.
 * נקרא רק אחרי אישור מפורש של בעל העסק.
 */
export async function launchCampaign(ids: MetaIds, draft: CampaignDraft, media: CreativeMedia[]) {
  if (!metaLive()) {
    return { demo: true, campaign_id: demoId("campaign"), adset_id: demoId("adset"), ad_ids: media.map(() => demoId("ad")) };
  }
  const account = act(ids.ad_account_id);
  await assertIlsAccount(account);
  const objective = OBJECTIVE[draft.destination];

  // תקציב ברמת הקמפיין (Advantage campaign budget), באגורות
  const campaign = await graph<{ id: string }>(`/${account}/campaigns`, {
    method: "POST",
    params: {
      name: draft.name,
      objective,
      status: "PAUSED",
      special_ad_categories: [],
      daily_budget: Math.round(draft.daily_budget_ils * 100),
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    },
  });

  const targeting: Record<string, unknown> = {
    geo_locations: draft.geo.cities?.length
      ? { cities: draft.geo.cities.map((c) => ({ key: c.key, radius: c.radius_km ?? 15, distance_unit: "kilometer" })) }
      : { countries: draft.geo.countries?.length ? draft.geo.countries : ["IL"] },
    ...advantageAges(draft.age_min, draft.age_max),
    targeting_automation: { advantage_audience: 1 },
  };
  if (draft.genders?.length === 1) targeting.genders = [draft.genders[0] === "male" ? 1 : 2];

  const adsetParams: Record<string, unknown> = {
    name: `${draft.name} · קהל`,
    campaign_id: campaign.id,
    billing_event: "IMPRESSIONS",
    targeting,
    status: "PAUSED",
  };
  if (draft.destination === "whatsapp") Object.assign(adsetParams, { destination_type: "WHATSAPP", optimization_goal: "CONVERSATIONS", promoted_object: { page_id: ids.page_id } });
  else if (draft.destination === "lead_form") Object.assign(adsetParams, { destination_type: "ON_AD", optimization_goal: "LEAD_GENERATION", promoted_object: { page_id: ids.page_id } });
  else Object.assign(adsetParams, { optimization_goal: "LANDING_PAGE_VIEWS", destination_type: "WEBSITE" });
  const adset = await graph<{ id: string }>(`/${account}/adsets`, { method: "POST", params: adsetParams });

  const formId = draft.destination === "lead_form" ? await createLeadForm(ids, draft) : undefined;
  const ad_ids: string[] = [];
  for (const [i, m] of media.entries()) {
    const cta =
      draft.destination === "whatsapp"
        ? { type: "WHATSAPP_MESSAGE", value: { app_destination: "WHATSAPP" } }
        : draft.destination === "lead_form"
          ? { type: draft.cta || "SIGN_UP", value: { lead_gen_form_id: formId } }
          : { type: draft.cta || "LEARN_MORE", value: { link: draft.link } };
    const creative = await graph<{ id: string }>(`/${account}/adcreatives`, {
      method: "POST",
      params: {
        name: `${draft.name} · קריאייטיב ${i + 1}`,
        object_story_spec: {
          page_id: ids.page_id,
          ...(ids.ig_user_id ? { instagram_user_id: ids.ig_user_id } : {}),
          ...(m.kind === "image"
            ? {
                link_data: {
                  image_hash: m.hash,
                  link: draft.destination === "whatsapp" ? "https://api.whatsapp.com/send" : draft.link ?? draft.privacy_url,
                  message: draft.primary_text,
                  name: draft.headline,
                  description: draft.description,
                  call_to_action: cta,
                },
              }
            : {
                video_data: {
                  video_id: m.video_id,
                  image_hash: m.thumb_hash,
                  message: draft.primary_text,
                  title: draft.headline,
                  link_description: draft.description,
                  call_to_action:
                    draft.destination === "whatsapp"
                      ? { ...cta, value: { app_destination: "WHATSAPP", link: "https://api.whatsapp.com/send" } }
                      : cta,
                },
              }),
        },
      },
    });
    const ad = await graph<{ id: string }>(`/${account}/ads`, {
      method: "POST",
      params: { name: `${draft.name} · מודעה ${i + 1}`, adset_id: adset.id, creative: { creative_id: creative.id }, status: "ACTIVE" },
    });
    ad_ids.push(ad.id);
  }

  // הכל נוצר תקין: מדליקים
  await graph(`/${adset.id}`, { method: "POST", params: { status: "ACTIVE" } });
  await graph(`/${campaign.id}`, { method: "POST", params: { status: "ACTIVE" } });
  return { demo: false, campaign_id: campaign.id, adset_id: adset.id, ad_ids };
}

export async function setCampaignStatus(metaCampaignId: string, status: "ACTIVE" | "PAUSED") {
  if (!metaLive() || metaCampaignId.startsWith("demo_")) return { demo: true };
  await graph(`/${metaCampaignId}`, { method: "POST", params: { status } });
  return { demo: false };
}

export async function setCampaignBudget(metaCampaignId: string, dailyIls: number, adAccountId?: string) {
  if (!metaLive() || metaCampaignId.startsWith("demo_")) return { demo: true };
  if (adAccountId) await assertIlsAccount(adAccountId);
  await graph(`/${metaCampaignId}`, { method: "POST", params: { daily_budget: Math.round(dailyIls * 100) } });
  return { demo: false };
}

export interface CampaignStats {
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  results: number;          // לידים / שיחות / קליקים, לפי מטרת הקמפיין
  cost_per_result: number | null;
}

const RESULT_ACTIONS = ["lead", "onsite_conversion.messaging_conversation_started_7d", "link_click", "offsite_conversion.fb_pixel_lead"];

export async function campaignInsights(
  metaCampaignId: string,
  datePreset: "today" | "yesterday" | "last_7d" | "last_30d" | { since: string; until: string } = "last_7d",
): Promise<CampaignStats & { demo: boolean }> {
  if (!metaLive() || metaCampaignId.startsWith("demo_")) {
    return { demo: true, spend: 0, impressions: 0, clicks: 0, ctr: 0, results: 0, cost_per_result: null };
  }
  const range = typeof datePreset === "string" ? { date_preset: datePreset } : { time_range: datePreset };
  const r = await graph<{ data: { spend: string; impressions: string; clicks: string; ctr: string; actions?: { action_type: string; value: string }[] }[] }>(
    `/${metaCampaignId}/insights`,
    { params: { fields: "spend,impressions,clicks,ctr,actions", ...range } },
  );
  const row = r.data[0];
  if (!row) return { demo: false, spend: 0, impressions: 0, clicks: 0, ctr: 0, results: 0, cost_per_result: null };
  const action = RESULT_ACTIONS.map((t) => row.actions?.find((a) => a.action_type === t)).find(Boolean);
  const results = action ? Number(action.value) : 0;
  const spend = Number(row.spend);
  return {
    demo: false,
    spend,
    impressions: Number(row.impressions),
    clicks: Number(row.clicks),
    ctr: Number(row.ctr),
    results,
    cost_per_result: results ? Math.round((spend / results) * 100) / 100 : null,
  };
}

/** חיפוש עיר לטירגוט (מחזיר key שמשתמשים בו ב-geo.cities) */
export async function searchCity(q: string): Promise<{ key: string; name: string; region?: string }[]> {
  if (!metaLive()) return [{ key: demoId("city"), name: q }];
  const r = await graph<{ data: { key: string; name: string; region?: string }[] }>("/search", {
    params: { type: "adgeolocation", location_types: ["city"], country_code: "IL", q },
  });
  return r.data.slice(0, 5);
}

/** סטטוס אישור של כל מודעה בקמפיין (לבדיקה היומית: אושרה / נדחתה ולמה) */
export async function adStatuses(metaCampaignId: string): Promise<{ id: string; name: string; status: string; reason?: string }[]> {
  if (!metaLive() || metaCampaignId.startsWith("demo_")) return [];
  const r = await graph<{ data: { id: string; name: string; effective_status: string; ad_review_feedback?: { global?: Record<string, string> } }[] }>(
    `/${metaCampaignId}/ads`,
    { params: { fields: "id,name,effective_status,ad_review_feedback", limit: 50 } },
  );
  return r.data.map((a) => ({
    id: a.id,
    name: a.name,
    status: a.effective_status,
    reason: a.ad_review_feedback?.global ? Object.values(a.ad_review_feedback.global).join(" · ") : undefined,
  }));
}

export interface AdStats {
  ad_id: string;
  ad_name: string;
  spend: number;
  results: number;
  cost_per_result: number | null;
  ctr: number;
  frequency: number;
}

/** ביצועים לכל מודעה בקמפיין (לאופטימיזציה: מי מפסידה, מי נשחקה) */
export async function adInsights(metaCampaignId: string, datePreset: "last_7d" | "last_3d" | "yesterday" = "last_7d"): Promise<AdStats[]> {
  if (!metaLive() || metaCampaignId.startsWith("demo_")) return [];
  const r = await graph<{ data: { ad_id: string; ad_name: string; spend: string; ctr: string; frequency?: string; actions?: { action_type: string; value: string }[] }[] }>(
    `/${metaCampaignId}/insights`,
    { params: { level: "ad", fields: "ad_id,ad_name,spend,ctr,frequency,actions", date_preset: datePreset, limit: 50 } },
  );
  return r.data.map((row) => {
    const action = RESULT_ACTIONS.map((t) => row.actions?.find((a) => a.action_type === t)).find(Boolean);
    const results = action ? Number(action.value) : 0;
    const spend = Number(row.spend);
    return {
      ad_id: row.ad_id,
      ad_name: row.ad_name,
      spend,
      results,
      cost_per_result: results ? Math.round((spend / results) * 100) / 100 : null,
      ctr: Number(row.ctr),
      frequency: Number(row.frequency ?? 0),
    };
  });
}

export async function setAdStatus(adId: string, status: "ACTIVE" | "PAUSED") {
  if (!metaLive() || adId.startsWith("demo")) return { demo: true };
  await graph(`/${adId}`, { method: "POST", params: { status } });
  return { demo: false };
}
