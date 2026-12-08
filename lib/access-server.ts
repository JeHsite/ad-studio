import { NextResponse } from "next/server";
import { getUser } from "./auth";
import { clientBiz } from "./access";

/**
 * בעל עסק שהוסר (או שהועבר לעסק אחר) עדיין מחזיק עוגייה חתומה עד שהיא פגה.
 * בנקודות הכניסה העיקריות (הדף של העסק, הנתונים שלו, השיחה עם סער) בודקים מול המסד שהוא עדיין שם.
 */
export async function revokedClient(req: Request): Promise<NextResponse | null> {
  const biz = clientBiz(req);
  if (!biz) return null;
  const id = req.headers.get("x-user-id");
  const u = id ? await getUser(id) : null;
  if (u && u.role === "client" && u.business_id === biz) return null;
  return NextResponse.json({ error: "הגישה הוסרה. אפשר לבקש מהסוכנות קישור חדש" }, { status: 401 });
}
