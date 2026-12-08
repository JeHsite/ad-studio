import { denyOtherBusiness } from "@/lib/access";
import { actorFrom, audit } from "@/lib/audit";
import { NextResponse } from "next/server";
import { Outbox, sendProactive } from "@/lib/channels/outbox";
import * as repo from "@/lib/db/repo";
import * as vrepo from "@/lib/db/video-repo";
import { deliverVideo, editProject } from "@/lib/video/deliver";
import { buildVideo } from "@/lib/video/pipeline";
import { normalizeSpec, timeline, type EditOp, type VideoSpec } from "@/lib/video/spec";

export const runtime = "nodejs";
export const maxDuration = 300;

type Ctx = { params: Promise<{ pid: string }> };

async function load(pid: string) {
  const project = await vrepo.getVideoProject(pid);
  const business = project ? await repo.getBusiness(project.business_id) : null;
  return { project, business };
}

export async function GET(req: Request, { params }: Ctx) {
  const { pid } = await params;
  const { project } = await load(pid);
  if (!project) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, project.business_id);
  if (deny) return deny;
  return NextResponse.json({ project, total: timeline(project.spec).total });
}

/** שמירת עריכה מהעורך: spec מלא (גרירה, טקסטים) או פעולות */
export async function PUT(req: Request, { params }: Ctx) {
  const { pid } = await params;
  const { project, business } = await load(pid);
  if (!project || !business) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, business.id);
  if (deny) return deny;
  const body = (await req.json()) as { spec?: VideoSpec; ops?: EditOp[]; title?: string };
  try {
    if (body.title) await vrepo.updateVideoProject(pid, { title: body.title });
    if (body.ops?.length) {
      // עריכה בדשבורד היא של הצוות: לא נכנסת ללמידת הטעם של בעל העסק
      const r = await editProject(business, pid, body.ops, { learn: false });
      return NextResponse.json({ project: await vrepo.getVideoProject(pid), changes: r.changes, issues: r.issues });
    }
    if (body.spec) {
      const assets = new Map((await repo.listAssets(business.id)).map((a) => [a.id, { id: a.id, kind: a.kind, mime: a.mime, meta: a.meta }]));
      const { spec, issues } = normalizeSpec(body.spec, assets);
      const saved = await vrepo.saveVideoSpec(pid, spec);
      return NextResponse.json({ project: saved, issues, total: timeline(spec).total });
    }
    return NextResponse.json({ project: await vrepo.getVideoProject(pid) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

/** פעולות: render (עם/בלי מבקר), undo, approve, send (לבעל העסק בוואטסאפ) */
export async function POST(req: Request, { params }: Ctx) {
  const { pid } = await params;
  const { project, business } = await load(pid);
  if (!project || !business) return NextResponse.json({ error: "לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, business.id);
  if (deny) return deny;
  const { action, critic } = (await req.json()) as { action: "render" | "undo" | "approve" | "send"; critic?: boolean };
  if (action === "render") {
    const r = await buildVideo(business, pid, { critic: !!critic, waitAiMs: 120_000 });
    return NextResponse.json({ project: r.project, status: r.status, message: r.message, warnings: r.warnings, qa: r.qa });
  }
  if (action === "undo") {
    const p = await vrepo.undoVideoSpec(pid);
    if (!p) return NextResponse.json({ error: "אין גרסה קודמת" }, { status: 400 });
    return NextResponse.json({ project: p });
  }
  if (action === "approve") {
    await vrepo.updateVideoProject(pid, { status: "approved" });
    await audit(await actorFrom(req), "video_approved", { business_id: business.id, details: { title: project.title } });
    return NextResponse.json({ project: await vrepo.getVideoProject(pid) });
  }
  if (action === "send") {
    if (!project.output_asset_id) return NextResponse.json({ error: "צריך לרנדר קודם" }, { status: 400 });
    await audit(await actorFrom(req), "video_sent", { business_id: business.id, details: { title: project.title } });
    const inWindow = !!business.last_inbound_at && Date.now() - Date.parse(business.last_inbound_at) < 23.5 * 3600 * 1000;
    if (inWindow) {
      await deliverVideo(new Outbox(business, "whatsapp"), {
        status: "ready",
        project,
        video_asset_id: project.output_asset_id,
        seconds: timeline(project.spec).total,
        warnings: [],
        qa: (project.qa as never) ?? undefined,
        message: "",
      });
      return NextResponse.json({ sent: true });
    }
    // מחוץ לחלון 24 השעות אי אפשר לשלוח סרטון חופשי: הודעת תבנית, והסרטון נשלח כשבעל העסק עונה
    await sendProactive(business, `🎬 הסרטון "${project.title}" מוכן. כתבו לי "שלח את הסרטון" ואשלח אותו לאישור`, { kind: "generic" });
    return NextResponse.json({ sent: true, template: true });
  }
  return NextResponse.json({ error: "פעולה לא מוכרת" }, { status: 400 });
}
