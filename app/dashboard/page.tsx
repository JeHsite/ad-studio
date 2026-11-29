import { AGENT_NAME } from "@/lib/agent/agent";
import { whatsappConfigured } from "@/lib/channels/whatsapp";
import { metaLive } from "@/lib/meta/client";
import { BusinessList } from "./BusinessList";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  const status = [
    { label: "Claude API", ok: !!process.env.ANTHROPIC_API_KEY, hint: "ANTHROPIC_API_KEY" },
    { label: "WhatsApp", ok: whatsappConfigured(), hint: "WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID" },
    { label: "Meta Ads", ok: metaLive(), hint: "META_ACCESS_TOKEN (בלעדיו: מצב הדגמה)" },
    { label: "fal.ai", ok: !!process.env.FAL_KEY, hint: "FAL_KEY (תמונות AI ותמלול הקלטות)" },
    { label: "מסד נתונים", ok: !!process.env.DATABASE_URL, hint: "DATABASE_URL (בלעדיו: PGlite מקומי)" },
  ];
  return <BusinessList agentName={AGENT_NAME()} status={status} />;
}
