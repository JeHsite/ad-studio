import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * קישור ציבורי חתום לנכס (לאינסטגרם, שדורש URL לתמונה).
 * הקישור פג אחרי שעה, והחתימה מונעת ניחוש מזהים.
 */
const secret = () => {
  const s = process.env.AGENT_SECRET || process.env.META_APP_SECRET;
  if (s) return s;
  if (process.env.VERCEL || process.env.NODE_ENV === "production") throw new Error("AGENT_SECRET לא הוגדר");
  return "dev-secret";
};

export function signAsset(assetId: string, ttlSec = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = createHmac("sha256", secret()).update(`${assetId}.${exp}`).digest("hex").slice(0, 32);
  const base = (process.env.PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/files/${assetId}?exp=${exp}&sig=${sig}`;
}

export function verifyAssetSig(assetId: string, exp: string | null, sig: string | null): boolean {
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = createHmac("sha256", secret()).update(`${assetId}.${exp}`).digest("hex").slice(0, 32);
  return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
