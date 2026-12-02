/** קטלוג מוצרים: נרמול עברית, חיפוש לפי מילים/מחיר/קטגוריה/מבצע */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), "agent-cat-"));
delete process.env.DATABASE_URL;

test("נרמול לחיפוש: ניקוד, גרשיים ואותיות סופיות", async () => {
  const { normalizeSearch } = await import("../lib/catalog");
  assert.equal(normalizeSearch("טַבַּעַת זהב 14K"), "טבעת זהב 14k");
  assert.equal(normalizeSearch("שרשרת \"לב\" ארוכה"), "שרשרת לב ארוכה");
  assert.equal(normalizeSearch("עגילים"), "עגילימ");
  assert.equal(normalizeSearch("עגילים").includes(normalizeSearch("עגילי")), true);
});

test("חיפוש בקטלוג: כל המילים, מחיר, קטגוריה ומבצע", async () => {
  const repo = await import("../lib/db/repo");
  const { getDb } = await import("../lib/db/client");
  const { normalizeSearch, searchProducts, productCategories } = await import("../lib/catalog");
  const b = await repo.createBusiness({ name: "תכשיטים", owner_phones: [] });
  const db = await getDb();
  const add = (i: number, name: string, price: number, cat: string, sale?: number) =>
    db.query(
      "insert into products (id, business_id, url, name, price, sale_price, images, category, source, search) values ($1,$2,$3,$4,$5,$6,'[]',$7,'test',$8)",
      [`prd_${i}`, b.id, `https://x.co/p/${i}`, name, price, sale ?? null, cat, normalizeSearch(`${name} ${cat}`)],
    );
  await add(1, "טבעת כסף עדינה", 149, "טבעות");
  await add(2, "טבעת זהב 14K", 899, "טבעות", 749);
  await add(3, "שרשרת לב כסף", 199, "שרשראות");
  await add(4, "עגילים חישוק", 129, "עגילים");

  assert.equal((await searchProducts(b.id, { query: "טבעת" })).total, 2);
  assert.equal((await searchProducts(b.id, { query: "כסף" })).total, 2);
  assert.equal((await searchProducts(b.id, { query: "טבעת כסף" })).items[0].name, "טבעת כסף עדינה");
  assert.equal((await searchProducts(b.id, { query: "עגילים" })).total, 1, "אות סופית");
  assert.equal((await searchProducts(b.id, { max_price: 150 })).total, 2);
  assert.equal((await searchProducts(b.id, { max_price: 800, query: "זהב" })).total, 1, "מחיר מבצע נחשב");
  assert.equal((await searchProducts(b.id, { on_sale: true })).items[0].sale_price, 749);
  assert.equal((await searchProducts(b.id, { category: "שרשראות" })).total, 1);
  assert.deepEqual((await productCategories(b.id))[0], "טבעות");
});

test("צבע טקסט על כפתור: לבן מקבל טקסט כהה גם בכתיב מקוצר", async () => {
  const { onColor } = await import("../lib/compose-core");
  assert.equal(onColor("#fff"), "#111");
  assert.equal(onColor("#ffffff"), "#111");
  assert.equal(onColor("#7a4a24"), "#fff");
  assert.equal(onColor("#f4f1ea"), "#111");
});
