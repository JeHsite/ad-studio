"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";

const NAV = [
  { href: "/dashboard", label: "לקוחות", match: (p: string) => p === "/dashboard" || /^\/dashboard\/(?!setup|team|guide)/.test(p) },
  { href: "/studio", label: "סטודיו", match: (p: string) => p.startsWith("/studio") },
  { href: "/dashboard/team", label: "צוות", match: (p: string) => p.startsWith("/dashboard/team") },
  { href: "/dashboard/setup", label: "הגדרות", match: (p: string) => p.startsWith("/dashboard/setup") },
  { href: "/dashboard/guide", label: "מדריך", match: (p: string) => p.startsWith("/dashboard/guide") },
];

/** פס המותג של הדשבורד: לוגו, ניווט קבוע ויציאה */
export function DashBar() {
  const path = usePathname() ?? "";
  const [me, setMe] = useState<{ name: string } | null>(null);
  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {});
  }, []);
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
          {me && <span className="dashbar-me">{me.name}</span>}
          <button type="submit">יציאה</button>
        </form>
      </div>
    </header>
  );
}
