"use client";

import { getJson } from "../_brand/load";
import { uploadFile } from "./[id]/VideoTab";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { Icon, type IconName } from "../_brand/Icon";
import { useEffect, useMemo, useState } from "react";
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
  const [logo, setLogo] = useState<File | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const logoUrl = useMemo(() => (logo ? URL.createObjectURL(logo) : null), [logo]);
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
    if (logo) {
      // הלוגו נשמר לעסק החדש, ומעכשיו נכנס לכל תמונה שנוצרת לו
      try {
        setCreating("מעלה את הלוגו…");
        const assetId = await uploadFile(data.id, logo);
        await getJson(`/api/admin/businesses/${data.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile: { logo_asset_id: assetId } }) });
      } catch (e) {
        setError(`הלקוח נוסף, אבל הלוגו לא עלה: ${e instanceof Error ? e.message : ""}. אפשר להעלות שוב בתיק העסק.`);
      }
      setCreating(null);
    }
    setForm({ name: "", phone: "", website: "" });
    setLogo(null);
    load();
  }

  const missing = status.filter((s) => !s.ok);
  const shown = (list ?? []).filter((b) => !q.trim() || b.name.includes(q.trim()) || b.owner_phones.join(" ").includes(q.replace(/\D/g, "") || "~"));
  const ATT_ICON: Record<string, [IconName, string]> = { failed: ["x", "warn"], stale: ["clock", "gold"], team: ["bell", "gold"], quiet: ["clock", ""], cost: ["chart", "warn"] };
  return (
    <main className="wrap home">
      <header className="home-hero agency">
        <h1>כל הלקוחות</h1>
        <p className="muted">{agentName !== BRAND.name ? `${agentName} · ` : ""}בוחרים לקוח כדי לעבוד איתו, או מוסיפים חדש.</p>
      </header>

      {missing.length > 0 && (
        <Link href="/dashboard/setup" className="att">
          <span className="att-ico warn"><Icon name="settings" /></span>
          <span className="att-body"><b>חסרות הגדרות: {missing.map((m) => m.label).join(", ")}</b><p>{!status.find((s) => s.label === "מסד נתונים")?.ok ? "בלי מסד נתונים הנתונים זמניים. " : ""}לחיצה תראה מה להגדיר</p></span>
        </Link>
      )}

      <div className="stats">
        <div className="stat"><b>{list?.length ?? "–"}</b><span>לקוחות</span></div>
        <div className="stat">
          <b>{list ? list.filter((b) => b.last_inbound_at && Date.now() - Date.parse(b.last_inbound_at) < 7 * 86400000).length : "–"}</b>
          <span>דיברו עם {agentName} השבוע</span>
        </div>
        <div className="stat"><b>₪{(Object.values(usage).reduce((a, x) => a + x, 0) * 3.7).toFixed(0)}</b><span>עלות AI החודש</span></div>
        <div className="stat"><b>{attention.length}</b><span>דורש תשומת לב</span></div>
      </div>

      {attention.length > 0 && (
        <section>
          <div className="sec-h"><h2>דורש תשומת לב</h2></div>
          <div className="att-grid">
            {attention.slice(0, 8).map((a, i) => {
              const [ic, tone] = ATT_ICON[a.kind] ?? ["bell", ""];
              return (
                <Link key={i} href={`/dashboard/${a.business_id}`} className="att">
                  <span className={`att-ico ${tone}`}><Icon name={ic} /></span>
                  <span className="att-body"><b>{a.business}</b><p>{a.text}</p></span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section>
      <div className="sec-h" style={{ alignItems: "center" }}>
        <h2>לקוחות</h2>
        {(list?.length ?? 0) > 4 && <input type="search" placeholder="חיפוש לקוח…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label="חיפוש לקוח" />}
      </div>
      {!list ? (
        loadErr ? <p className="err">{loadErr} <button type="button" className="ghost sm" onClick={() => (setLoadErr(null), load())}>נסה שוב</button></p> : <p className="muted">טוען...</p>
      ) : list.length === 0 ? (
        <div className="empty">עוד אין לקוחות. מוסיפים את הראשון למטה.</div>
      ) : (
        <div className="biz-grid">
          {shown.map((b) => (
            <Link key={b.id} href={`/dashboard/${b.id}`} className="bizcell biz-card">
              <span className="avatar lg" style={{ background: b.profile.brand_color ?? "var(--ink)" }} aria-hidden>{b.name.trim().charAt(0)}</span>
              <span className="biz-card-body">
                <b>{b.name}</b>
                <span className="small muted">{b.last_inbound_at ? `הודעה אחרונה ${new Date(b.last_inbound_at).toLocaleDateString("he-IL")}` : "עוד לא דיבר עם " + agentName}</span>
                <span className="biz-card-chips">
                  <span className={`chip ${b.meta.ad_account_id ? "ok" : ""}`}>{b.meta.ad_account_id ? "Meta מחובר" : "Meta לא מחובר"}</span>
                  {b.settings.package === "premium" && <span className="chip">פרימיום</span>}
                  {(usage[b.id] ?? 0) > 0 && <span className="chip">₪{((usage[b.id] ?? 0) * 3.7).toFixed(0)} החודש</span>}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
      </section>

      <details className="card newbiz" open={list?.length === 0 || undefined}>
        <summary><Icon name="plus" size={16} /> לקוח חדש</summary>
        <form onSubmit={create} className="grid3" style={{ marginTop: 14 }}>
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
            <label className="f">לוגו (אופציונלי)</label>
            <label className="btn-file ghost logo-pick">
              <input type="file" accept="image/*" hidden onChange={(e) => setLogo(e.target.files?.[0] ?? null)} aria-label="לוגו של העסק" />
              {logo ? (
                <>
                  <img src={logoUrl ?? ""} alt="" /> {logo.name.length > 18 ? `${logo.name.slice(0, 16)}…` : logo.name}
                </>
              ) : (
                <><Icon name="download" size={15} /> בחירת קובץ</>
              )}
            </label>
          </div>
          <div>
            <button type="submit" disabled={!!creating}>{creating ?? "הוסף לקוח"}</button>
          </div>
        </form>
        <p className="small muted" style={{ margin: "8px 0 0" }}>הלוגו ייכנס לכל מודעה, פוסט וסרטון. בלי קובץ ננסה להביא אותו מהאתר.</p>
        {error && <div className="err">{error}</div>}
      </details>
    </main>
  );
}
