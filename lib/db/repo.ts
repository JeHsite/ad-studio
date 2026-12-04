/* eslint-disable @typescript-eslint/no-explicit-any */
import { getDb, newId } from "./client";

// ---------- טיפוסים ----------

export interface BusinessProfile {
  what_we_sell?: string;
  products?: { name: string; price?: number; url?: string; image?: string }[];
  audience?: string;
  area?: string;
  tone?: string;
  offers?: string;
  forbidden?: string[];        // מילים והבטחות אסורות
  links?: { website?: string; landing?: string; facebook?: string; instagram?: string; whatsapp?: string };
  brand_color?: string;
  logo_asset_id?: string | null;
  /** איפה ובאיזה גודל הלוגו מופיע על כל תמונה וסרטון (ברירת מחדל: למעלה משמאל, 16%) */
  logo_placement?: import("../compose-core").LogoPlacement;
  notes?: string[];            // "סער, תזכור את זה"
  website_scan_at?: string;
  onboarded_at?: string;       // סיום שיחת ההיכרות
  meta_ready_at?: string;      // כל בדיקות החיבור ל-Meta עברו
  google_review_url?: string;  // קישור לכתיבת ביקורת בגוגל
  /** מה הסוכן למד על הטעם של העסק בסרטונים (מעריכות של בעל העסק ומביצועים). נבנה אוטומטית */
  video_prefs?: VideoPrefs;
}

export interface VideoPrefs {
  /** כמה פעמים כל סוג עריכה נעשה, כדי לזהות דפוס (2 ומעלה = העדפה) */
  counts?: Record<string, number>;
  voice?: "female" | "male";
  music?: string;
  pace?: "faster" | "slower";
  captions?: boolean;
  font?: "Heebo" | "Frank Ruhl Libre";
  /** לקחים מביצועים: מה עבד ומה לא, במשפטים קצרים */
  lessons?: string[];
  updated_at?: string;
}

export interface BusinessMeta {
  ad_account_id?: string;      // act_123...
  page_id?: string;
  ig_user_id?: string;
  dataset_id?: string;         // Pixel / Dataset לשליחת המרות (סגירות) ל-Meta
  social_profile_id?: string;  // הפרופיל של הלקוח ב-Zernio (פרסום לכל הרשתות)
}

export type PackageName = "basic" | "premium";

export interface BusinessSettings {
  max_daily_budget?: number;   // תקרה שהסוכן לא יכול להציע מעליה
  weekly_report?: boolean;
  package?: PackageName;       // ברירת מחדל: basic
  monthly_cost_cap_ils?: number; // תקרת עלות פנימית (Claude + AI). מעליה עוברים למודל זול ומתריעים
}

export interface Business {
  id: string;
  name: string;
  owner_phones: string[];
  profile: BusinessProfile;
  meta: BusinessMeta;
  settings: BusinessSettings;
  last_inbound_at: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: number;
  role: "user" | "assistant" | "system";
  text: string;
  channel: string;
  extra: MessageExtra;
  created_at: string;
}

export interface MessageExtra {
  image_asset_id?: string;
  video_asset_id?: string;
  buttons?: { id: string; title: string }[];
}

export interface PendingAction<T = Record<string, unknown>> {
  id: string;
  business_id: string;
  type: "campaign_launch" | "budget_change" | "post_publish" | "content_week";
  payload: T;
  status: "pending" | "approved" | "rejected" | "executed" | "failed" | "expired";
  result: Record<string, unknown> | null;
  created_at: string;
}

export interface Campaign {
  id: string;
  business_id: string;
  meta_campaign_id: string | null;
  meta_adset_id: string | null;
  name: string;
  objective: string;
  status: string;
  daily_budget: number;
  data: Record<string, unknown>;
  created_at: string;
}

export interface Lead {
  id: string;
  business_id: string;
  source: string;
  data: Record<string, unknown>;
  status: "new" | "open" | "won" | "lost";
  deal_value: number | null;
  closed_at: string | null;
  followup_sent_at: string | null;
  capi_sent: boolean;
  created_at: string;
}

