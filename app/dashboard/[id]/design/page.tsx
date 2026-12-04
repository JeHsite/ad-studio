import { AdEditor } from "./AdEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "עורך מודעות" };

export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asset?: string; image?: string; headline?: string; aspect?: string; template?: string; tool?: string; product?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  return <AdEditor businessId={id} fromAsset={sp.asset} startImage={sp.image} startHeadline={sp.headline} startAspect={sp.aspect} startTemplate={sp.template} startTool={sp.tool} productId={sp.product} />;
}
