import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * WhatsApp Cloud API (הערוץ הרשמי של Meta).
 * משתני סביבה:
 *   WHATSAPP_TOKEN            טוקן קבוע של System User עם הרשאת whatsapp_business_messaging
 *   WHATSAPP_PHONE_NUMBER_ID  מזהה המספר העסקי שממנו הסוכן כותב
 *   WHATSAPP_VERIFY_TOKEN     מחרוזת שבוחרים בעצמכם לאימות ה-webhook
 *   META_APP_SECRET           סוד האפליקציה, לאימות חתימת ה-webhook
 *   WHATSAPP_TEMPLATE_NAME    תבנית מאושרת להודעות יזומות מחוץ לחלון 24 השעות (גוף עם משתנה אחד)
 */

const GRAPH = () => `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`;

export const whatsappConfigured = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

// ---------- webhook נכנס ----------

export function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; // בפיתוח בלי סוד: מאפשרים, בייצור: חוסמים
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const got = Buffer.from(header.slice(7), "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export type Inbound =
  | { kind: "text"; id: string; from: string; name?: string; text: string }
  | { kind: "image"; id: string; from: string; name?: string; mediaId: string; mime: string; caption?: string }
  | { kind: "audio"; id: string; from: string; name?: string; mediaId: string; mime: string }
  | { kind: "video"; id: string; from: string; name?: string; mediaId: string; mime: string; caption?: string }
  | { kind: "document"; id: string; from: string; name?: string; mediaId: string; mime: string; filename?: string; caption?: string }
  | { kind: "button"; id: string; from: string; name?: string; buttonId: string; title: string }
  | { kind: "unsupported"; id: string; from: string; name?: string; type: string };

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type: string; caption?: string };
  audio?: { id: string; mime_type: string };
  video?: { id: string; mime_type: string; caption?: string };
  document?: { id: string; mime_type: string; filename?: string; caption?: string };
  interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
  button?: { payload: string; text: string };
}

/** מפרק את גוף ה-webhook להודעות נכנסות. מתעלם מעדכוני סטטוס (נמסר/נקרא) */
export function parseWebhook(body: unknown): Inbound[] {
  const out: Inbound[] = [];
  const entries = (body as { entry?: { changes?: { value?: Record<string, unknown> }[] }[] })?.entry ?? [];
  for (const entry of entries)
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const contacts = (value.contacts as { wa_id: string; profile?: { name?: string } }[]) ?? [];
      for (const m of (value.messages as WaMessage[]) ?? []) {
        const name = contacts.find((c) => c.wa_id === m.from)?.profile?.name;
        const base = { id: m.id, from: m.from, name };
        if (m.type === "text" && m.text) out.push({ ...base, kind: "text", text: m.text.body });
        else if (m.type === "image" && m.image) out.push({ ...base, kind: "image", mediaId: m.image.id, mime: m.image.mime_type, caption: m.image.caption });
        else if (m.type === "audio" && m.audio) out.push({ ...base, kind: "audio", mediaId: m.audio.id, mime: m.audio.mime_type });
        else if (m.type === "video" && m.video) out.push({ ...base, kind: "video", mediaId: m.video.id, mime: m.video.mime_type, caption: m.video.caption });
        else if (m.type === "document" && m.document)
          out.push({ ...base, kind: "document", mediaId: m.document.id, mime: m.document.mime_type, filename: m.document.filename, caption: m.document.caption });
        else if (m.type === "interactive" && (m.interactive?.button_reply || m.interactive?.list_reply)) {
          const r = m.interactive.button_reply ?? m.interactive.list_reply!;
          out.push({ ...base, kind: "button", buttonId: r.id, title: r.title });
        } else if (m.type === "button" && m.button) out.push({ ...base, kind: "button", buttonId: m.button.payload, title: m.button.text });
        else out.push({ ...base, kind: "unsupported", type: m.type });
      }
    }
  return out;
}

// ---------- שליחה ----------

async function graph<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${GRAPH()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message: string; code: number } };
  if (!res.ok || data.error) throw new Error(`WhatsApp API: ${data.error?.message ?? res.status}`);
  return data;
}

