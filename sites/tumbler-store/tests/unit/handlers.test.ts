import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createHmac } from 'node:crypto';
import { handleCheckout } from '../../src/server/handlers/checkout';
import { handleStripeWebhook } from '../../src/server/handlers/stripe-webhook';
import { handleTrack } from '../../src/server/handlers/track';
import { handleOrderStatus } from '../../src/server/handlers/order-status';
import { handleArtwork } from '../../src/server/handlers/artwork';
import { handlePrintifyWebhook } from '../../src/server/handlers/printify-webhook';
import { createPrintifyClient } from '../../src/server/printify';
import { VARIANTS } from '../../src/config/catalog';
import { loadOrder, type OrderRecord } from '../../src/server/orders';
import {
  fakeEmail,
  fakePrintify,
  fakeStripe,
  makeDeps,
  paidSession,
  postJson,
  signedEventRequest,
  validPersonalization,
} from './helpers';

const CHECKOUT_URL = 'http://localhost/api/checkout';
const variant = VARIANTS[0];
const savedIds = { ...variant.printify };

beforeEach(() => {
  Object.assign(variant.printify, { blueprintId: 1001, printProviderId: 2002, variantId: 3003 });
});
afterEach(() => {
  Object.assign(variant.printify, savedIds);
});

async function checkoutAndPay(opts: { printify?: ReturnType<typeof fakePrintify>; emailFail?: boolean } = {}) {
  const s = fakeStripe();
  const mail = fakeEmail('smtp', opts.emailFail);
  const { deps, kv } = makeDeps({ stripe: s.stripe, printify: opts.printify?.client ?? null, email: mail.sender });
  const res = await handleCheckout(
    postJson(CHECKOUT_URL, { items: [{ variantId: '20oz-matte-black', quantity: 1, personalization: validPersonalization() }] }),
    deps,
  );
  expect(res.status).toBe(200);
  const { orderNumber } = (await res.json()) as { orderNumber: string };
  const sessionId = [...s.sessions.keys()][0];
  const session = paidSession(s.sessions.get(sessionId)!);
  s.sessions.set(sessionId, session);
  return { s, mail, deps, kv, orderNumber, sessionId, session };
}

describe('POST /api/checkout', () => {
  test('creates a Stripe session priced by the server, US shipping only', async () => {
    const s = fakeStripe();
    const { deps } = makeDeps({ stripe: s.stripe });
    const res = await handleCheckout(
      postJson(CHECKOUT_URL, {
        items: [{ variantId: '20oz-matte-black', quantity: 2, price: 1, unit_amount: 1, personalization: validPersonalization() }],
        total: 1,
      }),
      deps,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string };
    expect(body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    const params = s.created[0];
    expect(params.line_items?.[0].price_data?.unit_amount).toBe(3995); // browser "price: 1" ignored
    expect(params.line_items?.[0].quantity).toBe(2);
    expect(params.shipping_address_collection?.allowed_countries).toEqual(['US']);
    expect(params.success_url).toBe('https://store.example/checkout/success?session_id={CHECKOUT_SESSION_ID}');
    expect(params.line_items?.[0].price_data?.product_data?.description).toContain('"Miller" / "04 MAR 2026"');
  });

  test('rejects invalid engraving with field errors and logs blocked text only', async () => {
    const logs: string[] = [];
    const { deps } = makeDeps({ log: { info: (m: unknown) => logs.push(String(m)), warn: () => {}, error: () => {} } });
    const res = await handleCheckout(
      postJson(CHECKOUT_URL, {
        items: [{ variantId: '20oz-matte-black', quantity: 1, personalization: validPersonalization({ line1: 'US Army', confirmLine1: 'US Army' }) }],
        email: 'private@example.com',
      }),
      deps,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { itemErrors: { errors: Record<string, string> }[] };
    expect(body.itemErrors[0].errors.line1).toMatch(/license/);
    expect(logs.join('\n')).toContain('[blocked-text] "US Army"');
    expect(logs.join('\n')).not.toContain('private@example.com');
  });

  test('refuses unavailable variant and over-quantity', async () => {
    const { deps } = makeDeps();
    const r1 = await handleCheckout(postJson(CHECKOUT_URL, { items: [{ variantId: '30oz-matte-black', quantity: 1, personalization: validPersonalization() }] }), deps);
    expect(r1.status).toBe(400);
    const r2 = await handleCheckout(postJson(CHECKOUT_URL, { items: [{ variantId: '20oz-matte-black', quantity: 5, personalization: validPersonalization() }] }), deps);
    expect(r2.status).toBe(400);
  });

  test('503 when Stripe is not configured', async () => {
    const { deps } = makeDeps({ stripe: null });
    const res = await handleCheckout(postJson(CHECKOUT_URL, { items: [{ variantId: '20oz-matte-black', quantity: 1, personalization: validPersonalization() }] }), deps);
    expect(res.status).toBe(503);
  });

  test('live Stripe key is refused until outside-employment approval flag, email and Printify are set', async () => {
    const { deps } = makeDeps({ envOverrides: { STRIPE_SECRET_KEY: 'sk_live_abc' } });
    const res = await handleCheckout(postJson(CHECKOUT_URL, { items: [{ variantId: '20oz-matte-black', quantity: 1, personalization: validPersonalization() }] }), deps);
    expect(res.status).toBe(503);
  });

  test('rate limits bursts', async () => {
    const { deps } = makeDeps();
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await handleCheckout(postJson(CHECKOUT_URL, { items: [] }), deps, { ip: '1.2.3.4' })).status;
    }
    expect(last).toBe(429);
  });
});

