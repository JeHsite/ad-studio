"use client";

/**
 * עיצוב ביחד עם סער, בתוך העורך: כותבים מה רוצים, סער רואה את העיצוב ומשנה אותו מיד.
 * כל שינוי של סער נכנס להיסטוריה (Ctrl+Z עובד) ויש לו כפתור ביטול משלו. כשמבקשים רעיונות,
 * סער מחזיר כמה חלופות, ולחיצה על חלופה מפעילה אותה.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { applyDesignChanges, describeChanges, hasChanges, type AssistImage, type DesignChanges, type DesignOption } from "@/lib/design-assist-core";
import type { LogoPlacement } from "@/lib/compose-core";
import type { AdSpec } from "@/app/api/admin/ads/route";
import { Icon } from "../../../_brand/Icon";

export interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  /** מה השתנה בעיצוב בעקבות ההודעה הזאת */
  applied?: string;
  /** העיצוב לפני השינוי, לכפתור הביטול */
  before?: AdSpec;
  undone?: boolean;
  options?: DesignOption[];
  picked?: number;
  bad?: boolean;
}

const QUICK = [
  "תציע 3 כיוונים שונים",
  "תעשה את זה יותר יוקרתי",
  "כותרת יותר קצרה וחזקה",
  "תתאים לסטורי",
  "מה היית משפר?",
];

export function DesignChat({
  businessId,
  productId,
  spec,
  images,
  brandLogo,
  msgs,
  setMsgs,
  snapshot,
  apply,
  restore,
}: {
  businessId: string;
  productId?: string;
  spec: AdSpec;
  images: AssistImage[];
  brandLogo?: Partial<LogoPlacement> | null;
  msgs: ChatMsg[];
  setMsgs: Dispatch<SetStateAction<ChatMsg[]>>;
  snapshot: () => string | undefined;
  apply: (fn: (s: AdSpec) => void) => void;
  restore: (prev: AdSpec) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, busy]);

  const run = (c: DesignChanges) => apply((s) => void applyDesignChanges(s, c, images, brandLogo));

  async function send(message: string) {
    const m = message.trim();
    if (!m || busy) return;
    const history = msgs.filter((x) => !x.bad).map((x) => ({ role: x.role, text: x.text + (x.applied ? ` [שיניתי: ${x.applied}]` : "") }));
    setMsgs((cur) => [...cur, { role: "user", text: m }]);
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/admin/design-assist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ business_id: businessId, product_id: productId, message: m, spec, images, history, snapshot: snapshot() }),
      });
      const j = (await res.json().catch(() => ({}))) as { reply?: string; changes?: DesignChanges | null; options?: DesignOption[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? "סער לא ענה");
      const before = structuredClone(spec);
      const changed = hasChanges(j.changes);
      if (changed) run(j.changes!);
      setMsgs((cur) => [
        ...cur,
        { role: "assistant", text: j.reply ?? "", applied: changed ? describeChanges(j.changes!) : undefined, before: changed ? before : undefined, options: j.options?.length ? j.options : undefined },
      ]);
    } catch (e) {
      setMsgs((cur) => [...cur, { role: "assistant", text: e instanceof Error ? e.message : "שגיאה", bad: true }]);
    } finally {
      setBusy(false);
    }
  }

  function pick(i: number, o: DesignOption) {
    const before = structuredClone(spec);
    run(o.changes);
    setMsgs((cur) => cur.map((x, n) => (n === i ? { ...x, picked: x.options!.indexOf(o), before, undone: false, applied: describeChanges(o.changes) } : x)));
  }

  function undoMsg(i: number) {
    const m = msgs[i];
    if (!m.before) return;
    restore(m.before);
    setMsgs((cur) => cur.map((x, n) => (n === i ? { ...x, undone: true, picked: undefined } : x)));
  }

  return (
    <div className="dchat">
      <h3><Icon name="spark" size={16} /> מעצבים ביחד עם סער</h3>
      <p className="small muted" style={{ margin: 0 }}>
        סער רואה את המודעה כמו שהיא עכשיו ומשנה אותה מיד. כל שינוי אפשר לבטל.
      </p>

      <div className="dchat-msgs" aria-live="polite">
        {msgs.length === 0 && <div className="dchat-b sys">למשל: &quot;תחליף לתמונה השנייה&quot;, &quot;כותרת על המבצע&quot;, &quot;צבעים יותר חמים&quot;, &quot;תציע 3 כותרות&quot;.</div>}
        {msgs.map((m, i) => (
          <div key={i} className={`dchat-b ${m.role === "user" ? "me" : m.bad ? "bad" : "ai"}`}>
            {m.text}
            {m.applied && !m.undone && (
              <div className="dchat-applied">
                <span>✓ {m.applied}</span>
                {m.before && (
                  <button type="button" onClick={() => undoMsg(i)}>
                    ↶ ביטול
                  </button>
                )}
              </div>
            )}
            {m.undone && <div className="dchat-applied muted">בוטל</div>}
            {m.options && (
              <div className="dchat-opts" role="group" aria-label="חלופות לבחירה">
                {m.options.map((o, n) => (
                  <button key={n} type="button" className={m.picked === n ? "on" : ""} aria-pressed={m.picked === n} onClick={() => pick(i, o)}>
                    <b>{o.label}</b>
                    {o.changes.headline && <span>{o.changes.headline}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="dchat-b ai typing">
            <span className="spinner" /> סער מעצב…
          </div>
        )}
        <div ref={end} />
      </div>

      <div className="dchat-quick">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={busy} onClick={() => send(q)}>
            {q}
          </button>
        ))}
      </div>

      <form
        className="dchat-in"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <textarea
          rows={2}
          value={text}
          placeholder="מה לשנות? למשל: תגדיל את הלוגו ותזיז אותו למטה"
          aria-label="הודעה לסער"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" disabled={busy || !text.trim()} aria-label="שליחה לסער">
          ➤
        </button>
      </form>
      <button type="button" className="ghost sm" onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: { businessId } }))}>
        לשיחה המלאה עם סער (פרסום, קמפיין, סרטון)
      </button>
    </div>
  );
}
