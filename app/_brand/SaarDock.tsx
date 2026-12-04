"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mark } from "./Logo";

interface Msg {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  channel: string;
  created_at: string;
  extra?: { image_asset_id?: string; video_asset_id?: string; buttons?: { id: string; title: string }[] };
}
interface Biz {
  id: string;
  name: string;
  profile: { brand_color?: string };
}

const LAST_KEY = "saar_dock_biz";

/** פקודות מהירות: לחיצה כותבת לסער, אפשר להשלים לפני שליחה */
const QUICK = [
  { label: "📣 לפרסם פוסט", text: "תפרסם פוסט ב" },
  { label: "🎬 סרטון חדש", text: "תעשה סרטון קצר ל" },
  { label: "🎨 מודעה", text: "תכין מודעה ל" },
  { label: "🔎 חיפוש מוצר", text: "תחפש בקטלוג: " },
  { label: "📊 מה המצב?", text: "איך הקמפיינים והלידים השבוע?" },
];

const waText = (text: string) =>
  text.split(/(\*[^*\n]+\*)/g).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <b key={i}>{part.slice(1, -1)}</b> : part));

/** כפתור סער צף: בכל מסך בדשבורד ובסטודיו, פותח שיחה עם סער על הלקוח הנוכחי */
export function SaarDock() {
  const path = usePathname() ?? "";
  const routeBiz = path.match(/^\/dashboard\/(biz_[A-Za-z0-9]+)/)?.[1] ?? null;
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Biz[] | null>(null);
  const [bizId, setBizId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  /** בקשה שנשלחת מיד כשהחלון מוכן (כפתורי "קמפיין" וכו׳ בסטודיו ובעורך) */
  const [auto, setAuto] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // הלקוח: מהדף שבו נמצאים, אחרת האחרון שדיברו עליו
  useEffect(() => {
    if (routeBiz) setBizId(routeBiz);
    else if (!bizId) {
      try {
        setBizId(localStorage.getItem(LAST_KEY));
      } catch {
        /* בלי אחסון */
      }
    }
  }, [routeBiz, bizId]);

  // קיצור מקלדת: Ctrl/Cmd + K פותח את סער
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ text?: string; businessId?: string; send?: boolean }>).detail;
      if (d?.businessId) setBizId(d.businessId);
      setOpen(true);
      if (d?.text && d.send) setAuto(d.text);
      else if (d?.text) setText(d.text);
    };
    addEventListener("keydown", onKey);
    addEventListener("saar:open", onOpen);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("saar:open", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open && !list) fetch("/api/admin/businesses").then((r) => r.json()).then((d) => setList(d.businesses ?? [])).catch(() => setList([]));
  }, [open, list]);

  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/admin/simulate?business_id=${id}`);
    if (r.ok) setMsgs((await r.json()).messages);
    else setMsgs([]);
  }, []);

  useEffect(() => {
    if (open && bizId) {
      load(bizId);
      try {
        localStorage.setItem(LAST_KEY, bizId);
      } catch {
        /* לא נורא */
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open, bizId, load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, busy, open]);

  async function send(fields: Record<string, string | Blob>, preview: string) {
    if (!bizId || busy) return;
    setBusy(true);
    setError(null);
    setPending(preview);
    const form = new FormData();
    form.set("business_id", bizId);
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    try {
      const res = await fetch("/api/admin/simulate", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setMsgs(json.messages.slice(-80));
      // הדף של הלקוח (אם פתוח) מתעדכן גם הוא
      dispatchEvent(new CustomEvent("saar:messages", { detail: { businessId: bizId } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  // שליחה אוטומטית: אחרי שהלקוח נבחר וההיסטוריה נטענה
  useEffect(() => {
    if (!auto || !open || !bizId || busy) return;
    const t = auto;
    setAuto(null);
    send({ text: t }, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, open, bizId, busy]);

  const biz = list?.find((b) => b.id === bizId) ?? null;

  return (
    <>
      <button
        type="button"
        className={`saar-fab${open ? " on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="saar-dock"
        title="לדבר עם סער (Ctrl+K)"
      >
        <Mark size={34} />
        <span>סער</span>
      </button>

      {open && (
        <aside id="saar-dock" className="saar-dock" role="dialog" aria-label="שיחה עם סער">
          <header className="sd-head">
            <Mark size={30} />
            <div className="sd-title">
              <b>סער</b>
              <select value={bizId ?? ""} onChange={(e) => setBizId(e.target.value || null)} aria-label="על איזה לקוח מדברים">
                <option value="">בחירת לקוח…</option>
                {list?.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            {bizId && <Link href={`/dashboard/${bizId}`} className="sd-link" onClick={() => setOpen(false)} title="לכרטיס הלקוח">כרטיס ↗</Link>}
            <button type="button" className="sd-x" onClick={() => setOpen(false)} aria-label="סגירה">✕</button>
          </header>

          {!bizId ? (
            <div className="sd-empty">
              <p>על איזה לקוח מדברים?</p>
              <div className="sd-bizlist">
                {list === null ? <span className="muted">טוען…</span> : list.length === 0 ? <Link href="/dashboard">עוד אין לקוחות. להוספת לקוח ←</Link> : list.map((b) => (
                  <button key={b.id} type="button" onClick={() => setBizId(b.id)}>
                    <span className="avatar" style={{ background: b.profile.brand_color ?? "#2a2f5c" }} aria-hidden>{b.name.trim().charAt(0)}</span>
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="sd-msgs">
                {msgs.length === 0 && !pending && (
                  <div className="bubble sys">כתוב לסער מה צריך{biz ? ` ל${biz.name}` : ""}: מודעה, סרטון, פוסט לכל הרשתות, חיפוש מוצר, או מצב הקמפיינים.</div>
                )}
                {msgs.map((m) => (
                  <div key={m.id} className={`bubble ${m.role === "user" ? "me" : m.role === "system" ? "sys" : "agent"}`}>
                    {m.extra?.image_asset_id && <img src={`/api/files/${m.extra.image_asset_id}`} alt="" />}
                    {m.extra?.video_asset_id && <video src={`/api/files/${m.extra.video_asset_id}`} controls playsInline />}
                    {waText(m.text)}
                    {m.extra?.buttons?.length ? (
                      <div className="waButtons">
                        {m.extra.buttons.map((b) => (
                          <button key={b.id} type="button" disabled={busy} onClick={() => send({ button_id: b.id, button_title: b.title }, `[${b.title}]`)}>{b.title}</button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
                {pending && <div className="bubble me">{pending}</div>}
                {busy && <div className="typing">סער עובד על זה…</div>}
                <div ref={endRef} />
              </div>
              {error && <div className="err">{error}</div>}
              <div className="sd-quick" role="group" aria-label="פקודות מהירות">
                {QUICK.map((q) => (
                  <button key={q.label} type="button" onClick={() => { setText(q.text); inputRef.current?.focus(); }}>{q.label}</button>
                ))}
              </div>
              <form
                className="sd-compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) {
                    send({ text }, text);
                    setText("");
                  }
                }}
              >
                <button type="button" className="sd-attach" onClick={() => fileRef.current?.click()} disabled={busy} title="תמונה, סרטון או הקלטה">📎</button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,audio/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) send({ file: f, text }, f.type.startsWith("audio/") ? "🎤 הקלטה" : "📷 תמונה");
                    e.target.value = "";
                    setText("");
                  }}
                />
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={text}
                  placeholder="מה סער יעשה עכשיו?"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <button type="submit" disabled={busy || !text.trim()} aria-label="שליחה">➤</button>
              </form>
            </>
          )}
        </aside>
      )}
    </>
  );
}