export interface UsageEvent {
  kind: "agent_turn" | "image" | "transcribe" | "video" | "ai_clip" | "tts" | "music" | "video_qa" | "video_plan" | "design_assist";
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  web_searches?: number;
  cost_usd: number;
}

export interface ScheduledPost {
  id: string;
  business_id: string;
  scheduled_for: string;      // YYYY-MM-DD
  text: string;
  asset_id: string | null;
  platforms: ("facebook" | "instagram")[];
  status: "draft" | "approved" | "published" | "failed" | "cancelled";
  result: Record<string, unknown> | null;
  created_at: string;
}

export interface Task {
  id: string;
  business_id: string;
  text: string;
  due_at: string | null;
  status: "open" | "sending" | "sent" | "done" | "failed";
  created_at: string;
}

export const normalizePhone = (p: string) => p.replace(/\D/g, "").replace(/^0(?=5)/, "972");

const toIso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));
/**
 * אובייקט JSON גם מנתונים שנפגמו (באג קידוד כפול): טקסט שמכיל JSON, או רשימה של עדכונים שהצטברו
 * במקום להתמזג. מאחדים לפי הסדר, כך שהעדכון האחרון גובר.
 */
export function jsonObject<T extends object>(v: unknown): T {
  let x = v;
  if (typeof x === "string") {
    try {
      x = JSON.parse(x);
    } catch {
      return {} as T;
    }
  }
  if (Array.isArray(x)) return x.reduce<Record<string, unknown>>((acc, el) => ({ ...acc, ...jsonObject<Record<string, unknown>>(el) }), {}) as T;
  return (x && typeof x === "object" ? x : {}) as T;
}

function rowBusiness(r: Record<string, unknown>): Business {
  return {
    ...(r as unknown as Business),
    profile: jsonObject<BusinessProfile>(r.profile),
    meta: jsonObject<BusinessMeta>(r.meta),
    settings: jsonObject<BusinessSettings>(r.settings),
    last_inbound_at: toIso(r.last_inbound_at),
    created_at: toIso(r.created_at)!,
  };
}

// ---------- עסקים ----------

export async function listBusinesses(): Promise<Business[]> {
  const db = await getDb();
  return (await db.query("select * from businesses order by created_at desc")).map(rowBusiness);
}

export async function getBusiness(id: string): Promise<Business | null> {
  const db = await getDb();
  const [r] = await db.query("select * from businesses where id = $1", [id]);
  return r ? rowBusiness(r) : null;
}

export async function findBusinessByPhone(phone: string): Promise<Business | null> {
  const db = await getDb();
  const [r] = await db.query("select * from businesses where $1 = any(owner_phones) limit 1", [normalizePhone(phone)]);
  return r ? rowBusiness(r) : null;
}

export async function createBusiness(input: { name: string; owner_phones?: string[]; profile?: BusinessProfile; meta?: BusinessMeta }): Promise<Business> {
  const db = await getDb();
  const id = newId("biz");
  const [r] = await db.query(
    "insert into businesses (id, name, owner_phones, profile, meta) values ($1, $2, $3, $4, $5) returning *",
    [id, input.name, (input.owner_phones ?? []).map(normalizePhone), input.profile ?? {}, input.meta ?? {}],
  );
  return rowBusiness(r);
}

/** מיזוג רדוד לתוך תיק העסק (לא מוחק שדות שלא נשלחו) */
export async function updateProfile(id: string, patch: Partial<BusinessProfile>): Promise<Business> {
  const db = await getDb();
  const [r] = await db.query("update businesses set profile = profile || $2::jsonb where id = $1 returning *", [id, JSON.stringify(patch)]);
  return rowBusiness(r);
}

