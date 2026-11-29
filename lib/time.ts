/**
 * זמן מקומי בישראל → UTC, כולל שעון קיץ (+03:00) וחורף (+02:00).
 * המודל נותן שעה מקומית פשוטה ("2026-12-01 10:00"), והחישוב נעשה כאן ולא אצלו.
 */
const TZ = "Asia/Jerusalem";

function offsetMinutes(utcMs: number): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" })
    .formatToParts(new Date(utcMs))
    .find((p) => p.type === "timeZoneName")?.value; // למשל "GMT+03:00"
  const m = part?.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

export function israelLocalToUtc(local: string): string | null {
  const m = local.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  // פעמיים: ההיסט נקבע לפי הרגע עצמו (חשוב בימי המעבר לשעון קיץ/חורף)
  let utc = asUtc - offsetMinutes(asUtc) * 60000;
  utc = asUtc - offsetMinutes(utc) * 60000;
  return new Date(utc).toISOString();
}

export function formatIsrael(iso: string): string {
  return new Date(iso).toLocaleString("he-IL", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
}
