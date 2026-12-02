import { Outbox, sendProactive } from "../channels/outbox";
import * as repo from "../db/repo";
import { adStatuses, campaignInsights } from "../meta/ads";
import { publishPost } from "../meta/publish";
import { packageOf } from "../packages";
import { clientReportUrl } from "../report";
import { notifyTeam } from "./approvals";
import { sendLeadFollowups } from "./leads";

/**
 * עבודות יזומות שהקרון מריץ: תזכורות, פוסטים מתוזמנים, מעקב לידים, התראות, סטטוס אישור מודעות, דוחות.
 * כל פריט מטופל בנפרד: כשל אצל לקוח אחד לא עוצר את האחרים, ונרשם לצוות.
 */

const inWindow = (b: repo.Business) => !!b.last_inbound_at && Date.now() - Date.parse(b.last_inbound_at) < 23.5 * 3600 * 1000;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ils = (n: number) => `${Math.round(n).toLocaleString("he-IL")} ₪`;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });

async function forEachBusiness(fn: (b: repo.Business) => Promise<void>, label: string) {
  const errors: string[] = [];
  for (const b of await repo.listBusinesses()) {
    try {
      await fn(b);
    } catch (e) {
      errors.push(`${b.name}: ${errText(e)}`);
      await notifyTeam(b, `${label} נכשל: ${errText(e)}`).catch(() => {});
    }
  }
  return errors;
}

// ---------- תזכורות ----------

/** businessId: הרצה ממוקדת (אחרי הודעה של בעל העסק), כדי שתזכורות לא יחכו לקרון היומי */
export async function runReminders(businessId?: string) {
  let sent = 0;
  let failed = 0;
  for (const t of await repo.dueReminders(businessId)) {
    if (!(await repo.claimTask(t.id))) continue; // מישהו אחר כבר שולח
    const b = await repo.getBusiness(t.business_id);
    if (!b) continue;
    try {
      await sendProactive(b, `⏰ תזכורת: ${t.text}`, { kind: "reminder", params: [t.text] });
      await repo.finishTask(t.id, true);
      sent++;
    } catch (e) {
      await repo.finishTask(t.id, false);
      failed++;
      await notifyTeam(b, `תזכורת לא נשלחה ("${t.text}"): ${errText(e)}`).catch(() => {});
    }
  }
  return { reminders_sent: sent, reminders_failed: failed };
}

// ---------- דוח שבועי ----------

export async function weeklyReport(b: repo.Business): Promise<{ text: string; summary: string } | null> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const campaigns = (await repo.listCampaigns(b.id)).filter((c) => c.status !== "paused" || Date.now() - Date.parse(c.created_at) < 14 * 86400000);
  const leads = await repo.listLeads(b.id, since);
  const work = await repo.workSummary(b.id, since);
  if (!campaigns.length && !leads.length && !work.ads && !work.posts) return null;

  let spend = 0;
  let results = 0;
  const rows: string[] = [];
  for (const c of campaigns) {
    const s = await campaignInsights(c.meta_campaign_id ?? "demo_", "last_7d");
    spend += s.spend;
    results += s.results;
    rows.push(
      s.demo
        ? `• ${c.name}: עוד לא מחובר ל-Meta`
        : `• ${c.name}: ${ils(s.spend)} · ${s.results} פניות${s.cost_per_result ? ` · ${ils(s.cost_per_result)} לפנייה` : ""}`,
    );
  }
  const deals = await repo.leadStats(b.id, since);
  const lines = [`📊 *הסיכום השבועי · ${b.name}*`, ""];
  // השורה הראשונה היא מה שבעל העסק באמת רוצה לדעת: כמה עלה כל לקוח
  if (deals.won) lines.push(`💰 *${deals.won} עסקאות נסגרו*${deals.revenue ? ` · ${ils(deals.revenue)}` : ""}${spend ? ` · ${ils(spend / deals.won)} פרסום לכל עסקה` : ""}`, "");
  if (rows.length) lines.push(...rows, `סה"כ: ${ils(spend)} פרסום · ${results} פניות · ${leads.length} לידים מטפסים`, "");
  const did = [
    work.ads && `🎨 ${work.ads} מודעות${work.videos ? ` ו-${work.videos} סרטונים` : ""}`,
    work.posts && `📱 ${work.posts} פוסטים פורסמו`,
    leads.length && `🔥 ${leads.length} לידים הועברו אליך בזמן אמת`,
    work.paused && `⏸️ ${work.paused} קמפיינים נעצרו כדי לחסוך כסף`,
  ].filter(Boolean);
  if (did.length) lines.push("*מה עשיתי השבוע:*", ...did.map((d) => `• ${d}`), "");
  if (!deals.won && (leads.length || results)) lines.push("כמה מהפניות הפכו ללקוחות? ספר/י לי, וכך Meta לומדת להביא עוד לקוחות כאלה.");
  const link = clientReportUrl(b.id);
  if (link) lines.push(`📈 הדוח המלא: ${link}`);
  lines.push('רוצה המלצות לשבוע הבא? כתבו לי "מה היית משפר?"');
  const summary = deals.won ? `${deals.won} עסקאות, ${ils(spend)} פרסום` : `${results} פניות, ${leads.length} לידים`;
  return { text: lines.join("\n"), summary };
}

