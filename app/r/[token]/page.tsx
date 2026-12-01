import { BRAND } from "@/lib/brand";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as repo from "@/lib/db/repo";
import { signAsset } from "@/lib/files";
import { campaignInsights } from "@/lib/meta/ads";
import { verifyReportToken } from "@/lib/report";
import { israelLocalToUtc } from "@/lib/time";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "דוח שיווק", robots: { index: false, follow: false } };

const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const ils = (n: number) => `₪${Math.round(n).toLocaleString("he-IL")}`;

/** טווח החודש בשעון ישראל: הנוכחי עד עכשיו, או החודש הקודם המלא */
function monthRange(previous: boolean) {
  const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  let y = Number(now.slice(0, 4));
  let m = Number(now.slice(5, 7));
  if (previous) m === 1 ? ((m = 12), (y -= 1)) : (m -= 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  const startLocal = `${y}-${pad(m)}-01`;
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const endLocal = `${nextY}-${pad(nextM)}-01`;
  const lastDay = new Date(Date.UTC(nextY, nextM - 1, 1) - 86400000).toISOString().slice(0, 10);
  return {
    label: `${MONTHS[m - 1]} ${y}`,
    since: israelLocalToUtc(`${startLocal} 00:00`)!,
    until: previous ? israelLocalToUtc(`${endLocal} 00:00`)! : new Date().toISOString(),
    metaRange: { since: startLocal, until: previous ? lastDay : now },
  };
}

export default async function ClientReport({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ m?: string }> }) {
  const { token } = await params;
  const { m } = await searchParams;
  const id = verifyReportToken(token);
  const b = id ? await repo.getBusiness(id) : null;
  if (!b) notFound();

  const range = monthRange(m === "previous");
  const [campaigns, deals, work, ads] = await Promise.all([
    repo.listCampaigns(b.id),
    repo.leadStats(b.id, range.since, range.until),
    repo.workSummary(b.id, range.since, range.until),
    repo.assetsCreated(b.id, ["ad"], range.since, range.until, 6),
  ]);
  const rows = await Promise.all(
    campaigns.map(async (c) => ({ c, s: await campaignInsights(c.meta_campaign_id ?? "demo_", range.metaRange).catch(() => null) })),
  );
  const live = rows.filter((r) => r.s && !r.s.demo && (r.s.spend > 0 || r.c.status === "active"));
  const spend = live.reduce((a, r) => a + (r.s?.spend ?? 0), 0);
  const results = live.reduce((a, r) => a + (r.s?.results ?? 0), 0);
  const agency = process.env.AGENCY_NAME || "";
  const logo = process.env.AGENCY_LOGO_URL;

  const kpis = [
    { label: "הושקע בפרסום", value: spend ? ils(spend) : "—" },
    { label: "פניות מהקמפיינים", value: results ? results.toLocaleString("he-IL") : "—" },
    { label: "לידים", value: deals.total.toLocaleString("he-IL") },
    { label: "עסקאות שנסגרו", value: deals.won.toLocaleString("he-IL"), strong: true },
    { label: "הכנסות מעסקאות", value: deals.revenue ? ils(deals.revenue) : "—" },
    { label: "עלות פרסום לעסקה", value: deals.won && spend ? ils(spend / deals.won) : "—", strong: true },
  ];
  const did = [
    work.ads && `${work.ads} מודעות עוצבו`,
    work.videos && `${work.videos} סרטוני מודעה`,
    work.campaigns && `${work.campaigns} קמפיינים הועלו`,
    work.posts && `${work.posts} פוסטים פורסמו`,
    work.leads_forwarded && `${work.leads_forwarded} לידים הועברו בזמן אמת`,
    work.paused && `${work.paused} קמפיינים נעצרו כדי לחסוך`,
  ].filter(Boolean) as string[];

  return (
    <main className="wrap report">
      <header className="report-head">
        <div>
          <h1 style={{ margin: 0 }}>{b.name}</h1>
          <div className="muted">דוח שיווק · {range.label}{m === "previous" ? "" : " (עד היום)"}</div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <PrintButton />
          {logo ? <img src={logo} alt={agency} style={{ height: 40 }} /> : agency ? <strong>{agency}</strong> : null}
        </div>
      </header>

      <section className="kpis">
        {kpis.map((k) => (
          <div key={k.label} className={`kpi ${k.strong ? "strong" : ""}`}>
            <div className="kpi-value">{k.value}</div>
            <div className="kpi-label">{k.label}</div>
          </div>
        ))}
      </section>

      {!did.length && !live.length && !deals.total && (
        <section className="card">
          <h2>הכל מוכן להתחלה</h2>
          <p style={{ margin: 0 }}>הדף הזה יתמלא מעצמו ברגע שהמודעות והקמפיין הראשון יעלו: כמה הושקע, כמה פניות ועסקאות, ומה עשינו בכל חודש.</p>
        </section>
      )}

      {did.length > 0 && (
        <section className="card">
          <h2>מה עשינו החודש</h2>
          <ul className="clean">{did.map((d) => <li key={d}>{d}</li>)}</ul>
        </section>
      )}

      {live.length > 0 && (
        <section className="card">
          <h2>קמפיינים</h2>
          <table className="t">
            <thead><tr><th>קמפיין</th><th>סטטוס</th><th>הושקע</th><th>פניות</th><th>עלות לפנייה</th></tr></thead>
            <tbody>
              {live.map(({ c, s }) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.status === "active" ? "פעיל" : "מושהה"}</td>
                  <td>{ils(s!.spend)}</td>
                  <td>{s!.results}</td>
                  <td>{s!.cost_per_result ? ils(s!.cost_per_result) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {ads.length > 0 && (
        <section className="card">
          <h2>מודעות שעוצבו החודש</h2>
          <div className="products">
            {ads.map((a) => (
              <div className="product" key={a.id}>
                <img src={signAsset(a.id, 7 * 86400)} alt={String(a.meta.headline ?? "")} loading="lazy" style={{ objectFit: "contain", background: "#fff" }} />
              </div>
            ))}
          </div>
        </section>
      )}

      {!deals.won && deals.total > 0 && (
        <p className="muted small">טיפ: כשמסמנים בוואטסאפ איזה לידים נסגרו, הדוח מראה כמה עלתה כל עסקה, ו-Meta לומדת להביא עוד לקוחות כאלה.</p>
      )}
      <footer className="muted small" style={{ marginTop: 24 }}>
        הנתונים מתעדכנים בכל כניסה{agency ? ` · ${agency}` : ""} · מופעל על ידי {BRAND.name} · נוצר בבית ENH
      </footer>
    </main>
  );
}
