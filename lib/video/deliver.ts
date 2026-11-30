import type { Outbox } from "../channels/outbox";
import * as repo from "../db/repo";
import * as vrepo from "../db/video-repo";
import { learnFromEdits, lessonsFrom, signalsFromOps, type PerfRow, type VideoPerf } from "./learn";
import { buildVideo, qaSummary, type BuildResult } from "./pipeline";
import { applyEdits, normalizeSpec, type EditOp } from "./spec";

/**
 * מסירה לבעל העסק, כפתורי אישור, ועבודות רקע של העורך:
 * סיום סרטונים שחיכו לקטעי AI, ומדידת ביצועים של סרטונים בקמפיינים → לקחים למתכנן.
 */

export const videoButtons = (projectId: string) => [
  { id: `vid:ok:${projectId}`, title: "✅ מאשר/ת" },
  { id: `vid:edit:${projectId}`, title: "✏️ לשנות משהו" },
  { id: `vid:ad:${projectId}`, title: "🎯 לקמפיין" },
];

export function parseVideoButton(id: string): { verb: "ok" | "edit" | "ad"; projectId: string } | null {
  const m = /^vid:(ok|edit|ad):(vid_[\w-]+)$/.exec(id);
  return m ? { verb: m[1] as "ok" | "edit" | "ad", projectId: m[2] } : null;
}

/** שולח את הסרטון המוכן עם סיכום בדיקת האיכות וכפתורי אישור */
export async function deliverVideo(out: Outbox, r: BuildResult) {
  if (r.status !== "ready" || !r.video_asset_id) return out.text(r.message);
  await out.video(r.video_asset_id, `🎬 ${r.project.title} · ${Math.round(r.seconds ?? 0)} שניות`);
  const qa = qaSummary(r.qa, r.warnings);
  await out.buttons(`${qa ? `${qa}\n\n` : ""}מה דעתך? אפשר לאשר, לבקש שינוי במילים (למשל "תקצרי את הפתיח" או "בלי מוזיקה"), או להעלות לקמפיין.`, videoButtons(r.project.id));
}

export async function handleVideoButton(business: repo.Business, verb: "ok" | "edit" | "ad", projectId: string, out: Outbox): Promise<string | null> {
  const p = await vrepo.getVideoProject(projectId, business.id);
  if (!p) {
    await out.text("לא מצאתי את הסרטון 🤔");
    return null;
  }
  if (verb === "ok") {
    await vrepo.updateVideoProject(p.id, { status: "approved" });
    await repo.logActivity(business.id, "video_approved", { project: p.id });
    await out.text(`מעולה! "${p.title}" מאושר ושמור בתיק העסק. רוצה שנעלה אותו כמודעה?`);
    return null;
  }
  // שינוי / קמפיין: ממשיכים לסוכן, עם ההקשר
  return verb === "edit"
    ? `[בעל העסק רוצה לשנות את הסרטון ${p.id} "${p.title}". לשאול מה לשנות, ואז edit_video]`
    : `[בעל העסק רוצה להעלות את הסרטון ${p.id} "${p.title}" (קובץ ${p.output_asset_id}) כמודעה. להכין טיוטת קמפיין עם הסרטון]`;
}

/** עריכה + למידה מהעריכה (משותף לוואטסאפ ולדשבורד) */
export async function editProject(business: repo.Business, projectId: string, ops: EditOp[], opts: { learn?: boolean } = {}) {
  const p = await vrepo.getVideoProject(projectId, business.id);
  if (!p) throw new Error("הסרטון לא נמצא");
  const { spec, changes } = applyEdits(p.spec, ops);
  const assets = new Map((await repo.listAssets(business.id)).map((a) => [a.id, { id: a.id, kind: a.kind, mime: a.mime, meta: a.meta }]));
  const norm = normalizeSpec(spec, assets);
  await vrepo.saveVideoSpec(projectId, norm.spec);
  let learned: string[] = [];
  if (opts.learn !== false) {
    const r = learnFromEdits(business.profile.video_prefs, signalsFromOps(ops, p.spec));
    await vrepo.saveVideoPrefs(business.id, { ...r.prefs, lessons: business.profile.video_prefs?.lessons });
    learned = r.learned;
  }
  return { changes, issues: norm.issues, learned, spec: norm.spec };
}

// ---------- עבודות רקע ----------

