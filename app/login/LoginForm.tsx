"use client";

import Link from "next/link";
import { PasswordField, useAuthSubmit } from "../_brand/AuthFields";

export function LoginForm({ next }: { next: string }) {
  const { error, busy, submit } = useAuthSubmit("/api/auth/login");
  return (
    <form onSubmit={submit} className="login-form">
      <input type="hidden" name="next" value={next} />
      <div className="auth-field">
        <label htmlFor="email" className="f">אימייל</label>
        <input id="email" name="email" type="email" autoComplete="username" required autoFocus dir="ltr" />
      </div>
      <PasswordField id="pw" />
      <div className="auth-row">
        <label className="auth-check">
          <input type="checkbox" name="remember" defaultChecked /> זכור אותי
        </label>
        <Link href="/forgot">שכחתי סיסמה</Link>
      </div>
      {error && <p className="login-err" role="alert">{error}</p>}
      <button type="submit" className="btn-moon" disabled={busy}>{busy ? "נכנסים…" : "כניסה"}</button>
    </form>
  );
}
