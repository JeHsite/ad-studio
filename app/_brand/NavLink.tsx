"use client";

import Link from "next/link";

/**
 * קישור בתוך האפליקציה. כשרק ה-# משתנה באותו עמוד (בית ← לידים), Link של Next
 * לא מפעיל hashchange, אז המסך לא מתחלף. כאן מחליפים את הכתובת ומודיעים בעצמנו.
 */
export function NavLink({ href, onClick, ...rest }: React.ComponentProps<typeof Link> & { href: string }) {
  return (
    <Link
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        const u = new URL(href, location.href);
        if (u.pathname !== location.pathname || u.search !== location.search) return;
        e.preventDefault();
        if (u.hash !== location.hash) {
          history.pushState(history.state, "", u.pathname + u.search + u.hash);
          dispatchEvent(new HashChangeEvent("hashchange"));
        }
        scrollTo({ top: 0 });
      }}
    />
  );
}

