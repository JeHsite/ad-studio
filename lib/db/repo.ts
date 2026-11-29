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
  logo_asset_id?: string;
  notes?: string[];            // "נוגה, תזכרי את זה"
  website_scan_at?: string;
}

export interface BusinessMeta {
  ad_account_id?: string;      // act_123...
  page_id?: string;
  ig_user_id?: string;
}

export interface BusinessSettings {
  max_daily_budget?: number;   // תקרה שהסוכן לא יכול להציע מעליה
  weekly_report?: boolean;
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
  buttons?: { id: string; title: string }[];
}

export interface PendingAction<T = Record<string, unknown>> {
  id: string;
  business_id: string;
  type: "campaign_launch" | "budget_change" | "post_publish";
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
  created_at: string;
}

export interface Task {
  id: string;
  business_id: string;
  text: string;
  due_at: string | null;
  status: "open" | "done" | "sent";
  created_at: string;
}

export const normalizePhone = (p: string) => p.replace(/\D/g, "").replace(/^0(?=5)/, "972");

const toIso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));
function rowBusiness(r: Record<string, unknown>): Business {
  return {
    ...(r as unknown as Business),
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

export async function getAsset(id: string): Promise<(AssetInfo & { business_id: string; data: Uint8Array }) | null> {
  const db = await getDb();
  const [r] = await db.query("select * from assets where id = $1", [id]);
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

export async function saveLead(businessId: string, source: string, data: Record<string, unknown>): Promise<Lead> {
  const db = await getDb();
  const id = newId("lead");
  const [r] = await db.query("insert into leads (id, business_id, source, data) values ($1, $2, $3, $4) returning *", [id, businessId, source, data]);
  return { ...(r as any), created_at: toIso(r.created_at)! };
}

export async function listLeads(businessId: string, sinceIso?: string): Promise<Lead[]> {
  const db = await getDb();
  const rows = await db.query(
    `select * from leads where business_id = $1 ${sinceIso ? "and created_at >= $2" : ""} order by created_at desc limit 100`,
    sinceIso ? [businessId, sinceIso] : [businessId],
  );
  return rows.map((r) => ({ ...(r as any), created_at: toIso(r.created_at)! }));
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

/** תזכורות שהגיע זמנן, בכל העסקים (לקרון) */
export async function dueReminders(): Promise<Task[]> {
  const db = await getDb();
  const rows = await db.query("select * from tasks where status = 'open' and due_at is not null and due_at <= now() order by due_at limit 100");
  return rows.map((r) => ({ ...(r as any), due_at: toIso(r.due_at), created_at: toIso(r.created_at)! }));
}
