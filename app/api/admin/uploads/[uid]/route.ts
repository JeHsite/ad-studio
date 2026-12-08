import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import { appendUpload, finishUpload, uploadBusiness } from "@/lib/db/video-repo";

export const runtime = "nodejs";
export const maxDuration = 120;

/** חלק אחד (גוף הבקשה = בייטים גולמיים, עד 3.5MB) */
export async function PUT(req: Request, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const deny = denyOtherBusiness(req, await uploadBusiness(uid));
  if (deny) return deny;
  const chunk = new Uint8Array(await req.arrayBuffer());
  if (chunk.byteLength > 4_000_000) return NextResponse.json({ error: "חלק גדול מדי" }, { status: 413 });
  try {
    return NextResponse.json({ received: await appendUpload(uid, chunk) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

/** סיום: סרטון מוקטן ונשמר כחומר גלם לעורך, תמונה נשמרת כמו שתמונה מוואטסאפ נשמרת */
export async function POST(req: Request, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const deny = denyOtherBusiness(req, await uploadBusiness(uid));
  if (deny) return deny;
  try {
    const up = await finishUpload(uid);
    if (!up) return NextResponse.json({ error: "ההעלאה לא נמצאה" }, { status: 404 });
    if (up.mime.startsWith("video/")) {
      const { ingestVideo } = await import("@/lib/video/media");
      const ing = await ingestVideo(up.data);
      const posterId = await repo.saveAsset(up.business_id, "poster", "image/jpeg", new Uint8Array(ing.poster), {});
      const id = await repo.saveAsset(up.business_id, "clip", "video/mp4", new Uint8Array(ing.mp4), {
        duration: ing.info.duration,
        width: ing.info.width,
        height: ing.info.height,
        has_audio: ing.info.hasAudio,
        poster_asset_id: posterId,
        filename: up.filename,
      });
      return NextResponse.json({ asset_id: id, kind: "clip", seconds: ing.info.duration });
    }
    const { normalizeImage } = await import("@/lib/render/server");
    const norm = await normalizeImage(up.data, up.mime);
    const id = await repo.saveAsset(up.business_id, "upload", norm.mime, norm.data, { filename: up.filename });
    return NextResponse.json({ asset_id: id, kind: "upload" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
