"use client";

import { getJson, LoadFail } from "../../../_brand/load";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ASPECTS, DEFAULT_LOGO, normalizePlacement, type Aspect, type ComposeOptions, type FontFamily, type LogoPlacement, type Template } from "@/lib/compose-core";
import { drawAd, ensureFonts } from "@/lib/compose";
import type { AssetInfo } from "@/lib/db/repo";
import type { CatalogProduct } from "@/lib/catalog";
import type { AdSpec } from "@/app/api/admin/ads/route";
import { uploadFile } from "../VideoTab";
import { loadLogo, LogoControls, useLogoDrag } from "../LogoKit";

type Tool = "template" | "image" | "text" | "logo" | "style" | "saar";
const TOOLS: { id: Tool; icon: string; label: string }[] = [
  { id: "image", icon: "🖼️", label: "תמונה" },
  { id: "text", icon: "🔤", label: "טקסט" },
  { id: "template", icon: "🧩", label: "תבנית" },
  { id: "logo", icon: "🏷️", label: "לוגו" },
  { id: "style", icon: "🎨", label: "צבע" },
  { id: "saar", icon: "✨", label: "סער" },
];
const TEMPLATES: { id: Template; name: string }[] = [
  { id: "gradient", name: "שקיעה" },
  { id: "card", name: "כרטיס" },
  { id: "minimal", name: "נקי" },
];
const SWATCHES = ["#7a4a24", "#141a33", "#1f3a33", "#8c3b5a", "#2d4f8a", "#c2570c", "#3f6b5c", "#111111"];

/** תמונה לתצוגה: מהתיק (אותו דומיין) או דרך פרוקסי התמונות, כדי שאפשר יהיה להוריד את ה-canvas */
function loadSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("טעינת התמונה נכשלה"));
    img.src = src.startsWith("/") ? src : `/api/img?url=${encodeURIComponent(src)}`;
  });
}
const imgSrc = (i: AdSpec["image"]) => (i?.asset_id ? `/api/files/${i.asset_id}` : i?.url ?? null);

type Brand = { name: string; color: string; logo_asset_id?: string | null; logo?: LogoPlacement };
/** מה שהמנוע מקבל: המפרט של המודעה + הלוגו של העסק במיקום של המודעה (או ברירת המחדל של העסק) */
function composeOpts(spec: AdSpec, brand: Brand, img: HTMLImageElement | null, logo: HTMLImageElement | null, showSafeZones = false): ComposeOptions {
  const { logo: placement, ...rest } = spec;
  return { ...rest, brand: brand.name, image: img, showSafeZones, logo, logoPlacement: placement ?? brand.logo ?? DEFAULT_LOGO };
}

