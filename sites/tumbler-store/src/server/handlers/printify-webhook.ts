// POST /api/webhooks/printify — order / shipment events.
//
// The payload is treated as a hint only: we take the Printify order id from it and
// re-read the order from the Printify API (authoritative) before changing anything.
// So even if the payload shape differs from what is assumed below, nothing false is saved.
//
// UNVERIFIED (docs not reachable from the build environment): the signature header
// name and format. Assumed: header "X-Pfy-Signature: sha256=<hex HMAC-SHA256 of the raw
// body, keyed with the webhook secret>". If it does not match on the first real event,
// check developers.printify.com#webhooks and fix verifyPrintifySignature().
// Fallback that needs no webhooks: /api/track re-reads Printify when a customer looks.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { json } from '../http';
import { applyPrintifyOrder, keys, loadOrder, saveOrder } from '../orders';
import type { Deps } from '../deps';

export function verifyPrintifySignature(payload: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  const given = header.trim();
  const a = Buffer.from(expected);
  const b = Buffer.from(given.startsWith('sha256=') ? given : `sha256=${given}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handlePrintifyWebhook(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  const secret = deps.env.PRINTIFY_WEBHOOK_SECRET;
  if (!secret || !deps.printify) return json({ error: 'Not configured.' }, 503);

  const payload = await req.text();
  if (!verifyPrintifySignature(payload, req.headers.get('x-pfy-signature'), secret)) {
    deps.log.warn('[printify-webhook] signature check failed.');
    return json({ error: 'Invalid signature.' }, 401);
  }

  let printifyOrderId: string | undefined;
  let type = '?';
  try {
    const event = JSON.parse(payload) as { type?: string; resource?: { id?: string; type?: string } };
    type = event.type ?? '?';
    if (event.resource?.type === undefined || event.resource.type === 'order') printifyOrderId = event.resource?.id;
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }
  if (!printifyOrderId) return json({ received: true, ignored: type });

  const idx = await deps.kv.getJSON<{ orderNumber: string }>(keys.byPrintify(printifyOrderId));
  const order = idx ? await loadOrder(deps.kv, idx.orderNumber) : null;
  if (!order) return json({ received: true, unknownOrder: true });

  try {
    const fresh = await deps.printify.getOrder(printifyOrderId);
    const now = deps.now();
    applyPrintifyOrder(order, fresh, now);
    await saveOrder(deps.kv, order, now);
    deps.log.info(`[printify-webhook] ${type} ${order.orderNumber} -> ${order.status}`);
    return json({ received: true, status: order.status });
  } catch (e) {
    deps.log.error(`[printify-webhook] refresh failed: ${e instanceof Error ? e.message : e}`);
    return json({ error: 'Retry later.' }, 500);
  }
}
