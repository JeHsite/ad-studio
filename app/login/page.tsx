import Link from "next/link";
import { safeNext } from "@/lib/session";
import { Bg } from "../_brand/Bg";
import { Logo } from "../_brand/Logo";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "כניסה · סהר" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="login">
      <Bg name="login-stars" position="50% 40%" priority />
      <div className="shade shade-login" />
      <div className="login-card glass">
        <Logo size={34} sub="דשבורד הסוכנות" />
        <LoginForm next={safeNext(next)} />
        <Link href="/" className="small login-back">← לאתר</Link>
      </div>
    </main>
  );
}
