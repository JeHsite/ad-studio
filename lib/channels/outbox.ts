import { addMessage, getAsset, type Business, type MessageExtra } from "../db/repo";
import * as wa from "./whatsapp";

export type ChannelName = "whatsapp" | "web";

/**
 * כל מה שהסוכן שולח עובר כאן: נרשם ביומן השיחה (לדשבורד ולסימולטור),
 * ובערוץ וואטסאפ גם נשלח בפועל. כך אותו סוכן עובד בוואטסאפ ובסימולטור בלי שינוי.
 */
export class Outbox {
  constructor(
    readonly business: Business,
    readonly channel: ChannelName,
    /** המספר שכתב עכשיו (בוואטסאפ). אם חסר, שולחים לבעלים הראשון */
    readonly to?: string,
  ) {}

  private get recipient() {
    return this.to ?? this.business.owner_phones[0];
  }

  private get live() {
    return this.channel === "whatsapp" && wa.whatsappConfigured() && !!this.recipient;
  }

  private log(text: string, extra: MessageExtra = {}) {
    return addMessage(this.business.id, "assistant", text, this.channel, extra);
  }

  async text(text: string) {
    if (!text.trim()) return;
    await this.log(text);
    if (this.live) await wa.sendText(this.recipient!, text);
  }

  async image(assetId: string, caption?: string) {
    await this.log(caption ?? "", { image_asset_id: assetId });
    if (this.live) {
      const a = await getAsset(assetId);
      if (a) await wa.sendImage(this.recipient!, a.data, a.mime, caption);
    }
  }

  async video(assetId: string, caption?: string) {
    await this.log(caption ?? "", { video_asset_id: assetId });
    if (this.live) {
      const a = await getAsset(assetId);
      if (a) await wa.sendVideo(this.recipient!, a.data, caption);
    }
  }

  async buttons(body: string, buttons: { id: string; title: string }[], imageAssetId?: string) {
    await this.log(body, { buttons, image_asset_id: imageAssetId });
    if (this.live) {
      const a = imageAssetId ? await getAsset(imageAssetId) : null;
      await wa.sendButtons(this.recipient!, body, buttons, a ? { data: a.data, mime: a.mime } : undefined);
    }
  }
}

/**
 * הודעה יזומה (תזכורת, ליד חדש, דוח שבועי). בתוך 24 שעות מההודעה האחרונה של הלקוח: הודעה רגילה.
 * מחוץ לחלון: וואטסאפ מחייב תבנית מאושרת.
 * נרשמת ביומן רק אחרי שליחה מוצלחת. כשל נזרק, והקורא מחליט (ניסיון חוזר / התראה לצוות).
 */
export async function sendProactive(
  business: Business,
  text: string,
  opts: { kind?: wa.TemplateKind; params?: string[]; quickReplies?: string[]; buttons?: { id: string; title: string }[] } = {},
) {
  if (!wa.whatsappConfigured()) {
    await addMessage(business.id, "assistant", text, "whatsapp", opts.buttons?.length ? { buttons: opts.buttons } : {});
    return { sent: false, reason: "whatsapp_not_configured" };
  }
  const last = business.last_inbound_at ? Date.parse(business.last_inbound_at) : 0;
  const inWindow = Date.now() - last < 23.5 * 3600 * 1000;
  for (const phone of business.owner_phones) {
    if (inWindow) {
      if (opts.buttons?.length) await wa.sendButtons(phone, text, opts.buttons);
      else await wa.sendText(phone, text);
    } else await wa.sendTemplateFor(phone, opts.kind ?? "generic", opts.params ?? [text], { fallbackText: text, quickReplies: opts.quickReplies });
  }
  await addMessage(business.id, "assistant", text, "whatsapp", opts.buttons?.length ? { buttons: opts.buttons } : {});
  return { sent: true, template: !inWindow };
}
