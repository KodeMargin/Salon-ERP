import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test@localhost/test"; // db.ts builds the pool on import; nothing connects
const { queued } = await import("./db.ts");

test("queued runs Promise.all queries one at a time, in order, and passes errors through", async () => {
  let busy = false;
  const seen = [];
  const client = {
    async query(sql) {
      assert.equal(busy, false, `"${sql}" sent while another query was running`);
      busy = true;
      await new Promise((r) => setTimeout(r, 5));
      busy = false;
      seen.push(sql);
      if (sql === "bad") throw new Error("boom");
      return { rows: [sql] };
    },
  };
  const c = queued(client);
  const [a, b, err, d] = await Promise.allSettled([c.query("a"), c.query("b"), c.query("bad"), c.query("d")]);
  assert.deepEqual([a.value.rows, b.value.rows, d.value.rows], [["a"], ["b"], ["d"]]);
  assert.equal(err.reason.message, "boom");
  assert.deepEqual(seen, ["a", "b", "bad", "d"]);
});
