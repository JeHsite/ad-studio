import Link from "next/link";
import { headers } from "next/headers";
import { checkAllKeys, KEY_STATUS_HE, type KeyStatus } from "@/lib/key-check";

export const dynamic = "force-dynamic";

/**
 * דף הגדרות: מה כבר מוגדר, מה חסר, מאיפה מביאים כל מפתח ומה מדביקים ב-Meta.
 * לא מציג ערכים של סודות, רק אם הם מוגדרים.
 */
interface Item {
  env: string;
  what: string;
  where?: { label: string; href: string };
  required?: boolean;
  /** ערך לא סודי: מותר להציג */
  show?: boolean;
  ok?: boolean;
  /** בדיקה חיה מול השירות (רק למפתחות שיש להם בדיקה) */
  live?: KeyStatus;
}

const set = (k: string) => !!process.env[k]?.trim();

function groups(): { title: string; note?: string; items: Item[] }[] {
  return [
    {
      title: "1. בסיס: חובה לפני שמחברים לקוח אמיתי",
      items: [
        { env: "ANTHROPIC_API_KEY", what: "המוח של הסוכן (Claude)", where: { label: "console.anthropic.com", href: "https://console.anthropic.com/settings/keys" }, required: true },
        { env: "ADMIN_PASSWORD", what: "קוד ההקמה: נדרש רק כדי לפתוח את החשבון הראשון בהרשמה", required: true },
        { env: "DATABASE_URL", what: "מסד נתונים קבוע. בלעדיו הכל נמחק בכל פריסה", where: { label: "Supabase ← Connect ← Transaction pooler", href: "https://supabase.com/dashboard/projects" }, required: true },
        { env: "DB_SCHEMA", what: "רק בפרויקט Supabase משותף: האזור הנפרד של סער (saar). ראו docs/supabase-shared-project.sql", show: true },
        { env: "PUBLIC_BASE_URL", what: "הכתובת הקבועה של האתר, לקישורים לדף הלקוח ולקבצים", required: true, show: true },
        { env: "AGENT_SECRET", what: "מחרוזת אקראית ארוכה לחתימת קישורים (32+ תווים)", required: true },
        { env: "CRON_SECRET", what: "מחרוזת אקראית. Vercel משתמש בה להפעלת התזכורות והדוחות", required: true },
      ],
    },
    {
      title: "2. וואטסאפ (Cloud API הרשמי)",
      note: "ב-Meta for Developers: אפליקציה ← WhatsApp ← API Setup. הטוקן הקבוע נוצר מ-System User בהגדרות העסק.",
      items: [
        { env: "WHATSAPP_TOKEN", what: "טוקן קבוע של System User עם הרשאת whatsapp_business_messaging", where: { label: "הגדרות העסק ← System users", href: "https://business.facebook.com/settings/system-users" }, required: true },
        { env: "WHATSAPP_PHONE_NUMBER_ID", what: "מזהה המספר העסקי (לא המספר עצמו)", where: { label: "Meta for Developers", href: "https://developers.facebook.com/apps" }, required: true, show: true },
        { env: "WHATSAPP_VERIFY_TOKEN", what: "מילה שבוחרים בעצמכם ומדביקים גם בהגדרות ה-webhook", required: true },
        { env: "META_APP_SECRET", what: "סוד האפליקציה, לאימות שההודעות באמת מ-Meta", where: { label: "אפליקציה ← App settings ← Basic", href: "https://developers.facebook.com/apps" }, required: true },
        { env: "WHATSAPP_DISPLAY_NUMBER", what: "המספר כפי שלקוחות רואים אותו (לקישור ולקוד QR)", show: true },
        { env: "WHATSAPP_TEMPLATE_NAME", what: "תבנית כללית מאושרת, להודעות אחרי 24 שעות שקט", required: true, show: true },
        { env: "WA_TPL_LEAD", what: "תבנית לליד חדש (רשות, אחרת נופל לתבנית הכללית)", show: true },
        { env: "WA_TPL_FOLLOWUP", what: "תבנית ״העסקה נסגרה?״ עם כפתורים", show: true },
        { env: "WA_TPL_REPORT", what: "תבנית לדוח השבועי", show: true },
        { env: "WA_TPL_WELCOME", what: "תבנית פתיחה ללקוח חדש", show: true },
      ],
    },
    {
      title: "3. מודעות ב-Meta (פייסבוק ואינסטגרם)",
      note: "בלי הטוקן הכל עובד במצב הדגמה: הקמפיינים לא עולים באמת.",
      items: [
        { env: "META_ACCESS_TOKEN", what: "טוקן System User עם ads_management, pages_manage_posts, leads_retrieval", where: { label: "הגדרות העסק ← System users", href: "https://business.facebook.com/settings/system-users" }, required: true },
        { env: "AGENCY_BUSINESS_ID", what: "מזהה ה-Business Portfolio של הסוכנות (לקוחות נותנים לו גישת שותף)", where: { label: "הגדרות העסק ← Business info", href: "https://business.facebook.com/settings/info" }, required: true, show: true },
        { env: "META_GRAPH_VERSION", what: "גרסת ה-API (ברירת מחדל v24.0, נתמכת עד פברואר 2028)", show: true },
      ],
    },
    {
      title: "4. פרסום לכל הרשתות (טיקטוק, יוטיוב, אינסטגרם, פייסבוק, לינקדאין, X ועוד)",
      note: "שירות אחד שמחבר את כל הרשתות. אחרי שמגדירים, בכל כרטיס לקוח ← חיבורים יש כפתור חיבור לכל רשת, וסער מפרסם מפקודה בצ׳אט.",
      items: [{ env: "ZERNIO_API_KEY", what: "Zernio (לשעבר Late): פרסום ותזמון פוסטים וסרטונים", where: { label: "zernio.com ← API keys", href: "https://zernio.com/dashboard/api-keys" }, required: true }],
    },
    {
      title: "5. תמונות AI ותמלול הקלטות",
      items: [{ env: "FAL_KEY", what: "fal.ai: תמונות מוצר בסצנה, תמלול הקלטות, מוזיקה לסרטונים וקטעי וידאו ב-AI", where: { label: "fal.ai ← Keys", href: "https://fal.ai/dashboard/keys" }, required: true }],
    },
    {
      title: "6. עורך הווידאו",
      note: "בלי המפתח הזה הסרטונים יוצאים בלי קריינות (כל השאר עובד).",
      items: [
        { env: "ELEVENLABS_API_KEY", what: "קריינות בעברית (מודל eleven_v3)", where: { label: "elevenlabs.io ← API keys", href: "https://elevenlabs.io/app/settings/api-keys" } },
        { env: "ELEVENLABS_VOICE_FEMALE", what: "מזהה קול נשי שנשמע טוב בעברית (בוחרים בספריית הקולות)", show: true },
        { env: "ELEVENLABS_VOICE_MALE", what: "מזהה קול גברי", show: true },
        { env: "AI_CLIP_MONTHLY_QUOTA", what: "מכסת קטעי AI לעסק בפרימיום בחודש (ברירת מחדל 8)", show: true },
      ],
    },
    {
      title: "7. מייל (״שכחתי סיסמה״ והזמנות לצוות)",
      note: "בלי זה איפוס סיסמה עובד דרך קישור שמנהל מעתיק מדף הצוות.",
      items: [
        { env: "RESEND_API_KEY", what: "שליחת מיילים", where: { label: "resend.com ← API Keys", href: "https://resend.com/api-keys" } },
        { env: "EMAIL_FROM", what: "כתובת השולח, למשל ENH <no-reply@הדומיין-שלך>", show: true },
      ],
    },
    {
      title: "8. פרטי הסוכנות (מופיעים במדיניות הפרטיות ובדוחות)",
      items: [
        { env: "AGENCY_NAME", what: "שם העסק שלך", required: true, show: true },
        { env: "AGENCY_EMAIL", what: "מייל לפניות פרטיות ומחיקת מידע", required: true, show: true },
        { env: "AGENCY_ADDRESS", what: "כתובת העסק (מומלץ במדיניות פרטיות)", show: true },
        { env: "AGENCY_ADMIN_PHONES", what: "הטלפון שלך: התראות לצוות בוואטסאפ", show: true },
        { env: "AGENCY_LOGO_URL", what: "קישור ללוגו, לדוח החודשי ולדף הלקוח", show: true },
        { env: "AGENT_NAME", what: "שם הסוכן (ברירת מחדל: סער, שם המותג)", show: true },
      ],
    },
  ];
}

