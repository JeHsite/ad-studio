import { Outbox, type ChannelName } from "../channels/outbox";
import * as wa from "../channels/whatsapp";
import type { Inbound } from "../channels/whatsapp";
import * as repo from "../db/repo";
import { transcribe } from "../transcribe";
import { AGENT_NAME, runAgentTurn } from "./agent";
import { recordFalUsage } from "../usage";
import { handleApproval, notifyTeam, parseApprovalButton } from "./approvals";
import { handleLeadButton, parseLeadButton } from "./leads";
import { handleReviewButton, parseReviewButton } from "./channels";
import { handleVideoButton, parseVideoButton } from "../video/deliver";

/** הודעה אחידה מכל ערוץ (וואטסאפ / סימולטור) */
export type IncomingMessage =
  | { kind: "text"; text: string }
  | { kind: "image"; data: Uint8Array; mime: string; caption?: string }
  | { kind: "audio"; data: Uint8Array; mime: string }
  | { kind: "video"; data: Uint8Array; mime: string; caption?: string }
  | { kind: "button"; buttonId: string; title: string };

// כמה הודעות של אותו עסק לא מטופלות במקביל: נשמר סדר וההיסטוריה עקבית.
// שתי שכבות: תור בזיכרון (אותו שרת), ונעילה ב-DB (בין שרתים שונים של Vercel)
const locks = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => withDbLock(key, fn));
  locks.set(key, next);
  next.finally(() => locks.get(key) === next && locks.delete(key)).catch(() => {});
  return next;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withDbLock<T>(businessId: string, fn: () => Promise<T>): Promise<T> {
  const holder = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  let got = false;
  // מחכים עד דקה לתור שרץ בשרת אחר; אחרי זה ממשיכים בכל מקרה (עדיף תשובה מאשר שקט)
  for (let i = 0; i < 60 && !(got = await repo.tryLock(businessId, holder)); i++) await sleep(1000);
  try {
    return await fn();
  } finally {
    if (got) await repo.unlock(businessId, holder).catch(() => {});
  }
}