export async function runWeeklyReports() {
  let sent = 0;
  const errors = await forEachBusiness(async (b) => {
    if (b.settings.weekly_report === false || !b.owner_phones.length) return;
    if (!(await repo.claimEvent(`weekly:${b.id}:${today()}`))) return;
    const r = await weeklyReport(b);
    if (!r) return;
    await sendProactive(b, r.text, { kind: "report", params: [r.summary, clientReportUrl(b.id) ?? "-"] });
    sent++;
  }, "דוח שבועי");
  return { reports_sent: sent, report_errors: errors.length };
}

// ---------- התראות ----------

/** עלות לתוצאה פי 2 מהממוצע, או הוצאה בלי תוצאות. עם כפתור "עצור עכשיו" שמבוצע בקוד */
export async function runAnomalyChecks() {
  let alerts = 0;
  const errors = await forEachBusiness(async (b) => {
    for (const c of await repo.listCampaigns(b.id)) {
      if (c.status !== "active" || !c.meta_campaign_id) continue;
      const [y, week] = await Promise.all([campaignInsights(c.meta_campaign_id, "yesterday"), campaignInsights(c.meta_campaign_id, "last_7d")]);
      if (y.demo) continue;
      const avg = week.cost_per_result;
      const ageDays = (Date.now() - Date.parse(c.created_at)) / 86400000;
      let issue: string | null = null;
      if (ageDays >= 3 && avg && y.cost_per_result && y.cost_per_result > avg * 2)
        issue = `העלות לפנייה אתמול הייתה ${ils(y.cost_per_result)}, פי ${(y.cost_per_result / avg).toFixed(1)} מהממוצע השבועי (${ils(avg)})`;
      else if (ageDays >= 3 && y.spend > c.daily_budget * 0.8 && y.results === 0) issue = `הוצאו אתמול ${ils(y.spend)} בלי אף פנייה`;
      if (!issue || !(await repo.claimEvent(`alert:${c.id}:${today()}`))) continue;
      await sendProactive(b, `⚠️ *${c.name}*: ${issue}.\nלעצור עד שנבדוק, או להשאיר?`, {
        kind: "alert",
        params: [c.name, issue],
        buttons: [{ id: `pause:${c.id}`, title: "⏸️ עצור עכשיו" }, { id: `keep:${c.id}`, title: "להשאיר" }],
        quickReplies: [`pause:${c.id}`, `keep:${c.id}`],
      });
      alerts++;
    }
  }, "בדיקת חריגות");
  return { alerts, alert_errors: errors.length };
}

/**
 * אופטימיזציה יומית, לפי שיטות העבודה של כלים כמו Birch/Madgicx, עם הגנות לתקציב קטן:
 *  - מודעה מפסידה: הוציאה לפחות פי 2 מהעלות הממוצעת לפנייה, בלי תוצאות או ביוקר פי 2, כשיש מודעה אחרת שעובדת → הצעה לעצור אותה (בכפתור)
 *  - שחיקה: תדירות מעל 4 בשבוע → הצעה לגרסאות חדשות
 *  - מנצח: הקמפיין מוגבל בתקציב (מוציא כמעט הכל) וזול ב-15% מהממוצע החודשי, עם 10+ תוצאות → הצעה להעלות 20% (באישור)
 * אף פעולה לא מתבצעת בלי לחיצה של בעל העסק.
 */
