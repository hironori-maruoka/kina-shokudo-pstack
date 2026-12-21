import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const jar = resolve(process.env.TLA2TOOLS || 'tla2tools.jar');
const sha = createHash('sha256').update(readFileSync(jar)).digest('hex');
assert.equal(
  sha,
  '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
);
mkdirSync('formal/tla/states', { recursive: true });
const cases = {
  Kitchen: { fixed: null, duplicate: 'OneTicket', stale: 'KeepPending' },
  Store: {
    atomic: null,
    partial: 'Atomic',
    tableOnly: 'Private',
    overwrite: 'KeepFirst',
  },
  Claim: { guarded: null, staleRead: 'SingleWinner', skip: '(HasCook|NoSkip)' },
  Delivery: { loss2: null, loss3: 'EventuallyConfirmed' },
};

mkdirSync('evidence/tla', { recursive: true });
const results = [];
for (const [model, configs] of Object.entries(cases)) {
  for (const [key, violation] of Object.entries(configs)) {
    const run = spawnSync(
      process.env.JAVA || 'java',
      [
        '-XX:+UseParallelGC',
        '-cp',
        jar,
        'tlc2.TLC',
        '-workers',
        '1',
        '-metadir',
        'states/' + randomUUID(),
        '-config',
        key + '.cfg',
        model + '.tla',
      ],
      { cwd: 'formal/tla', encoding: 'utf8', timeout: 90000 },
    );
    if (run.error) throw run.error;
    const log = run.stdout + run.stderr;
    writeFileSync('evidence/tla/' + key + '.log', log);
    const expected =
      violation === 'EventuallyConfirmed'
        ? /Temporal properties were violated/
        : new RegExp('Invariant ' + violation + ' is violated');
    const ok = violation
      ? run.status > 0 && expected.test(log) && log.includes('State 1:')
      : run.status === 0 && log.includes('No error has been found');
    const outcome = { model, key, violation, exit: run.status, ok };
    results.push(outcome);
    console.log(outcome);
    if (!ok) console.error(log.slice(-2700));
  }
}
writeFileSync('evidence/tla/results.json', JSON.stringify(results, null, 2));
assert.ok(
  results.every((r) => r.ok),
  'Unexpected TLC result',
);
