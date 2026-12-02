/**
 * פרסום לכל הרשתות החברתיות דרך Zernio (לשעבר Late): API אחד ל-Instagram, TikTok, YouTube, Facebook,
 * LinkedIn, X, Threads, Pinterest, Google Business ועוד.
 * לכל לקוח של הסוכנות יש "פרופיל" משלו ב-Zernio, ובעל העסק מחבר אליו את החשבונות שלו בקישור OAuth.
 * בלי ZERNIO_API_KEY: מצב הדגמה (הכל נרשם, שום דבר לא יוצא), בדיוק כמו Meta בלי טוקן.
 * השדות לפי ה-SDK הרשמי (@getlatedev/node 0.2.x): Authorization: Bearer, /v1/profiles, /v1/connect/{platform},
 * /v1/accounts, /v1/media/presign, /v1/posts.
 */
import * as repo from "./db/repo";

export const SOCIAL_PLATFORMS = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "twitter", "threads", "pinterest", "googlebusiness", "bluesky"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const PLATFORM_HE: Record<SocialPlatform, string> = {
  instagram: "אינסטגרם",
  facebook: "פייסבוק",
  tiktok: "טיקטוק",
  youtube: "יוטיוב",
  linkedin: "לינקדאין",
  twitter: "X (טוויטר)",
  threads: "Threads",
  pinterest: "פינטרסט",
  googlebusiness: "גוגל לעסק",
  bluesky: "Bluesky",
};

/** רשתות שאי אפשר לפרסם בהן בלי מדיה מסוג מסוים */
const NEEDS_VIDEO: SocialPlatform[] = ["tiktok", "youtube"];
const NEEDS_MEDIA: SocialPlatform[] = ["instagram", "pinterest"];

const BASE = () => (process.env.ZERNIO_BASE_URL || "https://zernio.com/api").replace(/\/$/, "");
const key = () => process.env.ZERNIO_API_KEY || process.env.LATE_API_KEY || "";
export const socialConfigured = () => !!key();