/** לוגו מהאתר: רק אם לעסק עוד אין לוגו (לא דורסים לוגו שהועלה ידנית בינתיים) */
export async function setLogoIfMissing(id: string, assetId: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query(
    `update businesses set profile = profile || jsonb_build_object('logo_asset_id', $2::text)
      where id = $1 and coalesce(profile->>'logo_asset_id', '') = '' returning id`,
    [id, assetId],
  );
  return rows.length > 0;
}

export async function addNote(id: string, note: string): Promise<void> {
  const db = await getDb();
  await db.query(
    `update businesses set profile = jsonb_set(profile, '{notes}', coalesce(profile->'notes', '[]'::jsonb) || to_jsonb($2::text)) where id = $1`,
    [id, note],
  );
}

export async function updateBusiness(id: string, patch: { name?: string; owner_phones?: string[]; meta?: BusinessMeta; settings?: BusinessSettings }): Promise<Business> {
  const db = await getDb();
  const [r] = await db.query(
    `update businesses set
       name = coalesce($2, name),
       owner_phones = coalesce($3, owner_phones),
       meta = meta || coalesce($4::jsonb, '{}'::jsonb),
       settings = settings || coalesce($5::jsonb, '{}'::jsonb)
     where id = $1 returning *`,
    [
      id,
      patch.name ?? null,
      patch.owner_phones ? patch.owner_phones.map(normalizePhone) : null,
      patch.meta ? JSON.stringify(patch.meta) : null,
      patch.settings ? JSON.stringify(patch.settings) : null,
    ],
  );
  return rowBusiness(r);
}

export async function touchInbound(id: string): Promise<void> {
  const db = await getDb();
  await db.query("update businesses set last_inbound_at = now() where id = $1", [id]);
}

// ---------- הודעות ----------

export async function addMessage(businessId: string, role: ChatMessage["role"], text: string, channel = "whatsapp", extra: MessageExtra = {}): Promise<void> {
  const db = await getDb();
  await db.query("insert into messages (business_id, role, text, channel, extra) values ($1, $2, $3, $4, $5)", [businessId, role, text, channel, extra]);
}

/** מבטל סימון של אירוע שהטיפול בו נכשל, כדי שאפשר יהיה לטפל בו שוב */
export async function releaseEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.query("delete from processed_events where id = $1", [id]);
}

/**
 * נעילה לכל עסק שעובדת בין מופעי שרת (Vercel מריץ כמה במקביל).
 * מחזיר true אם נרכשה. נעילה שפג תוקפה (שרת שנפל באמצע) נלקחת אוטומטית.
 */
export async function tryLock(businessId: string, holder: string, ttlSec = 280): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query(
    `insert into business_locks (business_id, locked_until, holder) values ($1, now() + make_interval(secs => $3), $2)
     on conflict (business_id) do update set locked_until = excluded.locked_until, holder = excluded.holder
       where business_locks.locked_until < now()
     returning holder`,
    [businessId, holder, ttlSec],
  );
  return rows.length > 0;
}

export async function unlock(businessId: string, holder: string): Promise<void> {
  const db = await getDb();
  await db.query("delete from business_locks where business_id = $1 and holder = $2", [businessId, holder]);
}

/** true אם האירוע חדש (ומסמן אותו), false אם כבר טופל */
export async function claimEvent(id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query("insert into processed_events (id) values ($1) on conflict (id) do nothing returning id", [id]);
  return rows.length > 0;
}

export async function recentMessages(businessId: string, limit = 30): Promise<ChatMessage[]> {
  const db = await getDb();
  const rows = await db.query("select * from messages where business_id = $1 order by id desc limit $2", [businessId, limit]);
  return rows.reverse().map((r) => ({ ...(r as unknown as ChatMessage), id: Number(r.id), created_at: toIso(r.created_at)! }));
}

// ---------- נכסים (תמונות, לוגו, מודעות) ----------

export interface AssetInfo {
  id: string;
  kind: string;
  mime: string;
  meta: Record<string, unknown>;
  created_at: string;
}

