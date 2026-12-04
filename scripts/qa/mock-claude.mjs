// מודל מדומה לבדיקות קצה-לקצה: מחזיר קריאות לכלים האמיתיים של סער לפי מילות מפתח, ואז תשובה. לא מודל אמיתי.
import { createServer } from "node:http";

const reply = (content, stop_reason) => ({
  id: "msg_" + Math.random().toString(36).slice(2), type: "message", role: "assistant", model: "claude-opus-5-5",
  content, stop_reason, stop_sequence: null, usage: { input_tokens: 120, output_tokens: 40 },
});
const textOf = (c) => (typeof c === "string" ? c : c.map((b) => b.text ?? (typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? b.input ?? ""))).join(" "));
const tool = (name, input) => reply([{ type: "tool_use", id: "toolu_" + Math.random().toString(36).slice(2, 10), name, input }], "tool_use");

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body;
    try { body = JSON.parse(raw); } catch { res.writeHead(400); return res.end("{}"); }
    if (!body.messages) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(reply([{ type: "text", text: "{}" }], "end_turn"))); }
    const last = body.messages.at(-1);
    const isToolResult = Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
    const userTurns = body.messages.filter((m) => m.role === "user" && !(Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result")));
    const ask = textOf(userTurns.at(-1)?.content ?? "").replace(/<(now|upcoming_holidays)>[\s\S]*?<\/\1>/g, "");
    const all = body.messages.map((m) => textOf(m.content)).join("\n");
    let out;
    const req2 = ask.match(/<request>([\s\S]*?)<\/request>/)?.[1];
    if (body.output_config?.format && req2 !== undefined) {
      // עיצוב ביחד: פלט מובנה (reply, changes, options) כמו שהעורך מצפה לו
      const C = (o) => ({ headline: null, subline: null, cta: null, badge: null, template: null, font: null, color: null, aspect: null, image: null, logo_show: null, logo_pos: null, logo_size: null, ...o });
      let j;
      if (/כיוונים|רעיונות|תציע/.test(req2)) j = { reply: "הנה 3 כיוונים, תבחר אחד:", changes: null, options: [
        { label: "מחיר", changes: C({ headline: "2 ב-40 רק בשישי", template: "gradient" }) },
        { label: "יוקרה", changes: C({ headline: "נאפה בשבילך", font: "Frank Ruhl Libre", template: "minimal" }) },
        { label: "דחיפות", changes: C({ headline: "נגמר עד הצהריים", color: "#B4442E" }) } ] };
      else if (/יוקרתי/.test(req2)) j = { reply: "עברתי לפונט קלאסי ולתבנית נקייה.", changes: C({ font: "Frank Ruhl Libre", template: "minimal" }), options: [] };
      else if (/כותרת/.test(req2)) j = { reply: "קיצרתי את הכותרת.", changes: C({ headline: "טרי מהתנור" }), options: [] };
      else if (/סטורי/.test(req2)) j = { reply: "התאמתי לסטורי.", changes: C({ aspect: "9:16" }), options: [] };
      else j = { reply: "הקריאות טובה. הייתי מגדיל קצת את הכותרת.", changes: null, options: [] };
      out = reply([{ type: "text", text: JSON.stringify(j) }], "end_turn");
    } else if (isToolResult) {
      const r = textOf(last.content);
      out = reply([{ type: "text", text: `✓ בוצע. ${r.slice(0, 120).replace(/\s+/g, " ")}` }], "end_turn");
    } else if (/קמפיין/.test(ask)) {
      const ids = [...new Set(all.match(/ast_[a-z0-9]+/g) ?? [])].slice(-3);
      out = ids.length
        ? tool("draft_campaign", { name: "שישי · וואטסאפ", destination: "whatsapp", daily_budget_ils: 40, age_min: 25, age_max: 60, primary_text: "מחמצת טרייה לשבת, 2 ב-40", headline: "מחמצת לשבת", cta: "WHATSAPP_MESSAGE", image_asset_ids: ids })
        : reply([{ type: "text", text: "צריך קודם מודעות. לכתוב 'תכין 3 גרסאות'." }], "end_turn");
    } else if (/גרסאות/.test(ask)) {
      out = tool("create_ad_variants", { aspect: "4:5", variants: [
        { angle: "מחיר", headline: "2 ב-40 בשישי", cta: "להזמנה", template: "gradient" },
        { angle: "תועלת", headline: "טרי מהתנור בבוקר", template: "card" },
        { angle: "דחיפות", headline: "רק עד שישי בצהריים", template: "minimal" } ] });
    } else if (/לוגו/.test(ask)) {
      out = tool("logo_settings", { pos: "br", size: 22 });
    } else if (/תפרסם/.test(ask)) {
      out = tool("draft_post", { text: "סוף שבוע מתוק במאפייה 🍞", platforms: ["facebook", "linkedin"] });
    } else if (/תסרוק/.test(ask)) {
      out = tool("scan_catalog", {});
    } else if (/תחפש|קטלוג/.test(ask)) {
      out = tool("search_products", { query: "לחם" });
    } else if (/תחבר/.test(ask)) {
      out = tool("connect_social", { platform: "tiktok" });
    } else if (/סרטונים/.test(ask)) {
      out = tool("list_videos", {});
    } else if (/לידים|המצב/.test(ask)) {
      out = tool("list_leads", { days: 30 });
    } else if (/תזכיר/.test(ask)) {
      out = tool("create_reminder", { text: "להתקשר לספק", local_time: "2026-12-20 10:00" });
    } else {
      out = reply([{ type: "text", text: "בשמחה! מה עוד?" }], "end_turn");
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  });
}).listen(Number(process.env.MOCK_PORT || 4011), () => console.log("mock claude ready"));
