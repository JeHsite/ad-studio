import { Outbox, sendProactive } from "../channels/outbox";
import * as repo from "../db/repo";
import { campaignInsights } from "../meta/ads";
import { publishPost } from "../meta/publish";
import { packageOf } from "../packages";
import { sendLeadFollowups } from "./leads";

const inWindow = (b: repo.Business) => !!b.last_inbound_at && Date.now() - Date.parse(b.last_inbound_at) < 23.5 * 3600 * 1000;

/**
 * עבודות יזומות שהקרון מריץ. כאן הסוכן לא מחכה שישאלו אותו:
 * תזכורות בזמן, דוח שבועי, והתראה כשמשהו משתבש בקמפיין.
 */

export async function runReminders() {
  let sent = 0;
  for (const t of await repo.dueReminders()) {
    const b = await repo.getBusiness(t.business_id);
    if (!b) continue;
    await sendProactive(b, `⏰ תזכורת: ${t.text}`);
    await repo.setTaskStatus(t.id, b.id, "sent");
    sent++;
  }
  return { sent };
}

const ils = (n: number) => `${Math.round(n).toLocaleString("he-IL")} ₪`;

export async function weeklyReport(b: repo.Business): Promise<string | null> {
  const campaigns = (await repo.listCampaigns(b.id)).filter((c) => c.status !== "paused" || Date.now() - Date.parse(c.created_at) < 14 * 86400000);
  const leads = await repo.listLeads(b.id, new Date(Date.now() - 7 * 86400000).toISOString());
  if (!campaigns.length && !leads.length) return null;
  const lines = [`📊 *סיכום שבועי · ${b.name}*`, ""];
  let spend = 0;
  let results = 0;
  for (const c of campaigns) {
    const s = await campaignInsights(c.meta_campaign_id ?? "demo_", "last_7d");
    spend += s.spend;
    results += s.results;
    lines.push(
      s.demo
        ? `• ${c.name}: מצב הדגמה (לא מחובר ל-Meta)`
        : `• ${c.name}: ${ils(s.spend)} · ${s.results} תוצאות${s.cost_per_result ? ` · ${ils(s.cost_per_result)} לתוצאה` : ""} · CTR ${s.ctr.toFixed(2)}%`,
    );
  }
  lines.push("", `סה"כ: ${ils(spend)} · ${results} תוצאות · ${leads.length} לידים`);
  const deals = await repo.leadStats(b.id, new Date(Date.now() - 7 * 86400000).toISOString());
  if (deals.won) lines.push(`💰 ${deals.won} עסקאות נסגרו${deals.revenue ? ` · ${ils(deals.revenue)} הכנסות` : ""}${spend ? ` · ${ils(spend / deals.won)} לעסקה` : ""}`);
  else if (leads.length) lines.push("עוד לא סומנו עסקאות שנסגרו. כשליד סוגר, ספרו לי: ככה Meta לומדת להביא לידים טובים יותר.");
  lines.push("", 'רוצה המלצות לשבוע הבא? כתבו לי "מה היית משפר?"');
  return lines.join("\n");
}

export async function runWeeklyReports() {
  let sent = 0;
  for (const b of await repo.listBusinesses()) {
    if (b.settings.weekly_report === false || !b.owner_phones.length) continue;
    const text = await weeklyReport(b);
    if (text) {
      await sendProactive(b, text);
      sent++;
    }
  }
  return { sent };
}

/** התראה: עלות לתוצאה היום כפולה מהממוצע השבועי, או הוצאה בלי תוצאות */
export async function runAnomalyChecks() {
  let alerts = 0;
  for (const b of await repo.listBusinesses()) {
    for (const c of await repo.listCampaigns(b.id)) {
      if (c.status !== "active" || !c.meta_campaign_id) continue;
      const [today, week] = await Promise.all([campaignInsights(c.meta_campaign_id, "yesterday"), campaignInsights(c.meta_campaign_id, "last_7d")]);
      if (today.demo) continue;
      const avg = week.cost_per_result;
      const ageDays = (Date.now() - Date.parse(c.created_at)) / 86400000;
      let msg: string | null = null;
      if (ageDays >= 3 && avg && today.cost_per_result && today.cost_per_result > avg * 2)
        msg = `⚠️ בקמפיין "${c.name}" העלות לתוצאה אתמול הייתה ${ils(today.cost_per_result)}, פי ${(today.cost_per_result / avg).toFixed(1)} מהממוצע השבועי (${ils(avg)}). רוצה שאבדוק מה קרה?`;
      else if (ageDays >= 3 && today.spend > c.daily_budget * 0.8 && today.results === 0)
        msg = `⚠️ הקמפיין "${c.name}" הוציא אתמול ${ils(today.spend)} בלי אף תוצאה. כדאי לבדוק את המודעות או לעצור. לעצור?`;
      if (msg) {
        await sendProactive(b, msg);
        alerts++;
      }
    }
  }
  return { alerts };
}

/** מעקב סגירות: שואל על לידים בני יממה ומעלה */
export async function runLeadFollowups() {
  let asked = 0;
  for (const b of await repo.listBusinesses()) {
    if (!b.owner_phones.length) continue;
    asked += await sendLeadFollowups(b, new Outbox(b, "whatsapp"), inWindow(b));
  }
  return { lead_followups: asked };
}

/** מפרסם פוסטים מאושרים מלוח התוכן שהגיע יומם */
export async function runScheduledPosts() {
  let published = 0;
  let failed = 0;
  for (const p of await repo.duePosts()) {
    const b = await repo.getBusiness(p.business_id);
    if (!b) continue;
    try {
      const img = p.asset_id ? (await repo.getAsset(p.asset_id, b.id))?.data : undefined;
      const r = await publishPost(b.meta, { text: p.text, image_asset_id: p.asset_id ?? undefined, platforms: p.platforms }, img);
      await repo.markPost(p.id, "published", r);
      await sendProactive(b, `${r.demo ? "🧪 (הדגמה) " : "✅ "}פורסם היום מלוח התוכן:\n${p.text.split("\n")[0].slice(0, 80)}`);
      published++;
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      await repo.markPost(p.id, "failed", { error: err });
      const { notifyTeam } = await import("./approvals");
      await notifyTeam(b, `פרסום פוסט מתוזמן נכשל: ${err}`);
      failed++;
    }
  }
  return { posts_published: published, posts_failed: failed };
}

/** פרימיום: תזכורת שבועית להכין לוח תוכן */
export async function runContentNudges() {
  let sent = 0;
  for (const b of await repo.listBusinesses()) {
    if (!packageOf(b).features.content_calendar || !b.owner_phones.length) continue;
    await sendProactive(b, '📅 שבוע חדש! רוצה שאכין את לוח התוכן לשבוע הקרוב? כתבו "לוח תוכן" ואשלח הצעה לאישור.');
    sent++;
  }
  return { content_nudges: sent };
}
