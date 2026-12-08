import { actorFrom, audit } from "@/lib/audit";
import { after, NextResponse } from "next/server";
import { welcomeNewBusiness } from "@/lib/agent/onboarding";
import * as repo from "@/lib/db/repo";
import { clientBiz } from "@/lib/access";

export const runtime = "nodejs";

export async function GET(req: Request) {
  // בעל עסק רואה רק את העסק שלו, בלי עלויות
  const own = clientBiz(req);
  if (own) {
    const b = await repo.getBusiness(own);
    return NextResponse.json({ businesses: b ? [b] : [], usage_usd: {} });
  }
  const [businesses, usage] = await Promise.all([repo.listBusinesses(), repo.allMonthUsage()]);
  return NextResponse.json({ businesses, usage_usd: usage });
}

export async function POST(req: Request) {
  if (clientBiz(req)) return NextResponse.json({ error: "רק הסוכנות מוסיפה לקוחות" }, { status: 403 });
  const who = await actorFrom(req);
  const { name, owner_phones, website } = (await req.json()) as { name?: string; owner_phones?: string[]; website?: string };
  if (!name?.trim()) return NextResponse.json({ error: "חסר שם עסק" }, { status: 400 });
  const b = await repo.createBusiness({ name: name.trim(), owner_phones: owner_phones?.filter(Boolean), profile: website ? { links: { website } } : {} });
  await audit(who, "business_created", { business_id: b.id, details: { name: b.name, phones: b.owner_phones, website: website ?? null } });
  // אחרי התשובה: סריקת האתר והודעת פתיחה, כדי שהלקוח יקבל ערך כבר ברגע הראשון
  after(() => welcomeNewBusiness(b).catch((e) => console.error("welcome failed", b.id, e)));
  return NextResponse.json(b);
}