describe('POST /api/webhooks/stripe', () => {
  test('invalid signature → 400 and nothing stored', async () => {
    const { deps, kv } = makeDeps();
    const req = await signedEventRequest('checkout.session.completed', { id: 'cs_test_x' }, 'whsec_wrong');
    const res = await handleStripeWebhook(req, deps);
    expect(res.status).toBe(400);
    expect(Object.keys((kv as unknown as { dump(): object }).dump())).toHaveLength(0);
  });

  test('paid session → HELD Printify order, proof email, owner email; never sent to production', async () => {
    const pfy = fakePrintify();
    const { deps, kv, orderNumber, session, mail } = await checkoutAndPay({ printify: pfy });
    const res = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    expect(res.status).toBe(200);

    const order = (await loadOrder(kv, orderNumber)) as OrderRecord;
    expect(order.status).toBe('awaiting_proof_review');
    expect(order.printifyOrderId).toBe('pfy_1');
    expect(order.printifyShippingQuoteCents).toBe(799);
    expect(order.changeWindowEndsAt).toBe('2026-12-10T06:00:00.000Z'); // paid + 12 h
    expect(order.email).toBe('buyer@example.com');

    const create = pfy.calls.find((c) => c.path === '/orders.json')!.body as Record<string, any>;
    expect(create.external_id).toBe(session.id);
    expect(create.send_shipping_notification).toBe(false);
    expect(create.address_to).toMatchObject({ first_name: 'Jordan', last_name: 'Miller', region: 'WA', zip: '98402', country: 'US' });
    const li = create.line_items[0];
    expect(li).toMatchObject({ blueprint_id: 1001, print_provider_id: 2002, variant_id: 3003, quantity: 1 });
    expect(li.print_areas.front[0].src).toContain(`/api/artwork/${orderNumber}/0.png?k=`);
    expect(pfy.calls.some((c) => c.path.includes('send_to_production'))).toBe(false);

    expect(mail.sent).toHaveLength(2);
    const proof = mail.sent.find((m) => m.to === 'buyer@example.com')!;
    expect(proof.text).toContain('"Miller" / 04 MAR 2026 (= March 4, 2026)');
    expect(proof.text).toMatch(/Reply to this email by .*Dec 9.*PST/);
    expect(proof.text).toContain('bright steel on matte black');
    expect(mail.sent.find((m) => m.to === 'owner@example.com')!.subject).toContain('[TEST]');
  });

  test('replaying the same session does NOT create a second Printify order (idempotency)', async () => {
    const pfy = fakePrintify();
    const { deps, session, mail } = await checkoutAndPay({ printify: pfy });
    for (let i = 0; i < 3; i++) {
      const res = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session, undefined, `evt_${i}`), deps);
      expect(res.status).toBe(200);
    }
    expect(pfy.calls.filter((c) => c.path === '/orders.json')).toHaveLength(1);
    expect(mail.sent).toHaveLength(2);
  });

  test('concurrent delivery while locked gets 409 (Stripe retries later)', async () => {
    const pfy = fakePrintify();
    const { deps, kv, session } = await checkoutAndPay({ printify: pfy });
    await kv.setJSON(`locks/${session.id}`, { at: deps.now().toISOString() });
    const res = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    expect(res.status).toBe(409);
    expect(pfy.calls).toHaveLength(0);
  });

  test('Printify not configured → order kept as needs_attention, customer still gets proof email', async () => {
    const { deps, kv, orderNumber, session, mail } = await checkoutAndPay();
    const res = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    expect(res.status).toBe(200);
    const order = (await loadOrder(kv, orderNumber))!;
    expect(order.status).toBe('needs_attention');
    expect(order.attention).toMatch(/Printify is not configured/);
    expect(mail.sent.map((m) => m.to)).toContain('buyer@example.com');
    expect(mail.sent.find((m) => m.to === 'owner@example.com')!.text).toMatch(/ATTENTION/);
  });

  test('Printify 5xx → 500 so Stripe retries; retry succeeds without duplicate emails', async () => {
    const failing = fakePrintify({ failCreate: { status: 502 } });
    const { deps, kv, orderNumber, session, mail } = await checkoutAndPay({ printify: failing });
    const r1 = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    expect(r1.status).toBe(500);
    const working = fakePrintify();
    deps.printify = working.client;
    const r2 = await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session, undefined, 'evt_retry'), deps);
    expect(r2.status).toBe(200);
    expect((await loadOrder(kv, orderNumber))!.printifyOrderId).toBe('pfy_1');
    expect(mail.sent).toHaveLength(2);
  });

  test('amount mismatch is flagged and not sent to Printify', async () => {
    const pfy = fakePrintify();
    const { deps, kv, orderNumber, session } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', { ...session, amount_total: 100 }), deps);
    const order = (await loadOrder(kv, orderNumber))!;
    expect(order.status).toBe('needs_attention');
    expect(order.attention).toMatch(/Amount mismatch/);
    expect(pfy.calls).toHaveLength(0);
  });

  test('missing Printify IDs → flagged, not guessed', async () => {
    Object.assign(variant.printify, { blueprintId: null });
    const pfy = fakePrintify();
    const { deps, kv, orderNumber, session } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    expect((await loadOrder(kv, orderNumber))!.attention).toMatch(/Printify IDs are not set/);
    expect(pfy.calls).toHaveLength(0);
  });

  test('unpaid (async) session waits; nothing produced', async () => {
    const pfy = fakePrintify();
    const { deps, kv, orderNumber, session } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', { ...session, payment_status: 'unpaid' }), deps);
    expect((await loadOrder(kv, orderNumber))!.status).toBe('awaiting_payment');
    expect(pfy.calls).toHaveLength(0);
  });
});

