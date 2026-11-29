import { NextResponse } from "next/server";
import { generateImage, type Aspect } from "@/lib/fal";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const { prompt, aspect, referenceImageUrl } = (await req.json()) as {
      prompt?: string;
      aspect?: Aspect;
      referenceImageUrl?: string;
    };
    if (!prompt) return NextResponse.json({ error: "חסר תיאור לתמונה" }, { status: 400 });
    const img = await generateImage({ prompt, aspect: aspect ?? "4:5", referenceImageUrl });
    return NextResponse.json(img);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "שגיאה לא ידועה";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
