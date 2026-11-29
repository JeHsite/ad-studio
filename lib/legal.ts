/** פרטי הסוכנות לדפים המשפטיים (מוגדרים במשתני סביבה) */
export const legal = () => ({
  name: process.env.AGENCY_NAME || "[שם הסוכנות]",
  email: process.env.AGENCY_EMAIL || "[כתובת מייל לפניות פרטיות]",
  address: process.env.AGENCY_ADDRESS || "[כתובת העסק]",
  site: process.env.PUBLIC_BASE_URL || "",
  updated: "29.11.2026",
});
