/** בדיקה חיה של מפתחות: סטטוס נכון לכל תשובה של השירות, בלי לחשוף ערכים, ומטמון */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const real = globalThis.fetch;
let calls: { url: string; headers: Record<string, string> }[] = [];
function stub(fn: (url: string) => { status: number; body?: string }) {
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
    calls.push({ url: String(u), headers: (init?.headers ?? {}) as Record<string, string> });
    const r = fn(String(u));
    return new Response(r.body ?? "", { status: r.status });
  }) as typeof fetch;
}

beforeEach(async () => {
  calls = [];
  (await import("../lib/key-check"))._clearKeyCache();
  for (const k of ["ZERNIO_API_KEY", "LATE_API_KEY", "FAL_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY", "RESEND_API_KEY"]) delete process.env[k];
});

test("בלי מפתח: missing ובלי קריאה לשירות", async () => {
  const { checkKey } = await import("../lib/key-check");
  stub(() => ({ status: 200 }));
  assert.equal(await checkKey("ZERNIO_API_KEY"), "missing");
  assert.equal(calls.length, 0);
});

test("Zernio: 200 עובד, 401 נדחה; נשלח Bearer לכתובת הפרופילים", async () => {
  const { checkKey, _clearKeyCache } = await import("../lib/key-check");
  process.env.ZERNIO_API_KEY = "sk_test";
  stub(() => ({ status: 200, body: '{"profiles":[]}' }));
  assert.equal(await checkKey("ZERNIO_API_KEY"), "ok");
  assert.equal(calls[0].url, "https://zernio.com/api/v1/profiles");
  assert.equal(calls[0].headers.Authorization, "Bearer sk_test");
  _clearKeyCache();
  stub(() => ({ status: 401, body: '{"error":"Invalid API key"}' }));
  assert.equal(await checkKey("ZERNIO_API_KEY"), "invalid");
});

test("fal: יתרה 0 = אין קרדיט, 403 = מפתח API תקין, 401 = נדחה", async () => {
  const { checkKey, _clearKeyCache } = await import("../lib/key-check");
  process.env.FAL_KEY = "id:secret";
  stub(() => ({ status: 200, body: "0.0" }));
  assert.equal(await checkKey("FAL_KEY"), "no_credit");
  assert.equal(calls[0].headers.Authorization, "Key id:secret");
  _clearKeyCache();
  stub(() => ({ status: 200, body: "12.5" }));
  assert.equal(await checkKey("FAL_KEY"), "ok");
  _clearKeyCache();
  stub(() => ({ status: 403 }));
  assert.equal(await checkKey("FAL_KEY"), "ok");
  _clearKeyCache();
  stub(() => ({ status: 401, body: '{"detail":"No user found for Key ID and Secret"}' }));
  assert.equal(await checkKey("FAL_KEY"), "invalid");
});

test("מטמון: בדיקה שנייה לא פונה שוב; תקלת רשת לא נשמרת", async () => {
  const { checkKey } = await import("../lib/key-check");
  process.env.ANTHROPIC_API_KEY = "k";
  stub(() => {
    throw new Error("ENOTFOUND");
  });
  assert.equal(await checkKey("ANTHROPIC_API_KEY"), "unreachable");
  stub(() => ({ status: 200 }));
  assert.equal(await checkKey("ANTHROPIC_API_KEY"), "ok");
  assert.equal(await checkKey("ANTHROPIC_API_KEY"), "ok");
  assert.equal(calls.length, 2);
});

test("Resend/ElevenLabs: מפתח מוגבל נחשב תקין", async () => {
  const { checkKey } = await import("../lib/key-check");
  process.env.RESEND_API_KEY = "re_x";
  process.env.ELEVENLABS_API_KEY = "el_x";
  stub((u) => (u.includes("resend") ? { status: 401, body: '{"name":"restricted_api_key"}' } : { status: 401, body: '{"detail":{"status":"missing_permissions"}}' }));
  assert.equal(await checkKey("RESEND_API_KEY"), "ok");
  assert.equal(await checkKey("ELEVENLABS_API_KEY"), "ok");
});

test.after(() => {
  globalThis.fetch = real;
});
