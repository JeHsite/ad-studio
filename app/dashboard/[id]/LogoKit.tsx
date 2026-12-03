"use client";

/**
 * הלוגו של העסק על כל תמונה: כלי שליטה משותפים לכרטיס "לוגו" בתיק העסק ולעורך המודעות.
 * מיקום (6 נקודות קבועות או גרירה חופשית על התמונה), גודל, רקע לבן, והסתרה.
 */
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import { ASPECTS, DEFAULT_LOGO, LOGO_POSITIONS, logoBox, normalizePlacement, safeZones, type Aspect, type LogoPlacement } from "@/lib/compose-core";
import { drawAd, ensureFonts } from "@/lib/compose";
import { getJson } from "../../_brand/load";
import { uploadFile } from "./VideoTab";

export function loadLogo(assetId: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!assetId) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/files/${assetId}`;
  });
}

/** גרירת הלוגו על ה-canvas. onStart נקרא פעם אחת בתחילת גרירה (לביטול), onMove בכל תזוזה */
export function useLogoDrag(
  canvas: RefObject<HTMLCanvasElement | null>,
  state: { logo: HTMLImageElement | null; placement: LogoPlacement; aspect: Aspect },
  onStart: () => void,
  onMove: (x: number, y: number) => void,
) {
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const [hover, setHover] = useState(false);
  const toCanvas = (e: RPointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const box = () => {
    const { w, h } = ASPECTS[state.aspect];
    return state.logo && state.placement.show ? logoBox(state.logo, w, h, state.placement, safeZones(state.aspect)) : null;
  };
  const inside = (p: { x: number; y: number }) => {
    const b = box();
    const m = 24; // קצת שוליים: קל לתפוס גם לוגו קטן
    return !!b && p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m;
  };
  return {
    hover,
    handlers: {
      onPointerDown: (e: RPointerEvent<HTMLCanvasElement>) => {
        const p = toCanvas(e);
        if (!inside(p)) return;
        const b = box()!;
        drag.current = { dx: p.x - (b.x + b.w / 2), dy: p.y - (b.y + b.h / 2) };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
        onStart();
      },
      onPointerMove: (e: RPointerEvent<HTMLCanvasElement>) => {
        const p = toCanvas(e);
        if (!drag.current) return setHover(inside(p));
        const { w, h } = ASPECTS[state.aspect];
        onMove(Math.min(1, Math.max(0, (p.x - drag.current.dx) / w)), Math.min(1, Math.max(0, (p.y - drag.current.dy) / h)));
      },
      onPointerUp: () => {
        drag.current = null;
      },
      onPointerLeave: () => setHover(false),
    },
  };
}

/** כפתורי השליטה: הצגה, מיקום, גודל, רקע */
export function LogoControls({ value, onChange, compact }: { value: LogoPlacement; onChange: (p: LogoPlacement) => void; compact?: boolean }) {
  const v = normalizePlacement(value);
  const free = v.x !== undefined;
  return (
    <div className="logo-ctl">
      <label className="tog">
        <input type="checkbox" checked={v.show} onChange={(e) => onChange({ ...v, show: e.target.checked })} /> {compact ? "להציג את הלוגו" : "לוגו על כל תמונה וסרטון"}
      </label>
      <fieldset disabled={!v.show}>
        <p className="ed-sub">מיקום {free && <span className="muted">· חופשי (נגרר)</span>}</p>
        <div className="logo-pos" role="group" aria-label="מיקום הלוגו">
          {LOGO_POSITIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={!free && v.pos === p.id ? "on" : ""}
              aria-pressed={!free && v.pos === p.id}
              aria-label={p.label}
              title={p.label}
              onClick={() => onChange({ show: v.show, size: v.size, plate: v.plate, pos: p.id })}
            >
              <span className={`dot lp-${p.id}`} aria-hidden />
            </button>
          ))}
        </div>
        <p className="small muted" style={{ margin: "6px 0 0" }}>אפשר גם לגרור את הלוגו על התמונה</p>
        <label className="f logo-size">
          גודל <b>{v.size}%</b>
          <input type="range" min={5} max={40} step={1} value={v.size} onChange={(e) => onChange({ ...v, size: Number(e.target.value) })} aria-label="גודל הלוגו" />
        </label>
        <label className="tog small">
          <input type="checkbox" checked={v.plate} onChange={(e) => onChange({ ...v, plate: e.target.checked })} /> רקע לבן מאחורי הלוגו (ללוגו כהה)
        </label>
      </fieldset>
    </div>
  );
}

/** כרטיס "לוגו" בתיק העסק: העלאה/החלפה/הסרה, תצוגה חיה וברירת מחדל לכל מה שנוצר */
export function LogoCard({ businessId, brandName, color, logoAssetId, placement, onSaved }: { businessId: string; brandName: string; color: string; logoAssetId?: string | null; placement?: Partial<LogoPlacement> | null; onSaved?: () => void }) {
  const [assetId, setAssetId] = useState<string | null>(logoAssetId ?? null);
  const [p, setP] = useState<LogoPlacement>(normalizePlacement(placement ?? DEFAULT_LOGO));
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [bg, setBg] = useState<HTMLImageElement | null>(null);
  const [aspect, setAspect] = useState<Aspect>("4:5");
  const [state, setState] = useState<{ text: string; bad?: boolean } | null>(null);
  const [dirty, setDirty] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let live = true;
    loadLogo(assetId).then((i) => live && setLogo(i));
    return () => {
      live = false;
    };
  }, [assetId]);

  // תמונת רקע לדוגמה: תמונה מהתיק, כדי לראות את הלוגו על משהו אמיתי
  useEffect(() => {
    getJson<{ images: { id: string }[] }>(`/api/admin/ads?business_id=${businessId}`)
      .then((d) => (d.images[0] ? loadLogo(d.images[0].id).then(setBg) : null))
      .catch(() => {});
  }, [businessId]);

  useEffect(() => {
    if (!canvas.current) return;
    ensureFonts("Heebo").finally(() => {
      if (canvas.current)
        drawAd(canvas.current, {
          aspect,
          template: "gradient",
          font: "Heebo",
          color,
          brand: brandName,
          overlay: { headline: "כך הלוגו ייראה על כל תמונה", subline: "", cta: "להזמנה", badge: "" },
          image: bg,
          logo,
          logoPlacement: p,
        });
    });
  }, [aspect, color, brandName, bg, logo, p]);

  const change = (np: LogoPlacement) => {
    setP(np);
    setDirty(true);
    setState(null);
  };
  const drag = useLogoDrag(canvas, { logo, placement: p, aspect }, () => {}, (x, y) => change({ ...p, x, y }));

  async function patch(profile: Record<string, unknown>, ok: string) {
    setState({ text: "שומר…" });
    try {
      await getJson(`/api/admin/businesses/${businessId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile }) });
      setState({ text: ok });
      setDirty(false);
      onSaved?.();
    } catch (e) {
      setState({ text: e instanceof Error ? e.message : "השמירה נכשלה", bad: true });
    }
  }

  async function upload(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) return setState({ text: "צריך קובץ תמונה (PNG שקוף הכי טוב)", bad: true });
    try {
      setState({ text: "מעלה…" });
      const id = await uploadFile(businessId, f, (x) => setState({ text: `מעלה… ${Math.round(x * 100)}%` }));
      setAssetId(id);
      await patch({ logo_asset_id: id, logo_placement: { ...p, show: true } }, "✓ הלוגו נשמר ויופיע על כל תמונה חדשה");
      setP({ ...p, show: true });
    } catch (e) {
      setState({ text: e instanceof Error ? e.message : "ההעלאה נכשלה", bad: true });
    }
  }

  return (
    <div className="card logo-card" id="logo">
      <h2>לוגו</h2>
      <p className="small muted" style={{ marginTop: -4 }}>
        הלוגו נכנס אוטומטית לכל מודעה, פוסט וסרטון שסער או העורך מייצרים. כאן קובעים מיקום וגודל לכולם; בעורך אפשר לשנות למודעה בודדת.
      </p>
      <div className="logo-grid">
        <div className="logo-preview">
          <div className="row" style={{ gap: 6, marginBottom: 8 }} role="group" aria-label="גודל התצוגה">
            {(["4:5", "9:16", "1:1"] as Aspect[]).map((a) => (
              <button key={a} type="button" className={`ghost sm ${aspect === a ? "on" : ""}`} aria-pressed={aspect === a} onClick={() => setAspect(a)}>
                {a}
              </button>
            ))}
          </div>
          <canvas
            ref={canvas}
            width={ASPECTS[aspect].w}
            height={ASPECTS[aspect].h}
            className={`logo-canvas a${aspect.replace(":", "x")}`}
            style={{ cursor: drag.hover ? "grab" : "default", touchAction: logo ? "none" : "auto" }}
            aria-label="תצוגה מקדימה של הלוגו על תמונה"
            {...drag.handlers}
          />
        </div>
        <div>
          {assetId ? (
            <div className="row" style={{ gap: 8, marginBottom: 12 }}>
              {logo && <img src={logo.src} alt="הלוגו של העסק" className="logo-thumb" />}
              <label className="btn-file sm ghost">
                <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files)} />
                החלפה
              </label>
              <button
                type="button"
                className="ghost sm"
                onClick={() => {
                  if (!confirm("להסיר את הלוגו מהעסק? תמונות חדשות ייצאו בלי לוגו.")) return;
                  setAssetId(null);
                  patch({ logo_asset_id: null }, "הלוגו הוסר");
                }}
              >
                הסרת הלוגו
              </button>
            </div>
          ) : (
            <label className="btn-file" style={{ marginBottom: 12, display: "inline-block" }}>
              <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files)} aria-label="העלאת לוגו" />
              ⬆ העלאת לוגו
            </label>
          )}
          {!assetId && <p className="small muted">PNG עם רקע שקוף נראה הכי טוב. אפשר גם לשלוח לסער בוואטסאפ ״זה הלוגו שלי״.</p>}
          {assetId && <LogoControls value={p} onChange={change} />}
          {assetId && (
            <button type="button" className="sm" style={{ marginTop: 12 }} disabled={!dirty} onClick={() => patch({ logo_placement: p }, "✓ נשמר. כל תמונה חדשה תצא כך")}>
              {dirty ? "שמירה לכל התמונות" : "נשמר"}
            </button>
          )}
          {state && <p className={`small ${state.bad ? "err" : "muted"}`} role="status">{state.text}</p>}
        </div>
      </div>
    </div>
  );
}
