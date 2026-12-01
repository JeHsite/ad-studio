"use client";

import Link from "next/link";
import { Logo } from "../_brand/Logo";
import { BRAND } from "@/lib/brand";
import { useEffect, useState } from "react";
import type { Business } from "@/lib/db/repo";

interface Status {
  label: string;
  ok: boolean;
  hint: string;
}

export function BusinessList({ agentName, status }: { agentName: string; status: Status[] }) {
  const [list, setList] = useState<Business[] | null>(null);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [attention, setAttention] = useState<{ business_id: string; business: string; kind: string; text: string; at: string }[]>([]);
  const [form, setForm] = useState({ name: "", phone: "", website: "" });
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    fetch("/api/admin/businesses")
      .then((r) => r.json())
      .then((d: { businesses: Business[]; usage_usd: Record<string, number> }) => {
        setList(d.businesses);
        setUsage(d.usage_usd);
      });
  useEffect(() => {
    load();
    fetch("/api/admin/attention").then((r) => r.json()).then(setAttention).catch(() => {});
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/admin/businesses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: form.name, owner_phones: form.phone ? [form.phone] : [], website: form.website || undefined }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error);
    setForm({ name: "", phone: "", website: "" });
    load();
  }

  return (
    <main className="wrap">
      <header className="top">
        <h1 style={{ margin: 0 }}><Logo size={26} tone="dark" /></h1>
        <span>{agentName !== BRAND.name ? `${agentName} · ` : ""}דשבורד סוכנות</span>
        <nav style={{ marginInlineStart: "auto" }} className="row small">
          <Link href="/dashboard/setup">הגדרות</Link>
          <Link href="/studio">סטודיו קמפיינים</Link>
          <form action="/api/auth/logout" method="post"><button className="dash-logout" type="submit">יציאה</button></form>
        </nav>
      </header>

      <div className="card">
        <h2>חיבורים</h2>
        <div className="row">
          {status.map((s) => (
            <span key={s.label} className={`chip ${s.ok ? "ok" : "no"}`} title={s.hint}>
              {s.ok ? "✓" : "○"} {s.label}
            </span>
          ))}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          <Link href="/dashboard/setup">מה עוד חסר ואיך מגדירים ←</Link>{" "}
          עד שמגדירים מפתחות אפשר לעבוד בסימולטור. בלי טוקן של Meta, קמפיינים ופוסטים רצים במצב הדגמה ולא עולים באמת.
          {!status.find((s) => s.label === "מסד נתונים")?.ok && " ⚠️ בלי DATABASE_URL הנתונים זמניים ונמחקים."}
        </p>
      </div>

      {attention.length > 0 && (
        <div className="card" style={{ borderColor: "var(--warn)" }}>
          <h2>דורש תשומת לב ({attention.length})</h2>
          <table className="t">
            <tbody>
              {attention.map((a, i) => (
                <tr key={i}>
                  <td style={{ width: 28 }}>{{ failed: "⚠️", stale: "⏳", team: "🔔", quiet: "💤", cost: "💸" }[a.kind] ?? "•"}</td>
                  <td style={{ width: 160 }}><Link href={`/dashboard/${a.business_id}`}>{a.business}</Link></td>
                  <td className="small">{a.text}</td>
                  <td className="small muted" style={{ width: 110 }}>{new Date(a.at).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h2>לקוח חדש</h2>
        <form onSubmit={create} className="grid3">
          <div>
            <label className="f">שם העסק</label>
            <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div>
            <label className="f">וואטסאפ של בעל העסק</label>
            <input type="text" dir="ltr" placeholder="050-1234567" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="f">אתר (אופציונלי)</label>
            <input type="text" dir="ltr" placeholder="example.co.il" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>
          <div>
            <button type="submit">הוסף לקוח</button>
          </div>
        </form>
        {error && <div className="err">{error}</div>}
      </div>

      <div className="card">
        <h2>לקוחות</h2>
        {!list ? (
          <p className="muted">טוען...</p>
        ) : list.length === 0 ? (
          <p className="muted">עוד אין לקוחות. הוסף את הראשון למעלה.</p>
        ) : (
          <table className="t">
            <thead>
              <tr>
                <th>עסק</th>
                <th>וואטסאפ</th>
                <th>חבילה</th>
                <th>Meta</th>
                <th>עלות החודש</th>
                <th>הודעה אחרונה</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td>
                    <Link href={`/dashboard/${b.id}`}>{b.name}</Link>
                  </td>
                  <td dir="ltr" style={{ textAlign: "right" }}>{b.owner_phones.join(", ") || "—"}</td>
                  <td><span className="chip">{b.settings.package === "premium" ? "פרימיום" : "בסיסית"}</span></td>
                  <td>{b.meta.ad_account_id ? <span className="chip ok">מחובר</span> : <span className="chip">לא מחובר</span>}</td>
                  <td>₪{((usage[b.id] ?? 0) * 3.7).toFixed(2)}</td>
                  <td className="small muted">{b.last_inbound_at ? new Date(b.last_inbound_at).toLocaleString("he-IL") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}
