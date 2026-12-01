import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";

export const runtime = "nodejs";

/** המשתמש המחובר (לפס העליון ולדף הצוות). ה-proxy מעביר את המזהה בכותרת x-user-id */
export async function GET(req: Request) {
  const id = req.headers.get("x-user-id");
  const user = id ? await getUser(id) : null;
  if (!user) return NextResponse.json({ user: null, admin_key: req.headers.get("x-admin-ok") === "1" });
  return NextResponse.json({ user });
}
