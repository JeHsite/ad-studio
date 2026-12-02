"use client";

/**
 * טעינת נתונים עמידה לכל המסכים: שגיאה ברורה בעברית במקום להיתקע על "טוען".
 * 401 (החיבור פג) → למסך הכניסה, וחוזרים לאותו דף.
 */
export async function getJson<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error("אין חיבור לשרת כרגע. בודקים את האינטרנט ומנסים שוב.");
  }
  if (r.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    throw new Error("צריך להתחבר מחדש");
  }
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || j === null) throw new Error(j?.error ?? (r.status >= 500 ? `השרת לא הצליח לטעון (${r.status}). ננסה שוב בעוד רגע.` : `שגיאה ${r.status}`));
  return j;
}

/** כרטיס שגיאת טעינה עם "נסה שוב" */
export function LoadFail({ msg, onRetry, title = "לא הצלחתי לטעון" }: { msg: string; onRetry: () => void; title?: string }) {
  return (
    <div className="card load-fail" role="alert">
      <h2>{title}</h2>
      <p className="muted">{msg}</p>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" onClick={onRetry}>נסה שוב</button>
        <button type="button" className="ghost" onClick={() => location.reload()}>רענון הדף</button>
      </div>
    </div>
  );
}