export async function saveAsset(businessId: string, kind: string, mime: string, data: Uint8Array, meta: Record<string, unknown> = {}): Promise<string> {
  const db = await getDb();
  const id = newId("ast");
  await db.query("insert into assets (id, business_id, kind, mime, data, meta) values ($1, $2, $3, $4, $5, $6)", [id, businessId, kind, mime, data, meta]);
  return id;
}

/** businessId: כשמגיע מבחוץ (המודל, כפתור) חובה לוודא שהנכס שייך לעסק */
export async function getAsset(id: string, businessId?: string): Promise<(AssetInfo & { business_id: string; data: Uint8Array }) | null> {
  const db = await getDb();
  const [r] = businessId
    ? await db.query("select * from assets where id = $1 and business_id = $2", [id, businessId])
    : await db.query("select * from assets where id = $1", [id]);
  if (!r) return null;
  return { ...(r as any), data: new Uint8Array(r.data as Uint8Array), created_at: toIso(r.created_at)! };
}

export async function listAssets(businessId: string, kind?: string): Promise<AssetInfo[]> {
  const db = await getDb();
  const rows = await db.query(
    `select id, kind, mime, meta, created_at from assets where business_id = $1 ${kind ? "and kind = $2" : ""} order by created_at desc limit 50`,
    kind ? [businessId, kind] : [businessId],
  );
  return rows.map((r) => ({ ...(r as unknown as AssetInfo), created_at: toIso(r.created_at)! }));
}

export async function setAssetKind(id: string, kind: string): Promise<void> {
  const db = await getDb();
  await db.query("update assets set kind = $2 where id = $1", [id, kind]);
}

// ---------- פעולות שממתינות לאישור ----------

export async function createPending<T extends Record<string, unknown>>(businessId: string, type: PendingAction["type"], payload: T): Promise<PendingAction<T>> {
  const db = await getDb();
  const id = newId("act");
  const [r] = await db.query("insert into pending_actions (id, business_id, type, payload) values ($1, $2, $3, $4) returning *", [id, businessId, type, payload]);
  return { ...(r as any), created_at: toIso(r.created_at)! };
}

export async function getPending(id: string): Promise<PendingAction | null> {
  const db = await getDb();
  const [r] = await db.query("select * from pending_actions where id = $1", [id]);
  return r ? { ...(r as any), created_at: toIso(r.created_at)! } : null;
}

export async function listPending(businessId: string, status?: PendingAction["status"]): Promise<PendingAction[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from pending_actions where business_id = $1 ${status ? "and status = $2" : ""} order by created_at desc limit 30`,
    status ? [businessId, status] : [businessId],
  );
  return rows.map((r) => ({ ...(r as any), created_at: toIso(r.created_at)! }));
}

/** מעבר סטטוס אטומי: מחזיר null אם הפעולה כבר טופלה (מונע לחיצה כפולה על "אשר") */
export async function transitionPending(id: string, from: PendingAction["status"], to: PendingAction["status"], result?: Record<string, unknown>): Promise<PendingAction | null> {
  const db = await getDb();
  const [r] = await db.query(
    "update pending_actions set status = $3, result = coalesce($4::jsonb, result), decided_at = now() where id = $1 and status = $2 returning *",
    [id, from, to, result ? JSON.stringify(result) : null],
  );
  return r ? { ...(r as any), created_at: toIso(r.created_at)! } : null;
}

// ---------- קמפיינים ----------

export async function saveCampaign(c: Omit<Campaign, "id" | "created_at">): Promise<Campaign> {
  const db = await getDb();
  const id = newId("cmp");
  const [r] = await db.query(
    `insert into campaigns (id, business_id, meta_campaign_id, meta_adset_id, name, objective, status, daily_budget, data)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [id, c.business_id, c.meta_campaign_id, c.meta_adset_id, c.name, c.objective, c.status, c.daily_budget, c.data],
  );
  return { ...(r as any), daily_budget: Number(r.daily_budget), created_at: toIso(r.created_at)! };
}

