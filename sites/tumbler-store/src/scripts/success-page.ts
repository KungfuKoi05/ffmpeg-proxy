import { clearCart } from './cart-store';

const sessionId = new URLSearchParams(location.search).get('session_id') ?? '';
const show = (id: string, on: boolean) => ((document.getElementById(id) as HTMLElement).hidden = !on);

interface Item { label: string; quantity: number; line1: string; line2: string; dateSpelledOut?: string; font: string }

function renderItems(items: Item[]) {
  const ul = document.getElementById('order-items')!;
  ul.replaceChildren(
    ...items.map((i) => {
      const li = document.createElement('li');
      li.textContent = `${i.quantity} × ${i.label}: "${i.line1}"${i.line2 ? ` / "${i.line2}"` : ''}${i.dateSpelledOut ? ` (= ${i.dateSpelledOut})` : ''} — ${i.font}`;
      return li;
    }),
  );
  show('order-details', items.length > 0);
}

async function poll(attempt = 0) {
  if (!sessionId) {
    show('state-confirming', false);
    show('state-unknown', true);
    return;
  }
  try {
    const res = await fetch(`/api/order-status?session_id=${encodeURIComponent(sessionId)}`);
    const body = await res.json();
    if (body.state === 'confirmed') {
      clearCart();
      show('state-confirming', false);
      show('state-confirmed', true);
      document.querySelector('[data-order-number]')!.textContent = body.order.orderNumber;
      renderItems(body.order.items);
      return;
    }
    if (body.state === 'confirming') {
      clearCart();
      renderItems(body.items);
    } else if (attempt > 3) {
      show('state-confirming', false);
      show('state-unknown', true);
      return;
    }
  } catch {
    /* keep polling */
  }
  if (attempt < 20) setTimeout(() => poll(attempt + 1), 2000);
}
poll();
