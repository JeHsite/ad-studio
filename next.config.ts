import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // חבילות עם קבצים בינאריים / WASM נטענות כמו שהן בשרת, בלי bundling
  serverExternalPackages: ["@napi-rs/canvas", "@electric-sql/pglite", "@ffmpeg-installer/ffmpeg"],
  // סכמת ה-DB נקראת מהדיסק בזמן ריצה
  outputFileTracingIncludes: {
    "/**": ["./lib/db/schema.sql", "./node_modules/@fontsource/heebo/files/*.woff2", "./node_modules/@fontsource/frank-ruhl-libre/files/*.woff2"],
    // ffmpeg (כ-70MB) רק לנתיבים שמריצים את הסוכן ויכולים לרנדר סרטון
    "/api/whatsapp": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/admin/simulate": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/admin/videos/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/admin/uploads/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/cron": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
  },
};

export default nextConfig;
