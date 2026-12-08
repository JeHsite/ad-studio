"use client";

/**
 * המסגרת של המערכת: תפריט צד צר עם אייקונים (מחשב), פס עליון + סרגל תחתון (טלפון), בורר לקוח, וסער.
 * בעורכים (מודעה / וידאו) המסגרת נעלמת ומשאירה את כל המסך לעבודה.
 */
import { usePathname, useRouter } from "next/navigation";
import { NavLink } from "./NavLink";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { Mark } from "./Logo";
import { SaarDock } from "./SaarDock";

interface Biz {
  id: string;
  name: string;
  profile: { brand_color?: string; logo_asset_id?: string };
}
interface Me {
  name: string;
  email: string;
  role: "owner" | "staff" | "client";
}

const LAST_KEY = "saar_dock_biz";
const bizFromPath = (p: string) => p.match(/^\/dashboard\/(biz_[A-Za-z0-9]+)/)?.[1] ?? null;

function Avatar({ b, size = 32 }: { b: Biz | null; size?: number }) {
  if (!b) return <span className="av" style={{ width: size, height: size }} aria-hidden><Icon name="users" size={size * 0.5} /></span>;
  return b.profile.logo_asset_id ? (
    <img className="av" src={`/api/files/${b.profile.logo_asset_id}`} alt="" width={size} height={size} />
  ) : (
    <span className="av" style={{ width: size, height: size, background: b.profile.brand_color ?? "#111a1b", color: "#fff", fontSize: size * 0.45 }} aria-hidden>
      {b.name.trim().charAt(0)}
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname() ?? "";
  const router = useRouter();
  const [hash, setHash] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [list, setList] = useState<Biz[] | null>(null);
  const [stored, setStored] = useState<string | null>(null);
  const [qb, setQb] = useState<string | null>(null);
  const [pick, setPick] = useState(false);
  const [menu, setMenu] = useState(false);
  const pickRef = useRef<HTMLDivElement>(null);

  const bare = /^\/dashboard\/[^/]+\/(design|video)(\/|$)/.test(path);
  const routeBiz = bizFromPath(path);

  useEffect(() => {
    const h = () => setHash(location.hash.replace("#", ""));
    h();
    setQb(new URLSearchParams(location.search).get("b"));
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, [path]);

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.json()).then((d) => setMe(d.user)).catch(() => {});
    fetch("/api/admin/businesses").then((r) => r.json()).then((d) => setList(d.businesses ?? [])).catch(() => setList([]));
    try {
      setStored(localStorage.getItem(LAST_KEY));
    } catch {
      /* בלי אחסון */
    }
  }, []);

  // הלקוח הנוכחי: מהכתובת, אחרת ?b= בסטודיו, אחרת האחרון שעבדו עליו
  const curId = routeBiz ?? qb ?? (list?.some((b) => b.id === stored) ? stored : list?.[0]?.id ?? null);
  const cur = list?.find((b) => b.id === curId) ?? null;
  useEffect(() => {
    if (!curId) return;
    try {
      localStorage.setItem(LAST_KEY, curId);
    } catch {
      /* לא נורא */
    }
  }, [curId]);

  // סגירת בורר הלקוח בלחיצה בחוץ
  useEffect(() => {
    if (!pick) return;
    const off = (e: MouseEvent) => !pickRef.current?.contains(e.target as Node) && setPick(false);
    addEventListener("mousedown", off);
    return () => removeEventListener("mousedown", off);
  }, [pick]);
  useEffect(() => {
    setMenu(false);
    setPick(false);
  }, [path, hash]);

  // בזמן טעינה מציגים כמו לסוכנות; לבעל עסק השרת ממילא חוסם את המסכים האלה
  const agency = me?.role !== "client";
  const area = (h: string) => (curId ? `/dashboard/${curId}${h ? `#${h}` : ""}` : "/dashboard");
  const onBiz = !!routeBiz && path === `/dashboard/${routeBiz}`;
  const isArea = (h: string[]) => onBiz && h.includes(hash || "home");

  const NAV = [
    { id: "home", label: "בית", icon: "home", href: area(""), on: isArea(["home", "chat"]) },
    { id: "studio", label: "יצירה", icon: "image", href: curId ? `/studio?b=${curId}` : "/studio", on: path.startsWith("/studio") || isArea(["create", "video", "products"]) },
    { id: "campaigns", label: "קמפיינים", icon: "rocket", href: area("campaigns"), on: isArea(["campaigns", "approvals", "content"]) },
    { id: "leads", label: "לידים", icon: "users", href: area("leads"), on: isArea(["leads"]) },
    { id: "file", label: "תיק עסק", icon: "file", href: area("file"), on: isArea(["file", "logo", "connections", "log"]) },
  ];
  const MORE = [
    ...(agency
      ? [
          { label: "כל הלקוחות", icon: "grid", href: "/dashboard", on: path === "/dashboard" },
          { label: "צוות", icon: "user", href: "/dashboard/team", on: path.startsWith("/dashboard/team") },
          { label: "הגדרות", icon: "settings", href: "/dashboard/setup", on: path.startsWith("/dashboard/setup") },
          { label: "מדריך", icon: "book", href: "/dashboard/guide", on: path.startsWith("/dashboard/guide") },
        ]
      : []),
  ];

  function choose(id: string) {
    setPick(false);
    try {
      localStorage.setItem(LAST_KEY, id);
    } catch {
      /* לא נורא */
    }
    setStored(id);
    if (path.startsWith("/studio")) router.push(`/studio?b=${id}`);
    else router.push(`/dashboard/${id}${onBiz && hash ? `#${hash}` : ""}`);
  }
  const saar = () => dispatchEvent(new CustomEvent("saar:open", { detail: curId ? { businessId: curId } : {} }));

  if (bare)
    return (
      <div className="shell bare">
        {children}
        <SaarDock />
      </div>
    );

  const picker = (
    <div className="pick" ref={pickRef}>
      <button type="button" className="pick-btn" onClick={() => setPick((o) => !o)} aria-expanded={pick} aria-haspopup="listbox" title={cur ? `עובדים על ${cur.name}` : "בחירת לקוח"}>
        <Avatar b={cur} size={34} />
        <span className="pick-name">{cur?.name ?? (list?.length === 0 ? "אין לקוחות" : "בחירת לקוח")}</span>
        <Icon name="chevron" size={14} className="pick-chev" />
      </button>
      {pick && (
        <div className="pick-pop" role="listbox" aria-label="בחירת לקוח">
          {list?.map((b) => (
            <button key={b.id} type="button" role="option" aria-selected={b.id === curId} className={b.id === curId ? "on" : ""} onClick={() => choose(b.id)}>
              <Avatar b={b} size={28} />
              <span>{b.name}</span>
              {b.id === curId && <Icon name="check" size={16} />}
            </button>
          ))}
          {agency && (
            <NavLink href="/dashboard" className="pick-all">
              <Icon name="grid" size={16} /> כל הלקוחות
            </NavLink>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="shell">
      {/* מחשב: תפריט צד */}
      <aside className="rail" aria-label="ניווט ראשי">
        <NavLink href={agency ? "/dashboard" : area("")} className="rail-logo" aria-label="סער">
          <Mark size={34} />
        </NavLink>
        {picker}
        <nav className="rail-nav">
          {NAV.map((n) => (
            <NavLink key={n.id} href={n.href} className={`rail-i${n.on ? " on" : ""}`} aria-current={n.on ? "page" : undefined}>
              <Icon name={n.icon} size={21} />
              <span>{n.label}</span>
            </NavLink>
          ))}
          <button type="button" className="rail-i rail-saar" onClick={saar} title="לדבר עם סער (Ctrl+K)">
            <Icon name="spark" size={21} />
            <span>סער</span>
          </button>
        </nav>
        <nav className="rail-nav rail-bottom">
          {MORE.map((n) => (
            <NavLink key={n.href} href={n.href} className={`rail-i sm${n.on ? " on" : ""}`} aria-current={n.on ? "page" : undefined}>
              <Icon name={n.icon} size={19} />
              <span>{n.label}</span>
            </NavLink>
          ))}
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="rail-i sm" title={me ? `יציאה (${me.name})` : "יציאה"}>
              <Icon name="logout" size={19} />
              <span>יציאה</span>
            </button>
          </form>
        </nav>
      </aside>

      {/* טלפון: פס עליון */}
      <header className="mbar">
        {picker}
        <button type="button" className="mbar-menu" onClick={() => setMenu((o) => !o)} aria-expanded={menu} aria-label="תפריט">
          <Icon name={menu ? "x" : "menu"} size={22} />
        </button>
        {menu && (
          <nav className="msheet" aria-label="עוד">
            <NavLink href={NAV[4].href} className={NAV[4].on ? "on" : ""}>
              <Icon name="file" size={19} /> תיק עסק
            </NavLink>
            {MORE.map((n) => (
              <NavLink key={n.href} href={n.href} className={n.on ? "on" : ""}>
                <Icon name={n.icon} size={19} /> {n.label}
              </NavLink>
            ))}
            <form action="/api/auth/logout" method="post">
              <button type="submit">
                <Icon name="logout" size={19} /> יציאה{me ? ` (${me.name})` : ""}
              </button>
            </form>
          </nav>
        )}
      </header>

      <div className="shell-main">{children}</div>

      {/* טלפון: סרגל תחתון */}
      <nav className="tabbar" aria-label="ניווט">
        {NAV.slice(0, 2).map((n) => (
          <NavLink key={n.id} href={n.href} className={n.on ? "on" : ""} aria-current={n.on ? "page" : undefined}>
            <Icon name={n.icon} size={21} />
            {n.label}
          </NavLink>
        ))}
        <button type="button" className="tab-saar" onClick={saar} aria-label="לדבר עם סער">
          <span><Icon name="spark" size={22} /></span>
          סער
        </button>
        {NAV.slice(2, 4).map((n) => (
          <NavLink key={n.id} href={n.href} className={n.on ? "on" : ""} aria-current={n.on ? "page" : undefined}>
            <Icon name={n.icon} size={21} />
            {n.label}
          </NavLink>
        ))}
      </nav>
      <SaarDock />
    </div>
  );
}
