import Link from "next/link";
import { peekToken } from "@/lib/auth";
import { AuthShell } from "../_brand/AuthShell";
import { ResetForm } from "./ResetForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "סיסמה חדשה" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const valid = token ? !!(await peekToken(token, "reset")) : false;
  return (
    <AuthShell
      title="בחירת סיסמה חדשה"
      footer={
        <>
          <Link href="/login">חזרה לכניסה</Link>
          <Link href="/forgot" className="muted-link">בקשת קישור חדש</Link>
        </>
      }
    >
      {valid ? <ResetForm token={token} /> : <p className="auth-note">הקישור פג תוקף או כבר שומש. אפשר לבקש קישור חדש.</p>}
    </AuthShell>
  );
}
