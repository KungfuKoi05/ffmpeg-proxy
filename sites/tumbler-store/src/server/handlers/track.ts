// POST /api/track  { order, email }   (GET ?order=&email= also accepted, per plan §8)
// Shows status only when BOTH the order number and the email match exactly.
// Same answer for "no such order" and "wrong email", so it cannot be used to probe.
import { clientIp, json, rateLimited, readJsonBody } from '../http';
import { applyPrintifyOrder, loadOrder, publicView, saveOrder } from '../orders';
import type { Deps } from '../deps';

const NOT_FOUND = 'No order found with that order number and email. Check both and try again.';
const SYNC_EVERY_MS = 10 * 60_000;

export async function handleTrack(req: Request, deps: Deps, ctx: { ip?: string } = {}): Promise<Response> {
  if (rateLimited(`track:${clientIp(req, ctx.ip)}`, 20, 60_000)) {
    return json({ error: 'Too many lookups. Please wait a minute.' }, 429);
  }
  let orderNumber = '';
  let email = '';
  if (req.method === 'GET') {
    const u = new URL(req.url);
    orderNumber = u.searchParams.get('order') ?? '';
    email = u.searchParams.get('email') ?? '';
  } else if (req.method === 'POST') {
    try {
      const b = (await readJsonBody(req, 2000)) as { order?: unknown; email?: unknown };
      orderNumber = typeof b?.order === 'string' ? b.order : '';
      email = typeof b?.email === 'string' ? b.email : '';
    } catch {
      return json({ error: 'Invalid request.' }, 400);
    }
  } else {
    return json({ error: 'Method not allowed.' }, 405);
  }

  orderNumber = orderNumber.trim().toUpperCase().replace(/^#/, '');
  email = email.trim().toLowerCase();
  if (!/^[A-Z0-9-]{4,24}$/.test(orderNumber) || !email) return json({ error: NOT_FOUND }, 404);

  const order = await loadOrder(deps.kv, orderNumber);
  if (!order || order.email.trim().toLowerCase() !== email) return json({ error: NOT_FOUND }, 404);

  // No-webhook fallback: refresh from Printify when the customer looks (server side only).
  const now = deps.now();
  const stale = !order.lastPrintifySyncAt || now.getTime() - new Date(order.lastPrintifySyncAt).getTime() > SYNC_EVERY_MS;
  if (order.printifyOrderId && deps.printify && stale && !['delivered', 'cancelled'].includes(order.status)) {
    try {
      applyPrintifyOrder(order, await deps.printify.getOrder(order.printifyOrderId), now);
      await saveOrder(deps.kv, order, now);
    } catch (e) {
      deps.log.warn(`[track] Printify refresh failed for ${order.orderNumber}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return json({ order: publicView(order) });
}
