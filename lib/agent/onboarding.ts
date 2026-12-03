import { sendProactive } from "../channels/outbox";
import * as repo from "../db/repo";
import { analyzeSite } from "../scrape";
import { crawlCatalog } from "../catalog";
import { AGENT_NAME } from "./name";

/**
 * קליטת לקוח חדש: סריקת האתר מיד כשמוסיפים אותו, הודעת פתיחה בוואטסאפ,
 * ומדריך חיבור Meta בעברית פשוטה שהסוכן שולח שלב אחרי שלב.
 */

const agency = () => process.env.AGENCY_NAME || "הסוכנות";

export const META_SETUP_STEPS: { title: string; text: string }[] = [
  {
    title: "פתיחת הגדרות העסק",
    text: `נכנסים מהמחשב ל-business.facebook.com/settings עם המשתמש שמנהל את דף הפייסבוק של העסק.
אם מופיעה בקשה ליצור "חשבון עסקי" (Business Portfolio), יוצרים אחד בשם העסק. זה לוקח דקה.`,
  },
  {
    title: "גישה לסוכנות (שותף)",
    text: `בתפריט: משתמשים ← שותפים ← "הוספה" ← "הענקת גישה לשותף לנכסים שלך".
מזהה העסק של ${agency()}: ${process.env.AGENCY_BUSINESS_ID ?? "(הצוות ישלח)"}
מסמנים: דף הפייסבוק (ניהול), חשבון המודעות (ניהול קמפיינים), חשבון האינסטגרם, והפיקסל אם יש.
זה נותן לי גישה לנהל את הפרסום, בלי לראות סיסמאות, ואפשר לבטל בכל רגע.`,
  },
  {
    title: "אמצעי תשלום",
    text: `בהגדרות העסק ← תשלומים ← חשבון המודעות ← "הוספת אמצעי תשלום".
החיוב על הפרסום עצמו יוצא ישירות מהכרטיס שלך ל-Meta, לפי התקציב שאת/ה מאשר/ת בכל קמפיין.
חשוב לוודא שמטבע החשבון הוא שקל (₪).`,
  },
  {
    title: "וואטסאפ בדף (לקמפיינים לוואטסאפ)",
    text: `בדף הפייסבוק: הגדרות ← חשבונות מקושרים ← WhatsApp ← מחברים את מספר הוואטסאפ של העסק.
כך מודעה יכולה לפתוח שיחה ישירות איתך בוואטסאפ.`,
  },
];

export function setupGuide(step?: number): string {
  if (step && META_SETUP_STEPS[step - 1]) {
    const s = META_SETUP_STEPS[step - 1];
    return `*שלב ${step} מתוך ${META_SETUP_STEPS.length}: ${s.title}*\n${s.text}\n\nכשסיימת, כתבו "סיימתי" ואבדוק.`;
  }
  return META_SETUP_STEPS.map((s, i) => `*${i + 1}. ${s.title}*\n${s.text}`).join("\n\n");
}

/** קישור שפותח שיחה עם הסוכן עם הודעה ראשונה מוכנה (לדשבורד ולשליחה ללקוח) */
export function waStartLink(businessName?: string): string | null {
  const num = (process.env.WHATSAPP_DISPLAY_NUMBER ?? "").replace(/\D/g, "");
  if (!num) return null;
  const text = `היי ${AGENT_NAME()}, בואי נתחיל${businessName ? ` (${businessName})` : ""} 👋`;
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

/**
 * הלוגו מהאתר נשמר לעסק (PNG עד 800 פיקסלים), כדי שכבר המודעה הראשונה תצא עם לוגו.
 * מדלגים על אייקונים קטנים מדי; לוגו שהועלה ידנית בינתיים לא נדרס.
 */
export async function importSiteLogo(businessId: string, urls: string[]): Promise<string | null> {
  const { fetchBytes } = await import("../safeFetch");
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  for (const url of urls.slice(0, 5)) {
    try {
      const { data } = await fetchBytes(url);
      const img = await loadImage(Buffer.from(data));
      if (Math.max(img.width, img.height) < 96) continue;
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = createCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const id = await repo.saveAsset(businessId, "logo", "image/png", new Uint8Array(c.toBuffer("image/png")), { source: "website", url });
      return (await repo.setLogoIfMissing(businessId, id)) ? id : null;
    } catch {
      /* המועמד הבא */
    }
  }
  return null;
}

/** רץ אחרי הוספת לקוח: סורק אתר ושולח הודעת פתיחה. כשל באחד לא מבטל את השני */
export async function welcomeNewBusiness(b: repo.Business): Promise<{ scanned: boolean; welcomed: boolean }> {
  let scanned = false;
  const site = b.profile.links?.website;
  if (site) {
    try {
      const s = await analyzeSite(site);
      await repo.updateProfile(b.id, {
        products: s.products.slice(0, 30).map((p) => ({ name: p.name, price: p.price, url: p.url, image: p.images[0] })),
        links: { ...(b.profile.links ?? {}), website: s.url, instagram: s.contact.instagram, facebook: s.contact.facebook, whatsapp: s.contact.whatsapp?.split("?")[0] },
        ...(s.themeColor ? { brand_color: s.themeColor } : {}),
        what_we_sell: b.profile.what_we_sell ?? (s.description || undefined),
        website_scan_at: new Date().toISOString(),
      });
      scanned = true;
      if (!b.profile.logo_asset_id) await importSiteLogo(b.id, s.logos ?? (s.logo ? [s.logo] : [])).catch((e) => console.error("logo import failed", b.id, e));
      // הקטלוג המלא: כאן כבר רצים ברקע (after), אז מחכים לו
      await crawlCatalog(b.id, s.url, { budgetMs: 200_000 }).catch((e) => console.error("welcome catalog failed", b.id, e));
    } catch (e) {
      console.error("welcome scan failed", b.id, e);
    }
  }
  let welcomed = false;
  if (b.owner_phones.length) {
    const first = b.name;
    const text = `היי! אני ${AGENT_NAME()}, מנהל השיווק החדש של ${first} מ${agency()} 👋\n${scanned ? "כבר הצצתי באתר שלכם, ו" : ""}אני רוצה להכין לכם מודעה ראשונה עוד היום.\nאפשר לענות כאן בכל רגע ונתחיל.`;
    try {
      await sendProactive(b, text, { kind: "welcome", params: [first, AGENT_NAME(), agency()] });
      welcomed = true;
    } catch (e) {
      console.error("welcome message failed", b.id, e);
    }
  }
  return { scanned, welcomed };
}
