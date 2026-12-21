// Independent hold-out. The expected basket, price and transition data come from
// the contract. No application helpers are imported apart from start().
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const second = args.includes('--second');
const [entry, output, extra] = args.filter(x => x !== '--second');
if (!entry || extra || entry.startsWith('-') || (output && !output.endsWith('.json'))) {
  console.error('node examiner.mjs server.mjs [report.json] [--second]');
  process.exit(2);
}

const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const report = {
  suite: second ? 'second' : 'first',
  started: new Date().toISOString(),
  node: process.version,
  examinerSha256: sha(new URL(import.meta.url)),
  scope: 'HTTP on loopback + SQLite, one isolated database per case',
  cases: [],
};
let start;
try {
  report.serverEntrySha256 = sha(entry);
  ({ start } = await import(pathToFileURL(resolve(entry))));
  if (typeof start !== 'function') throw new TypeError();
} catch {
  console.error('Cannot load the server entry or its start export.');
  process.exit(2);
}

const prices = { curry: 800, coffee: 300, ramen: 900 };
const line = (productId, quantity) => ({ productId, quantity });
const basket = second
  ? [line('coffee', 3), line('ramen', 4)]
  : [line('ramen', 2), line('curry', 7)];
const other = second ? [line('curry', 9)] : [line('coffee', 6)];
const key = num => (second ? 'ref-77-' : 'ref-21-') + num;
const total = items => items.reduce((sum, x) => sum + x.quantity * prices[x.productId], 0);
const changed = items => items.map((x, i) => i === Number(second)
  ? line(x.productId, x.quantity - 1) : x);
const num = x => Number.isSafeInteger(x) ? x : null;
const state = x => ['accepted', 'cooking', 'served'].includes(x) ? x : null;
const id = data => num(data?.orderId);
const safeRows = items => Array.isArray(items)
  ? items.map(x => [Object.hasOwn(prices, x?.productId) ? x.productId : '?',
    num(x?.quantity), num(x?.priceYen)]).sort(([a], [b]) => a.localeCompare(b))
  : null;
function ticket(orderId, items, status = 'accepted') {
  return {
    id: orderId, yen: total(items), state: status,
    items: safeRows(items.map(x => ({ ...x, priceYen: prices[x.productId] }))),
  };
}
function observed(x) {
  return { id: id(x), yen: num(x?.totalYen), state: state(x?.status), items: safeRows(x?.items) };
}
function readDB(db) {
  const rows = db.prepare('SELECT id AS orderId, total_yen AS totalYen, status FROM orders ORDER BY id').all();
  const lines = db.prepare('SELECT order_id, product_id AS productId, quantity, price_yen AS priceYen FROM order_items').all();
  return {
    orders: rows.map(row => observed({ ...row, items: lines.filter(x => x.order_id === row.orderId) })),
    lineCount: lines.length,
  };
}
function expectedDB(orders) {
  return { orders, lineCount: orders.reduce((n, x) => n + x.items.length, 0) };
}
const kitchen = '/api/kitchen/orders';
const guest = '/api/orders';

