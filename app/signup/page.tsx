import Link from "next/link";
import { countUsers, peekToken } from "@/lib/auth";
import { getBusiness } from "@/lib/db/repo";
import { AuthShell } from "../_brand/AuthShell";
import { SignupForm } from "./SignupForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "הרשמה" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite = "" } = await searchParams;
  const first = (await countUsers()) === 0;
  const inv = !first && invite ? await peekToken(invite, "invite") : null;
  // הזמנה של בעל עסק (מכרטיס הלקוח) ולא של איש צוות
  const biz = inv?.business_id ? await getBusiness(inv.business_id) : null;
  const footer = (
    <>
      <span>כבר יש לך חשבון? <Link href="/login">כניסה</Link></span>
      <Link href="/" className="muted-link">← לאתר</Link>
    </>
  );
  if (!first && !inv) {
    return (
      <AuthShell title="הרשמה בהזמנה" sub="ההרשמה לדשבורד פתוחה רק למי שקיבל קישור הזמנה מבעל החשבון." footer={footer}>
        <p className="auth-note">{invite ? "הקישור פג תוקף או כבר שומש. בקשו קישור חדש." : "בקשו מבעל החשבון לשלוח לכם קישור הזמנה מדף הצוות."}</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      title={first ? "יצירת החשבון הראשון" : biz ? `הכניסה שלך ל${biz.name}` : "הצטרפות לצוות"}
      sub={biz ? "בוחרים שם וסיסמה, ומשם רואים לידים ותוצאות, מאשרים מודעות ומדברים עם סער." : first ? "פעם ראשונה כאן: בוחרים אימייל וסיסמה אישית, ובשדה \"קוד הקמה\" מקלידים את הסיסמה שהגדרת ב-Vercel (ADMIN_PASSWORD). מעכשיו נכנסים עם האימייל והסיסמה החדשה." : "נשאר רק לבחור שם וסיסמה."}
      footer={footer}
    >
      <SignupForm first={first} invite={invite} inviteEmail={inv?.email ?? null} />
    </AuthShell>
  );
}
