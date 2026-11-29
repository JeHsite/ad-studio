/** בדיקות לשכבת האמינות: נעילה בין שרתים, תפיסה אטומית, כשלים שלא נבלעים, תזכורות מיידיות */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-rel-"));
delete process.env.DATABASE_URL;
delete process.env.META_ACCESS_TOKEN;
delete process.env.WHATSAPP_TOKEN;

test("נעילה ב-DB: רק מחזיק אחד, נעילה שפגה נלקחת", async () => {
  const repo = await import("../lib/db/repo");
  const b = await repo.createBusiness({ name: "נעילה", owner_phones: ["0504444444"] });
  assert.equal(await repo.tryLock(b.id, "A", 60), true);
  assert.equal(await repo.tryLock(b.id, "B", 60), false, "שרת שני מחכה");
  await repo.unlock(b.id, "B");
  assert.equal(await repo.tryLock(b.id, "B", 60), false, "רק המחזיק משחרר");
  await repo.unlock(b.id, "A");
  assert.equal(await repo.tryLock(b.id, "B", 1), true);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(await repo.tryLock(b.id, "C", 60), true, "נעילה שפגה (שרת שנפל) נלקחת");
});

test("תזכורת נתפסת אטומית: קרון כפול לא שולח פעמיים", async () => {
  const repo = await import("../lib/db/repo");
  const [b] = await repo.listBusinesses();
  const t = await repo.createTask(b.id, "לבדוק לידים", new Date(Date.now() - 1000).toISOString());
  const [x, y] = await Promise.all([repo.claimTask(t.id), repo.claimTask(t.id)]);
  assert.equal([x, y].filter(Boolean).length, 1);
  await repo.finishTask(t.id, false);
  assert.equal((await repo.listTasks(b.id, "open")).some((z) => z.id === t.id), true, "כשל: חוזרת לניסיון נוסף");
  for (let i = 0; i < 3; i++) {
    await repo.claimTask(t.id);
    await repo.finishTask(t.id, false);
  }
  assert.equal((await repo.listTasks(b.id, "all")).find((z) => z.id === t.id)!.status, "failed", "אחרי 3 ניסיונות: נכשלה");
});

test("פוסט מתוזמן נתפס פעם אחת", async () => {
  const repo = await import("../lib/db/repo");
  const [b] = await repo.listBusinesses();
  const p = await repo.createScheduledPost(b.id, { scheduled_for: "2026-01-01", text: "x", platforms: ["facebook"] });
  await repo.setScheduledPostsStatus(b.id, [p.id], "draft", "approved");
  const [x, y] = await Promise.all([repo.claimPost(p.id), repo.claimPost(p.id)]);
  assert.equal([x, y].filter(Boolean).length, 1);
});

test("תזכורת שהגיע זמנה נשלחת מיד אחרי הודעה של בעל העסק, ולא מחכה לקרון", async () => {
  process.env.ANTHROPIC_API_KEY = "x";
  process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9"; // אין שרת: תור הסוכן נכשל, והתזכורת עדיין יוצאת
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = await repo.listBusinesses();
  await repo.createTask(b.id, "להתקשר לספק", new Date(Date.now() - 1000).toISOString());
  await handleMessage(b, { kind: "text", text: "היי" }, "web");
  const msgs = await repo.recentMessages(b.id);
  assert.ok(msgs.some((m) => m.text.includes("משהו השתבש")), "כשל בתור מקבל תשובה ולא שקט");
  assert.ok(msgs.some((m) => m.text === "⏰ תזכורת: להתקשר לספק"));
  assert.ok(msgs.some((m) => m.role === "system" && m.text.includes("תקלה בתור")), "הצוות קיבל התראה");
});

test("כפתור 'עצור עכשיו' מההתראה עוצר בקוד", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = await repo.listBusinesses();
  const c = await repo.saveCampaign({ business_id: b.id, meta_campaign_id: "demo_c", meta_adset_id: null, name: "חנוכה", objective: "whatsapp", status: "active", daily_budget: 80, data: {} });
  await handleMessage(b, { kind: "button", buttonId: `pause:${c.id}`, title: "⏸️ עצור עכשיו" }, "web");
  assert.equal((await repo.getCampaign(c.id))!.status, "paused");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /נעצר/);
  const work = await repo.workSummary(b.id, new Date(Date.now() - 3600000).toISOString());
  assert.equal(work.paused, 1, "נרשם ביומן הפעילות לדוח השבועי");
});

test("מדיניות שמירה: לידים ישנים נמחקים, חדשים נשארים", async () => {
  const repo = await import("../lib/db/repo");
  const { getDb } = await import("../lib/db/client");
  const b = await repo.createBusiness({ name: "בדיקת שמירה", owner_phones: ["0507777777"] });
  const old = await repo.saveLead(b.id, "meta", { full_name: "ישן" });
  const fresh = await repo.saveLead(b.id, "meta", { full_name: "חדש" });
  await (await getDb()).query("update leads set created_at = now() - interval '800 days' where id = $1", [old.id]);
  assert.equal(await repo.purgeOldLeads(730), 1);
  const left = await (await getDb()).query<{ id: string }>("select id from leads where business_id = $1", [b.id]);
  assert.deepEqual(left.map((l) => l.id), [fresh.id]);
});