export async function listCampaigns(businessId: string): Promise<Campaign[]> {
  const db = await getDb();
  const rows = await db.query("select * from campaigns where business_id = $1 order by created_at desc", [businessId]);
  return rows.map((r) => ({ ...(r as any), daily_budget: Number(r.daily_budget), created_at: toIso(r.created_at)! }));
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  const db = await getDb();
  const [r] = await db.query("select * from campaigns where id = $1", [id]);
  return r ? { ...(r as any), daily_budget: Number(r.daily_budget), created_at: toIso(r.created_at)! } : null;
}

export async function updateCampaign(id: string, patch: { status?: string; daily_budget?: number }): Promise<void> {
  const db = await getDb();
  await db.query("update campaigns set status = coalesce($2, status), daily_budget = coalesce($3, daily_budget) where id = $1", [id, patch.status ?? null, patch.daily_budget ?? null]);
}

// ---------- לידים ----------

function rowLead(r: Record<string, unknown>): Lead {
  return {
    ...(r as any),
    deal_value: r.deal_value == null ? null : Number(r.deal_value),
    closed_at: toIso(r.closed_at),
    followup_sent_at: toIso(r.followup_sent_at),
    created_at: toIso(r.created_at)!,
  };
}

export async function saveLead(businessId: string, source: string, data: Record<string, unknown>): Promise<Lead> {
  const db = await getDb();
  const id = newId("lead");
  const [r] = await db.query("insert into leads (id, business_id, source, data) values ($1, $2, $3, $4) returning *", [id, businessId, source, data]);
  return rowLead(r);
}

export async function getLead(id: string): Promise<Lead | null> {
  const db = await getDb();
  const [r] = await db.query("select * from leads where id = $1", [id]);
  return r ? rowLead(r) : null;
}

export async function updateLead(id: string, businessId: string, patch: { status?: Lead["status"]; deal_value?: number | null; followup_sent?: boolean; capi_sent?: boolean }): Promise<Lead | null> {
  const db = await getDb();
  const [r] = await db.query(
    `update leads set
       status = coalesce($3, status),
       deal_value = case when $4::boolean then $5::numeric else deal_value end,
       closed_at = case when $3 in ('won', 'lost') then coalesce(closed_at, now()) when $3 in ('new', 'open') then null else closed_at end,
       followup_sent_at = case when $6::boolean then now() else followup_sent_at end,
       capi_sent = coalesce($7, capi_sent)
     where id = $1 and business_id = $2 returning *`,
    [id, businessId, patch.status ?? null, patch.deal_value !== undefined, patch.deal_value ?? null, patch.followup_sent ?? false, patch.capi_sent ?? null],
  );
  return r ? rowLead(r) : null;
}

