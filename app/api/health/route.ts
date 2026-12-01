import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** בדיקת תקינות ציבורית: האם המסד מחובר ובאיזה אזור. בלי פרטים רגישים */
export async function GET() {
  const persistent = !!process.env.DATABASE_URL;
  try {
    const db = await getDb();
    const [r] = await db.query<{ schema: string; businesses: number }>("select current_schema() as schema, (select count(*)::int from businesses) as businesses");
    return NextResponse.json({ ok: true, db: persistent ? "postgres" : "temporary", schema: r?.schema, businesses: r?.businesses ?? 0 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // רק סוג התקלה, בלי כתובות או סיסמאות
    const kind = /password authentication/i.test(msg) ? "auth" : /DB_SCHEMA/.test(msg) ? "schema" : /ENOTFOUND|ECONNREFUSED|timeout/i.test(msg) ? "network" : /permission denied/i.test(msg) ? "permission" : "error";
    return NextResponse.json({ ok: false, db: persistent ? "postgres" : "temporary", error: kind }, { status: 503 });
  }
}
