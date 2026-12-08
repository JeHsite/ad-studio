/** בעל עסק (client): רואה רק את העסק שלו, וכל השאר חסום כברירת מחדל */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-client-"));
delete process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = "setup-code-123";
delete process.env.RESEND_API_KEY;

const json = (url: string, method: string, headers: Record<string, string>, body?: object) =>
  new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });

test("עוגייה של בעל עסק: העסק חתום, זיוף העסק נדחה, עוגייה ישנה = סוכנות", async () => {
  const { createSessionToken, readSessionToken } = await import("../lib/session");
  const t = createSessionToken("usr_c1", 1, Date.now(), "biz_mine");
  assert.deepEqual(readSessionToken(t), { uid: "usr_c1", biz: "biz_mine" });
  const [u, e, , sig] = t.split(".");
  assert.equal(readSessionToken(`${u}.${e}.biz_other.${sig}`), null, "אי אפשר להחליף עסק");
  assert.equal(readSessionToken(`${u}.${e}.${sig}`), null, "אי אפשר להוריד את העסק ולהפוך לסוכנות");
  assert.deepEqual(readSessionToken(createSessionToken("usr_a1")), { uid: "usr_a1", biz: null });
});

test("חסום כברירת מחדל: רק נתיבים שברשימה, ורק העסק שלו", async () => {
  const { clientMayRequest: may } = await import("../lib/access");
  const B = "biz_mine";
  assert.ok(may(`/dashboard/${B}`, "GET", B));
  assert.ok(may(`/dashboard/${B}/design`, "GET", B));
  assert.ok(may("/studio", "GET", B));
  assert.ok(!may("/dashboard", "GET", B), "רשימת כל הלקוחות");
  assert.ok(!may("/dashboard/biz_other", "GET", B));
  assert.ok(!may(`/dashboard/${B}x`, "GET", B), "קידומת דומה");
  assert.ok(!may("/dashboard/team", "GET", B));
  assert.ok(!may("/dashboard/setup", "GET", B));
  assert.ok(!may("/studio/site", "GET", B));
  assert.ok(may("/api/admin/businesses", "GET", B));
  assert.ok(!may("/api/admin/businesses", "POST", B), "הוספת לקוח");
  assert.ok(may(`/api/admin/businesses/${B}`, "PATCH", B));
  assert.ok(!may("/api/admin/businesses/biz_other", "GET", B));
  assert.ok(!may(`/api/admin/businesses/${B}/access`, "GET", B), "ניהול גישה");
  assert.ok(!may(`/api/admin/businesses/${B}/onboarding`, "POST", B));
  for (const p of ["/api/admin/team", "/api/admin/attention", "/api/admin/audit", "/api/admin/shared-assets", "/api/strategy", "/api/analyze", "/api/admin/new-thing"]) assert.ok(!may(p, "GET", B), p);
  assert.ok(!may("/api/admin/social", "POST", B), "חיבור/ניתוק רשתות");
  assert.ok(may("/api/files/ast_1", "GET", B));
});

test("proxy: בעל עסק מופנה לעסק שלו, API אחר = 403, וכותרות מזויפות נמחקות", async () => {
  const { proxy } = await import("../proxy");
  const { NextRequest } = await import("next/server");
  const { createSessionToken } = await import("../lib/session");
  const client = createSessionToken("usr_c1", 1, Date.now(), "biz_mine");
  const agency = createSessionToken("usr_a1", 1);
  const req = (p: string, cookie: string, extra: Record<string, string> = {}) =>
    new NextRequest(`http://localhost${p}`, { headers: { cookie: `saar_session=${cookie}`, accept: "text/html", ...extra } });
  const r1 = proxy(req("/dashboard", client));
  assert.equal(r1.status, 307);
  assert.match(r1.headers.get("location") ?? "", /\/dashboard\/biz_mine$/);
  assert.match(proxy(req("/dashboard/biz_other", client)).headers.get("location") ?? "", /\/dashboard\/biz_mine$/);
  assert.equal(proxy(req("/api/admin/attention", client)).status, 403);
  const ok = proxy(req("/api/admin/businesses/biz_mine", client, { "x-admin-ok": "1" }));
  assert.equal(ok.headers.get("x-middleware-request-x-client-biz"), "biz_mine");
  assert.equal(ok.headers.get("x-middleware-request-x-admin-ok"), null, "בעל עסק לא מקבל הרשאת סוכנות גם כשהוא שולח אותה");
  const ag = proxy(req("/api/admin/attention", agency, { "x-client-biz": "biz_x" }));
  assert.equal(ag.headers.get("x-middleware-request-x-admin-ok"), "1");
  assert.equal(ag.headers.get("x-middleware-request-x-client-biz"), null);
});

