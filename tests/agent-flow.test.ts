/**
 * בדיקות קצה לקצה בלי מפתחות אמיתיים:
 *  - שרת מדומה שמחקה את Claude API ומבקש מהסוכן להפעיל כלים
 *  - Meta במצב הדגמה, וואטסאפ לא מוגדר (הכל עובר דרך הסימולטור)
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHmac } from "node:crypto";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-flow-"));
delete process.env.DATABASE_URL;
delete process.env.META_ACCESS_TOKEN;
delete process.env.WHATSAPP_TOKEN;
process.env.ANTHROPIC_API_KEY = "test-key";
process.env.AGENT_NAME = "נוגה";

// ---------- שרת Claude מדומה ----------
type Script = (body: { messages: { role: string; content: unknown }[]; tools: { name: string }[] }) => object;
let script: Script[] = [];
const requests: { messages: { role: string; content: unknown }[]; tools: { name: string }[]; system: unknown }[] = [];
let server: Server;

const reply = (content: object[], stop_reason: string) => ({
  id: `msg_${Math.random().toString(36).slice(2)}`,
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      requests.push(body);
      const step = script.shift();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(step ? step(body) : reply([{ type: "text", text: "סיימתי" }], "end_turn")));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
});
after(() => server.close());

test("תור סוכן: כלי יצירת מודעה רץ, המודעה נשמרת ונשלחת, והתשובה הסופית נכנסת לשיחה", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const b = await repo.createBusiness({ name: "Tami Jewelry", owner_phones: ["0549431435"], profile: { brand_color: "#1f3a33", forbidden: ["זול"] } });

  script = [
    (body) => {
      assert.ok(body.tools.some((t) => t.name === "create_ad_image"), "הכלים נשלחו למודל");
      assert.ok(body.tools.some((t) => t.name === "draft_campaign"));
      return reply(
        [{ type: "tool_use", id: "toolu_1", name: "create_ad_image", input: { headline: "התכשיט שלא תרצי להוריד", subline: "כסף 925", cta: "לקולקציה", aspect: "4:5", template: "card" } }],
        "tool_use",
      );
    },
    (body) => {
      const last = body.messages.at(-1)!;
      const result = JSON.stringify(last.content);
      assert.match(result, /asset_id/, "תוצאת הכלי חזרה למודל");
      return reply([{ type: "text", text: "הנה מודעה ראשונה! רוצה עוד גרסה?" }], "end_turn");
    },
  ];
  await handleMessage(b, { kind: "text", text: "תכין לי מודעה" }, "web");

  const msgs = await repo.recentMessages(b.id);
  assert.equal(msgs[0].role, "user");
  const ad = msgs.find((m) => m.extra?.image_asset_id);
  assert.ok(ad, "המודעה נשלחה לשיחה");
  const asset = await repo.getAsset(ad!.extra.image_asset_id!);
  assert.equal(asset?.mime, "image/png");
  assert.equal(msgs.at(-1)!.text, "הנה מודעה ראשונה! רוצה עוד גרסה?");

  // הבקשה הראשונה כללה את תיק העסק ואת ההוראות עם מטמון
  const sys = JSON.stringify(requests[0].system);
  assert.match(sys, /Tami Jewelry/);
  assert.match(sys, /ephemeral/);
});

test("מילים אסורות חוסמות מודעה", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = await repo.listBusinesses();
  let toolResult = "";
  script = [
    () => reply([{ type: "tool_use", id: "toolu_2", name: "create_ad_image", input: { headline: "הכי זול בארץ", aspect: "1:1", template: "gradient" } }], "tool_use"),
    (body) => {
      toolResult = JSON.stringify(body.messages.at(-1)!.content);
      return reply([{ type: "text", text: "אשנה את הניסוח" }], "end_turn");
    },
  ];
  await handleMessage(b, { kind: "text", text: "מודעה שאומרת שאנחנו הכי זולים" }, "web");
  assert.match(toolResult, /מילים אסורות/);
});

test("קמפיין: טיוטה עם כפתורים, אישור מפעיל פעם אחת בלבד (מצב הדגמה)", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b] = await repo.listBusinesses();
  const adId = (await repo.listAssets(b.id, "ad"))[0].id;

  script = [
    () =>
      reply(
        [
          {
            type: "tool_use",
            id: "toolu_3",
            name: "draft_campaign",
            input: {
              name: "מתנות לחנוכה",
              destination: "whatsapp",
              daily_budget_ils: 80,
              age_min: 25,
              age_max: 55,
              primary_text: "מחפשים מתנה? 🎁",
              headline: "מתנה שמגיעה בקופסה",
              cta: "WHATSAPP_MESSAGE",
              image_asset_ids: [adId],
            },
          },
        ],
        "tool_use",
      ),
    () => reply([{ type: "text", text: "הקמפיין מחכה לאישור שלך בכפתור למעלה 👆" }], "end_turn"),
  ];
  await handleMessage(b, { kind: "text", text: "בוא נריץ קמפיין למתנות" }, "web");

  const withButtons = (await repo.recentMessages(b.id)).filter((m) => m.extra?.buttons?.length).at(-1)!;
  assert.ok(withButtons, "נשלחה הודעה עם כפתורי אישור");
  const approve = withButtons.extra.buttons!.find((x) => x.id.startsWith("approve:"))!;
  assert.equal((await repo.listCampaigns(b.id)).length, 0, "לפני אישור לא נוצר קמפיין");

  const before = requests.length;
  await handleMessage(b, { kind: "button", buttonId: approve.id, title: approve.title }, "web");
  assert.equal(requests.length, before, "לחיצה על אישור לא עוברת דרך המודל");
  const campaigns = await repo.listCampaigns(b.id);
  assert.equal(campaigns.length, 1);
  assert.equal(campaigns[0].status, "demo");
  assert.equal(campaigns[0].daily_budget, 80);

  await handleMessage(b, { kind: "button", buttonId: approve.id, title: approve.title }, "web");
  assert.equal((await repo.listCampaigns(b.id)).length, 1, "לחיצה כפולה לא יוצרת קמפיין שני");
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /כבר טופלה/);
});

test("תקרת תקציב נאכפת בכלי", async () => {
  const repo = await import("../lib/db/repo");
  const { makeTools } = await import("../lib/agent/tools");
  const { Outbox } = await import("../lib/channels/outbox");
  const [b0] = await repo.listBusinesses();
  const b = await repo.updateBusiness(b0.id, { settings: { max_daily_budget: 50 } });
  const tool = makeTools({ business: b, out: new Outbox(b, "web") }).find((t) => t.name === "draft_campaign")!;
  const res = await tool.run({
    name: "x", destination: "whatsapp", daily_budget_ils: 200, age_min: 20, age_max: 50,
    primary_text: "x", headline: "x", cta: "LEARN_MORE", image_asset_ids: ["ast_x"],
  } as never);
  assert.match(String(res), /חורג מהתקרה/);
});

test("webhook של וואטסאפ: חתימה ופענוח הודעות", async () => {
  process.env.META_APP_SECRET = "s3cret";
  const wa = await import("../lib/channels/whatsapp");
  const body = JSON.stringify({
    entry: [{ changes: [{ value: {
      contacts: [{ wa_id: "972549431435", profile: { name: "מירב" } }],
      messages: [
        { id: "wamid.1", from: "972549431435", type: "text", text: { body: "היי" } },
        { id: "wamid.2", from: "972549431435", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "approve:act_x1", title: "אשר" } } },
        { id: "wamid.3", from: "972549431435", type: "audio", audio: { id: "media1", mime_type: "audio/ogg; codecs=opus" } },
      ],
      statuses: [{ id: "wamid.0", status: "read" }],
    } }] }],
  });
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(wa.verifySignature(body, sig), true);
  assert.equal(wa.verifySignature(body, "sha256=" + "0".repeat(64)), false);
  assert.equal(wa.verifySignature(body + " ", sig), false);
  const parsed = wa.parseWebhook(JSON.parse(body));
  assert.deepEqual(parsed.map((p) => p.kind), ["text", "button", "audio"]);
  assert.equal(parsed[0].name, "מירב");
  const { parseApprovalButton } = await import("../lib/agent/approvals");
  assert.deepEqual(parseApprovalButton("approve:act_x1"), { verb: "approve", actionId: "act_x1" });
  assert.equal(parseApprovalButton("approve:../../x"), null);
});

test("פיצול הודעות ארוכות לוואטסאפ", async () => {
  const { splitForWhatsApp } = await import("../lib/channels/whatsapp");
  const long = Array.from({ length: 50 }, (_, i) => `פסקה ${i} `.repeat(20)).join("\n\n");
  const parts = splitForWhatsApp(long);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 4000));
});

test("קישור חתום לקובץ: תקין, מזויף, פג תוקף", async () => {
  const { signAsset, verifyAssetSig } = await import("../lib/files");
  const u = new URL(signAsset("ast_abc"));
  assert.equal(verifyAssetSig("ast_abc", u.searchParams.get("exp"), u.searchParams.get("sig")), true);
  assert.equal(verifyAssetSig("ast_other", u.searchParams.get("exp"), u.searchParams.get("sig")), false);
  assert.equal(verifyAssetSig("ast_abc", "1000", u.searchParams.get("sig")), false);
});

test("תזכורות: מתוזמנות, נשלחות פעם אחת", async () => {
  const repo = await import("../lib/db/repo");
  const { runReminders } = await import("../lib/agent/proactive");
  const [b] = await repo.listBusinesses();
  await repo.createTask(b.id, "לחזור ללידים", new Date(Date.now() - 60000).toISOString());
  await repo.createTask(b.id, "עתידית", new Date(Date.now() + 3600000).toISOString());
  assert.equal((await runReminders()).reminders_sent, 1);
  assert.equal((await runReminders()).reminders_sent, 0);
  assert.match((await repo.recentMessages(b.id)).at(-1)!.text, /תזכורת: לחזור ללידים/);
});

test("עורך וידאו דרך הסוכן: create_video מתכנן (Claude), מרנדר, עובר מבקר, נשלח עם כפתורים; ואז edit_video", async () => {
  const repo = await import("../lib/db/repo");
  const vrepo = await import("../lib/db/video-repo");
  const { handleMessage } = await import("../lib/agent/router");
  const b = await repo.createBusiness({ name: "פרחי הגן", owner_phones: ["0521112233"], profile: { brand_color: "#2b6e3f", what_we_sell: "זרי פרחים" } });
  const { createCanvas } = await import("@napi-rs/canvas");
  const c = createCanvas(600, 800);
  const g = c.getContext("2d");
  g.fillStyle = "#e0628a";
  g.fillRect(0, 0, 600, 800);
  const img = await repo.saveAsset(b.id, "upload", "image/png", new Uint8Array(await c.encode("png")), { caption: "זר ורדים" });

  const plan = {
    title: "זר לחג",
    scenes: [
      { kind: "title", asset_id: null, trim_start: null, seconds: 2, text: "הזר שיגרום לה לחייך", text_pos: "center", text_style: "bold", voice: "", motion: "none", transition: "fade", ai_prompt: "", cta: "" },
      { kind: "image", asset_id: img, trim_start: null, seconds: 2.5, text: "ורדים טריים מהבוקר", text_pos: "bottom", text_style: "label", voice: "", motion: "zoom_in", transition: "fade", ai_prompt: "", cta: "" },
      { kind: "image", asset_id: "ast_not_mine", trim_start: null, seconds: 2, text: "", text_pos: "bottom", text_style: "label", voice: "", motion: "pan", transition: "cut", ai_prompt: "", cta: "" },
      { kind: "end", asset_id: null, trim_start: null, seconds: 2.5, text: "פרחי הגן", text_pos: "center", text_style: "bold", voice: "", motion: "none", transition: "cut", ai_prompt: "", cta: "להזמנה בוואטסאפ" },
    ],
    music_mood: "happy",
    alt_hooks: ["מה מביאים לארוחת חג?", "3 שניות לזר מושלם"],
  };
  script = [
    () => reply([{ type: "tool_use", id: "toolu_v1", name: "create_video", input: { idea: "זר לחג", format: "product", aspect: "9:16", music: false } }], "tool_use"),
    // המתכנן
    () => reply([{ type: "text", text: JSON.stringify(plan) }], "end_turn"),
    // המבקר: ציון נמוך עם תיקון בטוח אחד ותיקון אסור אחד
    (body) => {
      const content = body.messages[0].content as { type: string }[];
      assert.equal(content.filter((x) => x.type === "image").length, 3, "המבקר רואה 3 פריימים");
      return reply([{ type: "text", text: '{"score": 60, "notes": ["הפתיח ארוך"], "ops": [{"op":"set_text","scene":1,"text":"הזר שהיא תזכור"},{"op":"remove","scene":2}]}' }], "end_turn");
    },
    (body) => {
      const result = JSON.stringify(body.messages.at(-1)!.content);
      assert.match(result, /project_id/);
      assert.match(result, /status.{1,8}ready/);
      return reply([{ type: "text", text: "הסרטון אצלך 🎬" }], "end_turn");
    },
  ];
  await handleMessage(b, { kind: "text", text: "תעשי לי סרטון לחג" }, "web");
  const [p] = await vrepo.listVideoProjects(b.id);
  assert.equal(p.status, "ready");
  assert.equal(p.spec.scenes[0].text, "הזר שהיא תזכור", "התיקון של המבקר הוחל");
  assert.equal(p.spec.scenes.length, 3, "סצנה עם קובץ של עסק אחר נשמטה, ומחיקה של המבקר לא בוצעה");
  assert.equal((p.qa as { critic?: { applied: string[] } }).critic?.applied.length, 1);
  assert.ok(p.history.length >= 1, "אפשר לבטל את התיקון של המבקר");
  const msgs = await repo.recentMessages(b.id);
  assert.ok(msgs.some((m) => m.extra.video_asset_id === p.output_asset_id), "הסרטון נשלח");
  const withButtons = msgs.find((m) => m.extra.buttons?.some((x) => x.id === `vid:ok:${p.id}`));
  assert.ok(withButtons, "כפתורי אישור");
  assert.match(withButtons!.text, /תיקנתי לבד|שיפרתי/);

  // כפתור "לשנות" עובר לסוכן עם ההקשר, והסוכן עורך
  script = [
    (body) => {
      assert.match(JSON.stringify(body.messages), new RegExp(`רוצה לשנות את הסרטון ${p.id}`));
      return reply([{ type: "tool_use", id: "toolu_v2", name: "edit_video", input: { project_id: p.id, ops: [{ op: "set_cta", text: "הזמינו עכשיו" }, { op: "speed_up", factor: 1.2 }] } }], "tool_use");
    },
    (body) => {
      assert.match(JSON.stringify(body.messages.at(-1)!.content), /changes/);
      return reply([{ type: "text", text: "עדכנתי ✓" }], "end_turn");
    },
  ];
  await handleMessage(b, { kind: "button", buttonId: `vid:edit:${p.id}`, title: "✏️ לשנות משהו" }, "web");
  const p2 = (await vrepo.getVideoProject(p.id))!;
  assert.equal(p2.spec.scenes.at(-1)!.cta, "הזמינו עכשיו");
  assert.equal(p2.status, "ready");
  assert.notEqual(p2.output_asset_id, p.output_asset_id, "רונדר מחדש");
  assert.equal((await repo.getBusiness(b.id))!.profile.video_prefs?.counts?.["pace:faster"], 1, "נספר לטובת למידה");

  // אישור בכפתור: בקוד, בלי המודל
  script = [];
  await handleMessage(b, { kind: "button", buttonId: `vid:ok:${p.id}`, title: "✅ מאשר/ת" }, "web");
  assert.equal((await vrepo.getVideoProject(p.id))!.status, "approved");
});
