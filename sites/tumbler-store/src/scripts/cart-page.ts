import { readCart, writeCart, roomLeft, type CartItem } from './cart-store';
import { getVariant, PRODUCT } from '../config/catalog';
import { RETAIL_CENTS, formatUsd, MAX_TOTAL_QUANTITY } from '../lib/pricing';
import { resolveLine2, normalizeText } from '../lib/validation';

const list = document.getElementById('cart-items')!;
const errorEl = document.getElementById('checkout-error')!;
const btn = document.getElementById('checkout') as HTMLButtonElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function render() {
  const cart = readCart();
  document.getElementById('cart-empty')!.hidden = cart.length > 0;
  document.getElementById('cart-full')!.hidden = cart.length === 0;
  list.replaceChildren();
  let subtotal = 0;
  cart.forEach((item: CartItem, index) => {
    const v = getVariant(item.variantId);
    const unit = RETAIL_CENTS[item.variantId] ?? 0;
    subtotal += unit * item.quantity;
    const p = item.personalization;
    const l2 = resolveLine2(p);
    const li = el('li', 'card p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between');
    li.dataset.testid = 'cart-item';
    const info = el('div');
    info.append(el('p', 'font-semibold text-steel-bright', `${PRODUCT.shortName} — ${v ? `${v.size} ${v.colour}` : item.variantId}`));
    info.append(el('p', 'text-sm text-steel', `Engraving: "${normalizeText(p.line1)}"${l2.text ? ` / "${l2.text}"` : ''}${l2.spelled ? ` (= ${l2.spelled})` : ''}`));
    const right = el('div', 'flex items-center gap-3');
    const qty = el('select', 'input !w-auto');
    qty.setAttribute('aria-label', 'Quantity');
    const others = cart.reduce((s, c, i) => (i === index ? s : s + c.quantity), 0);
    for (let q = 1; q <= MAX_TOTAL_QUANTITY - others; q++) {
      const o = el('option', '', String(q));
      o.value = String(q);
      o.selected = q === item.quantity;
      qty.append(o);
    }
    qty.addEventListener('change', () => {
      const c = readCart();
      c[index].quantity = Number(qty.value);
      writeCart(c);
      render();
    });
    const price = el('span', 'w-20 text-right', formatUsd(unit * item.quantity));
    const remove = el('button', 'text-sm underline text-steel', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      const c = readCart();
      c.splice(index, 1);
      writeCart(c);
      render();
    });
    right.append(qty, price, remove);
    li.append(info, right);
    list.append(li);
  });
  document.getElementById('cart-subtotal')!.textContent = formatUsd(subtotal);
  document.getElementById('cart-total')!.textContent = formatUsd(subtotal);
  if (roomLeft(cart) > 0 && cart.length > 0) {
    const more = el('li', 'text-sm');
    const a = el('a', 'underline text-steel', 'Add another tumbler with a different engraving');
    a.href = '/products/tumbler-20oz';
    more.append(a);
    list.append(more);
  }
}

btn.addEventListener('click', async () => {
  errorEl.textContent = '';
  const cart = readCart();
  if (cart.length === 0) return;
  btn.disabled = true;
  btn.textContent = 'Opening secure checkout…';
  try {
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // No prices are sent. The server prices everything from its own list.
        items: cart.map((i) => ({ variantId: i.variantId, quantity: i.quantity, personalization: i.personalization })),
        email: (document.getElementById('email') as HTMLInputElement).value,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.url) {
      window.location.href = body.url;
      return;
    }
    const itemMsgs = Array.isArray(body.itemErrors)
      ? body.itemErrors.flatMap((ie: { index: number; errors: Record<string, string> }) =>
          Object.values(ie.errors).map((m) => `Item ${ie.index + 1}: ${m}`),
        )
      : [];
    errorEl.textContent = [body.error ?? 'Checkout failed. Please try again.', ...itemMsgs].join(' ');
  } catch {
    errorEl.textContent = 'Could not reach checkout. Check your connection and try again.';
  }
  btn.disabled = false;
  btn.textContent = 'Checkout securely';
});

render();
