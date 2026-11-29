import { after } from "next/server";
import { parseWebhook, verifySignature } from "@/lib/channels/whatsapp";
import { handleWhatsAppInbound } from "@/lib/agent/router";

export const runtime = "nodejs";
export const maxDuration = 300;

/** אימות ה-webhook מול Meta (פעם אחת, בהגדרת האפליקציה) */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  if (p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN && process.env.WHATSAPP_VERIFY_TOKEN)
    return new Response(p.get("hub.challenge") ?? "", { status: 200 });
  return new Response("forbidden", { status: 403 });
}

/**
 * הודעה נכנסת. עונים ל-Meta מיד ב-200 (אחרת היא שולחת שוב), ומעבדים אחרי התגובה.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("bad signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }
  const inbound = parseWebhook(body);
  after(async () => {
    for (const m of inbound) {
      try {
        await handleWhatsAppInbound(m);
      } catch (e) {
        console.error("whatsapp inbound failed", m.id, e);
      }
    }
  });
  return new Response("ok", { status: 200 });
}
