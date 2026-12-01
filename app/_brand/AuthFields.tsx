"use client";

import { useState } from "react";

/** שדה סיסמה עם כפתור עין להצגה/הסתרה */
export function PasswordField({
  id,
  name = "password",
  label = "סיסמה",
  autoComplete = "current-password",
  hint,
  minLength,
}: {
  id: string;
  name?: string;
  label?: string;
  autoComplete?: string;
  hint?: string;
  minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="auth-field">
      <label htmlFor={id} className="f">{label}</label>
      <div className="pw-wrap">
        <input id={id} name={name} type={show ? "text" : "password"} autoComplete={autoComplete} required minLength={minLength} dir="ltr" />
        <button type="button" className="pw-eye" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? "הסתרת הסיסמה" : "הצגת הסיסמה"} title={show ? "הסתרה" : "הצגה"}>
          {show ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.6 6.6C4.4 8 3 10.1 2 12c1 2.5 5 7 10 7 1.6 0 3-.4 4.3-1" /></svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
          )}
        </button>
      </div>
      {hint && <span className="auth-hint">{hint}</span>}
    </div>
  );
}

/** שליחת טופס לנתיב אימות, עם מצב טעינה, שגיאה, והפניה אחרי הצלחה */
export function useAuthSubmit(endpoint: string, onOk?: (data: Record<string, unknown>) => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await fetch(endpoint, { method: "POST", body: new FormData(e.currentTarget) }).catch(() => null);
    const d = r ? ((await r.json().catch(() => ({}))) as Record<string, unknown>) : {};
    setBusy(false);
    if (!r || !r.ok) return setError((d.error as string) ?? "משהו השתבש. נסו שוב");
    if (onOk) onOk(d);
    else window.location.href = (d.next as string) ?? "/dashboard";
  }
  return { error, busy, submit };
}
