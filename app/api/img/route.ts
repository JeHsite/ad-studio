import { MAX_IMAGE_BYTES, readCapped, safeFetch } from "@/lib/safeFetch";

export const runtime = "nodejs";

/**
 * מעביר תמונות מאתר הלקוח / fal דרך השרת, כדי שה-canvas בדפדפן יוכל לייצא PNG
 * (תמונה מדומיין אחר בלי CORS "מלכלכת" את ה-canvas וחוסמת הורדה).
 */
export async function GET(req: Request) {
  const src = new URL(req.url).searchParams.get("url");
  if (!src) return new Response("missing url", { status: 400 });
  try {
    const res = await safeFetch(src, { timeoutMs: 20000 });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return new Response("not an image", { status: 502 });
    const body = await readCapped(res, MAX_IMAGE_BYTES);
    return new Response(Buffer.from(body), {
      headers: { "content-type": type, "cache-control": "public, max-age=86400" },
    });
  } catch {
    return new Response("fetch failed", { status: 502 });
  }
}
