import Link from "next/link";
import { Bg } from "./Bg";
import { Logo } from "./Logo";
import { MadeByEnh } from "./MadeByEnh";

/** מסגרת משותפת למסכי הכניסה: רקע לילה, כרטיס זכוכית, לוגו, כותרת */
export function AuthShell({ title, sub, children, footer }: { title: string; sub?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="login">
      <Bg name="login-stars" position="50% 40%" priority />
      <div className="shade shade-login" />
      <div className="login-card glass">
        <Link href="/" className="auth-logo" aria-label="לאתר">
          <Logo size={30} />
        </Link>
        <div>
          <h1 className="auth-title">{title}</h1>
          {sub && <p className="auth-sub">{sub}</p>}
        </div>
        {children}
        {footer && <div className="auth-foot">{footer}</div>}
      </div>
      <div className="auth-enh"><MadeByEnh /></div>
    </main>
  );
}
