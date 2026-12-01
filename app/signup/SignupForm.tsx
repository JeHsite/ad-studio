"use client";

import { PasswordField, useAuthSubmit } from "../_brand/AuthFields";

export function SignupForm({ first, invite, inviteEmail }: { first: boolean; invite: string; inviteEmail: string | null }) {
  const { error, busy, submit } = useAuthSubmit("/api/auth/signup");
  return (
    <form onSubmit={submit} className="login-form">
      <input type="hidden" name="invite" value={invite} />
      <div className="auth-field">
        <label htmlFor="name" className="f">שם</label>
        <input id="name" name="name" type="text" autoComplete="name" required autoFocus />
      </div>
      <div className="auth-field">
        <label htmlFor="email" className="f">אימייל</label>
        <input id="email" name="email" type="email" autoComplete="username" required dir="ltr" defaultValue={inviteEmail ?? ""} readOnly={!!inviteEmail} />
      </div>
      <PasswordField id="pw" label="סיסמה אישית חדשה (איתה תיכנס מעכשיו)" autoComplete="new-password" hint="לפחות 8 תווים, לא רק מספרים" minLength={8} />
      {first && (
        <PasswordField id="code" name="setup_code" label="קוד הקמה (הסיסמה שהגדרת ב-Vercel)" autoComplete="off" hint="הערך של ADMIN_PASSWORD ב-Vercel, בדיוק כמו שהוא (אותיות גדולות/קטנות חשובות). משמש רק עכשיו, ליצירת החשבון הראשון." />
      )}
      {error && <p className="login-err" role="alert">{error}</p>}
      <button type="submit" className="btn-moon" disabled={busy}>{busy ? "יוצרים חשבון…" : "יצירת חשבון"}</button>
    </form>
  );
}