export async function handleMessage(business: repo.Business, msg: IncomingMessage, channel: ChannelName, from?: string): Promise<void> {
  return serialize(business.id, async () => {
    const out = new Outbox(business, channel, from);
    if (channel === "whatsapp") await repo.touchInbound(business.id);

    // כפתורי אישור מטופלים בקוד, בלי המודל
    let handoff = "";
    if (msg.kind === "button") {
      const lead = parseLeadButton(msg.buttonId);
      if (lead) {
        // מזהה הליד נרשם ביומן כדי שהסוכן ידע לאיזה ליד שייך הסכום שבעל העסק יכתוב אחר כך
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title} · ליד ${lead.leadId}]`, channel);
        return handleLeadButton(business, lead.status, lead.leadId, out);
      }
      const review = parseReviewButton(msg.buttonId);
      if (review) {
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
        return handleReviewButton(business, review.verb, review.leadId, out);
      }
      const adp = msg.buttonId.match(/^adpause:(\d+):(cmp_[\w]+)$/);
      if (adp) {
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
        const c = await repo.getCampaign(adp[2]);
        if (!c || c.business_id !== business.id) return out.text("לא מצאתי את הקמפיין 🤔");
        const { setAdStatus } = await import("../meta/ads");
        await setAdStatus(adp[1], "PAUSED");
        await repo.logActivity(business.id, "pause", { campaign: c.name, ad: adp[1], from: "optimizer" });
        return out.text(`⏸️ המודעה נעצרה, והתקציב של "${c.name}" ילך עכשיו למודעות שעובדות. רוצה שאכין גרסה חדשה במקומה?`);
      }
      const camp = msg.buttonId.match(/^(pause|keep):(cmp_[\w]+)$/);
      if (camp) {
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
        return handleCampaignButton(business, camp[1] as "pause" | "keep", camp[2], out);
      }
      const vid = parseVideoButton(msg.buttonId);
      if (vid) {
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
        // שינוי / קמפיין: ממשיכים לסוכן עם ההקשר
        handoff = (await handleVideoButton(business, vid.verb, vid.projectId, out)) ?? "";
        if (!handoff) return;
      }
      const parsed = vid ? null : parseApprovalButton(msg.buttonId);
      if (!vid) await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
      if (parsed) return handleApproval(business, parsed.verb, parsed.actionId, out);
      if (vid) {
        await repo.addMessage(business.id, "user", handoff, channel);
        try {
          await out.text(await runAgentTurn({ business, out }));
        } catch (e) {
          await out.text("משהו השתבש אצלי רגע 😕 אפשר לכתוב לי מה לשנות בסרטון?");
          await notifyTeam(business, `תקלה בתור של הסוכן: ${e instanceof Error ? e.message : String(e)}`);
        }
        return;
      }
    }

    let image: { data: Uint8Array; mime: string } | undefined;
    let userText: string;
    if (msg.kind === "text") userText = msg.text;
    else if (msg.kind === "button") userText = msg.title;
    else if (msg.kind === "image") {
      const { normalizeImage } = await import("../render/server");
      const norm = await normalizeImage(msg.data, msg.mime);
      const assetId = await repo.saveAsset(business.id, "upload", norm.mime, norm.data, { caption: msg.caption });
      image = norm;
      userText = `${msg.caption ?? ""}\n[שלחתי תמונה, נשמרה בתיק: ${assetId}]`.trim();
    } else if (msg.kind === "video") {
      // סרטון מהנייד: מוקטן ונשמר בתיק כחומר גלם לעורך הווידאו
      try {
        const { ingestVideo } = await import("../video/media");
        const ing = await ingestVideo(msg.data);
        const posterId = await repo.saveAsset(business.id, "poster", "image/jpeg", new Uint8Array(ing.poster), {});
        const assetId = await repo.saveAsset(business.id, "clip", "video/mp4", new Uint8Array(ing.mp4), {
          duration: ing.info.duration,
          width: ing.info.width,
          height: ing.info.height,
          has_audio: ing.info.hasAudio,
          poster_asset_id: posterId,
          caption: msg.caption,
        });
        userText = `${msg.caption ?? ""}\n[שלחתי סרטון של ${Math.round(ing.info.duration)} שניות${ing.info.hasAudio ? " עם קול" : ""}, נשמר בתיק: ${assetId}]`.trim();
      } catch (e) {
        await repo.addMessage(business.id, "user", "[סרטון]", channel);
        console.error("video ingest failed", business.id, e);
        return out.text("לא הצלחתי לפתוח את הסרטון 🙈 אפשר לנסות לשלוח שוב, או סרטון קצר יותר?");
      }
    } else {
      try {
        userText = `🎤 ${await transcribe(msg.data, msg.mime)}`;
        await recordFalUsage(business.id, "transcribe");
      } catch (e) {
        await repo.addMessage(business.id, "user", "[הודעה קולית]", channel);
        console.error("transcribe failed", business.id, e);
        return out.text("לא הצלחתי לשמוע את ההקלטה הפעם 🙉 אפשר לכתוב במקום, או לנסות להקליט שוב?");
      }
    }

    await repo.addMessage(business.id, "user", userText, channel);
    try {
      const reply = await runAgentTurn({ business, out, image });
      await out.text(reply);
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      console.error("agent turn failed", business.id, err);
      await out.text("משהו השתבש אצלי רגע 😕 העברתי לצוות, ואפשר לנסות שוב בעוד דקה.");
      await notifyTeam(business, `תקלה בתור של הסוכן: ${err}`);
    }
    // תזכורות שהגיע זמנן נשלחות כבר עכשיו, בלי לחכות לקרון היומי (בעל העסק בתוך חלון 24 השעות)
    const { runReminders } = await import("./proactive");
    await runReminders(business.id).catch(() => {});
    // סרטונים שחיכו לקטעי AI: אם מוכנים, מרנדרים ושולחים עכשיו
    const { runPendingVideos } = await import("../video/deliver");
    await runPendingVideos(business.id, { waitAiMs: 45_000 }).catch(() => {});
  });
}

/** כפתורי ההתראה: עצירה מיידית בקוד, או השארה */
async function handleCampaignButton(business: repo.Business, verb: "pause" | "keep", campaignId: string, out: Outbox) {
  const c = await repo.getCampaign(campaignId);
  if (!c || c.business_id !== business.id) return out.text("לא מצאתי את הקמפיין 🤔");
  if (verb === "keep") return out.text(`בסדר, "${c.name}" ממשיך לרוץ. אמשיך לעקוב ואעדכן אם משהו ישתנה.`);
  if (c.status === "paused") return out.text(`"${c.name}" כבר עצור.`);
  const { setCampaignStatus } = await import("../meta/ads");
  await setCampaignStatus(c.meta_campaign_id ?? "demo_", "PAUSED");
  await repo.updateCampaign(c.id, { status: "paused" });
  await repo.logActivity(business.id, "pause", { campaign: c.name, from: "alert" });
  return out.text(`⏸️ "${c.name}" נעצר. רוצה שאבדוק מה השתבש ואציע תיקון?`);
}

/** מתרגם הודעת וואטסאפ נכנסת (כולל הורדת מדיה) ומעביר לטיפול */
export async function handleWhatsAppInbound(m: Inbound): Promise<void> {
  if (!(await repo.claimEvent(m.id))) return; // וואטסאפ שלח שוב את אותה הודעה
  try {
    await processInbound(m);
  } catch (e) {
    // לא נבלע בשקט: בעל העסק מקבל תשובה, הצוות מקבל התראה, והאירוע משוחרר לטיפול חוזר
    console.error("inbound failed", m.id, e);
    await repo.releaseEvent(m.id).catch(() => {});
    await wa.sendText(m.from, "קיבלתי, אבל משהו נתקע אצלי בטיפול 😕 אפשר לשלוח שוב בעוד דקה?").catch(() => {});
    const b = await repo.findBusinessByPhone(m.from).catch(() => null);
    if (b) await notifyTeam(b, `הודעה נכנסת נכשלה (${m.kind}): ${e instanceof Error ? e.message : String(e)}`).catch(() => {});
  }
}

async function processInbound(m: Inbound): Promise<void> {
  let business = await repo.findBusinessByPhone(m.from);
  if (!business) {
    if (process.env.OPEN_SIGNUP === "1") {
      business = await repo.createBusiness({ name: m.name ? `העסק של ${m.name}` : "עסק חדש", owner_phones: [m.from] });
      await notifyTeam(business, `עסק חדש נרשם מ-${m.from}`);
    } else {
      await wa.sendText(m.from, `היי! אני ${AGENT_NAME()} 👋\nהמספר הזה עוד לא מחובר לעסק אצלנו. הצוות יחזור אליך להשלמת ההרשמה.`).catch(() => {});
      return;
    }
  }

  await wa.markReadTyping(m.id);
  let msg: IncomingMessage;
  if (m.kind === "text") msg = { kind: "text", text: m.text };
  else if (m.kind === "button") msg = { kind: "button", buttonId: m.buttonId, title: m.title };
  else if (m.kind === "image") msg = { kind: "image", ...(await wa.downloadMedia(m.mediaId)), caption: m.caption };
  else if (m.kind === "audio") msg = { kind: "audio", ...(await wa.downloadMedia(m.mediaId)) };
  else if (m.kind === "video") msg = { kind: "video", ...(await wa.downloadMedia(m.mediaId)), caption: m.caption };
  else if (m.kind === "document") {
    const file = await wa.downloadMedia(m.mediaId);
    // לוגו או תמונה שנשלחו כקובץ (כדי לשמור איכות) מטופלים כתמונה
    if (file.mime.startsWith("image/")) msg = { kind: "image", ...file, caption: m.caption ?? m.filename };
    else if (file.mime.startsWith("video/")) msg = { kind: "video", ...file, caption: m.caption ?? m.filename };
    else if (file.data.byteLength > 10_000_000) msg = { kind: "text", text: `[שלחתי קובץ גדול: ${m.filename ?? file.mime}, לא נשמר]` };
    else {
      await repo.saveAsset(business.id, "upload", file.mime, file.data, { filename: m.filename });
      msg = { kind: "text", text: `[שלחתי קובץ: ${m.filename ?? file.mime}] ${m.caption ?? ""}`.trim() };
    }
  } else msg = { kind: "text", text: `[שלחתי הודעה מסוג ${m.type} שעוד לא נתמך]` };

  await handleMessage(business, msg, "whatsapp", m.from);
}
