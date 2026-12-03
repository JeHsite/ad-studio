import * as cheerio from "cheerio";
import { fetchText, normalizeUrl } from "./safeFetch";
import type { Product, SiteAnalysis, TrackingAudit } from "./types";

const MAX_TEXT = 12000;
const MAX_PRODUCT_PAGES = 10;

type JsonLd = Record<string, unknown>;

function flattenJsonLd(node: unknown, out: JsonLd[] = []): JsonLd[] {
  if (Array.isArray(node)) node.forEach((n) => flattenJsonLd(n, out));
  else if (node && typeof node === "object") {
    const obj = node as JsonLd;
    out.push(obj);
    if (obj["@graph"]) flattenJsonLd(obj["@graph"], out);
  }
  return out;
}

export function readJsonLd($: cheerio.CheerioAPI): JsonLd[] {
  const all: JsonLd[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      flattenJsonLd(JSON.parse($(el).text()), all);
    } catch {
      /* JSON-LD שבור באתר: מדלגים */
    }
  });
  return all;
}

export const isType = (o: JsonLd, t: string) =>
  o["@type"] === t || (Array.isArray(o["@type"]) && (o["@type"] as unknown[]).includes(t));

function absolutize(src: string | undefined, base: URL): string | undefined {
  if (!src) return undefined;
  try {
    const u = new URL(src, base);
    // תמונות שעוברות דרך האופטימייזר של Next.js: לוקחים את המקור
    if (u.pathname === "/_next/image" && u.searchParams.get("url")) return new URL(u.searchParams.get("url")!, base).href;
    return u.href;
  } catch {
    return undefined;
  }
}

function priceFromOffers(offers: unknown): { price?: number; currency?: string } {
  const o = (Array.isArray(offers) ? offers[0] : offers) as JsonLd | undefined;
  if (!o) return {};
  const raw = o.price ?? o.lowPrice ?? o.highPrice;
  const price = raw != null ? Number(String(raw).replace(/[^\d.]/g, "")) : undefined;
  return { price: Number.isFinite(price) ? price : undefined, currency: (o.priceCurrency as string) ?? undefined };
}

