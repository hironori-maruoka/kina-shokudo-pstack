import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scratch = mkdtempSync(join(tmpdir(), 'kina-'));
const file = join(scratch, 'lab.db');
const a = new DatabaseSync(file);
const b = new DatabaseSync(file);
try {
  a.exec(
    'CREATE TABLE tickets(id INTEGER PRIMARY KEY, state INTEGER DEFAULT 0, cook INTEGER);CREATE TABLE lines(id INTEGER, sku TEXT);',
  );
  for (const guarded of [false, true]) {
    a.exec('DELETE FROM tickets; INSERT INTO tickets(id) VALUES(1)');
    const workers = [a, b];
    for (const db of workers)
      assert.equal(
        db.prepare('SELECT state FROM tickets WHERE id=1').get().state,
        0,
      );
    const counts = workers.map(
      (db, i) =>
        db
          .prepare(
            'UPDATE tickets SET state=1,cook=? WHERE id=1' +
              (guarded ? ' AND state=0' : ''),
          )
          .run(i + 1).changes,
    );
    console.log({ guarded, counts });
    assert.deepEqual(counts, guarded ? [1, 0] : [1, 1]);
  }
  for (const atomic of [false, true]) {
    a.exec('DELETE FROM tickets; DELETE FROM lines');
    const header = 'INSERT INTO tickets(id) VALUES(2);';
    a.exec(atomic ? 'BEGIN;' + header : header + 'BEGIN;');
    // Simulate a rejected second line. Roll back the open transaction.
    a.exec("INSERT INTO lines VALUES(2,'curry'); ROLLBACK");
    const heads = b.prepare('SELECT count(*) n FROM tickets').get().n;
    const lines = b.prepare('SELECT count(*) n FROM lines').get().n;
    console.log({ atomic, heads, lines });
    assert.equal(heads, atomic ? 0 : 1);
    assert.equal(lines, 0);
  }
} finally {
  a.close();
  b.close();
  for (const name of ['lab.db', 'lab.db-journal', 'lab.db-wal', 'lab.db-shm'])
    rmSync(join(scratch, name), { force: true });
  const { rmdirSync } = await import('node:fs');
  rmdirSync(scratch);
}
