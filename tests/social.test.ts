/** פרסום לרשתות: בדיקות לפני אישור, ומצב הדגמה בלי מפתח */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-soc-"));
delete process.env.DATABASE_URL;
delete process.env.ZERNIO_API_KEY;
delete process.env.LATE_API_KEY;
delete process.env.META_ACCESS_TOKEN;

test("בדיקות טיוטה: טיקטוק/יוטיוב רק סרטון, אינסטגרם צריך מדיה, X עד 280", async () => {
  const { draftProblems } = await import("../lib/social");
  assert.deepEqual(draftProblems({ text: "היי", platforms: ["facebook", "linkedin"] }), []);
  assert.match(draftProblems({ text: "היי", platforms: ["tiktok"], image_asset_id: "a" }).join(), /טיקטוק מפרסם רק סרטונים/);
  assert.match(draftProblems({ text: "היי", platforms: ["instagram"] }).join(), /אינסטגרם צריך תמונה או סרטון/);
  assert.deepEqual(draftProblems({ text: "היי", platforms: ["instagram", "tiktok", "youtube"], video_asset_id: "v" }), []);
  assert.match(draftProblems({ text: "x".repeat(300), platforms: ["twitter"] }).join(), /280/);
});

test("בלי מפתח: הסוכן מכין טיוטה, ואחרי אישור הכל במצב הדגמה ולא יוצא באמת", async () => {
  const repo = await import("../lib/db/repo");
  const { makeTools } = await import("../lib/agent/tools");
  const { Outbox } = await import("../lib/channels/outbox");
  const { handleApproval } = await import("../lib/agent/approvals");
  const b = await repo.createBusiness({ name: "מאפייה", owner_phones: ["0501111111"] });
  const tools = makeTools({ business: b, out: new Outbox(b, "web") });
  const draft = tools.find((t) => t.name === "draft_post")!;
  const bad = await draft.run({ text: "חדש!", platforms: ["tiktok"] } as never);
  assert.match(String(bad), /רק סרטונים/);
  const ok = JSON.parse(String(await draft.run({ text: "פוסט לכל הרשתות", platforms: ["linkedin", "facebook"] } as never)));
  assert.equal(ok.status, "waiting_for_owner_approval");
  const buttons = (await repo.recentMessages(b.id)).at(-1)!;
  assert.match(buttons.text, /לינקדאין \+ פייסבוק/);
  await handleApproval(b, "approve", ok.action_id, new Outbox(b, "web"));
  const done = (await repo.recentMessages(b.id)).at(-1)!;
  assert.match(done.text, /מצב הדגמה/);
  assert.equal((await repo.getPending(ok.action_id))!.status, "executed");
});
