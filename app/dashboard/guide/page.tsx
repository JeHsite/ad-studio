import { headers } from "next/headers";
import { getUser, markGuideSeen } from "@/lib/auth";
import { GUIDE } from "@/lib/guide";
import { GuideView } from "./GuideView";

export const dynamic = "force-dynamic";
export const metadata = { title: "מדריך שימוש" };

export default async function GuidePage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams;
  const uid = (await headers()).get("x-user-id");
  const user = uid ? await getUser(uid) : null;
  const firstTime = welcome === "1" || (!!user && !user.guide_seen_at);
  if (user && !user.guide_seen_at) await markGuideSeen(user.id);
  return <GuideView chapters={GUIDE} welcomeName={firstTime ? (user?.name ?? "") : null} />;
}
