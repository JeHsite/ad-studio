"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { GuideBlock, GuideChapter } from "@/lib/guide";

const READ_KEY = "saar_guide_read";

/** **מודגש** → <b> */
function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : <Fragment key={i}>{part}</Fragment>,
  );
}

function Block({ b }: { b: GuideBlock }) {
  if ("p" in b) return <p>{rich(b.p)}</p>;
  if ("h" in b) return <h3>{b.h}</h3>;
  if ("steps" in b) return <ol className="g-steps">{b.steps.map((s, i) => <li key={i}>{rich(s)}</li>)}</ol>;
  if ("list" in b) return <ul className="g-list">{b.list.map((s, i) => <li key={i}>{rich(s)}</li>)}</ul>;
  if ("tip" in b) return <div className="g-tip"><span aria-hidden>💡</span><div><b>טיפ: </b>{rich(b.tip)}</div></div>;
  if ("warn" in b) return <div className="g-tip warn"><span aria-hidden>⚠️</span><div>{rich(b.warn)}</div></div>;
  if ("chat" in b)
    return (
      <div className="g-chat" role="group" aria-label="דוגמה לשיחה בוואטסאפ">
        {b.chat.map((m, i) => (
          <div key={i} className={`g-bub ${m.from}`}>
            <span className="g-who">{m.from === "owner" ? "בעל העסק" : "סער"}</span>
            {m.text}
            {m.buttons && <div className="g-btns">{m.buttons.map((x) => <span key={x}>{x}</span>)}</div>}
          </div>
        ))}
      </div>
    );
  if ("img" in b)
    return (
      <figure className="g-fig">
        <a href={b.img} target="_blank" rel="noreferrer" title="פתיחה בגודל מלא">
          <img src={b.img} alt={b.alt} loading="lazy" decoding="async" />
        </a>
        {b.caption && <figcaption>{b.caption}</figcaption>}
      </figure>
    );
  return (
    <figure className="g-fig">
      <video src={b.video} poster={b.poster} controls muted playsInline preload="none" />
      {b.caption && <figcaption>▶ {b.caption}</figcaption>}
    </figure>
  );
}

