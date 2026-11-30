import * as repo from "@/lib/db/repo";
import * as vrepo from "@/lib/db/video-repo";
import { renderDeps } from "@/lib/video/pipeline";
import { renderSceneFrame } from "@/lib/video/render";

export const runtime = "nodejs";
export const maxDuration = 60;

/** תצוגה מקדימה של סצנה אחת (פריים עם הטקסט), בלי לרנדר את כל הסרטון */
export async function GET(req: Request, { params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  const scene = Number(new URL(req.url).searchParams.get("scene") ?? 0);
  const project = await vrepo.getVideoProject(pid);
  const business = project ? await repo.getBusiness(project.business_id) : null;
  if (!project || !business) return new Response("not found", { status: 404 });
  try {
    const deps = renderDeps(business);
    if (business.profile.logo_asset_id) deps.brand.logo = (await repo.getAsset(business.profile.logo_asset_id, business.id))?.data ?? null;
    const png = await renderSceneFrame(project.spec, scene, deps);
    return new Response(Buffer.from(png), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "error", { status: 400 });
  }
}
