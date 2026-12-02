/**
 * צילומי מסך וסרטונים למדריך השימוש, מתוך המערכת עצמה (על נתוני ההדגמה של scripts/guide-seed.ts).
 *   node scripts/guide-media.cjs http://localhost:3100 public/guide
 * דורש: שרת שרץ על מסד ההדגמה, משתמש dana@example.com / guide-demo-pass.
 * הסרטונים מוקלטים ב-Playwright (webm) ומומרים ל-mp4 (H.264) כדי שינוגנו בכל דפדפן, גם באייפון.
 */
const { chromium } = require("playwright");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.argv[2] || "http://localhost:3100";
const OUT = path.resolve(process.argv[3] || "public/guide");
const ONLY = process.argv[4] ? new Set(process.argv[4].split(",")) : null;
const FFMPEG = require("@ffmpeg-installer/ffmpeg").path;
fs.mkdirSync(OUT, { recursive: true });
const TMP = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "guide-"));
const VIEW = { width: 1280, height: 800 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// רכיבי מצב-פיתוח שלא קיימים אצל לקוח (בלי מפתחות במחשב המקומי) לא נכנסים לצילום
const HIDE_DEV = `.syschips, .vform p.small.muted, main.wrap > p.why.small { display: none !important; }`;
// סמן עכבר גלוי בסרטונים (Playwright לא מקליט את הסמן האמיתי)
const CURSOR = `
(() => {
  if (window.__cur) return; window.__cur = 1;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(241,211,154,.55);border:2px solid #141a33;z-index:2147483647;pointer-events:none;transition:transform .12s, background .12s;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    document.body.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'scale(.7)'; c.style.background = 'rgba(241,211,154,.95)'; }, true);
    addEventListener('mouseup', () => { c.style.transform = ''; c.style.background = 'rgba(241,211,154,.55)'; }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();`;

async function toWebp(png, file, width = 1600) {
  const img = await loadImage(png);
  const w = Math.min(width, img.width);
  const h = Math.round((img.height * w) / img.width);
  const c = createCanvas(w, h);
  c.getContext("2d").drawImage(img, 0, 0, w, h);
  fs.writeFileSync(path.join(OUT, file), await c.encode("webp", 82));
  console.log("  ✓", file, Math.round(fs.statSync(path.join(OUT, file)).size / 1024) + "KB");
}

async function login(ctx) {
  const r = await ctx.request.post(BASE + "/api/auth/login", { multipart: { email: "dana@example.com", password: "guide-demo-pass", remember: "on" } });
  if (!r.ok()) throw new Error("login failed " + r.status());
}

async function settle(p, ms = 700) {
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.evaluate(() => document.fonts && document.fonts.ready);
  await wait(ms);
}

/** תנועת עכבר חלקה לאלמנט ולחיצה */
async function clickOn(p, loc, opts = {}) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("no box");
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: opts.steps ?? 22 });
  await wait(opts.before ?? 260);
  await p.mouse.down();
  await wait(90);
  await p.mouse.up();
  await wait(opts.after ?? 650);
}
async function hover(p, loc, steps = 22) {
  const b = await loc.boundingBox();
  if (b) await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps });
}
async function typeIn(p, loc, text, delay = 70) {
  await clickOn(p, loc, { after: 200 });
  await loc.pressSequentially(text, { delay });
  await wait(400);
}
async function smoothScroll(p, y, ms = 900) {
  await p.evaluate(([y, ms]) => new Promise((res) => {
    const s = scrollY, d = y - s, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / ms); scrollTo(0, s + d * (k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)); k < 1 ? requestAnimationFrame(step) : res(); };
    requestAnimationFrame(step);
  }), [y, ms]);
  await wait(250);
}

