import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { start } from '../app/server.mjs';

const app = await start();
const products = ['curry', 'ramen', 'coffee'];
async function visit() {
  const response = await fetch(app.url + '/order');
  assert.equal(response.status, 200);
  await response.arrayBuffer();
  return response.headers.get('set-cookie').split(';')[0];
}
async function submit(cookie, requestId, items) {
  const result = await fetch(app.url + '/api/orders', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ requestId, items }),
  });
  const value = await result.json();
  if (result.ok) assert.equal(value.requestId, requestId);
  return result.status;
}
try {
  const guests = [await visit(), await visit()];
  const seen = new Set();
  const output = [];
  const total = app.db.prepare('SELECT count(*) n FROM orders');
  const amount = app.db.prepare('SELECT total_yen FROM orders WHERE id=1');
  const vectors = readFileSync('vectors.csv', 'utf8').trim().split(/\r?\n/);
  assert.equal(vectors.length, 1000);
  for (const row of vectors) {
    app.db.exec('DELETE FROM order_items; DELETE FROM orders');
    const [a, b, c, ...expected] = row.split(',').map(Number);
    assert.ok([a, b, c].every((n) => Number.isInteger(n) && n >= 0 && n <= 9));
    seen.add([a, b, c].join());
    const items = [a, b, c]
      .map((quantity, i) => ({ productId: products[i], quantity }))
      .filter((x) => x.quantity);
    const actual = [
      await submit(guests[0], '1', items),
      await submit(guests[0], '1', items.toReversed()),
      await submit(guests[0], '1', [
        { productId: 'curry', quantity: a === 1 ? 2 : 1 },
      ]),
      await submit(guests[0], '2', items),
      await submit(guests[1], '1', items),
      amount.get().total_yen,
      total.get().n,
    ];
    assert.deepEqual(actual, expected, row);
    output.push([a, b, c, ...actual].join(','));
  }
  assert.equal(seen.size, 1000);
  writeFileSync('http-observed.csv', output.join('\n') + '\n');
  console.log(
    'POST /api/orders | 1000 carts | 5000 HTTP responses | SQLite amounts and counts matched Lean.',
  );
} finally {
  app.close();
}
