import { chromium } from 'playwright-core';
import { start } from '../app/server.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const folder = process.env.KINA_EVIDENCE || 'evidence/stages';
mkdirSync(folder, { recursive: true });
const b = await chromium.launch();
const snap = (p, name) =>
  p.screenshot({ path: folder + '/' + name + '.png', animations: 'disabled' });
const data = {
  at: new Date().toISOString(),
  version: b.version(),
  sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
};
try {
  for (const mode of ['tap', 'keyboard', 'triple', 'parallel']) {
    const a = await start();
    const mobile = ['tap', 'keyboard'].includes(mode);
    const size = mobile
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 };
    const c = await b.newContext({
      viewport: size,
      hasTouch: mobile,
      deviceScaleFactor: mobile ? 3 : 1.5,
      locale: 'ja-JP',
    });
    const p = await c.newPage();
    const staff = await b.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1.5,
      locale: 'ja-JP',
    });
    await staff.addCookies([a.kitchenCookie()]);
    const k = await staff.newPage();
    const find = (id) => p.getByTestId(id);
    const ids = [],
      codes = [];
    p.setDefaultTimeout(5000);
    try {
      await k.goto(a.url + '/kitchen');
      await k.getByText('まだ注文はありません').waitFor();
      await p.goto(a.url + '/order');
      await find('review').waitFor();
      if (mode === 'tap') await snap(p, 'menu');
      await find('curry-plus').click();
      await find('coffee-plus').click();
      if (mode === 'tap') await snap(p, 'basket');
      await find('review').click();
      await find('submit').waitFor();
      const bb = await find('submit').boundingBox();
      const center = [bb.x + bb.width / 2, bb.y + bb.height / 2];
      const hit = await p.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return {
          element: el.tagName,
          selector: el.className?.baseVal || el.className,
          button: !!el.closest('button'),
        };
      }, center);
      p.on('request', (r) => {
        if (r.method() === 'POST') ids.push(r.postDataJSON().requestId);
      });
      p.on('response', (r) => {
        if (r.request().method() === 'POST') codes.push(r.status());
      });
      if (mode === 'tap') {
        await snap(p, 'confirm');
        await p.touchscreen.tap(...center);
        await delay(550);
        await snap(p, 'after-tap');
      } else if (mode === 'keyboard') {
        await find('submit').focus();
        await p.keyboard.press('Enter');
        await find('ticket').waitFor();
        await snap(p, 'enter');
      } else if (mode === 'triple') {
        await p.route('**/api/orders', async (route) => {
          const response = await route.fetch();
          await delay(1000);
          await route.fulfill({ response });
        });
        for (let tap = 0; tap < 3; tap++) {
          await p.mouse.click(...center);
          await delay(65);
        }
        await snap(p, 'waiting');
        await find('ticket').waitFor();
        await delay(420);
        await snap(p, 'arrived');
      } else {
        const body = {
          requestId: 'captured-A',
          items: [
            { productId: 'curry', quantity: 1 },
            { productId: 'coffee', quantity: 1 },
          ],
        };
        const result = await Promise.all(
          [0, 1, 2].map(async () => {
            const response = await c.request.post(a.url + '/api/orders', {
              data: body,
            });
            ids.push(body.requestId);
            return response.status();
          }),
        );
        codes.push(...result.sort());
      }
      const totals = a.db
        .prepare(
          'SELECT count(*) tickets, (SELECT count(*) FROM order_items) lines, coalesce(sum(total_yen),0) yen FROM orders',
        )
        .get();
      await k
        .getByText('伝票 ' + totals.tickets + '件', { exact: true })
        .waitFor();
      await snap(k, 'kitchen-' + mode);
      const obs = {
        size,
        center,
        hit,
        posts: ids.length,
        requests: new Set(ids).size,
        codes,
        ...totals,
      };
      data[mode] = obs;
      console.log(
        mode,
        size.width,
        hit.element,
        String(hit.selector),
        'POST',
        ids.length,
        'IDs',
        obs.requests,
        'HTTP',
        codes.join('/'),
        'tickets',
        totals.tickets,
        'lines',
        totals.lines,
        'yen',
        totals.yen,
      );
    } finally {
      await c.close();
      await staff.close();
      a.close();
    }
  }
  writeFileSync(folder + '/actual.json', JSON.stringify(data, null, 2));
  if (process.argv[2]) {
    const expected = {
      before: [0, 1, 3, 3],
      intermediate: [1, 1, 1, 3],
      fixed: [1, 1, 1, 1],
    }[process.argv[2]];
    assert.deepEqual(
      ['tap', 'keyboard', 'triple', 'parallel'].map(
        (mode) => data[mode].tickets,
      ),
      expected,
    );
    assert.equal(data.triple.posts, process.argv[2] === 'before' ? 3 : 1);
    assert.equal(data.parallel.posts, 3);
    assert.equal(data.triple.requests, 1);
    assert.equal(data.parallel.requests, 1);
  }
} finally {
  await b.close();
}
