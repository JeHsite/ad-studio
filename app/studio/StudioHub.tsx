"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon, type IconName } from "../_brand/Icon";
import { ProductFinder } from "./ProductFinder";

interface Biz {
  id: string;
  name: string;
  profile: { brand_color?: string };
}

const LAST_KEY = "saar_dock_biz";

/** כל כרטיס: לאן הוא מוביל (עורך עם הגדרות מוכנות), או בקשה מוכנה לסער */
type Item = { icon: IconName; title: string; desc: string; tag?: string } & ({ href: (id: string) => string } | { saar: string });
interface Section {
  id: string;
  icon: IconName;
  title: string;
  sub: string;
  items: Item[];
}

const SECTIONS: Section[] = [
  {
    id: "images",
    icon: "image",
    title: "תמונות ומודעות",
    sub: "עורך בסגנון Canva: תבנית, תמונה, טקסט וצבעי המותג, עם תצוגה חיה",
    items: [
      { icon: "tag", title: "מודעת מבצע לפיד", desc: "4:5 עם כותרת, מחיר וכפתור", href: (id) => `/dashboard/${id}/design?aspect=4:5&template=gradient` },
      { icon: "phone", title: "סטורי / רילס", desc: "9:16 לאינסטגרם, פייסבוק וטיקטוק", href: (id) => `/dashboard/${id}/design?aspect=9:16&template=minimal` },
      { icon: "grid", title: "פוסט ריבועי", desc: "1:1 נקי ומסודר לפיד", href: (id) => `/dashboard/${id}/design?aspect=1:1&template=card` },
      { icon: "bag", title: "מוצר מהאתר: עיצוב ביחד עם סער", desc: "מחפשים מוצר, העורך נפתח עם התמונה והמחיר, וסער משנה לפי מה שכותבים", href: (id) => `/studio/product?b=${id}` },
      { icon: "checks", title: "3 גרסאות לבדיקה", desc: "סער מכין 3 זוויות שונות (מחיר, תועלת, דחיפות)", saar: "תכין 3 גרסאות שונות של מודעה ל" },
    ],
  },
  {
    id: "video",
    icon: "video",
    title: "וידאו",
    sub: "עורך בסגנון CapCut: ציר זמן, טקסטים, מוזיקה, קריינות וכתוביות",
    items: [
      { icon: "bag", title: "הצגת מוצר / מבצע", desc: "פתיח שעוצר גלילה, 3-4 צילומים, הצעה וקריאה לפעולה", href: (id) => `/dashboard/${id}?vformat=product&vaspect=9:16#create` },
      { icon: "link", title: "לפני / אחרי", desc: "מעולה למספרות, קוסמטיקה, שיפוצים וניקיון", href: (id) => `/dashboard/${id}?vformat=before_after&vaspect=9:16#create` },
      { icon: "spark", title: "3 טיפים / הסבר", desc: "תוכן שבונה אמון ומקבל שמירות", href: (id) => `/dashboard/${id}?vformat=tips&vaspect=9:16#create` },
      { icon: "flame", title: "המלצת לקוח", desc: "ציטוט, תוצאה, ומי שעומד מאחורי העסק", href: (id) => `/dashboard/${id}?vformat=testimonial&vaspect=4:5#create` },
      { icon: "video", title: "לפי סרטון שאוהבים", desc: "מדביקים קישור, סער מעתיק את המבנה והקצב", href: (id) => `/dashboard/${id}?vformat=free&vaspect=9:16&vref=1#create` },
      { icon: "bag", title: "סרטון ממוצר בקטלוג", desc: "סער מייבא את תמונות המוצר ומרכיב סרטון", saar: "תעשה סרטון קצר לרילס על המוצר " },
    ],
  },
  {
    id: "publish",
    icon: "megaphone",
    title: "פרסום ותוכן",
    sub: "פוסטים לכל הרשתות, לוח תוכן ותזמון. הכל באישור של בעל העסק",
    items: [
      { icon: "globe", title: "פוסט לכל הרשתות", desc: "אינסטגרם, פייסבוק, טיקטוק, יוטיוב, לינקדאין ועוד", saar: "תפרסם פוסט ב" },
      { icon: "calendar", title: "לוח תוכן לשבוע", desc: "כמה פוסטים מוכנים לאישור בלחיצה", saar: "תכין לוח תוכן לשבוע הקרוב" },
      { icon: "clock", title: "פוסט מתוזמן", desc: "לבחור יום ושעה, וסער מעלה לבד", saar: "תתזמן פוסט ליום " },
      { icon: "link", title: "חיבור רשתות", desc: "מחברים את החשבונות של הלקוח פעם אחת", href: (id) => `/dashboard/${id}#connections` },
    ],
  },
  {
    id: "campaigns",
    icon: "rocket",
    title: "קמפיינים ממומנים",
    sub: "מהרעיון ועד קמפיין שרץ ב-Meta, עם אופטימיזציה יומית",
    items: [
      { icon: "spark", title: "קמפיין בהודעה אחת", desc: "סער מכין גרסאות, קהל ותקציב ושולח לאישור", saar: "תעשה קמפיין ל" },
      { icon: "bag", title: "קמפיין למוצר מהאתר", desc: "מחפשים מוצר, בוחרים מטרה ותקציב, וסער מכין טיוטה לאישור", href: (id) => `/studio/product?b=${id}` },
      { icon: "globe", title: "קמפיין מאתר", desc: "מכתובת אתר לאסטרטגיה, טקסטים ומודעות (גם ללקוח פוטנציאלי)", href: () => "/studio/site", tag: "בלי לקוח" },
      { icon: "chart", title: "מה המצב בקמפיינים", desc: "תוצאות, עלות לפנייה ומה לשפר", saar: "איך הקמפיינים והלידים השבוע? מה היית משפר?" },
      { icon: "search", title: "ניתוח מתחרים", desc: "מה המתחרים מפרסמים ומה אפשר לעשות טוב יותר", saar: "תבדוק מה המתחרים שלנו עושים ותציע זווית שתבדל אותנו" },
    ],
  },
  {
    id: "catalog",
    icon: "bag",
    title: "מוצרים וקטלוג",
    sub: "כל המוצרים מהאתר עם חיפוש, ומשם מודעה, סרטון או פוסט בלחיצה",
    items: [
      { icon: "search", title: "חיפוש מוצר", desc: "כל המוצרים מהאתר, ומכל מוצר: עיצוב, קמפיין, סרטון או פוסט", href: (id) => `/studio/product?b=${id}` },
      { icon: "list", title: "הקטלוג המלא", desc: "רשימה, סינון ומצב הסריקה בכרטיס הלקוח", href: (id) => `/dashboard/${id}#products` },
      { icon: "download", title: "סריקת אתר מחדש", desc: "Shopify, WooCommerce או כל אתר", saar: "תסרוק את כל המוצרים באתר מחדש" },
      { icon: "tag", title: "מוצרים במבצע", desc: "סער מוצא מה במבצע ומכין להם מודעה", saar: "אילו מוצרים במבצע עכשיו? תכין למבצע הכי טוב מודעה" },
    ],
  },
];

