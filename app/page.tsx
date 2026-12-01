import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { PACKAGES } from "@/lib/packages";
import { Bg } from "./_brand/Bg";
import { Logo, Mark } from "./_brand/Logo";
import { MadeByEnh } from "./_brand/MadeByEnh";

export const dynamic = "force-dynamic";

function contactHref() {
  const num = (process.env.WHATSAPP_DISPLAY_NUMBER ?? "").replace(/\D/g, "");
  if (num) return `https://wa.me/${num}?text=${encodeURIComponent(`היי ${BRAND.name}, אשמח לשמוע איך זה עובד לעסק שלי`)}`;
  const email = process.env.AGENCY_EMAIL;
  return email ? `mailto:${email}` : "#pricing";
}

const STEPS = [
  { n: "1", t: "שולחים הודעה", d: `מוסיפים את ${BRAND.name} לאנשי הקשר וכותבים כמו לעובדת. אפשר גם להקליט הודעה קולית או לשלוח תמונה של מוצר.` },
  { n: "2", t: "הוא מכין הכל", d: "מודעות עם טקסט בעברית, סרטונים מהצילומים שלכם, טיוטת קמפיין עם תקציב והסבר. שום דבר לא עולה בלי אישור שלכם בכפתור." },
  { n: "3", t: "אתם רואים תוצאות", d: "כל ליד מגיע אליכם לוואטסאפ מיד. פעם בשבוע: מה עשינו, כמה פניות הגיעו, כמה הפכו ללקוחות, ומה הצעד הבא." },
];

const FEATURES = [
  { t: "קמפיינים בפייסבוק ובאינסטגרם", d: "טיוטה מוכנה עם קהל, תקציב ומודעות. מאשרים בכפתור, והוא עוצר לבד קמפיין שבוזבז בו כסף." },
  { t: "לידים בזמן אמת", d: "פנייה מהטופס מגיעה לוואטסאפ שלכם תוך שניות, עם תזכורת לחזור ומעקב עד שהעסקה נסגרת." },
  { t: "מודעות וסרטונים", d: "מתמונות וסרטונים מהנייד: מודעה מעוצבת או רילס עם טקסט, מוזיקה וכתוביות. תיקונים במילים, בלי תוכנת עריכה." },
  { t: "תוכן לשבוע", d: "לוח פוסטים שבועי לפי העסק והעונה. מאשרים, והפוסטים עולים בזמנם." },
  { t: "דוח שמבינים", d: "בלי מונחים מקצועיים: כמה הוצאתם, כמה פניות, כמה לקוחות, וכמה עלה כל לקוח." },
  { t: "ביקורות בגוגל", d: "אחרי עסקה שנסגרה, הודעה מוכנה ללקוח עם קישור לביקורת. ככה מצטברות ביקורות טובות." },
];

