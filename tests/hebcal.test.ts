/** לוח עברי: חגים מחושבים נכון (כולל דחיות), ושבת/חג נחשבים ימי מנוחה */
import { test } from "node:test";
import assert from "node:assert/strict";
import { holidayOn, holidaysContext, restDay, upcomingHolidays } from "../lib/hebcal";

const at = (s: string) => new Date(s + "T09:00:00Z");

test("חגים בתאריכים הנכונים", () => {
  assert.equal(holidayOn(at("2026-09-21")), "יום כיפור");
  assert.equal(holidayOn(at("2026-12-05")), "חנוכה (נר 1)");
  assert.equal(holidayOn(at("2026-12-12")), "חנוכה (נר 8)");
  assert.equal(holidayOn(at("2027-03-23")), "פורים"); // שנה מעוברת: אדר ב׳
  assert.equal(holidayOn(at("2027-04-22")), "פסח");
  assert.equal(holidayOn(at("2026-04-22")), "יום העצמאות");
  assert.equal(holidayOn(at("2027-05-12")), "יום העצמאות"); // נדחה מיום שני
  assert.equal(holidayOn(at("2026-12-03")), null);
});

test("ימי מנוחה: שבת וחג כן, חול המועד וחנוכה לא", () => {
  assert.deepEqual(restDay(at("2026-12-05")), { rest: true, reason: "שבת" });
  assert.deepEqual(restDay(at("2027-04-22")), { rest: true, reason: "פסח" });
  assert.equal(restDay(at("2027-04-25")).rest, false);
  assert.equal(restDay(at("2026-12-07")).rest, false);
});

test("מועדים קרובים מאוחדים, ונכנסים להקשר של הסוכן", () => {
  const list = upcomingHolidays(20, at("2026-12-01"));
  assert.deepEqual(list.map((h) => [h.name, h.date, h.until]), [["חנוכה", "2026-12-05", "2026-12-12"]]);
  assert.match(holidaysContext(at("2026-12-01")), /חנוכה 5\.12–12\.12 \(בעוד 4 ימים\)/);
});
