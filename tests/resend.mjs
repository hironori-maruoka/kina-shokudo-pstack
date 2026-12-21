import { start } from '../app/server.mjs';
import assert from 'node:assert/strict';

const app = await start();
try {
  const session = await fetch(app.url + '/order');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const order = {
    requestId: 'A',
    items: [
      { productId: 'curry', quantity: 1 },
      { productId: 'coffee', quantity: 1 },
    ],
  };
  async function post(body) {
    const response = await fetch(app.url + '/api/orders', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return [response.status, (await response.json()).orderId];
  }
  const replies = await Promise.all([post(order), post(order), post(order)]);
  const { n } = app.db.prepare('SELECT count(*) n FROM orders').get();
  console.log(
    'A x 3  HTTP',
    replies
      .map((r) => r[0])
      .sort()
      .join(' / '),
  );
  console.log('A x 3  tickets', n, '  expected 1');
  assert.equal(n, 1, 'one request must produce one ticket');
  assert.deepEqual(replies.sort(), [
    [200, 1],
    [200, 1],
    [201, 1],
  ]);
  const extra = await post({ ...order, requestId: 'B' });
  console.log('B x 1  HTTP', ...extra);
  assert.deepEqual(extra, [201, 2]);
} finally {
  app.close();
}
