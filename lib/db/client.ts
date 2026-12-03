import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * מתאם אחד לשני מנועים:
 *  - DATABASE_URL מוגדר → Postgres אמיתי (Supabase / Neon) דרך postgres.js
 *  - לא מוגדר → PGlite (Postgres שרץ בתוך התהליך, שומר לתיקייה .data/pg). מצוין לפיתוח ולהדגמה.
 * שני המנועים מקבלים אותו SQL עם פרמטרים $1, $2...
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

let dbPromise: Promise<Db> | null = null;

function schemaSql(): string {
  return readFileSync(path.join(process.cwd(), "lib/db/schema.sql"), "utf8");
}

const schemaHash = () => createHash("sha256").update(schemaSql()).digest("hex").slice(0, 16);

/**
 * PGlite (תהליך אחד): מריצים את הסכמה כשה-hash השתנה.
 */
async function migrateLocal(run: (sql: string) => Promise<unknown>, query: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) {
  const hash = schemaHash();
  try {
    const [row] = await query("select value from app_meta where key = 'schema_hash'");
    if (row?.value === hash) return;
  } catch {
    /* הטבלה עוד לא קיימת: הרצה ראשונה */
  }
  await run(schemaSql());
  await run("create table if not exists app_meta (key text primary key, value text not null)");
  await query("insert into app_meta (key, value) values ('schema_hash', $1) on conflict (key) do update set value = excluded.value", [hash]);
}

/**
 * Postgres בשרתים (הרבה הפעלות במקביל): עדכון הסכמה בטרנזקציה אחת, תחת נעילה מייעצת.
 *  - רק מופע אחד מעדכן; מי שלא קיבל את הנעילה ממשיך לעבוד מיד, בלי לחכות.
 *  - lock_timeout / statement_timeout: נעילה שלא משתחררת לא תוקעת בקשות 5 דקות.
 *  - כישלון בעדכון לא מפיל את האפליקציה: ממשיכים עם הסכמה הקיימת ומנסים שוב בהפעלה הבאה.
 */
async function migrateShared(sql: import("postgres").Sql) {
  const hash = schemaHash();
  let fresh = true; // מסד ריק: אין עדיין טבלאות, אז מי שלא מעדכן חייב לחכות למי שכן
  try {
    const [row] = (await sql.unsafe("select value from app_meta where key = 'schema_hash'")) as unknown as { value: string }[];
    if (row?.value === hash) return;
    fresh = !row;
  } catch {
    /* הרצה ראשונה */
  }
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(`set local lock_timeout = '${fresh ? "30s" : "4s"}'`);
      await tx.unsafe("set local statement_timeout = '60s'");
      if (fresh) await tx.unsafe("select pg_advisory_xact_lock(727274)");
      else {
        const [got] = (await tx.unsafe("select pg_try_advisory_xact_lock(727274) as ok")) as unknown as { ok: boolean }[];
        if (!got?.ok) return; // מופע אחר מעדכן עכשיו; הסכמה הקיימת ממשיכה לעבוד
      }
      await tx.unsafe("create table if not exists app_meta (key text primary key, value text not null)");
      const [row] = (await tx.unsafe("select value from app_meta where key = 'schema_hash'")) as unknown as { value: string }[];
      if (row?.value === hash) return;
      await tx.unsafe(schemaSql());
      await tx.unsafe("insert into app_meta (key, value) values ('schema_hash', $1) on conflict (key) do update set value = excluded.value", [hash]);
    });
  } catch (e) {
    console.error("schema migration skipped (will retry on next start):", e instanceof Error ? e.message : e);
  }
}

/**
 * בקשה למסד שלא חוזרת תוך זמן סביר נכשלת, במקום לתקוע את הדף.
 * ניסיון ראשון קצר; קריאה (select) שנתקעה מקבלת ניסיון שני על חיבורים חדשים.
 */
const QUERY_TIMEOUT_MS = Number(process.env.DB_QUERY_TIMEOUT_MS || 10_000);
const RETRY_TIMEOUT_MS = QUERY_TIMEOUT_MS * 2;
/** מאגר שלא נגעו בו זמן כזה כנראה "הוקפא" בין בקשות (Vercel): פותחים חיבורים חדשים במקום לסמוך על הישנים */
const IDLE_RECYCLE_MS = Number(process.env.DB_IDLE_RECYCLE_MS || 15_000);

class DbTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, q: string, ms = QUERY_TIMEOUT_MS): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<T>((_, rej) => {
      t = setTimeout(() => rej(new DbTimeout(`המסד לא הגיב תוך ${Math.round(ms / 1000)} שניות (${q.trim().slice(0, 40)}…)`)), ms);
    }),
  ]).finally(() => clearTimeout(t));
}

/** קריאה בלבד: בטוח לנסות שוב בלי לחשוש לכפילות */
export function isReadOnly(q: string): boolean {
  const s = q.trim().toLowerCase();
  return /^(select|with|show)\b/.test(s) && !/\b(insert|update|delete|merge)\b/.test(s);
}

const CONNECTION_LOST = new Set(["CONNECTION_CLOSED", "CONNECTION_DESTROYED", "CONNECTION_ENDED", "QUERY_TIMEOUT", "ECONNRESET", "EPIPE", "ETIMEDOUT"]);
function retryable(e: unknown): boolean {
  if (e instanceof DbTimeout) return true;
  const code = (e as { code?: string } | null)?.code;
  return !!code && CONNECTION_LOST.has(code);
}

const JSON_TYPE = (oid: number) => ({
  to: oid,
  from: [oid],
  serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
  parse: (x: string) => JSON.parse(x),
});

/**
 * מאגר חיבורים שמחליף את עצמו.
 * ב-Vercel השרת "מוקפא" בין בקשות; חיבור שהיה פתוח לפני ההקפאה יכול להתעורר מת (השקע נסגר בצד השני
 * בלי שנודע לנו), ובקשה שנשלחת דרכו נתקעת לנצח. לכן:
 *  - אחרי שקט ארוך מתחילים מאגר חדש (החיבורים הישנים היו נסגרים ממילא אחרי idle_timeout);
 *  - בקשה שנתקעה מפילה את כל המאגר, וקריאות מקבלות ניסיון שני על חיבורים טריים;
 *  - בלי pipelining: חיבור תקוע לא בולע עוד בקשות שנשלחו אחריו.
 */
