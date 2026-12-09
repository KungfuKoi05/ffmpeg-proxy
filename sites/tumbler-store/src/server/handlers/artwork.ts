// GET /api/artwork/{orderNumber}/{itemIndex}.png?k={token}&style=print|proof
// Printify downloads the "print" file when the order is created; the proof email
// shows the "proof" image. Rendered on demand from the stored personalization, so
// the file always matches the proof record. Needs the order's secret token.
import { timingSafeEqual } from 'node:crypto';
import { json } from '../http';
import { loadOrder } from '../orders';
import { renderArtworkPng } from '../artwork';
import type { Deps } from '../deps';

export async function handleArtwork(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const url = new URL(req.url);
  const m = /\/api\/artwork\/([A-Z0-9-]{4,24})\/(\d{1,2})\.png$/.exec(url.pathname);
  const token = url.searchParams.get('k') ?? '';
  const style = url.searchParams.get('style') === 'proof' ? 'proof' : 'print';
  if (!m || !token) return json({ error: 'Not found.' }, 404);

  const order = await loadOrder(deps.kv, m[1]);
  const a = Buffer.from(order?.artworkToken ?? '');
  const b = Buffer.from(token);
  if (!order || a.length !== b.length || !timingSafeEqual(a, b)) return json({ error: 'Not found.' }, 404);
  const item = order.items[Number(m[2])];
  if (!item) return json({ error: 'Not found.' }, 404);

  try {
    const png = renderArtworkPng(item.personalization, style);
    return new Response(new Uint8Array(png), {
      headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=86400', 'x-robots-tag': 'noindex' },
    });
  } catch (e) {
    deps.log.error(`[artwork] render failed for ${order.orderNumber}: ${e instanceof Error ? e.message : e}`);
    return json({ error: 'Could not render artwork.' }, 500);
  }
}
