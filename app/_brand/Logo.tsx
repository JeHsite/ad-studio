import { BRAND, HORIZON, MARK_PATH } from "@/lib/brand";

/** סמל הסהר (ירח מעל קו אופק) */
export function Mark({ size = 32, color = BRAND.colors.moon, title }: { size?: number; color?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d={MARK_PATH} fill={color} />
      <rect x={HORIZON.x} y={HORIZON.y} width={HORIZON.w} height={HORIZON.h} rx={1.2} fill={color} />
    </svg>
  );
}

/** לוגו מלא: סמל + השם בפרנק רוהל */
export function Logo({ size = 30, tone = "light", sub }: { size?: number; tone?: "light" | "dark"; sub?: string }) {
  const ink = tone === "light" ? "#f4f1ea" : BRAND.colors.night;
  const moon = tone === "light" ? BRAND.colors.moon : "#b8862f";
  return (
    <span className="logo" style={{ color: ink }}>
      <Mark size={size * 1.25} color={moon} />
      <span className="logo-name" style={{ fontSize: size }}>{BRAND.name}</span>
      {sub && <span className="logo-sub">{sub}</span>}
    </span>
  );
}
