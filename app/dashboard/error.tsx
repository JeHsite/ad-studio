"use client";

import { useEffect } from "react";

/** שגיאה בדשבורד: הודעה ברורה וכפתורי התאוששות, במקום מסך ריק */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="wrap">
      <div className="card load-fail" role="alert">
        <h2>משהו השתבש בטעינת המסך</h2>
        <p className="muted">לרוב רענון פותר את זה. אם זה חוזר, כדאי לצלם מסך ולשלוח לנו.</p>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" onClick={() => retry()}>נסה שוב</button>
          <button type="button" className="ghost" onClick={() => location.reload()}>רענון הדף</button>
          <a href="/dashboard" className="small">← לרשימת הלקוחות</a>
        </div>
      </div>
    </main>
  );
}
