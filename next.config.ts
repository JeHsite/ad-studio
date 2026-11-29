import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // חבילות עם קבצים בינאריים / WASM נטענות כמו שהן בשרת, בלי bundling
  serverExternalPackages: ["@napi-rs/canvas", "@electric-sql/pglite"],
  // סכמת ה-DB נקראת מהדיסק בזמן ריצה
  outputFileTracingIncludes: { "/**": ["./lib/db/schema.sql", "./node_modules/@fontsource/heebo/files/*.woff2", "./node_modules/@fontsource/frank-ruhl-libre/files/*.woff2"] },
};

export default nextConfig;
