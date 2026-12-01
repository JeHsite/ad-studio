/**
 * יומן פעולות: מי שינה מה ומתי, כולל ערך לפני ואחרי.
 * בשביל מחלוקות ("לא אישרתי את התקציב הזה"), אבטחה (מי נכנס, מי הזמין את מי) ושקיפות מול הלקוח.
 * כתיבה ליומן לא מפילה אף פעם את הפעולה עצמה.
 */
import { getDb } from "./db/client";
import { getUser } from "./auth";

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  actor_id: string | null;
  business_id: string | null;
  business_name?: string | null;
  action: string;
  details: Record<string, unknown>;
}

export interface Actor {
  id: string | null;
  label: string;
}

/** מי מבצע את הבקשה: משתמש מחובר, או מפתח הניהול (Basic Auth) */
export async function actorFrom(req: Request): Promise<Actor> {
  const id = req.headers.get("x-user-id");
  const user = id ? await getUser(id).catch(() => null) : null;
  if (user) return { id: user.id, label: user.name };
  return { id: null, label: req.headers.get("x-admin-ok") === "1" ? "מפתח ניהול" : "לא מזוהה" };
}

export async function audit(actor: Actor, action: string, opts: { business_id?: string | null; details?: Record<string, unknown> } = {}): Promise<void> {
  try {
    const db = await getDb();
    await db.query("insert into audit_log (actor, actor_id, business_id, action, details) values ($1, $2, $3, $4, $5)", [
      actor.label.slice(0, 120),
      actor.id,
      opts.business_id ?? null,
      action,
      JSON.stringify(opts.details ?? {}),
    ]);
  } catch (e) {
    console.error("audit failed", action, e);
  }
}

export async function listAudit(opts: { business_id?: string; limit?: number } = {}): Promise<AuditEntry[]> {
  const db = await getDb();
  const limit = Math.min(opts.limit ?? 80, 300);
  const rows = opts.business_id
    ? await db.query("select a.*, b.name as business_name from audit_log a left join businesses b on b.id = a.business_id where a.business_id = $1 order by a.at desc, a.id desc limit $2", [opts.business_id, limit])
    : await db.query("select a.*, b.name as business_name from audit_log a left join businesses b on b.id = a.business_id order by a.at desc, a.id desc limit $1", [limit]);
  return (rows as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id),
    at: new Date(r.at as string).toISOString(),
    actor: String(r.actor),
    actor_id: (r.actor_id as string) ?? null,
    business_id: (r.business_id as string) ?? null,
    business_name: (r.business_name as string) ?? null,
    action: String(r.action),
    details: typeof r.details === "string" ? JSON.parse(r.details) : ((r.details as Record<string, unknown>) ?? {}),
  }));
}

/** ההבדלים בין שני אובייקטים שטוחים: { field: [before, after] }. סודות לא נרשמים */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>, prefix = ""): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const a = before?.[k];
    const b = after?.[k];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    if (/token|secret|password/i.test(k)) out[prefix + k] = ["•••", "•••"];
    else out[prefix + k] = [a ?? null, b ?? null];
  }
  return out;
}
