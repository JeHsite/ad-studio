import { DashBar } from "../_brand/DashBar";
import { SaarDock } from "../_brand/SaarDock";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <DashBar />
      {children}
      <SaarDock />
    </div>
  );
}