function makePool(url: string) {
  type Sql = import("postgres").Sql;
  let postgres: typeof import("postgres").default;
  let sql: Sql | null = null;
  let lastUsed = 0;
  let inflight = 0;

  const open = () => {
    lastUsed = Date.now();
    return postgres(url, {
      max: 5,
      max_pipeline: 1,
      prepare: false,
      idle_timeout: 10,
      max_lifetime: 60 * 10,
      connect_timeout: 8,
      onnotice: () => {},
      // הקוד שולח JSON כטקסט (JSON.stringify) לעמודות jsonb. postgres.js 4 מקודד מחרוזת כזו פעם שנייה,
      // ואז נשמר "טקסט במרכאות" במקום אובייקט, ו-profile || $2 הופך לרשימה. טקסט נשלח כמו שהוא, אובייקט מקודד
      types: { jsonb: JSON_TYPE(3802), json: JSON_TYPE(114) } as never,
    });
  };
  const retire = (old: Sql | null) => old?.end({ timeout: 0 }).catch(() => {});

  function current(): Sql {
    if (sql && inflight === 0 && Date.now() - lastUsed > IDLE_RECYCLE_MS) {
      retire(sql);
      sql = null;
    }
    sql ??= open();
    return sql;
  }

  async function query(q: string, params: unknown[]) {
    const read = isReadOnly(q);
    for (let attempt = 0; ; attempt++) {
      const s = current();
      inflight++;
      lastUsed = Date.now();
      try {
        return (await withTimeout(s.unsafe(q, params as never[]) as unknown as Promise<unknown>, q, attempt ? RETRY_TIMEOUT_MS : QUERY_TIMEOUT_MS)) as never;
      } catch (e) {
        if (!retryable(e)) throw e;
        if (sql === s) {
          // החיבורים במאגר הזה חשודים: מחליפים את כולם. בקשות אחרות שרצו עליו יקבלו שגיאת חיבור וינסו שוב
          console.error(`db: ${e instanceof Error ? e.message : e} → מחליף את מאגר החיבורים`);
          sql = null;
          retire(s);
          void heal();
        }
        if (!read || attempt >= 1) throw e instanceof DbTimeout ? e : new Error(`החיבור למסד נותק. נסה שוב. (${(e as Error).message})`);
      } finally {
        inflight--;
        lastUsed = Date.now();
      }
    }
  }

  /**
   * ניקוי: חיבורים של סער שנשארו באמצע טרנזקציה (שרת שהוקפא או נהרג) מחזיקים נעילות ותוקעים את כולם.
   * רואים ומנתקים רק חיבורים של המשתמש הייעודי שלנו.
   */
  async function heal() {
    try {
      const s = current();
      const rows = (await withTimeout(
        s.unsafe(`select pid, state, wait_event_type as wait, extract(epoch from now() - coalesce(xact_start, query_start))::int as age_s,
                         left(regexp_replace(query, '[[:space:]]+', ' ', 'g'), 60) as q,
                         case when (state like 'idle in transaction%' and now() - state_change > interval '2 minutes')
                                or (state = 'active' and now() - query_start > interval '5 minutes')
                              then pg_terminate_backend(pid) else false end as killed
                    from pg_stat_activity
                   where usename = current_user and pid <> pg_backend_pid()
                     and (state like 'idle in transaction%' or wait_event_type = 'Lock' or (state = 'active' and now() - query_start > interval '30 seconds'))`) as unknown as Promise<unknown[]>,
        "heal",
        8_000,
      )) as unknown[];
      if (rows.length) console.error("db heal:", JSON.stringify(rows));
    } catch (e) {
      console.error("db heal failed:", e instanceof Error ? e.message : e);
    }
  }

  return {
    async init() {
      ({ default: postgres } = await import("postgres"));
      return current();
    },
    query,
    heal,
  };
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = makePool(url);
    const sql = await pool.init();
    // פרויקט Supabase משותף: כל הטבלאות של סער באזור נפרד (DB_SCHEMA, למשל saar), דרך משתמש ייעודי
    // שזה האזור היחיד שלו. אם החיבור מצביע למקום אחר, לא ממשיכים, כדי לא לגעת בטבלאות של פרויקט אחר.
    const schema = process.env.DB_SCHEMA?.trim();
    if (schema) {
      const [row] = (await withTimeout(sql.unsafe("select current_schema() as s") as unknown as Promise<{ s: string | null }[]>, "current_schema"));
      if (row?.s !== schema)
        throw new Error(
          `DB_SCHEMA=${schema} אבל החיבור עובד באזור "${row?.s ?? "ריק"}". צריך להתחבר עם המשתמש הייעודי (ראו docs/supabase-shared-project.sql)`,
        );
    }
    await migrateShared(sql);
    void pool.heal(); // שאריות מגרסאות קודמות (טרנזקציות שננטשו) משתחררות כבר בהפעלה
    return { query: (q, params = []) => pool.query(q, params) };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  // ב-Vercel רק /tmp ניתן לכתיבה, והוא נמחק מדי פעם: זמני בלבד עד שמגדירים DATABASE_URL
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? "/tmp/agent-pg" : path.join(process.cwd(), ".data/pg"));
  if (process.env.VERCEL) console.warn("DATABASE_URL לא מוגדר: הנתונים נשמרים זמנית ב-/tmp ויימחקו");
  const pg = await PGlite.create(dir);
  await migrateLocal((q) => pg.exec(q), async (q, p = []) => (await pg.query(q, p as never[])).rows as never);
  return {
    async query(q, params = []) {
      const r = await pg.query(q, params as never[]);
      return r.rows as never;
    },
  };
}

export function getDb(): Promise<Db> {
  // מופע יחיד גם בין טעינות חמות של Next.js בפיתוח. אם החיבור נכשל, לא שומרים את הכישלון: הקריאה הבאה תנסה שוב
  const g = globalThis as unknown as { __agentDb?: Promise<Db> };
  if (!g.__agentDb) {
    g.__agentDb = dbPromise ??= createDb();
    g.__agentDb.catch(() => {
      g.__agentDb = undefined;
      dbPromise = null;
    });
  }
  return g.__agentDb;
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
