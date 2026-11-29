import { getAsset } from "@/lib/db/repo";
import { verifyAssetSig } from "@/lib/files";

export const runtime = "nodejs";

/** תמונה מתיק העסק: עם חתימה (לאינסטגרם), או לדשבורד המוגן */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const signed = verifyAssetSig(id, url.searchParams.get("exp"), url.searchParams.get("sig"));
  const admin = req.headers.get("x-admin-ok") === "1";
  if (!signed && !admin) return new Response("forbidden", { status: 403 });
  const a = await getAsset(id);
  if (!a) return new Response("not found", { status: 404 });
  const headers: Record<string, string> = { "content-type": a.mime, "cache-control": "private, max-age=3600" };
  if (!a.mime.startsWith("image/") && !a.mime.startsWith("video/"))
    headers["content-disposition"] = `attachment; filename="${String(a.meta.filename ?? a.id).replace(/[^\w.-]/g, "_")}"`;
  return new Response(Buffer.from(a.data), { headers });
}
