import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { start } from '../app/server.mjs';

const dir = process.env.KINA_EVIDENCE || 'evidence/browser/review';
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
const results = {};
async function trial(check) {
  const app = await start();
  const c = await b.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  try {
    const p = await c.newPage();
    p.setDefaultTimeout(6000);
    await p.goto(app.url + '/order');
    const ui = (id) => p.getByTestId(id);
    const shot = (page, name) =>
      page.screenshot({ path: dir + '/' + name + '.png' });
    await ui('curry-plus').tap();
    await ui('review').tap();
    await ui('submit').waitFor();
    await check({ p, c, app, ui, shot });
  } finally {
    await c.close();
    app.close();
  }
}
try {
  await trial(async ({ p, ui, shot }) => {
    await p.goBack();
    await ui('coffee-plus').tap();
    await shot(p, 'cart');
    const cart = await ui('total').innerText();
    await p.goForward();
    await p.waitForFunction(
      () =>
        document.querySelector('h1') &&
        !!document.querySelector('[data-testid=total]'),
    );
    if (await ui('review').isVisible()) await ui('review').tap();
    await ui('submit').waitFor();
    await shot(p, 'draft');
    results.draft = { cart, confirm: await ui('total').innerText() };
  });
  await trial(async ({ p, c, app, ui, shot }) => {
    await p.route(
      '**/api/orders',
      async (route) => {
        await route.fetch();
        await route.abort('connectionreset');
      },
      { times: 1 },
    );
    await ui('submit').tap();
    await p.getByRole('button', { name: /もう一度確認/ }).waitFor();
    await shot(p, 'old-tab');
    await c.clearCookies();
    const q = await c.newPage();
    await q.goto(app.url + '/order');
    await q.getByTestId('history').tap();
    await q.getByText('まだ注文はありません').waitFor();
    await shot(q, 'new-visit');
    const response = p.waitForResponse((r) => r.request().method() === 'POST');
    await ui('submit').tap();
    const status = (await response).status();
    const orders = (await (await q.request.get(app.url + '/api/orders')).json())
      .orders;
    await q.reload();
    if (orders.length) await q.getByTestId('history-2').waitFor();
    else await q.getByText('まだ注文はありません').waitFor();
    await shot(q, 'after-retry');
    await shot(p, 'rejected');
    results.session = {
      status,
      laterVisit: orders.length,
      stored: app.db.prepare('SELECT count(*) n FROM orders').get().n,
    };
  });
  await trial(async ({ app, c, ui, shot }) => {
    const staff = await b.newContext({ viewport: { width: 870, height: 844 } });
    try {
      await staff.addCookies([app.kitchenCookie()]);
      const k = await staff.newPage();
      await k.goto(app.url + '/kitchen');
      await k.getByText('まだ注文はありません').waitFor();
      let replies = 0;
      await k.route('**/api/kitchen/orders', async (route) => {
        const response = await route.fetch();
        await new Promise((done) => setTimeout(done, 1070));
        if (k.isClosed()) return;
        await route.fulfill({ response });
        replies++;
      });
      await ui('submit').tap();
      await ui('ticket').waitFor();
      const visible = await k
        .getByTestId('order-1')
        .waitFor({ timeout: 4400 })
        .then(
          () => true,
          (err) => {
            if (err.name !== 'TimeoutError') throw err;
            return false;
          },
        );
      await shot(k, 'slow-kitchen');
      results.kitchen = { delay: 1070, replies, visible };
      console.log('slow-kitchen', JSON.stringify(results.kitchen));
    } finally {
      await staff.close();
    }
  });

  console.log('stale-tab', JSON.stringify(results.session));
  console.log('cart', JSON.stringify(results.draft));
  writeFileSync(dir + '/review.json', JSON.stringify(results, null, 2));
  assert.equal(results.kitchen.visible, true);
  assert.deepEqual(results.draft, { cart: '1,100円', confirm: '1,100円' });
  assert.deepEqual(results.session, { status: 412, laterVisit: 0, stored: 1 });
} finally {
  await b.close();
}
