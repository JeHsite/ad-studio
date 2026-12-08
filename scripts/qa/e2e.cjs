/**
 * בדיקת קצה-לקצה של כל האפליקציה: כל דף, טאב, כפתור וזרימה, במחשב ובטלפון.
 * תופסת: שגיאות JS, שגיאות קונסול, תשובות 4xx/5xx לא צפויות, דפים שנתקעים על "טוען", תמונות שבורות, גלילה לצד.
 *   node scripts/qa/e2e.cjs http://localhost:3100 <תיקיית-פלט>
 * דרישות: שרת שרץ עם נתוני ההדגמה (scripts/guide-seed.ts), ADMIN_PASSWORD=qa-setup-code, מודל מדומה (scripts/qa/mock-claude.mjs).
 */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const B = process.argv[2] || "http://localhost:3100";
const OUT = path.resolve(process.argv[3] || "qa-out");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const issues = [];
let current = "";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function watch(page, label) {
  page.on("pageerror", (e) => issues.push({ step: current, where: label, kind: "js-error", detail: e.message.slice(0, 300) }));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Failed to load resource: the server responded with a status of \d+/.test(t)) return; // נבדק דרך response
    if (/favicon/.test(t)) return;
    issues.push({ step: current, where: label, kind: "console", detail: t.slice(0, 300) });
  });
  page.on("response", (r) => {
    const s = r.status();
    const u = r.url().replace(B, "");
    if (s < 400) return;
    if (page.__allow?.some((re) => re.test(u))) return;
    issues.push({ step: current, where: label, kind: `http-${s}`, detail: `${r.request().method()} ${u.slice(0, 160)}` });
  });
  page.on("requestfailed", (r) => {
    const u = r.url().replace(B, "");
    if (/\.(mp4|webm)(\?|$)/.test(u) || r.failure()?.errorText === "net::ERR_ABORTED") return; // וידאו שנקטע בניווט
    issues.push({ step: current, where: label, kind: "request-failed", detail: `${u.slice(0, 160)} ${r.failure()?.errorText ?? ""}` });
  });
}

