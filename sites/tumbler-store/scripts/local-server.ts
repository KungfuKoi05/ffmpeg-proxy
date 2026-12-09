// Local server: serves the built site (dist/) and runs the SAME handlers as the Netlify
// Functions at the same /api/* paths, with in-memory order storage.
//
//   npm run preview:full                      real Stripe test mode if STRIPE_* env vars are set
//   E2E_FAKES=1 npx tsx scripts/local-server.ts   test harness: fake Stripe + fake Printify
//
// E2E_FAKES is for automated tests only. It adds a page at /__fake-stripe/ that stands in
// for Stripe's hosted checkout, clearly labelled, and it is never part of the Netlify deploy.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import Stripe from 'stripe';
import { buildDeps, type Deps, type StripeLike } from '../src/server/deps';
import { handleCheckout } from '../src/server/handlers/checkout';
import { handleStripeWebhook } from '../src/server/handlers/stripe-webhook';
import { handlePrintifyWebhook } from '../src/server/handlers/printify-webhook';
import { handleTrack } from '../src/server/handlers/track';
import { handleOrderStatus } from '../src/server/handlers/order-status';
import { handleArtwork } from '../src/server/handlers/artwork';
import type { PrintifyClient, PrintifyOrder } from '../src/server/printify';
import { VARIANTS } from '../src/config/catalog';

const PORT = Number(process.env.PORT ?? 8888);
const DIST = path.resolve('dist');
const FAKES = process.env.E2E_FAKES === '1';
const FAKE_WEBHOOK_SECRET = 'whsec_local_e2e_only_not_a_real_secret';

const env: Record<string, string | undefined> = { ...process.env, ORDER_STORE: 'memory', SITE_URL: `http://localhost:${PORT}` };
if (FAKES) Object.assign(env, { STRIPE_SECRET_KEY: 'sk_test_local_fake', STRIPE_WEBHOOK_SECRET: FAKE_WEBHOOK_SECRET, PRINTIFY_API_TOKEN: 'fake', PRINTIFY_SHOP_ID: '1', PRINTIFY_WEBHOOK_SECRET: 'local' });
const deps: Deps = buildDeps(env);

// ---- Test-harness fakes (E2E_FAKES=1 only) ----
const realStripe = new Stripe('sk_test_offline_signing_only');
const fakeSessions = new Map<string, Stripe.Checkout.Session & { _success: string }>();
const printifyOrders = new Map<string, PrintifyOrder>();
export const printifyCalls: { method: string; path: string; body?: unknown }[] = [];

if (FAKES) {
  // Printify IDs for the harness only (real ones come from printify:discover).
  Object.assign(VARIANTS[0].printify, { blueprintId: 9001, printProviderId: 9002, variantId: 9003 });
  let n = 0;
  deps.stripe = {
    checkout: {
      sessions: {
        async create(params) {
          const id = `cs_test_local${String(++n).padStart(16, '0')}`;
          const amount = (params.line_items ?? []).reduce((s, li) => s + (li.price_data?.unit_amount ?? 0) * (li.quantity ?? 1), 0);
          fakeSessions.set(id, {
            id,
            object: 'checkout.session',
            livemode: false,
            amount_total: amount,
            currency: 'usd',
            payment_status: 'unpaid',
            status: 'open',
            metadata: params.metadata ?? {},
            client_reference_id: params.client_reference_id ?? null,
            customer_details: null,
            _success: params.success_url!.replace('{CHECKOUT_SESSION_ID}', id),
          } as unknown as Stripe.Checkout.Session & { _success: string });
          return { id, url: `http://localhost:${PORT}/__fake-stripe/${id}` };
        },
        async retrieve(id) {
          const s = fakeSessions.get(id);
          if (!s) throw new Error('No such session');
          return s;
        },
      },
    },
    webhooks: { constructEventAsync: (p, h, s) => realStripe.webhooks.constructEventAsync(p, h, s) },
  } satisfies StripeLike;
  let p = 0;
  deps.printify = {
    async createOrder(body) {
      printifyCalls.push({ method: 'POST', path: '/orders.json', body });
      const id = `local_pfy_${++p}`;
      printifyOrders.set(id, { id, status: 'on-hold' });
      return { id };
    },
    async getOrder(id) {
      printifyCalls.push({ method: 'GET', path: `/orders/${id}.json` });
      return printifyOrders.get(id) ?? { id, status: 'on-hold' };
    },
    async calculateShipping(body) {
      printifyCalls.push({ method: 'POST', path: '/orders/shipping.json', body });
      return { standard: 800 };
    },
  } satisfies PrintifyClient;
}

const sent: { to: string; subject: string; text: string }[] = [];
const realSend = deps.email.send.bind(deps.email);
deps.email.send = async (msg) => {
  sent.push({ to: msg.to, subject: msg.subject, text: msg.text });
  return realSend(msg);
};

