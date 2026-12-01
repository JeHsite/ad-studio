/** מתגי מוצר (טבלת feature_flags). כולם כבויים היום: סער הוא כלי של הסוכנות שלך */
import { getDb } from "./db/client";

export type Flag = "open_signup" | "billing" | "multi_org" | "client_portal";

export async function flagOn(key: Flag): Promise<boolean> {
  try {
    const db = await getDb();
    const [r] = await db.query<{ enabled: boolean }>("select enabled from feature_flags where key = $1", [key]);
    return !!r?.enabled;
  } catch {
    return false; // נכשל סגור: בספק, הפיצ'ר כבוי
  }
}
