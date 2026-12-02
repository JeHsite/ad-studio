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

/** בקשה למסד שלא חוזרת תוך זמן סביר נכשלת עם הודעה, במקום לתקוע את הדף */
const QUERY_TIMEOUT_MS = Number(process.env.DB_QUERY_TIMEOUT_MS || 25_000);
function withTimeout<T>(p: Promise<T>, q: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<T>((_, rej) => {
      t = setTimeout(() => rej(new Error(`המסד לא הגיב תוך ${QUERY_TIMEOUT_MS / 1000} שניות (${q.trim().slice(0, 40)}…)`)), QUERY_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(t));
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
    // פרויקט Supabase משותף: כל הטבלאות של סער באזור נפרד (DB_SCHEMA, למשל saar), דרך משתמש ייעודי
    // שזה האזור היחיד שלו. אם החיבור מצביע למקום אחר, לא ממשיכים, כדי לא לגעת בטבלאות של פרויקט אחר.
    const schema = process.env.DB_SCHEMA?.trim();
    if (schema) {
      const [row] = (await sql.unsafe("select current_schema() as s")) as unknown as { s: string | null }[];
      if (row?.s !== schema)
        throw new Error(
          `DB_SCHEMA=${schema} אבל החיבור עובד באזור "${row?.s ?? "ריק"}". צריך להתחבר עם המשתמש הייעודי (ראו docs/supabase-shared-project.sql)`,
        );
    }
    const db: Db = {
      async query(q, params = []) {
        return (await withTimeout(sql.unsafe(q, params as never[]) as unknown as Promise<unknown>, q)) as never;
      },
    };
    await migrateShared(sql);
    return db;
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
