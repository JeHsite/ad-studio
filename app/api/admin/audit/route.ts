import { NextResponse } from "next/server";
import { listAudit } from "@/lib/audit";

export const runtime = "nodejs";

/** יומן הפעולות של עסק אחד (לטאב "יומן" בכרטיס הלקוח) */
export async function GET(req: Request) {
  const businessId = new URL(req.url).searchParams.get("business_id") ?? undefined;
  if (!businessId) return NextResponse.json({ error: "חסר business_id" }, { status: 400 });
  return NextResponse.json(await listAudit({ business_id: businessId, limit: 150 }));
}
