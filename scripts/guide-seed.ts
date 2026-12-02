/**
 * נתוני הדגמה לצילומי מדריך השימוש: מאפייה בדיונית עם שיחה, מודעה, קמפיינים, לידים, אישורים, תוכן וסרטון.
 * מריצים על מסד מקומי ריק בלבד:  PGLITE_DIR=/tmp/guide-db npx tsx scripts/guide-seed.ts <תיקיית-תמונות>
 * התמונות: צילומי מאפייה מ-Unsplash (רישיון Unsplash), נטענים מהתיקייה שמועברת.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

if (process.env.DATABASE_URL && !/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL)) throw new Error("נתוני הדגמה רק על מסד מקומי (PGLITE_DIR או Postgres ב-localhost), לא על מסד אמיתי");

async function main() {
  const dir = process.argv[2];
  const repo = await import("../lib/db/repo");
  const vrepo = await import("../lib/db/video-repo");
  const auth = await import("../lib/auth");
  const { getDb } = await import("../lib/db/client");
  const { normalizeImage, renderAdPng, loadImageFrom } = await import("../lib/render/server");
  const { fallbackPlan } = await import("../lib/video/planner");
  const { buildVideo } = await import("../lib/video/pipeline");
  const db = await getDb();
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

  // ----- משתמשים -----
  const owner = await auth.createUser({ email: "dana@example.com", name: "דנה", password: "guide-demo-pass", role: "owner" });
  await auth.markGuideSeen(owner.id);
  const staff = await auth.createUser({ email: "omer@example.com", name: "עומר", password: "guide-demo-pass", role: "staff" });
  await db.query("update users set last_login_at = $2 where id = $1", [owner.id, ago(1)]);
  await db.query("update users set last_login_at = $2 where id = $1", [staff.id, ago(30)]);

  // ----- העסק הראשי -----
  const b = await repo.createBusiness({
    name: "מאפיית השדה",
    owner_phones: ["0521234567"],
    profile: {
      what_we_sell: "לחמי מחמצת, מאפי בוקר ועוגות בהזמנה. אפייה יומית מקמח מלא",
      audience: "משפחות ואנשי עבודה באזור, 25-55, שאוהבים לחם טרי לשבת",
      area: "גבעתיים ורמת גן",
      tone: "חם, משפחתי וקליל. בלי סופרלטיבים",
      offers: "2 כיכרות מחמצת ב-40 ₪ בימי שישי",
      forbidden: ["הכי זול", "בריא"],
      links: { website: "https://hasade-bakery.example", instagram: "https://instagram.com/hasade.bakery" },
      brand_color: "#7a4a24",
      website_scan_at: ago(200),
      onboarded_at: ago(190),
      meta_ready_at: ago(170),
      products: [
        { name: "כיכר מחמצת כפרית", price: 24 },
        { name: "קרואסון חמאה", price: 12 },
        { name: "עוגת שוקולד", price: 140 },
      ],
      video_prefs: { counts: { shorter: 2, music_calmer: 2 }, music: "calm", pace: "faster" },
    },
    meta: { ad_account_id: "act_1234567890", page_id: "102938475610", dataset_id: "998877" },
  });
  await repo.updateBusiness(b.id, { settings: { package: "premium", max_daily_budget: 80, weekly_report: true } });

  // תמונות העסק (כאילו נשלחו בוואטסאפ)
  const files = readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort();
  const photos: string[] = [];
  for (const f of files) {
    const norm = await normalizeImage(new Uint8Array(readFileSync(path.join(dir, f))), "image/jpeg");
    photos.push(await repo.saveAsset(b.id, "upload", norm.mime, norm.data, { caption: "" }));
  }
  const photo = async (i: number) => (await repo.getAsset(photos[i % photos.length]))!.data;

  // מודעה אמיתית מהמנוע
  const ad = renderAdPng({
    aspect: "4:5",
    template: "gradient",
    color: "#7a4a24",
    brand: b.name,
    overlay: { headline: "מחמצת טרייה לשבת", subline: "אפויה הבוקר, מקמח מלא", cta: "להזמנה בוואטסאפ", badge: "2 ב-40 ₪ בשישי" },
    image: await loadImageFrom(await photo(2)),
  });
  const adId = await repo.saveAsset(b.id, "ad", "image/png", new Uint8Array(ad), { headline: "מחמצת טרייה לשבת", aspect: "4:5", template: "gradient" });

  // ----- שיחה -----
  const say = (role: "user" | "assistant", text: string, extra = {}) => repo.addMessage(b.id, role, text, "whatsapp", extra);
  await say("user", "בוקר טוב! יש לי מבצע לשישי, 2 כיכרות מחמצת ב-40. תכין משהו");
  await say("assistant", "בוקר אור ☀️ הכנתי מודעה למבצע, בצבעים של המאפייה ועם התמונה של הכיכרות ששלחת:", { image_asset_id: adId });
  await say("assistant", "רוצה שאעלה אותה כקמפיין לגבעתיים ורמת גן, 40 ₪ ליום, מחמישי בערב עד שישי בצהריים?", {
    buttons: [{ id: "x1", title: "✅ אשר" }, { id: "x2", title: "✏️ שינוי" }, { id: "x3", title: "❌ בטל" }],
  });
  await say("user", "תוריד ל-30 ליום");
  await say("assistant", "עדכנתי ל-30 ₪ ליום (60 ₪ סה\"כ). לאשר?", { buttons: [{ id: "x4", title: "✅ אשר" }, { id: "x5", title: "❌ בטל" }] });
  await say("user", "✅ אשר");
  await say("assistant", "הקמפיין עלה 🚀 אעדכן אותך מחר בבוקר כמה פניות הגיעו. ליד חדש? תקבל הודעה מיד.");
  await say("user", "איך הלך אתמול?");
  await say("assistant", "יום ראשון של הקמפיין: 1,840 אנשים ראו את המודעה, 6 פניות בוואטסאפ, עלות לפנייה 5 ₪. שתיים כבר הזמינו לשישי 🙌\nטיפ: הקרואסונים מקבלים הכי הרבה תגובות באינסטגרם. רוצה שאכין גם להם מודעה?");
  await repo.touchInbound(b.id);

  // ----- קטלוג מוצרים (כאילו נסרק מהאתר) -----
  const { normalizeSearch } = await import("../lib/catalog");
  const catalog: [string, number, number | null, string][] = [
    ["כיכר מחמצת כפרית", 24, null, "לחמים"], ["באגט צרפתי", 14, null, "לחמים"], ["לחם מלא עם גרעינים", 26, 22, "לחמים"],
    ["קרואסון חמאה", 12, null, "מאפי בוקר"], ["מגש מאפים מעורב", 89, 79, "מאפי בוקר"], ["עוגת שוקולד", 140, null, "עוגות"],
    ["לחמניות כוסמין (6)", 28, null, "לחמים"], ["מארז שישי משפחתי", 120, 99, "מארזים"],
  ];
  for (const [i, [name, price, sale, cat]] of catalog.entries()) {
    await db.query(
      "insert into products (id, business_id, url, name, price, sale_price, images, category, source, search) values ($1,$2,$3,$4,$5,$6,$7,$8,'sitemap',$9)",
      [`prd_demo${i}`, b.id, `https://hasade-bakery.example/product/${i}`, name, price, sale, JSON.stringify([`/api/files/${photos[i % photos.length]}`]), cat, normalizeSearch(`${name} ${cat}`)],
    );
  }
  await db.query("insert into app_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [`catalog:${b.id}`, JSON.stringify({ status: "done", method: "shopify", count: catalog.length, finished_at: ago(2) })]);

  // ----- קמפיינים -----
  const c1 = await repo.saveCampaign({ business_id: b.id, meta_campaign_id: "120211000000001", meta_adset_id: null, name: "מחמצת לשבת · שישי", objective: "פניות בוואטסאפ", status: "active", daily_budget: 30, data: {} });
  await repo.saveCampaign({ business_id: b.id, meta_campaign_id: "120211000000002", meta_adset_id: null, name: "עוגות בהזמנה · ימי הולדת", objective: "טופס לידים", status: "active", daily_budget: 45, data: {} });
  await repo.saveCampaign({ business_id: b.id, meta_campaign_id: "120211000000003", meta_adset_id: null, name: "קרואסון של בוקר", objective: "פניות בוואטסאפ", status: "paused", daily_budget: 25, data: {} });

  // ----- אישורים -----
  const p1 = await repo.createPending(b.id, "campaign_launch", { name: "מחמצת לשבת · שישי", daily_budget: 30 });
  await repo.transitionPending(p1.id, "pending", "executed", { campaign_id: c1.id });
  const p2 = await repo.createPending(b.id, "budget_change", { campaign_id: c1.id, campaign_name: "עוגות בהזמנה · ימי הולדת", from: 45, to: 60 });
  await db.query("update pending_actions set created_at = now() - interval '50 hours' where id = $1", [p2.id]); // "ממתין יותר מ-48 שעות"
  const p3 = await repo.createPending(b.id, "post_publish", { text: "סוף שבוע מתוק: עוגת שוקולד בהזמנה עד חמישי בצהריים 🍫" });
  await repo.transitionPending(p3.id, "pending", "executed", {});
  const p4 = await repo.createPending(b.id, "budget_change", { campaign_id: c1.id, campaign_name: "קרואסון של בוקר", from: 25, to: 50 });
  await repo.transitionPending(p4.id, "pending", "rejected", {});

  // ----- לידים -----
  const leads = [
    ["מיכל לוי", "0541112233", "won", 140],
    ["אבי כהן", "0502223344", "won", 80],
    ["רונית שמש", "0523334455", "new", null],
    ["יוסי מזרחי", "0534445566", "contacted", null],
    ["שירן אברהם", "0545556677", "lost", null],
    ["דוד פרץ", "0506667788", "new", null],
  ] as const;
  for (const [name, phone, status, value] of leads) {
    const l = await repo.saveLead(b.id, "whatsapp", { full_name: name, phone_number: phone });
    if (status !== "new") await repo.updateLead(l.id, b.id, { status: status as never, deal_value: value, capi_sent: status === "won" });
  }

  // ----- לוח תוכן -----
  const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
  const posts = [
    [-2, "מה אופים היום? 🥐 קרואסוני חמאה יוצאים מהתנור ב-7:00. מי שמגיע ראשון בוחר ראשון", "published"],
    [1, "הסוד של המחמצת שלנו: 36 שעות של סבלנות. ככה יוצא קרום פריך ובפנים רך 🍞", "approved"],
    [3, "עוגות יום הולדת בהזמנה, עם הכיתוב שתבחרו. מזמינים עד יומיים מראש", "approved"],
    [5, "שישי אצלנו: 2 כיכרות מחמצת ב-40 ₪. נתראה בבוקר ☀️", "draft"],
  ] as const;
  for (const [i, [d, text, status]] of posts.entries()) {
    const sp = await repo.createScheduledPost(b.id, { scheduled_for: day(d), text, asset_id: photos[i + 3], platforms: ["facebook", "instagram"] });
    if (status !== "draft") await repo.setScheduledPostsStatus(b.id, [sp.id], sp.status, status as never);
  }

  // ----- משימות -----
  await repo.createTask(b.id, "להזכיר לבעל העסק לצלם את העוגות החדשות", ago(-30));
  await repo.createTask(b.id, "דוח שבועי", ago(-60));

  // ----- סרטון (רינדור אמיתי במנוע) -----
  const assets = (await repo.listAssets(b.id)).filter((a) => a.kind === "upload");
  const plan = fallbackPlan({ idea: "להביא הזמנות לשישי", format: "product", aspect: "9:16", music: false, voiceover: false, captions: true, seconds: 12 }, assets, b.name);
  const v = await vrepo.createVideoProject(b.id, { title: "שישי במאפייה · רילס", spec: plan.spec, idea: "להביא הזמנות לשישי" });
  const built = await buildVideo(b, v.id, { critic: false, waitAiMs: 0 });
  console.log("video:", built.status, built.warnings.join(" | "));
  const v2 = await vrepo.createVideoProject(b.id, { title: "עוגות בהזמנה · פיד", spec: fallbackPlan({ idea: "עוגות יום הולדת", format: "product", aspect: "4:5", music: false, voiceover: false, captions: true }, assets.slice(3), b.name).spec, idea: "עוגות יום הולדת" });
  void v2;

  // ----- עסקים נוספים לרשימה -----
  const others = [
    { name: "סטודיו נשימה · יוגה", phone: "0547778899", color: "#3f6b5c", pkg: "basic", meta: true, inbound: 20 },
    { name: "מספרת רז", phone: "0528889900", color: "#8c3b5a", pkg: "premium", meta: true, inbound: 50 },
    { name: "קליניקה לפיזיותרפיה ד\"ר אור", phone: "0539990011", color: "#2d4f8a", pkg: "basic", meta: false, inbound: 0 },
  ] as const;
  for (const o of others) {
    const ob = await repo.createBusiness({ name: o.name, owner_phones: [o.phone], profile: { brand_color: o.color }, meta: o.meta ? { ad_account_id: "act_55" + o.phone.slice(-4), page_id: "1" + o.phone } : {} });
    await repo.updateBusiness(ob.id, { settings: { package: o.pkg } });
    if (o.inbound) await db.query("update businesses set last_inbound_at = $2 where id = $1", [ob.id, ago(o.inbound)]);
    if (o.name === "מספרת רז") await repo.addMessage(ob.id, "system", "[לצוות] בעלת העסק שואלת על חשבונית לחודש שעבר", "whatsapp");
    if (!o.inbound) await db.query("update businesses set created_at = now() - interval '4 days' where id = $1", [ob.id]);
  }
  // עלות AI לדוגמה כדי שהמספרים לא יהיו אפס
  for (const [bid, usd] of [[b.id, 3.4]] as const) await repo.recordUsage(bid, { kind: "agent_turn", model: "claude-sonnet-5-5", cost_usd: usd });

  console.log("seeded", b.id);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
