/**
 * קטלוג המוצרים של העסק: סריקה מלאה של האתר ושמירה של כל המוצרים, עם חיפוש בעברית.
 * שלוש שיטות, מהמהירה למקיפה:
 *  1. Shopify: /products.json (כל המוצרים, 250 בעמוד)
 *  2. WooCommerce: Store API ציבורי (/wp-json/wc/store/v1/products)
 *  3. כל אתר אחר: מפת האתר (sitemap) + נתוני מוצר מובנים (JSON-LD / OpenGraph) בכל דף מוצר
 * הכל עובר דרך safeFetch (חסימת כתובות פנימיות, תקרת גודל, זמן קצוב).
 */
import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { getDb } from "./db/client";
import { fetchText, normalizeUrl } from "./safeFetch";
import { isType, productFromPage, readJsonLd } from "./scrape";

export interface CatalogProduct {
  id: string;
  url: string;
  name: string;
  price: number | null;
  sale_price: number | null;
  currency: string | null;
  description: string | null;
  images: string[];
  category: string | null;
  sku: string | null;
  in_stock: boolean | null;
  source: string;
  updated_at: string;
}

export interface CatalogStatus {
  status: "idle" | "running" | "done" | "failed";
  method?: string;
  count?: number;
  started_at?: string;
  finished_at?: string;
  error?: string;
}

type Raw = Omit<CatalogProduct, "id" | "updated_at">;

const MAX_PRODUCTS = 2000;
const MAX_PAGES = 400;
const CONCURRENCY = 6;

