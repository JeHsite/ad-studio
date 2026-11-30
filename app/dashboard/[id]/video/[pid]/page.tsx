import { VideoEditor } from "./VideoEditor";

export const dynamic = "force-dynamic";

export default async function VideoEditorPage({ params }: { params: Promise<{ id: string; pid: string }> }) {
  const { id, pid } = await params;
  return <VideoEditor businessId={id} projectId={pid} />;
}
