import { audit } from "../audit";
import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import { launchCampaign, setCampaignBudget, uploadAdImage, uploadAdVideo, type CampaignDraft, type CreativeMedia } from "../meta/ads";
import { publishPost } from "../meta/publish";
import { PLATFORM_HE, publishSocial, socialConfigured, type SocialDraft, type SocialPlatform } from "../social";

/**
 * אישורים מבוצעים בקוד, לא על ידי המודל: לחיצה על "אשר" מפעילה בדיוק את מה שהוצג בטיוטה.
 * כך אין מצב שהסוכן "מבין לא נכון" ומפעיל משהו אחר, ולחיצה כפולה לא מפעילה פעמיים.
 */

export const approvalButtons = (actionId: string, approveTitle = "✅ אשר הפעלה") => [
  { id: `approve:${actionId}`, title: approveTitle },
  { id: `edit:${actionId}`, title: "✏️ לשנות" },
  { id: `reject:${actionId}`, title: "✖️ בטל" },
];

export type ApprovalVerb = "approve" | "reject" | "details" | "edit";

export function parseApprovalButton(id: string): { verb: ApprovalVerb; actionId: string } | null {
  const m = id.match(/^(approve|reject|details|edit):(act_[\w]+)$/);
  return m ? { verb: m[1] as ApprovalVerb, actionId: m[2] } : null;
}

/** טיוטה שלא אושרה תוך 72 שעות פגה: מחירים, מלאי ותקציב יכולים להשתנות */
const APPROVAL_TTL_MS = 72 * 3600 * 1000;

const ils = (n: number) => `${n.toLocaleString("he-IL")} ₪`;

export function describeAction(a: repo.PendingAction): string {
  if (a.type === "campaign_launch") {
    const d = a.payload as unknown as CampaignDraft;
    const dest = { website: "לאתר", whatsapp: "לשיחה בוואטסאפ", lead_form: "לטופס לידים" }[d.destination];
    const geo = d.geo.cities?.length ? d.geo.cities.map((c) => `${c.name ?? "אזור נבחר"} (${c.radius_km ?? 15} ק"מ)`).join(", ") : "כל הארץ";
    return [
      `*${d.name}*`,
      `🎯 פונים מגיעים ${dest}`,
      `💰 תקציב: ${ils(d.daily_budget_ils)} ליום (עד ${ils(d.daily_budget_ils * 30)} בחודש)`,
      `📍 ${geo} · גילאי ${d.age_min}–${d.age_max}${d.genders?.length === 1 ? (d.genders[0] === "female" ? " · נשים" : " · גברים") : ""}`,
      `🖼️ ${d.image_asset_ids.length} מודעות`,
      "",
      `*טקסט:*\n${d.primary_text}`,
      `*כותרת:* ${d.headline}`,
      "",
      "בשבוע הראשון Meta לומדת את הקהל, אז התוצאות מתייצבות אחרי 3-5 ימים.",
    ].join("\n");
  }
  if (a.type === "budget_change") {
    const p = a.payload as { campaign_name: string; from: number; to: number };
    return `שינוי תקציב לקמפיין *${p.campaign_name}*\nמ-${ils(p.from)} ל-${ils(p.to)} ליום`;
  }
  if (a.type === "content_week") {
    const p = a.payload as { summary: string[] };
    return `*לוח תוכן לשבוע* (${p.summary.length} פוסטים):\n\n${p.summary.join("\n")}\n\nכל פוסט יתפרסם בבוקר היום שלו.`;
  }
  const p = a.payload as unknown as SocialDraft;
  const where = p.platforms.map((x) => PLATFORM_HE[x] ?? x).join(" + ");
  const media = p.video_asset_id ? "🎬 עם סרטון" : p.image_asset_id ? "🖼️ עם תמונה" : "";
  const when = p.schedule_at ? `🗓️ מתוזמן ל-${p.schedule_at}` : "";
  return [`📣 פוסט ל${where}`, [media, when].filter(Boolean).join(" · "), p.title ? `*כותרת:* ${p.title}` : "", "", p.text].filter((x, i) => x || i === 3).join("\n");
}

