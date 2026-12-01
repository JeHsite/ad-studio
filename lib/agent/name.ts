import { BRAND } from "../brand";

/** שם הסוכן כפי שבעלי העסקים פוגשים אותו. ברירת מחדל: שם המותג (סער). אפשר לשנות ב-AGENT_NAME */
export const AGENT_NAME = () => process.env.AGENT_NAME || BRAND.name;
