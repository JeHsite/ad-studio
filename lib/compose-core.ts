/**
 * מנוע הרכבת המודעות: אותו קוד רץ בדפדפן (canvas רגיל) ובשרת (@napi-rs/canvas),
 * כך שמה שרואים בסטודיו זהה למה שהסוכן שולח בוואטסאפ.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnyImage = { width: number; height: number; naturalWidth?: number; naturalHeight?: number };
export type AnyCanvas = { width: number; height: number; getContext(type: "2d", opts?: any): any };
export type CanvasFactory = (w: number, h: number) => AnyCanvas;
type Ctx = any;
const nw = (img: AnyImage): number => img.naturalWidth || img.width;
const nh = (img: AnyImage): number => img.naturalHeight || img.height;

export type Aspect = "9:16" | "4:5" | "1:1";
export type Template = "gradient" | "card" | "minimal";
export type FontFamily = "Heebo" | "Frank Ruhl Libre";

export const ASPECTS: Record<Aspect, { w: number; h: number; label: string }> = {
  "9:16": { w: 1080, h: 1920, label: "סטורי / Reels / TikTok" },
  "4:5": { w: 1080, h: 1350, label: "פיד" },
  "1:1": { w: 1080, h: 1080, label: "ריבוע" },
};

export interface Overlay {
  headline: string;
  subline: string;
  cta: string;
  badge: string;
}

/** איפה הלוגו של העסק יושב: פינות/מרכז למעלה ולמטה, או מיקום חופשי (גרירה) */
export type LogoPos = "tr" | "tc" | "tl" | "br" | "bc" | "bl";
export interface LogoPlacement {
  /** false: בלי לוגו בכלל */
  show: boolean;
  pos: LogoPos;
  /** רוחב הלוגו באחוזים מרוחב התמונה (5-40) */
  size: number;
  /** רקע לבן מעוגל מאחורי הלוגו, ללוגו כהה על תמונה כהה */
  plate: boolean;
  /** מיקום חופשי אחרי גרירה: מרכז הלוגו כחלק מהרוחב/הגובה (0-1). גובר על pos */
  x?: number;
  y?: number;
}
export const DEFAULT_LOGO: LogoPlacement = { show: true, pos: "tl", size: 16, plate: false };
export const LOGO_POSITIONS: { id: LogoPos; label: string }[] = [
  { id: "tr", label: "למעלה מימין" },
  { id: "tc", label: "למעלה במרכז" },
  { id: "tl", label: "למעלה משמאל" },
  { id: "br", label: "למטה מימין" },
  { id: "bc", label: "למטה במרכז" },
  { id: "bl", label: "למטה משמאל" },
];

export function normalizePlacement(p?: Partial<LogoPlacement> | null): LogoPlacement {
  const pos = LOGO_POSITIONS.some((x) => x.id === p?.pos) ? (p!.pos as LogoPos) : DEFAULT_LOGO.pos;
  const size = Math.min(40, Math.max(5, Number(p?.size) || DEFAULT_LOGO.size));
  const free = typeof p?.x === "number" && typeof p?.y === "number" && isFinite(p.x) && isFinite(p.y);
  return {
    show: p?.show !== false,
    pos,
    size,
    plate: !!p?.plate,
    ...(free ? { x: Math.min(1, Math.max(0, p!.x!)), y: Math.min(1, Math.max(0, p!.y!)) } : {}),
  };
}

/** המלבן שהלוגו תופס (בפיקסלים של התמונה): לציור ולגרירה בעורך */
export function logoBox(logo: AnyImage, w: number, h: number, p: LogoPlacement, safe = { top: h * 0.05, bottom: h * 0.05 }, pad = w / 15) {
  const maxW = (w * p.size) / 100;
  const s = Math.min(maxW / nw(logo), (maxW * 0.8) / nh(logo));
  const lw = nw(logo) * s;
  const lh = nh(logo) * s;
  let cx: number;
  let cy: number;
  if (p.x !== undefined && p.y !== undefined) {
    cx = p.x * w;
    cy = p.y * h;
  } else {
    const hz = p.pos[1];
    const vt = p.pos[0];
    cx = hz === "l" ? pad + lw / 2 : hz === "r" ? w - pad - lw / 2 : w / 2;
    cy = vt === "t" ? safe.top + lh / 2 : h - safe.bottom - lh / 2;
  }
  // לא יוצא מהתמונה
  const m = p.plate ? lw * 0.14 : 8;
  cx = Math.min(w - lw / 2 - m, Math.max(lw / 2 + m, cx));
  cy = Math.min(h - lh / 2 - m, Math.max(lh / 2 + m, cy));
  return { x: cx - lw / 2, y: cy - lh / 2, w: lw, h: lh };
}