async function execute(business: repo.Business, a: repo.PendingAction): Promise<string> {
  const meta = business.meta;
  // התקרה נבדקת שוב בזמן הביצוע (יכלה להשתנות מאז שהטיוטה נוצרה)
  const max = business.settings.max_daily_budget;
  const budget = a.type === "campaign_launch" ? (a.payload as { daily_budget_ils: number }).daily_budget_ils : a.type === "budget_change" ? (a.payload as { to: number }).to : 0;
  if (max && budget > max) throw new Error(`התקציב (${budget} ₪) חורג מהתקרה שהוגדרה לעסק (${max} ₪ ליום)`);
  if (a.type === "campaign_launch") {
    const d = a.payload as unknown as CampaignDraft;
    const ids = { ad_account_id: meta.ad_account_id ?? "demo", page_id: meta.page_id ?? "demo", ig_user_id: meta.ig_user_id };
    const media: CreativeMedia[] = [];
    for (const assetId of d.image_asset_ids) {
      const asset = await repo.getAsset(assetId, business.id);
      if (!asset) throw new Error(`הנכס ${assetId} לא נמצא`);
      if (asset.mime.startsWith("video/")) {
        // סרטון: מעלים את הווידאו ואת הפוסטר כתמונה ממוזערת
        const posterId = asset.meta.poster_asset_id as string | undefined;
        const poster = posterId ? await repo.getAsset(posterId, business.id) : null;
        if (!poster) throw new Error("חסר פוסטר לסרטון");
        media.push({ kind: "video", video_id: await uploadAdVideo(ids, asset.data, d.name), thumb_hash: await uploadAdImage(ids, poster.data) });
      } else media.push({ kind: "image", hash: await uploadAdImage(ids, asset.data) });
    }
    const r = await launchCampaign(ids, d, media);
    const c = await repo.saveCampaign({
      business_id: business.id,
      meta_campaign_id: r.campaign_id,
      meta_adset_id: r.adset_id,
      name: d.name,
      objective: d.destination,
      status: r.demo ? "demo" : "active",
      daily_budget: d.daily_budget_ils,
      data: { draft: d, ad_ids: r.ad_ids },
    });
    await repo.logActivity(business.id, "campaign", { campaign_id: c.id, demo: r.demo });
    return r.demo
      ? `🧪 הקמפיין "${d.name}" נשמר, אבל עוד לא עלה ל-Meta כי חשבון המודעות עדיין לא מחובר. הצוות ישלים את החיבור ואז נפעיל.`
      : `🚀 הקמפיין "${d.name}" עלה ורץ. Meta בודקת את המודעות (בדרך כלל עד כמה שעות). אעדכן כשיתחילו נתונים.`;
  }
  if (a.type === "budget_change") {
    const p = a.payload as { campaign_id: string; campaign_name: string; to: number; resume?: boolean };
    const c = await repo.getCampaign(p.campaign_id);
    if (!c) throw new Error("הקמפיין לא נמצא");
    if (p.resume) {
      const { setCampaignStatus } = await import("../meta/ads");
      await setCampaignStatus(c.meta_campaign_id ?? "demo_", "ACTIVE");
      await repo.updateCampaign(c.id, { status: c.status === "demo" ? "demo" : "active" });
      return `▶️ הקמפיין "${p.campaign_name}" הופעל מחדש.`;
    }
    await setCampaignBudget(c.meta_campaign_id ?? "demo_", p.to, business.meta.ad_account_id);
    await repo.updateCampaign(c.id, { daily_budget: p.to });
    return `✅ התקציב של "${p.campaign_name}" עודכן ל-${ils(p.to)} ליום.`;
  }
  if (a.type === "content_week") {
    const p = a.payload as { post_ids: string[] };
    const n = await repo.setScheduledPostsStatus(business.id, p.post_ids, "draft", "approved");
    return `✅ ${n} פוסטים אושרו ומתוזמנים. כל אחד יתפרסם בבוקר היום שלו, ואעדכן כשהוא עולה.`;
  }
  return publishApprovedPost(business, a.payload as unknown as SocialDraft, meta);
}

/**
 * פרסום אחרי אישור: רשתות שמחוברות ב-Zernio יוצאות משם. פייסבוק/אינסטגרם שלא מחוברים שם, יוצאים דרך Meta (אם יש דף).
 * מחזיר סיכום לכל רשת, כולל קישור לפוסט כשיש.
 */
async function publishApprovedPost(business: repo.Business, p: SocialDraft, meta: { page_id?: string; ig_user_id?: string }): Promise<string> {
  const lines: string[] = [];
  let demo = false;
  let rest: SocialPlatform[] = p.platforms;
  if (socialConfigured()) {
    const r = await publishSocial(business, p);
    for (const x of r.per_platform) lines.push(`${x.ok ? "✅" : "⚠️"} ${PLATFORM_HE[x.platform]}${x.url ? `: ${x.url}` : x.error ? `: ${x.error}` : ""}`);
    rest = r.missing;
  }
  // מה שלא מחובר ב-Zernio: פייסבוק/אינסטגרם דרך Meta
  const metaPlatforms = rest.filter((x): x is "facebook" | "instagram" => x === "facebook" || x === "instagram");
  if (metaPlatforms.length && !p.video_asset_id) {
    const img = p.image_asset_id ? (await repo.getAsset(p.image_asset_id, business.id))?.data : undefined;
    const r = await publishPost(meta, { text: p.text, image_asset_id: p.image_asset_id, platforms: metaPlatforms }, img);
    demo = r.demo;
    for (const x of metaPlatforms) lines.push(r.demo ? `🧪 ${PLATFORM_HE[x]}: מצב הדגמה` : `✅ ${PLATFORM_HE[x]}`);
    rest = rest.filter((x) => !metaPlatforms.includes(x as "facebook" | "instagram"));
  }
  if (!socialConfigured() && rest.length) {
    demo = true;
    for (const x of rest) lines.push(`🧪 ${PLATFORM_HE[x]}: מצב הדגמה (חיבור הרשתות עוד לא הופעל)`);
    rest = [];
  }
  for (const x of rest) lines.push(`🔌 ${PLATFORM_HE[x]}: לא מחובר. כתבו "תחבר ${PLATFORM_HE[x]}" ואשלח קישור`);
  await repo.logActivity(business.id, "post", { demo, platforms: p.platforms });
  const head = p.schedule_at ? `🗓️ הפוסט מתוזמן ל-${p.schedule_at}` : demo && lines.every((l) => l.startsWith("🧪")) ? "🧪 מצב הדגמה: הפוסט אושר אבל לא יצא באמת" : "📣 הפוסט יצא:";
  return [head, ...lines].join("\n");
}

