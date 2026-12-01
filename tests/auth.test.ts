/** בדיקות מערכת המשתמשים: הרשמה ראשונה עם קוד הקמה, הזמנות, כניסה, איפוס, הגבלת ניסיונות */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-auth-"));
delete process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = "setup-code-123";
delete process.env.RESEND_API_KEY;

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const post = (url: string, o: Record<string, string>, ip = "1.1.1.1") =>
  new Request(`http://localhost${url}`, { method: "POST", body: form(o), headers: { "x-forwarded-for": ip } });

test("סיסמאות: scrypt עם salt, אימות, ומדיניות", async () => {
  const { hashPassword, verifyPassword, passwordProblem } = await import("../lib/auth");
  const h1 = await hashPassword("storm-river-1");
  const h2 = await hashPassword("storm-river-1");
  assert.notEqual(h1, h2, "salt שונה בכל פעם");
  assert.ok(!h1.includes("storm"), "הסיסמה לא נשמרת בגלוי");
  assert.equal(await verifyPassword("storm-river-1", h1), true);
  assert.equal(await verifyPassword("storm-river-2", h1), false);
  assert.match(passwordProblem("short")!, /8 תווים/);
  assert.match(passwordProblem("12345678")!, /מספרים/);
  assert.equal(passwordProblem("good-password"), null);
});

test("הרשמה ראשונה: בלי קוד הקמה נחסמת, עם קוד הופכת לבעל החשבון ומחוברת", async () => {
  const { POST } = await import("../app/api/auth/signup/route");
  const bad = await POST(post("/api/auth/signup", { name: "אלון", email: "Owner@Example.com", password: "owner-pass-1", setup_code: "wrong" }));
  assert.equal(bad.status, 403);
  const ok = await POST(post("/api/auth/signup", { name: "אלון", email: "Owner@Example.com", password: "owner-pass-1", setup_code: "setup-code-123" }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).role, "owner");
  assert.match(ok.headers.get("set-cookie") ?? "", /saar_session=usr_/);
  const { findUserByEmail } = await import("../lib/auth");
  assert.equal((await findUserByEmail("owner@example.com"))?.role, "owner", "אימייל נשמר באותיות קטנות");
});

test("הרשמה שנייה: רק בהזמנה, ההזמנה חד-פעמית ונעולה לאימייל", async () => {
  const { POST } = await import("../app/api/auth/signup/route");
  const { issueToken } = await import("../lib/auth");
  const noInvite = await POST(post("/api/auth/signup", { name: "זר", email: "x@example.com", password: "stranger-1", setup_code: "setup-code-123" }));
  assert.equal(noInvite.status, 403, "קוד ההקמה לא פותח הרשמה אחרי שיש בעל חשבון");
  const raw = await issueToken("invite", { email: "dana@example.com", hours: 72 });
  const wrongMail = await POST(post("/api/auth/signup", { name: "דנה", email: "other@example.com", password: "dana-pass-1", invite: raw }));
  assert.equal(wrongMail.status, 403);
  const ok = await POST(post("/api/auth/signup", { name: "דנה", email: "dana@example.com", password: "dana-pass-1", invite: raw }));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).role, "staff");
  const again = await POST(post("/api/auth/signup", { name: "דנה2", email: "dana@example.com", password: "dana-pass-1", invite: raw }));
  assert.equal(again.status, 403, "ההזמנה נוצלה");
});

test("כניסה: סיסמה נכונה מחברת (זכור אותי = 30 יום), שגויה נדחית, ואחרי 6 ניסיונות נחסם", async () => {
  const { POST } = await import("../app/api/auth/login/route");
  const ok = await POST(post("/api/auth/login", { email: "dana@example.com", password: "dana-pass-1", remember: "on" }, "2.2.2.2"));
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie") ?? "", /Max-Age=2592000/);
  const short = await POST(post("/api/auth/login", { email: "dana@example.com", password: "dana-pass-1" }, "2.2.2.3"));
  assert.match(short.headers.get("set-cookie") ?? "", /Max-Age=86400/, "בלי זכור אותי: יום אחד");
  const bad = await POST(post("/api/auth/login", { email: "dana@example.com", password: "nope-nope" }, "2.2.2.4"));
  assert.equal(bad.status, 401);
  const ghost = await POST(post("/api/auth/login", { email: "ghost@example.com", password: "nope-nope" }, "2.2.2.4"));
  assert.equal((await ghost.json()).error, (await (await POST(post("/api/auth/login", { email: "dana@example.com", password: "x-wrong-1" }, "2.2.2.9"))).json()).error, "אותה הודעה למשתמש שלא קיים");
  let last = 0;
  for (let i = 0; i < 7; i++) last = (await POST(post("/api/auth/login", { email: "victim@example.com", password: "guess-" + i }, `9.9.9.${i}`))).status;
  assert.equal(last, 429, "חסימה לפי אימייל גם כשה-IP משתנה");
});

