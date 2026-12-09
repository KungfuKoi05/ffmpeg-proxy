// GET /api/order-status?session_id=cs_...  — used by the success page.
// The page only says "payment received" once the webhook has recorded the order;
// until then it says "we're confirming your payment".
import { json } from '../http';
import { keys, loadOrderBySession, publicView, type PendingCheckout } from '../orders';
import type { Deps } from '../deps';

export async function handleOrderStatus(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const sessionId = new URL(req.url).searchParams.get('session_id') ?? '';
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return json({ state: 'not_found' }, 404);

  const order = await loadOrderBySession(deps.kv, sessionId);
  if (order && order.status !== 'awaiting_payment' && order.paidAt) {
    return json({ state: 'confirmed', order: publicView(order) });
  }

  // Webhook not processed yet: show what they entered, but do not claim payment is done.
  if (!deps.stripe) return json({ state: 'not_found' }, 404);
  try {
    const session = await deps.stripe.checkout.sessions.retrieve(sessionId);
    const orderNumber = session.metadata?.orderNumber ?? session.client_reference_id ?? '';
    const pending = orderNumber ? await deps.kv.getJSON<PendingCheckout>(keys.pending(orderNumber)) : null;
    if (!pending) return json({ state: 'not_found' }, 404);
    return json({
      state: 'confirming',
      orderNumber,
      items: pending.items.map((i) => ({
        label: i.variantLabel,
        quantity: i.quantity,
        line1: i.personalization.line1,
        line2: i.personalization.line2,
        dateSpelledOut: i.personalization.dateSpelledOut,
        font: i.personalization.fontLabel,
      })),
    });
  } catch {
    return json({ state: 'not_found' }, 404);
  }
}
