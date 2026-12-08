import { denyOtherBusiness } from "@/lib/access";
import { NextResponse } from "next/server";
import { getCatalogStatus, getProduct, productCategories, searchProducts, startCatalogCrawl } from "@/lib/catalog";
import * as repo from "@/lib/db/repo";

export const runtime = "nodejs";
export const maxDuration = 300;

/** חיפוש בקטלוג + מצב הסריקה */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const id = sp.get("business_id") ?? "";
  const deny = denyOtherBusiness(req, id);
  if (deny) return deny;
  // מוצר אחד (סביבת העבודה של המוצר בסטודיו)
  const pid = sp.get("id");
  if (pid) {
    const product = await getProduct(id, pid);
    return product ? NextResponse.json({ product }) : NextResponse.json({ error: "המוצר לא נמצא בקטלוג" }, { status: 404 });
  }
  const n = (k: string) => (sp.get(k) ? Number(sp.get(k)) : undefined);
  const [status, result, categories] = await Promise.all([
    getCatalogStatus(id),
    searchProducts(id, {
      query: sp.get("q") ?? undefined,
      min_price: n("min"),
      max_price: n("max"),
      category: sp.get("category") ?? undefined,
      on_sale: sp.get("sale") === "1",
      limit: n("limit") ?? 48,
      offset: n("offset") ?? 0,
    }),
    productCategories(id),
  ]);
  return NextResponse.json({ status, categories, ...result });
}

/** סריקה מחדש (ברקע) */
export async function POST(req: Request) {
  const { business_id, url } = (await req.json()) as { business_id?: string; url?: string };
  const b = business_id ? await repo.getBusiness(business_id) : null;
  if (!b) return NextResponse.json({ error: "עסק לא נמצא" }, { status: 404 });
  const deny = denyOtherBusiness(req, b.id);
  if (deny) return deny;
  const site = url || b.profile.links?.website;
  if (!site) return NextResponse.json({ error: "אין כתובת אתר. מוסיפים אותה בתיק העסק או כאן." }, { status: 400 });
  if (url && !b.profile.links?.website) await repo.updateProfile(b.id, { links: { ...(b.profile.links ?? {}), website: url } });
  return NextResponse.json({ result: await startCatalogCrawl(b.id, site) });
}