export function StudioHub() {
  const [list, setList] = useState<Biz[] | null>(null);
  const [active, setActive] = useState<string>("all");
  const [stored, setStored] = useState("");
  const qb = useSearchParams().get("b") ?? "";

  useEffect(() => {
    fetch("/api/admin/businesses")
      .then((r) => r.json())
      .then((d: { businesses: Biz[] }) => setList(d.businesses ?? []))
      .catch(() => setList([]));
    try {
      setStored(localStorage.getItem(LAST_KEY) ?? "");
    } catch {
      /* בלי אחסון */
    }
    const h = location.hash.replace("#", "");
    if (SECTIONS.some((s) => s.id === h)) setActive(h);
  }, []);

  // הלקוח נבחר בתפריט הצד (?b=), ואם אין, האחרון שעבדו עליו
  const bizId = list?.find((b) => b.id === qb)?.id ?? list?.find((b) => b.id === stored)?.id ?? list?.[0]?.id ?? "";
  useEffect(() => {
    if (!bizId) return;
    try {
      localStorage.setItem(LAST_KEY, bizId);
    } catch {
      /* לא נורא */
    }
  }, [bizId]);
  const biz = list?.find((b) => b.id === bizId);
  const shown = active === "all" ? SECTIONS : SECTIONS.filter((s) => s.id === active);

  return (
    <main className="wrap studio-hub">
      <header className="hub-hero">
        <h1>יצירה{biz ? ` ל${biz.name}` : ""}</h1>
        <p className="muted">
          {list && list.length === 0 ? <Link href="/dashboard">קודם מוסיפים לקוח ←</Link> : "מודעות, סרטונים, פוסטים וקמפיינים. בוחרים מה, וסער עוזר בדרך"}
        </p>
      </header>

      <nav className="hub-tabs" role="tablist" aria-label="סוגי עריכה">
        <button type="button" role="tab" aria-selected={active === "all"} className={active === "all" ? "on" : ""} onClick={() => (setActive("all"), history.replaceState(null, "", "#"))}>הכל</button>
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={active === s.id} className={active === s.id ? "on" : ""} onClick={() => (setActive(s.id), history.replaceState(null, "", `#${s.id}`))}>
            <Icon name={s.icon} size={16} /> {s.title}
          </button>
        ))}
      </nav>

      {bizId && (active === "all" || active === "catalog") && (
        <section className="hub-find" aria-label="מוצר מהאתר">
          <h2><Icon name="bag" size={18} /> מוצר מהאתר{biz ? ` של ${biz.name}` : ""}</h2>
          <p className="small muted" style={{ margin: "0 0 10px" }}>מחפשים מוצר, ומשם מעצבים ביחד עם סער או מכינים לו קמפיין</p>
          <ProductFinder key={bizId} businessId={bizId} limit={6} />
        </section>
      )}

      {shown.map((s) => (
        <section key={s.id} className="hub-section" aria-labelledby={`h-${s.id}`}>
          <div className="hub-head">
            <span className="hub-ico" aria-hidden><Icon name={s.icon} size={20} /></span>
            <div>
              <h2 id={`h-${s.id}`}>{s.title}</h2>
              <p className="small muted">{s.sub}</p>
            </div>
          </div>
          <div className="hub-grid">
            {s.items.map((it) => {
              const needsBiz = "saar" in it || it.href("") !== it.href("x");
              const disabled = needsBiz && !bizId;
              const inner = (
                <>
                  <span className="hub-item-ico" aria-hidden><Icon name={it.icon} size={18} /></span>
                  <b>{it.title}</b>
                  <small>{it.desc}</small>
                  <span className="hub-go">{"saar" in it ? <><Icon name="spark" size={13} /> דרך סער</> : it.tag ?? (biz ? `ל${biz.name}` : "")}</span>
                </>
              );
              return "href" in it ? (
                <Link key={it.title} href={disabled ? "/dashboard" : it.href(bizId)} className={`hub-item${disabled ? " off" : ""}`}>
                  {inner}
                </Link>
              ) : (
                <button key={it.title} type="button" className={`hub-item${disabled ? " off" : ""}`} disabled={disabled} onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: { text: it.saar, businessId: bizId } }))}>
                  {inner}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
