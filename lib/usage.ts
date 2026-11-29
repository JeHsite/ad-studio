import type Anthropic from "@anthropic-ai/sdk";
import * as repo from "./db/repo";

/**
 * מחירון לחישוב עלות (דולר למיליון טוקנים). מקור: מחירון Anthropic, נובמבר 2026.
 * כתיבה למטמון = פי 1.25 ממחיר הקלט; קריאה מהמטמון לפי המחירון.
 */
const PRICES: Record<string, { in: number; out: number; cacheRead: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01 },
  "claude-opus-4-8": { in: 5, out: 25, cacheRead: 0.5 },
  "claude-sonnet-5": { in: 2, out: 10, cacheRead: 0.2 },
};
const WEB_SEARCH_USD = 10 / 1000;

export const usdToIls = (usd: number) => usd * Number(process.env.USD_ILS || 3.7);

function priceFor(model: string) {
  const key = Object.keys(PRICES).find((k) => model.startsWith(k));
  return PRICES[key ?? "claude-opus-5-5"];
}

export interface TurnUsage {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  web_searches: number;
  cost_usd: number;
}

export function emptyUsage(model: string): TurnUsage {
  return { model, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, web_searches: 0, cost_usd: 0 };
}

/** מוסיף לסיכום את השימוש של תשובה אחת מהמודל (כל סבב בלולאת הכלים) */
export function addMessageUsage(acc: TurnUsage, msg: Anthropic.Beta.BetaMessage): TurnUsage {
  const u = msg.usage;
  const p = priceFor(msg.model || acc.model);
  const input = u.input_tokens ?? 0;
  const output = u.output_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  acc.input_tokens += input;
  acc.output_tokens += output;
  acc.cache_read_tokens += read;
  acc.cache_write_tokens += write;
  acc.web_searches += searches;
  acc.cost_usd += (input * p.in + output * p.out + read * p.cacheRead + write * p.in * 1.25) / 1e6 + searches * WEB_SEARCH_USD;
  if (msg.model) acc.model = msg.model;
  return acc;
}

/** עלויות שאינן Claude (הערכה לפי מחירון fal; ניתן לכיול במשתני סביבה) */
export const FAL_COST = {
  image: () => Number(process.env.FAL_IMAGE_COST_USD || 0.05),
  transcribe: () => Number(process.env.FAL_STT_COST_USD || 0.01),
};

export async function recordFalUsage(businessId: string, kind: "image" | "transcribe") {
  await repo.recordUsage(businessId, { kind, cost_usd: FAL_COST[kind]() });
}