describe('/api/order-status and /api/track', () => {
  test('success page says "confirming" before the webhook, "confirmed" after', async () => {
    const pfy = fakePrintify();
    const { deps, sessionId, session } = await checkoutAndPay({ printify: pfy });
    const before = await handleOrderStatus(new Request(`http://localhost/api/order-status?session_id=${sessionId}`), deps);
    expect(((await before.json()) as { state: string }).state).toBe('confirming');
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    const after = await handleOrderStatus(new Request(`http://localhost/api/order-status?session_id=${sessionId}`), deps);
    const body = (await after.json()) as { state: string; order: { items: { line1: string }[] } };
    expect(body.state).toBe('confirmed');
    expect(body.order.items[0].line1).toBe('Miller');
    expect(JSON.stringify(body)).not.toMatch(/pfy_|artworkToken|100 Main/);
  });

  test('tracking needs order number AND email; wrong email shows nothing', async () => {
    const pfy = fakePrintify();
    const { deps, session, orderNumber } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);

    const ok = await handleTrack(postJson('http://localhost/api/track', { order: orderNumber.toLowerCase(), email: 'BUYER@example.com ' }), deps);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { order: { stepLabel: string } }).order.stepLabel).toBe('Received');

    const bad = await handleTrack(postJson('http://localhost/api/track', { order: orderNumber, email: 'someone@else.com' }), deps);
    expect(bad.status).toBe(404);
    const missing = await handleTrack(postJson('http://localhost/api/track', { order: 'ZZZZZZZ', email: 'buyer@example.com' }), deps);
    expect(await bad.text()).toBe(await missing.text());
  });

  test('tracking refreshes from Printify and shows the tracking link once shipped', async () => {
    const pfy = fakePrintify();
    const { deps, session, orderNumber } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    pfy.orders.set('pfy_1', {
      id: 'pfy_1',
      status: 'fulfilled',
      shipments: [{ carrier: 'usps', number: '9400100000000000000000', url: 'https://tools.usps.com/x' }],
    });
    deps.now = () => new Date('2026-12-15T18:00:00Z');
    const res = await handleTrack(new Request(`http://localhost/api/track?order=${orderNumber}&email=buyer@example.com`), deps);
    const body = (await res.json()) as { order: { stepLabel: string; tracking: { number: string } } };
    expect(body.order.stepLabel).toBe('Shipped');
    expect(body.order.tracking.number).toBe('9400100000000000000000');
  });
});