const stripHtml = (s?: string | null) => (s ? cheerio.load(`<div>${s}</div>`)("div").text().replace(/\s+/g, " ").trim().slice(0, 600) : null);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** נרמול לחיפוש: בלי ניקוד וגרשיים, אותיות סופיות כרגילות, אותיות קטנות */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/[״"׳'`]/g, "")
    .replace(/ך/g, "כ").replace(/ם/g, "מ").replace(/ן/g, "נ").replace(/ף/g, "פ").replace(/ץ/g, "צ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// ---------- 1. Shopify ----------
async function shopify(origin: string, deadline: number): Promise<Raw[] | null> {
  const out: Raw[] = [];
  for (let page = 1; page <= 12 && Date.now() < deadline; page++) {
    let data: { products?: Record<string, unknown>[] };
    try {
      const { text, res } = await fetchText(`${origin}/products.json?limit=250&page=${page}`, 8_000_000, 20000);
      if (!res.ok || !/json/.test(res.headers.get("content-type") ?? "")) return page === 1 ? null : out;
      data = JSON.parse(text);
    } catch {
      return page === 1 ? null : out;
    }
    const list = data.products ?? [];
    if (!list.length) break;
    for (const p of list) {
      const variants = (p.variants as Record<string, unknown>[]) ?? [];
      const v = variants[0] ?? {};
      const price = num(v.price);
      const compare = num(v.compare_at_price);
      out.push({
        url: `${origin}/products/${p.handle}`,
        name: String(p.title ?? "").trim(),
        price: compare && price && compare > price ? compare : price,
        sale_price: compare && price && compare > price ? price : null,
        currency: null,
        description: stripHtml(p.body_html as string),
        images: ((p.images as { src: string }[]) ?? []).map((i) => i.src).slice(0, 6),
        category: (p.product_type as string) || null,
        sku: (v.sku as string) || null,
        in_stock: variants.length ? variants.some((x) => x.available !== false) : null,
        source: "shopify",
      });
    }
    if (list.length < 250 || out.length >= MAX_PRODUCTS) break;
  }
  return out;
}

// ---------- 2. WooCommerce ----------
async function woocommerce(origin: string, deadline: number): Promise<Raw[] | null> {
  const out: Raw[] = [];
  for (let page = 1; page <= 25 && Date.now() < deadline; page++) {
    let list: Record<string, unknown>[];
    try {
      const { text, res } = await fetchText(`${origin}/wp-json/wc/store/v1/products?per_page=100&page=${page}`, 8_000_000, 20000);
      if (!res.ok) return page === 1 ? null : out;
      list = JSON.parse(text);
      if (!Array.isArray(list)) return page === 1 ? null : out;
    } catch {
      return page === 1 ? null : out;
    }
    if (!list.length) break;
    for (const p of list) {
      const pr = (p.prices ?? {}) as Record<string, unknown>;
      const minor = Number(pr.currency_minor_unit ?? 2);
      const conv = (v: unknown) => (num(v) != null ? num(v)! / 10 ** minor : null);
      const regular = conv(pr.regular_price);
      const current = conv(pr.price);
      out.push({
        url: String(p.permalink ?? ""),
        name: cheerio.load(`<i>${p.name ?? ""}</i>`)("i").text().trim(),
        price: regular ?? current,
        sale_price: regular && current && current < regular ? current : null,
        currency: (pr.currency_code as string) ?? null,
        description: stripHtml((p.short_description as string) || (p.description as string)),
        images: ((p.images as { src: string }[]) ?? []).map((i) => i.src).slice(0, 6),
        category: ((p.categories as { name: string }[]) ?? []).map((c) => c.name).join(", ") || null,
        sku: (p.sku as string) || null,
        in_stock: typeof p.is_in_stock === "boolean" ? (p.is_in_stock as boolean) : null,
        source: "woocommerce",
      });
    }
    if (list.length < 100 || out.length >= MAX_PRODUCTS) break;
  }
  return out;
}

// ---------- 3. מפת אתר + דפי מוצר ----------
const PRODUCT_PATH = /\/(product|products|p|item|items|shop\/[^/]+\/[^/]+|מוצר|מוצרים)\/[^/?#]+/i;

async function sitemapUrls(origin: string, deadline: number): Promise<string[]> {
  const queue: string[] = [];
  try {
    const { text, res } = await fetchText(`${origin}/robots.txt`, 200_000, 10000);
    if (res.ok) for (const m of text.matchAll(/^sitemap:\s*(\S+)/gim)) queue.push(m[1]);
  } catch {
    /* אין robots */
  }
  queue.push(`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/product-sitemap.xml`);
  const seen = new Set<string>();
  const pages = new Set<string>();
  while (queue.length && seen.size < 30 && Date.now() < deadline) {
    // מפות שמכילות "product" קודם
    queue.sort((a, b) => Number(/product/i.test(b)) - Number(/product/i.test(a)));
    const sm = queue.shift()!;
    if (seen.has(sm)) continue;
    seen.add(sm);
    try {
      const { text, res } = await fetchText(sm, 10_000_000, 20000);
      if (!res.ok) continue;
      const locs = [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
      if (/<sitemapindex/i.test(text)) queue.push(...locs.filter((l) => !/(post|page|tag|author|blog|category)[-_]?sitemap/i.test(l)));
      else for (const l of locs) pages.add(l);
    } catch {
      /* מפה שבורה */
    }
  }
  return [...pages];
}

async function genericCrawl(home: URL, deadline: number): Promise<Raw[]> {
  const origin = home.origin;
  let urls = (await sitemapUrls(origin, deadline)).filter((u) => {
    try {
      return new URL(u).hostname === home.hostname;
    } catch {
      return false;
    }
  });
  const productLike = urls.filter((u) => PRODUCT_PATH.test(new URL(u).pathname));
  // אין מפת אתר עם מוצרים: קישורים מדף הבית ומדפי הקטגוריות
  if (!productLike.length) {
    const links = new Set<string>();
    const collect = async (u: string) => {
      try {
        const { text, res } = await fetchText(u, undefined, 15000);
        if (!res.ok) return;
        const $ = cheerio.load(text);
        $("a[href]").each((_, a) => {
          try {
            const x = new URL($(a).attr("href")!, u);
            x.hash = "";
            if (x.hostname === home.hostname) links.add(x.href);
          } catch {
            /* קישור שבור */
          }
        });
      } catch {
        /* דף שלא נטען */
      }
    };
    await collect(home.href);
    const cats = [...links].filter((l) => /\/(category|categories|collections?|shop|catalog|קטגוריה|חנות)\b/i.test(new URL(l).pathname)).slice(0, 25);
    await Promise.all(cats.map(collect));
    urls = [...links];
  }
  const targets = (productLike.length ? productLike : urls.filter((u) => PRODUCT_PATH.test(new URL(u).pathname))).slice(0, MAX_PAGES);
  const out: Raw[] = [];
  let i = 0;
  const worker = async () => {
    while (i < targets.length && Date.now() < deadline) {
      const u = targets[i++];
      try {
        const { text, res } = await fetchText(u, undefined, 15000);
        if (!res.ok) continue;
        const $ = cheerio.load(text);
        const p = productFromPage($, new URL(u));
        if (!p?.name) continue;
        // קטגוריה: מסלול הניווט (JSON-LD BreadcrumbList), אחרת מה-HTML, אחרת category של המוצר
        const ld = readJsonLd($);
        const bl = ld.find((o) => isType(o, "BreadcrumbList"));
        const fromLd = ((bl?.itemListElement as { name?: string; item?: { name?: string } }[]) ?? [])
          .map((x) => String(x.name ?? x.item?.name ?? "").trim())
          .filter(Boolean);
        const fromHtml = $('[itemtype*="BreadcrumbList"] [itemprop="name"], nav.breadcrumb a, .breadcrumb a, .woocommerce-breadcrumb a')
          .map((_, e) => $(e).text().trim())
          .get()
          .filter(Boolean);
        const crumbs = fromLd.length > 2 ? fromLd : fromHtml.length ? [...fromHtml, p.name] : [];
        const ldCat = ld.find((o) => isType(o, "Product"))?.category;
        const sku = ld.find((o) => isType(o, "Product"))?.sku;
        out.push({
          url: p.url,
          name: p.name,
          price: p.price ?? null,
          sale_price: null,
          currency: p.currency ?? null,
          description: p.description ?? null,
          images: p.images.slice(0, 6),
          category: (crumbs.length > 2 ? crumbs.slice(1, -1).join(" / ") : null) || (typeof ldCat === "string" ? ldCat : null),
          sku: typeof sku === "string" ? sku : null,
          in_stock: null,
          source: "sitemap",
        });
      } catch {
        /* דף שנכשל לא עוצר את הסריקה */
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return out;
}

// ---------- שמירה וחיפוש ----------

export async function getCatalogStatus(businessId: string): Promise<CatalogStatus & { total: number }> {
  const db = await getDb();
  const [s] = await db.query<{ value: string }>("select value from app_meta where key = $1", [`catalog:${businessId}`]);
  const [c] = await db.query<{ n: number }>("select count(*)::int as n from products where business_id = $1", [businessId]);
  return { ...(s ? (JSON.parse(s.value) as CatalogStatus) : { status: "idle" as const }), total: c?.n ?? 0 };
}

async function setStatus(businessId: string, st: CatalogStatus) {
  const db = await getDb();
  await db.query("insert into app_meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value", [`catalog:${businessId}`, JSON.stringify(st)]);
}

/** סורק את כל הקטלוג ושומר. מוצרים שכבר לא באתר נמחקים (רק אחרי סריקה שמצאה מוצרים) */
export async function crawlCatalog(businessId: string, siteUrl: string, opts: { budgetMs?: number } = {}): Promise<CatalogStatus> {
  const started = new Date().toISOString();
  const deadline = Date.now() + (opts.budgetMs ?? 240_000);
  await setStatus(businessId, { status: "running", started_at: started });
  try {
    const home = normalizeUrl(siteUrl);
    // כתובת סופית אחרי הפניות (http→https, www)
    const { res } = await fetchText(home, 3_000_000, 20000);
    const final = new URL(res.url || home.href);
    const origin = final.origin;
    let method = "shopify";
    let items = await shopify(origin, deadline);
    if (!items?.length) {
      method = "woocommerce";
      items = await woocommerce(origin, deadline);
    }
    if (!items?.length) {
      method = "sitemap";
      items = await genericCrawl(final, deadline);
    }
    // בלי כפילויות, עד התקרה
    const byUrl = new Map<string, Raw>();
    for (const p of items) if (p.url && p.name && !byUrl.has(p.url)) byUrl.set(p.url, p);
    const list = [...byUrl.values()].slice(0, MAX_PRODUCTS);

    const db = await getDb();
    for (const p of list) {
      await db.query(
        `insert into products (id, business_id, url, name, price, sale_price, currency, description, images, category, sku, in_stock, source, search, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
         on conflict (business_id, url) do update set name = excluded.name, price = excluded.price, sale_price = excluded.sale_price, currency = excluded.currency,
           description = excluded.description, images = excluded.images, category = excluded.category, sku = excluded.sku, in_stock = excluded.in_stock,
           source = excluded.source, search = excluded.search, updated_at = now()`,
        [
          "prd_" + createHash("sha256").update(`${businessId}|${p.url}`).digest("base64url").slice(0, 20),
          businessId,
          p.url,
          p.name.slice(0, 300),
          p.price,
          p.sale_price,
          p.currency,
          p.description,
          JSON.stringify(p.images),
          p.category,
          p.sku,
          p.in_stock,
          p.source,
          normalizeSearch([p.name, p.category, p.sku, p.description].filter(Boolean).join(" ")),
        ],
      );
    }
    if (list.length) await db.query("delete from products where business_id = $1 and updated_at < $2", [businessId, started]);
    const st: CatalogStatus = { status: "done", method: list.length ? method : "none", count: list.length, started_at: started, finished_at: new Date().toISOString() };
    await setStatus(businessId, st);
    return st;
  } catch (e) {
    const st: CatalogStatus = { status: "failed", started_at: started, finished_at: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) };
    await setStatus(businessId, st);
    return st;
  }
}

const rowProduct = (r: Record<string, unknown>): CatalogProduct => ({
  id: String(r.id),
  url: String(r.url),
  name: String(r.name),
  price: r.price == null ? null : Number(r.price),
  sale_price: r.sale_price == null ? null : Number(r.sale_price),
  currency: (r.currency as string) ?? null,
  description: (r.description as string) ?? null,
  images: typeof r.images === "string" ? JSON.parse(r.images) : ((r.images as string[]) ?? []),
  category: (r.category as string) ?? null,
  sku: (r.sku as string) ?? null,
  in_stock: (r.in_stock as boolean) ?? null,
  source: String(r.source),
  updated_at: new Date(r.updated_at as string).toISOString(),
});

/** חיפוש בקטלוג: כל המילים צריכות להופיע (בשם, קטגוריה, מק״ט או תיאור). שם שמתאים מקבל עדיפות */
export async function searchProducts(
  businessId: string,
  q: { query?: string; min_price?: number; max_price?: number; category?: string; on_sale?: boolean; limit?: number; offset?: number } = {},
): Promise<{ total: number; items: CatalogProduct[] }> {
  const db = await getDb();
  const where = ["business_id = $1"];
  const args: unknown[] = [businessId];
  const tokens = normalizeSearch(q.query ?? "").split(" ").filter(Boolean).slice(0, 8);
  for (const t of tokens) {
    args.push(`%${t}%`);
    where.push(`search like $${args.length}`);
  }
  if (q.min_price != null) (args.push(q.min_price), where.push(`coalesce(sale_price, price) >= $${args.length}`));
  if (q.max_price != null) (args.push(q.max_price), where.push(`coalesce(sale_price, price) <= $${args.length}`));
  if (q.category) (args.push(`%${q.category}%`), where.push(`category ilike $${args.length}`));
  if (q.on_sale) where.push("sale_price is not null");
  const w = where.join(" and ");
  const [c] = await db.query<{ n: number }>(`select count(*)::int as n from products where ${w}`, args);
  const first = tokens[0] ? `%${tokens[0]}%` : "%";
  args.push(first);
  const rank = `case when lower(name) like $${args.length} then 0 else 1 end`;
  args.push(Math.min(q.limit ?? 24, 100), q.offset ?? 0);
  const rows = await db.query(`select * from products where ${w} order by ${rank}, name limit $${args.length - 1} offset $${args.length}`, args);
  return { total: c?.n ?? 0, items: (rows as Record<string, unknown>[]).map(rowProduct) };
}

/** מוצר אחד לפי מזהה (רק של העסק הזה) */
export async function getProduct(businessId: string, id: string): Promise<CatalogProduct | null> {
  const db = await getDb();
  const [r] = await db.query("select * from products where business_id = $1 and id = $2", [businessId, id]);
  return r ? rowProduct(r as Record<string, unknown>) : null;
}

export async function productCategories(businessId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.query<{ category: string }>(
    "select category, count(*) as n from products where business_id = $1 and category is not null group by category order by n desc limit 30",
    [businessId],
  );
  return rows.map((r) => r.category);
}

/** דומיינים של תמונות וקישורי המוצרים: מותר לסוכן להשתמש בהם במודעות */
export async function catalogHosts(businessId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.query<{ url: string; images: unknown }>("select url, images from products where business_id = $1 limit 200", [businessId]);
  const hosts = new Set<string>();
  for (const r of rows) {
    const imgs: string[] = typeof r.images === "string" ? JSON.parse(r.images) : ((r.images as string[]) ?? []);
    for (const u of [r.url, ...imgs.slice(0, 1)]) {
      try {
        hosts.add(new URL(u).hostname);
      } catch {
        /* כתובת לא תקינה */
      }
    }
  }
  return [...hosts];
}

/**
 * מפעיל סריקה ברקע: בתוך בקשה של Next (after: ממשיך אחרי שהתשובה נשלחה), אחרת כהבטחה רגילה.
 * סריקה שכבר רצה (פחות מ-6 דקות) לא מופעלת שוב.
 */
export async function startCatalogCrawl(businessId: string, siteUrl: string): Promise<"started" | "already_running"> {
  const st = await getCatalogStatus(businessId);
  if (st.status === "running" && st.started_at && Date.now() - Date.parse(st.started_at) < 6 * 60_000) return "already_running";
  const job = () => crawlCatalog(businessId, siteUrl).catch((e) => console.error("catalog crawl failed", businessId, e));
  try {
    const { after } = await import("next/server");
    after(job);
  } catch {
    void job();
  }
  return "started";
}
