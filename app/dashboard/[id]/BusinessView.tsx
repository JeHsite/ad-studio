"use client";

import { getJson } from "../../_brand/load";
import { ProductsTab } from "./ProductsTab";
import { CreateTab } from "./CreateTab";
import { SocialCard } from "./SocialCard";
import { AuditTable } from "../../_brand/AuditTable";
import type { AuditEntry } from "@/lib/audit";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssetInfo, Business, Campaign, ChatMessage, Lead, PendingAction, ScheduledPost, Task } from "@/lib/db/repo";
import { LogoCard } from "./LogoKit";
import { BusinessHome } from "./BusinessHome";
import { isClient, useMe } from "../../_brand/useMe";
import { OwnerAccess } from "./OwnerAccess";

interface Data {
  business: Business;
  messages: ChatMessage[];
  pending: PendingAction[];
  campaigns: Campaign[];
  leads: Lead[];
  tasks: Task[];
  assets: AssetInfo[];
  usage: { total_usd: number; by_kind: Record<string, number>; turns: number };
  posts: ScheduledPost[];
  deals: { total: number; won: number; lost: number; revenue: number };
  usd_ils: number;
}

type Tab = "home" | "chat" | "create" | "products" | "campaigns" | "approvals" | "content" | "leads" | "file" | "connections" | "tasks" | "log";

/** 6 אזורים (בתפריט הצד) במקום 11 לשוניות. בתוך אזור, ניווט משני קטן */
const GROUPS: { tabs: [Tab, string][] }[] = [
  { tabs: [["home", "בית"], ["chat", "השיחה המלאה"]] },
  { tabs: [["create", "יצירות"], ["products", "מוצרים מהאתר"]] },
  { tabs: [["campaigns", "קמפיינים"], ["approvals", "אישורים"], ["content", "לוח תוכן"]] },
  { tabs: [["leads", "לידים"]] },
  { tabs: [["file", "פרטי העסק"], ["connections", "חיבורים"], ["tasks", "משימות"], ["log", "יומן פעולות"]] },
];

const STATUS_HE: Record<string, string> = {
  pending: "ממתין",
  approved: "אושר",
  rejected: "בוטל",
  executed: "בוצע",
  failed: "נכשל",
  expired: "פג",
  active: "פעיל",
  paused: "מושהה",
  demo: "הדגמה",
  open: "פתוח",
  done: "בוצע",
  sent: "נשלח",
  new: "חדש",
  won: "סגר",
  lost: "לא סגר",
  draft: "טיוטה",
  published: "פורסם",
  cancelled: "בוטל",
};
const TYPE_HE: Record<string, string> = { campaign_launch: "הפעלת קמפיין", budget_change: "שינוי תקציב", post_publish: "פרסום פוסט", content_week: "לוח תוכן" };

/** עיצוב בסגנון וואטסאפ: *הדגשה* */
function waText(text: string): React.ReactNode[] {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    /^\*[^*\n]+\*$/.test(part) ? <b key={i}>{part.slice(1, -1)}</b> : part,
  );
}

const fmt = (iso: string) => new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

