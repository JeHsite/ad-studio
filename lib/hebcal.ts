/**
 * חגים ומועדים עבריים מתוך לוח השנה של המנוע עצמו (Intl, he-u-ca-hebrew), בלי טבלאות שצריך לעדכן.
 * שני שימושים:
 *  1. ימי מנוחה (שבת וחג): סער לא שולח הודעות יזומות, וממשיך במוצאי השבת/החג.
 *  2. מועדים שיווקיים בשבועות הקרובים: נכנסים להקשר של הסוכן, כדי שיציע קמפיין לחג בזמן.
 */

const TZ = "Asia/Jerusalem";
const fmt = new Intl.DateTimeFormat("en-u-ca-hebrew", { timeZone: TZ, day: "numeric", month: "long" });
const wdFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export interface HebDay {
  /** YYYY-MM-DD לפי שעון ישראל */
  date: string;
  month: string;
  day: number;
  /** 0 = ראשון … 6 = שבת */
  weekday: number;
}

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function hebDay(d: Date): HebDay {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: ymd.format(d), month: String(p.month), day: Number(p.day), weekday: WD[wdFmt.format(d)] ?? 0 };
}

/** באדר של שנה מעוברת, החגים (פורים) הם באדר ב׳ */
const isAdarForPurim = (m: string) => m === "Adar" || m === "Adar II";

/** ימי חג שאסור בהם מלאכה (בישראל): לא שולחים בהם הודעות יזומות */
const YOM_TOV: [string, number, string][] = [
  ["Tishri", 1, "ראש השנה"],
  ["Tishri", 2, "ראש השנה"],
  ["Tishri", 10, "יום כיפור"],
  ["Tishri", 15, "סוכות"],
  ["Tishri", 22, "שמחת תורה"],
  ["Nisan", 15, "פסח"],
  ["Nisan", 21, "שביעי של פסח"],
  ["Sivan", 6, "שבועות"],
];

export function yomTov(h: HebDay): string | null {
  return YOM_TOV.find(([m, d]) => m === h.month && d === h.day)?.[2] ?? null;
}

/** האם זה יום מנוחה (שבת או חג) בישראל */
export function restDay(d: Date = new Date()): { rest: boolean; reason?: string } {
  const h = hebDay(d);
  if (h.weekday === 6) return { rest: true, reason: "שבת" };
  const yt = yomTov(h);
  return yt ? { rest: true, reason: yt } : { rest: false };
}

/** שם המועד ביום הזה, אם יש (כולל ימים שאינם ימי מנוחה: חנוכה, פורים, יום העצמאות…) */
export function holidayOn(d: Date): string | null {
  const h = hebDay(d);
  const yt = yomTov(h);
  if (yt) return yt;
  const { month: m, day: n, weekday: w } = h;
  if (m === "Elul" && n === 29) return "ערב ראש השנה";
  if (m === "Tishri" && n === 9) return "ערב יום כיפור";
  if (m === "Tishri" && n === 14) return "ערב סוכות";
  if (m === "Tishri" && n > 15 && n < 22) return "חול המועד סוכות";
  if (m === "Kislev" && n >= 25) return `חנוכה (נר ${n - 24})`;
  if (m === "Tevet" && n <= 3) {
    // חנוכה נמשך 8 ימים: כסלו יכול להיות בן 29 או 30 יום
    const kislevLen = hebDay(new Date(d.getTime() - n * 86400_000)).day; // היום האחרון של כסלו
    const candle = kislevLen - 24 + n;
    if (candle <= 8) return `חנוכה (נר ${candle})`;
  }
  if (m === "Shevat" && n === 15) return "ט״ו בשבט";
  if (isAdarForPurim(m) && n === 14) return "פורים";
  if (m === "Nisan" && n === 14) return "ערב פסח";
  if (m === "Nisan" && n > 15 && n < 21) return "חול המועד פסח";
  if (m === "Iyar") {
    // יום העצמאות: ה׳ באייר, מוקדם לחמישי אם נופל בשישי/שבת, נדחה לשלישי אם נופל בשני
    const atz = independenceDay(d, h);
    if (atz === "atzmaut") return "יום העצמאות";
    if (atz === "zikaron") return "יום הזיכרון";
    if (n === 18) return "ל״ג בעומר";
  }
  if (m === "Sivan" && n === 5) return "ערב שבועות";
  if (m === "Av" && ((n === 9 && w !== 6) || (n === 10 && w === 0))) return "תשעה באב";
  if (m === "Av" && n === 15) return "ט״ו באב";
  return null;
}

function independenceDay(d: Date, h: HebDay): "atzmaut" | "zikaron" | null {
  // מוצאים את ה׳ באייר של השנה הזו ואת היום בשבוע שלו
  const five = new Date(d.getTime() + (5 - h.day) * 86400_000);
  const w5 = hebDay(five).weekday;
  const shift = w5 === 5 ? -1 : w5 === 6 ? -2 : w5 === 1 ? 1 : 0;
  const atzDay = 5 + shift;
  if (h.day === atzDay) return "atzmaut";
  if (h.day === atzDay - 1) return "zikaron";
  return null;
}

/** מועדים בימים הקרובים (כולל היום), מאוחדים: "חנוכה" מופיע פעם אחת עם טווח */
export function upcomingHolidays(days = 45, from: Date = new Date()): { name: string; date: string; until?: string; daysAway: number }[] {
  const out: { name: string; date: string; until?: string; daysAway: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getTime() + i * 86400_000);
    const name = holidayOn(d);
    if (!name) continue;
    const base = name.replace(/ \(נר \d\)$/, "");
    const prev = out.at(-1);
    if (prev && prev.name === base && i - prev.daysAway <= (prev.until ? 8 : 1) + 0) {
      prev.until = hebDay(d).date;
      continue;
    }
    out.push({ name: base, date: hebDay(d).date, daysAway: i });
  }
  return out;
}

/** שורה להקשר של הסוכן: מה מתקרב, כדי להציע קמפיין לחג מספיק מראש */
export function holidaysContext(from: Date = new Date()): string {
  const list = upcomingHolidays(45, from).filter((h) => !/^(ערב|חול המועד)/.test(h.name) && h.name !== "שמחת תורה" && h.name !== "שביעי של פסח");
  if (!list.length) return "";
  const he = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("he-IL", { day: "numeric", month: "numeric" });
  return list.map((h) => `${h.name} ${he(h.date)}${h.until ? `–${he(h.until)}` : ""} (בעוד ${h.daysAway} ימים)`).join(" · ");
}
