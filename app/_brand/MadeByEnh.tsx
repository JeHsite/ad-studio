import { COMPANY } from "@/lib/brand";

/** "פותח ע״י ENH": החברה שבבעלותה הסוכנות. טקסט מימין, הלוגו משמאל, על רקע כהה */
export function MadeByEnh() {
  const tel = "+972" + COMPANY.phone.replace(/\D/g, "").replace(/^0/, "");
  return (
    <div className="enh-by">
      <div className="enh-text">
        <b>פותח ע״י {COMPANY.name}</b>
        <span>ליצירת קשר</span>
        <a href={`tel:${tel}`} dir="ltr">{COMPANY.phone}</a>
        <a href={`mailto:${COMPANY.email}`} dir="ltr" className="enh-small">{COMPANY.email}</a>
        <span className="enh-small">מספר עוסק {COMPANY.businessId}</span>
      </div>
      <img src="/brand/enh-logo-sm.png" alt={`${COMPANY.name}: ${COMPANY.tagline}`} width={455} height={124} loading="lazy" decoding="async" />
    </div>
  );
}