describe('/api/artwork', () => {
  test('renders a PNG for the right token only', async () => {
    const pfy = fakePrintify();
    const { deps, kv, session, orderNumber } = await checkoutAndPay({ printify: pfy });
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    const order = (await loadOrder(kv, orderNumber))!;
    const good = await handleArtwork(new Request(`http://localhost/api/artwork/${orderNumber}/0.png?k=${order.artworkToken}`), deps);
    expect(good.status).toBe(200);
    expect(good.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await good.arrayBuffer());
    expect([...bytes.slice(1, 4)].map((b) => String.fromCharCode(b)).join('')).toBe('PNG');
    const bad = await handleArtwork(new Request(`http://localhost/api/artwork/${orderNumber}/0.png?k=wrong`), deps);
    expect(bad.status).toBe(404);
  });
});

describe('POST /api/webhooks/printify', () => {
  test('requires a valid signature, then re-reads the order from Printify', async () => {
    const pfy = fakePrintify();
    const { deps, kv, session, orderNumber } = await checkoutAndPay({ printify: pfy });
    deps.env.PRINTIFY_WEBHOOK_SECRET = 'pfy_secret';
    await handleStripeWebhook(await signedEventRequest('checkout.session.completed', session), deps);
    pfy.orders.set('pfy_1', { id: 'pfy_1', status: 'in-production' });

    const payload = JSON.stringify({ type: 'order:updated', resource: { id: 'pfy_1', type: 'order', data: { status: 'delivered' } } });
    const unsigned = await handlePrintifyWebhook(new Request('http://localhost/api/webhooks/printify', { method: 'POST', body: payload }), deps);
    expect(unsigned.status).toBe(401);

    const sig = 'sha256=' + createHmac('sha256', 'pfy_secret').update(payload).digest('hex');
    const signed = await handlePrintifyWebhook(
      new Request('http://localhost/api/webhooks/printify', { method: 'POST', body: payload, headers: { 'x-pfy-signature': sig } }),
      deps,
    );
    expect(signed.status).toBe(200);
    // The payload claimed "delivered"; Printify's API says in-production — the API wins.
    expect((await loadOrder(kv, orderNumber))!.status).toBe('in_production');
  });
});

describe('Printify client', () => {
  test('uses the documented paths, bearer token, and has no send-to-production method', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const client = createPrintifyClient({
      token: 'tok',
      shopId: '123',
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen.push({ url, init });
        return new Response(JSON.stringify({ id: 'abc', status: 'on-hold' }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    await client.createOrder({} as never);
    await client.getOrder('abc');
    await client.calculateShipping({ line_items: [], address_to: {} as never });
    expect(seen.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      'POST https://api.printify.com/v1/shops/123/orders.json',
      'GET https://api.printify.com/v1/shops/123/orders/abc.json',
      'POST https://api.printify.com/v1/shops/123/orders/shipping.json',
    ]);
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(Object.keys(client)).not.toContain('sendToProduction');
  });
});

describe('artwork orientation', () => {
  test('letters are upright: the top of "T" sits above its stem in the SVG', async () => {
    const { renderArtworkSvg } = await import('../../src/server/artwork');
    const { validatePersonalization } = await import('../../src/lib/validation');
    const r = validatePersonalization(validPersonalization({ line1: 'T', confirmLine1: 'T', line2Type: 'none' }));
    if (!r.ok) throw new Error('invalid');
    const svg = renderArtworkSvg(r.value, 'print');
    const d = /d="([^"]+)"/.exec(svg)![1];
    const pts = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    const ys = pts.map((p) => p.y);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const span = (sel: typeof pts) => Math.max(...sel.map((p) => p.x)) - Math.min(...sel.map((p) => p.x));
    const band = (bottom - top) * 0.1;
    // Upright "T": the crossbar (top band) is much wider than the stem (bottom band).
    expect(span(pts.filter((p) => p.y <= top + band))).toBeGreaterThan(2 * span(pts.filter((p) => p.y >= bottom - band)));
  });
});
