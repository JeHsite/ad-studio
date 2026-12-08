import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { getDb, newId } from "./db/client";

/**
 * חשבונות משתמשים: אימייל + סיסמה. הסיסמה נשמרת רק כ-scrypt עם salt אקראי.
 * הראשון שנרשם הוא בעל החשבון (עם קוד הקמה = ADMIN_PASSWORD), והשאר מצטרפים בהזמנה.
 */
const PARAMS = { N: 16384, r: 8, p: 1 };

function scrypt(pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(pw, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

export interface User {
  id: string;
  email: string;
  name: string;
  /** owner/staff = הסוכנות (רואים את כל הלקוחות). client = בעל עסק, רואה רק את business_id */
  role: "owner" | "staff" | "client";
  business_id: string | null;
  created_at: string;
  last_login_at: string | null;
  guide_seen_at: string | null;
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, PARAMS);
  return `scrypt$${PARAMS.N}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, salt, key] = stored.split("$");
  if (alg !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), expected.length, { ...PARAMS, N: Number(n) });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

/** מדיניות סיסמה פשוטה וברורה: לפחות 8 תווים, לא רק מספרים */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "הסיסמה צריכה לפחות 8 תווים";
  if (/^\d+$/.test(pw)) return "סיסמה רק ממספרים קלה לניחוש. כדאי להוסיף אותיות";
  if (pw.length > 200) return "הסיסמה ארוכה מדי";
  return null;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const rowUser = (r: Record<string, unknown>): User => ({
  id: String(r.id),
  email: String(r.email),
  name: String(r.name),
  role: r.role === "owner" ? "owner" : r.role === "client" ? "client" : "staff",
  business_id: r.role === "client" && r.business_id ? String(r.business_id) : null,
  created_at: iso(r.created_at) ?? "",
  last_login_at: iso(r.last_login_at),
  guide_seen_at: iso(r.guide_seen_at),
});

/** סימון שהמשתמש ראה את מדריך השימוש (כדי שהכניסה הראשונה תפתח אותו, והבאות לא) */
export async function markGuideSeen(id: string): Promise<void> {
  const db = await getDb();
  await db.query("update users set guide_seen_at = coalesce(guide_seen_at, now()) where id = $1", [id]);
}

export async function countUsers(): Promise<number> {
  const db = await getDb();
  const [r] = await db.query<{ n: number }>("select count(*)::int as n from users");
  return Number(r?.n ?? 0);
}

export async function getUser(id: string): Promise<User | null> {
  const db = await getDb();
  const [r] = await db.query("select * from users where id = $1", [id]);
  return r ? rowUser(r) : null;
}

/** הצוות של הסוכנות (בלי בעלי העסקים) */
export async function listUsers(): Promise<User[]> {
  const db = await getDb();
  return (await db.query("select * from users where role <> 'client' order by created_at")).map(rowUser);
}

/** בעלי העסק שיש להם כניסה לעסק הזה */
export async function listClientUsers(businessId: string): Promise<User[]> {
  const db = await getDb();
  return (await db.query("select * from users where role = 'client' and business_id = $1 order by created_at", [businessId])).map(rowUser);
}

/** האם המשתמש הוא של הסוכנות (רואה הכל) */
export const isAgency = (u: Pick<User, "role"> | null | undefined) => !!u && u.role !== "client";

/** העסק שבעוגייה (null = סוכנות) */
export const sessionScope = (u: Pick<User, "role" | "business_id">) => (u.role === "client" ? u.business_id : null);

export async function findUserByEmail(email: string): Promise<User | null> {
  const db = await getDb();
  const [r] = await db.query("select * from users where email = $1", [normalizeEmail(email)]);
  return r ? rowUser(r) : null;
}

export async function createUser(input: { email: string; name: string; password: string; role: User["role"]; business_id?: string | null }): Promise<User> {
  const db = await getDb();
  const email = normalizeEmail(input.email);
  if (await findUserByEmail(email)) throw new Error("כבר יש חשבון עם האימייל הזה. אפשר להיכנס או לאפס סיסמה");
  if (input.role === "client" && !input.business_id) throw new Error("לבעל עסק חייב להיות עסק");
  const [r] = await db.query("insert into users (id, email, name, password_hash, role, business_id) values ($1, $2, $3, $4, $5, $6) returning *", [
    newId("usr"),
    email,
    input.name.trim().slice(0, 80) || email.split("@")[0],
    await hashPassword(input.password),
    input.role,
    input.role === "client" ? input.business_id : null,
  ]);
  return rowUser(r);
}

/** בודק אימייל + סיסמה. אותו זמן בערך גם כשהמשתמש לא קיים, כדי לא לחשוף אילו חשבונות קיימים */
export async function authenticate(email: string, password: string): Promise<User | null> {
  const db = await getDb();
  const [r] = await db.query("select * from users where email = $1", [normalizeEmail(email)]);
  if (!r) {
    await hashPassword(password);
    return null;
  }
  if (!(await verifyPassword(password, String(r.password_hash)))) return null;
  await db.query("update users set last_login_at = now() where id = $1", [r.id]);
  return rowUser(r);
}

export async function setPassword(userId: string, password: string): Promise<void> {
  const db = await getDb();
  await db.query("update users set password_hash = $2 where id = $1", [userId, await hashPassword(password)]);
}

/** מסיר משתמש (לא את בעל החשבון) */
export async function removeUser(userId: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.query("delete from users where id = $1 and role <> 'owner' returning id", [userId]);
  return rows.length > 0;
}

// ---------- קישורים חד-פעמיים (איפוס סיסמה, הזמנה) ----------

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function issueToken(kind: "reset" | "invite", opts: { userId?: string; email?: string; hours: number; businessId?: string }): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  const db = await getDb();
  await db.query("insert into auth_tokens (id, kind, user_id, email, expires_at, business_id) values ($1, $2, $3, $4, now() + make_interval(hours => $5::int), $6)", [
    sha(raw),
    kind,
    opts.userId ?? null,
    opts.email ? normalizeEmail(opts.email) : null,
    opts.hours,
    opts.businessId ?? null,
  ]);
  return raw;
}

/** business_id בהזמנה = הזמנה של בעל עסק לעסק שלו */
export interface TokenInfo {
  user_id: string | null;
  email: string | null;
  business_id: string | null;
}

/** בדיקה בלי לנצל (להצגת הטופס) */
export async function peekToken(raw: string, kind: "reset" | "invite"): Promise<TokenInfo | null> {
  if (!raw) return null;
  const db = await getDb();
  const [r] = await db.query<TokenInfo>(
    "select user_id, email, business_id from auth_tokens where id = $1 and kind = $2 and used_at is null and expires_at > now()",
    [sha(raw), kind],
  );
  return r ?? null;
}

/** ניצול אטומי: קישור עובד פעם אחת בלבד */
export async function consumeToken(raw: string, kind: "reset" | "invite"): Promise<TokenInfo | null> {
  if (!raw) return null;
  const db = await getDb();
  const [r] = await db.query<TokenInfo>(
    "update auth_tokens set used_at = now() where id = $1 and kind = $2 and used_at is null and expires_at > now() returning user_id, email, business_id",
    [sha(raw), kind],
  );
  return r ?? null;
}

// ---------- הגבלת ניסיונות ----------

/** מחזיר true אם מותר להמשיך. כל קריאה נספרת; החלון מתאפס אחרי windowMin דקות */
export async function allowAttempt(key: string, max: number, windowMin: number): Promise<boolean> {
  const db = await getDb();
  const [r] = await db.query<{ n: number }>(
    `insert into auth_attempts (key, n, first_at) values ($1, 1, now())
     on conflict (key) do update set
       n = case when auth_attempts.first_at < now() - make_interval(mins => $2::int) then 1 else auth_attempts.n + 1 end,
       first_at = case when auth_attempts.first_at < now() - make_interval(mins => $2::int) then now() else auth_attempts.first_at end
     returning n`,
    [key, windowMin],
  );
  return Number(r?.n ?? 1) <= max;
}

export async function clearAttempts(key: string): Promise<void> {
  const db = await getDb();
  await db.query("update auth_attempts set n = 0 where key = $1", [key]);
}

/** קוד ההקמה/השחזור: ADMIN_PASSWORD מהשרת. מאפשר ליצור את בעל החשבון הראשון ולשחזר גישה בלי מייל */
export function setupCodeMatches(code: string): boolean {
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass) return process.env.NODE_ENV !== "production";
  const a = createHash("sha256").update(code.trim()).digest();
  const b = createHash("sha256").update(pass.trim()).digest();
  return timingSafeEqual(a, b);
}

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
