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

/**
 * הסכמה רצה רק כשהיא השתנתה (לפי hash), ולא בכל הפעלה קרה של שרת:
 * פקודות ALTER נועלות טבלאות, ובעומס של הרבה הפעלות במקביל זה חוסם תעבורה.
 */
async function migrate(run: (sql: string) => Promise<unknown>, query: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) {
  const sql = schemaSql();
  const hash = createHash("sha256").update(sql).digest("hex").slice(0, 16);
  try {
    const [row] = await query("select value from app_meta where key = 'schema_hash'");
    if (row?.value === hash) return;
  } catch {
    /* הטבלה עוד לא קיימת: הרצה ראשונה */
  }
  await run(sql);
  await run("create table if not exists app_meta (key text primary key, value text not null)");
  await query("insert into app_meta (key, value) values ('schema_hash', $1) on conflict (key) do update set value = excluded.value", [hash]);
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { max: 5, prepare: false });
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
        return (await sql.unsafe(q, params as never[])) as never;
      },
    };
    await migrate((q) => sql.unsafe(q), (q, p = []) => sql.unsafe(q, p as never[]) as never);
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  // ב-Vercel רק /tmp ניתן לכתיבה, והוא נמחק מדי פעם: זמני בלבד עד שמגדירים DATABASE_URL
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? "/tmp/agent-pg" : path.join(process.cwd(), ".data/pg"));
  if (process.env.VERCEL) console.warn("DATABASE_URL לא מוגדר: הנתונים נשמרים זמנית ב-/tmp ויימחקו");
  const pg = await PGlite.create(dir);
  await migrate((q) => pg.exec(q), async (q, p = []) => (await pg.query(q, p as never[])).rows as never);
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
