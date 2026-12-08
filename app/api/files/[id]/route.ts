import { getAsset } from "@/lib/db/repo";
import { verifyAssetSig } from "@/lib/files";
import { clientBiz } from "@/lib/access";

export const runtime = "nodejs";

/** תמונה מתיק העסק: עם חתימה (לאינסטגרם), או לדשבורד המוגן */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const signed = verifyAssetSig(id, url.searchParams.get("exp"), url.searchParams.get("sig"));
  const admin = req.headers.get("x-admin-ok") === "1";
  const own = clientBiz(req); // בעל עסק: רק קבצים של העסק שלו
  if (!signed && !admin && !own) return new Response("forbidden", { status: 403 });
  const a = await getAsset(id);
  if (!a) return new Response("not found", { status: 404 });
  if (!signed && !admin && a.business_id !== own) return new Response("forbidden", { status: 403 });
  const headers: Record<string, string> = { "content-type": a.mime, "cache-control": "private, max-age=3600" };
  if (!a.mime.startsWith("image/") && !a.mime.startsWith("video/"))
    headers["content-disposition"] = `attachment; filename="${String(a.meta.filename ?? a.id).replace(/[^\w.-]/g, "_")}"`;
  // סרטונים: תמיכה ב-Range (Safari לא מנגן וידאו בלעדיה, וגם גלילה בנגן)
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  const size = a.data.byteLength;
  headers["accept-ranges"] = "bytes";
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new Response("range not satisfiable", { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(Buffer.from(a.data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  }
  return new Response(Buffer.from(a.data), { headers });
}
