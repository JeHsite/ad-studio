"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ASPECTS,
  downloadCanvas,
  drawAd,
  ensureFonts,
  loadImage,
  type Aspect,
  type FontFamily,
  type Overlay,
  type Template,
} from "@/lib/compose";
import type { Strategy } from "@/lib/schema";
import type { Product, SiteAnalysis } from "@/lib/types";
import { Spinner, Why } from "./ui";

type Source = "ai" | "product" | "none";

interface CreativeState {
  overlay: Overlay;
  productImage: string | null;
  source: Source;
  ai: Partial<Record<Aspect, string>>;
  prompt: string;
}

function findProduct(products: Product[], name: string): Product | undefined {
  if (!name) return undefined;
  return products.find((p) => p.name === name) ?? products.find((p) => p.name.includes(name) || name.includes(p.name));
}

export function CreativeStudio({ strategy, site }: { strategy: Strategy; site: SiteAnalysis }) {
  const productImages = useMemo(
    () => site.products.flatMap((p) => p.images.slice(0, 3).map((src) => ({ src, label: p.name }))),
    [site.products],
  );

  const [states, setStates] = useState<CreativeState[]>(() =>
    strategy.creatives.map((c) => {
      const p = findProduct(site.products, c.product_name);
      const img = p?.images[0] ?? null;
      return {
        overlay: { ...c.overlay },
        productImage: img,
        source: img ? "product" : "none",
        ai: {},
        prompt: c.image_prompt_en,
      };
    }),
  );
  const [idx, setIdx] = useState(0);
  const [aspect, setAspect] = useState<Aspect>("4:5");
  const [template, setTemplate] = useState<Template>("gradient");
  const [font, setFont] = useState<FontFamily>("Heebo");
  const [color, setColor] = useState(site.themeColor && /^#[0-9a-f]{6}$/i.test(site.themeColor) ? site.themeColor : "#3b5bdb");
  const [brand, setBrand] = useState(site.siteName);
  const [safe, setSafe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const c = strategy.creatives[idx];
  const st = states[idx];
  const update = (patch: Partial<CreativeState>) =>
    setStates((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const bgSrc = st.source === "ai" ? st.ai[aspect] ?? Object.values(st.ai)[0] ?? null : st.source === "product" ? st.productImage : null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await ensureFonts(font);
      let img: HTMLImageElement | null = null;
      if (bgSrc) {
        try {
          img = await loadImage(bgSrc);
        } catch {
          setError("לא הצלחתי לטעון את התמונה");
        }
      }
      if (!cancelled && canvasRef.current) {
        drawAd(canvasRef.current, { aspect, template, font, color, brand, overlay: st.overlay, image: img, showSafeZones: safe });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bgSrc, aspect, template, font, color, brand, st.overlay, safe]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const withReference = c.image_mode === "product_scene" && st.productImage;
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: st.prompt, aspect, referenceImageUrl: withReference ? st.productImage : undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "יצירת התמונה נכשלה");
      update({ ai: { ...st.ai, [aspect]: data.url }, source: "ai" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setBusy(false);
    }
  }

  async function downloadAll() {
    await ensureFonts(font);
    const off = document.createElement("canvas");
    for (const a of Object.keys(ASPECTS) as Aspect[]) {
      const src = st.source === "ai" ? st.ai[a] ?? bgSrc : bgSrc;
      const img = src ? await loadImage(src).catch(() => null) : null;
      drawAd(off, { aspect: a, template, font, color, brand, overlay: st.overlay, image: img });
      downloadCanvas(off, `${c.angle_id}-${idx + 1}-${a.replace(":", "x")}.png`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  const setOverlay = (k: keyof Overlay, v: string) => update({ overlay: { ...st.overlay, [k]: v } });

  return (
    <div className="card">
      <h2>סטודיו קריאייטיב</h2>
      <div className="creativeList">
        {strategy.creatives.map((cr, i) => (
          <button key={i} className={i === idx ? "sm" : "ghost sm"} onClick={() => setIdx(i)}>
            {i + 1}. {strategy.angles.find((a) => a.id === cr.angle_id)?.name ?? cr.angle_id}
          </button>
        ))}
      </div>

      <div className="studio">
        <div>
          <div className="canvasBox">
            <canvas ref={canvasRef} aria-label="תצוגה מקדימה של המודעה" />
          </div>
          <div className="row" style={{ marginTop: 10, justifyContent: "center" }}>
            {(Object.keys(ASPECTS) as Aspect[]).map((a) => (
              <button key={a} className={a === aspect ? "sm" : "ghost sm"} onClick={() => setAspect(a)}>
                {a} · {ASPECTS[a].label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="small" style={{ marginTop: 0 }}>{c.concept}</p>

          <label className="f">רקע</label>
          <div className="row" style={{ marginBottom: 8 }}>
            <button className={st.source === "product" ? "sm" : "ghost sm"} onClick={() => update({ source: "product" })} disabled={!st.productImage}>
              תמונת מוצר
            </button>
            <button className={st.source === "ai" ? "sm" : "ghost sm"} onClick={() => update({ source: "ai" })} disabled={!Object.keys(st.ai).length}>
              תמונת AI
            </button>
            <button className={st.source === "none" ? "sm" : "ghost sm"} onClick={() => update({ source: "none" })}>
              צבע
            </button>
          </div>

          {productImages.length > 0 && (
            <>
              <label className="f">תמונת המוצר (גם כרפרנס ל-AI)</label>
              <select value={st.productImage ?? ""} onChange={(e) => update({ productImage: e.target.value || null, source: e.target.value ? "product" : st.source })}>
                <option value="">ללא</option>
                {productImages.map((p) => (
                  <option key={p.src} value={p.src}>{p.label} · {p.src.split("/").pop()}</option>
                ))}
              </select>
            </>
          )}

          <details style={{ margin: "10px 0" }}>
            <summary className="small">פרומפט לתמונה ({c.image_mode === "product_scene" ? "המוצר בסצנה" : "רקע בלבד"})</summary>
            <textarea value={st.prompt} onChange={(e) => update({ prompt: e.target.value })} dir="ltr" style={{ marginTop: 6 }} />
          </details>
          <button onClick={generate} disabled={busy} style={{ width: "100%" }}>
            {busy ? <><Spinner /> יוצר תמונה (עד דקה)...</> : `צור תמונת AI ל-${aspect}`}
          </button>
          {c.image_mode === "product_scene" && (
            <Why>
              במצב "המוצר בסצנה" המודל מקבל את תמונת המוצר האמיתית ומצלם אותה מחדש בסביבה חדשה. תמיד לבדוק שהתכשיט נשאר זהה למקור לפני שמפרסמים.
            </Why>
          )}
          {error && <div className="err">{error}</div>}

          <h3>טקסט על המודעה</h3>
          <label className="f">כותרת</label>
          <input type="text" value={st.overlay.headline} onChange={(e) => setOverlay("headline", e.target.value)} />
          <label className="f" style={{ marginTop: 8 }}>שורת משנה</label>
          <input type="text" value={st.overlay.subline} onChange={(e) => setOverlay("subline", e.target.value)} />
          <div className="grid2" style={{ marginTop: 8, gridTemplateColumns: "1fr 1fr" }}>
            <div>
              <label className="f">כפתור</label>
              <input type="text" value={st.overlay.cta} onChange={(e) => setOverlay("cta", e.target.value)} />
            </div>
            <div>
              <label className="f">תווית</label>
              <input type="text" value={st.overlay.badge} onChange={(e) => setOverlay("badge", e.target.value)} />
            </div>
          </div>

          <h3>עיצוב</h3>
          <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div>
              <label className="f">תבנית</label>
              <select value={template} onChange={(e) => setTemplate(e.target.value as Template)}>
                <option value="gradient">הדרגה כהה</option>
                <option value="card">כרטיס לבן</option>
                <option value="minimal">מינימלי למעלה</option>
              </select>
            </div>
            <div>
              <label className="f">גופן</label>
              <select value={font} onChange={(e) => setFont(e.target.value as FontFamily)}>
                <option value="Heebo">Heebo (מודרני)</option>
                <option value="Frank Ruhl Libre">Frank Ruhl (אלגנטי)</option>
              </select>
            </div>
            <div>
              <label className="f">צבע מותג</label>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: "100%", height: 40 }} />
            </div>
            <div>
              <label className="f">שם מותג</label>
              <input type="text" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>
          </div>
          <label className="small row" style={{ marginTop: 8, gap: 6 }}>
            <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> הצג אזורים שממשק הסטורי מסתיר (9:16)
          </label>

          <div className="row" style={{ marginTop: 14 }}>
            <button onClick={() => canvasRef.current && downloadCanvas(canvasRef.current, `${c.angle_id}-${idx + 1}-${aspect.replace(":", "x")}.png`)}>
              הורד PNG
            </button>
            <button className="ghost" onClick={downloadAll}>הורד 3 גדלים</button>
          </div>
        </div>
      </div>
    </div>
  );
}