async function main() {
  const br = await chromium.launch();
  const want = (k) => !ONLY || ONLY.has(k);

  // נתוני בסיס
  const probe = await br.newContext();
  await login(probe);
  const list = await (await probe.request.get(BASE + "/api/admin/businesses")).json();
  const biz = list.businesses.find((b) => b.name === "מאפיית השדה");
  const vids = await (await probe.request.get(`${BASE}/api/admin/videos?business_id=${biz.id}`)).json();
  const vid = vids.projects.find((p) => p.output_asset_id) ?? vids.projects[0];
  const onboarding = await (await probe.request.get(`${BASE}/api/admin/businesses/${biz.id}/onboarding`)).json();
  await probe.close();
  const B = `${BASE}/dashboard/${biz.id}`;

  // ---------- צילומי מסך ----------
  const ctx = await br.newContext({ viewport: VIEW, deviceScaleFactor: 2, locale: "he-IL", colorScheme: "light" });
  await ctx.addInitScript(`addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(HIDE_DEV)}; document.head.appendChild(s); });`);
  await login(ctx);
  const p = await ctx.newPage();
  const shot = async (name, opts = {}) => {
    if (!want(name)) return;
    const buf = opts.el ? await opts.el.screenshot() : await p.screenshot({ fullPage: !!opts.full });
    await toWebp(buf, name + ".webp", opts.width);
  };
  const tab = async (label) => {
    await p.locator(".tabs button", { hasText: label }).first().click();
    await settle(p, 600);
  };

  console.log("screenshots");
  await p.goto(BASE + "/dashboard");
  await settle(p, 1200);
  await shot("dashboard");
  await shot("new-client-form", { el: p.locator(".card", { hasText: "לקוח חדש" }).first() });

  await p.goto(B);
  await settle(p, 1000);
  await shot("chat");
  await tab("תיק עסק"); await shot("business-file");
  await tab("אישורים"); await shot("approvals");
  await tab("קמפיינים"); await shot("campaigns");
  await tab("לידים"); await shot("leads");
  await tab("יצירה"); await settle(p, 900);
  await shot("create");
  await p.locator("#new-video").scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, -70));
  await p.fill("#v-idea", "סרטון קצר לרילס שמביא הזמנות לשישי: הכיכרות, הקרואסונים, והמבצע 2 ב-40");
  await p.locator(".mediagrid .media").nth(1).click(); await p.locator(".mediagrid .media").nth(4).click();
  await wait(400); await shot("video-tab");
  await tab("תוכן"); await shot("content");
  await tab("מוצרים"); await settle(p, 900); await shot("products");
  await tab("חיבורים");
  await settle(p, 900);
  await shot("onboarding", { el: p.locator(".card").first() });
  await p.locator(".card", { hasText: "חשבון מודעות" }).first().scrollIntoViewIfNeeded();
  await wait(300);
  await shot("connections");
  const soc = p.locator(".card", { hasText: "רשתות חברתיות" }).first();
  if (await soc.count()) { await soc.scrollIntoViewIfNeeded(); await shot("social", { el: soc }); }
  await p.locator(".saar-fab").click(); await settle(p, 900);
  await shot("dock");
  await p.keyboard.press("Escape");

  await p.goto(`${B}/video/${vid.id}`);
  await settle(p, 1500);
  await shot("video-editor");

  await p.goto(`${B}/design`);
  await settle(p, 1500);
  await p.locator(".ed-rail button", { hasText: "טקסט" }).click();
  await p.fill(".ed-panel textarea", "מחמצת טרייה לשבת");
  await p.fill(".ed-panel input >> nth=2", "2 ב-40 ₪");
  await wait(700);
  await shot("ad-editor");

  await p.goto(BASE + "/studio");
  await settle(p, 1000);
  await shot("studio");

  await p.goto(BASE + "/dashboard/team");
  await settle(p, 900);
  await shot("team");

  if (onboarding.report_url) {
    await p.goto(onboarding.report_url.replace(/^https?:\/\/[^/]+/, BASE));
    await settle(p, 1200);
    await shot("report");
  }
  await ctx.close();

  if (want("login")) {
    const anon = await br.newContext({ viewport: VIEW, deviceScaleFactor: 2, locale: "he-IL" });
    const ap = await anon.newPage();
    await ap.goto(BASE + "/login");
    await settle(ap, 900);
    await ap.fill('input[name="email"]', "dana@example.com");
    await ap.fill('input[name="password"]', "guide-demo-pass");
    await wait(300);
    await toWebp(await ap.screenshot(), "login.webp");
    await anon.close();
  }

  // ---------- סרטונים ----------
  async function record(name, flow) {
    if (!want(name)) return;
    console.log("video", name);
    const dir = path.join(TMP, name);
    const vctx = await br.newContext({ viewport: VIEW, deviceScaleFactor: 1, locale: "he-IL", colorScheme: "light", recordVideo: { dir, size: VIEW } });
    await vctx.addInitScript(CURSOR);
    await vctx.addInitScript(`addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(HIDE_DEV)}; document.head.appendChild(s); });`);
    await login(vctx);
    const vp = await vctx.newPage();
    const t0 = Date.now();
    let start = 0;
    const ready = async () => {
      start = (Date.now() - t0) / 1000;
      await vp.mouse.move(VIEW.width / 2, VIEW.height / 2);
      await toWebp(await vp.screenshot(), name + ".webp", 1280);
    };
    await flow(vp, ready);
    await wait(800);
    const video = vp.video();
    await vctx.close();
    const webm = await video.path();
    const mp4 = path.join(OUT, name + ".mp4");
    execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", String(Math.max(0, start)), "-i", webm, "-vf", "fps=25,scale=1280:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", mp4]);
    console.log("  ✓", name + ".mp4", Math.round(fs.statSync(mp4).size / 1024) + "KB");
  }

  await record("tour", async (v, ready) => {
    await v.goto(BASE + "/dashboard");
    await settle(v, 900);
    await ready();
    await wait(900);
    for (const sel of [".kpi4:nth-child(1)", ".kpi4:nth-child(2)", ".kpi4:nth-child(4)"]) { await hover(v, v.locator(sel)); await wait(700); }
    await smoothScroll(v, 520, 1200);
    await wait(600);
    await clickOn(v, v.locator("a.bizcell", { hasText: "מאפיית השדה" }), { after: 1400 });
    await settle(v, 700);
    for (const t of ["יצירה", "מוצרים", "לידים", "קמפיינים", "אישורים", "תיק עסק"]) {
      await clickOn(v, v.locator(".tabs button", { hasText: t }).first(), { after: 1500 });
    }
    await clickOn(v, v.locator(".tabs button", { hasText: "שיחה" }).first(), { after: 1600 });
  });

  await record("video", async (v, ready) => {
    await v.goto(B + "#video");
    await settle(v, 1000);
    await ready();
    await wait(700);
    await typeIn(v, v.locator("#v-idea"), "סרטון קצר שמביא הזמנות לשישי, עם הכיכרות והקרואסונים", 45);
    const fmts = v.locator(".formats .fmt");
    if (await fmts.count() > 1) { await clickOn(v, fmts.nth(1)); await clickOn(v, fmts.nth(0)); }
    await clickOn(v, v.locator(".mediagrid .media").nth(0), { after: 350 });
    await clickOn(v, v.locator(".mediagrid .media").nth(3), { after: 350 });
    await hover(v, v.locator("label.tog", { hasText: "כתוביות" }));
    await wait(900);
    await smoothScroll(v, 900, 1100);
    await wait(500);
    await clickOn(v, v.locator("a.vcard", { hasText: "שישי" }).first(), { after: 1600 });
    await settle(v, 800);
    const vid = v.locator(".ed-canvas video");
    if (await vid.count()) {
      await hover(v, vid);
      await vid.evaluate((el) => { el.muted = true; return el.play(); }).catch(() => {});
      await wait(4200);
      await vid.evaluate((el) => el.pause()).catch(() => {});
    }
    const scenes = v.locator("button.ed-clip");
    if (await scenes.count() > 2) {
      await clickOn(v, scenes.nth(1), { after: 1100 });
      await clickOn(v, scenes.nth(2), { after: 1100 });
      await clickOn(v, v.locator(".ed-rail button", { hasText: "טקסט" }), { after: 600 });
      const ta = v.locator(".ed-panel textarea").first();
      if (await ta.count()) {
        await clickOn(v, ta, { after: 200 });
        await ta.press("Control+a");
        await ta.pressSequentially("2 כיכרות ב-40 ₪, רק בשישי", { delay: 55 });
        await wait(1800);
      }
    }
  });

  await record("first-client", async (v, ready) => {
    await v.goto(BASE + "/dashboard");
    await settle(v, 900);
    const form = v.locator(".card", { hasText: "לקוח חדש" }).first();
    await form.scrollIntoViewIfNeeded();
    await v.evaluate(() => scrollBy(0, -80));
    await wait(300);
    await ready();
    await wait(700);
    const inputs = form.locator("input");
    await typeIn(v, inputs.nth(0), "פיצה נפולי", 90);
    await typeIn(v, inputs.nth(1), "054-1234000", 80);
    await clickOn(v, form.locator("button[type=submit]"), { after: 1500 });
    await settle(v, 500);
    const row = v.locator("a.bizcell", { hasText: "פיצה נפולי" });
    await row.scrollIntoViewIfNeeded();
    await wait(500);
    await hover(v, row);
    await wait(700);
    await clickOn(v, row, { after: 1400 });
    await settle(v, 600);
    await clickOn(v, v.locator(".tabs button", { hasText: "חיבורים" }).first(), { after: 1200 });
    await settle(v, 600);
    await smoothScroll(v, 260, 900);
    await wait(2200);
  });

  await br.close();
  fs.rmSync(TMP, { recursive: true, force: true });
}

main().catch((e) => { console.error(e); process.exit(1); });
