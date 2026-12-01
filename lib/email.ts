/**
 * שליחת מייל (לאיפוס סיסמה). דרך Resend אם מוגדר RESEND_API_KEY + EMAIL_FROM.
 * בלי זה: לא שולחים, ובעל החשבון יוצר קישור איפוס מדף הצוות או משחזר עם קוד השחזור.
 */
export const emailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  if (!emailConfigured()) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, html }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) console.error("email send failed", res.status, (await res.text().catch(() => "")).slice(0, 200));
  return res.ok;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function resetEmailHtml(name: string, link: string, brand: string) {
  return `<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.6;color:#141a33">
<p>היי ${esc(name)},</p>
<p>ביקשת לאפס את הסיסמה לדשבורד של ${esc(brand)}. הקישור תקף לשעה אחת:</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#141a33;color:#f4f1ea;padding:10px 20px;border-radius:999px;text-decoration:none">בחירת סיסמה חדשה</a></p>
<p style="color:#646d88;font-size:13px">אם לא ביקשת, אפשר להתעלם מהמייל. הסיסמה לא תשתנה.</p>
</div>`;
}