function auditTracking(html: string): TrackingAudit {
  return {
    metaPixel: /fbq\(|connect\.facebook\.net\/[^"']*fbevents/.test(html),
    googleTag: /gtag\(|googletagmanager\.com\/gtag|google-analytics\.com/.test(html),
    googleTagManager: /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,}/.test(html),
    tiktokPixel: /analytics\.tiktok\.com|ttq\.load|ttq\.track/.test(html),
  };
}

function detectPlatform(html: string): string {
  if (/cdn\.shopify\.com|Shopify\.theme/.test(html)) return "Shopify";
  if (/wp-content|woocommerce/i.test(html)) return /woocommerce/i.test(html) ? "WooCommerce (WordPress)" : "WordPress";
  if (/wixstatic\.com|wix-code/.test(html)) return "Wix";
  if (/static\.parastorage|_wixCssImports/.test(html)) return "Wix";
  if (/konimbo/i.test(html)) return "Konimbo";
  if (/_next\/static/.test(html)) return "Next.js (אתר בהתאמה אישית)";
  return "לא זוהה";
}

function visibleText($: cheerio.CheerioAPI): string {
  const $c = cheerio.load($.html());
  $c("script,style,noscript,svg,iframe").remove();
  const lines = $c("body")
    .text()
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // הסרת שורות כפולות (קרוסלות משכפלות כרטיסי מוצר)
  const seen = new Set<string>();
  const unique = lines.filter((l) => (seen.has(l) ? false : (seen.add(l), true)));
  return unique.join("\n").slice(0, MAX_TEXT);
}

export function productFromPage($: cheerio.CheerioAPI, pageUrl: URL): Product | null {
  const ld = readJsonLd($).find((o) => isType(o, "Product"));
  const og = (p: string) => $(`meta[property="${p}"]`).attr("content");
  if (ld) {
    const images = (Array.isArray(ld.image) ? ld.image : [ld.image])
      .map((i) => (typeof i === "string" ? i : (i as JsonLd | undefined)?.url as string | undefined))
      .map((i) => absolutize(i, pageUrl))
      .filter(Boolean) as string[];
    const { price, currency } = priceFromOffers(ld.offers);
    return {
      name: String(ld.name ?? og("og:title") ?? "").trim(),
      url: pageUrl.href,
      price,
      currency,
      description: typeof ld.description === "string" ? ld.description.slice(0, 300) : og("og:description"),
      images: images.length ? images : [absolutize(og("og:image"), pageUrl)].filter(Boolean) as string[],
    };
  }
  const ogType = og("og:type");
  const metaPrice = og("product:price:amount") ?? og("og:price:amount");
  if (ogType === "product" || metaPrice) {
    return {
      name: (og("og:title") ?? $("h1").first().text()).trim(),
      url: pageUrl.href,
      price: metaPrice ? Number(metaPrice) : undefined,
      currency: og("product:price:currency") ?? undefined,
      description: og("og:description"),
      images: [absolutize(og("og:image"), pageUrl)].filter(Boolean) as string[],
    };
  }
  return null;
}

const PRODUCT_PATH = /\/(product|products|p|item|shop\/[^/]+\/[^/]+|מוצר)\/[^/?#]+/i;

export async function analyzeSite(rawUrl: string): Promise<SiteAnalysis> {
  const url = normalizeUrl(rawUrl);
  const { text: html, res } = await fetchText(url);
  if (!res.ok) throw new Error(`האתר החזיר שגיאה ${res.status}`);
  const finalUrl = new URL(res.url || url.href);
  const $ = cheerio.load(html);
  const meta = (n: string) => $(`meta[name="${n}"]`).attr("content") ?? $(`meta[property="${n}"]`).attr("content");

  const ld = readJsonLd($);
  const org = ld.find((o) => isType(o, "Organization") || isType(o, "LocalBusiness") || isType(o, "Store"));

  const links = new Set<string>();
  const external = new Set<string>();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href")!;
    try {
      const u = new URL(href, finalUrl);
      if (u.hostname === finalUrl.hostname) {
        u.hash = "";
        links.add(u.href);
      } else if (/^https?:$/.test(u.protocol)) external.add(u.href);
    } catch {
      /* קישור לא תקין */
    }
  });

  const contact = {
    whatsapp: [...external].find((l) => /wa\.me|api\.whatsapp\.com|whatsapp\.com\/send/.test(l)),
    instagram: [...external].find((l) => /instagram\.com\//.test(l)),
    facebook: [...external].find((l) => /facebook\.com\//.test(l) && !/sharer/.test(l)),
    tiktok: [...external].find((l) => /tiktok\.com\/@/.test(l)),
    phones: [
      ...new Map((html.match(/0(?:5\d|[2-9])-?\d{3}-?\d{4}/g) ?? []).map((p) => [p.replace(/\D/g, ""), p])).values(),
    ].slice(0, 3),
  };

  // מוצרים: קודם JSON-LD בדף הבית, ואז סריקה של דפי מוצר מקושרים
  const products: Product[] = [];
  for (const o of ld.filter((o) => isType(o, "Product"))) {
    const p = productFromPage(cheerio.load(`<script type="application/ld+json">${JSON.stringify(o)}</script>`), finalUrl);
    if (p?.name) products.push(p);
  }
  const productLinks = [...links].filter((l) => PRODUCT_PATH.test(new URL(l).pathname)).slice(0, MAX_PRODUCT_PAGES);
  const pages = await Promise.allSettled(
    productLinks.map(async (l) => {
      const { text, res: r } = await fetchText(l, undefined, 15000);
      if (!r.ok) return null;
      return productFromPage(cheerio.load(text), new URL(l));
    }),
  );
  for (const p of pages) {
    if (p.status === "fulfilled" && p.value?.name && !products.some((x) => x.url === p.value!.url)) products.push(p.value);
  }

  const categories = [...links]
    .filter((l) => /\/(category|categories|collections?|shop|קטגוריה)\//i.test(new URL(l).pathname))
    .slice(0, 15);

  const prices = products.map((p) => p.price).filter((p): p is number => typeof p === "number" && p > 0);

  return {
    url: finalUrl.href,
    fetchedAt: new Date().toISOString(),
    title: $("title").first().text().trim(),
    description: meta("description") ?? meta("og:description") ?? "",
    siteName: (org?.name as string) ?? meta("og:site_name") ?? $("title").first().text().trim(),
    language: $("html").attr("lang") ?? meta("og:locale") ?? "",
    themeColor: meta("theme-color"),
    ogImage: absolutize(meta("og:image"), finalUrl),
    logo: logoCandidates($, org, finalUrl)[0],
    logos: logoCandidates($, org, finalUrl),
    platform: detectPlatform(html),
    tracking: auditTracking(html),
    contact,
    headings: $("h1,h2")
      .map((_, h) => $(h).text().replace(/\s+/g, " ").trim())
      .get()
      .filter(Boolean)
      .slice(0, 25),
    categories,
    products,
    priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : undefined,
    text: visibleText($),
  };
}

/** איפה הלוגו של האתר: מהנתונים המובנים, מהתמונה בכותרת, ובסוף מהאייקון. לפי סדר עדיפות, בלי כפילויות */
function logoCandidates($: cheerio.CheerioAPI, org: Record<string, unknown> | undefined, base: URL): string[] {
  const fromOrg = org?.logo;
  const orgUrl = typeof fromOrg === "string" ? fromOrg : fromOrg && typeof fromOrg === "object" ? ((fromOrg as { url?: string }).url ?? (fromOrg as { contentUrl?: string }).contentUrl) : undefined;
  const imgs = $('header img, .logo img, #logo img, img[class*="logo" i], img[id*="logo" i], img[alt*="logo" i], img[src*="logo" i]')
    .map((_, el) => $(el).attr("src") ?? $(el).attr("data-src"))
    .get()
    .slice(0, 4);
  const raw = [orgUrl, ...imgs, $('link[rel="apple-touch-icon"]').attr("href"), $('link[rel="icon"][sizes]').attr("href")];
  const out: string[] = [];
  for (const r of raw) {
    const u = absolutize(r, base);
    if (u && !out.includes(u) && !u.startsWith("data:")) out.push(u);
  }
  return out;
}
