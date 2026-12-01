"use client";

import { useState } from "react";
import { PasswordField, useAuthSubmit } from "../_brand/AuthFields";

/** שתי דרכים: קישור למייל (כשיש שירות מייל), או קוד שחזור (ADMIN_PASSWORD) לבעל החשבון */
export function ForgotForm({ emailService }: { emailService: boolean }) {
  const [mode, setMode] = useState<"email" | "code">(emailService ? "email" : "code");
  const [sent, setSent] = useState(false);
  const mail = useAuthSubmit("/api/auth/forgot", () => setSent(true));
  const code = useAuthSubmit("/api/auth/reset", () => (window.location.href = "/dashboard"));

  return (
    <div className="login-form">
      <div className="auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "email"} className={mode === "email" ? "on" : ""} onClick={() => setMode("email")}>קישור למייל</button>
        <button type="button" role="tab" aria-selected={mode === "code"} className={mode === "code" ? "on" : ""} onClick={() => setMode("code")}>קוד שחזור</button>
      </div>

      {mode === "email" &&
        (sent ? (
          <p className="auth-ok" role="status">אם יש חשבון עם האימייל הזה, נשלח אליו קישור לבחירת סיסמה חדשה (תקף לשעה). כדאי לבדוק גם בספאם.</p>
        ) : !emailService ? (
          <p className="auth-note">שירות המייל עוד לא מחובר, אז אי אפשר לשלוח קישור. אפשר: לבקש מבעל החשבון קישור איפוס מדף הצוות, או להשתמש בקוד שחזור.</p>
        ) : (
          <form onSubmit={mail.submit} className="login-form">
            <div className="auth-field">
              <label htmlFor="femail" className="f">האימייל של החשבון</label>
              <input id="femail" name="email" type="email" autoComplete="username" required dir="ltr" />
            </div>
            {mail.error && <p className="login-err" role="alert">{mail.error}</p>}
            <button type="submit" className="btn-moon" disabled={mail.busy}>{mail.busy ? "שולחים…" : "שליחת קישור"}</button>
          </form>
        ))}

      {mode === "code" && (
        <form onSubmit={code.submit} className="login-form">
          <div className="auth-field">
            <label htmlFor="cemail" className="f">האימייל של החשבון</label>
            <input id="cemail" name="email" type="email" autoComplete="username" required dir="ltr" />
          </div>
          <div className="auth-field">
            <label htmlFor="rcode" className="f">קוד שחזור</label>
            <input id="rcode" name="recovery_code" type="password" autoComplete="off" required dir="ltr" />
            <span className="auth-hint">הסיסמה שמוגדרת ב-Vercel תחת ADMIN_PASSWORD</span>
          </div>
          <PasswordField id="npw" label="סיסמה חדשה" autoComplete="new-password" hint="לפחות 8 תווים, לא רק מספרים" minLength={8} />
          {code.error && <p className="login-err" role="alert">{code.error}</p>}
          <button type="submit" className="btn-moon" disabled={code.busy}>{code.busy ? "שומרים…" : "שמירת סיסמה וכניסה"}</button>
        </form>
      )}
    </div>
  );
}
