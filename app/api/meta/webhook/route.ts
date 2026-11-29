import { after } from "next/server";
import { verifySignature } from "@/lib/channels/whatsapp";
import { notifyTeam } from "@/lib/agent/approvals";
import { sendProactive } from "@/lib/channels/outbox";
import * as repo from "@/lib/db/repo";
import { fetchLead, formatLead, parseLeadWebhook } from "@/lib/meta/leads";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_VERIFY_TOKEN)
    return new Response(p.get("hub.challenge") ?? "", { status: 200 });
  return new Response("forbidden", { status: 403 });
}

/** ליד חדש מטופס של Meta: נשמר ונשלח לבעל העסק בוואטסאפ תוך שניות */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("bad signature", { status: 401 });
  const events = parseLeadWebhook(JSON.parse(raw));
  after(async () => {
    for (const ev of events) {
      const eventId = `lead:${ev.leadgen_id}`;
      if (!(await repo.claimEvent(eventId))) continue;
      const business = await repo.findBusinessByPage(ev.page_id);
      if (!business) continue;
      let saved = false;
      try {
        const data = await fetchLead(ev);
        await repo.saveLead(business.id, "meta_lead_form", { ...data, leadgen_id: ev.leadgen_id, ad_id: ev.ad_id });
        saved = true;
        await repo.logActivity(business.id, "lead_forwarded");
        const name = String(data.full_name ?? data.name ?? "ליד חדש");
        const phone = String(data.phone_number ?? data.phone ?? "");
        await sendProactive(business, `🔥 ליד חדש!\n\n${formatLead(data)}\n\nמומלץ לחזור תוך 5 דקות: הסיכוי לסגור יורד מהר.`, {
          kind: "lead",
          params: [name, phone || "-"],
        });
      } catch (e) {
        // ליד שלא נשמר: משחררים כדי ש-Meta (או בדיקה ידנית) יוכלו לנסות שוב. ליד שנשמר אבל לא נשלח: הצוות מעביר ידנית
        if (!saved) await repo.releaseEvent(eventId).catch(() => {});
        const err = e instanceof Error ? e.message : String(e);
        console.error("lead webhook failed", ev.leadgen_id, err);
        await notifyTeam(business, saved ? `ליד חדש נשמר אבל לא נשלח לבעל העסק בוואטסאפ: ${err}. להעביר ידנית!` : `ליד חדש (${ev.leadgen_id}) לא נקלט: ${err}`).catch(() => {});
      }
    }
  });
  return new Response("ok", { status: 200 });
}
