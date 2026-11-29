import { Outbox, type ChannelName } from "../channels/outbox";
import * as wa from "../channels/whatsapp";
import type { Inbound } from "../channels/whatsapp";
import * as repo from "../db/repo";
import { transcribe } from "../transcribe";
import { AGENT_NAME, runAgentTurn } from "./agent";
import { recordFalUsage } from "../usage";
import { handleApproval, notifyTeam, parseApprovalButton } from "./approvals";
import { handleLeadButton, parseLeadButton } from "./leads";

/** הודעה אחידה מכל ערוץ (וואטסאפ / סימולטור) */
export type IncomingMessage =
  | { kind: "text"; text: string }
  | { kind: "image"; data: Uint8Array; mime: string; caption?: string }
  | { kind: "audio"; data: Uint8Array; mime: string }
  | { kind: "button"; buttonId: string; title: string };

// כמה הודעות של אותו עסק לא מטופלות במקביל: נשמר סדר וההיסטוריה עקבית
const locks = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  next.finally(() => locks.get(key) === next && locks.delete(key)).catch(() => {});
  return next;
}

export async function handleMessage(business: repo.Business, msg: IncomingMessage, channel: ChannelName, from?: string): Promise<void> {
  return serialize(business.id, async () => {
    const out = new Outbox(business, channel, from);
    if (channel === "whatsapp") await repo.touchInbound(business.id);

    // כפתורי אישור מטופלים בקוד, בלי המודל
    if (msg.kind === "button") {
      const lead = parseLeadButton(msg.buttonId);
      if (lead) {
        // מזהה הליד נרשם ביומן כדי שהסוכן ידע לאיזה ליד שייך הסכום שבעל העסק יכתוב אחר כך
        await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title} · ליד ${lead.leadId}]`, channel);
        return handleLeadButton(business, lead.status, lead.leadId, out);
      }
      const parsed = parseApprovalButton(msg.buttonId);
      await repo.addMessage(business.id, "user", `[לחיצה: ${msg.title}]`, channel);
      if (parsed) return handleApproval(business, parsed.verb, parsed.actionId, out);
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
    } else {
      try {
        userText = `🎤 ${await transcribe(msg.data, msg.mime)}`;
        await recordFalUsage(business.id, "transcribe");
      } catch (e) {
        await repo.addMessage(business.id, "user", "[הודעה קולית]", channel);
        return out.text(`לא הצלחתי לתמלל את ההקלטה (${e instanceof Error ? e.message : "שגיאה"}). אפשר לכתוב במקום?`);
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
  });
}

/** מתרגם הודעת וואטסאפ נכנסת (כולל הורדת מדיה) ומעביר לטיפול */
export async function handleWhatsAppInbound(m: Inbound): Promise<void> {
  if (!(await repo.claimEvent(m.id))) return; // וואטסאפ שלח שוב את אותה הודעה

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
  else if (m.kind === "document") {
    const file = await wa.downloadMedia(m.mediaId);
    // לוגו או תמונה שנשלחו כקובץ (כדי לשמור איכות) מטופלים כתמונה
    if (file.mime.startsWith("image/")) msg = { kind: "image", ...file, caption: m.caption ?? m.filename };
    else {
      await repo.saveAsset(business.id, "upload", file.mime, file.data, { filename: m.filename });
      msg = { kind: "text", text: `[שלחתי קובץ: ${m.filename ?? file.mime}] ${m.caption ?? ""}`.trim() };
    }
  } else msg = { kind: "text", text: `[שלחתי הודעה מסוג ${m.type} שעוד לא נתמך]` };

  await handleMessage(business, msg, "whatsapp", m.from);
}