export async function runOptimizer() {
  const { adInsights } = await import("../meta/ads");
  const week = new Date().toISOString().slice(0, 10).replace(/-\d\d$/, "") + "-w" + Math.floor(new Date().getUTCDate() / 7);
  let suggestions = 0;
  const errors = await forEachBusiness(async (b) => {
    for (const c of await repo.listCampaigns(b.id)) {
      if (c.status !== "active" || !c.meta_campaign_id || c.meta_campaign_id.startsWith("demo_")) continue;
      if ((Date.now() - Date.parse(c.created_at)) / 86400000 < 3) continue; // עדיין בלמידה
      const [w, m, y, ads] = await Promise.all([
        campaignInsights(c.meta_campaign_id, "last_7d"),
        campaignInsights(c.meta_campaign_id, "last_30d"),
        campaignInsights(c.meta_campaign_id, "yesterday"),
        adInsights(c.meta_campaign_id, "last_7d"),
      ]);
      const avg = w.cost_per_result;
      // 1. מודעה מפסידה
      if (avg && ads.length >= 2 && ads.some((a) => a.results > 0)) {
        for (const a of ads) {
          const enoughData = a.spend >= Math.max(avg * 2, 40);
          const losing = a.results === 0 || (a.cost_per_result != null && a.cost_per_result > avg * 2);
          if (!enoughData || !losing || !(await repo.claimEvent(`loser:${a.ad_id}`))) continue;
          const why = a.results === 0 ? `הוציאה ${ils(a.spend)} בשבוע בלי אף פנייה` : `עולה ${ils(a.cost_per_result!)} לפנייה, פי ${(a.cost_per_result! / avg).toFixed(1)} מהממוצע`;
          await sendProactive(b, `📉 בקמפיין *${c.name}* יש מודעה שלא עובדת: "${a.ad_name}" ${why}.\nהמודעות האחרות מביאות פניות ב-${ils(avg)} בממוצע. לעצור רק אותה, כדי שהתקציב ילך למה שעובד?`, {
            kind: "alert",
            params: [c.name, `מודעה חלשה: ${why}`],
            buttons: [{ id: `adpause:${a.ad_id}:${c.id}`, title: "⏸️ לעצור את המודעה" }, { id: `keep:${c.id}`, title: "להשאיר" }],
          });
          suggestions++;
        }
      }
      // 2. שחיקה
      const tired = ads.filter((a) => a.frequency > 4);
      if (tired.length && (await repo.claimEvent(`fatigue:${c.id}:${week}`))) {
        await sendProactive(b, `🔁 הקהל של *${c.name}* כבר ראה את המודעות בממוצע ${Math.max(...tired.map((a) => a.frequency)).toFixed(1)} פעמים. זה הזמן לגרסאות חדשות לפני שהעלות עולה. להכין 3 גרסאות חדשות?`, {
          kind: "alert",
          params: [c.name, "המודעות נשחקו"],
          quickReplies: ["כן, תכין גרסאות חדשות", "לא עכשיו"],
        });
        suggestions++;
      }
      // 3. מנצח: מוגבל בתקציב וזול מהממוצע
      const limited = y.spend >= c.daily_budget * 0.9;
      const cheaper = w.cost_per_result && m.cost_per_result && w.cost_per_result <= m.cost_per_result * 0.85;
      if (limited && cheaper && w.results >= 10) {
        const to = Math.round(c.daily_budget * 1.2);
        const max = b.settings.max_daily_budget;
        if ((!max || to <= max) && (await repo.claimEvent(`scale:${c.id}:${week}`))) {
          const action = await repo.createPending(b.id, "budget_change", { campaign_id: c.id, campaign_name: c.name, from: c.daily_budget, to });
          const { describeAction, approvalButtons } = await import("./approvals");
          await sendProactive(
            b,
            `🚀 *${c.name}* עובד טוב: ${w.results} פניות בשבוע ב-${ils(w.cost_per_result!)} לפנייה (זול ב-${Math.round((1 - w.cost_per_result! / m.cost_per_result!) * 100)}% מהממוצע), והוא מנצל את כל התקציב.\nמציע להעלות ב-20%, הדרגתי כדי לא לאפס את הלמידה:\n\n${describeAction(action)}`,
            { kind: "alert", params: [c.name, `הצעה להעלות תקציב ל-${ils(to)}`], buttons: approvalButtons(action.id, "✅ להעלות") },
          );
          suggestions++;
        }
      }
    }
  }, "אופטימיזציה");
  return { optimizer_suggestions: suggestions, optimizer_errors: errors.length };
}