export default async function SetupPage() {
  const h = await headers();
  const base = (process.env.PUBLIC_BASE_URL || `https://${h.get("host") ?? "localhost:3000"}`).replace(/\/$/, "");
  const live = await checkAllKeys();
  // מפתח שמוגדר אבל נדחה לא נספר כמוכן
  const all = groups().map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, live: set(i.env) ? live[i.env] : undefined, ok: set(i.env) && !["invalid", "no_credit"].includes(live[i.env] ?? "") })) }));
  const req = all.flatMap((g) => g.items.filter((i) => i.required));
  const done = req.filter((i) => i.ok).length;
  const secretWeak = set("AGENT_SECRET") && (process.env.AGENT_SECRET ?? "").length < 32;

  const urls = [
    { label: "Webhook של וואטסאפ (Callback URL)", url: `${base}/api/whatsapp`, where: "אפליקציה ← WhatsApp ← Configuration. שדה messages" },
    { label: "Webhook של לידים מפייסבוק", url: `${base}/api/meta/webhook`, where: "אפליקציה ← Webhooks ← Page. שדה leadgen" },
    { label: "Privacy Policy URL", url: `${base}/privacy`, where: "אפליקציה ← App settings ← Basic" },
    { label: "Terms of Service URL", url: `${base}/terms`, where: "אפליקציה ← App settings ← Basic" },
    { label: "Data Deletion Callback URL", url: `${base}/api/meta/data-deletion`, where: "אפליקציה ← App settings ← Basic ← Data deletion" },
  ];

  return (
    <main className="wrap">
      <header className="top">
        <h1>הגדרות</h1>
        <span>מה מוגדר ומה עוד חסר כדי לעלות לאוויר</span>
        <nav style={{ marginInlineStart: "auto" }} className="row small">
          <Link href="/dashboard">חזרה לדשבורד</Link>
        </nav>
      </header>

      <div className="card">
        <h2>
          {done} מתוך {req.length} הגדרות חובה מוכנות
        </h2>
        <div className="progress" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={req.length}>
          <span style={{ width: `${Math.round((done / req.length) * 100)}%` }} />
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          איפה מגדירים: Vercel ← הפרויקט ← Settings ← Environment Variables. אחרי כל שינוי צריך Redeploy כדי שייכנס לתוקף. ערכים של סודות לא מוצגים כאן אף פעם.
        </p>
        {secretWeak && <p className="err small">AGENT_SECRET קצר מדי. כדאי לפחות 32 תווים אקראיים.</p>}
      </div>

      {all.map((g) => (
        <div className="card" key={g.title}>
          <h2>{g.title}</h2>
          {g.note && <p className="small muted">{g.note}</p>}
          <table className="t setup">
            <tbody>
              {g.items.map((i) => (
                <tr key={i.env}>
                  <td style={{ width: 96, whiteSpace: "nowrap" }}>
                    {i.live && i.live !== "ok" && i.live !== "missing" ? (
                      <span className={`chip ${i.live === "unreachable" ? "" : "no"}`} title="בדיקה חיה מול השירות">
                        {KEY_STATUS_HE[i.live]}
                      </span>
                    ) : (
                      <span className={`chip ${i.ok ? "ok" : i.required ? "no" : ""}`} title={i.live === "ok" ? "נבדק מול השירות: המפתח עובד" : undefined}>
                        {i.ok ? (i.live === "ok" ? "✓ עובד" : "✓") : i.required ? "חסר" : "רשות"}
                      </span>
                    )}
                  </td>
                  <td style={{ width: 230 }}>
                    <code dir="ltr">{i.env}</code>
                    {i.show && i.ok && (
                      <div className="small muted" dir="ltr" style={{ wordBreak: "break-all" }}>
                        {process.env[i.env]}
                      </div>
                    )}
                  </td>
                  <td className="small">
                    {i.what}
                    {i.where && !i.ok && (
                      <>
                        {" · "}
                        <a href={i.where.href} target="_blank" rel="noreferrer">
                          {i.where.label}
                        </a>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <div className="card">
        <h2>כתובות להדביק ב-Meta</h2>
        <p className="small muted">באפליקציה ב-Meta for Developers. ה-Verify token הוא הערך של WHATSAPP_VERIFY_TOKEN.</p>
        <table className="t setup">
          <tbody>
            {urls.map((u) => (
              <tr key={u.url}>
                <td style={{ width: 230 }}>{u.label}</td>
                <td>
                  <code dir="ltr" style={{ wordBreak: "break-all" }}>
                    {u.url}
                  </code>
                  <div className="small muted">{u.where}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!process.env.PUBLIC_BASE_URL && <p className="small err">PUBLIC_BASE_URL לא מוגדר, אז הכתובות לפי הדומיין הנוכחי. כדאי להגדיר דומיין קבוע.</p>}
      </div>
    </main>
  );
}
