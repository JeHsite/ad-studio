import { AuthShell } from "../_brand/AuthShell";

export const metadata = { title: "החשבון חובר" };

/** לכאן חוזרים אחרי חיבור חשבון ברשת (OAuth). פתוח לכולם: גם בעל העסק מגיע לכאן */
export default async function ConnectedPage({ searchParams }: { searchParams: Promise<{ error?: string; platform?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthShell title={error ? "החיבור לא הושלם" : "החשבון חובר ✓"} sub={error ? "משהו השתבש בחיבור. אפשר לנסות שוב מהקישור, או לבקש מסער קישור חדש." : "מעכשיו סער יכול לפרסם שם, תמיד רק אחרי האישור שלך. אפשר לסגור את הדף ולחזור לוואטסאפ."}>
      <p className="auth-note">{error ? `פרטי התקלה: ${error}` : "רוצה לחבר עוד רשת? כתבו לסער \"תחבר טיקטוק\" (או כל רשת אחרת)."}</p>
    </AuthShell>
  );
}