async function api<T>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string | undefined> } = {}): Promise<T> {
  const u = new URL(BASE() + path);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v != null) u.searchParams.set(k, v);
  const res = await fetch(u, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${key()}`, "content-type": "application/json", accept: "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* לא JSON */
  }
  if (!res.ok) {
    const msg = (data as { error?: string; message?: string } | null)?.error ?? (data as { message?: string } | null)?.message ?? text.slice(0, 200);
    throw new Error(`Zernio ${res.status}: ${msg}`);
  }
  return data as T;
}

export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  username?: string;
  name?: string;
  picture?: string | null;
  url?: string;
  active: boolean;
  needs_reconnect: boolean;
}

/** הפרופיל של הלקוח ב-Zernio (נוצר בפעם הראשונה ונשמר בעסק) */
export async function ensureProfile(b: repo.Business): Promise<string> {
  if (b.meta.social_profile_id) return b.meta.social_profile_id;
  const r = await api<{ profile?: { _id?: string }; _id?: string }>("/v1/profiles", {
    body: { name: b.name.slice(0, 60), externalId: b.id, timezone: "Asia/Jerusalem", description: "נוצר על ידי סער" },
  });
  const id = r.profile?._id ?? r._id;
  if (!id) throw new Error("Zernio לא החזיר מזהה פרופיל");
  await repo.updateBusiness(b.id, { meta: { ...b.meta, social_profile_id: id } });
  return id;
}

/** קישור שבעל העסק פותח כדי לחבר את החשבון שלו ברשת (OAuth אצל הרשת עצמה) */
export async function connectLink(b: repo.Business, platform: SocialPlatform, redirectUrl?: string): Promise<string> {
  if (!socialConfigured()) throw new Error("חיבור רשתות דורש ZERNIO_API_KEY ב-Vercel (חשבון ב-zernio.com)");
  const profileId = await ensureProfile(b);
  const r = await api<{ authUrl?: string }>(`/v1/connect/${platform}`, {
    query: { profileId, redirect_url: redirectUrl, welcome: "true", brandName: process.env.BRAND_NAME || "סער" },
  });
  if (!r.authUrl) throw new Error("לא התקבל קישור חיבור");
  return r.authUrl;
}

export async function listAccounts(b: repo.Business): Promise<SocialAccount[]> {
  if (!socialConfigured() || !b.meta.social_profile_id) return [];
  const r = await api<{ accounts?: Record<string, unknown>[] }>("/v1/accounts", { query: { profileId: b.meta.social_profile_id } });
  return (r.accounts ?? [])
    .filter((a) => (SOCIAL_PLATFORMS as readonly string[]).includes(String(a.platform)))
    .map((a) => ({
      id: String(a._id),
      platform: a.platform as SocialPlatform,
      username: a.username as string | undefined,
      name: a.displayName as string | undefined,
      picture: (a.profilePicture as string | null) ?? null,
      url: a.profileUrl as string | undefined,
      active: a.isActive !== false,
      needs_reconnect: a.needsReconnection === true,
    }));
}

export async function disconnectAccount(accountId: string): Promise<void> {
  await api(`/v1/accounts/${encodeURIComponent(accountId)}`, { method: "DELETE" });
}

/** מעלה קובץ מהתיק (תמונה/סרטון) ל-Zernio ומחזיר כתובת ציבורית לפוסט */
async function uploadAsset(businessId: string, assetId: string): Promise<{ type: "image" | "video"; url: string }> {
  const a = await repo.getAsset(assetId, businessId);
  if (!a) throw new Error("הקובץ לא נמצא בתיק העסק");
  const ext = a.mime.split("/")[1]?.replace("jpeg", "jpg").replace("quicktime", "mov") ?? "bin";
  const p = await api<{ uploadUrl?: string; publicUrl?: string }>("/v1/media/presign", {
    body: { filename: `${assetId}.${ext}`, contentType: a.mime, size: a.data.byteLength },
  });
  if (!p.uploadUrl || !p.publicUrl) throw new Error("העלאת המדיה נכשלה");
  const put = await fetch(p.uploadUrl, { method: "PUT", body: Buffer.from(a.data), headers: { "Content-Type": a.mime }, signal: AbortSignal.timeout(180_000) });
  if (!put.ok) throw new Error(`העלאת המדיה נכשלה (${put.status})`);
  return { type: a.mime.startsWith("video/") ? "video" : "image", url: p.publicUrl };
}

export interface SocialDraft {
  text: string;
  platforms: SocialPlatform[];
  image_asset_id?: string;
  video_asset_id?: string;
  /** כותרת (יוטיוב / פינטרסט) */
  title?: string;
  /** "YYYY-MM-DD HH:mm" שעון ישראל. ריק = עכשיו */
  schedule_at?: string;
}

/** בדיקות לפני שליחה לאישור: מה חסר לכל רשת */
export function draftProblems(d: SocialDraft): string[] {
  const out: string[] = [];
  for (const p of d.platforms) {
    if (NEEDS_VIDEO.includes(p) && !d.video_asset_id) out.push(`${PLATFORM_HE[p]} מפרסם רק סרטונים`);
    if (NEEDS_MEDIA.includes(p) && !d.video_asset_id && !d.image_asset_id) out.push(`${PLATFORM_HE[p]} צריך תמונה או סרטון`);
  }
  if (d.platforms.includes("twitter") && d.text.length > 280) out.push("ב-X מוגבל ל-280 תווים");
  return out;
}

export interface PublishResult {
  demo: boolean;
  post_id?: string;
  status?: string;
  per_platform: { platform: SocialPlatform; ok: boolean; url?: string; error?: string }[];
  missing: SocialPlatform[];
}

/** מפרסם (או מתזמן) לכל הרשתות המחוברות. נקרא רק אחרי אישור של בעל העסק */
export async function publishSocial(b: repo.Business, d: SocialDraft): Promise<PublishResult> {
  if (!socialConfigured()) return { demo: true, per_platform: d.platforms.map((p) => ({ platform: p, ok: true })), missing: [] };
  const accounts = await listAccounts(b);
  const targets: { platform: SocialPlatform; accountId: string; platformSpecificData?: Record<string, unknown> }[] = [];
  const missing: SocialPlatform[] = [];
  for (const p of d.platforms) {
    const acc = accounts.find((a) => a.platform === p && a.active && !a.needs_reconnect);
    if (!acc) {
      missing.push(p);
      continue;
    }
    const specific: Record<string, unknown> | undefined =
      p === "tiktok"
        ? { privacyLevel: "PUBLIC_TO_EVERYONE", allowComment: true, allowDuet: true, allowStitch: true, contentPreviewConfirmed: true, expressConsentGiven: true }
        : p === "youtube"
          ? { title: (d.title || d.text.split("\n")[0]).slice(0, 100), visibility: "public", madeForKids: false }
          : p === "pinterest" && d.title
            ? { title: d.title.slice(0, 100) }
            : undefined;
    targets.push({ platform: p, accountId: acc.id, ...(specific ? { platformSpecificData: specific } : {}) });
  }
  if (!targets.length) return { demo: false, per_platform: [], missing };

  const mediaItems = [];
  if (d.video_asset_id) mediaItems.push(await uploadAsset(b.id, d.video_asset_id));
  else if (d.image_asset_id) mediaItems.push(await uploadAsset(b.id, d.image_asset_id));

  const { israelLocalToUtc } = await import("./time");
  const scheduledFor = d.schedule_at ? israelLocalToUtc(d.schedule_at) : null;
  const r = await api<{ post?: Record<string, unknown> }>("/v1/posts", {
    body: {
      content: d.text,
      ...(d.title ? { title: d.title } : {}),
      mediaItems,
      platforms: targets,
      ...(scheduledFor ? { scheduledFor, timezone: "Asia/Jerusalem" } : { publishNow: true }),
      metadata: { business_id: b.id, source: "saar" },
    },
  });
  const post = r.post ?? {};
  const plats = (post.platforms as Record<string, unknown>[] | undefined) ?? [];
  return {
    demo: false,
    post_id: post._id as string | undefined,
    status: post.status as string | undefined,
    per_platform: targets.map((t) => {
      const st = plats.find((x) => x.platform === t.platform) ?? {};
      return {
        platform: t.platform,
        ok: st.status !== "failed",
        url: (st.platformPostUrl as string) ?? undefined,
        error: (st.errorMessage as string) ?? (st.error as string) ?? undefined,
      };
    }),
    missing,
  };
}
