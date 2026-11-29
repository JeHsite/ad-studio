import { AGENT_NAME } from "@/lib/agent/agent";
import { BusinessView } from "./BusinessView";

export const dynamic = "force-dynamic";

export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BusinessView id={id} agentName={AGENT_NAME()} />;
}