export async function handleApproval(business: repo.Business, verb: ApprovalVerb, actionId: string, out: Outbox) {
  const a = await repo.getPending(actionId);
  if (!a || a.business_id !== business.id) return out.text("לא מצאתי את הבקשה הזו 🤔");
  const who = { id: null, label: out.channel === "web" ? "סימולטור בדשבורד (בשם בעל העסק)" : `בעל העסק (${out.to ?? business.owner_phones[0] ?? "וואטסאפ"})` };
  const what = { type: a.type, summary: describeAction(a).split("\n")[0].slice(0, 160) };

  if (a.status === "pending" && Date.now() - Date.parse(a.created_at) > APPROVAL_TTL_MS) {
    await repo.transitionPending(a.id, "pending", "expired");
    if (a.type === "content_week") await repo.setScheduledPostsStatus(business.id, (a.payload as { post_ids: string[] }).post_ids, "draft", "cancelled");
    return out.text("הטיוטה הזו כבר ישנה (יותר מ-3 ימים), אז לא הפעלתי אותה. רוצה שאכין גרסה מעודכנת?");
  }
  if (verb === "details") {
    return out.buttons(describeAction(a), approvalButtons(a.id));
  }
  if (verb === "edit") {
    const done = await repo.transitionPending(a.id, "pending", "rejected");
    if (done) await audit(who, "approval_edit", { business_id: business.id, details: what });
    if (done && a.type === "content_week") await repo.setScheduledPostsStatus(business.id, (a.payload as { post_ids: string[] }).post_ids, "draft", "cancelled");
    return out.text(done ? "בשמחה. מה לשנות? (למשל: תקציב, טקסט, תמונה, קהל או אזור)" : "הבקשה הזו כבר טופלה.");
  }
  if (verb === "reject") {
    const done = await repo.transitionPending(a.id, "pending", "rejected");
    if (done) await audit(who, "approval_rejected", { business_id: business.id, details: what });
    if (done && a.type === "content_week") await repo.setScheduledPostsStatus(business.id, (a.payload as { post_ids: string[] }).post_ids, "draft", "cancelled");
    return out.text(done ? "בוטל. רוצה שאשנה משהו בטיוטה?" : "הבקשה הזו כבר טופלה.");
  }
  // אישור: מעבר אטומי pending→approved, ורק מי שהצליח מבצע
  const claimed = await repo.transitionPending(a.id, "pending", "approved");
  if (!claimed) return out.text("הבקשה הזו כבר טופלה ✔️");
  await audit(who, "approval_approved", { business_id: business.id, details: what });
  try {
    const msg = await execute(business, a);
    await repo.transitionPending(a.id, "approved", "executed", { message: msg });
    return out.text(msg);
  } catch (e) {
    const err = e instanceof Error ? ((e as { userMessage?: string }).userMessage ?? e.message) : String(e);
    await repo.transitionPending(a.id, "approved", "failed", { error: err });
    await out.text("⚠️ משהו נתקע בביצוע מול Meta. העברתי לצוות עם כל הפרטים, והם יחזרו אליך בהקדם.");
    await notifyTeam(business, `ביצוע נכשל (${a.type}): ${err}`);
  }
}

/** הודעה לצוות הסוכנות (AGENCY_ADMIN_PHONES), בוואטסאפ אם מוגדר, ובכל מקרה ביומן */
export async function notifyTeam(business: repo.Business, text: string) {
  await repo.addMessage(business.id, "system", `[לצוות] ${text}`, "system");
  const phones = (process.env.AGENCY_ADMIN_PHONES ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  if (!phones.length) return;
  const wa = await import("../channels/whatsapp");
  if (!wa.whatsappConfigured()) return;
  for (const phone of phones) await wa.sendText(phone, `🔔 ${business.name}: ${text}`).catch(() => wa.sendTemplate(phone, `${business.name}: ${text}`).catch(() => {}));
}
