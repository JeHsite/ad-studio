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

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { max: 5, prepare: false });
    const db: Db = {
      async query(q, params = []) {
        return (await sql.unsafe(q, params as never[])) as never;
      },
    };
    await sql.unsafe(schemaSql());
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  // ב-Vercel רק /tmp ניתן לכתיבה, והוא נמחק מדי פעם: זמני בלבד עד שמגדירים DATABASE_URL
  const dir = process.env.PGLITE_DIR || (process.env.VERCEL ? "/tmp/agent-pg" : path.join(process.cwd(), ".data/pg"));
  if (process.env.VERCEL) console.warn("DATABASE_URL לא מוגדר: הנתונים נשמרים זמנית ב-/tmp ויימחקו");
  const pg = await PGlite.create(dir);
  await pg.exec(schemaSql());
  return {
    async query(q, params = []) {
      const r = await pg.query(q, params as never[]);
      return r.rows as never;
    },
  };
}

export function getDb(): Promise<Db> {
  // שומרים על מופע יחיד גם בין טעינות חמות של Next.js בפיתוח
  const g = globalThis as unknown as { __agentDb?: Promise<Db> };
  if (!g.__agentDb) g.__agentDb = dbPromise ??= createDb();
  return g.__agentDb;
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
