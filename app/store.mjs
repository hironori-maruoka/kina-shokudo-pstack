import { DatabaseSync } from 'node:sqlite';

export const menu = [
  { productId: 'curry', name: 'カレー', priceYen: 800 },
  { productId: 'ramen', name: 'ラーメン', priceYen: 900 },
  { productId: 'coffee', name: 'コーヒー', priceYen: 300 },
];

export class OrderError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function priceItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > menu.length)
    throw new OrderError(400, '明細を確認してください');
  const seen = new Set();
  return items.map((item) => {
    const product = menu.find((p) => p.productId === item?.productId);
    const quantity = item?.quantity;
    if (
      !product ||
      seen.has(product.productId) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 9
    )
      throw new OrderError(400, '商品または数量が正しくありません');
    seen.add(product.productId);
    return { ...product, quantity };
  });
}

export function openStore(dbPath, failAfterHeader) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      visit_id TEXT NOT NULL,
      table_no TEXT NOT NULL,
      request_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      total_yen INTEGER NOT NULL CHECK(total_yen > 0),
      status TEXT NOT NULL DEFAULT 'accepted' CHECK(status IN ('accepted','cooking','served')),
      staff_id TEXT,
      CHECK((status = 'accepted') = (staff_id IS NULL))
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS order_identity ON orders(visit_id, request_id);
    CREATE TABLE IF NOT EXISTS order_items (
      order_id INTEGER NOT NULL REFERENCES orders(id),
      product_id TEXT NOT NULL,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 9),
      price_yen INTEGER NOT NULL CHECK(price_yen > 0),
      PRIMARY KEY(order_id, product_id)
    ) STRICT;
  `);
  const readOrder = db.prepare(`
    SELECT id AS orderId, request_id AS requestId, table_no AS "table", status,
           total_yen AS totalYen, created_at AS createdAt
    FROM orders WHERE id = ?
  `);
  const readItems = db.prepare(`
    SELECT product_id AS productId, name, quantity, price_yen AS priceYen
    FROM order_items WHERE order_id = ? ORDER BY rowid
  `);
  function orderById(id) {
    const order = readOrder.get(id);
    if (!order) throw new OrderError(404, '伝票が見つかりません');
    return { ...order, items: readItems.all(id) };
  }

  function place(guest, input) {
    const requestId = input?.requestId;
    if (
      typeof requestId !== 'string' ||
      !requestId.trim() ||
      requestId.length > 128
    )
      throw new OrderError(400, '注文の識別子が正しくありません');
    const items = priceItems(input.items);
    const total = items.reduce(
      (sum, item) => sum + item.quantity * item.priceYen,
      0,
    );
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous = db
        .prepare(
          `
        SELECT id FROM orders WHERE visit_id = ? AND request_id = ?
      `,
        )
        .get(guest.visitId, requestId);
      if (previous) {
        const order = orderById(previous.id);
        if (
          order.items.length !== items.length ||
          items.some(
            (item) =>
              !order.items.some(
                (saved) =>
                  saved.productId === item.productId &&
                  saved.quantity === item.quantity,
              ),
          )
        )
          throw new OrderError(409, '同じ注文の識別子で明細を変更できません');
        db.exec('COMMIT');
        return { order, created: false };
      }
      const { lastInsertRowid: id } = db
        .prepare(
          `
        INSERT INTO orders (visit_id, table_no, request_id, created_at, total_yen)
        VALUES (?, ?, ?, ?, ?)
      `,
        )
        .run(
          guest.visitId,
          guest.table,
          requestId,
          new Date().toISOString(),
          total,
        );
      if (failAfterHeader) {
        failAfterHeader = false;
        throw new OrderError(500, '保存中にエラーが起きました');
      }
      const insert = db.prepare(`
        INSERT INTO order_items (order_id, product_id, name, quantity, price_yen)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const item of items)
        insert.run(id, item.productId, item.name, item.quantity, item.priceYen);
      const order = orderById(id);
      db.exec('COMMIT');
      return { order, created: true };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function kitchenOrders() {
    return db
      .prepare('SELECT id FROM orders ORDER BY id')
      .all()
      .map(({ id }) => orderById(id));
  }

  function advance(staffId, id, next) {
    if (!Number.isSafeInteger(id))
      throw new OrderError(404, '伝票が見つかりません');
    const { changes } = db
      .prepare(
        `
      UPDATE orders SET status = ?, staff_id = COALESCE(staff_id, ?)
      WHERE id = ? AND (
        (status = 'accepted' AND ? = 'cooking') OR
        (status = 'cooking' AND ? = 'served')
      )
    `,
      )
      .run(next, staffId, id, next, next);
    const order = orderById(id);
    if (!changes)
      throw new OrderError(409, '伝票の現在の状態を確認してください');
    return order;
  }

  function visitOrders(visitId) {
    return db
      .prepare('SELECT id FROM orders WHERE visit_id = ? ORDER BY id DESC')
      .all(visitId)
      .map(({ id }) => orderById(id));
  }
  return { db, place, kitchenOrders, advance, visitOrders };
}
