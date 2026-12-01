"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";

const NAV = [
  { href: "/dashboard", label: "לקוחות", match: (p: string) => p === "/dashboard" || (/^\/dashboard\/(?!setup)/.test(p)) },
  { href: "/studio", label: "סטודיו", match: (p: string) => p.startsWith("/studio") },
  { href: "/dashboard/setup", label: "הגדרות", match: (p: string) => p.startsWith("/dashboard/setup") },
];

/** פס המותג של הדשבורד: לוגו, ניווט קבוע ויציאה */
export function DashBar() {
  const path = usePathname() ?? "";
  return (
    <header className="dashbar">
      <div className="dashbar-in">
        <Link href="/dashboard" className="dashbar-logo" aria-label="לדף הלקוחות">
          <Logo size={22} />
        </Link>
        <nav className="dashbar-nav" aria-label="ניווט ראשי">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={n.match(path) ? "on" : ""} aria-current={n.match(path) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <form action="/api/auth/logout" method="post" className="dashbar-out">
          <button type="submit">יציאה</button>
        </form>
      </div>
    </header>
  );
}
