const view = document.querySelector('#view');
const seat = document.querySelector('#seat');
const statusLabel = { accepted: '受付済み', cooking: '調理中', served: '提供済み' };
const description = {
  curry: 'じっくり煮込んだ特製ルー',
  ramen: '鶏だし香る醤油スープ',
  coffee: '深煎りのホットコーヒー',
};
const yen = value => `${value.toLocaleString('ja-JP')}円`;
const number = id => '#' + String(id).padStart(3, '0');
const time = stamp => new Date(stamp).toLocaleTimeString('ja-JP', {
  timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit',
});
const dish = id => `<svg class="dish" aria-hidden="true"><use href="#${id}"/></svg>`;
const arrow = '<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';

async function request(path, method = 'GET', body) {
  const res = await fetch(path, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function show(title, html) {
  document.title = title + ' ｜ きな食堂';
  view.innerHTML = html;
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function navigate(path) {
  history.pushState(null, '', path);
  renderOrder();
}

let menu;
let cart;
let last;
let draft;
function quantities() {
  return menu.items
    .filter(item => cart[item.productId])
    .map(item => ({ productId: item.productId, quantity: cart[item.productId] }));
}

function receipt(items, totalYen) {
  return `<div class="receipt">
    ${items.map(item => `<div class="line">
      ${dish(item.productId)}
      <div><b>${item.name}</b><small>${yen(item.priceYen)} × ${item.quantity}</small></div>
      <strong>${yen(item.priceYen * item.quantity)}</strong>
    </div>`).join('')}
    <div class="amount"><span>合計 <small>（税込）</small></span>
      <strong data-testid="total">${yen(totalYen)}</strong>
    </div>
  </div>`;
}

function menuPage() {
  show('お品書き', `
    <div class="heading"><h1>お品書き</h1><small>すべて税込価格</small></div>
    <div class="products">${menu.items.map(({ productId, name, priceYen }) => `
      <article class="product" id="card-${productId}">
        ${dish(productId)}
        <div class="info">
          <h2>${name}</h2><small>${description[productId]}</small>
          <div class="controls"><strong>${yen(priceYen)}</strong>
            <div class="counter">
              <button aria-label="${name}を減らす" data-testid="${productId}-minus">−</button>
              <output aria-label="${name}の数量"></output>
              <button aria-label="${name}を増やす" data-testid="${productId}-plus">＋</button>
            </div>
          </div>
        </div>
      </article>`).join('')}
    </div>
    <div class="basket">
      <div class="amount"><span>合計 <small id="pieces"></small></span><strong data-testid="total"></strong></div>
      <button class="primary" data-testid="review">注文内容を確認する ${arrow}</button>
    </div>
  `);
  const review = view.querySelector('[data-testid=review]');
  function update() {
    let total = 0;
    let pieces = 0;
    for (const { productId, priceYen } of menu.items) {
      const card = document.getElementById('card-' + productId);
      const count = cart[productId] || 0;
      card.classList.toggle('selected', count > 0);
      card.querySelector('output').textContent = count;
      card.querySelector('button:first-child').disabled = count === 0;
      card.querySelector('button:last-child').disabled = count === 9;
      total += count * priceYen;
      pieces += count;
    }
    view.querySelector('#pieces').textContent = pieces + '点';
    view.querySelector('[data-testid=total]').textContent = yen(total);
    review.disabled = !pieces;
    sessionStorage.setItem('cart', JSON.stringify(cart));
  }
  update();
  for (const { productId } of menu.items) {
    const [minus, plus] = document.getElementById('card-' + productId).querySelectorAll('button');
    minus.onclick = () => { cart[productId]--; update(); };
    plus.onclick = () => { cart[productId] = (cart[productId] || 0) + 1; update(); };
  }
  review.onclick = () => {
    draft = { requestId: crypto.randomUUID(), items: quantities() };
    sessionStorage.setItem('draft', JSON.stringify(draft));
    navigate('/order/confirm');
  };
}

function confirmationPage() {
  const items = draft.items.map(line => ({
    ...menu.items.find(item => item.productId === line.productId), ...line,
  }));
  const total = items.reduce((sum, item) => sum + item.priceYen * item.quantity, 0);
  show('注文内容の確認', `
    <section class="paper">
      <h1>注文内容の確認</h1>
      <p>品数と金額をご確認ください。</p>
      ${receipt(items, total)}
      <div class="checkout">
        <div class="connection" role="status"><span>接続中</span></div>
        <button class="primary" data-testid="submit">注文を確定する ${arrow}</button>
      </div>
      <button class="secondary" data-testid="change">変更する</button>
      <p role="alert"></p>
    </section>
  `);
  const change = view.querySelector('[data-testid=change]');
  const submit = view.querySelector('[data-testid=submit]');
  let submitting = false;
  change.onclick = () => {
    if (submitting) return;
    sessionStorage.removeItem('draft');
    draft = null;
    navigate('/order');
  };
  submit.onclick = async () => {
    if (submitting) return;
    submitting = true;
    submit.disabled = true;
    change.disabled = true;
    const alert = view.querySelector('[role=alert]');
    const connection = view.querySelector('.connection span');
    connection.textContent = '送信中';
    try {
      last = await request('/api/orders', 'POST', draft);
      cart = {};
      draft = null;
      sessionStorage.removeItem('cart');
      sessionStorage.removeItem('draft');
      sessionStorage.setItem('last', JSON.stringify(last));
      navigate('/order/complete');
    } catch {
      alert.textContent = '注文結果を確認できません。もう一度確認してください。';
      connection.textContent = '結果未確認';
    } finally {
      submitting = false;
      submit.disabled = false;
      change.disabled = false;
    }
  };
}

function completePage() {
  show('受付完了', `
    <section class="paper complete">
      <div class="check" aria-hidden="true">✓</div>
      <h1>ご注文を受け付けました</h1>
      <div class="reference"><span>注文番号</span><strong data-testid="ticket">${number(last.orderId)}</strong>
        <span class="status ${last.status}">${statusLabel[last.status]}</span>
      </div>
      ${receipt(last.items, last.totalYen)}
      <button class="primary" data-testid="again">追加注文 ${arrow}</button>
    </section>
  `);
  view.querySelector('[data-testid=again]').onclick = () => navigate('/order');
}

function renderOrder() {
  if (location.pathname === '/order/confirm' && draft) return confirmationPage();
  if (location.pathname === '/order/complete' && last) return completePage();
  if (location.pathname !== '/order') history.replaceState(null, '', '/order');
  menuPage();
}

function ticket(order) {
  const { orderId, table, items, totalYen, createdAt, status } = order;
  const start = status === 'accepted';
  return `<article class="ticket ${status}" data-testid="order-${orderId}">
    <div class="tab"><strong>${number(orderId)}</strong><span class="status ${status}">${statusLabel[status]}</span></div>
    <div class="table"><b>${table}番卓</b><time>${time(createdAt)} 受付</time></div>
    <div class="lines">${items.map(item => `<div class="line">
      ${dish(item.productId)}<b>${item.name}</b><strong>× ${item.quantity}</strong>
    </div>`).join('')}</div>
    <div class="amount"><span>合計</span><strong>${yen(totalYen)}</strong></div>
    ${status === 'served' ? '' : `<button class="primary" data-testid="${start ? 'cook' : 'serve'}-${orderId}" data-id="${orderId}" data-next="${start ? 'cooking' : 'served'}">${start ? '調理を始める' : '提供済みにする'} ${arrow}</button>`}
  </article>`;
}

async function kitchen() {
  document.body.classList.add('kitchen');
  seat.textContent = '厨房';
  show('注文伝票', `
    <div class="heading"><h1>注文伝票</h1><span data-testid="kitchen-count"></span></div>
    <p role="alert"></p><div id="tickets"></div>
  `);
  const board = document.querySelector('#tickets');
  const alert = view.querySelector('[role=alert]');
  let previous;
  let version = 0;
  async function refresh() {
    const current = ++version;
    try {
      const { orders } = await request('/api/kitchen/orders');
      if (current !== version) return;
      const snapshot = JSON.stringify(orders);
      if (snapshot === previous) return;
      previous = snapshot;
      view.querySelector('[data-testid=kitchen-count]').textContent = '伝票 ' + orders.length + '件';
      board.innerHTML = orders.length ? orders.map(ticket).join('') :
        '<p class="empty">まだ注文はありません</p>';
    } catch {
      alert.textContent = '伝票を取得できません。接続を確認してください。';
    }
  }
  board.onclick = async event => {
    const button = event.target.closest('button');
    if (!button) return;
    button.disabled = true;
    alert.textContent = '';
    try {
      await request('/api/kitchen/orders/' + button.dataset.id, 'PATCH', { status: button.dataset.next });
    } catch (error) {
      alert.textContent = error.message === '409'
        ? '別の端末ですでに更新されました。最新の伝票をご確認ください。'
        : '更新できません。接続を確認してください。';
      button.disabled = false;
    }
    await refresh();
  };
  await refresh();
  setInterval(refresh, 1000);
}

async function main() {
  if (location.pathname === '/kitchen') return kitchen();
  menu = await request('/api/menu');
  seat.textContent = menu.table + '番卓';
  cart = JSON.parse(sessionStorage.getItem('cart')) || {};
  draft = JSON.parse(sessionStorage.getItem('draft'));
  last = JSON.parse(sessionStorage.getItem('last'));
  window.onpopstate = renderOrder;
  renderOrder();
}

main().catch(() => show('接続エラー', '<p role="alert">お品書きを取得できません。ページを開き直してください。</p>'));