const HASH_TABS: Record<string, Tab> = { home: "home", chat: "chat", create: "create", video: "create", products: "products", campaigns: "campaigns", approvals: "approvals", content: "content", leads: "leads", file: "file", logo: "file", connections: "connections", tasks: "tasks", log: "log" };
const tabFromHash = (h: string): Tab | null => HASH_TABS[h.replace(/^#/, "")] ?? null;
/** אזורים של הסוכנות בלבד: בעל עסק לא רואה אותם (וגם השרת חוסם את הפעולות שבהם) */
const AGENCY_TABS: Tab[] = ["connections", "tasks", "log"];

export function BusinessView({ id, agentName }: { id: string; agentName: string }) {
  const [data, setData] = useState<Data | null>(null);
  const me = useMe();
  const client = isClient(me);
  const [rawTab, setTab] = useState<Tab>(() => (typeof window !== "undefined" ? tabFromHash(window.location.hash) ?? "home" : "home"));
  // קישורים כמו #products או #create מחליפים טאב גם בלי טעינה מחדש
  useEffect(() => {
    const onHash = () => {
      setTab(tabFromHash(location.hash) ?? "home");
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  // טעינה עמידה: שגיאה מוצגת עם "נסה שוב", לא נתקעים על "טוען..." לנצח
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/businesses/${id}`, { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (r.status === 401) return void (location.href = `/login?next=${encodeURIComponent(location.pathname)}`);
      if (!r.ok || !j?.business) return setLoadErr(r.status === 404 ? "הלקוח הזה לא נמצא (אולי נמחק)." : (j?.error ?? `השרת החזיר שגיאה (${r.status}).`));
      setLoadErr(null);
      setData(j);
    } catch {
      setLoadErr("אין חיבור לשרת כרגע. בודקים את האינטרנט ומנסים שוב.");
    }
  }, [id]);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const onMsgs = (e: Event) => {
      if ((e as CustomEvent<{ businessId: string }>).detail?.businessId === id) load();
    };
    addEventListener("saar:messages", onMsgs);
    return () => removeEventListener("saar:messages", onMsgs);
  }, [id, load]);

  if (!data)
    return (
      <main className="wrap">
        {loadErr ? (
          <div className="card load-fail" role="alert">
            <h2>לא הצלחתי לטעון את הלקוח</h2>
            <p className="muted">{loadErr}</p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" onClick={() => { setLoadErr(null); load(); }}>נסה שוב</button>
              <button type="button" className="ghost" onClick={() => location.reload()}>רענון הדף</button>
              <Link href="/dashboard" className="small">← לרשימת הלקוחות</Link>
            </div>
          </div>
        ) : (
          <div className="skel" aria-busy="true" aria-label="טוען">
            <div className="skel-line w40" />
            <div className="skel-line w60" />
            <div className="skel-row">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>
            <div className="skel-box" />
            {slow && (
              <p className="small muted">
                זה לוקח יותר מהרגיל… <button type="button" className="ghost sm" onClick={() => location.reload()}>רענון</button>
              </p>
            )}
          </div>
        )}
      </main>
    );
  const b = data.business;
  const tab: Tab = client && AGENCY_TABS.includes(rawTab) ? "home" : rawTab;
  const openApprovals = data.pending.filter((p) => p.status === "pending").length;
  const found = GROUPS.find((g) => g.tabs.some(([t]) => t === tab)) ?? GROUPS[0];
  const group = client ? { tabs: found.tabs.filter(([t]) => !AGENCY_TABS.includes(t)) } : found;

  return (
    <main className="wrap">
      <div className="bizbar">
        {b.profile.logo_asset_id ? <img className="av" src={`/api/files/${b.profile.logo_asset_id}`} alt="" width={44} height={44} /> : <span className="av" style={{ background: b.profile.brand_color ?? "#111a1b", color: "#fff" }} aria-hidden>{b.name.trim().charAt(0)}</span>}
        <h1>{b.name}</h1>
        <div className="chips">
          {!client && <span className="chip">{b.settings.package === "premium" ? "פרימיום" : "בסיסית"}</span>}
          <span className={`chip ${b.meta.ad_account_id ? "ok" : "warn"}`}>{b.meta.ad_account_id ? "פייסבוק ואינסטגרם מחוברים" : "פייסבוק לא מחובר"}</span>
          {!client && <span className="chip" title={`${data.usage.turns} תורות שיחה החודש`}>עלות החודש ₪{(data.usage.total_usd * data.usd_ils).toFixed(2)}</span>}
        </div>
      </div>

      {group.tabs.length > 1 && (
        <nav className="subnav" aria-label="באזור הזה">
          {group.tabs.map(([t, label]) => (
            <a key={t} href={`#${t}`} className={tab === t ? "on" : ""} aria-current={tab === t ? "page" : undefined}>
              {label}
              {t === "approvals" && openApprovals ? ` (${openApprovals})` : ""}
            </a>
          ))}
        </nav>
      )}
      {group.tabs.length === 1 && <div style={{ height: 18 }} />}

      {tab === "home" && <BusinessHome business={b} pending={data.pending} leads={data.leads} campaigns={data.campaigns} assets={data.assets} deals={data.deals} agency={!client} />}
      {tab === "chat" && <Chat data={data} agentName={agentName} onUpdate={(messages) => { setData({ ...data, messages }); load(); }} />}
      {tab === "file" && <BusinessFile data={data} onSaved={load} />}
      {tab === "products" && <ProductsTab businessId={b.id} website={b.profile.links?.website} />}
      {tab === "approvals" && (
        <div className="card">
          <h2>בקשות אישור</h2>
          {data.pending.length === 0 ? <p className="muted">אין עדיין.</p> : (
            <table className="t">
              <thead><tr><th>מתי</th><th>סוג</th><th>סטטוס</th><th>פרטים</th><th></th></tr></thead>
              <tbody>
                {data.pending.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{fmt(p.created_at)}</td>
                    <td>{TYPE_HE[p.type] ?? p.type}</td>
                    <td><span className={`chip ${p.status === "executed" ? "ok" : p.status === "failed" ? "no" : ""}`}>{STATUS_HE[p.status]}</span></td>
                    <td className="small">{String((p.payload as { name?: string; text?: string; campaign_name?: string }).name ?? (p.payload as { campaign_name?: string }).campaign_name ?? (p.payload as { text?: string }).text?.slice(0, 80) ?? "")}{p.result?.error ? <div className="err">{String(p.result.error)}</div> : null}</td>
                    <td>{p.status === "pending" && <Decide businessId={b.id} actionId={p.id} onDone={load} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === "campaigns" && (
        <div className="card">
          <h2>קמפיינים</h2>
          {data.campaigns.length === 0 ? <p className="muted">עוד לא עלו קמפיינים.</p> : (
            <table className="t">
              <thead><tr><th>שם</th><th>יעד</th><th>תקציב יומי</th><th>סטטוס</th><th>מזהה Meta</th></tr></thead>
              <tbody>
                {data.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.objective}</td>
                    <td>{c.daily_budget} ₪</td>
                    <td><span className={`chip ${c.status === "active" ? "ok" : ""}`}>{STATUS_HE[c.status] ?? c.status}</span></td>
                    <td className="small muted" dir="ltr">{c.meta_campaign_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === "leads" && <Leads data={data} onChange={load} />}
      {tab === "create" && <CreateTab businessId={b.id} />}
      {tab === "content" && (
        <div className="card">
          <h2>לוח תוכן</h2>
          {data.posts.length === 0 ? <p className="muted">אין פוסטים מתוזמנים. בחבילת פרימיום הסוכן מציע לוח שבועי לאישור.</p> : (
            <table className="t">
              <thead><tr><th>תאריך</th><th>פוסט</th><th>פלטפורמות</th><th>סטטוס</th></tr></thead>
              <tbody>
                {data.posts.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{p.scheduled_for}</td>
                    <td className="small">{p.asset_id && <img src={`/api/files/${p.asset_id}`} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6, float: "left", marginInlineStart: 8 }} />}{p.text.slice(0, 140)}</td>
                    <td className="small">{p.platforms.join(", ")}</td>
                    <td><span className={`chip ${p.status === "published" ? "ok" : p.status === "failed" ? "no" : ""}`}>{STATUS_HE[p.status] ?? p.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === "tasks" && (
        <div className="card">
          <h2>משימות ותזכורות</h2>
          {data.tasks.length === 0 ? <p className="muted">אין משימות.</p> : (
            <table className="t">
              <thead><tr><th>משימה</th><th>מתי</th><th>סטטוס</th></tr></thead>
              <tbody>
                {data.tasks.map((t) => (
                  <tr key={t.id}><td>{t.text}</td><td className="small">{t.due_at ? fmt(t.due_at) : "—"}</td><td><span className="chip">{STATUS_HE[t.status]}</span></td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === "log" && <BusinessAudit businessId={b.id} />}
      {tab === "connections" && (
        <>
          <OwnerAccess business={b} />
          <Onboarding business={b} onPickAsset={load} />
          <SocialCard businessId={b.id} />
          <Connections key={JSON.stringify(b.meta)} business={b} onSaved={load} />
        </>
      )}
    </main>
  );
}

// ---------- יומן פעולות של העסק ----------

function BusinessAudit({ businessId }: { businessId: string }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  useEffect(() => {
    fetch(`/api/admin/audit?business_id=${businessId}`).then((r) => r.json()).then(setEntries).catch(() => setEntries([]));
  }, [businessId]);
  return (
    <div className="card">
      <h2>יומן פעולות</h2>
      <p className="small muted">כל שינוי בהגדרות, כל אישור או ביטול של בעל העסק, וכל עדכון ליד: מי, מתי, ומה היה לפני.</p>
      {entries ? <div className="tscroll"><AuditTable entries={entries} showBusiness={false} /></div> : <p className="muted">טוען…</p>}
    </div>
  );
}

// ---------- סימולטור ----------

function Chat({ data, agentName, onUpdate }: { data: Data; agentName: string; onUpdate: (m: ChatMessage[]) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const msgs = data.messages;

  useEffect(() => {
    // בדפדפנים חדשים scrollIntoView מחזיר Promise, ואסור להחזיר אותו מ-effect
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, busy]);

  async function send(fields: Record<string, string | Blob>, preview: string) {
    setBusy(true);
    setError(null);
    setOptimistic(preview);
    const form = new FormData();
    form.set("business_id", data.business.id);
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    try {
      const res = await fetch("/api/admin/simulate", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      onUpdate(json.messages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setBusy(false);
      setOptimistic(null);
    }
  }

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>שיחה עם {agentName}</h2>
        <span className="small muted">סימולטור: אותו סוכן כמו בוואטסאפ. הודעות מוואטסאפ האמיתי מופיעות כאן גם הן.</span>
      </div>
      <div className="chat" style={{ marginTop: 12 }}>
        {msgs.length === 0 && !optimistic && (
          <div className="bubble sys">
            נסה: &quot;היי, בוא נכיר. האתר שלנו הוא {data.business.profile.links?.website ?? "..."}&quot;
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.role === "user" ? "me" : m.role === "system" ? "sys" : "agent"}`}>
            {m.extra?.image_asset_id && <img src={`/api/files/${m.extra.image_asset_id}`} alt="" />}
            {m.extra?.video_asset_id && <video src={`/api/files/${m.extra.video_asset_id}`} controls playsInline style={{ display: "block", maxWidth: 280, borderRadius: 8, marginBottom: 6 }} />}
            {waText(m.text)}
            {m.extra?.buttons?.length ? (
              <div className="waButtons">
                {m.extra.buttons.map((btn) => (
                  <button key={btn.id} disabled={busy} onClick={() => send({ button_id: btn.id, button_title: btn.title }, `[${btn.title}]`)}>
                    {btn.title}
                  </button>
                ))}
              </div>
            ) : null}
            <span className="time">{new Date(m.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}{m.channel === "whatsapp" ? " · וואטסאפ" : ""}</span>
          </div>
        ))}
        {optimistic && <div className="bubble me">{optimistic}</div>}
        {busy && <div className="typing">{agentName} מקלידה…</div>}
        <div ref={endRef} />
      </div>
      {error && <div className="err">{error}</div>}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !busy) {
            send({ text }, text);
            setText("");
          }
        }}
      >
        <button type="button" className="ghost" onClick={() => fileRef.current?.click()} disabled={busy} title="שליחת תמונה או הקלטה">📎</button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,audio/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) send({ file: f, text }, f.type.startsWith("audio/") ? "🎤 הקלטה" : `🖼️ ${text || "תמונה"}`);
            setText("");
            e.target.value = "";
          }}
        />
        <input type="text" placeholder="כתוב הודעה" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
        <button type="submit" disabled={busy || !text.trim()}>שלח</button>
      </form>
    </div>
  );
}

// ---------- תיק עסק ----------

function BusinessFile({ data, onSaved }: { data: Data; onSaved: () => void }) {
  const p = data.business.profile;
  const rows: [string, React.ReactNode][] = [
    ["מה מוכרים", p.what_we_sell],
    ["קהל", p.audience],
    ["אזור", p.area],
    ["טון", p.tone],
    ["הצעות", p.offers],
    ["מילים אסורות", p.forbidden?.join(", ")],
    ["צבע מותג", p.brand_color && <span><span style={{ display: "inline-block", width: 14, height: 14, background: p.brand_color, borderRadius: 3, verticalAlign: -2 }} /> {p.brand_color}</span>],
    ["קישורים", p.links && Object.entries(p.links).filter(([, v]) => v).map(([k, v]) => <div key={k} dir="ltr" style={{ textAlign: "right" }}>{k}: {v}</div>)],
    ["סריקת אתר", p.website_scan_at && fmt(p.website_scan_at)],
  ];
  return (
    <>
      <div className="card">
        <h2>תיק העסק</h2>
        <p className="small muted" style={{ marginTop: 0 }}>הסוכן ממלא את התיק בעצמו מתוך השיחה ומסריקת האתר.</p>
        <dl className="kv">
          {rows.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>{k}</dt>
              <dd>{v || <span className="muted">—</span>}</dd>
            </div>
          ))}
        </dl>
        {p.notes?.length ? (
          <>
            <h3>זיכרון</h3>
            <ul className="clean">{p.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </>
        ) : null}
      </div>
      <LogoCard businessId={data.business.id} brandName={data.business.name} color={p.brand_color ?? "#2a2f5c"} logoAssetId={p.logo_asset_id} placement={p.logo_placement} onSaved={onSaved} />
      {p.products?.length ? (
        <div className="card">
          <h2>מוצרים ({p.products.length})</h2>
          <div className="products">
            {p.products.map((pr) => (
              <div className="product" key={pr.url ?? pr.name}>
                {pr.image && <img src={pr.image} alt={pr.name} loading="lazy" />}
                <div>{pr.name}{pr.price ? <div className="muted">{pr.price} ₪</div> : null}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {data.assets.some((a) => a.kind === "file") ? (
        <div className="card">
          <h2>קבצים להעלאה</h2>
          <ul className="clean">
            {data.assets.filter((a) => a.kind === "file").map((a) => (
              <li key={a.id}>
                <a href={`/api/files/${a.id}`}>{String(a.meta.filename ?? a.id)}</a>
                <span className="small muted"> · {String(a.meta.campaign ?? "")} · {fmt(a.created_at)}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">קבצי Google Ads Editor: פותחים את Editor ← חשבון ← ייבוא ← מקובץ CSV ← בודקים ← מפרסמים.</p>
        </div>
      ) : null}
      {data.assets.length ? (
        <div className="card">
          <h2>תמונות ומודעות</h2>
          <div className="products">
            {data.assets.filter((a) => a.kind !== "poster" && a.kind !== "file").map((a) => (
              <div className="product" key={a.id}>
                {a.mime.startsWith("video/") ? (
                  <video src={`/api/files/${a.id}`} controls playsInline style={{ width: "100%", aspectRatio: "9/16", objectFit: "cover", background: "#000" }} />
                ) : (
                  <img src={`/api/files/${a.id}`} alt="" loading="lazy" style={{ objectFit: "contain", background: "#fff" }} />
                )}
                <div className="small">{{ logo: "לוגו", photo: "תמונה", upload: "נשלחה", ad: "מודעה", video: "סרטון", poster: "פוסטר" }[a.kind] ?? a.kind}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

// ---------- חיבורים והגדרות ----------

function Connections({ business, onSaved }: { business: Business; onSaved: () => void }) {
  const [f, setF] = useState({
    name: business.name,
    phones: business.owner_phones.join(", "),
    ad_account_id: business.meta.ad_account_id ?? "",
    page_id: business.meta.page_id ?? "",
    ig_user_id: business.meta.ig_user_id ?? "",
    max_daily_budget: business.settings.max_daily_budget?.toString() ?? "",
    dataset_id: business.meta.dataset_id ?? "",
    package: business.settings.package ?? "basic",
    monthly_cost_cap_ils: business.settings.monthly_cost_cap_ils?.toString() ?? "",
    weekly_report: business.settings.weekly_report !== false,
  });
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await fetch(`/api/admin/businesses/${business.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: f.name,
        owner_phones: f.phones.split(",").map((x) => x.trim()).filter(Boolean),
        meta: { ad_account_id: f.ad_account_id || undefined, page_id: f.page_id || undefined, ig_user_id: f.ig_user_id || undefined, dataset_id: f.dataset_id || undefined },
        settings: {
          max_daily_budget: f.max_daily_budget ? Number(f.max_daily_budget) : undefined,
          weekly_report: f.weekly_report,
          package: f.package as "basic" | "premium",
          monthly_cost_cap_ils: f.monthly_cost_cap_ils ? Number(f.monthly_cost_cap_ils) : undefined,
        },
      }),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    onSaved();
  }

  const field = (key: keyof typeof f, label: string, hint?: string, ltr = true) => (
    <div>
      <label className="f">{label}</label>
      <input type="text" dir={ltr ? "ltr" : "rtl"} value={String(f[key])} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
      {hint && <div className="small muted">{hint}</div>}
    </div>
  );

  return (
    <form className="card" onSubmit={save}>
      <h2>חיבורים והגדרות</h2>
      <div className="grid2">
        {field("name", "שם העסק", undefined, false)}
        {field("phones", "מספרי וואטסאפ של בעלי העסק", "מופרדים בפסיק. רק מהמספרים האלה הסוכן מקבל הוראות.")}
        {field("ad_account_id", "חשבון מודעות (Ad Account ID)", "act_123... מתוך Business Settings של הלקוח, אחרי שקיבלתם גישת שותף")}
        {field("page_id", "מזהה דף פייסבוק (Page ID)")}
        {field("ig_user_id", "מזהה חשבון אינסטגרם עסקי", "אופציונלי, לפרסום פוסטים באינסטגרם")}
        {field("max_daily_budget", "תקרת תקציב יומי (₪)", "הסוכן לא יציע קמפיין מעל הסכום הזה")}
        {field("dataset_id", "Pixel / Dataset ID", "לשליחת עסקאות שנסגרו ל-Meta (Conversions API), כדי שתלמד להביא לידים שסוגרים")}
        <div>
          <label className="f">חבילה</label>
          <select value={f.package} onChange={(e) => setF({ ...f, package: e.target.value as "basic" | "premium" })}>
            <option value="basic">בסיסית: מודעות, קמפיינים, לידים, דוחות</option>
            <option value="premium">פרימיום: + סרטונים, מחקר מתחרים, לוח תוכן</option>
          </select>
        </div>
        {field("monthly_cost_cap_ils", "תקרת עלות פנימית לחודש (₪)", "ריק = ברירת המחדל של החבילה (בסיסית ₪60, פרימיום ₪150). מעליה עוברים למודל החסכוני")}
      </div>
      <label className="row small" style={{ marginTop: 12, gap: 6 }}>
        <input type="checkbox" checked={f.weekly_report} onChange={(e) => setF({ ...f, weekly_report: e.target.checked })} /> לשלוח דוח שבועי בוואטסאפ (ימי ראשון בבוקר)
      </label>
      <div className="row" style={{ marginTop: 14 }}>
        <button type="submit">שמור</button>
        {saved && <span className="chip ok">נשמר</span>}
      </div>
    </form>
  );
}

// ---------- לידים ומעקב סגירות ----------

function Leads({ data, onChange }: { data: Data; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const d = data.deals;
  async function set(id: string, status: "won" | "lost" | "open") {
    let deal_value: number | undefined;
    if (status === "won") {
      const v = prompt("סכום העסקה בשקלים (אפשר להשאיר ריק)");
      if (v && !Number.isNaN(Number(v))) deal_value = Number(v);
    }
    setBusy(id);
    await fetch(`/api/admin/leads/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, deal_value }) });
    setBusy(null);
    onChange();
  }
  return (
    <div className="card">
      <h2>לידים ומעקב סגירות</h2>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="chip">30 יום: {d.total} לידים</span>
        <span className="chip ok">{d.won} סגרו</span>
        <span className="chip no">{d.lost} לא סגרו</span>
        {d.revenue ? <span className="chip ok">₪{d.revenue.toLocaleString("he-IL")} הכנסות</span> : null}
        {d.total ? <span className="chip">אחוז סגירה {Math.round((d.won / d.total) * 100)}%</span> : null}
      </div>
      {data.leads.length === 0 ? <p className="muted">אין לידים עדיין. לידים מטופסי Meta נכנסים לכאן ונשלחים לבעל העסק בוואטסאפ מיד, ויממה אחר כך הסוכן שואלת אם סגרו.</p> : (
        <table className="t">
          <thead><tr><th>מתי</th><th>שם</th><th>טלפון</th><th>מקור</th><th>סטטוס</th><th>סכום</th><th></th></tr></thead>
          <tbody>
            {data.leads.map((l) => (
              <tr key={l.id}>
                <td className="small">{fmt(l.created_at)}</td>
                <td>{String(l.data.full_name ?? l.data.name ?? "")}</td>
                <td dir="ltr" style={{ textAlign: "right" }}>{String(l.data.phone_number ?? l.data.phone ?? "")}</td>
                <td className="small muted">{l.source}</td>
                <td><span className={`chip ${l.status === "won" ? "ok" : l.status === "lost" ? "no" : ""}`}>{STATUS_HE[l.status]}</span>{l.capi_sent ? <span className="small muted" title="נשלח ל-Meta"> ↗</span> : null}</td>
                <td>{l.deal_value ? `₪${l.deal_value.toLocaleString("he-IL")}` : "—"}</td>
                <td className="row" style={{ gap: 4 }}>
                  <button className="ghost sm" disabled={busy === l.id} onClick={() => set(l.id, "won")}>סגר</button>
                  <button className="ghost sm" disabled={busy === l.id} onClick={() => set(l.id, "lost")}>לא</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------- קליטה וחיבור Meta ----------

interface CheckItem {
  key: string;
  label: string;
  ok: boolean;
  detail?: string;
  fix?: string;
}

function Onboarding({ business, onPickAsset }: { business: Business; onPickAsset: () => void }) {
  const [info, setInfo] = useState<{ wa_link: string | null; qr: string | null; report_url: string | null } | null>(null);
  const [check, setCheck] = useState<{ ready: boolean; items: CheckItem[] } | null>(null);
  const [assets, setAssets] = useState<{ ad_accounts: { id: string; name: string }[]; pages: { id: string; name: string }[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    getJson<typeof info>(`/api/admin/businesses/${business.id}/onboarding`).then(setInfo).catch(() => setInfo({ wa_link: null, qr: null, report_url: null }));
    getJson<typeof assets>("/api/admin/shared-assets").then(setAssets).catch(() => {});
  }, [business.id]);

  async function post(action: "check" | "welcome") {
    setBusy(action);
    setNote(null);
    const r = await fetch(`/api/admin/businesses/${business.id}/onboarding`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const data = await r.json();
    setBusy(null);
    if (action === "check") setCheck(data);
    else setNote(data.welcomed ? "הודעת הפתיחה נשלחה ✓" : "ההודעה לא נשלחה (וואטסאפ לא מוגדר, או חסרה תבנית welcome)");
  }

  async function pick(field: "ad_account_id" | "page_id", value: string) {
    if (!value) return;
    await fetch(`/api/admin/businesses/${business.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ meta: { [field]: value } }) });
    onPickAsset();
  }

  const p = business.profile;
  return (
    <div className="card">
      <h2>קליטת הלקוח</h2>
      <div className="row" style={{ alignItems: "flex-start", gap: 20 }}>
        {info?.qr && <img src={info.qr} alt="QR לשיחה עם הסוכן" width={140} height={140} style={{ borderRadius: 8, background: "#fff" }} />}
        <div style={{ flex: "1 1 280px" }}>
          <ol className="small" style={{ marginTop: 0, paddingInlineStart: 18 }}>
            <li>{p.website_scan_at ? "✓ האתר נסרק" : "○ סריקת אתר (קורה אוטומטית כשיש אתר)"}</li>
            <li>{p.onboarded_at ? "✓ שיחת היכרות הושלמה" : "○ שיחת היכרות (הסוכן מוביל אותה)"}</li>
            <li>{p.meta_ready_at ? "✓ Meta מחובר ומוכן" : "○ חיבור Meta (הסוכן מדריך את בעל העסק)"}</li>
          </ol>
          {info?.wa_link ? (
            <div className="small">
              קישור לשיחה עם הסוכן (לשלוח ללקוח או לסרוק):{" "}
              <a href={info.wa_link} target="_blank" rel="noreferrer" dir="ltr">wa.me</a>{" "}
              <button className="ghost sm" onClick={() => navigator.clipboard.writeText(info.wa_link!)}>העתק</button>
            </div>
          ) : (
            <div className="small muted">כדי לקבל קישור ו-QR: להגדיר WHATSAPP_DISPLAY_NUMBER (מספר הוואטסאפ של הסוכן).</div>
          )}
          {info?.report_url && (
            <div className="small" style={{ marginTop: 6 }}>
              דף לקוח חי: <a href={info.report_url} target="_blank" rel="noreferrer">פתח</a>{" "}
              <button className="ghost sm" onClick={() => navigator.clipboard.writeText(info.report_url!)}>העתק</button>
            </div>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="sm" onClick={() => post("check")} disabled={!!busy}>{busy === "check" ? "בודק..." : "בדוק חיבור Meta"}</button>
            <button className="ghost sm" onClick={() => post("welcome")} disabled={!!busy || !business.owner_phones.length}>שלח הודעת פתיחה</button>
          </div>
          {note && <div className="small" style={{ marginTop: 6 }}>{note}</div>}
        </div>
      </div>

      {check && (
        <div style={{ marginTop: 12 }}>
          <div className={`chip ${check.ready ? "ok" : "no"}`}>{check.ready ? "מוכן לקמפיינים" : "עוד לא מוכן"}</div>
          <ul className="clean">
            {check.items.map((i) => (
              <li key={i.key}>
                {i.ok ? "✓" : "✕"} {i.label}
                {i.detail ? <span className="muted small"> · {i.detail}</span> : null}
                {!i.ok && i.fix ? <div className="small muted">{i.fix}</div> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {assets && (assets.ad_accounts.length > 0 || assets.pages.length > 0) && (
        <div className="grid2" style={{ marginTop: 12 }}>
          <div>
            <label className="f">חשבונות מודעות ששותפו עם הסוכנות</label>
            <select defaultValue="" onChange={(e) => pick("ad_account_id", e.target.value)}>
              <option value="">בחר כדי לשייך ללקוח</option>
              {assets.ad_accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
            </select>
          </div>
          <div>
            <label className="f">דפים ששותפו עם הסוכנות</label>
            <select defaultValue="" onChange={(e) => pick("page_id", e.target.value)}>
              <option value="">בחר כדי לשייך ללקוח</option>
              {assets.pages.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * אישור או ביטול מהמסך: אותה דרך בדיוק כמו כפתור בוואטסאפ (approve:/reject:), כך שהקוד מבצע
 * בדיוק את הטיוטה שהוצגה, לחיצה כפולה לא מפעילה פעמיים, והשרת בודק שהבקשה שייכת לעסק.
 */
function Decide({ businessId, actionId, onDone }: { businessId: string; actionId: string; onDone: () => void }) {
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function go(verb: "approve" | "reject") {
    if (verb === "approve" && !confirm("לאשר? סער יבצע בדיוק את מה שבטיוטה.")) return;
    setBusy(verb);
    setErr(null);
    const f = new FormData();
    f.set("business_id", businessId);
    f.set("button_id", `${verb}:${actionId}`);
    f.set("button_title", verb === "approve" ? "✅ אשר" : "✖️ בטל");
    const r = await fetch("/api/admin/simulate", { method: "POST", body: f }).catch(() => null);
    setBusy(null);
    if (!r?.ok) return setErr("לא הצליח. נסו שוב או דרך סער");
    dispatchEvent(new Event("saar:messages"));
    onDone();
  }
  return (
    <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
      <button type="button" className="sm" disabled={!!busy} onClick={() => go("approve")}>{busy === "approve" ? "מאשר…" : "אישור"}</button>
      <button type="button" className="ghost sm" disabled={!!busy} onClick={() => go("reject")}>{busy === "reject" ? "מבטל…" : "ביטול"}</button>
      <button type="button" className="quiet sm" onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: { text: `אני רוצה לשנות משהו בבקשה ${actionId}: `, businessId } }))}>שינוי</button>
      {err && <span className="err small">{err}</span>}
    </span>
  );
}

