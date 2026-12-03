/**
 * JSON במסד: עדכוני profile/settings מתמזגים (ולא מצטברים כרשימה), וגם נתונים שנפגמו נקראים נכון.
 * הבדיקה מול Postgres אמיתי (postgres.js) רצה רק כש-TEST_DATABASE_URL מוגדר.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonObject } from "../lib/db/repo";

test("jsonObject: טקסט JSON, רשימת עדכונים שהצטברה ואובייקט רגיל", () => {
  assert.deepEqual(jsonObject({ a: 1 }), { a: 1 });
  assert.deepEqual(jsonObject('{"a":1}'), { a: 1 });
  assert.deepEqual(jsonObject([{ a: 1, b: 1 }, '{"b":2}', '{"c":3}']), { a: 1, b: 2, c: 3 });
  assert.deepEqual(jsonObject(null), {});
  assert.deepEqual(jsonObject("not json"), {});
});

const target = process.env.TEST_DATABASE_URL;
test("Postgres: עדכוני פרופיל והגדרות מתמזגים", { skip: !target && "TEST_DATABASE_URL לא מוגדר" }, async () => {
  process.env.DATABASE_URL = target;
  const repo = await import("../lib/db/repo");
  const b = await repo.createBusiness({ name: "בדיקת JSON", owner_phones: [], profile: { tone: "חם" } });
  await repo.updateProfile(b.id, { area: "חיפה" });
  await repo.updateProfile(b.id, { logo_placement: { show: true, pos: "br", size: 20, plate: false } });
  await repo.updateBusiness(b.id, { settings: { weekly_report: true } });
  await repo.updateBusiness(b.id, { settings: { max_daily_budget: 50 } });
  const { getDb } = await import("../lib/db/client");
  const [raw] = await (await getDb()).query<{ p: string; s: string }>("select jsonb_typeof(profile) as p, jsonb_typeof(settings) as s from businesses where id = $1", [b.id]);
  assert.deepEqual(raw, { p: "object", s: "object" }, "נשמר כאובייקט במסד");
  const got = (await repo.getBusiness(b.id))!;
  assert.equal(got.profile.tone, "חם");
  assert.equal(got.profile.area, "חיפה");
  assert.equal(got.profile.logo_placement?.pos, "br");
  assert.equal(got.settings.weekly_report, true);
  assert.equal(got.settings.max_daily_budget, 50);
  await (await getDb()).query("delete from businesses where id = $1", [b.id]);
  setTimeout(() => process.exit(0), 50).unref();
});