export function drawLogo(ctx: Ctx, logo: AnyImage, w: number, h: number, p: LogoPlacement, safe?: { top: number; bottom: number }, pad?: number) {
  const b = logoBox(logo, w, h, p, safe, pad);
  ctx.save();
  if (p.plate) {
    const m = Math.max(10, b.w * 0.12);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 18;
    roundRect(ctx, b.x - m, b.y - m, b.w + m * 2, b.h + m * 2, Math.min(28, m * 1.4));
    ctx.fill();
    ctx.shadowBlur = 0;
  } else {
    // צל עדין: הלוגו נקרא גם על תמונה עמוסה
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 12;
  }
  ctx.drawImage(logo, b.x, b.y, b.w, b.h);
  ctx.restore();
  return b;
}

export interface ComposeOptions {
  aspect: Aspect;
  template: Template;
  font: FontFamily;
  color: string; // צבע המותג
  brand: string;
  overlay: Overlay;
  image: AnyImage | null;
  /** מסמן על המסך את האזורים שהממשק של אינסטגרם/טיקטוק מסתיר */
  showSafeZones?: boolean;
  /** הלוגו של העסק. כשהוא מוצג, הוא מחליף את שם המותג הכתוב */
  logo?: AnyImage | null;
  logoPlacement?: Partial<LogoPlacement> | null;
}

export function drawCover(ctx: Ctx, img: AnyImage, w: number, h: number) {
  const scale = Math.max(w / nw(img), h / nh(img));
  const dw = nw(img) * scale;
  const dh = nh(img) * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

export function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** צבע טקסט קריא מעל צבע נתון */
export function onColor(hex: string): string {
  let h = hex.replace("#", "").trim();
  // #fff → #ffffff (בלי זה הלבן נקרא כצבע כהה, והטקסט על כפתור לבן יצא לבן)
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  const m = /^[0-9a-f]{6}/i.test(h) ? h.slice(0, 6).match(/.{2}/g) : null;
  if (!m) return "#fff";
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? "#111" : "#fff";
}

function pill(
  ctx: Ctx,
  text: string,
  anchorX: number,
  y: number,
  opts: { bg: string; fg: string; size: number; align: "right" | "center"; padX?: number; font: string },
) {
  ctx.font = `700 ${opts.size}px ${opts.font}`;
  const padX = opts.padX ?? opts.size * 0.9;
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2;
  const h = opts.size * 2.1;
  const x = opts.align === "right" ? anchorX - w : anchorX - w / 2;
  ctx.fillStyle = opts.bg;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = opts.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + opts.size * 0.05);
  return { x, y, w, h };
}

interface ImageInfo {
  /** צילום סטודיו: מוצר על רקע אחיד (לבן/בהיר). מציגים אותו בשלמותו בלי חיתוך */
  studio: boolean;
  /** צבע הרקע של צילום הסטודיו */
  bg: string;
  /** גבולות המוצר בתמונה (בלי השוליים הריקים), בפיקסלים של התמונה המקורית */
  crop: { x: number; y: number; w: number; h: number };
}

const infoCache = new WeakMap<AnyImage, ImageInfo>();

function analyzeImage(img: AnyImage, makeCanvas: CanvasFactory): ImageInfo {
  const cached = infoCache.get(img);
  if (cached) return cached;
  const size = 64;
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, size, size);
  const patch = (x: number, y: number) => {
    const d = ctx.getImageData(x, y, 6, 6).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
    }
    const n = d.length / 4;
    return [r / n, g / n, b / n];
  };
  const corners = [patch(0, 0), patch(size - 6, 0), patch(0, size - 6), patch(size - 6, size - 6)];
  const avg = [0, 1, 2].map((k) => corners.reduce((s, c) => s + c[k], 0) / 4);
  const spread = Math.max(...corners.map((c) => Math.abs(c[0] - avg[0]) + Math.abs(c[1] - avg[1]) + Math.abs(c[2] - avg[2])));
  const lum = (0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]) / 255;
  // מוצאים את המלבן שבו יש תוכן ששונה מצבע הרקע
  const all = ctx.getImageData(0, 0, size, size).data;
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (Math.abs(all[i] - avg[0]) + Math.abs(all[i + 1] - avg[1]) + Math.abs(all[i + 2] - avg[2]) > 36) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  const sx = nw(img) / size, sy = nh(img) / size;
  const m = 2; // שוליים קטנים סביב המוצר
  const crop =
    maxX < 0
      ? { x: 0, y: 0, w: nw(img), h: nh(img) }
      : {
          x: Math.max(0, (minX - m) * sx),
          y: Math.max(0, (minY - m) * sy),
          w: Math.min(nw(img), (maxX - minX + 1 + 2 * m) * sx),
          h: Math.min(nh(img), (maxY - minY + 1 + 2 * m) * sy),
        };
  const info: ImageInfo = {
    studio: spread < 24 && lum > 0.82,
    bg: `rgb(${avg.map((v) => Math.round(v)).join(",")})`,
    crop,
  };
  infoCache.set(img, info);
  return info;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