export function AdEditor({ businessId, fromAsset, startImage, startHeadline, startAspect, startTemplate, startTool }: { businessId: string; fromAsset?: string; startImage?: string; startHeadline?: string; startAspect?: string; startTemplate?: string; startTool?: string }) {
  const presetAspect = (startAspect && startAspect in ASPECTS ? startAspect : "4:5") as Aspect;
  const presetTemplate = (TEMPLATES.some((t) => t.id === startTemplate) ? startTemplate : "gradient") as Template;
  const [spec, setSpec] = useState<AdSpec | null>(null);
  const [brand, setBrand] = useState<Brand>({ name: "", color: "#7a4a24" });
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [images, setImages] = useState<AssetInfo[]>([]);
  const [tool, setTool] = useState<Tool>("image");
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [history, setHistory] = useState<AdSpec[]>([]);
  const [future, setFuture] = useState<AdSpec[]>([]);
  const [prodQ, setProdQ] = useState("");
  const [prods, setProds] = useState<CatalogProduct[] | null>(null);
  const [safe, setSafe] = useState(false);
  const [bootErr, setBootErr] = useState<string | null>(null);
  const [boot, setBoot] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  // טעינה: מודעה קיימת לעריכה, או התחלה חדשה עם צבע המותג
  useEffect(() => {
    getJson<{ brand: Brand; ads: AssetInfo[]; images: AssetInfo[] }>(`/api/admin/ads?business_id=${businessId}`)
      .catch((e: Error) => {
        setBootErr(e.message);
        return null;
      })
      .then((d) => {
        if (!d) return;
        setBrand(d.brand);
        loadLogo(d.brand.logo_asset_id).then(setLogoImg);
        setImages(d.images);
        const existing = fromAsset ? (d.ads.find((a) => a.id === fromAsset)?.meta.editor as AdSpec | undefined) : undefined;
        setSpec(
          existing ?? {
            aspect: presetAspect,
            template: presetTemplate,
            font: "Heebo",
            color: d.brand.color,
            overlay: { headline: startHeadline ?? "", subline: "", cta: "להזמנה", badge: "" },
            image: startImage ? { url: startImage } : startTool === "catalog" ? null : d.images[0] ? { asset_id: d.images[0].id } : null,
            logo: normalizePlacement(d.brand.logo),
          },
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, fromAsset, startImage, startHeadline, boot]);

  const update = useCallback((fn: (s: AdSpec) => void) => {
    setSpec((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      setHistory((h) => [...h.slice(-40), cur]);
      setFuture([]);
      setSaved(null);
      return next;
    });
  }, []);
  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length || !spec) return h;
      setFuture((f) => [spec, ...f]);
      setSpec(h[h.length - 1]);
      return h.slice(0, -1);
    });
  }, [spec]);
  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length || !spec) return f;
      setHistory((h) => [...h, spec]);
      setSpec(f[0]);
      return f.slice(1);
    });
  }, [spec]);

  // קיצורי מקלדת: Ctrl+Z / Ctrl+Shift+Z / Ctrl+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey && !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) (e.preventDefault(), undo());
      if ((k === "z" && e.shiftKey) || k === "y") (e.preventDefault(), redo());
      if (k === "s") (e.preventDefault(), save());
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // התמונה נטענת רק כשהיא משתנה
  const src = imgSrc(spec?.image ?? null);
  useEffect(() => {
    if (!src) return setImg(null);
    let live = true;
    loadSrc(src).then((i) => live && setImg(i)).catch(() => live && setMsg({ text: "לא הצלחתי לטעון את התמונה", bad: true }));
    return () => {
      live = false;
    };
  }, [src]);

  // ציור חי
  useEffect(() => {
    if (!spec || !canvas.current) return;
    let live = true;
    ensureFonts(spec.font).finally(() => {
      if (live && canvas.current) drawAd(canvas.current, composeOpts(spec, brand, img, logoImg, safe));
    });
    return () => {
      live = false;
    };
  }, [spec, img, brand, logoImg, safe]);

  // גרירת הלוגו על התמונה
  const placement = normalizePlacement(spec?.logo ?? brand.logo);
  const drag = useLogoDrag(
    canvas,
    { logo: logoImg, placement, aspect: spec?.aspect ?? "4:5" },
    () => {
      update((s) => (s.logo = placement));
      setTool("logo");
    },
    (x, y) => setSpec((cur) => (cur ? { ...cur, logo: { ...normalizePlacement(cur.logo ?? brand.logo), x, y } } : cur)),
  );

  // חיפוש בקטלוג
  useEffect(() => {
    if (tool !== "image") return;
    const t = setTimeout(() => {
      fetch(`/api/admin/products?business_id=${businessId}&limit=24${prodQ ? `&q=${encodeURIComponent(prodQ)}` : ""}`)
        .then((r) => r.json())
        .then((d) => setProds(d.items ?? []))
        .catch(() => setProds([]));
    }, 250);
    return () => clearTimeout(t);
  }, [prodQ, tool, businessId]);

  async function save(): Promise<string | null> {
    if (!spec) return null;
    setBusy("שומר…");
    setMsg(null);
    const r = await fetch("/api/admin/ads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId, spec: { ...spec, showSafeZones: undefined } }) });
    const j = await r.json();
    setBusy(null);
    if (!r.ok) {
      setMsg({ text: j.error ?? "השמירה נכשלה", bad: true });
      return null;
    }
    setSaved(j.asset_id);
    setMsg({ text: "✓ נשמר בתיק העסק" });
    return j.asset_id;
  }

  function download() {
    if (!canvas.current || !spec) return;
    // מורידים בלי סימוני האזורים המוסתרים. הכל בתוך הלחיצה עצמה, אחרת הדפדפן מתעלם משם הקובץ
    drawAd(canvas.current, composeOpts(spec, brand, img, logoImg, false));
    const a = document.createElement("a");
    a.href = canvas.current.toDataURL("image/png");
    // שם באנגלית: חלק מהדפדפנים מתעלמים משם קובץ בעברית ושומרים "download" בלי סיומת
    a.download = `saar-ad-${spec.aspect.replace(":", "x")}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.png`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (safe) drawAd(canvas.current, composeOpts(spec, brand, img, logoImg, true));
  }

  async function publish() {
    const id = saved ?? (await save());
    if (id) dispatchEvent(new CustomEvent("saar:open", { detail: { text: `תפרסם את המודעה (image_asset_id: ${id}) ב` } }));
  }

  async function upload(files: FileList | null) {
    if (!files?.[0]) return;
    try {
      setBusy("מעלה…");
      const id = await uploadFile(businessId, files[0], (p) => setBusy(`מעלה… ${Math.round(p * 100)}%`));
      const d = await fetch(`/api/admin/ads?business_id=${businessId}`).then((r) => r.json());
      setImages(d.images);
      update((s) => (s.image = { asset_id: id }));
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "ההעלאה נכשלה", bad: true });
    }
    setBusy(null);
  }

  async function uploadLogo(files: FileList | null) {
    if (!files?.[0]) return;
    try {
      setBusy("מעלה לוגו…");
      const id = await uploadFile(businessId, files[0]);
      const p = normalizePlacement(brand.logo);
      await getJson(`/api/admin/businesses/${businessId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile: { logo_asset_id: id, logo_placement: p } }) });
      setBrand((b) => ({ ...b, logo_asset_id: id, logo: p }));
      setLogoImg(await loadLogo(id));
      update((s) => (s.logo = p));
      setMsg({ text: "✓ הלוגו נשמר לעסק ויופיע על כל תמונה" });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : "ההעלאה נכשלה", bad: true });
    }
    setBusy(null);
  }

  const dims = useMemo(() => (spec ? ASPECTS[spec.aspect] : ASPECTS["4:5"]), [spec]);
  if (!spec)
    return <main className="wrap">{bootErr ? <LoadFail title="לא הצלחתי לפתוח את העורך" msg={bootErr} onRetry={() => (setBootErr(null), setBoot((x) => x + 1))} /> : <p className="muted">טוען את העורך…</p>}</main>;
  const o = spec.overlay;
  const setO = (k: keyof typeof o, v: string) => update((s) => (s.overlay[k] = v));

  return (
    <main className="studio-ed">
      <header className="ed-top">
        <Link href={`/dashboard/${businessId}#create`} className="ed-back" aria-label="חזרה">→</Link>
        <b className="ed-title">עורך מודעות</b>
        <div className="ed-sizes" role="group" aria-label="גודל">
          {(Object.keys(ASPECTS) as Aspect[]).map((a) => (
            <button key={a} type="button" className={spec.aspect === a ? "on" : ""} onClick={() => update((s) => (s.aspect = a))} title={ASPECTS[a].label}>
              <span className={`ed-ar a${a.replace(":", "x")}`} aria-hidden />
              {a}
            </button>
          ))}
        </div>
        <div className="ed-actions">
          <button type="button" className="ghost sm" onClick={undo} disabled={!history.length} title="ביטול (Ctrl+Z)">↶</button>
          <button type="button" className="ghost sm" onClick={redo} disabled={!future.length} title="חזרה (Ctrl+Shift+Z)">↷</button>
          <button type="button" className="ghost sm" onClick={download}>⬇ הורדה</button>
          <button type="button" className="ghost sm" onClick={() => save()} disabled={!!busy}>{saved ? "נשמר ✓" : "שמירה"}</button>
          <button type="button" className="sm ed-primary" onClick={publish} disabled={!!busy}>📣 פרסום</button>
        </div>
      </header>

      <div className="ed-body">
        <nav className="ed-rail" aria-label="כלים">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className={tool === t.id ? "on" : ""} onClick={() => setTool(t.id)} aria-pressed={tool === t.id}>
              <span aria-hidden>{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>

        <aside className="ed-panel">
          {tool === "image" && (
            <>
              <h3>תמונה</h3>
              <div className="row" style={{ gap: 6 }}>
                <label className="btn-file sm">
                  <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files)} />
                  ⬆ העלאה
                </label>
                <button type="button" className="ghost sm" onClick={() => update((s) => (s.image = null))}>בלי תמונה</button>
              </div>
              {images.length > 0 && (
                <>
                  <p className="ed-sub">מהתיק של העסק</p>
                  <div className="ed-grid">
                    {images.map((a) => (
                      <button key={a.id} type="button" className={spec.image?.asset_id === a.id ? "sel" : ""} onClick={() => update((s) => (s.image = { asset_id: a.id }))}>
                        <img src={`/api/files/${a.id}`} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className="ed-sub">מהקטלוג באתר</p>
              <input type="search" placeholder="חיפוש מוצר…" value={prodQ} onChange={(e) => setProdQ(e.target.value)} autoFocus={startTool === "catalog"} />
              {prods && prods.length === 0 && <p className="small muted">אין מוצרים. סורקים את האתר בטאב &quot;מוצרים&quot;.</p>}
              <div className="ed-grid">
                {prods?.filter((p) => p.images[0]).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.name}
                    className={spec.image?.url === p.images[0] ? "sel" : ""}
                    onClick={() =>
                      update((s) => {
                        s.image = { url: p.images[0] };
                        if (!s.overlay.headline) s.overlay.headline = p.name.slice(0, 40);
                        if (!s.overlay.badge && p.price) s.overlay.badge = `${(p.sale_price ?? p.price).toLocaleString("he-IL")} ₪`;
                      })
                    }
                  >
                    <img src={p.images[0].startsWith("/") ? p.images[0] : `/api/img?url=${encodeURIComponent(p.images[0])}`} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            </>
          )}

          {tool === "text" && (
            <>
              <h3>טקסט</h3>
              <label className="f">כותרת
                <textarea rows={2} maxLength={60} value={o.headline} placeholder="מה המבצע? (עד 6-7 מילים)" onChange={(e) => setO("headline", e.target.value)} />
              </label>
              <label className="f">שורה משנית
                <input type="text" maxLength={80} value={o.subline} placeholder="פרט אחד שמשכנע" onChange={(e) => setO("subline", e.target.value)} />
              </label>
              <label className="f">כפתור
                <input type="text" maxLength={24} value={o.cta} placeholder="להזמנה" onChange={(e) => setO("cta", e.target.value)} />
              </label>
              <label className="f">תגית (מחיר / הנחה)
                <input type="text" maxLength={30} value={o.badge} placeholder="20% הנחה" onChange={(e) => setO("badge", e.target.value)} />
              </label>
              <p className="ed-sub">כפתורים מוכנים</p>
              <div className="ed-chips">
                {["להזמנה", "לפרטים", "כתבו לנו", "לקנייה", "לשריון מקום"].map((c) => (
                  <button key={c} type="button" className={o.cta === c ? "on" : ""} onClick={() => setO("cta", c)}>{c}</button>
                ))}
              </div>
            </>
          )}

          {tool === "template" && (
            <>
              <h3>תבנית</h3>
              <div className="ed-templates">
                {TEMPLATES.map((t) => (
                  <TemplateThumb key={t.id} t={t.id} name={t.name} spec={spec} brand={brand} img={img} logo={logoImg} on={spec.template === t.id} onPick={() => update((s) => (s.template = t.id))} />
                ))}
              </div>
            </>
          )}

          {tool === "logo" && (
            <>
              <h3>לוגו</h3>
              {brand.logo_asset_id ? (
                <>
                  <LogoControls compact value={placement} onChange={(np) => update((s) => (s.logo = np))} />
                  <p className="small muted" style={{ marginTop: 12 }}>
                    השינוי כאן רק למודעה הזאת. ברירת המחדל לכל התמונות: <Link href={`/dashboard/${businessId}#logo`}>תיק עסק ← לוגו</Link>
                  </p>
                </>
              ) : (
                <>
                  <p className="small muted">לעסק עוד אין לוגו. מעלים פעם אחת, והוא נכנס לכל תמונה וסרטון.</p>
                  <label className="btn-file sm">
                    <input type="file" accept="image/*" hidden onChange={(e) => uploadLogo(e.target.files)} aria-label="העלאת לוגו" />
                    ⬆ העלאת לוגו
                  </label>
                </>
              )}
            </>
          )}

          {tool === "style" && (
            <>
              <h3>צבע וגופן</h3>
              <div className="ed-swatches">
                {[brand.color, ...SWATCHES.filter((c) => c !== brand.color)].map((c, i) => (
                  <button key={c} type="button" className={spec.color === c ? "on" : ""} style={{ background: c }} onClick={() => update((s) => (s.color = c))} title={i === 0 ? "צבע המותג" : c} aria-label={i === 0 ? "צבע המותג" : c} />
                ))}
                <label className="ed-custom" title="צבע אחר">
                  <input type="color" value={spec.color} onChange={(e) => update((s) => (s.color = e.target.value))} />
                  +
                </label>
              </div>
              <p className="ed-sub">גופן</p>
              <div className="ed-chips">
                {(["Heebo", "Frank Ruhl Libre"] as FontFamily[]).map((f) => (
                  <button key={f} type="button" className={spec.font === f ? "on" : ""} style={{ fontFamily: f }} onClick={() => update((s) => (s.font = f))}>{f === "Heebo" ? "מודרני" : "קלאסי"}</button>
                ))}
              </div>
              <label className="tog small" style={{ marginTop: 14 }}>
                <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> להראות אזורים שאינסטגרם/טיקטוק מסתירים
              </label>
            </>
          )}

          {tool === "saar" && (
            <>
              <h3>✨ סער</h3>
              <button type="button" className="sm" onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: {} }))}>💬 לפתוח שיחה עם סער</button>
              <p className="small muted">סער יכול לכתוב, לשפר ולפרסם. לחיצה פותחת אותו עם הבקשה מוכנה.</p>
              <div className="ed-saar">
                {[
                  `תכתוב 3 כותרות קצרות למודעה${o.headline ? ` על "${o.headline}"` : ""}`,
                  "תשפר את הטקסט של המודעה כדי שיהיה יותר משכנע",
                  "תכין מודעה דומה עם תמונת מוצר אחר מהקטלוג",
                  "תכין גרסה של המודעה גם לסטורי",
                ].map((t) => (
                  <button key={t} type="button" onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: { text: t } }))}>{t}</button>
                ))}
              </div>
            </>
          )}
        </aside>

        <section className="ed-stage" aria-label="תצוגה">
          <div className={`ed-canvas a${spec.aspect.replace(":", "x")}`}>
            <canvas ref={canvas} width={dims.w} height={dims.h} aria-label="תצוגה מקדימה של המודעה" style={{ cursor: drag.hover ? "grab" : undefined, touchAction: tool === "logo" && logoImg ? "none" : undefined }} {...drag.handlers} />
          </div>
          <div className="ed-status">
            {busy ? <><span className="spinner" /> {busy}</> : msg ? <span className={msg.bad ? "bad" : ""}>{msg.text}</span> : <span className="muted">{ASPECTS[spec.aspect].label} · {dims.w}×{dims.h}</span>}
          </div>
        </section>
      </div>

      <nav className="ed-tabbar" aria-label="כלים">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? "on" : ""} onClick={() => setTool(t.id)}>
            <span aria-hidden>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </main>
  );
}

/** תצוגה קטנה של תבנית עם התוכן הנוכחי */
function TemplateThumb({ t, name, spec, brand, img, logo, on, onPick }: { t: Template; name: string; spec: AdSpec; brand: Brand; img: HTMLImageElement | null; logo: HTMLImageElement | null; on: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawAd(ref.current, composeOpts({ ...spec, template: t, aspect: "4:5" }, brand, img, logo));
  }, [t, spec, brand, img, logo]);
  return (
    <button type="button" className={on ? "on" : ""} onClick={onPick}>
      <canvas ref={ref} width={1080} height={1350} />
      <span>{name}</span>
    </button>
  );
}
