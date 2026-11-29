import type { Business } from "../db/repo";
import { graph, metaLive, pageToken } from "./client";

/**
 * בדיקת חיבור Meta ללקוח: כל מה שחייב לעבוד לפני שמריצים קמפיין.
 * מחזיר צ'קליסט בעברית, ומתקן לבד את מה שאפשר (הרשמה של הדף ל-webhook של הלידים).
 */
export interface CheckItem {
  key: string;
  label: string;
  ok: boolean;
  detail?: string;
  fix?: string; // מה לעשות אם לא תקין (לבעל העסק או לצוות)
}

const act = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);
const msg = (e: unknown) => ((e as { userMessage?: string }).userMessage ?? (e instanceof Error ? e.message : String(e))).slice(0, 160);

export async function checkMetaConnection(b: Business): Promise<{ ready: boolean; items: CheckItem[] }> {
  const items: CheckItem[] = [];
  if (!metaLive()) {
    items.push({ key: "token", label: "חיבור הסוכנות ל-Meta", ok: false, fix: "להגדיר META_ACCESS_TOKEN של ה-System User (צוות)" });
    return { ready: false, items };
  }
  const m = b.meta;

  // חשבון מודעות
  if (!m.ad_account_id) items.push({ key: "ad_account", label: "חשבון מודעות", ok: false, fix: "בעל העסק נותן גישת שותף לחשבון המודעות, והצוות מזין את המזהה בדשבורד" });
  else {
    try {
      const a = await graph<{ name: string; currency: string; account_status: number; funding_source_details?: { display_string?: string } }>(`/${act(m.ad_account_id)}`, {
        params: { fields: "name,currency,account_status,funding_source_details" },
      });
      items.push({ key: "ad_account", label: `חשבון מודעות: ${a.name}`, ok: a.account_status === 1, detail: a.account_status === 1 ? undefined : `סטטוס ${a.account_status}`, fix: a.account_status === 1 ? undefined : "החשבון לא פעיל (מושבת או חוב). לבדוק ב-Billing" });
      items.push({ key: "currency", label: "מטבע החשבון: שקלים", ok: a.currency === "ILS", detail: a.currency, fix: a.currency === "ILS" ? undefined : "החשבון לא בשקלים. אפשר לפתוח חשבון מודעות חדש בשקלים" });
      items.push({
        key: "payment",
        label: "אמצעי תשלום בחשבון",
        ok: !!a.funding_source_details,
        detail: a.funding_source_details?.display_string,
        fix: a.funding_source_details ? undefined : "בעל העסק מוסיף כרטיס אשראי: הגדרות העסק ← תשלומים ← חשבון המודעות",
      });
    } catch (e) {
      items.push({ key: "ad_account", label: "חשבון מודעות", ok: false, detail: msg(e), fix: "אין גישה. לוודא שבעל העסק נתן גישת שותף, ושהצוות שייך את החשבון ל-System User" });
    }
  }

  // דף פייסבוק + הרשמה ללידים
  if (!m.page_id) items.push({ key: "page", label: "דף פייסבוק", ok: false, fix: "בעל העסק נותן גישת שותף לדף, והצוות מזין את המזהה" });
  else {
    try {
      const token = await pageToken(m.page_id);
      const p = await graph<{ name: string }>(`/${m.page_id}`, { params: { fields: "name" }, token });
      items.push({ key: "page", label: `דף פייסבוק: ${p.name}`, ok: true });
      try {
        const subs = await graph<{ data: { subscribed_fields?: string[] }[] }>(`/${m.page_id}/subscribed_apps`, { token });
        let subscribed = subs.data.some((s) => s.subscribed_fields?.includes("leadgen"));
        if (!subscribed) {
          await graph(`/${m.page_id}/subscribed_apps`, { method: "POST", params: { subscribed_fields: "leadgen" }, token });
          subscribed = true;
        }
        items.push({ key: "leadgen", label: "לידים מטפסים נשלחים לסוכנת", ok: subscribed });
      } catch (e) {
        items.push({ key: "leadgen", label: "לידים מטפסים נשלחים לסוכנת", ok: false, detail: msg(e), fix: "לאשר לאפליקציה הרשאת leads_retrieval ולנסות שוב" });
      }
    } catch (e) {
      items.push({ key: "page", label: "דף פייסבוק", ok: false, detail: msg(e), fix: "אין גישה לדף. לבדוק את גישת השותף ואת השיוך ל-System User" });
    }
  }

  // אינסטגרם (אופציונלי)
  if (m.ig_user_id) {
    try {
      const ig = await graph<{ username: string }>(`/${m.ig_user_id}`, { params: { fields: "username" } });
      items.push({ key: "instagram", label: `אינסטגרם: @${ig.username}`, ok: true });
    } catch (e) {
      items.push({ key: "instagram", label: "אינסטגרם", ok: false, detail: msg(e), fix: "לחבר את חשבון האינסטגרם העסקי לדף ולתת גישה" });
    }
  }

  // פיקסל / Dataset למעקב סגירות
  if (!m.dataset_id) items.push({ key: "dataset", label: "פיקסל לדיווח עסקאות שנסגרו", ok: false, fix: "להזין Pixel/Dataset ID בדשבורד (בלי זה Meta לא לומדת מאיזה לידים יוצאות עסקאות)" });
  else {
    try {
      const d = await graph<{ name: string }>(`/${m.dataset_id}`, { params: { fields: "name" } });
      items.push({ key: "dataset", label: `פיקסל: ${d.name}`, ok: true });
    } catch (e) {
      items.push({ key: "dataset", label: "פיקסל", ok: false, detail: msg(e), fix: "לשתף את הפיקסל עם הסוכנות" });
    }
  }

  const required = ["ad_account", "currency", "payment", "page"];
  return { ready: required.every((k) => items.find((i) => i.key === k)?.ok), items };
}

/** נכסים שלקוחות שיתפו עם הסוכנות (אחרי שבעל העסק נתן גישת שותף), כדי לשייך אותם בלי לחפש מזהים */
export async function sharedAssets(): Promise<{ ad_accounts: { id: string; name: string }[]; pages: { id: string; name: string }[] }> {
  const bizId = process.env.AGENCY_BUSINESS_ID;
  if (!metaLive() || !bizId) return { ad_accounts: [], pages: [] };
  const [accts, pages] = await Promise.all([
    graph<{ data: { id: string; name: string }[] }>(`/${bizId}/client_ad_accounts`, { params: { fields: "id,name", limit: 100 } }).catch(() => ({ data: [] })),
    graph<{ data: { id: string; name: string }[] }>(`/${bizId}/client_pages`, { params: { fields: "id,name", limit: 100 } }).catch(() => ({ data: [] })),
  ]);
  return { ad_accounts: accts.data, pages: pages.data };
}
