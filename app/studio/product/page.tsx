import { ProductStudio } from "./ProductStudio";

export const dynamic = "force-dynamic";
export const metadata = { title: "מוצר מהאתר" };

export default async function ProductPage({ searchParams }: { searchParams: Promise<{ b?: string; p?: string }> }) {
  const sp = await searchParams;
  if (!sp.b)
    return (
      <main className="wrap">
        <p className="muted">בוחרים לקוח בסטודיו, ואז מחפשים מוצר.</p>
      </main>
    );
  return <ProductStudio businessId={sp.b} productId={sp.p} />;
}
