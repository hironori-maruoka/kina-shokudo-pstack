import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { deepStrictEqual, equal } from 'node:assert';
const db = new DatabaseSync(':memory:');
db.exec(
  'CREATE TABLE tickets(id INTEGER PRIMARY KEY, visit INTEGER, req INTEGER, items TEXT, yen INTEGER, UNIQUE(visit,req))',
);
const write = db.prepare(
  'INSERT OR IGNORE INTO tickets(visit,req,items,yen) VALUES(?,?,?,?)',
);
const get = db.prepare('SELECT * FROM tickets WHERE visit=? AND req=?');
const count = db.prepare('SELECT count(*) AS n FROM tickets');
function submit(v, k, xs) {
  if (
    !xs.length ||
    xs.some(
      ([i, n]) =>
        ![0, 1, 2].includes(i) || !Number.isInteger(n) || n < 1 || n > 9,
    ) ||
    new Set(xs.map((x) => x[0])).size !== xs.length
  )
    return 400;
  const items = JSON.stringify([...xs].sort(([a], [b]) => a - b));
  const cost = xs.reduce((s, [i, n]) => s + [800, 900, 300][i] * n, 0);
  if (write.run(v, k, items, cost).changes) return 201;
  return get.get(v, k).items === items ? 200 : 409;
}
const seen = new Set();
for (const row of readFileSync('vectors.csv', 'utf8').trim().split(/\r?\n/)) {
  db.exec('DELETE FROM tickets');
  const [a, b, c, ...expected] = row.split(',').map(Number);
  seen.add([a, b, c].join());
  const xs = [a, b, c].map((n, i) => [i, n]).filter((x) => x[1]);
  const got = [
    submit(7, 1, xs),
    submit(7, 1, [...xs].reverse()),
    submit(7, 1, [[0, a === 1 ? 2 : 1]]),
    submit(7, 2, xs),
    submit(8, 1, xs),
    get.get(7, 1).yen,
    count.get().n,
  ];
  deepStrictEqual(got, expected, row);
}
equal(seen.size, 1000);
console.log(
  'Matched 1000 carts (including empty), 5000 POST decisions, stored price and row count.',
);
