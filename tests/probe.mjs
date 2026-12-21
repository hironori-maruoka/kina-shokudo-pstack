import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { start } from '../demo/sample.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const only = process.argv[2];
if (only && !['fixed', 'duplicate', 'stale'].includes(only))
  throw Error('Unknown version');
mkdirSync('evidence/browser', { recursive: true });
const results = [];
const chrome = await chromium.launch();
console.log('Chromium', chrome.version());
try {
  for (const mode of only ? [only] : ['fixed', 'duplicate', 'stale', 'fixed']) {
    const a = await start(mode);
    const p = await chrome.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    p.setDefaultTimeout(10000);
    const tap = async (selector, n) => {
      await p.locator('#' + selector).tap();
      for (let i = 0; i < 400 && a.queue.length < n; i++) await delay(20);
      assert.equal(a.queue.length, n);
    };
    try {
      await p.goto(a.url);
      await tap('add', 0);
      await tap('send', 1);
      await tap('retry', 2);
      a.queue[1].send();
      await p.getByText('応答 A').first().waitFor();
      await tap('add', 2);
      await tap('send', 3);
      a.queue[0].send();
      await p.getByText('応答 A').nth(1).waitFor();
      a.queue[2].drop();
      await p.getByText('応答なし B').waitFor();
      await p.reload();
      const status = await p.locator('#status').innerText();
      await p.screenshot({
        path: 'evidence/browser/' + mode + '-after-reload.png',
      });
      const rows = a.rows();
      const fails = [];
      if (rows.filter((x) => x.requestId === 'A').length !== 1)
        fails.push('OneTicket');
      if (status !== '保留中 B') fails.push('KeepPending');
      if (!fails.length) {
        await tap('retry', 4);
        a.queue[3].send();
        await p.getByText('応答 B #2').waitFor();
        assert.equal(a.rows().length, 2);
        assert.equal(await p.locator('#status').innerText(), '保留中 なし');
      }
      results.push({
        mode,
        rows,
        status,
        fails,
        recoveredB: a.queue[3]?.ticket,
      });
      console.log(results.at(-1));
      writeFileSync(
        'evidence/browser/results.json',
        JSON.stringify(results, null, 2),
      );
      if (only && fails.length) process.exitCode = 1;
      if (!only)
        assert.deepEqual(
          fails,
          { fixed: [], duplicate: ['OneTicket'], stale: ['KeepPending'] }[mode],
        );
    } finally {
      await p.close();
      a.close();
    }
  }
} finally {
  await chrome.close();
}