test("איפוס: קישור חד-פעמי מחליף סיסמה; קוד שחזור עובד לבעל החשבון; קוד שגוי נדחה", async () => {
  const { POST } = await import("../app/api/auth/reset/route");
  const { issueToken, findUserByEmail, authenticate } = await import("../lib/auth");
  const dana = (await findUserByEmail("dana@example.com"))!;
  const raw = await issueToken("reset", { userId: dana.id, hours: 1 });
  const r1 = await POST(post("/api/auth/reset", { token: raw, password: "dana-new-pass" }, "3.3.3.1"));
  assert.equal(r1.status, 200);
  assert.ok(await authenticate("dana@example.com", "dana-new-pass"));
  assert.equal(await authenticate("dana@example.com", "dana-pass-1"), null, "הסיסמה הישנה כבר לא עובדת");
  const reuse = await POST(post("/api/auth/reset", { token: raw, password: "another-pass" }, "3.3.3.2"));
  assert.equal(reuse.status, 400, "קישור לשימוש אחד");
  const badCode = await POST(post("/api/auth/reset", { email: "owner@example.com", recovery_code: "nope", password: "owner-new-1" }, "3.3.3.3"));
  assert.equal(badCode.status, 403);
  const code = await POST(post("/api/auth/reset", { email: "owner@example.com", recovery_code: "setup-code-123", password: "owner-new-1" }, "3.3.3.4"));
  assert.equal(code.status, 200);
  assert.ok(await authenticate("owner@example.com", "owner-new-1"));
});

test("שכחתי סיסמה בלי שירות מייל: תשובה זהה ולא חושפת אם החשבון קיים", async () => {
  const { POST } = await import("../app/api/auth/forgot/route");
  const a = await (await POST(post("/api/auth/forgot", { email: "owner@example.com" }, "4.4.4.1"))).json();
  const b = await (await POST(post("/api/auth/forgot", { email: "nobody@example.com" }, "4.4.4.2"))).json();
  assert.deepEqual(a, b);
  assert.equal(a.email_service, false);
});

test("צוות: רק בעל החשבון מזמין ומסיר; חבר צוות מקבל 403; אי אפשר להסיר את בעל החשבון", async () => {
  const { POST } = await import("../app/api/admin/team/route");
  const { findUserByEmail } = await import("../lib/auth");
  const owner = (await findUserByEmail("owner@example.com"))!;
  const dana = (await findUserByEmail("dana@example.com"))!;
  const req = (uid: string, body: object) => new Request("http://localhost/api/admin/team", { method: "POST", headers: { "x-user-id": uid, "x-admin-ok": "1", "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await POST(req(dana.id, { action: "invite" }))).status, 403);
  const inv = await (await POST(req(owner.id, { action: "invite", email: "new@example.com" }))).json();
  assert.match(inv.link, /\/signup\?invite=/);
  const rl = await (await POST(req(owner.id, { action: "reset_link", user_id: dana.id }))).json();
  assert.match(rl.link, /\/reset\?token=/);
  assert.equal((await POST(req(owner.id, { action: "remove", user_id: owner.id }))).status, 400);
  const cp = await POST(req(dana.id, { action: "change_password", current: "wrong", password: "x-new-pass-1" }));
  assert.equal(cp.status, 403);
  assert.equal((await POST(req(owner.id, { action: "remove", user_id: dana.id }))).status, 200);
  assert.equal(await findUserByEmail("dana@example.com"), null);
});

test("יומן פעולות: נרשם עם מי/מה/מתי, ושינויים מוצגים כלפני/אחרי בלי סודות", async () => {
  const { audit, listAudit, diff } = await import("../lib/audit");
  await audit({ id: null, label: "דנה" }, "business_updated", { business_id: "biz_x", details: { changed: diff({ max_daily_budget: 50 }, { max_daily_budget: 80 }, "settings.") } });
  await audit({ id: null, label: "דנה" }, "login");
  const all = await listAudit();
  assert.equal(all[0].action, "login");
  const biz = await listAudit({ business_id: "biz_x" });
  assert.equal(biz.length, 1);
  assert.deepEqual(biz[0].details.changed, { "settings.max_daily_budget": [50, 80] });
  assert.deepEqual(diff({ access_token: "a" }, { access_token: "b" }), { access_token: ["•••", "•••"] });
  assert.deepEqual(diff({ a: 1 }, { a: 1 }), {});
});
