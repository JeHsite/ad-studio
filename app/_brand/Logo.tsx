"use client";

import { useId } from "react";
import { BRAND, markInner } from "@/lib/brand";

/** סמל כדור הסערה של סער (תלת-ממדי, עם גרדיאנטים). התוכן קבוע מהקוד שלנו, לא קלט של משתמש */
export function Mark({ size = 32, title }: { size?: number; title?: string }) {
  const id = "m" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="4 4 56 56"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: markInner(id) }}
    />
  );
}

/** לוגו מלא: סמל + השם בפרנק רוהל */
export function Logo({ size = 30, tone = "light", sub }: { size?: number; tone?: "light" | "dark"; sub?: string }) {
  const ink = tone === "light" ? "#f4f1ea" : BRAND.colors.night;
  return (
    <span className="logo" style={{ color: ink }}>
      <Mark size={size * 1.35} />
      <span className="logo-name" style={{ fontSize: size }}>{BRAND.name}</span>
      {sub && <span className="logo-sub">{sub}</span>}
    </span>
  );
}
