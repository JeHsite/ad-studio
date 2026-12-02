"use client";

import { useEffect, useState } from "react";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { CreativeStudio } from "@/components/CreativeStudio";
import { StrategyPanel } from "@/components/StrategyPanel";
import { Spinner } from "@/components/ui";
import { downloadText, strategyToMarkdown } from "@/lib/exportPack";
import { StrategySchema, type Strategy } from "@/lib/schema";
import type { Brief, SiteAnalysis } from "@/lib/types";

const STORE_KEY = "ad-studio:last";

interface Saved {
  url: string;
  site: SiteAnalysis | null;
  brief: Brief;
  strategy: Strategy | null;
}

export default function SiteCampaignStudio() {
  const [url, setUrl] = useState("");
  const [site, setSite] = useState<SiteAnalysis | null>(null);
  const [brief, setBrief] = useState<Brief>({});
  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [loading, setLoading] = useState<"analyze" | "strategy" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // שומרים את העבודה האחרונה בדפדפן, כדי שרענון לא ימחק אסטרטגיה שעלתה כסף
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Saved;
        setUrl(s.url);
        setSite(s.site);
        setBrief(s.brief ?? {});
        setStrategy(s.strategy);
      }
    } catch {
      /* אחסון לא זמין */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ url, site, brief, strategy } satisfies Saved));
    } catch {
      /* אחסון מלא או חסום */
    }
  }, [url, site, brief, strategy]);

  async function analyze() {
    setLoading("analyze");
    setError(null);
    setStrategy(null);
    try {
      const res = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSite(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setLoading(null);
    }
  }

  /** טוען חבילה שמורה (קובץ JSON שיוצא מהכלי, או הדוגמה המובנית) בלי לקרוא ל-API */
  function loadPack(data: unknown) {
    const pack = data as Partial<Saved>;
    const parsed = StrategySchema.safeParse(pack.strategy);
    if (!pack.site?.url || !parsed.success) {
      setError("הקובץ לא נראה כמו חבילת קמפיין של הסטודיו");
      return;
    }
    setError(null);
    setSite(pack.site);
    setUrl(pack.site.url);
    setBrief(pack.brief ?? {});
    setStrategy(parsed.data);
  }

  async function loadSample() {
    setError(null);
    try {
      const res = await fetch("/samples/tami-jewelry.json");
      loadPack(await res.json());
    } catch {
      setError("טעינת הדוגמה נכשלה");
    }
  }

  async function importFile(file: File) {
    try {
      loadPack(JSON.parse(await file.text()));
    } catch {
      setError("הקובץ אינו JSON תקין");
    }
  }

  async function buildStrategy() {
    setLoading("strategy");
    setError(null);
    try {
      const res = await fetch("/api/strategy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site, brief }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setStrategy(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setLoading(null);
    }
  }

  const step = strategy ? 3 : site ? 2 : 1;
  const b = (k: keyof Brief) => ({ value: brief[k] ?? "", onChange: (e: { target: { value: string } }) => setBrief({ ...brief, [k]: e.target.value }) });

  return (
    <main className="wrap">
      <nav className="small" style={{ margin: "4px 0 10px" }}>
        <a href="/studio">סטודיו</a> <span className="muted">/ קמפיין מאתר</span>
      </nav>
      <div className="pagehead">
        <div>
          <h1>קמפיין מאתר</h1>
          <p>מקישור לאתר של לקוח לחבילת קמפיין מלאה: אסטרטגיה, טקסטים ותמונות</p>
        </div>
      </div>

      <div className="steps">
        <span className={`step ${step === 1 ? "on" : "done"}`}>1. סריקת האתר</span>
        <span className={`step ${step === 2 ? "on" : step > 2 ? "done" : ""}`}>2. אסטרטגיה וטקסטים</span>
        <span className={`step ${step === 3 ? "on" : ""}`}>3. קריאייטיב</span>
      </div>

      <div className="card">
        <label className="f" htmlFor="url">כתובת האתר של הלקוח</label>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (url) analyze();
          }}
        >
          <input id="url" type="text" dir="ltr" placeholder="example.co.il" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: "1 1 260px" }} />
          <button type="submit" disabled={!url || loading !== null}>
            {loading === "analyze" ? <><Spinner /> סורק...</> : "סרוק אתר"}
          </button>
        </form>
        <div className="row small" style={{ marginTop: 10 }}>
          <span className="muted">או בלי מפתחות API:</span>
          <button className="ghost sm" onClick={loadSample} disabled={loading !== null}>טען דוגמה: Tami Jewelry</button>
          <label className="ghost sm" style={{ cursor: "pointer", color: "var(--accent)", fontWeight: 500 }}>
            ייבוא חבילה (JSON)
            <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </label>
        </div>
        {error && <div className="err">{error}</div>}
      </div>

      {site && <AnalysisPanel site={site} />}

      {site && (
        <div className="card">
          <h2>תדריך לקמפיין</h2>
          <p className="muted small" style={{ marginTop: 0 }}>אופציונלי. כל מה שתכתוב כאן מחדד את האסטרטגיה. שדות ריקים: הכלי מסיק מהאתר.</p>
          <div className="grid2">
            <div>
              <label className="f">מטרה</label>
              <input type="text" placeholder="למשל: מכירות לקראת חנוכה" {...b("goal")} />
            </div>
            <div>
              <label className="f">תקציב פרסום חודשי</label>
              <input type="text" placeholder="למשל: 3,000 ₪" {...b("monthlyBudget")} />
            </div>
            <div>
              <label className="f">אזור</label>
              <input type="text" placeholder="למשל: כל הארץ / רדיוס 15 ק״מ מרחובות" {...b("location")} />
            </div>
            <div>
              <label className="f">הערות מהלקוח</label>
              <input type="text" placeholder="מה הכי נמכר, מה רוצים לדחוף" {...b("notes")} />
            </div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button onClick={buildStrategy} disabled={loading !== null}>
              {loading === "strategy" ? <><Spinner /> בונה אסטרטגיה (כדקה-שתיים)...</> : strategy ? "בנה מחדש" : "בנה אסטרטגיה"}
            </button>
            {strategy && (
              <>
                <button className="ghost" onClick={() => downloadText(strategyToMarkdown(strategy, site), `campaign-${new URL(site.url).hostname}.md`)}>
                  הורד חבילה (Markdown)
                </button>
                <button className="ghost" onClick={() => downloadText(JSON.stringify({ site, brief, strategy }, null, 2), `campaign-${new URL(site.url).hostname}.json`, "application/json")}>
                  JSON
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {strategy && <StrategyPanel s={strategy} />}
      {strategy && site && <CreativeStudio key={strategy.business.name + strategy.creatives.length} strategy={strategy} site={site} />}
    </main>
  );
}
