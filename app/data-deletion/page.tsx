import type { Metadata } from "next";
import { legal } from "@/lib/legal";

export const metadata: Metadata = { title: "מחיקת נתונים" };

export default async function DataDeletion({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const l = legal();
  return (
    <main className="wrap legal" style={{ maxWidth: 820 }}>
      <h1>מחיקת נתונים</h1>
      {code && (
        <div className="card">
          <b>בקשת המחיקה התקבלה.</b> מספר אסמכתא: <code dir="ltr">{code}</code>. הבקשה תטופל בתוך 30 יום.
        </div>
      )}
      <p>אפשר לבקש מחיקה של כל המידע שנשמר אצלנו (פרטי העסק, הודעות, תמונות, לידים ונתוני קמפיינים) בכל אחת מהדרכים:</p>
      <ol>
        <li>לכתוב לסוכנת ב-WhatsApp: &quot;מחקו את הנתונים שלי&quot;.</li>
        <li>לשלוח מייל ל-<a href={`mailto:${l.email}`}>{l.email}</a> עם שם העסק ומספר הטלפון.</li>
        <li>להסיר את גישת השותף של {l.name} בהגדרות העסק ב-Meta (business.facebook.com ← משתמשים ← שותפים).</li>
      </ol>
      <p>המחיקה מתבצעת בתוך 30 יום ומאושרת במייל או ב-WhatsApp. מידע שחובה לשמור לפי דין (למשל חשבוניות) יישמר רק לתקופה הנדרשת.</p>
      <p className="muted small">טיוטה לבדיקה משפטית לפני פרסום.</p>
    </main>
  );
}
