"use client";

export function PrintButton() {
  return (
    <button className="ghost sm no-print" onClick={() => window.print()}>
      הדפסה / שמירה כ-PDF
    </button>
  );
}
