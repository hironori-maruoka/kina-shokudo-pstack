import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const cwd = resolve('formal/lean');
const env = { ...process.env, LEAN_PATH: cwd };
const out = resolve('evidence/lean');
mkdirSync(out, { recursive: true });
function lean(...args) {
  try {
    return execFileSync('lean', args, {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 120000,
    });
  } catch (e) {
    const source = readFileSync(resolve(cwd, 'Kina.lean'), 'utf8').split(
      /\r?\n/,
    );
    const log = String(e.stdout || '') + String(e.stderr || '');
    writeFileSync(resolve(out, 'compilation.log'), log);
    for (const [, line] of log.matchAll(/Kina\.lean:(\d+):\d+: error/g)) {
      console.error(source[Number(line) - 1]);
    }
    console.error(log.slice(0, 1600));
    throw e;
  }
}

const version = readFileSync('lean-toolchain', 'utf8').trim().split(':v')[1];
const info = lean('--version');
console.log(info);
assert.ok(info.includes('version ' + version + ','));
lean('-DwarningAsError=true', '-o', 'Kina.olean', 'Kina.lean');
const audit = lean('-DwarningAsError=true', 'Audit.lean');
writeFileSync(resolve(out, 'axioms.log'), audit);
const declared = [
  ...readFileSync(resolve(cwd, 'Kina.lean'), 'utf8').matchAll(
    /^theorem (\w+)/gm,
  ),
].map((m) => m[1]);
const checked = audit
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const item =
      /^'Kina\.(\w+)' (?:does not depend on any axioms|depends on axioms: \[(?:propext|Classical\.choice|Quot\.sound)(?:, (?:propext|Classical\.choice|Quot\.sound))*\])$/.exec(
        line,
      );
    assert.ok(item, line);
    return item[1];
  });
assert.ok(declared.length >= 34);
assert.deepEqual(checked.sort(), declared.sort());
console.log('All ' + checked.length + ' Lean proofs passed the axiom audit.');
writeFileSync(resolve(out, 'vectors.csv'), lean('--run', 'Vectors.lean'));
execFileSync(process.execPath, [resolve('tests/diff.mjs')], {
  cwd: out,
  stdio: 'inherit',
});
execFileSync(process.execPath, [resolve('tests/http-diff.mjs')], {
  cwd: out,
  stdio: 'inherit',
});