/** סטטוס אישור המודעות ב-Meta: מודיעים כשאושרו או נדחו (פעם אחת לכל שינוי) */
export async function runAdReviewChecks() {
  let notices = 0;
  const errors = await forEachBusiness(async (b) => {
    for (const c of await repo.listCampaigns(b.id)) {
      if (c.status !== "active" || !c.meta_campaign_id || c.meta_campaign_id.startsWith("demo_")) continue;
      if (Date.now() - Date.parse(c.created_at) > 14 * 86400000) continue;
      const ads = await adStatuses(c.meta_campaign_id);
      const rejected = ads.filter((a) => a.status === "DISAPPROVED" || a.status === "WITH_ISSUES");
      const approved = ads.filter((a) => a.status === "ACTIVE");
      for (const a of rejected) {
        if (!(await repo.claimEvent(`adreview:${a.id}:${a.status}`))) continue;
        await sendProactive(b, `🚫 Meta דחתה מודעה בקמפיין "${c.name}".\nהסיבה: ${a.reason ?? "לא צוינה"}\nאכין גרסה מתוקנת? כתבו "תתקני".`, {
          kind: "alert",
          params: [c.name, `מודעה נדחתה: ${a.reason ?? "לא צוינה סיבה"}`],
        });
        notices++;
      }
      if (approved.length && !rejected.length && (await repo.claimEvent(`adreview:${c.id}:approved`))) {
        await sendProactive(b, `✅ המודעות של "${c.name}" אושרו ב-Meta ורצות. בימים הראשונים Meta לומדת את הקהל, אעדכן כשיהיו נתונים.`);
        notices++;
      }
    }
  }, "בדיקת אישור מודעות");
  return { ad_review_notices: notices, ad_review_errors: errors.length };
}

// ---------- מעקב לידים, פוסטים, תוכן ----------

export async function runLeadFollowups() {
  let asked = 0;
  const errors = await forEachBusiness(async (b) => {
    if (!b.owner_phones.length) return;
    asked += await sendLeadFollowups(b, new Outbox(b, "whatsapp"), inWindow(b));
  }, "מעקב לידים");
  return { lead_followups: asked, followup_errors: errors.length };
}

/** מחיקת לידים ישנים לפי מדיניות השמירה */
export async function runLeadRetention() {
  return { leads_purged: await repo.purgeOldLeads() };
}

/** מפרסם פוסטים מאושרים שהגיע יומם. תפיסה אטומית לפני פרסום, כדי שקרון כפול לא יפרסם פעמיים */
export async function runScheduledPosts() {
  let published = 0;
  let failed = 0;
  for (const p of await repo.duePosts()) {
    if (!(await repo.claimPost(p.id))) continue;
    const b = await repo.getBusiness(p.business_id);
    if (!b) continue;
    try {
      const img = p.asset_id ? (await repo.getAsset(p.asset_id, b.id))?.data : undefined;
      const r = await publishPost(b.meta, { text: p.text, image_asset_id: p.asset_id ?? undefined, platforms: p.platforms }, img);
      await repo.markPost(p.id, "published", r);
      await repo.logActivity(b.id, "post", { scheduled: true, demo: r.demo });
      published++;
      await sendProactive(b, `${r.demo ? "🧪 (הדגמה, הדף עוד לא מחובר) " : "✅ "}פורסם היום מלוח התוכן:\n${p.text.split("\n")[0].slice(0, 80)}`).catch(() => {});
    } catch (e) {
      await repo.markPost(p.id, "failed", { error: errText(e) });
      failed++;
      await notifyTeam(b, `פרסום פוסט מתוזמן נכשל: ${errText(e)}`).catch(() => {});
    }
  }
  return { posts_published: published, posts_failed: failed };
}

export async function runContentNudges() {
  let sent = 0;
  await forEachBusiness(async (b) => {
    if (!packageOf(b).features.content_calendar || !b.owner_phones.length) return;
    if (!(await repo.claimEvent(`nudge:${b.id}:${today()}`))) return;
    await sendProactive(b, '📅 שבוע חדש! להכין את לוח התוכן לשבוע הקרוב? כתבו "לוח תוכן" ואשלח הצעה לאישור.');
    sent++;
  }, "תזכורת לוח תוכן");
  return { content_nudges: sent };
}

/** בתחילת כל חודש: קישור לדוח החודשי של החודש שעבר */
export async function runMonthlyReports() {
  const ilDay = Number(today().slice(8, 10));
  // ב-1 לחודש, או בימים הבאים אם ה-1 נפל בשבת/חג (claimEvent מבטיח פעם אחת בחודש)
  if (ilDay > 4) return { monthly_reports: 0 };
  let sent = 0;
  await forEachBusiness(async (b) => {
    const link = clientReportUrl(b.id, "previous");
    if (!link || !b.owner_phones.length) return;
    if (!(await repo.claimEvent(`monthly:${b.id}:${today().slice(0, 7)}`))) return;
    await sendProactive(b, `🗓️ הדוח החודשי שלך מוכן: מה הושקע, כמה פניות ועסקאות, ומה עשינו החודש.\n${link}`, {
      kind: "report",
      params: ["הדוח החודשי", link],
    });
    sent++;
  }, "דוח חודשי");
  return { monthly_reports: sent };
}
