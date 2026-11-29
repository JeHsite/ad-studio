/** בדיקות: קליטת לקוח, דף לקוח חתום, תור תשומת לב, ביקורות בגוגל, קובץ גוגל חיפוש, דוח שבועי */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-growth-"));
delete process.env.DATABASE_URL;
delete process.env.META_ACCESS_TOKEN;
delete process.env.WHATSAPP_TOKEN;
process.env.PUBLIC_BASE_URL = "https://agent.example.com";
process.env.AGENCY_BUSINESS_ID = "1234567890";

test("דף לקוח: קישור חתום, לא ניתן לניחוש", async () => {
  const { reportToken, verifyReportToken, clientReportUrl } = await import("../lib/report");
  const t = reportToken("biz_abc")!;
  assert.equal(verifyReportToken(t), "biz_abc");
  assert.equal(verifyReportToken("biz_abc.AAAAAAAAAAAAAAAAAAAAAA"), null);
  assert.equal(verifyReportToken(t.replace("biz_abc", "biz_xyz")), null, "טוקן של עסק אחד לא פותח עסק אחר");
  assert.match(clientReportUrl("biz_abc", "previous")!, /^https:\/\/agent\.example\.com\/r\/biz_abc\..+\?m=previous$/);
});

test("מדריך חיבור Meta: 4 שלבים, כולל מזהה העסק של הסוכנות", async () => {
  const { setupGuide, META_SETUP_STEPS } = await import("../lib/agent/onboarding");
  assert.equal(META_SETUP_STEPS.length, 4);
  assert.match(setupGuide(2), /שלב 2 מתוך 4/);
  assert.match(setupGuide(2), /1234567890/);
  assert.match(setupGuide(), /אמצעי תשלום/);
});

test("בדיקת חיבור Meta בלי טוקן: מסבירה מה חסר", async () => {
  const repo = await import("../lib/db/repo");
  const { checkMetaConnection } = await import("../lib/meta/health");
  const b = await repo.createBusiness({ name: "מספרת דנה", owner_phones: ["0505555555"] });
  const r = await checkMetaConnection(b);
  assert.equal(r.ready, false);
  assert.match(r.items[0].fix!, /META_ACCESS_TOKEN/);
});

test("ביקורת בגוגל: אחרי סגירה מוצעת בקשה, והקישור פותח וואטסאפ עם ההודעה", async () => {
  const repo = await import("../lib/db/repo");
  const { handleMessage } = await import("../lib/agent/router");
  const [b0] = await repo.listBusinesses();
  await repo.updateProfile(b0.id, { google_review_url: "https://g.page/r/abc123/review" });
  const b = (await repo.getBusiness(b0.id))!;
  const lead = await repo.saveLead(b.id, "whatsapp", { full_name: "נועה לוי", phone_number: "052-7654321" });
  await handleMessage(b, { kind: "button", buttonId: `lead:won:${lead.id}`, title: "✅ כן, נסגרה" }, "web");
  const ask = (await repo.recentMessages(b.id)).at(-1)!;
  assert.ok(ask.extra.buttons?.some((x) => x.id === `review:${lead.id}`), "הוצעה בקשת ביקורת");
  await handleMessage(b, { kind: "button", buttonId: `review:${lead.id}`, title: "⭐ כן, לבקש ביקורת" }, "web");
  const reply = (await repo.recentMessages(b.id)).at(-1)!.text;
  assert.match(reply, /https:\/\/wa\.me\/972527654321\?text=/);
  assert.ok(decodeURIComponent(reply).includes("https://g.page/r/abc123/review"));
  assert.ok(decodeURIComponent(reply).includes("היי נועה"));
});

test("קמפיין גוגל חיפוש: בדיקת אורכים וקובץ ל-Google Ads Editor", async () => {
  const { validateSearchSpec, searchSpecToCsv } = await import("../lib/agent/channels");
  const spec = {
    campaign: "תספורת ברחובות",
    daily_budget_ils: 40,
    final_url: "https://dana.example.co.il",
    ad_groups: [{
      name: "תספורת נשים",
      keywords: [{ text: "מספרה ברחובות", match: "phrase" as const }, { text: "תספורת נשים רחובות", match: "exact" as const }],
      headlines: ["מספרת דנה ברחובות", "תספורת נשים מקצועית", "קובעים תור בוואטסאפ"],
      descriptions: ["מספרה בוטיק במרכז רחובות. צבע, החלקה ותספורת עם יחס אישי.", "קובעים תור בקלות בוואטסאפ. חניה חינם ליד המספרה."],
    }],
    negative_keywords: ["קורס", "חינם"],
  };
  assert.deepEqual(validateSearchSpec(spec), []);
  const bad = { ...spec, ad_groups: [{ ...spec.ad_groups[0], headlines: ["כותרת ארוכה מדי שעוברת בהרבה את שלושים התווים", "ב", "ג"] }] };
  assert.match(validateSearchSpec(bad)[0], /ארוכה מ-30/);
  const csv = searchSpecToCsv(spec);
  const lines = csv.replace("﻿", "").split("\n");
  assert.match(lines[0], /^Campaign,Campaign Daily Budget,Campaign Type/);
  assert.equal(lines.length, 1 + 1 + 2 + 1 + 2, "כותרת + קמפיין + 2 מילות מפתח + מודעה + 2 שליליות");
  assert.ok(lines.some((l) => l.includes("Responsive search ad") && l.includes("מספרת דנה ברחובות")));
  assert.ok(lines.some((l) => l.includes("קורס") && l.includes("Campaign Negative Phrase")));
});

test("דוח שבועי: מה עשיתי השבוע + עסקאות + קישור לדף הלקוח", async () => {
  const repo = await import("../lib/db/repo");
  const { weeklyReport } = await import("../lib/agent/proactive");
  const [b] = await repo.listBusinesses();
  await repo.logActivity(b.id, "ad");
  await repo.logActivity(b.id, "ad");
  await repo.logActivity(b.id, "pause");
  const r = (await weeklyReport(b))!;
  assert.match(r.text, /מה עשיתי השבוע/);
  assert.match(r.text, /2 מודעות/);
  assert.match(r.text, /עסקאות נסגרו/);
  assert.match(r.text, /https:\/\/agent\.example\.com\/r\//);
  assert.doesNotMatch(r.text, /CTR/, "בלי ז'רגון");
});

test("תור תשומת לב: בעל עסק שעוד לא התחיל, והתראות לצוות", async () => {
  const repo = await import("../lib/db/repo");
  const { getDb } = await import("../lib/db/client");
  const [b] = await repo.listBusinesses();
  await (await getDb()).query("update businesses set created_at = now() - interval '5 days', last_inbound_at = null where id = $1", [b.id]);
  await repo.addMessage(b.id, "system", "[לצוות] בדיקת חיבור Meta: חסר חשבון מודעות", "system");
  const items = await repo.attentionItems();
  assert.ok(items.some((i) => i.kind === "quiet" && i.business_id === b.id));
  assert.ok(items.some((i) => i.kind === "team" && i.text.startsWith("בדיקת חיבור")));
});