/** לידים שעברו יממה ועוד לא שאלנו עליהם (למעקב סגירה) */
export async function leadsNeedingFollowup(businessId?: string): Promise<Lead[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from leads where status in ('new', 'open') and created_at < now() - interval '20 hours'
       and (followup_sent_at is null or followup_sent_at < now() - interval '3 days')
       and created_at > now() - interval '30 days' ${businessId ? "and business_id = $1" : ""}
     order by created_at limit 50`,
    businessId ? [businessId] : [],
  );
  return rows.map(rowLead);
}

export async function leadStats(businessId: string, sinceIso: string, untilIso?: string) {
  const db = await getDb();
  const [r] = await db.query(
    `select count(*)::int as total,
            count(*) filter (where status = 'won')::int as won,
            count(*) filter (where status = 'lost')::int as lost,
            coalesce(sum(deal_value) filter (where status = 'won'), 0)::float as revenue
     from leads where business_id = $1 and created_at >= $2 and created_at < coalesce($3::timestamptz, now() + interval '1 day')`,
    [businessId, sinceIso, untilIso ?? null],
  );
  return r as { total: number; won: number; lost: number; revenue: number };
}

// ---------- עלויות ----------

export async function recordUsage(businessId: string, e: UsageEvent): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into usage_events (business_id, kind, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, cost_usd)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [businessId, e.kind, e.model ?? null, e.input_tokens ?? 0, e.output_tokens ?? 0, e.cache_read_tokens ?? 0, e.cache_write_tokens ?? 0, e.web_searches ?? 0, e.cost_usd],
  );
}

/** עלות החודש הנוכחי בדולרים, לפי סוג */
export async function monthUsage(businessId: string): Promise<{ total_usd: number; by_kind: Record<string, number>; turns: number }> {
  const db = await getDb();
  const rows = await db.query(
    `select kind, sum(cost_usd)::float as usd, count(*)::int as n from usage_events
     where business_id = $1 and created_at >= date_trunc('month', now()) group by kind`,
    [businessId],
  );
  const by_kind: Record<string, number> = {};
  let total_usd = 0;
  let turns = 0;
  for (const r of rows as { kind: string; usd: number; n: number }[]) {
    by_kind[r.kind] = r.usd;
    total_usd += r.usd;
    if (r.kind === "agent_turn") turns = r.n;
  }
  return { total_usd, by_kind, turns };
}

export async function turnsLastHour(businessId: string): Promise<number> {
  const db = await getDb();
  const [r] = await db.query("select count(*)::int as n from usage_events where business_id = $1 and kind = 'agent_turn' and created_at > now() - interval '1 hour'", [businessId]);
  return (r as { n: number }).n;
}

export async function allMonthUsage(): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.query(
    "select business_id, sum(cost_usd)::float as usd from usage_events where created_at >= date_trunc('month', now()) group by business_id",
  );
  return Object.fromEntries((rows as { business_id: string; usd: number }[]).map((r) => [r.business_id, r.usd]));
}

// ---------- לוח תוכן ----------

function rowPost(r: Record<string, unknown>): ScheduledPost {
  const d = r.scheduled_for;
  return {
    ...(r as any),
    scheduled_for: d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10),
    created_at: toIso(r.created_at)!,
  };
}

export async function createScheduledPost(businessId: string, p: { scheduled_for: string; text: string; asset_id?: string; platforms: ScheduledPost["platforms"] }): Promise<ScheduledPost> {
  const db = await getDb();
  const id = newId("post");
  const [r] = await db.query(
    "insert into scheduled_posts (id, business_id, scheduled_for, text, asset_id, platforms) values ($1, $2, $3, $4, $5, $6) returning *",
    [id, businessId, p.scheduled_for, p.text, p.asset_id ?? null, p.platforms],
  );
  return rowPost(r);
}

export async function listScheduledPosts(businessId: string, ids?: string[]): Promise<ScheduledPost[]> {
  const db = await getDb();
  const rows = ids
    ? await db.query("select * from scheduled_posts where business_id = $1 and id = any($2) order by scheduled_for", [businessId, ids])
    : await db.query("select * from scheduled_posts where business_id = $1 order by scheduled_for desc limit 60", [businessId]);
  return rows.map(rowPost);
}

export async function setScheduledPostsStatus(businessId: string, ids: string[], from: ScheduledPost["status"], to: ScheduledPost["status"]): Promise<number> {
  const db = await getDb();
  const rows = await db.query("update scheduled_posts set status = $4 where business_id = $1 and id = any($2) and status = $3 returning id", [businessId, ids, from, to]);
  return rows.length;
}

/** פוסטים מאושרים שהגיע יומם (שעון ישראל) */
export async function duePosts(): Promise<ScheduledPost[]> {
  const db = await getDb();
  const rows = await db.query(
    "select * from scheduled_posts where status = 'approved' and scheduled_for <= (now() at time zone 'Asia/Jerusalem')::date order by scheduled_for limit 50",
  );
  return rows.map(rowPost);
}

export async function claimPost(id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query("update scheduled_posts set status = 'publishing' where id = $1 and status = 'approved' returning id", [id]);
  return rows.length > 0;
}

export async function markPost(id: string, status: ScheduledPost["status"], result: Record<string, unknown>): Promise<void> {
  const db = await getDb();
  await db.query("update scheduled_posts set status = $2, result = $3 where id = $1", [id, status, result]);
}

export async function listLeads(businessId: string, sinceIso?: string): Promise<Lead[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from leads where business_id = $1 ${sinceIso ? "and created_at >= $2" : ""} order by created_at desc limit 100`,
    sinceIso ? [businessId, sinceIso] : [businessId],
  );
  return rows.map(rowLead);
}

