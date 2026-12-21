import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

// Minimal control specimen. One visit, a fixed menu and two distinct intents.
export async function start(mode) {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE orders(id INTEGER PRIMARY KEY, requestId TEXT NOT NULL ' +
      (mode === 'duplicate' ? '' : 'UNIQUE') +
      ')',
  );
  const queue = [];
  const page = `<!doctype html><meta charset="utf-8"><title>きな食堂 検査用</title>
    <h1>きな食堂</h1><p>カレーとコーヒー　1,100円</p>
    <button id="add">次の注文を用意</button><button id="send">注文送信</button>
    <button id="retry">結果を再確認</button><p id="status"></p>
    <script>
      const show = () => document.querySelector('#status').textContent = '保留中 ' + (localStorage.pending || 'なし');
      show();
      document.querySelector('#add').onclick = () => {
        if (localStorage.pending) return;
        localStorage.pending = localStorage.started ? 'B' : 'A';
        localStorage.started = 'yes';show();
      };
      async function submit(){
        const id = localStorage.pending;
        if (!id) return;
        try {
          const res = await fetch('/orders',{method:'POST',body:id});
          const ticket = await res.json();
          if (${mode === 'stale' ? 'true' : 'localStorage.pending === id'}) localStorage.removeItem('pending');
          show();
          document.body.insertAdjacentHTML('beforeend','<p>応答 '+id+' #'+ticket.id+'</p>');
        } catch {document.body.insertAdjacentHTML('beforeend','<p>応答なし '+id+'</p>');}
      }
      document.querySelector('#send').onclick = document.querySelector('#retry').onclick = submit;
    </script>`;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/' && req.method === 'GET') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(page);
    }
    if (req.url !== '/orders' || req.method !== 'POST') {
      res.writeHead(404);
      return res.end();
    }
    let id = '';
    for await (const part of req) id += part;
    if (!['A', 'B'].includes(id)) {
      res.writeHead(400);
      return res.end();
    }
    const result = db
      .prepare('INSERT OR IGNORE INTO orders(requestId) VALUES (?)')
      .run(id);
    const ticket = db
      .prepare(
        'SELECT * FROM orders WHERE requestId=? ORDER BY id DESC LIMIT 1',
      )
      .get(id);
    // Commit is already durable within the life of this process. Test controls response delivery.
    queue.push({
      id,
      ticket: ticket.id,
      send() {
        res.writeHead(result.changes ? 201 : 200);
        res.end(JSON.stringify(ticket));
      },
      drop() {
        res.writeHead(201, { 'Content-Length': '100' });
        res.write('{', () => res.destroy());
      },
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/',
    queue,
    rows: () => db.prepare('SELECT id,requestId FROM orders ORDER BY id').all(),
    close() {
      server.close();
      server.closeAllConnections();
      db.close();
    },
  };
}
