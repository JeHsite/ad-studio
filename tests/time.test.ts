import { test } from "node:test";
import assert from "node:assert/strict";
import { israelLocalToUtc } from "../lib/time";

test("זמן ישראל → UTC: חורף +2, קיץ +3", () => {
  assert.equal(israelLocalToUtc("2026-12-01 10:00"), "2026-12-01T08:00:00.000Z");
  assert.equal(israelLocalToUtc("2026-07-15 10:00"), "2026-07-15T07:00:00.000Z");
  assert.equal(israelLocalToUtc("2026-07-15T23:30"), "2026-07-15T20:30:00.000Z");
  assert.equal(israelLocalToUtc("מחר בעשר"), null);
});
