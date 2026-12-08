import { Suspense } from "react";
import { StudioHub } from "./StudioHub";

export const dynamic = "force-dynamic";
export const metadata = { title: "יצירה" };

export default function StudioPage() {
  return (
    <Suspense>
      <StudioHub />
    </Suspense>
  );
}
