import type { VideoSpec } from "../video/spec";
import { getDb, newId } from "./client";
import { updateProfile, type VideoPrefs } from "./repo";

// ---------- עורך וידאו: פרויקטים, היסטוריה לביטול, מכסת AI, העדפות שנלמדו ----------

export interface VideoProject {
  id: string;
  business_id: string;
  title: string;
  status: "draft" | "rendering" | "ready" | "approved" | "failed";
  spec: VideoSpec;
  history: VideoSpec[];
  reference: Record<string, unknown> | null;
  idea: string | null;
  output_asset_id: string | null;
  poster_asset_id: string | null;
  qa: Record<string, unknown> | null;
  perf: Record<string, unknown> | null;
  variant_of: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string));
const parse = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : (v as T));
const rowVideo = (r: Record<string, unknown>): VideoProject => ({
  ...(r as unknown as VideoProject),
  spec: parse<VideoSpec>(r.spec),
  history: parse<VideoSpec[]>(r.history) ?? [],
  created_at: iso(r.created_at),
  updated_at: iso(r.updated_at),
});

export async function createVideoProject(
  businessId: string,
  p: { title: string; spec: VideoSpec; idea?: string; reference?: Record<string, unknown> | null; variant_of?: string },
): Promise<VideoProject> {
  const db = await getDb();
  const id = newId("vid");
  const [r] = await db.query(
    "insert into video_projects (id, business_id, title, spec, idea, reference, variant_of) values ($1, $2, $3, $4, $5, $6, $7) returning *",
    [id, businessId, p.title.slice(0, 120), JSON.stringify(p.spec), p.idea ?? null, p.reference ? JSON.stringify(p.reference) : null, p.variant_of ?? null],
  );
  return rowVideo(r);
}

/** businessId חובה כשהבקשה מגיעה מהמודל או מכפתור: פרויקט של עסק אחר לא נמצא */
export async function getVideoProject(id: string, businessId?: string): Promise<VideoProject | null> {
  const db = await getDb();
  const [r] = businessId
    ? await db.query("select * from video_projects where id = $1 and business_id = $2", [id, businessId])
    : await db.query("select * from video_projects where id = $1", [id]);
  return r ? rowVideo(r) : null;
}

export async function listVideoProjects(businessId: string, limit = 30): Promise<VideoProject[]> {
  const db = await getDb();
  const rows = await db.query("select * from video_projects where business_id = $1 order by updated_at desc limit $2", [businessId, limit]);
  return rows.map(rowVideo);
}

const HISTORY_MAX = 15;

/** שמירת גרסה חדשה. הקודמת נכנסת להיסטוריה (עד 15 אחורה) לביטול */
export async function saveVideoSpec(id: string, spec: VideoSpec, opts: { keepHistory?: boolean } = {}): Promise<VideoProject> {
  const db = await getDb();
  const cur = await getVideoProject(id);
  if (!cur) throw new Error("הפרויקט לא נמצא");
  const history = opts.keepHistory === false ? cur.history : [...cur.history, cur.spec].slice(-HISTORY_MAX);
  const status = cur.status === "rendering" ? "rendering" : "draft";
  const [r] = await db.query("update video_projects set spec = $2, history = $3, status = $4, updated_at = now() where id = $1 returning *", [
    id,
    JSON.stringify(spec),
    JSON.stringify(history),
    opts.keepHistory === false ? cur.status : status,
  ]);
  return rowVideo(r);
}

/** ביטול: חוזרים לגרסה הקודמת */
export async function undoVideoSpec(id: string): Promise<VideoProject | null> {
  const cur = await getVideoProject(id);
  if (!cur || !cur.history.length) return null;
  const prev = cur.history[cur.history.length - 1];
  const db = await getDb();
  const [r] = await db.query("update video_projects set spec = $2, history = $3, status = 'draft', updated_at = now() where id = $1 returning *", [
    id,
    JSON.stringify(prev),
    JSON.stringify(cur.history.slice(0, -1)),
  ]);
  return rowVideo(r);
}

type Patch = Partial<Pick<VideoProject, "title" | "status" | "output_asset_id" | "poster_asset_id" | "qa" | "perf" | "error" | "reference">>;
const JSON_COLS = new Set(["qa", "perf", "reference"]);

