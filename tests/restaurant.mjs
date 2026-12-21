import { chromium } from 'playwright-core';
import { start } from '../app/server.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const dir = process.env.KINA_EVIDENCE || 'evidence/browser/restaurant';
const record = process.env.KINA_RECORD === '1';
const browser = await chromium.launch();
const log = {
  at: new Date().toISOString(),
  sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  node: process.version,
  chromium: browser.version(),
  tests: [],
};
mkdirSync(dir, { recursive: true });
function evidence(test, values) {
  console.log(test, JSON.stringify(values));
  log.tests.push({ test, ...values });
  writeFileSync(dir + '/results.json', JSON.stringify(log, null, 2));
}
async function scenario(tag, run) {
  const app = await start();
  const contexts = [];
  try {
    const getDB = () => ({
      ...app.db
        .prepare(
          `SELECT count(*) AS orders, coalesce(sum(total_yen),0) AS yen,
                 (SELECT count(*) FROM order_items) AS lines FROM orders`,
        )
        .get(),
    });
    assert.match(app.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.deepEqual(getDB(), { orders: 0, lines: 0, yen: 0 });
    async function page(role) {
      const kitchen = role === 'kitchen';
      const viewport = { width: kitchen ? 870 : 390, height: 844 };
      const context = await browser.newContext({
        viewport,
        hasTouch: !kitchen,
        deviceScaleFactor: kitchen ? 2 : 3,
        locale: 'ja-JP',
        ...(record
          ? {
              recordVideo: {
                dir,
                size: { width: viewport.width * 2, height: 1688 },
              },
            }
          : {}),
      });
      contexts.push({ context, role });
      if (kitchen) await context.addCookies([app.kitchenCookie()]);
      const p = await context.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(app.url + (kitchen ? '/kitchen' : '/order'));
      await p.getByTestId(kitchen ? 'kitchen-count' : 'review').waitFor();
      return p;
    }
    const p = await page('guest');
    const ui = (id) => p.getByTestId(id);
    const shot = async (name, target = p) => {
      await target.screenshot({
        path: dir + '/' + tag + '-' + name + '.png',
        animations: 'disabled',
      });
      if (record) await delay(830);
    };
    const basket = async () => {
      for (const id of ['curry-plus', 'coffee-plus', 'review'])
        await ui(id).tap();
      await ui('submit').waitFor();
      assert.equal(await ui('total').innerText(), '1,100円');
    };
    const ticket = async (id) =>
      await p.getByText('#00' + id, { exact: true }).waitFor();
    const retry = async () =>
      await p.getByRole('button', { name: /もう一度確認/ }).waitFor();
    evidence(tag + '/doctor', {
      url: app.url,
      db: ':memory:',
      ...getDB(),
      ...p.viewportSize(),
    });
    await run({ app, p, ui, shot, page, basket, getDB, ticket, retry });
    evidence(tag + '/pass', getDB());
  } finally {
    for (const { context, role } of contexts) {
      const video = context.pages()[0]?.video();
      await context.close();
      if (video) {
        await video.saveAs(dir + '/' + tag + '-' + role + '.webm');
        await video.delete();
      }
    }
    app.close();
  }
}
async function restaurant({ app, p, ui, shot, page, basket, getDB, ticket }) {
  const k = await page('kitchen');
  const requests = [];
  p.on('request', (r) => {
    if (r.method() === 'POST') requests.push(r.postDataJSON());
  });
  await k.getByText('まだ注文はありません').waitFor();
  await shot('empty', k);
  await basket();
  assert.deepEqual(getDB(), { orders: 0, lines: 0, yen: 0 });
  await shot('confirm');
  evidence('V1', { items: 2, price: 1100, ...getDB() });
  const first = p.waitForResponse((r) => r.request().method() === 'POST');
  await ui('submit').tap();
  await ticket(1);
  const accepted = await first;
  assert.equal(accepted.status(), 201);
  assert.equal((await accepted.json()).orderId, 1);
  await k.getByTestId('order-1').waitFor();
  await shot('receipt');
  await shot('first', k);
  assert.deepEqual(getDB(), { orders: 1, lines: 2, yen: 1100 });
  evidence('V2', { orderId: 1, http: 201, ...getDB() });
  const results = [201];
  for (let i = 0; i < 2; i++) {
    const r = await p.request.post(app.url + '/api/orders', {
      data: requests[0],
    });
    const reply = await r.json();
    assert.equal(reply.orderId, 1);
    assert.equal(reply.totalYen, 1100);
    assert.equal(r.status(), 200);
    results.push(r.status());
  }
  const list = async () =>
    (await (await p.request.get(app.url + '/api/orders')).json()).orders;
  assert.equal((await list()).length, 1);
  assert.deepEqual(getDB(), { orders: 1, lines: 2, yen: 1100 });
  await k.reload();
  await k.getByText('伝票 1件').waitFor();
  await shot('replay', k);
  evidence('V3', { http: results, orderIds: [1, 1, 1], ...getDB() });
  await ui('again').tap();
  await basket();
  await ui('submit').tap();
  await ticket(2);
  assert.notEqual(requests[0].requestId, requests[1].requestId);
  assert.deepEqual(requests[0].items, requests[1].items);
  await k.getByTestId('order-2').waitFor();
  await shot('second', k);
  assert.deepEqual(getDB(), { orders: 2, lines: 4, yen: 2200 });
  evidence('V4', {
    orderIds: [1, 2],
    sameItems: true,
    newRequest: true,
    ...getDB(),
  });
  await ui('history').tap();
  await ui('history-2').waitFor();
  await shot('prior');
  await k.getByTestId('cook-1').click();
  await k.getByTestId('serve-1').waitFor();
  await p.reload();
  await ui('history-1').getByText('調理中', { exact: true }).waitFor();
  const history = await list();
  assert.deepEqual(
    history.map((o) => [o.orderId, o.status, o.totalYen]),
    [
      [2, 'accepted', 1100],
      [1, 'cooking', 1100],
    ],
  );
  const actualOrder = await p
    .locator('[data-testid^="history-"]')
    .evaluateAll((rows) =>
      rows.map((r) => r.dataset.testid).filter((x) => /^history-\d+$/.test(x)),
    );
  assert.deepEqual(actualOrder, ['history-2', 'history-1']);
  for (const [n, status] of [
    [1, '調理中'],
    [2, '受付済み'],
  ]) {
    for (const row of [ui('history-' + n), k.getByTestId('order-' + n)]) {
      const txt = await row.innerText();
      for (const word of ['#00' + n, status, 'カレー', 'コーヒー', '1,100円'])
        assert.ok(txt.includes(word), txt);
    }
  }
  await shot('history');
  await shot('kitchen', k);
  evidence('V5', {
    status: history.map((o) => [o.orderId, o.status]),
    ...getDB(),
  });
  const q = await page('later');
  await q.getByTestId('history').tap();
  await q.getByText('まだ注文はありません').waitFor();
  await shot('other-visit', q);
  const reused = await q.request.post(app.url + '/api/orders', {
    data: requests[0],
  });
  assert.equal(reused.status(), 201);
  assert.equal((await reused.json()).orderId, 3);
  await q.reload();
  await q.getByTestId('history-3').waitFor();
  assert.equal(await q.getByTestId('history-1').count(), 0);
  assert.equal((await list()).length, 2);
  await shot('new-visit', q);
  evidence('F4', { oldVisit: [2, 1], nextVisit: [3], sameRequest: true });
}
async function loss({ app, p, ui, shot, basket, getDB, ticket, retry }, limit) {
  const attempts = [];
  await p.route('**/api/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const r = await route.fetch();
    const reply = await r.json();
    attempts.push({
      key: route.request().postDataJSON().requestId,
      id: reply.orderId,
      http: r.status(),
    });
    if (attempts.length <= limit) await route.abort('connectionreset');
    else await route.fulfill({ response: r });
  });
  await basket();
  for (let i = 0; i < Math.min(3, limit + 1); i++) {
    await ui('submit').tap();
    if (i < limit) {
      await p.getByText('結果未確認', { exact: true }).waitFor();
      await retry();
      await shot('unconfirmed-' + (i + 1));
      await p.reload();
      await retry();
      assert.equal(await ui('total').innerText(), '1,100円');
    } else {
      await ticket(1);
      await shot('confirmed');
    }
  }
  assert.equal(attempts.length, Math.min(3, limit + 1));
  assert.equal(new Set(attempts.map((r) => r.key)).size, 1);
  assert.deepEqual(
    attempts.map((r) => r.http),
    [201, ...Array(attempts.length - 1).fill(200)],
  );
  assert.ok(attempts.every((r) => r.id === 1));
  assert.deepEqual(getDB(), { orders: 1, lines: 2, yen: 1100 });
  evidence('loss' + limit, {
    attempts: attempts.length,
    originalTicket: 1,
    confirmed: limit < 3,
    canCheckAgain: limit === 3,
    ...getDB(),
  });
}
async function lateReply({ app, p, ui, shot, basket, getDB, ticket, retry }) {
  const calls = [];
  const first = Promise.withResolvers(),
    third = Promise.withResolvers(),
    processed = Promise.withResolvers();
  await p.route('**/api/orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    const res = await route.fetch();
    const order = await res.json();
    calls.push({
      key: body.requestId,
      ticket: order.orderId,
      http: res.status(),
    });
    const n = calls.length;
    if (n === 1) await first.promise;
    if (n === 3) {
      processed.resolve();
      await third.promise;
      return route.abort('connectionreset');
    }
    await route.fulfill({ response: res });
  });
  try {
    await basket();
    await ui('submit').tap();
    await retry();
    await shot('A-times-out');
    await ui('submit').tap();
    await ticket(1);
    await shot('A-recovered');
    await ui('again').tap();
    await basket();
    await ui('submit').tap();
    await Promise.race([
      processed.promise,
      delay(8000, 0, { ref: false }).then(() => {
        throw Error('B did not arrive');
      }),
    ]);
    await shot('B-sent');
    assert.equal(calls[0].key, calls[1].key);
    assert.notEqual(calls[1].key, calls[2].key);
    assert.deepEqual(
      calls.map((r) => r.ticket),
      [1, 1, 2],
    );
    const seen = p.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.request().postDataJSON().requestId === calls[0].key,
    );
    first.resolve();
    await (await seen).finished();
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    third.resolve();
    await p.waitForFunction(
      () =>
        document.body.innerText.includes('結果未確認') ||
        !document.querySelector('[data-testid=submit]'),
    );
    await shot('A-late');
    await p.reload();
    await p.locator('button').first().waitFor();
    await shot('after-reload');
    const pending = await ui('submit').isVisible();
    evidence('F2/KeepPending', {
      sent: 'A A B',
      delivered: 'A retry, A late, B lost',
      pending,
      screen: await p.locator('h1').first().innerText(),
      ...getDB(),
    });
    assert.equal(
      pending,
      true,
      'KeepPending: late A cleared B before recovery',
    );
    await retry();
    assert.equal(await ui('total').innerText(), '1,100円');
    await ui('submit').tap();
    await ticket(2);
    assert.equal(calls[2].key, calls[3].key);
    assert.deepEqual(
      calls.map((r) => [r.ticket, r.http]),
      [
        [1, 201],
        [1, 200],
        [2, 201],
        [2, 200],
      ],
    );
    assert.deepEqual(getDB(), { orders: 2, lines: 4, yen: 2200 });
    await shot('recovered');
    evidence('F2/recovered', {
      http: calls.map((c) => c.http),
      tickets: calls.map((c) => c.ticket),
      originalB: true,
      ...getDB(),
    });
  } finally {
    first.resolve();
    third.resolve();
  }
}
try {
  await scenario('V', restaurant);
  await scenario('T4', (ctx) => loss(ctx, 1));
  await scenario('F3-2', (ctx) => loss(ctx, 2));
  await scenario('F3-3', (ctx) => loss(ctx, 3));
  await scenario('F2', lateReply);
} finally {
  await browser.close();
}