export function GuideView({ chapters, welcomeName }: { chapters: GuideChapter[]; welcomeName: string | null }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [read, setRead] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState("");

  // פרק מתוך הקישור (#video) נפתח מיד; ההתקדמות נשמרת בדפדפן
  useEffect(() => {
    try {
      setRead(new Set(JSON.parse(localStorage.getItem(READ_KEY) ?? "[]")));
    } catch {
      /* אין גישה לאחסון: פשוט בלי סימוני התקדמות */
    }
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && chapters.some((c) => c.id === id)) {
      setOpen(new Set([id]));
      setTimeout(() => document.getElementById(`ch-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  }, [chapters]);

  const markRead = (id: string) =>
    setRead((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev).add(id);
      try {
        localStorage.setItem(READ_KEY, JSON.stringify([...next]));
      } catch {
        /* לא נורא */
      }
      return next;
    });

  const toggle = (id: string, isOpen: boolean) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (isOpen) next.add(id);
      else next.delete(id);
      return next;
    });
    if (isOpen) {
      markRead(id);
      history.replaceState(null, "", `#${id}`);
    }
  };

  const shown = useMemo(() => {
    const term = q.trim();
    if (!term) return chapters;
    return chapters.filter((c) => (c.title + c.summary + JSON.stringify(c.blocks)).includes(term));
  }, [q, chapters]);

  const total = chapters.reduce((a, c) => a + c.minutes, 0);
  const pct = Math.round((chapters.filter((c) => read.has(c.id)).length / chapters.length) * 100);

  return (
    <main className="wrap guide">
      <section className={`g-hero ${welcomeName !== null ? "welcome" : ""}`}>
        <div>
          {welcomeName !== null ? (
            <>
              <span className="g-kicker">ברוך הבא{welcomeName ? `, ${welcomeName}` : ""} 👋</span>
              <h1>בוא נכיר את סער</h1>
              <p>זה מדריך קצר וקליל שמסביר הכל: מה סער עושה, איך מוסיפים לקוח, ואיך עובדים איתו כל יום. כל פרק נפתח לבד, אז אפשר לקרוא רק את מה שצריך עכשיו ולחזור לשאר אחר כך.</p>
              <div className="g-hero-cta">
                <button type="button" onClick={() => { toggle("start", true); document.getElementById("ch-start")?.scrollIntoView({ behavior: "smooth" }); }}>להתחיל מהפרק הראשון</button>
                <Link href="/dashboard" className="g-skip">אקרא אחר כך, לדשבורד ←</Link>
              </div>
              <p className="g-note">המדריך תמיד נמצא בכפתור <b>מדריך</b> בפס העליון.</p>
            </>
          ) : (
            <>
              <span className="g-kicker">מדריך שימוש</span>
              <h1>איך עובדים עם סער</h1>
              <p>{chapters.length} פרקים, בערך {total} דקות קריאה בסך הכל. פותחים רק את מה שצריך.</p>
            </>
          )}
        </div>
        <div className="g-progress" aria-label={`קראת ${pct}% מהמדריך`}>
          <svg viewBox="0 0 36 36" width="76" height="76" aria-hidden>
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(244,241,234,.15)" strokeWidth="3" />
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#f1d39a" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${pct * 0.974} 100`} transform="rotate(-90 18 18)" />
          </svg>
          <b>{pct}%</b>
          <span>נקרא</span>
        </div>
      </section>

      <div className="g-tools">
        <input type="search" placeholder="חיפוש במדריך: וידאו, ליד, סיסמה…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש במדריך" />
        <button type="button" className="ghost sm" onClick={() => setOpen(new Set(shown.map((c) => c.id)))}>לפתוח הכל</button>
        <button type="button" className="ghost sm" onClick={() => setOpen(new Set())}>לסגור הכל</button>
      </div>

      <nav className="g-toc" aria-label="פרקים">
        {chapters.map((c) => (
          <a key={c.id} href={`#${c.id}`} className={read.has(c.id) ? "read" : ""} onClick={(e) => { e.preventDefault(); setQ(""); toggle(c.id, true); setTimeout(() => document.getElementById(`ch-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); }}>
            <span aria-hidden>{c.icon}</span> {c.title}
          </a>
        ))}
      </nav>

      {shown.length === 0 && <p className="muted">לא נמצא פרק עם &quot;{q}&quot;. נסה מילה אחרת.</p>}

      <div className="g-chapters">
        {shown.map((c, i) => (
          <details key={c.id} id={`ch-${c.id}`} className="g-ch" open={open.has(c.id)} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open.has(c.id)) toggle(c.id, o); }}>
            <summary>
              <span className="g-ico" aria-hidden>{c.icon}</span>
              <span className="g-head">
                <span className="g-num">פרק {chapters.indexOf(c) + 1}{read.has(c.id) ? " · ✓ נקרא" : ""}</span>
                <span className="g-title">{c.title}</span>
                <span className="g-sum">{c.summary}</span>
              </span>
              <span className="g-min">{c.minutes} דק׳</span>
              <span className="g-chev" aria-hidden />
            </summary>
            <div className="g-body">
              {c.blocks.map((b, j) => <Block key={j} b={b} />)}
              <div className="g-next">
                {shown[i + 1] ? (
                  <button type="button" className="ghost sm" onClick={() => { const n = shown[i + 1].id; toggle(c.id, false); toggle(n, true); setTimeout(() => document.getElementById(`ch-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); }}>
                    לפרק הבא: {shown[i + 1].title} ←
                  </button>
                ) : (
                  <Link href="/dashboard" className="g-done">סיימת! לדשבורד ←</Link>
                )}
              </div>
            </div>
          </details>
        ))}
      </div>
    </main>
  );
}
