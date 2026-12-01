import { BRAND } from "../brand";

/** שם הסוכנת כפי שבעלי העסקים פוגשים אותה. ברירת מחדל: שם המותג (סהר). אפשר לשנות ב-AGENT_NAME */
export const AGENT_NAME = () => process.env.AGENT_NAME || BRAND.name;
