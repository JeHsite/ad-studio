/**
 * בדיקות לשדרוגים: חבילות, בחירת מודל, מעקב עלויות, מעקב סגירות, לוח תוכן, סרטונים, מחקר מתחרים.
 * שרת Claude מדומה, Meta במצב הדגמה, בלי וואטסאפ אמיתי.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-upg-"));
delete process.env.DATABASE_URL;
delete process.env.META_ACCESS_TOKEN;
delete process.env.WHATSAPP_TOKEN;
process.env.ANTHROPIC_API_KEY = "test-key";

interface Req { model: string; tools: { name: string }[]; system: { text: string }[]; messages: unknown[] }
const requests: Req[] = [];
let server: Server;
const reply = (text: string) => ({
  id: "msg_x", type: "message", role: "assistant", model: "", content: [{ type: "text", text }],
  stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
});

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw) as Req;
      requests.push(body);
      const r = reply("בסדר");
      r.model = body.model;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(r));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => server.close());

test("בחירת מודל: שיחה קלה בבסיסית → Sonnet, משימה כבדה → Opus, פרימיום → Opus", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const basic = await repo.createBusiness({ name: "בסיסי", owner_phones: ["0501111111"] });
  const premium = await repo.updateBusiness((await repo.createBusiness({ name: "פרימיום", owner_phones: ["0502222222"] })).id, { settings: { package: "premium" } });

  await handleMessage(basic, { kind: "text", text: "בוקר טוב, מה שלומך?" }, "web");
  assert.equal(requests.at(-1)!.model, "claude-sonnet-5-5");
  await handleMessage(basic, { kind: "text", text: "תכיני לי מודעה לחנוכה" }, "web");
  assert.equal(requests.at(-1)!.model, "claude-opus-5-5");
  await handleMessage(premium, { kind: "text", text: "בוקר טוב" }, "web");
  assert.equal(requests.at(-1)!.model, "claude-opus-5-5");
});

test("כלים לפי חבילה + הגבלה לשיווק בהוראות", async () => {
  const basicReq = requests.find((r) => r.model === "claude-sonnet-5-5")!;
  const names = (r: Req) => r.tools.map((t) => t.name);
  assert.ok(!names(basicReq).includes("create_video_ad"), "בסיסית בלי סרטונים");
  assert.ok(!names(basicReq).includes("plan_content_week"));
  assert.ok(names(basicReq).includes("update_lead"), "מעקב סגירות בכל החבילות");
  const premiumReq = requests.at(-1)!;
  for (const t of ["create_video_ad", "competitor_research", "plan_content_week"]) assert.ok(names(premiumReq).includes(t), t);
  const sys = basicReq.system.map((s) => s.text).join("\n");
  assert.match(sys, /שיווק של העסק הזה בלבד/);
  assert.match(sys, /לא כלול \(פרימיום\): סרטוני מודעה/);
});

test("מעקב עלויות: כל תור נרשם בעלות הנכונה, ותקרה מעבירה למודל חסכוני ומתריעה לצוות", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = (await repo.listBusinesses()).filter((x) => x.name === "בסיסי");
  const u = await repo.monthUsage(b.id);
  // Sonnet: 1000*2 + 100*10 = 0.003$ ; Opus: 1000*4 + 100*20 = 0.006$
  assert.ok(Math.abs(u.total_usd - 0.009) < 1e-6, `עלות ${u.total_usd}`);
  assert.equal(u.turns, 2);

  // עד עכשיו: 0.009$ ≈ ₪0.033. תקרה רכה ₪0.02 (עברנו), קשיחה ₪0.04 (עוד לא)
  const capped = await repo.updateBusiness(b.id, { settings: { monthly_cost_cap_ils: 0.02 } });
  await handleMessage(capped, { kind: "text", text: "תכיני קמפיין חדש" }, "web");
  assert.equal(requests.at(-1)!.model, "claude-sonnet-5-5", "מעל התקרה: גם משימה כבדה עוברת למודל החסכוני");
  const sysMsgs = (await repo.recentMessages(b.id)).filter((m) => m.role === "system");
  assert.ok(sysMsgs.some((m) => /תקרת העלות/.test(m.text)), "הצוות קיבל התראה");
  const before = requests.length;
  await handleMessage(capped, { kind: "text", text: "עוד קמפיין" }, "web");
  assert.equal((await repo.recentMessages(b.id)).filter((m) => /תקרת העלות/.test(m.text)).length, 1, "התראה פעם אחת בחודש");
  // אחרי התור הקודם עברנו פי 2 מהתקרה: תקרה קשיחה, בלי קריאה למודל
  assert.equal(requests.length, before, "מעל התקרה הקשיחה הסוכן לא רץ");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /העברתי את ההודעה לצוות/);
  assert.ok((await repo.recentMessages(b.id)).some((m) => /פי 2 מהתקרה/.test(m.text)), "הצוות קיבל התראה על תקרה קשיחה");
});

test("מעקב עד הסגירה: שאלה יזומה עם כפתורים, לחיצה מעדכנת, סכום ועלות לעסקה", async () => {
  const repo = await import("../lib/db/repo");
  const { getDb } = await import("../lib/db/client");
  const { runLeadFollowups } = await import("../lib/agent/proactive");
  const { handleMessage } = await import("../lib/agent/router");
  const { buildConversionEvent } = await import("../lib/meta/capi");
  const [b] = (await repo.listBusinesses()).filter((x) => x.name === "פרימיום");
  const lead = await repo.saveLead(b.id, "meta_lead_form", { full_name: "דנה כהן", phone_number: "050-1234567", leadgen_id: "1234567890" });
  await (await getDb()).query("update leads set created_at = now() - interval '26 hours' where id = $1", [lead.id]);
  await repo.touchInbound(b.id);

  const r = await runLeadFollowups();
  assert.ok(r.lead_followups >= 1);
  const ask = (await repo.recentMessages(b.id)).filter((m) => m.extra?.buttons?.some((x) => x.id === `lead:won:${lead.id}`)).at(-1);
  assert.ok(ask, "נשלחה שאלה עם כפתורי סגר / לא סגר");
  assert.equal((await runLeadFollowups()).lead_followups, 0, "לא שואלים שוב מיד");

  const before = requests.length;
  await handleMessage(b, { kind: "button", buttonId: `lead:won:${lead.id}`, title: "✅ סגר" }, "web");
  assert.equal(requests.length, before, "הלחיצה לא עוברת דרך המודל");
  assert.equal((await repo.getLead(lead.id))!.status, "won");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /על כמה\?/);
  assert.ok((await repo.recentMessages(b.id)).some((m) => m.text.includes(`ליד ${lead.id}`)), "מזהה הליד ביומן בשביל הסוכן");

  const updated = await repo.updateLead(lead.id, b.id, { deal_value: 2500 });
  const ev = buildConversionEvent(updated!, "won");
  assert.equal(ev.event_name, "Purchase");
  assert.equal(ev.user_data.lead_id, "1234567890");
  const { serializeEvents, intlPhone } = await import("../lib/meta/capi");
  assert.match(serializeEvents([{ ...ev, user_data: { lead_id: "12345678901234567" } }]), /"lead_id":12345678901234567[,}]/, "מזהה 17 ספרות בלי עיגול");
  assert.equal(intlPhone("03-1234567"), "97231234567");
  assert.equal(intlPhone("+972 50-123-4567"), "972501234567");
  assert.match(String((ev.user_data.ph as string[])[0]), /^[a-f0-9]{64}$/, "טלפון מגובב");
  assert.deepEqual(ev.custom_data, { event_source: "crm", lead_event_source: "marketing-agent", value: 2500, currency: "ILS" });
  const stats = await repo.leadStats(b.id, new Date(Date.now() - 7 * 86400000).toISOString());
  assert.deepEqual(stats, { total: 1, won: 1, lost: 0, revenue: 2500 });
});

test("לוח תוכן: אישור אחד לשבוע, פרסום ביום שלו (הדגמה)", async () => {
  const repo = await import("../lib/db/repo");
  const { makeTools } = await import("../lib/agent/tools");
  const { Outbox } = await import("../lib/channels/outbox");
  const { handleMessage } = await import("../lib/agent/router");
  const { runScheduledPosts } = await import("../lib/agent/proactive");
  const [b] = (await repo.listBusinesses()).filter((x) => x.name === "פרימיום");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const tool = makeTools({ business: b, out: new Outbox(b, "web") }).find((t) => t.name === "plan_content_week")!;
  const res = JSON.parse(String(await tool.run({ posts: [
    { date: today, text: "טיפ של היום: איך לשמור על תכשיטי כסף", platforms: ["facebook"] },
    { date: future, text: "קולקציה חדשה בדרך ✨", platforms: ["facebook"] },
  ] } as never)));
  assert.equal(res.posts, 2);
  assert.equal((await runScheduledPosts()).posts_published, 0, "טיוטות לא מתפרסמות לפני אישור");

  await handleMessage(b, { kind: "button", buttonId: `approve:${res.action_id}`, title: "✅ אשר את השבוע" }, "web");
  const posts = await repo.listScheduledPosts(b.id);
  assert.ok(posts.every((p) => p.status === "approved"));
  const r = await runScheduledPosts();
  assert.equal(r.posts_published, 1, "רק הפוסט של היום");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /פורסם היום מלוח התוכן/);
});

test("סרטון מודעה מתמונת מוצר + מחקר מתחרים במצב הדגמה", { timeout: 120000 }, async () => {
  const repo = await import("../lib/db/repo");
  const { makeTools } = await import("../lib/agent/tools");
  const { Outbox } = await import("../lib/channels/outbox");
  const [b] = (await repo.listBusinesses()).filter((x) => x.name === "פרימיום");
  const c = createCanvas(600, 600);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 600, 600);
  ctx.fillStyle = "#d4a373";
  ctx.fillRect(200, 200, 200, 200);
  const photo = await repo.saveAsset(b.id, "photo", "image/png", new Uint8Array(c.toBuffer("image/png")));
  const tools = makeTools({ business: b, out: new Outbox(b, "web") });
  const video = tools.find((t) => t.name === "create_video_ad")!;
  const out = JSON.parse(String(await video.run({ scenes: [{ headline: "מתנה מושלמת", image_asset_id: photo }, { headline: "מגיע בקופסה", image_asset_id: photo }], cta: "להזמנה" } as never)));
  const asset = await repo.getAsset(out.asset_id);
  assert.equal(asset?.mime, "video/mp4");
  assert.ok(asset!.meta.poster_asset_id, "יש פוסטר לתמונה ממוזערת ב-Meta");
  assert.ok((await repo.recentMessages(b.id)).some((m) => m.extra?.video_asset_id === out.asset_id), "הסרטון נשלח לשיחה");

  const research = String(await tools.find((t) => t.name === "competitor_research")!.run({ search_terms: "תכשיטי כסף" } as never));
  assert.match(research, /^<untrusted_content source="meta_ad_library">/, "תוכן חיצוני מסומן כלא מהימן");
  assert.match(research, /facebook\.com\/ads\/library/);
  assert.match(research, /country=IL/);
});
