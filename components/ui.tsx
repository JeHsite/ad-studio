"use client";

import { useState } from "react";

export function Why({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <div className="why">
      <b>למה? </b>
      {children}
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="ghost sm act"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          /* דפדפן חוסם גישה ללוח */
        }
      }}
    >
      {done ? "הועתק" : "העתק"}
    </button>
  );
}

export function CopyBlock({ text, limit }: { text: string; limit?: number }) {
  return (
    <div className="copy">
      <CopyButton text={text} />
      <span>{text}</span>
      {limit ? <CharCount text={text} limit={limit} /> : null}
    </div>
  );
}

export function CharCount({ text, limit }: { text: string; limit: number }) {
  const n = [...text].length;
  return (
    <span className={`count ${n > limit ? "over" : ""}`}>
      {n}/{limit}
    </span>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden />;
}
