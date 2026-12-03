/**
 * חיבורים "מתים" אחרי הקפאת שרת (Vercel): קריאות חוזרות לעבוד על חיבורים חדשים במקום להיתקע.
 * הבדיקה עם Postgres אמיתי רצה רק כש-TEST_DATABASE_URL מוגדר (למשל postgres://saar_app:...@127.0.0.1:5432/saarqa).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";

// המודול קורא את הזמנים בטעינה: מגדירים לפני כל import שלו
process.env.DB_QUERY_TIMEOUT_MS = "1500";
process.env.DB_IDLE_RECYCLE_MS = "1000";

test("isReadOnly: רק קריאות מקבלות ניסיון שני", async () => {
  const { isReadOnly } = await import("../lib/db/client");
  assert.equal(isReadOnly("select * from leads where business_id = $1"), true);
  assert.equal(isReadOnly("  WITH x as (select 1) select * from x"), true);
  assert.equal(isReadOnly("select updated_at from video_projects"), true);
  assert.equal(isReadOnly("insert into leads (id) values ($1)"), false);
  assert.equal(
    isReadOnly(
      "with x as (update tasks set status = 'done' returning *) select * from x",
    ),
    false,
  );
  assert.equal(isReadOnly("update businesses set name = $1"), false);
});

const target = process.env.TEST_DATABASE_URL;
test(
  "חיבורים שמתו באמצע: הדף נטען בכל זאת",
  { skip: !target && "TEST_DATABASE_URL לא מוגדר" },
  async () => {
    const u = new URL(target!);
  const upstream = { port: Number(u.port || 5432), host: u.hostname };
    const live = new Set<{ dead: boolean }>();
    const server = net.createServer((c) => {
      const st = { dead: false };
      live.add(st);
      const up = net.connect(upstream.port, upstream.host);
      c.on("data", (d) => !st.dead && up.write(d));
      up.on("data", (d) => !st.dead && c.write(d));
      const close = () => (live.delete(st), c.destroy(), up.destroy());
      for (const s of [c, up]) s.on("error", close).on("close", close);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as net.AddressInfo).port;
    u.host = `127.0.0.1:${port}`;
    process.env.DATABASE_URL = u.toString();
    const { getDb } = await import("../lib/db/client");
    const db = await getDb();
    const batch = () =>
      Promise.all(
        Array.from({ length: 9 }, (_, i) =>
          db.query<{ n: number }>(`select ${i} as n`),
        ),
      );
    try {
      await batch();
      for (const s of live) s.dead = true; // כל החיבורים הפתוחים מתים בשקט
      const t = Date.now();
      const rows = await batch();
      assert.deepEqual(
        rows.map((r) => r[0].n),
        [0, 1, 2, 3, 4, 5, 6, 7, 8],
      );
      assert.ok(Date.now() - t < 5000, "התאושש תוך ניסיון אחד");
      for (const s of live) s.dead = true;
      await new Promise((r) => setTimeout(r, 1200)); // שקט: המאגר מתחלף לפני הבקשה הבאה
      const t2 = Date.now();
      await batch();
      assert.ok(Date.now() - t2 < 1000, "אחרי שקט אין בכלל המתנה");
    } finally {
      server.close();
      setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref();
    }
  },
);
