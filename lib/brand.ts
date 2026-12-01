/**
 * המותג: סער (Saar). "לחולל סערה": בדיוק מה ששיווק טוב עושה. שם אחד למוצר ולסוכן שבעלי העסקים
 * מדברים איתו בוואטסאפ. הצבעים: לילה (כחול-סגול עמוק) וזהב חם.
 */
export const BRAND = {
  name: process.env.BRAND_NAME || "סער",
  nameEn: process.env.BRAND_NAME_EN || "Saar",
  tagline: "מנהל השיווק שלך בוואטסאפ",
  colors: { night: "#141a33", dusk: "#2a2f5c", moon: "#f1d39a", mist: "#e8ecf4" },
} as const;

/**
 * סמל המשב: שלושה קווי רוח שנושבים שמאלה (קדימה, בכיוון הקריאה בעברית), עם סלסול למעלה ולמטה.
 * קווים עם קצוות מעוגלים, viewBox 0 0 64 64.
 */
export const MARK_STROKES = ["M56 26H26a8 8 0 1 1 8-8", "M60 38H14a9 9 0 1 0 9 9", "M48 50H30"] as const;
export const MARK_STROKE_WIDTH = 5;

/** הסמל כ-SVG (לקבצים להורדה ולאייקונים). בעמודים עצמם הלוגו נבנה כרכיב עם טקסט אמיתי */
export function markSvg(opts: { size?: number; color?: string; bg?: string; radius?: number; pad?: number } = {}) {
  const { size = 64, color = BRAND.colors.moon, bg, radius = 14, pad = 0 } = opts;
  const s = 64 + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-pad} ${-pad} ${s} ${s}">${
    bg ? `<rect x="${-pad}" y="${-pad}" width="${s}" height="${s}" rx="${radius * (s / 64)}" fill="${bg}"/>` : ""
  }<g fill="none" stroke="${color}" stroke-width="${MARK_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${MARK_STROKES.map((d) => `<path d="${d}"/>`).join("")}</g></svg>`;
}