async function runCase(test, title, fn) {
  const item = { test, title, checks: [] };
  report.cases.push(item);
  function check(property, expected, actual) {
    const pass = isDeepStrictEqual(actual, expected);
    item.checks.push({ property, expected, actual, pass });
    return pass;
  }
  let app;
  let step = 'start';
  try {
    app = await start({ dbPath: ':memory:', failAfterHeader: test === 'F5' });
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(app.url)) throw new Error();
    const db = app.db;
    step = 'empty DB';
    if (!check('initial', expectedDB([]), readDB(db))) throw new Error();
    async function http(cookie, path, method = 'GET', payload) {
      step = method + ' ' + path;
      const headers = {};
      if (cookie) headers.cookie = cookie;
      if (payload !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(app.url + path, {
        method, headers, redirect: 'error', signal: AbortSignal.timeout(8000),
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      const raw = await res.text();
      let data = null;
      if (res.ok && raw && path !== '/order') data = JSON.parse(raw);
      return { code: res.status, data, headers: res.headers };
    }
    async function visit() {
      const home = await http(null, '/order');
      const cookie = home.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
      if (home.code !== 200 || !cookie) throw new Error();
      return cookie;
    }
    function staff() {
      const c = app.kitchenCookie();
      if (!c.name || !c.value) throw new Error();
      return c.name + '=' + c.value;
    }
    const post = (who, k, items) => http(who, guest, 'POST', { requestId: key(k), items });
    const patch = (who, n, status) => http(who, kitchen + '/' + n, 'PATCH', { status });
    async function list(label, who, path, expected) {
      const resp = await http(who, path);
      const orders = resp.data?.orders;
      check(label, { code: 200, orders: expected }, {
        code: resp.code, orders: Array.isArray(orders) ? orders.map(observed) : null,
      });
    }
    async function create(who, k, items) {
      const { code, data } = await post(who, k, items);
      const n = id(data);
      check('new.' + k, [201, true, total(items), 'accepted'],
        [code, n > 0, num(data?.totalYen), state(data?.status)]);
      return n;
    }
    async function replay(who, k, items, expectedID) {
      const res = await post(who, k, items);
      check('replay.' + k, [200, expectedID, total(items)],
        [res.code, id(res.data), num(res.data?.totalYen)]);
    }
    const stored = (label, expected) => check(label, expectedDB(expected), readDB(db));
    await fn({ check, db, http, visit, staff, post, patch, list, create, replay, stored });
  } catch {
    item.error = { step, reason: 'Fixture, protocol or execution error. Not a verified counterexample.' };
  } finally {
    try { await app?.close(); } catch { item.error = { step: 'close' }; }
  }
  item.pass = !item.error && item.checks.length > 1 && item.checks.every(c => c.pass);
}

await runCase('T3', 'Single receipt for three concurrent submissions', async ({
  check, visit, staff, post, list, replay, stored,
}) => {
  const a = await visit();
  const replies = await Promise.all([0, 1, 2].map(() => post(a, 3, basket)));
  const ids = replies.map(r => id(r.data));
  const n = ids[0];
  check('parallel.httpCodes', [200, 200, 201], replies.map(x => x.code).sort());
  check('parallel.oneTicket', [n, n, n], ids);
  check('parallel.validIds', true, ids.every(x => x > 0));
  check('parallel.amounts', Array(3).fill(total(basket)), replies.map(r => num(r.data?.totalYen)));
  const one = [ticket(n, basket)];
  stored('parallel.stored', one);
  if (second) await replay(a, 3, basket.toReversed(), n);
  await list('parallel.kitchen', staff(), kitchen, one);
  await list('parallel.history', a, guest, one);
});

await runCase('T5', 'Quantity conflict cannot replace original', async ({
  check, visit, create, post, replay, stored, list,
}) => {
  const a = await visit();
  const n = await create(a, 5, basket);
  if (second) await replay(a, 5, basket, n);
  const res = await post(a, 5, changed(basket));
  check('quantity.rejected', 409, res.code);
  stored('quantity.unchanged', [ticket(n, basket)]);
  await list('quantity.history', a, guest, [ticket(n, basket)]);
  await replay(a, 5, basket.toReversed(), n);
});

await runCase('T6', 'Visits on one table remain separate', async ({
  check, visit, staff, create, list, http, patch, stored,
}) => {
  const a = await visit();
  const n = await create(a, 6, other);
  const b = await visit();
  const [ma, mb] = await Promise.all([a, b].map(who => http(who, '/api/menu')));
  check('sessions.sameTable', [200, 200, true, true, true], [
    ma.code, mb.code, ma.data?.table === '03', mb.data?.table === '03',
    Boolean(ma.data?.visitId && mb.data?.visitId && ma.data.visitId !== mb.data.visitId),
  ]);
  await list('sessions.emptyHistory', b, guest, []);
  const forbidden = [
    () => http(b, kitchen), () => patch(b, n, 'cooking'),
  ];
  if (second) forbidden.reverse();
  for (const attempt of forbidden) check('sessions.kitchenDenied', 403, (await attempt()).code);
  const one = [ticket(n, other)];
  await list('sessions.kitchenIntact', staff(), kitchen, one);
  await list('sessions.originalHistory', a, guest, one);
  stored('sessions.unchanged', one);
});

await runCase('T7', 'Reject bad carts without partial inserts', async ({
  check, visit, post, create, stored,
}) => {
  const a = await visit();
  const bad = [
    ['empty', []], ['zero', [line('coffee', 0)]], ['ten', [line('curry', 10)]],
    ['fraction', [line('ramen', 1.5)]], ['unknown', [line('cake', 1)]],
    ['duplicate', [line('coffee', 2), line('coffee', 1)]],
  ];
  if (second) {
    bad.reverse();
    for (const [, items] of bad) {
      if (items.length) items.unshift(line(items[0].productId === 'curry' ? 'ramen' : 'curry', 3));
    }
  }
  for (const [label, items] of bad) {
    const res = await post(a, 7, items);
    check('invalid.' + label, 400, res.code);
    stored(label + '.empty', []);
  }
  const valid = [line('ramen', 1)];
  const n = await create(a, 7, valid);
  stored('invalid.noResidue', [ticket(n, valid)]);
});

await runCase('T8', 'State transitions visible on both surfaces', async ({
  check, visit, staff, create, patch, list, stored,
}) => {
  const a = await visit();
  const cook = staff();
  const n = await create(a, 8, basket);
  if (second) check('state.absent', 404, (await patch(cook, n + 17, 'cooking')).code);
  check('state.noSkip', 409, (await patch(cook, n, 'served')).code);
  await list('state.afterRejection', a, guest, [ticket(n, basket)]);
  for (const status of ['cooking', 'served']) {
    const r = await patch(cook, n, status);
    check('state.' + status, true, [200, 204].includes(r.code));
    const current = [ticket(n, basket, status)];
    await list(status + '.history', a, guest, current);
    await list(status + '.kitchen', cook, kitchen, current);
    stored(status + '.stored', current);
  }
});

await runCase('F1', 'Permutation, conflict, and same meal as a new intent', async ({
  check, visit, staff, post, create, replay, stored, list,
}) => {
  const a = await visit();
  const items = [...basket, ...other];
  const n = await create(a, 11, items);
  const rotated = [items[2], ...items.slice(0, 2)];
  await replay(a, 11, rotated, n);
  const conflict = await post(a, 11, changed(rotated));
  check('permutation.conflict', 409, conflict.code);
  stored('permutation.preserved', [ticket(n, items)]);
  if (second) {
    // At menu prices 3 coffees and 1 ramen have equal value.
    const swapped = [line('ramen', 5), ...other];
    check('permutation.equalValue', total(items), total(swapped));
    check('permutation.differentProducts', 409, (await post(a, 11, swapped)).code);
  }
  const m = await create(a, 12, items);
  check('permutation.secondIntent', true, n !== m);
  await replay(a, 11, items.toReversed(), n);
  await replay(a, 12, rotated, m);
  const orders = [ticket(n, items), ticket(m, items)];
  stored('permutation.twoOrders', orders);
  await list('permutation.newestFirst', a, guest, orders.toReversed());
  await list('permutation.oldestFirst', staff(), kitchen, orders);
});

await runCase('F4', 'Same key reused during a later visit', async ({
  check, db, visit, staff, create, replay, list, stored, patch, post,
}) => {
  const a = await visit();
  const n = await create(a, 14, basket);
  const b = await visit();
  const following = second ? basket.toReversed() : other;
  const m = await create(b, 14, following);
  check('visits.distinctReceipts', true, n !== m);
  check('visits.distinctKeys', [2, 1], [
    db.prepare('SELECT COUNT(DISTINCT visit_id) n FROM orders').get().n,
    db.prepare('SELECT COUNT(DISTINCT request_id) n FROM orders').get().n,
  ]);
  await Promise.all([replay(a, 14, basket, n), replay(b, 14, following, m)]);
  const older = ticket(n, basket);
  const newer = ticket(m, following);
  await list('visits.first', a, guest, [older]);
  await list('visits.second', b, guest, [newer]);
  await list('visits.kitchen', staff(), kitchen, [older, newer]);
  stored('visits.database', [older, newer]);
  if (second) {
    const cook = staff();
    const next = await patch(cook, m, 'cooking');
    check('visits.nextCooking', true, [200, 204].includes(next.code));
    const p = await create(a, 41, other);
    await replay(b, 14, basket, m);
    check('visits.crossCheck', 409, (await post(b, 14, other)).code);
    const active = ticket(m, following, 'cooking');
    const extra = ticket(p, other);
    await list('visits.firstAgain', a, guest, [extra, older]);
    await list('visits.secondAgain', b, guest, [active]);
    await list('visits.interleaved', cook, kitchen, [older, active, extra]);
    stored('visits.crossCheckDB', [older, active, extra]);
  }
});

await runCase('F5', 'Atomicity across one injected header failure', async ({
  check, visit, staff, post, create, replay, list, stored,
}) => {
  const a = await visit();
  const cook = staff();
  const items = [...basket, ...other];
  const failed = await post(a, 15, items);
  check('transaction.injected', 500, failed.code);
  stored('transaction.rollback', []);
  await list('transaction.noGuestReceipt', a, guest, []);
  await list('transaction.noKitchenReceipt', cook, kitchen, []);
  const before = [];
  if (second) {
    const b = await visit();
    before.push(ticket(await create(b, 15, other), other));
  }
  const n = await create(a, 15, items);
  await replay(a, 15, items.toReversed(), n);
  const committed = ticket(n, items);
  stored('transaction.recovery', [...before, committed]);
  await list('transaction.guest', a, guest, [committed]);
  await list('transaction.kitchen', cook, kitchen, [...before, committed]);
});

await runCase('F6', 'Two readers and one winning claim', async ({
  check, db, visit, staff, create, patch, list, stored,
}) => {
  const a = await visit();
  const n = await create(a, 16, other);
  const cooks = [staff(), staff()];
  check('claim.distinctSessions', true, cooks[0] !== cooks[1]);
  if (second) cooks.reverse();
  await Promise.all(cooks.map((c, i) =>
    list('claim.read' + (i + 1), c, kitchen, [ticket(n, other)])));
  const results = await Promise.all(cooks.map(c => patch(c, n, 'cooking')));
  const codes = results.map(r => r.code);
  const winner = codes.findIndex(code => code === 200 || code === 204);
  check('claim.oneWinner', [200, 409], codes.map(c => c === 204 ? 200 : c).sort());
  if (winner === -1) return;
  const owner = () => db.prepare('SELECT staff_id FROM orders WHERE id = ?').get(n)?.staff_id;
  const held = owner();
  check('claim.assigned', true, held !== null && held !== undefined && held !== '');
  const loser = cooks[1 - winner];
  await list('claim.loserRefresh', loser, kitchen, [ticket(n, other, 'cooking')]);
  check('claim.noTakeover', 409, (await patch(loser, n, 'cooking')).code);
  check('claim.ownerRetained', true, held === owner());
  const end = await patch(cooks[winner], n, 'served');
  check('claim.finish', true, [200, 204].includes(end.code));
  check('claim.noReopen', 409, (await patch(loser, n, 'cooking')).code);
  check('claim.finalOwner', true, held === owner());
  stored('claim.exactlyOne', [ticket(n, other, 'served')]);
  await list('claim.visible', a, guest, [ticket(n, other, 'served')]);
});

report.finished = new Date().toISOString();
const errors = report.cases.filter(c => c.error);
const failures = report.cases.filter(c => !c.pass && !c.error);
report.summary = {
  cases: report.cases.length,
  checks: report.cases.reduce((sum, c) => sum + c.checks.length, 0),
  passed: report.cases.filter(c => c.pass).length,
  failed: failures.map(c => c.test),
  errors: errors.map(c => c.test),
};
report.pass = report.cases.length === 9 && report.cases.every(c => c.pass);
const result = JSON.stringify(report, null, 2);
if (output) {
  try {
    writeFileSync(output, result + '\n');
    console.log(JSON.stringify({ suite: report.suite, ...report.summary, pass: report.pass }));
    for (const c of [...errors, ...failures]) {
      console.log(JSON.stringify({ test: c.test, error: c.error, differences: c.checks.filter(x => !x.pass) }));
    }
  } catch {
    console.error('Could not save the report.');
    process.exit(2);
  }
} else {
  console.log(result);
}
process.exitCode = errors.length ? 2 : report.pass ? 0 : 1;
