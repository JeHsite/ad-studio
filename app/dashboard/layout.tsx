import { DashBar } from "../_brand/DashBar";
import { SaarDock } from "../_brand/SaarDock";
import { MadeByEnh } from "../_brand/MadeByEnh";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <DashBar />
      {children}
      <SaarDock />
      <footer className="dashfoot"><MadeByEnh /></footer>
    </div>
  );
}
