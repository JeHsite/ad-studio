import type { Strategy } from "./schema";
import type { SiteAnalysis } from "./types";

/** חבילת קמפיין כ-Markdown: נוח לשלוח ללקוח או להדביק במסמך */
export function strategyToMarkdown(s: Strategy, site: SiteAnalysis): string {
  const angle = (id: string) => s.angles.find((a) => a.id === id)?.name ?? id;
  const L: string[] = [];
  L.push(`# חבילת קמפיין: ${s.business.name}`, "", `${site.url}`, "", s.business.one_liner, "");
  L.push("## העסק", `- הצעה באתר: ${s.business.offer}`, `- הצעה מומלצת (לאישור): ${s.business.suggested_offer}`, `- מיצוב: ${s.business.price_positioning}`, `- טון: ${s.business.tone}`, "");
  L.push("### יתרונות", ...s.business.usps.map((u) => `- ${u}`), "", "### חוסרים באתר", ...s.business.gaps.map((u) => `- ${u}`), "");
  L.push("## קהלים", ...s.audiences.map((a) => `- **${a.name}**: ${a.who}`), "");
  L.push("## זוויות", ...s.angles.map((a) => `- **${a.name}**: ${a.idea}\n  הוק: ${a.hook}`), "");
  L.push(
    "## Meta",
    `- מטרה: ${s.meta.objective}`,
    `- אירוע המרה: ${s.meta.conversion_event}`,
    `- מבנה: ${s.meta.structure}`,
    `- תקציב יומי: ${s.meta.daily_budget_ils.min}-${s.meta.daily_budget_ils.max} ₪`,
    `- טירגוט: ${s.meta.targeting}`,
    `- למה: ${s.meta.why}`,
    "",
  );
  s.meta.ads.forEach((ad, i) => {
    L.push(`### מודעה ${i + 1} (${angle(ad.angle_id)})`, "", ad.primary_text, "", `**כותרת:** ${ad.headline}`, `**תיאור:** ${ad.description}`, `**כפתור:** ${ad.cta_button}`, "");
  });
  L.push(
    "## Google",
    `- סוג: ${s.google.campaign_type}`,
    `- תקציב יומי: ${s.google.daily_budget_ils.min}-${s.google.daily_budget_ils.max} ₪`,
    "",
    "### כותרות",
    ...s.google.headlines.map((h) => `- ${h} (${[...h].length})`),
    "",
    "### תיאורים",
    ...s.google.descriptions.map((d) => `- ${d} (${[...d].length})`),
    "",
    "### מילות מפתח",
    ...s.google.keywords.map((k) => `- ${k.match === "exact" ? `[${k.text}]` : k.match === "phrase" ? `"${k.text}"` : k.text}`),
    "",
    "### מילות שלילה",
    s.google.negative_keywords.map((k) => `-${k}`).join(", "),
    "",
  );
  L.push("## TikTok", s.tiktok.fit, "", "### הוקים", ...s.tiktok.hooks.map((h) => `- ${h}`), "");
  s.tiktok.scripts.forEach((sc) => {
    L.push(`### ${sc.title} (${sc.duration_sec} שניות)`, "", "| זמן | מה רואים | טקסט | קריינות |", "| --- | --- | --- | --- |");
    sc.scenes.forEach((x) => L.push(`| ${x.time} | ${x.visual} | ${x.on_screen_text} | ${x.voiceover} |`));
    L.push("");
  });
  L.push("## מעקב המרות", s.tracking.summary, "", ...s.tracking.steps.map((x, i) => `${i + 1}. ${x}`), "");
  L.push("## שבוע ראשון", ...s.first_week.map((x, i) => `${i + 1}. ${x}`), "");
  return L.join("\n");
}

export function downloadText(text: string, filename: string, type = "text/markdown") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
