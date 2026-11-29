import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

/** כל מה שהדשבורד צריך על עסק אחד */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const business = await repo.getBusiness(id);
  if (!business) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const [messages, pending, campaigns, leads, tasks, assets] = await Promise.all([
    repo.recentMessages(id, 200),
    repo.listPending(id),
    repo.listCampaigns(id),
    repo.listLeads(id),
    repo.listTasks(id, "all"),
    repo.listAssets(id),
  ]);
  return NextResponse.json({ business, messages, pending, campaigns, leads, tasks, assets });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json()) as {
    name?: string;
    owner_phones?: string[];
    meta?: repo.BusinessMeta;
    settings?: repo.BusinessSettings;
    profile?: Partial<repo.BusinessProfile>;
  };
  if (body.profile) await repo.updateProfile(id, body.profile);
  const b = await repo.updateBusiness(id, { name: body.name, owner_phones: body.owner_phones, meta: body.meta, settings: body.settings });
  return NextResponse.json(b);
}
