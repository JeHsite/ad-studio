/**
 * עיצוב ביחד עם סער: השינויים שסער מציע לעיצוב בעורך, והפעלה שלהם על המפרט.
 * קובץ טהור (בלי שרת ובלי מודל), כדי שהעורך בדפדפן, השרת והבדיקות ישתמשו באותו קוד.
 */
import { LOGO_POSITIONS, normalizePlacement, type Aspect, type FontFamily, type LogoPlacement, type LogoPos, type Overlay, type Template } from "./compose-core";

/** שינוי אחד לעיצוב. שדה חסר = לא משתנה */
export interface DesignChanges {
  headline?: string;
  subline?: string;
  cta?: string;
  badge?: string;
  template?: Template;
  font?: FontFamily;
  color?: string;
  aspect?: Aspect;
  /** מספר התמונה ברשימת התמונות הזמינות (0 = הראשונה) */
  image?: number;
  logo_show?: boolean;
  logo_pos?: LogoPos;
  logo_size?: number;
}

export interface DesignOption {
  label: string;
  changes: DesignChanges;
}

/** מה שהעורך שולח לסער ומקבל בחזרה */
export interface AssistImage {
  asset_id?: string;
  url?: string;
  label: string;
}

export interface EditorSpec {
  aspect: Aspect;
  template: Template;
  font: FontFamily;
  color: string;
  overlay: Overlay;
  image: { asset_id?: string; url?: string } | null;
  logo?: LogoPlacement;
}

const LIMITS = { headline: 60, subline: 80, cta: 24, badge: 30 } as const;
const TEMPLATES: Template[] = ["gradient", "card", "minimal"];
const FONTS: FontFamily[] = ["Heebo", "Frank Ruhl Libre"];
const ASPECTS: Aspect[] = ["4:5", "9:16", "1:1"];

/**
 * ניקוי מה שהמודל החזיר: אורכים, ערכים מותרים, טווחים, ומילים אסורות מתיק העסק.
 * מחזיר את השינויים התקינים, ורשימת שדות שהוסרו בגלל מילה אסורה.
 */
export function sanitizeChanges(raw: Record<string, unknown> | null | undefined, ctx: { forbidden?: string[]; images: number }): { changes: DesignChanges; blocked: string[] } {
  const out: DesignChanges = {};
  const blocked: string[] = [];
  if (!raw) return { changes: out, blocked };
  const forbidden = (ctx.forbidden ?? []).filter(Boolean);
  for (const k of ["headline", "subline", "cta", "badge"] as const) {
    const v = raw[k];
    if (typeof v !== "string") continue;
    const t = v.replace(/\s+/g, " ").trim().slice(0, LIMITS[k]);
    const hit = forbidden.find((w) => t.includes(w));
    if (hit) blocked.push(hit);
    else out[k] = t;
  }
  if (TEMPLATES.includes(raw.template as Template)) out.template = raw.template as Template;
  if (FONTS.includes(raw.font as FontFamily)) out.font = raw.font as FontFamily;
  if (ASPECTS.includes(raw.aspect as Aspect)) out.aspect = raw.aspect as Aspect;
  if (typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color.trim())) out.color = raw.color.trim().toLowerCase();
  if (Number.isInteger(raw.image) && (raw.image as number) >= 0 && (raw.image as number) < ctx.images) out.image = raw.image as number;
  if (typeof raw.logo_show === "boolean") out.logo_show = raw.logo_show;
  if (LOGO_POSITIONS.some((p) => p.id === raw.logo_pos)) out.logo_pos = raw.logo_pos as LogoPos;
  if (typeof raw.logo_size === "number" && isFinite(raw.logo_size)) out.logo_size = Math.round(Math.min(40, Math.max(5, raw.logo_size)));
  return { changes: out, blocked: [...new Set(blocked)] };
}

export const hasChanges = (c: DesignChanges | null | undefined) => !!c && Object.keys(c).length > 0;

/** מפעיל שינויים על מפרט המודעה (במקום: העורך מעביר עותק) */
export function applyDesignChanges<S extends EditorSpec>(spec: S, c: DesignChanges, images: AssistImage[], brandLogo?: Partial<LogoPlacement> | null): S {
  for (const k of ["headline", "subline", "cta", "badge"] as const) if (c[k] !== undefined) spec.overlay[k] = c[k]!;
  if (c.template) spec.template = c.template;
  if (c.font) spec.font = c.font;
  if (c.color) spec.color = c.color;
  if (c.aspect) spec.aspect = c.aspect;
  if (c.image !== undefined && images[c.image]) {
    const i = images[c.image];
    spec.image = i.asset_id ? { asset_id: i.asset_id } : i.url ? { url: i.url } : spec.image;
  }
  if (c.logo_show !== undefined || c.logo_pos || c.logo_size) {
    const cur = normalizePlacement(spec.logo ?? brandLogo);
    const next: LogoPlacement = { ...cur };
    if (c.logo_show !== undefined) next.show = c.logo_show;
    if (c.logo_pos) {
      next.pos = c.logo_pos;
      delete next.x;
      delete next.y;
    }
    if (c.logo_size) next.size = c.logo_size;
    spec.logo = next;
  }
  return spec;
}

/** תיאור קצר בעברית של מה שהשתנה (לבועה בצ'אט) */
export function describeChanges(c: DesignChanges): string {
  const parts: string[] = [];
  if (c.headline !== undefined) parts.push("כותרת");
  if (c.subline !== undefined) parts.push("שורה משנית");
  if (c.cta !== undefined) parts.push("כפתור");
  if (c.badge !== undefined) parts.push("תגית");
  if (c.template) parts.push("תבנית");
  if (c.font) parts.push("גופן");
  if (c.color) parts.push("צבע");
  if (c.aspect) parts.push(`גודל ${c.aspect}`);
  if (c.image !== undefined) parts.push("תמונה");
  if (c.logo_show !== undefined || c.logo_pos || c.logo_size) parts.push("לוגו");
  return parts.join(" · ");
}
