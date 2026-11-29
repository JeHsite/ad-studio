import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { generateStrategy } from "@/lib/strategy";
import type { Brief, SiteAnalysis } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  const { site, brief } = (await req.json()) as { site?: SiteAnalysis; brief?: Brief };
  if (!site?.url) return NextResponse.json({ error: "חסרים נתוני אתר. סרוק קודם." }, { status: 400 });
  try {
    const strategy = await generateStrategy(site, brief ?? {});
    return NextResponse.json(strategy);
  } catch (err) {
    // מהספציפי לכללי: שגיאות שאפשר לנסות שוב מול שגיאות הגדרה
    if (err instanceof Anthropic.AuthenticationError)
      return NextResponse.json({ error: "מפתח Claude API לא תקין או חסר (ANTHROPIC_API_KEY)" }, { status: 500 });
    if (err instanceof Anthropic.RateLimitError)
      return NextResponse.json({ error: "הגעת למגבלת הקצב של Claude API. נסה שוב בעוד דקה." }, { status: 429 });
    if (err instanceof Anthropic.APIError)
      return NextResponse.json({ error: `שגיאת Claude API (${err.status}): ${err.message}` }, { status: 502 });
    const msg = err instanceof Error ? err.message : "שגיאה לא ידועה";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
