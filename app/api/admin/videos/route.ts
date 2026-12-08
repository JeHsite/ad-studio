import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import * as vrepo from "@/lib/db/video-repo";
import { packageOf } from "@/lib/packages";
import { prefsSummary } from "@/lib/video/learn";
import { AI_CLIP_QUOTA, buildVideo } from "@/lib/video/pipeline";
import { fallbackPlan, planVideo } from "@/lib/video/planner";
import { ttsConfigured, falConfigured } from "@/lib/video/providers";
import { analyzeReferenceUrl, analyzeVideoFile, type Blueprint } from "@/lib/video/reference";
import { FORMATS, type FormatKey, type VAspect } from "@/lib/video/spec";

export const runtime = "nodejs";
export const maxDuration = 300;

/** רשימת הסרטונים של עסק + כל מה שהעורך צריך: פורמטים, חומרים, מכסת AI, מה נלמד */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("business_id");
  const deny = denyOtherBusiness(req, id);
  if (deny) return deny;
  const business = id ? await repo.getBusiness(id) : null;
  if (!business) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const [projects, assets, used] = await Promise.all([vrepo.listVideoProjects(business.id), repo.listAssets(business.id), vrepo.aiClipsThisMonth(business.id)]);
  return NextResponse.json({
    projects,
    formats: Object.values(FORMATS).map((f) => ({ key: f.key, name: f.name, description: f.description, slots: f.slots.length })),
    media: assets.filter((a) => (a.mime.startsWith("video/") && a.kind === "clip") || (a.mime.startsWith("image/") && !["poster", "ai_base"].includes(a.kind))),
    ai: { allowed: packageOf(business).features.video_ai, used, quota: AI_CLIP_QUOTA() },
    providers: { tts: ttsConfigured(), fal: falConfigured(), claude: !!process.env.ANTHROPIC_API_KEY },
    learned: prefsSummary(business.profile.video_prefs),
  });
}

/** סרטון חדש: תכנון אוטומטי (או תבנית ריקה), ואופציונלית רינדור מיד */
export async function POST(req: Request) {
  const body = (await req.json()) as {
    business_id: string;
    idea: string;
    format: FormatKey;
    aspect?: VAspect;
    asset_ids?: string[];
    reference_url?: string;
    reference_asset_id?: string;
    voiceover?: boolean;
    music?: boolean;
    captions?: boolean;
    ai_clips?: number;
    seconds?: number;
    mode?: "auto" | "blank";
    render?: boolean;
  };
  body.idea = String(body.idea ?? "").trim();
  const business = await repo.getBusiness(body.business_id);
  const deny = denyOtherBusiness(req, business?.id);
  if (deny) return deny;
  if (!business) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  if (!FORMATS[body.format]) return NextResponse.json({ error: "פורמט לא מוכר" }, { status: 400 });
  try {
    let reference: Blueprint | null = null;
    if (body.reference_asset_id) {
      const a = await repo.getAsset(body.reference_asset_id, business.id);
      if (a?.mime.startsWith("video/")) reference = await analyzeVideoFile(a.data, business.id);
    } else if (body.reference_url) reference = await analyzeReferenceUrl(body.reference_url, business.id);
    const input = { ...body, aspect: body.aspect ?? "9:16", reference };
    const plan =
      body.mode === "blank"
        ? { ...fallbackPlan(input, (await repo.listAssets(business.id)).filter((a) => body.asset_ids?.includes(a.id)), business.name), issues: [] as string[] }
        : await planVideo(business, input);
    const project = await vrepo.createVideoProject(business.id, { title: plan.title || body.idea.slice(0, 50) || FORMATS[body.format].name, spec: plan.spec, idea: body.idea, reference: reference as never });
    if (body.render) {
      const r = await buildVideo(business, project.id, { critic: true, waitAiMs: 120_000 });
      return NextResponse.json({ project: r.project, status: r.status, warnings: r.warnings, qa: r.qa, alt_hooks: plan.alt_hooks, issues: plan.issues });
    }
    return NextResponse.json({ project, alt_hooks: plan.alt_hooks, issues: plan.issues });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
