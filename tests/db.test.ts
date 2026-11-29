import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-db-"));
delete process.env.DATABASE_URL;

test("עסק, תיק עסק, הודעות ואישור אטומי", async () => {
  const repo = await import("../lib/db/repo");
  const b = await repo.createBusiness({ name: "Tami Jewelry", owner_phones: ["054-943-1435"] });
  assert.deepEqual(b.owner_phones, ["972549431435"]);
  assert.equal((await repo.findBusinessByPhone("+972 54 943 1435"))?.id, b.id);

  await repo.updateProfile(b.id, { tone: "חם ואישי" });
  await repo.updateProfile(b.id, { area: "כל הארץ" });
  await repo.addNote(b.id, "לא להשתמש במילה 'זול'");
  const after = await repo.getBusiness(b.id);
  assert.equal(after?.profile.tone, "חם ואישי");
  assert.equal(after?.profile.area, "כל הארץ");
  assert.deepEqual(after?.profile.notes, ["לא להשתמש במילה 'זול'"]);

  await repo.addMessage(b.id, "user", "שלום");
  await repo.addMessage(b.id, "assistant", "היי!");
  const msgs = await repo.recentMessages(b.id);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant"]);

  const p = await repo.createPending(b.id, "budget_change", { amount: 80 });
  assert.ok(await repo.transitionPending(p.id, "pending", "approved"));
  assert.equal(await repo.transitionPending(p.id, "pending", "approved"), null, "לחיצה כפולה לא מבצעת פעמיים");

  const astId = await repo.saveAsset(b.id, "photo", "image/png", new Uint8Array([1, 2, 3]), { caption: "x" });
  assert.deepEqual([...(await repo.getAsset(astId))!.data], [1, 2, 3]);

  const t = await repo.createTask(b.id, "לחזור ללידים", new Date(Date.now() - 1000).toISOString());
  assert.equal((await repo.dueReminders()).some((x) => x.id === t.id), true);
});
