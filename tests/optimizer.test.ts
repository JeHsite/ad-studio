/** קמפיין בהודעה אחת: גרסאות בזוויות שונות, ועצירת מודעה חלשה בכפתור */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-opt-"));
delete process.env.DATABASE_URL;
delete process.env.META_ACCESS_TOKEN;

test("create_ad_variants: כמה גרסאות בקריאה אחת, כל אחת נשלחת לבעל העסק", async () => {
  const repo = await import("../lib/db/repo");
  const { makeTools } = await import("../lib/agent/tools");
  const { Outbox } = await import("../lib/channels/outbox");
  const b = await repo.createBusiness({ name: "מאפייה", owner_phones: ["0501111111"], profile: { brand_color: "#7a4a24", forbidden: ["הכי זול"] } });
  const tools = makeTools({ business: b, out: new Outbox(b, "web") });
  const t = tools.find((x) => x.name === "create_ad_variants")!;
  const bad = await t.run({ aspect: "4:5", variants: [{ angle: "מחיר", headline: "הכי זול בעיר", template: "gradient" }, { angle: "תועלת", headline: "טרי מהתנור", template: "card" }] } as never);
  assert.match(String(bad), /מילים אסורות/);
  const r = JSON.parse(String(await t.run({ aspect: "4:5", variants: [
    { angle: "מחיר", headline: "2 ב-40 בשישי", template: "gradient", cta: "להזמנה" },
    { angle: "תועלת", headline: "טרי מהתנור בבוקר", template: "card" },
    { angle: "דחיפות", headline: "רק עד שישי בצהריים", template: "minimal" },
  ] } as never)));
  assert.equal(r.variants.length, 3);
  const imgs = (await repo.recentMessages(b.id)).filter((m) => m.extra.image_asset_id);
  assert.equal(imgs.length, 3);
  assert.match(imgs[2].text, /גרסה 3: דחיפות/);
});

test("כפתור עצירת מודעה מהאופטימייזר עובד גם במצב הדגמה", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = await repo.listBusinesses();
  const c = await repo.saveCampaign({ business_id: b.id, meta_campaign_id: "demo_1", meta_adset_id: null, name: "שישי", objective: "x", status: "active", daily_budget: 50, data: {} });
  await handleMessage(b, { kind: "button", buttonId: `adpause:12345:${c.id}`, title: "⏸️ לעצור את המודעה" }, "web");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /המודעה נעצרה/);
});
