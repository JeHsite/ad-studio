import { NextResponse } from "next/server";
import * as repo from "@/lib/db/repo";
import { costCapIls } from "@/lib/packages";
import { usdToIls } from "@/lib/usage";

export const runtime = "nodejs";

/** כל מה שדורש את הצוות, בכל הלקוחות, במקום אחד */
export async function GET() {
  const [items, businesses, usage] = await Promise.all([repo.attentionItems(), repo.listBusinesses(), repo.allMonthUsage()]);
  for (const b of businesses) {
    const ils = usdToIls(usage[b.id] ?? 0);
    if (ils >= costCapIls(b)) items.unshift({ business_id: b.id, business: b.name, kind: "cost", text: `עבר את תקרת העלות החודשית (₪${ils.toFixed(0)} מתוך ₪${costCapIls(b)})`, at: new Date().toISOString() });
  }
  return NextResponse.json(items.slice(0, 40));
}
