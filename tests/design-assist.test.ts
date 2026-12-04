/** עיצוב ביחד עם סער: ניקוי מה שהמודל מחזיר, הפעלה על המפרט ותיאור בעברית */
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDesignChanges, describeChanges, hasChanges, sanitizeChanges, type EditorSpec } from "../lib/design-assist-core";

const spec = (): EditorSpec => ({
  aspect: "4:5",
  template: "gradient",
  font: "Heebo",
  color: "#112233",
  overlay: { headline: "ישן", subline: "", cta: "להזמנה", badge: "" },
  image: { url: "https://x.test/a.jpg" },
});

test("sanitizeChanges: שדות null ושגויים נזרקים, אורכים נחתכים, ערכים מנורמלים", () => {
  const { changes, blocked } = sanitizeChanges(
    { headline: "  כותרת   חדשה  ", subline: null, cta: "x".repeat(50), template: "neon", font: "Frank Ruhl Libre", color: "#ABCDEF", aspect: "16:9", image: 5, logo_pos: "zz", logo_size: 90, logo_show: null },
    { images: 3 },
  );
  assert.deepEqual(blocked, []);
  assert.equal(changes.headline, "כותרת חדשה");
  assert.equal(changes.cta?.length, 24);
  assert.equal(changes.font, "Frank Ruhl Libre");
  assert.equal(changes.color, "#abcdef");
  assert.equal(changes.logo_size, 40);
  for (const k of ["subline", "template", "aspect", "image", "logo_pos", "logo_show"]) assert.ok(!(k in changes), k);
});

test("sanitizeChanges: מילה אסורה מתיק העסק חוסמת את הטקסט", () => {
  const { changes, blocked } = sanitizeChanges({ headline: "הכי זול בעיר", badge: "משלוח חינם" }, { forbidden: ["זול"], images: 0 });
  assert.equal(changes.headline, undefined);
  assert.equal(changes.badge, "משלוח חינם");
  assert.deepEqual(blocked, ["זול"]);
});

test("sanitizeChanges: null או ריק לא נחשב שינוי", () => {
  assert.equal(hasChanges(sanitizeChanges(null, { images: 2 }).changes), false);
  assert.equal(hasChanges(sanitizeChanges({ headline: null, image: null }, { images: 2 }).changes), false);
  assert.equal(hasChanges({ subline: "" }), true, "מחרוזת ריקה = להסיר, זה שינוי");
});

test("applyDesignChanges: טקסט, תבנית, תמונה מהרשימה ולוגו", () => {
  const s = spec();
  const images = [{ url: "https://x.test/a.jpg", label: "א" }, { asset_id: "ast_2", label: "ב" }];
  applyDesignChanges(s, { headline: "חדש", subline: "", template: "card", aspect: "9:16", image: 1, logo_pos: "bl", logo_size: 20 }, images, { pos: "tr", size: 15, x: 0.1, y: 0.1 });
  assert.equal(s.overlay.headline, "חדש");
  assert.equal(s.overlay.subline, "");
  assert.equal(s.overlay.cta, "להזמנה", "מה שלא ביקשו לא משתנה");
  assert.equal(s.template, "card");
  assert.equal(s.aspect, "9:16");
  assert.deepEqual(s.image, { asset_id: "ast_2" });
  assert.equal(s.logo?.pos, "bl");
  assert.equal(s.logo?.size, 20);
  assert.equal(s.logo?.x, undefined, "מיקום חדש מבטל גרירה ידנית");
});

test("applyDesignChanges: תמונה שלא קיימת לא שוברת", () => {
  const s = spec();
  applyDesignChanges(s, { image: 7 }, [], null);
  assert.deepEqual(s.image, { url: "https://x.test/a.jpg" });
});

test("describeChanges: תיאור קצר בעברית", () => {
  assert.equal(describeChanges({ headline: "x", font: "Heebo", aspect: "9:16", logo_size: 10 }), "כותרת · גופן · גודל 9:16 · לוגו");
  assert.equal(describeChanges({}), "");
});
