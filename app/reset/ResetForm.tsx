"use client";

import { PasswordField, useAuthSubmit } from "../_brand/AuthFields";

export function ResetForm({ token }: { token: string }) {
  const { error, busy, submit } = useAuthSubmit("/api/auth/reset");
  return (
    <form onSubmit={submit} className="login-form">
      <input type="hidden" name="token" value={token} />
      <PasswordField id="npw" label="סיסמה חדשה" autoComplete="new-password" hint="לפחות 8 תווים, לא רק מספרים" minLength={8} />
      {error && <p className="login-err" role="alert">{error}</p>}
      <button type="submit" className="btn-moon" disabled={busy}>{busy ? "שומרים…" : "שמירה וכניסה"}</button>
    </form>
  );
}
