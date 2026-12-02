"use client";

import { getJson } from "../_brand/load";
import Link from "next/link";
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
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = () =>
    getJson<{ businesses: Business[]; usage_usd: Record<string, number> }>("/api/admin/businesses")
      .then((d) => {
        setList(d.businesses);
        setUsage(d.usage_usd);
        setLoadErr(null);
      })
      .catch((e: Error) => setLoadErr(e.message));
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
      <div className="pagehead">
        <div>
          <h1>לקוחות</h1>
          <p>{agentName !== BRAND.name ? `${agentName} · ` : ""}כל העסקים ש{agentName} מנהל בשבילך</p>
        </div>
        <div className="syschips" aria-label="מצב המערכת">
          {status.map((s) => (
            <span key={s.label} className={`chip ${s.ok ? "ok" : "no"}`} title={s.hint}>
              {s.ok ? "✓" : "○"} {s.label}
            </span>
          ))}
          {status.some((s) => !s.ok) && <Link href="/dashboard/setup" className="small">מה חסר ←</Link>}
        </div>
      </div>

      <div className="kpis4">
        <div className="kpi4"><b>{list?.length ?? "–"}</b><span>לקוחות</span></div>
        <div className="kpi4">
          <b>{list ? list.filter((b) => b.last_inbound_at && Date.now() - Date.parse(b.last_inbound_at) < 7 * 86400000).length : "–"}</b>
          <span>דיברו עם {agentName} השבוע</span>
        </div>
        <div className="kpi4"><b>₪{(Object.values(usage).reduce((a, x) => a + x, 0) * 3.7).toFixed(0)}</b><span>עלות AI החודש (כל הלקוחות)</span></div>
        <div className={`kpi4 ${attention.length ? "alert" : ""}`}><b>{attention.length}</b><span>דורש תשומת לב</span></div>
      </div>
      {!status.find((s) => s.label === "מסד נתונים")?.ok && (
        <p className="why small">⚠️ בלי DATABASE_URL הנתונים זמניים ונמחקים. עד שמגדירים מפתחות אפשר לעבוד בסימולטור, וקמפיינים רצים במצב הדגמה.</p>
      )}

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
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>לקוחות</h2>
          {(list?.length ?? 0) > 4 && <input type="search" placeholder="חיפוש לקוח…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label="חיפוש לקוח" />}
        </div>
        {!list ? (
          loadErr ? <p className="err">{loadErr} <button type="button" className="ghost sm" onClick={() => (setLoadErr(null), load())}>נסה שוב</button></p> : <p className="muted">טוען...</p>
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
              {list.filter((b) => !q.trim() || b.name.includes(q.trim()) || b.owner_phones.join(" ").includes(q.replace(/\D/g, "") || "~")).map((b) => (
                <tr key={b.id} className="rowlink" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) window.location.href = `/dashboard/${b.id}`; }}>
                  <td>
                    <Link href={`/dashboard/${b.id}`} className="bizcell">
                      <span className="avatar" style={{ background: b.profile.brand_color ?? "#2a2f5c" }} aria-hidden>{b.name.trim().charAt(0)}</span>
                      {b.name}
                    </Link>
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