async function step(name, fn) {
  current = name;
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`✓ ${name} (${Date.now() - t}ms)`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t, error: String(e.message || e).split("\n")[0].slice(0, 300) });
    console.log(`✗ ${name}: ${String(e.message || e).split("\n")[0]}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

async function settle(p, ms = 500) {
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await wait(ms);
}
/** לא נשארים על "טוען" */
async function notStuck(p, ms = 12000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const stuck = await p.locator("main").filter({ hasText: /^\s*טוען(\.\.\.|…)\s*$/ }).count();
    const skel = await p.locator(".skel").count();
    if (!stuck && !skel) return;
    await wait(400);
  }
  throw new Error("הדף נשאר על טוען");
}
async function brokenImages(p) {
  return p.evaluate(() =>
    [...document.images].filter((i) => i.complete && i.currentSrc && i.naturalWidth === 0 && !i.closest("[hidden]")).map((i) => i.currentSrc.slice(0, 120)),
  );
}
async function checkPage(p, label) {
  await notStuck(p);
  const broken = await brokenImages(p);
  if (broken.length) issues.push({ step: current, where: label, kind: "broken-image", detail: broken.join(", ") });
  const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (sw > 2) issues.push({ step: current, where: label, kind: "horizontal-scroll", detail: `${sw}px` });
}
async function shot(p, name) {
  await p.screenshot({ path: path.join(OUT, `${name}.png`) }).catch(() => {});
}

(async () => {
  const br = await chromium.launch();
  const desk = await br.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true });
  const p = await desk.newPage();
  watch(p, "desktop");
  p.__allow = [];

  // ---------- ציבורי ----------
  await step("דף הבית", async () => {
    await p.goto(B + "/", { waitUntil: "networkidle" });
    assert(await p.locator("h1").count(), "אין כותרת");
    await checkPage(p, "home");
    assert(await p.locator(".lfoot .enh-by").count(), "חסר ENH בתחתית");
  });
  for (const [u, h] of [["/privacy", "פרטיות"], ["/terms", "תנאי"], ["/data-deletion", "מחיקת"]]) {
    await step(`דף ${u}`, async () => {
      const r = await p.goto(B + u, { waitUntil: "networkidle" });
      assert(r.status() === 200, `סטטוס ${r.status()}`);
      assert((await p.content()).includes(h), "תוכן חסר");
      assert(!(await p.content()).includes("[שם"), "נשאר placeholder");
      await checkPage(p, u);
    });
  }
  await step("דף /connected אחרי חיבור רשת", async () => {
    const r = await p.goto(B + "/connected", { waitUntil: "networkidle" });
    assert(r.status() === 200, `סטטוס ${r.status()}`);
    assert((await p.content()).includes("החשבון חובר"), "טקסט חסר");
  });
  await step("דשבורד בלי כניסה מפנה לכניסה", async () => {
    await p.goto(B + "/dashboard", { waitUntil: "networkidle" });
    assert(/\/login/.test(p.url()), `הגיע ל-${p.url()}`);
  });
  await step("כניסה: סיסמה שגויה מציגה שגיאה", async () => {
    p.__allow = [/\/api\/auth\/login/];
    await p.goto(B + "/login", { waitUntil: "networkidle" });
    await p.fill("input[name=email]", "dana@example.com");
    await p.fill("input[name=password]", "wrong-password-1");
    await p.click("button[type=submit]");
    await p.locator(".login-err").waitFor({ timeout: 8000 });
    p.__allow = [];
  });
  await step("כניסה: עין מציגה סיסמה", async () => {
    await p.locator(".pw-eye").first().click();
    assert((await p.locator("input[name=password]").getAttribute("type")) === "text", "העין לא עובדת");
  });
  await step("שכחתי סיסמה: שתי הלשוניות", async () => {
    await p.goto(B + "/forgot", { waitUntil: "networkidle" });
    await checkPage(p, "forgot");
    const tabs = p.locator(".auth-tabs button");
    assert((await tabs.count()) >= 2, "אין לשוניות");
    await tabs.nth(1).click();
    await wait(300);
  });
  await step("איפוס עם קישור לא תקף", async () => {
    await p.goto(B + "/reset?token=bad", { waitUntil: "networkidle" });
    assert((await p.content()).includes("פג תוקף"), "אין הודעה");
  });
  await step("כניסה מוצלחת עם זכור אותי", async () => {
    await p.goto(B + "/login?next=%2Fdashboard", { waitUntil: "networkidle" });
    await p.fill("input[name=email]", "dana@example.com");
    await p.fill("input[name=password]", "guide-demo-pass");
    await p.click("button[type=submit]");
    await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
    await settle(p);
    assert(p.url().includes("/dashboard"), `הגיע ל-${p.url()}`);
  });

  // ---------- לקוחות ----------
  let biz = null;
  // מעבר לאזור בכרטיס הלקוח דרך הקישור (#), כמו התפריט
  const goTab = async (t) => {
    await p.evaluate((h) => (location.hash = h), t);
    await settle(p, 400);
  };
  await step("דף לקוחות", async () => {
    await p.goto(B + "/dashboard", { waitUntil: "networkidle" });
    await checkPage(p, "dashboard");
    assert((await p.locator("a.bizcell").count()) >= 3, "אין לקוחות ברשימה");
    assert(await p.locator(".rail .rail-nav").first().isVisible(), "אין תפריט צד");
    await shot(p, "dashboard");
  });
  // לוגו לבדיקה: מלבן אדום בולט, כדי לזהות אותו בפיקסלים
  const LOGO = path.join(OUT, "qa-logo.png");
  {
    const { createCanvas } = require("@napi-rs/canvas");
    const c = createCanvas(320, 160);
    const g = c.getContext("2d");
    g.fillStyle = "#ff1010";
    g.fillRect(0, 0, 320, 160);
    fs.writeFileSync(LOGO, c.toBuffer("image/png"));
  }
  const redAt = (sel, fx, fy) =>
    p.evaluate(
      ([sel, fx, fy]) => {
        const c = document.querySelector(sel);
        if (!c) return null;
        const d = c.getContext("2d").getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data;
        return d[0] > 200 && d[1] < 80 && d[2] < 80;
      },
      [sel, fx, fy],
    );
  await step("הוספת לקוח חדש עם לוגו", async () => {
    const form = p.locator("details.newbiz");
    await form.locator("summary").click();
    await form.locator("input[type=text]").nth(0).fill("בדיקת QA");
    await form.locator("input[type=text]").nth(1).fill("054-9990000");
    await form.locator("input[type=file]").setInputFiles(LOGO);
    await form.locator(".logo-pick img").waitFor({ timeout: 5000 });
    await form.locator("button[type=submit]").click();
    await p.locator("a.bizcell", { hasText: "בדיקת QA" }).waitFor({ timeout: 15000 });
    await form.locator("button[type=submit]", { hasText: "הוסף לקוח" }).waitFor({ timeout: 15000 });
    await p.locator("a.bizcell", { hasText: "בדיקת QA" }).click();
    await p.waitForURL(/\/dashboard\/biz_/, { timeout: 10000 });
    await goTab("file");
    await p.locator(".logo-card .logo-thumb").waitFor({ timeout: 10000 });
    await p.goto(B + "/dashboard", { waitUntil: "networkidle" });
  });
  await step("חיפוש לקוח ולחיצה על שורה", async () => {
    const s = p.locator("input[aria-label='חיפוש לקוח']");
    if (await s.count()) {
      await s.fill("מאפייה");
      await wait(300);
      await s.fill("");
    }
    await p.locator("a.bizcell", { hasText: "מאפיית השדה" }).click();
    await p.waitForURL(/\/dashboard\/biz_/, { timeout: 10000 });
    biz = p.url().match(/biz_[a-z0-9]+/)[0];
    await settle(p);
    await checkPage(p, "business");
  });

  // ---------- כרטיס לקוח: כל הטאבים ----------
  const tabs = ["home", "chat", "create", "products", "leads", "campaigns", "approvals", "content", "file", "connections", "tasks", "log"];
  for (const t of tabs) {
    await step(`טאב ${t}`, async () => {
      await goTab(t);
      await settle(p, 600);
      await checkPage(p, `tab-${t}`);
      await shot(p, `tab-${t}`);
    });
  }
  await step("תיק עסק: לוגו (העלאה, מיקום, גודל, הסתרה, שמירה)", async () => {
    await p.goto(`${B}/dashboard/${biz}#logo`, { waitUntil: "networkidle" });
    await settle(p, 600);
    const card = p.locator(".logo-card");
    await card.waitFor({ timeout: 10000 });
    const thumbs = await card.locator(".logo-thumb").count();
    await card.locator("input[type=file]").setInputFiles(LOGO);
    await card.locator("[role=status]", { hasText: "נשמר" }).waitFor({ timeout: 20000 });
    await card.locator(".logo-thumb").waitFor({ timeout: 10000 });
    await card.locator("button[aria-label='למטה מימין']").click();
    await card.locator("input[type=range]").fill("30");
    await wait(600);
    // לוגו גדול בפינה הימנית התחתונה (התצוגה 4:5)
    assert(await redAt(".logo-canvas", 0.8, 0.9), "הלוגו לא מופיע בפינה הימנית התחתונה");
    await card.locator(".logo-ctl input[type=checkbox]").first().uncheck();
    await wait(500);
    assert(!(await redAt(".logo-canvas", 0.8, 0.9)), "הסתרת הלוגו לא עבדה");
    await card.locator(".logo-ctl input[type=checkbox]").first().check();
    await card.locator("button", { hasText: "שמירה לכל התמונות" }).click();
    await card.locator("[role=status]", { hasText: "נשמר" }).waitFor({ timeout: 10000 });
    await shot(p, "logo-card");
    void thumbs;
  });
  await step("בית העסק: בקשה לסער, תפריט צד", async () => {
    await p.goto(`${B}/dashboard/${biz}`, { waitUntil: "networkidle" });
    await p.locator(".ask-chips button", { hasText: "סרטון לרילס" }).click();
    assert((await p.locator(".ask textarea").inputValue()).length > 5, "הצ׳יפ לא מילא בקשה");
    await p.locator(".ask button[type=submit]").click();
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    await p.locator(".sd-msgs .typing").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
    await p.keyboard.press("Escape");
    await p.locator(".rail-nav a", { hasText: "לידים" }).click();
    await settle(p, 500);
    assert((await p.locator(".subnav a.on, .rail-nav a.on").first().innerText()).includes("לידים"), "לא עבר ללידים");
    await p.locator(".rail-saar").click();
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    await p.keyboard.press("Escape");
  });
  await step("קישור #products מחליף טאב", async () => {
    await p.goto(`${B}/dashboard/${biz}#products`, { waitUntil: "networkidle" });
    await settle(p, 500);
    assert((await p.locator(".subnav a.on").innerText()).includes("מוצרים"), "לא עבר");
  });
  await step("מוצרים: חיפוש, סינון, קטגוריה", async () => {
    await p.locator(".prod-filters input[type=search]").fill("לחם");
    await wait(900);
    const n = await p.locator(".prod").count();
    assert(n >= 1, "החיפוש לא מצא");
    await p.locator(".prod-filters input[type=search]").fill("");
    await p.locator(".prod-filters input[type=number]").fill("30");
    await wait(900);
    await p.locator(".prod-filters input[type=number]").fill("");
    await p.locator(".prod-cats button").nth(1).click();
    await wait(800);
    await p.locator(".prod-cats button").first().click();
    await wait(500);
  });
  await step("מוצרים: כפתור מודעה פותח את סער עם בקשה", async () => {
    await p.locator(".prod .prod-actions button", { hasText: "מודעה" }).first().click();
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    const v = await p.locator(".sd-compose textarea").inputValue();
    assert(v.includes("תכין מודעה"), `טקסט: ${v}`);
    await p.keyboard.press("Escape");
  });

  // ---------- שיחה עם סער (סימולטור) ----------
  const chat = async (text, expect) => {
    await goTab("chat");
    await settle(p, 300);
    const box = p.locator(".composer input[type=text]");
    await box.fill(text);
    await p.locator(".composer button[type=submit]").click();
    await p.locator(".typing").waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
    await settle(p, 800);
    const last = await p.locator(".chat .bubble.agent").last().innerText();
    if (expect) assert(expect.test(last), `תשובה: ${last.slice(0, 140)}`);
    return last;
  };
  await step("סער: הודעה רגילה", async () => {
    await chat("היי סער", /בשמחה|✓/);
  });
  await step("סער: 3 גרסאות מודעה", async () => {
    await chat("תכין 3 גרסאות למבצע של שישי", /✓|גרסה/);
    const imgs = await p.locator(".chat .bubble img").count();
    assert(imgs >= 3, `רק ${imgs} תמונות`);
  });
  await step("סער: פקודת לוגו משנה את ההגדרה לכל התמונות", async () => {
    await chat("תזיז את הלוגו למטה מימין", /✓/);
    const d = await p.evaluate((id) => fetch(`/api/admin/businesses/${id}`).then((r) => r.json()), biz);
    const lp = d.business.profile.logo_placement;
    assert(lp && lp.pos === "br" && lp.size === 22, `הגדרת הלוגו: ${JSON.stringify(lp)}`);
  });
  await step("סער: קמפיין עם הגרסאות + כפתור אישור", async () => {
    await chat("תעשה קמפיין מהגרסאות", null);
    const btn = p.locator(".chat .bubble.agent").filter({ has: p.locator(".waButtons") }).last().locator(".waButtons button", { hasText: /אשר/ }).first();
    await btn.waitFor({ timeout: 10000 });
    await btn.click();
    await p.locator(".typing").waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
    await settle(p, 800);
    const last = await p.locator(".chat .bubble.agent").last().innerText();
    assert(/קמפיין|הדגמה|עלה|הופעל/.test(last), `אחרי אישור: ${last.slice(0, 120)}`);
  });
  await step("סער: פוסט לרשתות + אישור", async () => {
    await chat("תפרסם פוסט לסוף השבוע", null);
    const btn = p.locator(".chat .bubble.agent").filter({ has: p.locator(".waButtons") }).last().locator(".waButtons button", { hasText: /לפרסם|אשר/ }).first();
    await btn.waitFor({ timeout: 10000 });
    await btn.click();
    await p.locator(".typing").waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
    await settle(p, 800);
    const last = await p.locator(".chat .bubble.agent").last().innerText();
    assert(/פוסט|הדגמה/.test(last), `אחרי אישור: ${last.slice(0, 120)}`);
  });
  for (const [msg, re] of [
    ["תחפש בקטלוג לחם", /✓/],
    ["תחבר את הטיקטוק", /✓/],
    ["איזה סרטונים יש", /✓/],
    ["מה המצב עם הלידים", /✓/],
    ["תזכיר לי להתקשר לספק", /✓/],
  ]) {
    await step(`סער: "${msg}"`, async () => {
      await chat(msg, re);
    });
  }

  // ---------- לידים, חיבורים, יומן ----------
  await step("לידים: סימון סגר עם סכום", async () => {
    await goTab("leads");
    await settle(p, 500);
    const row = p.locator("table tbody tr").first();
    const sel = row.locator("select");
    if (await sel.count()) {
      await sel.first().selectOption({ index: 1 }).catch(() => {});
    }
    const btn = row.locator("button").first();
    if (await btn.count()) await btn.click().catch(() => {});
    await settle(p, 800);
    await checkPage(p, "leads-after");
  });
  await step("חיבורים: שמירת הגדרות", async () => {
    await goTab("connections");
    await settle(p, 600);
    const card = p.locator(".card:not(.owner-access)", { hasText: "חיבורים והגדרות" }).first();
    await card.locator("button", { hasText: "שמור" }).click();
    await settle(p, 800);
    await checkPage(p, "connections-save");
  });
  await step("חיבורים: כרטיס רשתות", async () => {
    assert(await p.locator(".card", { hasText: "רשתות חברתיות" }).count(), "אין כרטיס רשתות");
  });
  await step("יומן: יש רשומות", async () => {
    await goTab("log");
    await settle(p, 800);
    assert((await p.locator(".t.audit tbody tr").count()) >= 1, "יומן ריק");
  });

  // ---------- עורך מודעות ----------
  await step("עורך מודעות: נטען עם תצוגה", async () => {
    await p.goto(`${B}/dashboard/${biz}/design`, { waitUntil: "networkidle" });
    await settle(p, 1200);
    await checkPage(p, "ad-editor");
    const drawn = await p.evaluate(() => {
      const c = document.querySelector(".ed-canvas canvas");
      if (!c) return false;
      const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return d[3] > 0;
    });
    assert(drawn, "הקנבס ריק");
  });
  for (const t of ["תמונה", "טקסט", "תבנית", "לוגו", "צבע", "סער"]) {
    await step(`עורך מודעות: כלי ${t}`, async () => {
      await p.locator(".ed-rail button", { hasText: t }).click();
      await wait(500);
      assert(await p.locator(".ed-panel h3").count(), "פאנל ריק");
    });
  }
  await step("עורך מודעות: עריכה, גדלים, ביטול, שמירה", async () => {
    await p.locator(".ed-rail button", { hasText: "טקסט" }).click();
    await p.fill(".ed-panel textarea", "בדיקת QA");
    for (const a of ["9:16", "1:1", "4:5"]) {
      await p.locator(".ed-sizes button", { hasText: a }).click();
      await wait(250);
    }
    await p.locator(".ed-rail button", { hasText: "תבנית" }).click();
    await p.locator(".ed-templates button").nth(1).click();
    await p.locator(".ed-rail button", { hasText: "צבע" }).click();
    await p.locator(".ed-swatches button").nth(2).click();
    await p.locator(".ed-top button[title*='ביטול']").click();
    await p.locator(".ed-top button", { hasText: "שמירה" }).click();
    await p.locator(".ed-status", { hasText: "נשמר" }).waitFor({ timeout: 15000 });
  });
  await step("עורך מודעות: הלוגו של העסק (ברירת מחדל, שינוי למודעה, גרירה)", async () => {
    await p.locator(".ed-rail button", { hasText: "לוגו" }).click();
    await wait(800);
    assert(await redAt(".ed-canvas canvas", 0.8, 0.9), "הלוגו לא במיקום ברירת המחדל של העסק");
    await p.locator(".ed-panel button[aria-label='למעלה משמאל']").click();
    await wait(500);
    assert(!(await redAt(".ed-canvas canvas", 0.8, 0.9)), "הלוגו לא זז");
    // גרירה: מהפינה השמאלית העליונה למרכז
    const c = p.locator(".ed-canvas canvas");
    const bb = await c.boundingBox();
    const from = await p.evaluate(() => {
      const c = document.querySelector(".ed-canvas canvas");
      const ctx = c.getContext("2d");
      for (let y = 0; y < c.height * 0.4; y += 8)
        for (let x = 0; x < c.width * 0.5; x += 8) {
          const d = ctx.getImageData(x, y, 1, 1).data;
          if (d[0] > 200 && d[1] < 80 && d[2] < 80) return { fx: x / c.width, fy: y / c.height };
        }
      return null;
    });
    assert(from, "לא מצאתי את הלוגו לגרירה");
    await p.mouse.move(bb.x + bb.width * (from.fx + 0.02), bb.y + bb.height * (from.fy + 0.02));
    await p.mouse.down();
    await p.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.5, { steps: 8 });
    await p.mouse.up();
    await wait(400);
    assert(await redAt(".ed-canvas canvas", 0.5, 0.5), "הגרירה לא הזיזה את הלוגו למרכז");
    await p.locator(".ed-panel .logo-ctl input[type=checkbox]").first().uncheck();
    await wait(400);
    assert(!(await redAt(".ed-canvas canvas", 0.5, 0.5)), "הסתרה במודעה לא עבדה");
    await p.locator(".ed-panel .logo-ctl input[type=checkbox]").first().check();
    await p.locator(".ed-top button", { hasText: /שמירה|נשמר/ }).click();
    await p.locator(".ed-status", { hasText: "נשמר" }).waitFor({ timeout: 15000 });
  });
  await step("עורך מודעות: תמונה מהקטלוג", async () => {
    await p.locator(".ed-rail button", { hasText: "תמונה" }).click();
    await wait(900);
    const items = p.locator(".ed-panel .ed-grid button");
    assert((await items.count()) > 0, "אין תמונות");
    await items.last().click();
    await wait(1200);
  });
  await step("עורך מודעות: העלאת תמונה", async () => {
    const f = path.join(OUT, "upload.png");
    await p.screenshot({ path: f, clip: { x: 0, y: 0, width: 300, height: 300 } });
    await p.locator(".ed-panel input[type=file]").setInputFiles(f);
    await p.locator(".ed-status", { hasText: /מעלה/ }).waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
    await wait(1200);
  });
  await step("עורך מודעות: הורדה", async () => {
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }), p.locator(".ed-top button", { hasText: "הורדה" }).click()]);
    const name = await dl.suggestedFilename();
    assert(/\.png$/i.test(name), `שם הקובץ: ${name}`);
  });
  await step("עורך מודעות: פרסום פותח את סער", async () => {
    await p.locator(".ed-top button", { hasText: "פרסום" }).click();
    await p.locator(".saar-dock").waitFor({ timeout: 15000 });
    assert((await p.locator(".sd-compose textarea").inputValue()).includes("image_asset_id"), "בלי מזהה");
    await p.keyboard.press("Escape");
  });

  // ---------- יצירה + עורך וידאו ----------
  let vid = null;
  await step("יצירה: גלריית מודעות + סרטון חדש (תכנון לעריכה)", async () => {
    await p.goto(`${B}/dashboard/${biz}#create`, { waitUntil: "networkidle" });
    await settle(p, 800);
    assert((await p.locator(".ad-item").count()) >= 1, "גלריה ריקה");
    await p.fill("#v-idea", "סרטון בדיקה קצר");
    await p.locator("button", { hasText: "תכנון לעריכה" }).click();
    await p.waitForURL(/\/video\//, { timeout: 60000 });
    vid = p.url().match(/video\/([^/?#]+)/)[1];
    await settle(p, 1200);
    await checkPage(p, "video-editor");
  });
  for (const t of ["מדיה", "טקסט", "סצנה", "אודיו", "סגנון", "סער"]) {
    await step(`עורך וידאו: כלי ${t}`, async () => {
      await p.locator(".ed-rail button", { hasText: t }).click();
      await wait(400);
      assert(await p.locator(".ed-panel h3").count(), "פאנל ריק");
    });
  }
  await step("עורך וידאו: סצנות (בחירה, שכפול, מחיקה, הוספה, גרירה)", async () => {
    const clips = p.locator(".ed-clip");
    const n0 = await clips.count();
    assert(n0 >= 2, "אין סצנות");
    await clips.nth(1).click();
    await p.locator(".ed-tl-head button", { hasText: "שכפול" }).click();
    await wait(300);
    assert((await clips.count()) === n0 + 1, "שכפול לא עבד");
    await p.locator(".ed-tl-head button", { hasText: "מחיקה" }).click();
    await wait(300);
    assert((await clips.count()) === n0, "מחיקה לא עבדה");
    await p.locator(".ed-add").click();
    await wait(300);
    assert((await clips.count()) === n0 + 1, "הוספה לא עבדה");
    await clips.nth(0).dragTo(clips.nth(2));
    await wait(400);
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("Delete");
    await wait(1500);
    await p.locator(".ed-meta", { hasText: /נשמר/ }).waitFor({ timeout: 8000 });
  });
  await step("עורך וידאו: עריכת טקסט ומשך", async () => {
    await p.locator(".ed-rail button", { hasText: "טקסט" }).click();
    await p.locator(".ed-panel textarea").fill("טקסט בדיקה");
    await p.locator(".ed-seg button", { hasText: "באמצע" }).click();
    await p.locator(".ed-rail button", { hasText: "סצנה" }).click();
    const r = p.locator(".ed-panel input[type=range]").first();
    if (await r.isEnabled()) await r.fill("3");
    await p.locator(".ed-rail button", { hasText: "אודיו" }).click();
    await p.locator(".ed-chips button").first().click();
    await wait(1500);
  });
  await step("עורך וידאו: ייצוא (רינדור)", async () => {
    await p.locator(".ed-top .ed-primary").click();
    await p.locator(".ed-status .spinner").waitFor({ state: "detached", timeout: 240000 }).catch(() => {});
    await settle(p, 1000);
    const st = await p.locator(".ed-status").innerText();
    assert(!/נכשל|שגיאה/.test(st), st);
    assert(await p.locator(".ed-canvas video").count(), `אין סרטון אחרי ייצוא: ${st}`);
  });
  await step("עורך וידאו: שליחה לבעל העסק + פרסום", async () => {
    await p.locator(".ed-top button", { hasText: "לבעל העסק" }).click();
    await settle(p, 1200);
    await p.locator(".ed-top button", { hasText: "פרסום" }).click();
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    await p.keyboard.press("Escape");
  });

  // ---------- סטודיו ----------
  await step("סטודיו: כל הנושאים", async () => {
    await p.goto(`${B}/studio`, { waitUntil: "networkidle" });
    await settle(p, 600);
    await checkPage(p, "studio");
    const sections = await p.locator(".hub-section").count();
    assert(sections === 5, `${sections} נושאים`);
    for (const t of ["תמונות", "וידאו", "פרסום", "קמפיינים", "מוצרים", "הכל"]) {
      await p.locator(".hub-tabs button", { hasText: t }).click();
      await wait(200);
    }
  });
  const hubLinks = await (async () => {
    await p.goto(`${B}/studio`, { waitUntil: "networkidle" });
    await settle(p, 600);
    return p.$$eval("a.hub-item", (as) => as.map((a) => ({ href: a.getAttribute("href"), t: a.querySelector("b")?.textContent })));
  })();
  for (const l of hubLinks) {
    await step(`סטודיו → ${l.t}`, async () => {
      await p.goto(B + l.href, { waitUntil: "networkidle" });
      await settle(p, 900);
      await checkPage(p, `hub-${l.t}`);
    });
  }
  await step("סטודיו: כרטיסי סער פותחים את סער על הלקוח", async () => {
    await p.goto(`${B}/studio`, { waitUntil: "networkidle" });
    await settle(p, 600);
    const btns = p.locator("button.hub-item");
    const n = await btns.count();
    for (let i = 0; i < n; i++) {
      await btns.nth(i).click();
      await p.locator(".sd-compose textarea").waitFor({ timeout: 5000 });
      await p.keyboard.press("Escape");
      await wait(150);
    }
  });
  await step("קמפיין מאתר: נטען", async () => {
    await p.goto(`${B}/studio/site`, { waitUntil: "networkidle" });
    await checkPage(p, "studio-site");
  });

  // ---------- מוצר מהאתר בסטודיו: חיפוש, קמפיין, עיצוב ביחד ----------
  await step("סטודיו: חיפוש מוצר בראש העמוד", async () => {
    await p.evaluate((b) => localStorage.setItem("saar_dock_biz", b), biz);
    await p.goto(`${B}/studio`, { waitUntil: "networkidle" });
    await settle(p, 900);
    assert((await p.locator(".hub-find .pfind-item").count()) > 0, "אין מוצרים בחיפוש של הסטודיו");
    await p.locator(".hub-find .pfind-bar input").fill("לחם");
    await wait(900);
    const n = await p.locator(".hub-find .pfind-item").count();
    assert(n >= 1, "החיפוש לא מצא לחם");
    await p.locator(".hub-find .pfind-item").first().click();
    await p.waitForURL(/\/studio\/product\?b=.+&p=/, { timeout: 10000 });
    await settle(p, 900);
    await checkPage(p, "studio-product");
    assert((await p.locator("h1").innerText()).trim().length > 1, "אין שם מוצר");
    assert((await p.locator(".pstudio-card").count()) === 3, "חסרים כרטיסי פעולה");
  });
  await step("מוצר מהאתר: מוצר אחר מהחיפוש בתחתית", async () => {
    const cur = p.url();
    const other = p.locator(".pfind-item:not(.on)").first();
    if (await other.count()) {
      await other.click();
      await p.waitForURL((u) => String(u) !== cur, { timeout: 10000 });
      await settle(p, 800);
      await p.goBack({ waitUntil: "networkidle" });
      await settle(p, 800);
    }
  });
  await step("מוצר מהאתר: קמפיין שולח לסער עם מטרה ותקציב", async () => {
    await p.locator(".pstudio-goal label", { hasText: "וואטסאפ" }).click();
    await p.locator(".pstudio-card input[type=number]").fill("60");
    await p.locator(".pstudio-card button", { hasText: "תכין קמפיין" }).click();
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    await p.locator(".sd-msgs .bubble.me", { hasText: "תעשה קמפיין למוצר" }).waitFor({ timeout: 10000 });
    const t = await p.locator(".sd-msgs .bubble.me").last().innerText();
    assert(t.includes("60 ₪") && t.includes("וואטסאפ"), `בקשה: ${t.slice(0, 160)}`);
    await p.locator(".sd-msgs .typing").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
    await p.keyboard.press("Escape");
    await wait(300);
  });
  await step("מוצר מהאתר: עיצוב ביחד פותח את העורך עם המוצר", async () => {
    await p.locator(".pstudio-card .row button", { hasText: "סטורי" }).click();
    await p.locator("a.btn", { hasText: "העורך" }).click();
    await p.waitForURL(/\/design\?product=/, { timeout: 10000 });
    await settle(p, 1500);
    await checkPage(p, "editor-product");
    await p.locator(".dchat").waitFor({ timeout: 8000 });
    assert((await p.locator(".dchat-b.ai").count()) >= 1, "אין הודעת פתיחה מסער");
    assert((await p.locator(".ed-sizes button.on, .ed-sizes button[aria-pressed=true]").first().innerText()).includes("9:16"), "הגודל לא עבר");
  });
  const headline = async () => {
    await p.locator(".ed-rail button", { hasText: "טקסט" }).click();
    await wait(300);
    const v = await p.locator(".ed-panel textarea").first().inputValue();
    await p.locator(".ed-rail button", { hasText: "סער" }).click();
    await wait(300);
    return v;
  };
  await step("עיצוב ביחד: סער משנה כותרת, ביטול מחזיר", async () => {
    const before = await headline();
    await p.locator(".dchat-quick button", { hasText: "כותרת" }).click();
    await p.locator(".dchat-applied").last().waitFor({ timeout: 30000 });
    assert((await headline()) === "טרי מהתנור", "הכותרת לא השתנתה");
    await p.locator(".dchat-applied button", { hasText: "ביטול" }).last().click();
    await wait(300);
    assert((await headline()) === before, "הביטול לא החזיר");
  });
  await step("עיצוב ביחד: 3 כיוונים ובחירה בלחיצה", async () => {
    await p.locator(".dchat-in textarea").fill("תציע 3 כיוונים שונים");
    await p.keyboard.press("Enter");
    await p.locator(".dchat-opts").last().waitFor({ timeout: 30000 });
    const opts = p.locator(".dchat-opts").last().locator("button");
    assert((await opts.count()) === 3, "לא 3 חלופות");
    await opts.nth(1).click();
    await wait(300);
    assert((await headline()) === "נאפה בשבילך", "החלופה לא הופעלה");
    await shot(p, "design-together");
  });
  await step("עיצוב ביחד: כפתור קמפיין שומר ושולח לסער", async () => {
    await p.locator(".ed-top button", { hasText: "קמפיין" }).click();
    await p.locator(".saar-dock").waitFor({ timeout: 15000 });
    await p.locator(".sd-msgs .bubble.me", { hasText: "image_asset_id" }).waitFor({ timeout: 15000 });
    await p.locator(".sd-msgs .typing").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
    await wait(600);
    await p.keyboard.press("Escape");
  });

  // ---------- סער צף ----------
  await step("סער צף: Ctrl+K, בחירת לקוח, פקודה מהירה, שליחה", async () => {
    await p.goto(`${B}/dashboard`, { waitUntil: "networkidle" });
    await p.keyboard.press("Control+k");
    await p.locator(".saar-dock").waitFor({ timeout: 5000 });
    const sel = p.locator(".sd-title select");
    await sel.selectOption({ label: "מאפיית השדה" });
    await wait(600);
    await p.locator(".sd-quick button").first().click();
    await p.locator(".sd-compose textarea").fill("היי");
    await p.keyboard.press("Enter");
    await p.locator(".sd-msgs .typing").waitFor({ state: "detached", timeout: 60000 }).catch(() => {});
    await wait(800);
    assert(/בשמחה|✓/.test(await p.locator(".sd-msgs .bubble.agent").last().innerText()), "אין תשובה");
    await p.keyboard.press("Escape");
  });

  // ---------- צוות, הגדרות, מדריך, דוח ----------
  await step("צוות: הזמנה, קישור איפוס, יומן", async () => {
    await p.goto(`${B}/dashboard/team`, { waitUntil: "networkidle" });
    await checkPage(p, "team");
    await p.locator("form.row input").fill("new@example.com");
    await p.locator("form.row button[type=submit]").click();
    await p.locator(".linkbox code").first().waitFor({ timeout: 8000 });
    await p.locator("button", { hasText: "קישור איפוס" }).first().click();
    await wait(800);
    assert((await p.locator(".card", { hasText: "יומן פעולות" }).locator("tbody tr").count()) > 0, "יומן ריק");
  });
  await step("צוות: שינוי סיסמה עם סיסמה נוכחית שגויה מציג שגיאה", async () => {
    p.__allow = [/\/api\/admin\/team/];
    await p.fill("input[name=current]", "wrong-pass-123");
    await p.fill("input[name=password]", "new-pass-12345");
    await p.locator(".pwform button[type=submit]").click();
    await p.locator(".err").first().waitFor({ timeout: 8000 });
    p.__allow = [];
  });
  await step("הגדרות", async () => {
    await p.goto(`${B}/dashboard/setup`, { waitUntil: "networkidle" });
    await checkPage(p, "setup");
  });
  await step("מדריך: כל הפרקים, תמונות וסרטונים", async () => {
    await p.goto(`${B}/dashboard/guide`, { waitUntil: "networkidle" });
    await p.locator("button", { hasText: "לפתוח הכל" }).click();
    await wait(800);
    await p.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 80));
      }
    });
    await wait(1500);
    await checkPage(p, "guide");
    const chapters = await p.locator(".g-ch").count();
    assert(chapters >= 18, `${chapters} פרקים`);
    const vids = await p.$$eval(".g-fig video", (vs) => vs.map((v) => v.getAttribute("src")));
    for (const v of vids) {
      const r = await desk.request.get(B + v);
      assert(r.status() === 200, `סרטון ${v}: ${r.status()}`);
    }
    await p.fill(".g-tools input", "סיסמה");
    await wait(300);
    assert((await p.locator(".g-ch").count()) >= 1, "חיפוש לא מצא");
  });
  await step("דף לקוח חי (דוח)", async () => {
    const info = await (await desk.request.get(`${B}/api/admin/businesses/${biz}/onboarding`)).json();
    assert(info.report_url, "אין קישור דוח");
    await p.goto(info.report_url.replace(/^https?:\/\/[^/]+/, B), { waitUntil: "networkidle" });
    await checkPage(p, "report");
  });
  await step("API: בריאות ו-cron", async () => {
    const h = await (await desk.request.get(B + "/api/health")).json();
    assert(h.ok, JSON.stringify(h));
    const c = await desk.request.get(B + "/api/cron?job=daily", { headers: { authorization: "Bearer qa-cron" } });
    assert(c.status() === 200, `cron ${c.status()}`);
    const cj = await c.json();
    const errs = Object.entries(cj).filter(([k, v]) => /error/.test(k) && v);
    assert(!errs.length, JSON.stringify(errs));
  });
  // ---------- בעל העסק: הזמנה מכרטיס הלקוח, ורואה רק את העסק שלו ----------
  let ownerLink = null;
  await step("גישה לבעל העסק: הזמנה מחיבורים", async () => {
    await p.goto(`${B}/dashboard/${biz}#connections`, { waitUntil: "networkidle" });
    const card = p.locator(".owner-access");
    await card.locator("input[type=email]").fill("owner-qa@example.com");
    await card.locator("button[type=submit]").click();
    await card.locator(".oa-link input").waitFor({ timeout: 10000 });
    ownerLink = await card.locator(".oa-link input").inputValue();
    assert(/\/signup\?invite=/.test(ownerLink), ownerLink);
    await shot(p, "owner-access");
  });
  const own = await br.newContext({ viewport: { width: 1440, height: 900 } });
  const op = await own.newPage();
  watch(op, "owner");
  op.__allow = [/\/api\/admin\/attention/];
  await step("בעל העסק: הרשמה מהקישור ונכנס לעסק שלו", async () => {
    await op.goto(ownerLink, { waitUntil: "networkidle" });
    assert((await op.locator("h1, .auth-title").first().innerText()).includes("מאפיית השדה"), "שם העסק לא מופיע בהרשמה");
    await op.fill("input[name=name]", "יוסי בעלים");
    await op.fill("input[name=password]", "owner-qa-pass-1");
    await op.click("button[type=submit]");
    await op.waitForURL(new RegExp(`/dashboard/${biz}`), { timeout: 15000 });
    await settle(op, 900);
    await op.locator(".ask textarea").waitFor({ timeout: 10000 });
    await op.screenshot({ path: path.join(OUT, "owner-home.png") });
  });
  await step("בעל העסק: בלי מסכי סוכנות, בלי עלויות, ובלי עסקים אחרים", async () => {
    assert(!(await op.locator(".rail-bottom a", { hasText: "כל הלקוחות" }).count()), "רואה כל הלקוחות");
    assert(!(await op.locator(".bizbar .chip", { hasText: "עלות" }).count()), "רואה עלות");
    await op.goto(`${B}/dashboard`, { waitUntil: "networkidle" });
    assert(op.url().includes(`/dashboard/${biz}`), `לא הופנה לעסק שלו: ${op.url()}`);
    await op.goto(`${B}/dashboard/team`, { waitUntil: "networkidle" });
    assert(op.url().includes(`/dashboard/${biz}`), "נכנס לצוות");
    const st = await op.evaluate(async () => {
      const all = await (await fetch("/api/admin/businesses")).json();
      const att = (await fetch("/api/admin/attention")).status;
      return { n: all.businesses.length, att };
    });
    assert(st.n === 1 && st.att === 403, JSON.stringify(st));
    await op.goto(`${B}/dashboard/${biz}#connections`, { waitUntil: "networkidle" });
    await settle(op, 500);
    assert(!(await op.locator(".owner-access").count()), "רואה את ניהול הגישה");
    await op.goto(`${B}/dashboard/${biz}#file`, { waitUntil: "networkidle" });
    await settle(op, 500);
    await checkPage(op, "owner-file");
    await op.goto(`${B}/studio`, { waitUntil: "networkidle" });
    await settle(op, 700);
    await checkPage(op, "owner-studio");
  });
  await step("בעל העסק: ביטול בקשת אישור מהמסך", async () => {
    await op.goto(`${B}/dashboard/${biz}#approvals`, { waitUntil: "networkidle" });
    await settle(op, 700);
    const rows = op.locator("tr", { has: op.locator("button", { hasText: "ביטול" }) });
    const before = await rows.count();
    assert(before > 0, "אין בקשות ממתינות");
    await rows.first().locator("button", { hasText: "ביטול" }).click();
    await op.waitForFunction((n) => document.querySelectorAll("tr button.ghost.sm").length < n * 2, before, { timeout: 30000 }).catch(() => {});
    await settle(op, 800);
    assert((await rows.count()) === before - 1, `עדיין ${await rows.count()} מתוך ${before}`);
  });
  await own.close();

  await step("יציאה", async () => {
    await p.goto(`${B}/dashboard`, { waitUntil: "networkidle" });
    await p.locator(".rail-bottom form button").click();
    await p.waitForURL(/\/login|\/$/, { timeout: 8000 });
  });

  // ---------- טלפון ----------
  const mob = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mp = await mob.newPage();
  watch(mp, "mobile");
  mp.__allow = [];
  await step("טלפון: כניסה", async () => {
    await mp.goto(B + "/login", { waitUntil: "networkidle" });
    await mp.fill("input[name=email]", "dana@example.com");
    await mp.fill("input[name=password]", "guide-demo-pass");
    await mp.click("button[type=submit]");
    await mp.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
  });
  const mobilePages = [
    ["/dashboard", "לקוחות"],
    [`/dashboard/${biz}`, "כרטיס"],
    [`/dashboard/${biz}#products`, "מוצרים"],
    [`/dashboard/${biz}#create`, "יצירה"],
    [`/dashboard/${biz}#connections`, "חיבורים"],
    [`/dashboard/${biz}/design`, "עורך מודעות"],
    ...(vid ? [[`/dashboard/${biz}/video/${vid}`, "עורך וידאו"]] : []),
    ["/studio", "סטודיו"],
    ["/dashboard/team", "צוות"],
    ["/dashboard/setup", "הגדרות"],
    ["/dashboard/guide", "מדריך"],
    ["/", "דף הבית"],
  ];
  for (const [u, n] of mobilePages) {
    await step(`טלפון: ${n}`, async () => {
      await mp.goto(B + u, { waitUntil: "networkidle" });
      await settle(mp, 900);
      await checkPage(mp, `m-${n}`);
      await mp.screenshot({ path: path.join(OUT, `m-${n}.png`) });
    });
  }
  await step("טלפון: סער צף נפתח במסך מלא ושולח", async () => {
    await mp.goto(`${B}/dashboard/${biz}`, { waitUntil: "networkidle" });
    await mp.locator(".tab-saar").tap();
    await mp.locator(".saar-dock").waitFor({ timeout: 5000 });
    const box = await mp.locator(".saar-dock").boundingBox();
    assert(box && box.width >= 380, "לא במסך מלא");
    await mp.locator(".sd-x").tap();
  });
  await step("טלפון: עורך וידאו, סרגל כלים תחתון", async () => {
    if (!vid) throw new Error("אין סרטון");
    await mp.goto(`${B}/dashboard/${biz}/video/${vid}`, { waitUntil: "networkidle" });
    await settle(mp, 800);
    for (const t of ["מדיה", "טקסט", "סצנה", "אודיו"]) {
      await mp.locator(".ed-tabbar button", { hasText: t }).tap();
      await wait(250);
    }
    assert(await mp.locator(".ed-tabbar").isVisible(), "סרגל לא גלוי");
  });

  await br.close();
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ results, issues }, null, 2));
  console.log(`\n=== ${results.length - failed.length}/${results.length} שלבים עברו · ${issues.length} תקלות שנתפסו ===`);
  for (const f of failed) console.log(`✗ ${f.name}: ${f.error}`);
  const grouped = {};
  for (const i of issues) {
    const k = `${i.kind} | ${i.detail}`;
    grouped[k] = grouped[k] ?? { ...i, n: 0, steps: new Set() };
    grouped[k].n++;
    grouped[k].steps.add(i.step);
  }
  for (const g of Object.values(grouped)) console.log(`! [${g.kind}] ×${g.n} ${g.detail} — ${[...g.steps].slice(0, 3).join(" / ")}`);
})();
