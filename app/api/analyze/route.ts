import { NextResponse } from "next/server";
import { analyzeSite } from "@/lib/scrape";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    if (!url) return NextResponse.json({ error: "חסרה כתובת אתר" }, { status: 400 });
    const analysis = await analyzeSite(url);
    return NextResponse.json(analysis);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "שגיאה לא ידועה";
    return NextResponse.json({ error: `לא הצלחתי לסרוק את האתר: ${msg}` }, { status: 502 });
  }
}
