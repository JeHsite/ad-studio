import { after } from "next/server";
import { verifySignature } from "@/lib/channels/whatsapp";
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
      try {
        if (!(await repo.claimEvent(`lead:${ev.leadgen_id}`))) continue;
        const business = await repo.findBusinessByPage(ev.page_id);
        if (!business) continue;
        const data = await fetchLead(ev);
        await repo.saveLead(business.id, "meta_lead_form", { ...data, leadgen_id: ev.leadgen_id, ad_id: ev.ad_id });
        await sendProactive(business, `🔥 ליד חדש!\n\n${formatLead(data)}\n\nמומלץ לחזור תוך 5 דקות: הסיכוי לסגור יורד מהר.`);
      } catch (e) {
        console.error("lead webhook failed", ev.leadgen_id, e);
      }
    }
  });
  return new Response("ok", { status: 200 });
}
