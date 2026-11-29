import { NextResponse } from "next/server";
import { sharedAssets } from "@/lib/meta/health";

export const runtime = "nodejs";

/** חשבונות מודעות ודפים שלקוחות שיתפו עם הסוכנות (לבחירה מהירה בדשבורד) */
export async function GET() {
  return NextResponse.json(await sharedAssets());
}
