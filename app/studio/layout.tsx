import { DashBar } from "../_brand/DashBar";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <DashBar />
      {children}
    </div>
  );
}