export async function updateVideoProject(id: string, patch: Patch): Promise<void> {
  const keys = Object.keys(patch) as (keyof Patch)[];
  if (!keys.length) return;
  const db = await getDb();
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  await db.query(`update video_projects set ${sets}, updated_at = now() where id = $1`, [
    id,
    ...keys.map((k) => (JSON_COLS.has(k) && patch[k] != null ? JSON.stringify(patch[k]) : (patch[k] ?? null))),
  ]);
}

/** תפיסה אטומית לרינדור: בקשה אחת בכל רגע (רינדור תקוע מעל 10 דקות משתחרר) */
export async function claimVideoRender(id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query(
    "update video_projects set status = 'rendering', error = null, updated_at = now() where id = $1 and (status <> 'rendering' or updated_at < now() - interval '10 minutes') returning id",
    [id],
  );
  return rows.length > 0;
}

/** פרויקטים שמחכים לקטעי AI (נבדקים אחרי כל שיחה ובקרון) */
export async function videoProjectsWaitingForAi(businessId?: string): Promise<VideoProject[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from video_projects where ${businessId ? "business_id = $1 and" : ""} status <> 'rendering'
       and spec::text like '%"ai_status":"pending"%' and updated_at > now() - interval '2 days' order by updated_at limit 20`,
    businessId ? [businessId] : [],
  );
  return rows.map(rowVideo).filter((p) => p.spec.scenes.some((s) => s.ai_status === "pending"));
}

/** כמה קטעי AI נוצרו החודש (מכסה חודשית בפרימיום) */
export async function aiClipsThisMonth(businessId: string): Promise<number> {
  const db = await getDb();
  const [r] = await db.query(
    "select count(*)::int as n from usage_events where business_id = $1 and kind = 'ai_clip' and created_at >= date_trunc('month', now())",
    [businessId],
  );
  return Number(r?.n ?? 0);
}

export async function saveVideoPrefs(businessId: string, prefs: VideoPrefs): Promise<void> {
  await updateProfile(businessId, { video_prefs: prefs });
}

/** סרטונים שעלו בקמפיינים, לעדכון ביצועים */
export async function videoProjectsWithOutput(businessId: string): Promise<VideoProject[]> {
  const db = await getDb();
  const rows = await db.query("select * from video_projects where business_id = $1 and output_asset_id is not null order by updated_at desc limit 40", [businessId]);
  return rows.map(rowVideo);
}

// ---------- העלאה בחלקים ----------

export const MAX_UPLOAD_BYTES = 80_000_000;

export async function startUpload(businessId: string, filename: string, mime: string, size: number): Promise<string> {
  if (size > MAX_UPLOAD_BYTES) throw new Error(`הקובץ גדול מדי (עד ${MAX_UPLOAD_BYTES / 1e6}MB)`);
  const db = await getDb();
  const id = newId("upl");
  // העלאות ישנות שלא הסתיימו נמחקות
  await db.query("delete from uploads where created_at < now() - interval '1 day'");
  await db.query("insert into uploads (id, business_id, filename, mime, size) values ($1, $2, $3, $4, $5)", [id, businessId, filename.slice(0, 200), mime, size]);
  return id;
}

/** העסק שההעלאה שייכת אליו (לבדיקת הרשאה) */
export async function uploadBusiness(id: string): Promise<string | null> {
  const db = await getDb();
  const [r] = await db.query("select business_id from uploads where id = $1", [id]);
  return r ? String(r.business_id) : null;
}

export async function appendUpload(id: string, chunk: Uint8Array): Promise<number> {
  const db = await getDb();
  const [r] = await db.query("update uploads set data = data || $2 where id = $1 and length(data) + $3 <= size returning length(data) as n", [id, chunk, chunk.byteLength]);
  if (!r) throw new Error("ההעלאה לא נמצאה או גדולה מהצפוי");
  return Number(r.n);
}

export async function finishUpload(id: string): Promise<{ business_id: string; filename: string; mime: string; data: Uint8Array } | null> {
  const db = await getDb();
  const [r] = await db.query("delete from uploads where id = $1 returning business_id, filename, mime, size, data", [id]);
  if (!r) return null;
  const data = new Uint8Array(r.data as Uint8Array);
  if (data.byteLength !== Number(r.size)) throw new Error("ההעלאה לא הושלמה (חסרים חלקים)");
  return { business_id: String(r.business_id), filename: String(r.filename ?? ""), mime: String(r.mime), data };
}