export default function Home() {
  const href = contactHref();
  const external = href.startsWith("https://");
  return (
    <main className="landing">
      {/* פתיח */}
      <section className="band hero">
        <Bg name="hero-night" position="50% 35%" priority />
        <div className="shade shade-hero" />
        <nav className="lnav">
          <Logo size={28} />
          <div className="lnav-links">
            <a href="#how">איך זה עובד</a>
            <a href="#features">מה הוא עושה</a>
            <a href="#pricing">חבילות</a>
            <Link href="/login" className="lnav-login">כניסה</Link>
          </div>
        </nav>
        <div className="hero-grid">
          <div className="hero-copy">
            <h1>מנהל השיווק שלך.<br />בוואטסאפ.</h1>
            <p className="lead">
              {BRAND.name} מכין מודעות וסרטונים, מעלה קמפיינים באישור שלך, מעביר כל ליד מיד, ושולח דוח פשוט כל שבוע. בלי מערכות ובלי סיסמאות: הכל בשיחה אחת.
            </p>
            <div className="cta-row">
              <a className="btn-moon" href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>מתחילים בשיחה</a>
              <a className="btn-ghost" href="#how">איך זה עובד</a>
            </div>
            <ul className="trust">
              <li>שום הוצאה בלי אישור שלך</li>
              <li>עברית טבעית, גם בהודעה קולית</li>
              <li>דוח שבועי בלי ז&apos;רגון</li>
            </ul>
          </div>
          <div className="phone" aria-label="דוגמה לשיחה">
            <div className="phone-top"><Mark size={22} /> <b>{BRAND.name}</b><span>מנהל שיווק</span></div>
            <div className="lchat">
              <p className="lmsg me">צריך משהו לחג, יש לנו קולקציה חדשה של טבעות 💍</p>
              <p className="lmsg her">הכנתי 2 מודעות וסרטון קצר מהתמונות ששלחת. הצעה: ₪40 ליום לשבוע, נשים 25-45 באזור המרכז. לאשר?</p>
              <p className="lmsg btns"><span>✅ מאשר</span><span>✏️ לשנות</span></p>
              <p className="lmsg her">🚀 הקמפיין עלה. ליד ראשון: נועה, 052-•••••• · כדאי לחזור תוך 5 דקות</p>
            </div>
          </div>
        </div>
      </section>

      {/* איך זה עובד */}
      <section className="band light" id="how">
        <Bg name="mist-mountains" position="50% 62%" />
        <div className="shade shade-light" />
        <div className="inner">
          <h2>שלושה צעדים, בלי ללמוד שום מערכת</h2>
          <ol className="steps3">
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className="num">{s.n}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* יכולות */}
      <section className="band" id="features">
        <Bg name="dusk-sky" position="50% 70%" />
        <div className="shade shade-dark" />
        <div className="inner">
          <h2>כל מה שמנהל שיווק עושה, בשיחה אחת</h2>
          <div className="fgrid">
            {FEATURES.map((f) => (
              <article key={f.t} className="glass">
                <h3>{f.t}</h3>
                <p>{f.d}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* סרטונים */}
      <section className="band split">
        <Bg name="gradient-dusk" />
        <div className="inner split-grid">
          <div>
            <h2>סרטון מהנייד, מוכן לפרסום</h2>
            <p className="lead">שולחים לסער כמה סרטונים קצרים מהעבודה. הוא חותך, מוסיף טקסט בעברית, מוזיקה מקורית וכתוביות, ובודק לבד שהפתיח עוצר גלילה לפני שהוא שולח לאישור.</p>
            <ul className="checks">
              <li>פורמטים מוכנים: הצגת מוצר, לפני ואחרי, טיפים, המלצת לקוח</li>
              <li>אהבת סרטון של מישהו? שולחים קישור, והוא בונה סרטון באותו מבנה וקצב</li>
              <li>שינויים במילים: &quot;תקצר את הפתיח&quot;, &quot;בלי מוזיקה&quot;</li>
            </ul>
          </div>
          <div className="reel" aria-hidden>
            <Bg name="cloud-sea" position="40% 50%" />
            <span className="reel-text">הטבעת שכולן<br />שואלות עליה</span>
            <span className="reel-cta">להזמנה בוואטסאפ</span>
          </div>
        </div>
      </section>

      {/* חבילות */}
      <section className="band" id="pricing">
        <Bg name="cloud-sea" position="50% 60%" />
        <div className="shade shade-dark" />
        <div className="inner">
          <h2>שתי חבילות, בלי הפתעות</h2>
          <div className="plans">
            {(["basic", "premium"] as const).map((k) => {
              const p = PACKAGES[k];
              return (
                <article key={k} className={`glass plan ${k === "premium" ? "featured" : ""}`}>
                  <h3>{p.name}</h3>
                  <p className="price">{p.price_hint}</p>
                  <ul className="checks">
                    <li>מודעות, קמפיינים ואישור בכפתור</li>
                    <li>לידים לוואטסאפ ומעקב עד סגירה</li>
                    <li>דוח שבועי ודוח חודשי מעוצב</li>
                    <li>עורך סרטונים מהצילומים שלכם</li>
                    {k === "premium" && <li>קטעי וידאו ב-AI, מחקר מתחרים ולוח תוכן שבועי</li>}
                  </ul>
                  <p className="small muted-l">תקציב הפרסום משולם ישירות ל-Meta, בכרטיס שלכם.</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* סיום */}
      <section className="band final">
        <Bg name="night-water" position="50% 55%" />
        <div className="shade shade-final" />
        <div className="inner final-inner">
          <Mark size={56} />
          <h2>מתחילים בשיחה אחת</h2>
          <p className="lead">ספרו על העסק, ו{BRAND.name} יכין את המודעה הראשונה עוד באותו יום.</p>
          <a className="btn-moon" href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>לדבר עם {BRAND.name}</a>
        </div>
      </section>

      <footer className="lfoot">
        <Logo size={22} />
        <nav>
          <Link href="/privacy">מדיניות פרטיות</Link>
          <Link href="/terms">תנאי שימוש</Link>
          <Link href="/data-deletion">מחיקת מידע</Link>
          <Link href="/login">כניסת צוות</Link>
        </nav>
        <span className="small">תמונות: Unsplash</span>
        <MadeByEnh />
      </footer>
    </main>
  );
}