/** סרטונים שחיכו לקטעי AI: בודקים, ואם הכל מוכן מרנדרים ושולחים לבעל העסק */
export async function runPendingVideos(businessId?: string, opts: { waitAiMs?: number } = {}): Promise<{ videos_finished: number; videos_waiting: number }> {
  let finished = 0;
  let waiting = 0;
  const { Outbox } = await import("../channels/outbox");
  for (const p of await vrepo.videoProjectsWaitingForAi(businessId)) {
    const b = await repo.getBusiness(p.business_id);
    if (!b) continue;
    const r = await buildVideo(b, p.id, { critic: true, waitAiMs: opts.waitAiMs ?? 15_000 });
    if (r.status === "waiting_ai") {
      waiting++;
      continue;
    }
    finished++;
    const inWindow = !!b.last_inbound_at && Date.now() - Date.parse(b.last_inbound_at) < 23.5 * 3600 * 1000;
    if (inWindow) await deliverVideo(new Outbox(b, "whatsapp"), r);
    else {
      const { sendProactive } = await import("../channels/outbox");
      await sendProactive(b, `🎬 הסרטון "${p.title}" מוכן. כתבו לי "שלחי את הסרטון" ואשלח אותו לאישור`, { kind: "generic" }).catch(() => {});
    }
  }
  return { videos_finished: finished, videos_waiting: waiting };
}

const sumAction = (actions: { action_type: string; value: string }[] | undefined, types: string[]) =>
  (actions ?? []).filter((a) => types.includes(a.action_type)).reduce((s, a) => s + Number(a.value || 0), 0);

/**
 * מדידת ביצועים: לכל סרטון שעלה כמודעה, אחוז העצירה על הפתיח (צפיות 3 שניות / חשיפות),
 * אחוז הצפייה עד הסוף (ThruPlay / חשיפות), CTR ועלות לתוצאה. מזה נגזרים לקחים לסרטון הבא.
 */
export async function updateVideoPerformance(business: repo.Business): Promise<{ measured: number; lessons: string[] }> {
  const { metaLive, graph } = await import("../meta/client");
  const projects = await vrepo.videoProjectsWithOutput(business.id);
  if (!projects.length) return { measured: 0, lessons: [] };
  const byAsset = new Map(projects.map((p) => [p.output_asset_id!, p]));
  let measured = 0;
  if (metaLive()) {
    for (const c of await repo.listCampaigns(business.id)) {
      const d = c.data as { draft?: { image_asset_ids?: string[] }; ad_ids?: string[] };
      const ids = d.draft?.image_asset_ids ?? [];
      for (const [i, assetId] of ids.entries()) {
        const p = byAsset.get(assetId);
        const adId = d.ad_ids?.[i];
        if (!p || !adId || adId.startsWith("demo_")) continue;
        try {
          const r = await graph<{ data: { impressions: string; spend: string; ctr: string; actions?: { action_type: string; value: string }[]; video_thruplay_watched_actions?: { action_type: string; value: string }[] }[] }>(
            `/${adId}/insights`,
            { params: { fields: "impressions,spend,ctr,actions,video_thruplay_watched_actions", date_preset: "maximum" } },
          );
          const row = r.data[0];
          if (!row) continue;
          const imp = Number(row.impressions) || 0;
          const views3s = sumAction(row.actions, ["video_view"]);
          const thru = sumAction(row.video_thruplay_watched_actions, ["video_view"]);
          const results = sumAction(row.actions, ["lead", "onsite_conversion.messaging_conversation_started_7d", "offsite_conversion.fb_pixel_lead"]);
          const perf: VideoPerf = {
            impressions: imp,
            spend: Number(row.spend) || 0,
            hook_rate: imp ? views3s / imp : null,
            hold_rate: imp ? thru / imp : null,
            ctr: row.ctr ? Number(row.ctr) / 100 : null,
            cost_per_result: results ? (Number(row.spend) || 0) / results : null,
            updated_at: new Date().toISOString(),
          };
          await vrepo.updateVideoProject(p.id, { perf: perf as never });
          p.perf = perf as never;
          measured++;
        } catch {
          /* מודעה שנמחקה / אין הרשאה: ממשיכים */
        }
      }
    }
  }
  const rows: PerfRow[] = projects
    .filter((p) => p.perf)
    .map((p) => ({
      title: p.title,
      format: p.spec.format,
      hook_kind: p.spec.scenes[0]?.kind ?? "clip",
      hook_style: p.spec.scenes[0]?.text_style ?? "label",
      seconds: p.spec.scenes.reduce((s, x) => s + x.duration, 0),
      perf: p.perf as unknown as VideoPerf,
    }));
  const lessons = lessonsFrom(rows);
  if (lessons.length) await vrepo.saveVideoPrefs(business.id, { ...(business.profile.video_prefs ?? {}), lessons, updated_at: new Date().toISOString() });
  return { measured, lessons };
}

export async function runVideoLearning(): Promise<Record<string, number>> {
  let measured = 0;
  let withLessons = 0;
  for (const b of await repo.listBusinesses()) {
    try {
      const r = await updateVideoPerformance(b);
      measured += r.measured;
      if (r.lessons.length) withLessons++;
    } catch {
      /* עסק אחד לא עוצר את השאר */
    }
  }
  return { video_perf_measured: measured, video_lessons_businesses: withLessons };
}
