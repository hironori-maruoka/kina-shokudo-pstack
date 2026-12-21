import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { menu, openStore, OrderError } from './store.mjs';

const pages = [
  '/order',
  '/order/confirm',
  '/order/complete',
  '/kitchen',
  '/history',
];
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
};

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 16384) chunks.push(chunk);
  }
  if (size > 16384) throw new OrderError(413, '送信内容が大きすぎます');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new OrderError(400, 'JSONを確認してください');
  }
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

export async function start({
  dbPath = ':memory:',
  webDir = fileURLToPath(new URL('./web/', import.meta.url)),
  failAfterHeader = false,
} = {}) {
  const store = openStore(dbPath, failAfterHeader);
  const sessions = new Map();

  function issue(session) {
    const token = randomUUID();
    sessions.set(token, session);
    return token;
  }

  async function route(req, res) {
    const { method, headers } = req;
    const { pathname } = new URL(req.url, url);
    if (
      'http://' + headers.host !== url ||
      (headers.origin && headers.origin !== url)
    )
      throw new OrderError(403, '接続元を確認してください');
    const token = /(?:^|;\s*)kina=([^;]+)/.exec(headers.cookie ?? '')?.[1];
    const user = sessions.get(token);
    if (
      (pathname === '/kitchen' || pathname.startsWith('/api/kitchen/')) &&
      !user?.staffId
    )
      throw new OrderError(403, '厨房用セッションが必要です');

    if (method === 'GET' && pages.includes(pathname)) {
      if (pathname === '/order' && !user) {
        const id = issue({ visitId: randomUUID(), table: '03' });
        res.setHeader(
          'Set-Cookie',
          `kina=${id}; Path=/; HttpOnly; SameSite=Strict`,
        );
      }
      return sendFile(res, 'index.html');
    }
    if (
      method === 'GET' &&
      (/^\/(app\.js|style\.css)$/.test(pathname) ||
        /^\/(?:[\w-]+\/)*[\w-]+\.svg$/.test(pathname))
    )
      return sendFile(res, pathname.slice(1));

    if (method === 'GET' && pathname === '/api/menu') {
      if (!user) throw new OrderError(403, '来店セッションが必要です');
      return json(res, 200, {
        items: menu,
        visitId: user.visitId,
        table: user.table,
      });
    }
    if (method === 'GET' && pathname === '/api/orders') {
      if (!user?.visitId) throw new OrderError(403, '来店セッションが必要です');
      return json(res, 200, { orders: store.visitOrders(user.visitId) });
    }
    if (method === 'POST' && pathname === '/api/orders') {
      if (!user?.visitId) throw new OrderError(403, '来店セッションが必要です');
      const input = await body(req);
      if (
        headers['if-visit-match'] !== undefined &&
        headers['if-visit-match'] !== user.visitId
      )
        throw new OrderError(412, '来店が変更されました');
      const { order, created } = store.place(user, input);
      return json(res, created ? 201 : 200, order);
    }
    if (method === 'GET' && pathname === '/api/kitchen/orders')
      return json(res, 200, { orders: store.kitchenOrders() });
    const ticket = /^\/api\/kitchen\/orders\/(\d+)$/.exec(pathname);
    if (method === 'PATCH' && ticket) {
      const next = (await body(req))?.status;
      if (typeof next !== 'string')
        throw new OrderError(400, '状態を指定してください');
      return json(
        res,
        200,
        store.advance(user.staffId, Number(ticket[1]), next),
      );
    }
    throw new OrderError(404, '見つかりません');
  }

  async function sendFile(res, file) {
    const data = await readFile(join(webDir, file));
    res.writeHead(200, {
      'Content-Type': types[file.split('.').at(-1)] + '; charset=utf-8',
    });
    res.end(data);
  }

  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    route(req, res).catch((error) => {
      if (error instanceof OrderError)
        return json(res, error.status, { error: error.message });
      if (error.code === 'ENOENT')
        return json(res, 404, { error: '見つかりません' });
      console.error(error);
      json(res, 500, { error: 'サーバーエラー' });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    url,
    db: store.db,
    kitchenCookie() {
      return {
        name: 'kina',
        value: issue({ staffId: randomUUID() }),
        url,
        httpOnly: true,
        sameSite: 'Strict',
      };
    },
    close() {
      server.close();
      server.closeAllConnections();
      store.db.close();
    },
  };
}
