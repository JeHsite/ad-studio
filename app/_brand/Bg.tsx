import manifest from "@/public/backgrounds/manifest.json";

type Name = keyof typeof manifest;

/**
 * רקע תמונה מלא (4K) שמותאם למסך: הדפדפן בוחר רוחב מתאים (1080/1920/3840), ועד שהתמונה נטענת
 * מוצגת גרסה זעירה מטושטשת בצבעים שלה. object-position קובע איזה חלק נשאר כשהמסך צר.
 */
export function Bg({ name, position = "center", priority = false, alt = "" }: { name: Name; position?: string; priority?: boolean; alt?: string }) {
  const m = manifest[name];
  const srcSet = m.widths.map((w) => `/backgrounds/${name}-${w}.webp ${w}w`).join(", ");
  const fallback = `/backgrounds/${name}-${m.widths.includes(1920) ? 1920 : m.widths[0]}.webp`;
  return (
    <div className="bg" aria-hidden={alt ? undefined : true} style={{ backgroundColor: m.color, backgroundImage: `url(${m.blur})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={fallback}
        srcSet={srcSet}
        sizes="100vw"
        alt={alt}
        width={m.w}
        height={m.h}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        style={{ objectPosition: position }}
      />
    </div>
  );
}