export async function findBusinessByPage(pageId: string): Promise<Business | null> {
  const db = await getDb();
  const [r] = await db.query("select * from businesses where meta->>'page_id' = $1 limit 1", [pageId]);
  return r ? rowBusiness(r) : null;
}

// ---------- משימות ותזכורות ----------

export async function createTask(businessId: string, text: string, dueAt: string | null): Promise<Task> {
  const db = await getDb();
  const id = newId("task");
  const [r] = await db.query("insert into tasks (id, business_id, text, due_at) values ($1, $2, $3, $4) returning *", [id, businessId, text, dueAt]);
  return { ...(r as any), due_at: toIso(r.due_at), created_at: toIso(r.created_at)! };
}

export async function listTasks(businessId: string, status: Task["status"] | "all" = "open"): Promise<Task[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from tasks where business_id = $1 ${status === "all" ? "" : "and status = $2"} order by due_at nulls last, created_at limit 50`,
    status === "all" ? [businessId] : [businessId, status],
  );
  return rows.map((r) => ({ ...(r as any), due_at: toIso(r.due_at), created_at: toIso(r.created_at)! }));
}

export async function setTaskStatus(id: string, businessId: string, status: Task["status"]): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query("update tasks set status = $3 where id = $1 and business_id = $2 returning id", [id, businessId, status]);
  return rows.length > 0;
}

/** תפיסה אטומית של תזכורת לפני שליחה: רק מי שתפס שולח (מונע כפילות כשהקרון רץ פעמיים) */
export async function claimTask(id: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query("update tasks set status = 'sending', attempts = attempts + 1 where id = $1 and status = 'open' returning id", [id]);
  return rows.length > 0;
}

export async function finishTask(id: string, ok: boolean): Promise<void> {
  const db = await getDb();
  // כשל: חוזרת ל-open לניסיון הבא, עד 3 ניסיונות
  await db.query(
    `update tasks set status = case when $2 then 'sent' when attempts >= 3 then 'failed' else 'open' end where id = $1`,
    [id, ok],
  );
}

/** תזכורות שהגיע זמנן, בכל העסקים (לקרון) */
export async function dueReminders(businessId?: string): Promise<Task[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from tasks where status = 'open' and due_at is not null and due_at <= now() ${businessId ? "and business_id = $1" : ""} order by due_at limit 100`,
    businessId ? [businessId] : [],
  );
  return rows.map((r) => ({ ...(r as any), due_at: toIso(r.due_at), created_at: toIso(r.created_at)! }));
}

// ---------- יומן פעילות ----------

export type ActivityKind = "ad" | "video" | "post" | "pause" | "campaign" | "lead_forwarded" | "video_approved";

export async function logActivity(businessId: string, kind: ActivityKind, meta: Record<string, unknown> = {}): Promise<void> {
  const db = await getDb();
  await db.query("insert into activity (business_id, kind, meta) values ($1, $2, $3)", [businessId, kind, meta]);
}

export async function workSummary(businessId: string, sinceIso: string, untilIso?: string) {
  const db = await getDb();
  const rows = (await db.query(
    `select kind, count(*)::int as n from activity where business_id = $1 and created_at >= $2 and created_at < coalesce($3::timestamptz, now() + interval '1 day') group by kind`,
    [businessId, sinceIso, untilIso ?? null],
  )) as { kind: ActivityKind; n: number }[];
  const n = (k: ActivityKind) => rows.find((r) => r.kind === k)?.n ?? 0;
  return { ads: n("ad"), videos: n("video"), posts: n("post"), paused: n("pause"), campaigns: n("campaign"), leads_forwarded: n("lead_forwarded") };
}

