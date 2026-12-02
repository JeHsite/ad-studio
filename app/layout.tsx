import type { Metadata } from "next";
import "@fontsource/heebo/400.css";
import "@fontsource/heebo/500.css";
import "@fontsource/heebo/700.css";
import "@fontsource/heebo/800.css";
import "@fontsource/frank-ruhl-libre/500.css";
import "@fontsource/frank-ruhl-libre/800.css";
import "./globals.css";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  // תמונת השיתוף צריכה כתובת מלאה: הדומיין הקבוע, או כתובת הייצור ש-Vercel מספקת
  metadataBase: new URL(process.env.PUBLIC_BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")),
  title: { default: `${BRAND.name} · ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: `${BRAND.name} מכין מודעות וסרטונים, מעלה קמפיינים באישורך, מעביר כל ליד מיד ושולח דוח שבועי. הכל בשיחת וואטסאפ אחת.`,
  applicationName: BRAND.name,
  openGraph: { type: "website", locale: "he_IL", siteName: BRAND.name, title: `${BRAND.name} · ${BRAND.tagline}` },
};

const STALE_RELOAD = `(function(){var K="saar_stale_reload";function again(){try{if(sessionStorage.getItem(K))return;sessionStorage.setItem(K,"1")}catch(e){return}location.reload()}addEventListener("error",function(e){var t=e.target;if(t&&t.tagName==="SCRIPT"&&/\\/_next\\/static\\//.test(t.src||""))again()},true);addEventListener("unhandledrejection",function(e){var m=String(e.reason&&(e.reason.message||e.reason));if(/ChunkLoadError|Loading chunk|dynamically imported module|Importing a module script failed/i.test(m))again()});addEventListener("load",function(){setTimeout(function(){try{sessionStorage.removeItem(K)}catch(e){}},15000)})})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        {/* אחרי עדכון גרסה, דף שנשאר פתוח מחפש קבצים ישנים שכבר לא קיימים: טוענים מחדש פעם אחת, אוטומטית */}
        <script dangerouslySetInnerHTML={{ __html: STALE_RELOAD }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