async function send(to: string, payload: Record<string, unknown>) {
  return graph<{ messages: { id: string }[] }>(`/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
  });
}

/** וואטסאפ מגביל גוף הודעה ל-4096 תווים: מפצלים בגבול פסקה */
export function splitForWhatsApp(text: string, max = 4000): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export async function sendText(to: string, text: string) {
  for (const part of splitForWhatsApp(text)) await send(to, { type: "text", text: { body: part, preview_url: false } });
}

export async function uploadMedia(data: Uint8Array, mime: string, filename = "image.png"): Promise<string> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mime);
  form.append("file", new Blob([Buffer.from(data)], { type: mime }), filename);
  const r = await graph<{ id: string }>(`/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`, { method: "POST", body: form });
  return r.id;
}

/** וואטסאפ מקבל תמונות עד 5MB: גדולה מזה מוקטנת ל-JPEG */
const WA_IMAGE_MAX = 4_900_000;
async function fitImage(data: Uint8Array, mime: string) {
  if (data.byteLength <= WA_IMAGE_MAX && /^image\/(png|jpeg)$/.test(mime)) return { data, mime };
  const { normalizeImage } = await import("../render/server");
  return normalizeImage(data, mime, 2160);
}

export async function sendImage(to: string, data0: Uint8Array, mime0: string, caption?: string) {
  const { data, mime } = await fitImage(data0, mime0);
  const id = await uploadMedia(data, mime);
  await send(to, { type: "image", image: { id, caption: caption?.slice(0, 1024) } });
}

export async function sendVideo(to: string, data: Uint8Array, caption?: string) {
  const id = await uploadMedia(data, "video/mp4", "video.mp4");
  await send(to, { type: "video", video: { id, caption: caption?.slice(0, 1024) } });
}

/** עד 3 כפתורי תשובה; כותרת כל כפתור עד 20 תווים */
export async function sendButtons(to: string, body: string, buttons: { id: string; title: string }[], image?: { data: Uint8Array; mime: string }) {
  const fitted = image ? await fitImage(image.data, image.mime) : undefined;
  const header = fitted ? { type: "image", image: { id: await uploadMedia(fitted.data, fitted.mime) } } : undefined;
  await send(to, {
    type: "interactive",
    interactive: {
      type: "button",
      ...(header ? { header } : {}),
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
    },
  });
}

/**
 * תבניות מאושרות להודעות יזומות מחוץ לחלון 24 השעות. לכל סוג תבנית משלו (Utility), עם משתנים וכפתורי
 * תשובה מהירה. סוג שאין לו תבנית מוגדרת נופל לתבנית הכללית. הטקסטים המומלצים לכל תבנית: README.
 */
export type TemplateKind = "generic" | "lead" | "followup" | "alert" | "reminder" | "report" | "welcome";

const TEMPLATE_ENV: Record<TemplateKind, string> = {
  generic: "WHATSAPP_TEMPLATE_NAME",
  lead: "WA_TPL_LEAD",
  followup: "WA_TPL_FOLLOWUP",
  alert: "WA_TPL_ALERT",
  reminder: "WA_TPL_REMINDER",
  report: "WA_TPL_REPORT",
  welcome: "WA_TPL_WELCOME",
};

/** וואטסאפ דוחה משתנה תבנית עם ירידות שורה, טאבים או יותר מ-4 רווחים ברצף */
const tplParam = (t: string) => t.replace(/[\n\r\t]+/g, " · ").replace(/ {4,}/g, "   ").trim().slice(0, 1000) || "-";

export async function sendTemplateFor(
  to: string,
  kind: TemplateKind,
  params: string[],
  opts: { fallbackText?: string; quickReplies?: string[] } = {},
) {
  const specific = kind !== "generic" ? process.env[TEMPLATE_ENV[kind]] : undefined;
  const name = specific || process.env.WHATSAPP_TEMPLATE_NAME;
  if (!name) throw new Error("אין תבנית מאושרת להודעה מחוץ לחלון 24 השעות (WHATSAPP_TEMPLATE_NAME)");
  const bodyParams = specific ? params : [opts.fallbackText ?? params.join(" · ")];
  const components: Record<string, unknown>[] = [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: tplParam(t) })) }];
  if (specific && opts.quickReplies?.length)
    opts.quickReplies.forEach((payload, i) =>
      components.push({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload }] }),
    );
  await send(to, { type: "template", template: { name, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "he" }, components } });
}

/** תאימות לאחור: תבנית כללית עם טקסט אחד */
export async function sendTemplate(to: string, text: string) {
  await sendTemplateFor(to, "generic", [text]);
}

/** מסמן כנקרא ומציג "מקליד..." בזמן שהסוכן חושב */
export async function markReadTyping(messageId: string) {
  await graph(`/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } }),
  }).catch(() => {});
}

export const MAX_MEDIA_BYTES = 16_000_000;

export async function downloadMedia(mediaId: string): Promise<{ data: Uint8Array; mime: string }> {
  const meta = await graph<{ url: string; mime_type: string; file_size?: number | string }>(`/${mediaId}?phone_number_id=${process.env.WHATSAPP_PHONE_NUMBER_ID}`, { method: "GET" });
  if (meta.file_size && Number(meta.file_size) > MAX_MEDIA_BYTES) throw new Error(`הקובץ גדול מדי (${Math.round(Number(meta.file_size) / 1e6)}MB). אפשר לשלוח עד 16MB`);
  const res = await fetch(meta.url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`הורדת מדיה מוואטסאפ נכשלה (${res.status})`);
  const { readCapped } = await import("../safeFetch");
  return { data: await readCapped(res, MAX_MEDIA_BYTES), mime: meta.mime_type };
}
