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

/** החברה שמאחורי סער. מופיע בתחתית האתר, בדשבורד, בדוחות ובדפים המשפטיים */
export const COMPANY = {
  name: process.env.COMPANY_NAME || "ENH",
  tagline: "Code, Vibe & Beyond",
  businessId: process.env.COMPANY_BUSINESS_ID || "326149960",
  email: process.env.COMPANY_EMAIL || "jehbuissnes@gmail.com",
  phone: process.env.COMPANY_PHONE || "052-3650902",
} as const;

/**
 * הסמל: "כדור סערה". כדור זכוכית לילי עם עין הסערה בפנים: שלוש זרועות זהב שמסתחררות סביב העין,
 * מסגרת זהב והשתקפות אור, כדי שירגיש מוחשי ותלת-ממדי. עגול, כך שמתאים גם לתמונת פרופיל בוואטסאפ.
 * viewBox 0 0 64 64. מזהי הגרדיאנטים מקבלים קידומת, כדי שכמה לוגואים באותו עמוד לא יתנגשו.
 */
const pt = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${+(32 + r * Math.cos(a)).toFixed(2)} ${+(32 + r * Math.sin(a)).toFixed(2)}`;
};
/** זרוע של הוריקן: יוצאת מהעין ומתחדדת החוצה */
function arm(r0: number, R: number, a: number, sweep: number, w: number) {
  return `M${pt(r0, a - w / 2)} Q${pt(R * 1.02, a + sweep * 0.42)} ${pt(R, a + sweep)} Q${pt(R * 0.62, a + sweep * 0.62)} ${pt(r0, a + w / 2)} A${r0} ${r0} 0 0 0 ${pt(r0, a - w / 2)}Z`;
}
const ARMS = [0, 120, 240].map((a) => arm(3.6, 17.5, a - 70, 140, 85));
const BANDS = [0, 120, 240].map((a) => arm(9, 20, a - 10, 120, 30));
const paths = (list: string[]) => list.map((d) => `<path d="${d}"/>`).join("");

/** תוכן הסמל (בלי תגית svg). p = קידומת ייחודית למזהים */
export function markInner(p = "sm", opts: { tile?: boolean } = {}) {
  return `<defs>
<radialGradient id="${p}o" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#4b5aa8"/><stop offset=".6" stop-color="#1e2652"/><stop offset="1" stop-color="#090c1f"/></radialGradient>
<linearGradient id="${p}r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3d1"/><stop offset=".5" stop-color="#c8913a"/><stop offset="1" stop-color="#6e4814"/></linearGradient>
<radialGradient id="${p}w" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f1d39a" stop-opacity=".55"/><stop offset="1" stop-color="#f1d39a" stop-opacity="0"/></radialGradient>
<linearGradient id="${p}g" gradientUnits="userSpaceOnUse" x1="10" y1="8" x2="56" y2="58"><stop offset="0" stop-color="#fff4d6"/><stop offset=".35" stop-color="#f3d496"/><stop offset=".7" stop-color="#d4a253"/><stop offset="1" stop-color="#9c6b25"/></linearGradient>
${opts.tile ? `<radialGradient id="${p}t" cx="35%" cy="25%" r="85%"><stop offset="0" stop-color="#34407a"/><stop offset=".55" stop-color="#1b2246"/><stop offset="1" stop-color="#0d1129"/></radialGradient>` : ""}
<filter id="${p}s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#000" flood-opacity=".45"/></filter>
</defs>${opts.tile ? `<rect x="-6" y="-6" width="76" height="76" rx="17" fill="url(#${p}t)"/>` : ""}
<g filter="url(#${p}s)">
<circle cx="32" cy="32" r="24.5" fill="url(#${p}r)"/>
<circle cx="32" cy="32" r="22.4" fill="#4a300c"/>
<circle cx="32" cy="32" r="21.8" fill="url(#${p}o)"/>
<circle cx="32" cy="32" r="14" fill="url(#${p}w)"/>
<g fill="#8fa0e0" opacity=".18">${paths(BANDS)}</g>
<g fill="#3a2508" opacity=".55" transform="translate(.5 1.2)">${paths(ARMS)}</g>
<g fill="url(#${p}g)">${paths(ARMS)}</g>
<circle cx="32" cy="32" r="2.4" fill="#0d1129"/>
<ellipse cx="25" cy="20" rx="9" ry="4.6" transform="rotate(-28 25 20)" fill="#fff" opacity=".28"/>
<ellipse cx="23.5" cy="18.8" rx="3.4" ry="1.6" transform="rotate(-28 23.5 18.8)" fill="#fff" opacity=".7"/>
</g>`;
}

/** הסמל כקובץ SVG. tile = על אריח לילי מעוגל (אייקון אפליקציה) */
export function markSvg(opts: { size?: number; tile?: boolean; prefix?: string } = {}) {
  const { size = 64, tile = false, prefix = "sm" } = opts;
  const vb = tile ? "-6 -6 76 76" : "4 4 56 56";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vb}">${markInner(prefix, { tile })}</svg>`;
}
