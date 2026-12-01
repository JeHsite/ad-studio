"use client";

import { useState } from "react";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await fetch("/api/auth/login", { method: "POST", body: new FormData(e.currentTarget) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error ?? "הכניסה נכשלה");
    window.location.href = d.next ?? "/dashboard";
  }

  return (
    <form onSubmit={submit} className="login-form">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="pw" className="f">סיסמה</label>
      <input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus />
      {error && <p className="login-err" role="alert">{error}</p>}
      <button type="submit" className="btn-moon" disabled={busy}>{busy ? "נכנסים…" : "כניסה"}</button>
    </form>
  );
}
