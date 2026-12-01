import Link from "next/link";
import { emailConfigured } from "@/lib/email";
import { AuthShell } from "../_brand/AuthShell";
import { ForgotForm } from "./ForgotForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "שכחתי סיסמה" };

export default function ForgotPage() {
  return (
    <AuthShell
      title="שכחתי סיסמה"
      sub="קורה לכולם. יש שתי דרכים לבחור סיסמה חדשה."
      footer={
        <>
          <Link href="/login">חזרה לכניסה</Link>
          <Link href="/" className="muted-link">← לאתר</Link>
        </>
      }
    >
      <ForgotForm emailService={emailConfigured()} />
    </AuthShell>
  );
}
