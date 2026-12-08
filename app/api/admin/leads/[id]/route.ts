import { denyOtherBusiness } from "@/lib/access";
import { actorFrom, audit } from "@/lib/audit";
import { NextResponse } from "next/server";
import { setLeadStatus } from "@/lib/agent/leads";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

/** עדכון סטטוס ליד מהדשבורד (גם נשלח ל-Meta כשסגר / לא סגר) */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { status, deal_value } = (await req.json()) as { status?: "won" | "lost" | "open"; deal_value?: number | null };
  const lead = await repo.getLead(id);
  if (!lead) return NextResponse.json({ error: "ליד לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, lead.business_id);
  if (deny) return deny;
  const business = await repo.getBusiness(lead.business_id);
  if (!business || !status) return NextResponse.json({ error: "בקשה לא תקינה" }, { status: 400 });
  const r = await setLeadStatus(business, id, status, deal_value === undefined ? undefined : deal_value);
  await audit(await actorFrom(req), "lead_status", { business_id: business.id, details: { lead: String(lead.data.full_name ?? lead.id), from: lead.status, to: status, deal_value: deal_value ?? null } });
  return NextResponse.json(r);
}
