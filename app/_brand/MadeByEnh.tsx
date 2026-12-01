import { COMPANY } from "@/lib/brand";

/** "נוצר בבית ENH": החברה שבבעלותה הסוכנות. בתחתית האתר והדשבורד */
export function MadeByEnh({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`enh-by${compact ? " compact" : ""}`}>
      <span className="enh-label">נוצר בבית</span>
      <img src="/brand/enh-logo-sm.webp" alt={`${COMPANY.name}: ${COMPANY.tagline}`} width={505} height={165} loading="lazy" decoding="async" />
      <span className="enh-details">
        {COMPANY.name}, בעלת הסוכנות · מספר עוסק <span dir="ltr">{COMPANY.businessId}</span> ·{" "}
        <a href={`mailto:${COMPANY.email}`} dir="ltr">{COMPANY.email}</a>
      </span>
    </div>
  );
}
