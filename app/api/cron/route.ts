import {
  runAdReviewChecks,
  runAnomalyChecks,
  runContentNudges,
  runLeadFollowups,
  runLeadRetention,
  runMonthlyReports,
  runReminders,
  runScheduledPosts,
  runWeeklyReports,
} from "@/lib/agent/proactive";
import { runPendingVideos, runVideoLearning } from "@/lib/video/deliver";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * נקרא מ-Vercel Cron (vercel.json). Vercel שולח Authorization: Bearer $CRON_SECRET.
 * ?job=reminders | daily | weekly
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const job = new URL(req.url).searchParams.get("job") ?? "reminders";
  // כל עבודה רצה בנפרד, כך שתקלה באחת לא עוצרת את האחרות
  const jobs: Record<string, (() => Promise<Record<string, number>>)[]> = {
    reminders: [() => runReminders()],
    daily: [() => runReminders(), runScheduledPosts, runLeadFollowups, runAnomalyChecks, runAdReviewChecks, runMonthlyReports, runLeadRetention, () => runPendingVideos()],
    weekly: [runVideoLearning, runWeeklyReports, runContentNudges],
  };
  const result: Record<string, unknown> = {};
  for (const fn of jobs[job] ?? jobs.reminders) {
    try {
      Object.assign(result, await fn());
    } catch (e) {
      result[`${fn.name}_error`] = e instanceof Error ? e.message : String(e);
    }
  }
  return Response.json({ job, ...result });
}
