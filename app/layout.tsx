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
  description: `${BRAND.name} מכינה מודעות וסרטונים, מעלה קמפיינים באישורך, מעבירה כל ליד מיד ושולחת דוח שבועי. הכל בשיחת וואטסאפ אחת.`,
  applicationName: BRAND.name,
  openGraph: { type: "website", locale: "he_IL", siteName: BRAND.name, title: `${BRAND.name} · ${BRAND.tagline}` },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
