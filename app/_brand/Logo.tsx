import { BRAND, MARK_STROKE_WIDTH, MARK_STROKES } from "@/lib/brand";

/** סמל המשב של סער */
export function Mark({ size = 32, color = BRAND.colors.moon, title }: { size?: number; color?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <g fill="none" stroke={color} strokeWidth={MARK_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
        {MARK_STROKES.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** לוגו מלא: סמל + השם בפרנק רוהל */
export function Logo({ size = 30, tone = "light", sub }: { size?: number; tone?: "light" | "dark"; sub?: string }) {
  const ink = tone === "light" ? "#f4f1ea" : BRAND.colors.night;
  const accent = tone === "light" ? BRAND.colors.moon : "#b8862f";
  return (
    <span className="logo" style={{ color: ink }}>
      <Mark size={size * 1.3} color={accent} />
      <span className="logo-name" style={{ fontSize: size }}>{BRAND.name}</span>
      {sub && <span className="logo-sub">{sub}</span>}
    </span>
  );
}
