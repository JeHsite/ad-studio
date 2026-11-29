import { sendProactive } from "../channels/outbox";
import * as repo from "../db/repo";
import { campaignInsights } from "../meta/ads";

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
  lines.push("", `סה"כ: ${ils(spend)} · ${results} תוצאות · ${leads.length} לידים מטפסים`);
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