export function isDark(hex: string) {
  const rgb = hexToRgb(hex);
  if (!rgb) return true;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 < 0.45;
}

/** אזורים שממשק הסטורי/פיד מכסה (למעלה ולמטה) */
export function safeZones(aspect: Aspect): { top: number; bottom: number } {
  return aspect === "9:16" ? { top: 250, bottom: 340 } : { top: 64, bottom: 64 };
}

export function drawAd(canvas: AnyCanvas, o: ComposeOptions, makeCanvas: CanvasFactory) {
  const { w, h } = ASPECTS[o.aspect];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.direction = "rtl";
  const F = `"${o.font}", "Heebo", sans-serif`;
  const UI = `"Heebo", sans-serif`;
  const pad = 72;
  const right = w - pad;
  const tall = o.aspect === "9:16";
  // אזורים שממשק הסטורי מכסה
  const { top: safeTop, bottom: safeBottom } = safeZones(o.aspect);

  const headSize = o.aspect === "1:1" ? 80 : 92;
  const subSize = o.aspect === "1:1" ? 40 : 44;
  const ctaSize = 40;
  const ink = "#151515";
  const brandRgb = hexToRgb(o.color) ?? [0, 0, 0];
  const shade = isDark(o.color) ? brandRgb : [0, 0, 0];
  const shadeA = (a: number) => `rgba(${shade[0]},${shade[1]},${shade[2]},${a})`;

  const info = o.image ? analyzeImage(o.image, makeCanvas) : null;
  const studio = !!info?.studio;
  // רקע בהיר מאחורי הטקסט → טקסט כהה
  const light = studio;

  // ----- מדידת בלוק הטקסט כדי לדעת כמה מקום נשאר לתמונה -----
  const textW = w - pad * 2 - (o.template === "card" ? 64 : 0);
  const hs = o.template === "card" ? headSize * 0.9 : headSize;
  ctx.font = `800 ${hs}px ${F}`;
  const headLines = wrap(ctx, o.overlay.headline, textW);
  ctx.font = `500 ${subSize}px ${F}`;
  const subLines = o.overlay.subline ? wrap(ctx, o.overlay.subline, textW) : [];
  const ctaH = o.overlay.cta ? ctaSize * 2.1 : 0;
  const textH = headLines.length * hs * 1.12 + (subLines.length ? 16 + subLines.length * subSize * 1.35 : 0) + (ctaH ? 32 + ctaH : 0);
  const blockH = textH + (o.template === "card" ? 112 : 0);

  // ----- רקע ותמונה -----
  if (o.image && studio) {
    ctx.fillStyle = info!.bg;
    ctx.fillRect(0, 0, w, h);
    // אזור פנוי לתמונה: מתחת לשם המותג ומעל בלוק הטקסט (במינימלי: מתחת לטקסט)
    const top = o.template === "minimal" ? safeTop + textH - ctaH + 40 : safeTop + 70;
    const bottom = o.template === "minimal" ? h - safeBottom - ctaH - 120 : h - safeBottom - blockH - 40;
    const boxH = Math.max(bottom - top, h * 0.3);
    const boxW = w - pad * 2.5;
    const cr = info!.crop;
    const scale = Math.min(boxW / cr.w, boxH / cr.h);
    const dw = cr.w * scale;
    const dh = cr.h * scale;
    ctx.drawImage(o.image, cr.x, cr.y, cr.w, cr.h, (w - dw) / 2, top + (boxH - dh) / 2, dw, dh);
  } else if (o.image) {
    drawCover(ctx, o.image, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, o.color);
    g.addColorStop(1, "#0d0d0d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  const drawLines = (lines: string[], x: number, y: number, size: number, weight: number, color: string, lh: number) => {
    ctx.font = `${weight} ${size}px ${F}`;
    ctx.fillStyle = color;
    for (const l of lines) {
      ctx.fillText(l, x, y);
      y += size * lh;
    }
    return y;
  };

  if (o.template === "gradient") {
    if (!light) {
      const g = ctx.createLinearGradient(0, h - safeBottom - blockH - 260, 0, h);
      g.addColorStop(0, shadeA(0));
      g.addColorStop(0.45, shadeA(0.55));
      g.addColorStop(1, shadeA(0.9));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    let y = h - safeBottom - textH;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    if (!light) {
      ctx.shadowColor = "rgba(0,0,0,0.3)";
      ctx.shadowBlur = 16;
    }
    y = drawLines(headLines, right, y, headSize, 800, light ? ink : "#fff", 1.12);
    if (subLines.length) y = drawLines(subLines, right, y + 16, subSize, 500, light ? "#4a4a4a" : "rgba(255,255,255,0.92)", 1.35);
    ctx.shadowBlur = 0;
    if (o.overlay.cta) {
      const bg = light || isDark(o.color) === false ? o.color : "#fff";
      pill(ctx, o.overlay.cta, right, y + 32, { bg, fg: onColor(bg.startsWith("#") ? bg : "#ffffff"), size: ctaSize, align: "right", font: UI });
    }
  }

  if (o.template === "card") {
    // על רקע בהיר כרטיס לבן נעלם, לכן הכרטיס מקבל את צבע המותג
    const cardBg = light ? o.color : "rgba(255,255,255,0.96)";
    const cardInk = light ? onColor(o.color) : ink;
    const cardSub = light ? (onColor(o.color) === "#fff" ? "rgba(255,255,255,0.85)" : "#333") : "#444";
    const cardY = h - safeBottom - blockH;
    ctx.fillStyle = cardBg;
    ctx.shadowColor = "rgba(0,0,0,0.16)";
    ctx.shadowBlur = 40;
    roundRect(ctx, pad, cardY, w - pad * 2, blockH, 36);
    ctx.fill();
    ctx.shadowBlur = 0;
    const r = right - 32;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    let y = drawLines(headLines, r, cardY + 56, hs, 800, cardInk, 1.12);
    if (subLines.length) y = drawLines(subLines, r, y + 16, subSize, 500, cardSub, 1.35);
    if (o.overlay.cta) {
      const bg = light ? "#ffffff" : o.color;
      pill(ctx, o.overlay.cta, r, y + 32, { bg, fg: light ? (isDark(o.color) ? o.color : ink) : onColor(o.color), size: ctaSize, align: "right", font: UI });
    }
  }

  if (o.template === "minimal") {
    if (!light) {
      const g = ctx.createLinearGradient(0, 0, 0, safeTop + textH + 200);
      g.addColorStop(0, shadeA(0.75));
      g.addColorStop(1, shadeA(0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    let y = safeTop + 40;
    y = drawLines(headLines, w / 2, y, headSize, 800, light ? ink : "#fff", 1.12);
    if (subLines.length) drawLines(subLines, w / 2, y + 12, subSize, 500, light ? "#4a4a4a" : "#fff", 1.35);
    if (o.overlay.cta) pill(ctx, o.overlay.cta, w / 2, h - safeBottom - ctaH - 40, { bg: o.color, fg: onColor(o.color), size: ctaSize, align: "center", font: UI });
  }

  // ----- תווית ושם מותג: הצבע מותאם למה שמאחוריהם -----
  const topLight = studio;
  if (o.overlay.badge) {
    const badgeBg = topLight ? o.color : "rgba(255,255,255,0.94)";
    const badgeFg = topLight ? onColor(o.color) : ink;
    if (o.template === "minimal") {
      const y = h - safeBottom - ctaH - 40 - 100;
      pill(ctx, o.overlay.badge, w / 2, y, { bg: light ? o.color : "rgba(255,255,255,0.94)", fg: light ? onColor(o.color) : ink, size: 30, align: "center", font: UI });
    } else pill(ctx, o.overlay.badge, right, safeTop, { bg: badgeBg, fg: badgeFg, size: 30, align: "right", font: UI });
  }
  const lp = o.logo ? normalizePlacement(o.logoPlacement) : null;
  const withLogo = !!(o.logo && lp?.show);
  if (o.brand && !withLogo) {
    ctx.font = `700 34px ${F}`;
    ctx.textBaseline = "top";
    const brandLight = o.template === "minimal" ? light : topLight;
    ctx.fillStyle = brandLight ? (isDark(o.color) ? o.color : ink) : "#fff";
    if (!brandLight) {
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 14;
    }
    if (o.template === "minimal") {
      ctx.textAlign = "center";
      ctx.fillText(o.brand, w / 2, h - (tall ? safeBottom - 110 : 64) - 34);
    } else {
      ctx.textAlign = "left";
      ctx.direction = "ltr";
      ctx.fillText(o.brand, pad, safeTop + 14);
      ctx.direction = "rtl";
    }
    ctx.shadowBlur = 0;
  }

  if (withLogo) drawLogo(ctx, o.logo!, w, h, lp!, { top: safeTop, bottom: safeBottom });

  if (o.showSafeZones && tall) {
    ctx.fillStyle = "rgba(255,0,80,0.18)";
    ctx.fillRect(0, 0, w, safeTop);
    ctx.fillRect(0, h - safeBottom, w, safeBottom);
  }
}
