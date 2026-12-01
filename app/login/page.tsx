import Link from "next/link";
import { redirect } from "next/navigation";
import { countUsers } from "@/lib/auth";
import { safeNext } from "@/lib/session";
import { AuthShell } from "../_brand/AuthShell";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "כניסה" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const noUsers = (await countUsers().catch(() => 1)) === 0;
  // עוד אין אף חשבון: אין למי להיכנס. ישר ליצירת החשבון הראשון (הסיסמה מ-Vercel היא קוד ההקמה)
  if (noUsers) redirect("/signup");
  return (
    <AuthShell
      title="כניסה לדשבורד"
      sub={noUsers ? "עוד אין משתמשים. הצעד הראשון: ליצור את החשבון שלך" : undefined}
      footer={
        <>
          {noUsers ? (
            <Link href="/signup" className="auth-cta">יצירת החשבון הראשון ←</Link>
          ) : (
            <span>אין לך חשבון? <Link href="/signup">הרשמה</Link></span>
          )}
          <Link href="/" className="muted-link">← לאתר</Link>
        </>
      }
    >
      {reset === "1" && <p className="auth-ok" role="status">הסיסמה עודכנה. אפשר להיכנס.</p>}
      <LoginForm next={safeNext(next)} />
    </AuthShell>
  );
}
