/**
 * המותג: סהר (Sahar) — הירח. שם אחד למוצר ולסוכנת שבעלי העסקים מדברים איתה בוואטסאפ.
 * הצבעים: לילה (כחול-סגול עמוק) ואור ירח (זהב רך).
 */
export const BRAND = {
  name: process.env.BRAND_NAME || "סהר",
  nameEn: process.env.BRAND_NAME_EN || "Sahar",
  tagline: "מנהלת השיווק שלך בוואטסאפ",
  colors: { night: "#141a33", dusk: "#2a2f5c", moon: "#f1d39a", mist: "#e8ecf4" },
} as const;

/** סמל הסהר: ירח מתמלא (מואר מימין, הקרניים לשמאל) מעל קו אופק קצר: ירח מעל מים. viewBox 0 0 64 64 */
export const HORIZON = { x: 18, y: 58, w: 32, h: 2.4 };
export const MARK_PATH =
  "M31.05 9.02A22 22 0 1 1 14.46 44.28A19.5 19.5 0 1 0 31.05 9.02Z";

/** הלוגו כ-SVG (לקבצים להורדה ולאייקונים). בעמודים עצמם הלוגו נבנה כרכיב עם טקסט אמיתי */
export function markSvg(opts: { size?: number; moon?: string; bg?: string; radius?: number; pad?: number } = {}) {
  const { size = 64, moon = BRAND.colors.moon, bg, radius = 14, pad = 0 } = opts;
  const s = 64 + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-pad} ${-pad} ${s} ${s}">${
    bg ? `<rect x="${-pad}" y="${-pad}" width="${s}" height="${s}" rx="${radius * (s / 64)}" fill="${bg}"/>` : ""
  }<path d="${MARK_PATH}" fill="${moon}"/><rect x="${HORIZON.x}" y="${HORIZON.y}" width="${HORIZON.w}" height="${HORIZON.h}" rx="1.2" fill="${moon}"/></svg>`;
}
