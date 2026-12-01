import { DashBar } from "../_brand/DashBar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <DashBar />
      {children}
    </div>
  );
}
