import { runAnomalyChecks, runReminders, runWeeklyReports } from "@/lib/agent/proactive";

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
  const result =
    job === "weekly" ? await runWeeklyReports() : job === "daily" ? { ...(await runAnomalyChecks()), ...(await runReminders()) } : await runReminders();
  return Response.json({ job, ...result });
}
