import { COMPANY } from "./brand";

/** פרטי הסוכנות לדפים המשפטיים (מוגדרים במשתני סביבה) */
export const legal = () => ({
  // ENH היא החברה שבבעלותה הסוכנות ומפעילה את סער
  name: process.env.AGENCY_NAME || COMPANY.name,
  businessId: COMPANY.businessId,
  email: process.env.AGENCY_EMAIL || COMPANY.email,
  address: process.env.AGENCY_ADDRESS || "",
  site: process.env.PUBLIC_BASE_URL || "",
  updated: "29.11.2026",
});