/** נכסים שנוצרו בטווח (לדף הלקוח: המודעות האחרונות) */
export async function assetsCreated(businessId: string, kinds: string[], sinceIso: string, untilIso: string, limit = 6): Promise<AssetInfo[]> {
  const db = await getDb();
  const rows = await db.query(
    "select id, kind, mime, meta, created_at from assets where business_id = $1 and kind = any($2) and created_at >= $3 and created_at < $4 order by created_at desc limit $5",
    [businessId, kinds, sinceIso, untilIso, limit],
  );
  return rows.map((r) => ({ ...(r as any), created_at: toIso(r.created_at)! }));
}

/** תור "דורש תשומת לב" לכל הלקוחות, לדשבורד */
const ACTION_HE: Record<string, string> = { campaign_launch: "הפעלת קמפיין", budget_change: "שינוי תקציב", post_publish: "פרסום פוסט", content_week: "לוח תוכן" };
const actionHe = (t: string) => ACTION_HE[t] ?? t;

export async function attentionItems(): Promise<{ business_id: string; business: string; kind: string; text: string; at: string }[]> {
  const db = await getDb();
  const out: { business_id: string; business: string; kind: string; text: string; at: string }[] = [];
  const failed = await db.query(
    `select p.business_id, b.name, p.type, p.result, coalesce(p.decided_at, p.created_at) as at from pending_actions p join businesses b on b.id = p.business_id
     where p.status = 'failed' and p.created_at > now() - interval '14 days' order by at desc limit 20`,
  );
  for (const r of failed as any[]) out.push({ business_id: r.business_id, business: r.name, kind: "failed", text: `ביצוע נכשל (${actionHe(r.type)}): ${r.result?.error ?? ""}`, at: toIso(r.at)! });
  const stale = await db.query(
    `select p.business_id, b.name, p.type, p.created_at from pending_actions p join businesses b on b.id = p.business_id
     where p.status = 'pending' and p.created_at < now() - interval '48 hours' and p.created_at > now() - interval '72 hours'`,
  );
  for (const r of stale as any[]) out.push({ business_id: r.business_id, business: r.name, kind: "stale", text: `ממתין לאישור יותר מ-48 שעות (${actionHe(r.type)})`, at: toIso(r.created_at)! });
  const team = await db.query(
    `select m.business_id, b.name, m.text, m.created_at from messages m join businesses b on b.id = m.business_id
     where m.role = 'system' and m.created_at > now() - interval '48 hours' order by m.created_at desc limit 30`,
  );
  for (const r of team as any[]) out.push({ business_id: r.business_id, business: r.name, kind: "team", text: String(r.text).replace(/^\[לצוות\] /, ""), at: toIso(r.created_at)! });
  const quiet = await db.query(
    `select id, name, last_inbound_at, created_at from businesses
     where (last_inbound_at is null and created_at < now() - interval '3 days') or last_inbound_at < now() - interval '7 days'`,
  );
  for (const r of quiet as any[])
    out.push({ business_id: r.id, business: r.name, kind: "quiet", text: r.last_inbound_at ? "בעל העסק לא כתב לסוכן שבוע (סימן לנטישה?)" : "בעל העסק עוד לא התחיל לדבר עם הסוכן", at: toIso(r.last_inbound_at ?? r.created_at)! });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** שמירת מידע מינימלית (חוק הגנת הפרטיות): לידים ישנים מ-LEAD_RETENTION_DAYS נמחקים. ברירת מחדל: שנתיים */
export async function purgeOldLeads(days = Number(process.env.LEAD_RETENTION_DAYS || 730)): Promise<number> {
  if (!Number.isFinite(days) || days < 30) days = 730;
  const db = await getDb();
  const r = await db.query<{ id: string }>("delete from leads where created_at < now() - make_interval(days => $1::int) returning id", [Math.round(days)]);
  return r.length;
}