test("הזמנה מכרטיס הלקוח → בעל עסק מחובר לעסק שלו בלבד; כל הבדיקות בשרת", async () => {
  const repo = await import("../lib/db/repo");
  const { createUser, findUserByEmail } = await import("../lib/auth");
  const owner = await createUser({ email: "boss@agency.com", name: "סוכנות", password: "agency-pass-1", role: "owner" });
  const mine = await repo.createBusiness({ name: "המאפייה שלי", owner_phones: ["972500000001"] });
  const other = await repo.createBusiness({ name: "עסק אחר", owner_phones: ["972500000002"] });
  const AG = { "x-admin-ok": "1", "x-user-id": owner.id };

  const access = await import("../app/api/admin/businesses/[id]/access/route");
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const inv = await (await access.POST(json(`/api/admin/businesses/${mine.id}/access`, "POST", AG, { action: "invite", email: "Owner@Bakery.com" }), ctx(mine.id))).json();
  assert.match(inv.link, /\/signup\?invite=/);
  const raw = new URL(inv.link).searchParams.get("invite")!;

  const signup = await import("../app/api/auth/signup/route");
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: "יוסי", email: "owner@bakery.com", password: "bakery-pass-1", invite: raw })) f.set(k, v);
  const res = await signup.POST(new Request("http://localhost/api/auth/signup", { method: "POST", body: f, headers: { "x-forwarded-for": "7.7.7.7" } }));
  assert.equal(res.status, 200);
  const sj = await res.json();
  assert.equal(sj.role, "client");
  assert.equal(sj.next, `/dashboard/${mine.id}?welcome=1`);
  const cookie = /saar_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")![1];
  const { readSessionToken } = await import("../lib/session");
  assert.equal(readSessionToken(cookie)?.biz, mine.id, "העסק חתום בעוגייה");
  const yossi = (await findUserByEmail("owner@bakery.com"))!;
  const C = { "x-user-id": yossi.id, "x-client-biz": mine.id };

  // ניהול גישה: רק הסוכנות
  assert.equal((await access.GET(json(`/api/admin/businesses/${mine.id}/access`, "GET", C), ctx(mine.id))).status, 403);
  const listed = await (await access.GET(json(`/api/admin/businesses/${mine.id}/access`, "GET", AG), ctx(mine.id))).json();
  assert.equal(listed.users.length, 1);

  // רשימת עסקים: רק שלו, בלי עלויות
  const list = await import("../app/api/admin/businesses/route");
  const lj = await (await list.GET(json("/api/admin/businesses", "GET", C))).json();
  assert.deepEqual(lj.businesses.map((b: { id: string }) => b.id), [mine.id]);
  assert.deepEqual(lj.usage_usd, {});
  assert.equal((await list.POST(json("/api/admin/businesses", "POST", C, { name: "חדש" }))).status, 403);

  // עסק אחר: 403 גם אם עוקפים את ה-proxy
  const one = await import("../app/api/admin/businesses/[id]/route");
  assert.equal((await one.GET(json(`/api/admin/businesses/${other.id}`, "GET", C), ctx(other.id))).status, 403);
  const mineData = await (await one.GET(json(`/api/admin/businesses/${mine.id}`, "GET", C), ctx(mine.id))).json();
  assert.equal(mineData.usage.total_usd, 0, "בלי עלויות");
  // תיק עסק: תוכן כן, חיבורים והגדרות לא
  assert.equal((await one.PATCH(json(`/api/admin/businesses/${mine.id}`, "PATCH", C, { settings: { max_daily_budget: 9999 } }), ctx(mine.id))).status, 403);
  assert.equal((await one.PATCH(json(`/api/admin/businesses/${mine.id}`, "PATCH", C, { owner_phones: ["972599999999"] }), ctx(mine.id))).status, 403);
  const pr = await one.PATCH(json(`/api/admin/businesses/${mine.id}`, "PATCH", C, { profile: { tone: "חם ומשפחתי", onboarded_at: "2020-01-01" } }), ctx(mine.id));
  assert.equal(pr.status, 200);
  const after = (await repo.getBusiness(mine.id))!;
  assert.equal(after.profile.tone, "חם ומשפחתי");
  assert.equal(after.profile.onboarded_at, undefined, "שדות של המערכת לא נפתחים");

  // שיחה, קבצים, מודעות של עסק אחר
  const sim = await import("../app/api/admin/simulate/route");
  assert.equal((await sim.GET(json(`/api/admin/simulate?business_id=${other.id}`, "GET", C))).status, 403);
  assert.equal((await sim.GET(json(`/api/admin/simulate?business_id=${mine.id}`, "GET", C))).status, 200);
  const ads = await import("../app/api/admin/ads/route");
  assert.equal((await ads.GET(json(`/api/admin/ads?business_id=${other.id}`, "GET", C))).status, 403);
  const files = await import("../app/api/files/[id]/route");
  const theirs = await repo.saveAsset(other.id, "upload", "image/png", new Uint8Array([1, 2, 3]));
  const ours = await repo.saveAsset(mine.id, "upload", "image/png", new Uint8Array([1, 2, 3]));
  const fctx = (id: string) => ({ params: Promise.resolve({ id }) });
  assert.equal((await files.GET(json(`/api/files/${theirs}`, "GET", C), fctx(theirs))).status, 403);
  assert.equal((await files.GET(json(`/api/files/${ours}`, "GET", C), fctx(ours))).status, 200);
  assert.equal((await files.GET(json(`/api/files/${theirs}`, "GET", AG), fctx(theirs))).status, 200, "הסוכנות רואה הכל");
  const up = await import("../app/api/admin/uploads/route");
  assert.equal((await up.POST(json("/api/admin/uploads", "POST", C, { business_id: other.id, filename: "a.png", mime: "image/png", size: 3 }))).status, 403);

  // הסרת הגישה: העוגייה עדיין חתומה, אבל השרת דוחה
  const rm = await access.POST(json(`/api/admin/businesses/${mine.id}/access`, "POST", AG, { action: "remove", user_id: yossi.id }), ctx(mine.id));
  assert.equal(rm.status, 200);
  assert.equal((await one.GET(json(`/api/admin/businesses/${mine.id}`, "GET", C), ctx(mine.id))).status, 401);
});

test("כניסה של בעל עסק: עוגייה עם העסק, ומגיע ישר לעסק שלו", async () => {
  const repo = await import("../lib/db/repo");
  const { createUser } = await import("../lib/auth");
  const b = await repo.createBusiness({ name: "מספרה" });
  await createUser({ email: "hair@example.com", name: "רוני", password: "hair-pass-11", role: "client", business_id: b.id });
  await assert.rejects(createUser({ email: "x@example.com", name: "x", password: "x-pass-1111", role: "client" }), /עסק/);
  const login = await import("../app/api/auth/login/route");
  const f = new FormData();
  f.set("email", "hair@example.com");
  f.set("password", "hair-pass-11");
  f.set("next", "/dashboard/team");
  const r = await login.POST(new Request("http://localhost/api/auth/login", { method: "POST", body: f, headers: { "x-forwarded-for": "8.8.8.8" } }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).next, `/dashboard/${b.id}`);
  const { readSessionToken } = await import("../lib/session");
  assert.equal(readSessionToken(/saar_session=([^;]+)/.exec(r.headers.get("set-cookie") ?? "")![1])?.biz, b.id);
});