async function fakeStripePage(id: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const s = fakeSessions.get(id);
  if (!s) return send(res, 404, 'text/plain', 'No such fake session');
  if (req.method === 'POST') {
    const body = new URLSearchParams(await readBody(req));
    const paid = {
      ...s,
      status: 'complete',
      payment_status: 'paid',
      customer_details: { email: body.get('email'), name: body.get('name'), address: null, phone: null },
      collected_information: {
        shipping_details: {
          name: body.get('name'),
          address: { line1: body.get('line1'), line2: null, city: body.get('city'), state: body.get('state'), postal_code: body.get('zip'), country: 'US' },
        },
      },
    } as unknown as Stripe.Checkout.Session & { _success: string };
    fakeSessions.set(id, paid);
    const payload = JSON.stringify({ id: `evt_${id}`, object: 'event', type: 'checkout.session.completed', data: { object: paid } });
    const header = await realStripe.webhooks.generateTestHeaderStringAsync({ payload, secret: FAKE_WEBHOOK_SECRET });
    // Deliver the signed webhook through the real handler, like Stripe would.
    await handleStripeWebhook(new Request(`http://localhost:${PORT}/api/webhooks/stripe`, { method: 'POST', headers: { 'stripe-signature': header }, body: payload }), deps);
    res.writeHead(303, { location: paid._success });
    return res.end();
  }
  const html = `<!doctype html><meta charset="utf-8"><title>FAKE Stripe Checkout (test harness)</title>
<body style="font-family:system-ui;max-width:480px;margin:40px auto">
<p style="background:#fee;border:1px solid #c00;padding:8px"><b>TEST HARNESS — not Stripe.</b> Stands in for Stripe-hosted Checkout in automated tests.</p>
<h1>Pay $${((s.amount_total ?? 0) / 100).toFixed(2)}</h1>
<form method="post">
<label>Email <input name="email" value="buyer@example.com"></label><br>
<label>Name <input name="name" value="Jordan Miller"></label><br>
<label>Address <input name="line1" value="PSC 1234 Box 5678"></label><br>
<label>City <input name="city" value="APO"></label>
<label>State <input name="state" value="AE"></label>
<label>ZIP <input name="zip" value="09012"></label><br>
<button id="fake-pay">Pay (test)</button>
</form>`;
  send(res, 200, 'text/html; charset=utf-8', html);
}

// ---- HTTP plumbing ----
function send(res: http.ServerResponse, status: number, type: string, body: string | Buffer) {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
}
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => resolve(d));
  });
}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.txt': 'text/plain', '.png': 'image/png' };

const routes: [RegExp, (req: Request, deps: Deps) => Promise<Response>][] = [
  [/^\/api\/checkout$/, (r, d) => handleCheckout(r, d, { ip: '127.0.0.1' })],
  [/^\/api\/webhooks\/stripe$/, handleStripeWebhook],
  [/^\/api\/webhooks\/printify$/, handlePrintifyWebhook],
  [/^\/api\/track$/, (r, d) => handleTrack(r, d, { ip: '127.0.0.1' })],
  [/^\/api\/order-status$/, handleOrderStatus],
  [/^\/api\/artwork\//, handleArtwork],
];

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    if (FAKES && url.pathname.startsWith('/__fake-stripe/')) return fakeStripePage(url.pathname.split('/')[2], req, res);
    if (FAKES && url.pathname === '/__e2e/state') {
      return send(res, 200, 'application/json', JSON.stringify({ printifyCalls, sent, kv: (deps.kv as unknown as { dump?: () => unknown }).dump?.() }));
    }
    if (FAKES && url.pathname === '/__e2e/printify' && req.method === 'POST') {
      const { id, status, shipments } = JSON.parse(await readBody(req));
      printifyOrders.set(id, { id, status, shipments });
      return send(res, 200, 'application/json', '{}');
    }
    const route = routes.find(([re]) => re.test(url.pathname));
    if (route) {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const r = await route[1](new Request(url, { method: req.method, headers, body }), deps);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    // Static files
    let file = path.join(DIST, decodeURIComponent(url.pathname));
    if (!file.startsWith(DIST)) return send(res, 403, 'text/plain', 'Forbidden');
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) file = path.join(DIST, '404.html');
    send(res, file.endsWith('404.html') ? 404 : 200, TYPES[path.extname(file)] ?? 'application/octet-stream', fs.readFileSync(file));
  } catch (e) {
    console.error(e);
    send(res, 500, 'text/plain', 'Server error');
  }
});

server.listen(PORT, () => console.log(`Local store on http://localhost:${PORT}${FAKES ? '  (E2E fakes ON)' : ''}`));
