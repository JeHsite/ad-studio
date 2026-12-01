import { DashBar } from "../_brand/DashBar";
import { MadeByEnh } from "../_brand/MadeByEnh";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <DashBar />
      {children}
      <footer className="dashfoot"><MadeByEnh compact /></footer>
    </div>
  );
}
