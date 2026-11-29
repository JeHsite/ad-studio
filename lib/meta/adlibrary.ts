import { graph, metaLive } from "./client";

/**
 * מחקר מתחרים מספריית המודעות של Meta.
 * הערה: ה-API של ספריית המודעות מחזיר את כל המודעות המסחריות בעיקר באיחוד האירופי;
 * בישראל התוצאות עשויות להיות חלקיות או ריקות. לכן תמיד מחזירים גם קישור לחיפוש באתר הספרייה,
 * והסוכן משלים בחיפוש ברשת.
 */

export interface LibraryAd {
  page_name?: string;
  body?: string;
  title?: string;
  started?: string;
  platforms?: string[];
  snapshot_url?: string;
}

export const adLibraryLink = (q: string) =>
  `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=IL&q=${encodeURIComponent(q)}&search_type=keyword_unordered`;

export async function searchAdLibrary(terms: string): Promise<{ ads: LibraryAd[]; link: string; note?: string }> {
  const link = adLibraryLink(terms);
  if (!metaLive()) return { ads: [], link, note: "אין חיבור ל-Meta: אפשר רק לפתוח את הקישור לספריית המודעות" };
  try {
    const r = await graph<{
      data: {
        page_name?: string;
        ad_creative_bodies?: string[];
        ad_creative_link_titles?: string[];
        ad_delivery_start_time?: string;
        publisher_platforms?: string[];
        ad_snapshot_url?: string;
      }[];
    }>("/ads_archive", {
      params: {
        search_terms: terms,
        ad_reached_countries: ["IL"],
        ad_active_status: "ACTIVE",
        ad_type: "ALL",
        fields: "page_name,ad_creative_bodies,ad_creative_link_titles,ad_delivery_start_time,publisher_platforms,ad_snapshot_url",
        limit: 15,
      },
    });
    const ads = r.data.map((a) => ({
      page_name: a.page_name,
      body: a.ad_creative_bodies?.[0]?.slice(0, 400),
      title: a.ad_creative_link_titles?.[0],
      started: a.ad_delivery_start_time,
      platforms: a.publisher_platforms,
      snapshot_url: a.ad_snapshot_url,
    }));
    return { ads, link, note: ads.length ? undefined : "ה-API לא החזיר מודעות (נפוץ בישראל). כדאי לפתוח את הקישור ולהשלים בחיפוש ברשת" };
  } catch (e) {
    return { ads: [], link, note: `ספריית המודעות לא זמינה דרך ה-API (${e instanceof Error ? e.message : "שגיאה"}). השתמש בקישור ובחיפוש ברשת` };
  }
}
