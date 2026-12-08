import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import { startUpload } from "@/lib/db/video-repo";

export const runtime = "nodejs";

/** פתיחת העלאה בחלקים (סרטונים גדולים מהדשבורד) */
export async function POST(req: Request) {
  const { business_id, filename, mime, size } = (await req.json()) as { business_id: string; filename: string; mime: string; size: number };
  if (!(await repo.getBusiness(business_id))) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, business_id);
  if (deny) return deny;
  if (!/^(video|image)\//.test(mime)) return NextResponse.json({ error: "אפשר להעלות רק סרטונים ותמונות" }, { status: 400 });
  try {
    return NextResponse.json({ upload_id: await startUpload(business_id, filename, mime, size), chunk_bytes: 3_500_000 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
