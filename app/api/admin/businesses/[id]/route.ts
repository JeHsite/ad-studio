import { actorFrom, audit, diff } from "@/lib/audit";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";

/** כל מה שהדשבורד צריך על עסק אחד */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const business = await repo.getBusiness(id);
  if (!business) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const [messages, pending, campaigns, leads, tasks, assets, usage, posts, deals] = await Promise.all([
    repo.recentMessages(id, 200),
    repo.listPending(id),
    repo.listCampaigns(id),
    repo.listLeads(id),
    repo.listTasks(id, "all"),
    repo.listAssets(id),
    repo.monthUsage(id),
    repo.listScheduledPosts(id),
    repo.leadStats(id, new Date(Date.now() - 30 * 86400000).toISOString()),
  ]);
  return NextResponse.json({ business, messages, pending, campaigns, leads, tasks, assets, usage, posts, deals, usd_ils: Number(process.env.USD_ILS || 3.7) });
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
  const before = await repo.getBusiness(id);
  if (!before) return NextResponse.json({ error: "העסק לא נמצא" }, { status: 404 });
  if (body.profile) await repo.updateProfile(id, body.profile);
  const b = await repo.updateBusiness(id, { name: body.name, owner_phones: body.owner_phones, meta: body.meta, settings: body.settings });
  const changed = {
    ...diff({ name: before.name, owner_phones: before.owner_phones }, { name: b.name, owner_phones: b.owner_phones }),
    ...diff(before.settings as Record<string, unknown>, b.settings as Record<string, unknown>, "settings."),
    ...diff(before.meta as Record<string, unknown>, b.meta as Record<string, unknown>, "meta."),
  };
  if (Object.keys(changed).length) await audit(await actorFrom(req), "business_updated", { business_id: id, details: { changed } });
  return NextResponse.json(b);
}
