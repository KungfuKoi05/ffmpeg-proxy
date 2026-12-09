import Stripe from 'stripe';
import { readEnv } from '../../src/server/env';
import { createMemoryKV } from '../../src/server/kv';
import type { Deps, StripeLike } from '../../src/server/deps';
import type { PrintifyClient, PrintifyCreateOrder, PrintifyOrder } from '../../src/server/printify';
import type { EmailMessage, EmailSender } from '../../src/server/email';
import { resetRateLimits } from '../../src/server/http';

export const WEBHOOK_SECRET = 'whsec_test_secret_for_unit_tests';
const realStripe = new Stripe('sk_test_dummy_offline');

export function validPersonalization(overrides: Record<string, unknown> = {}) {
  return {
    line1: 'Miller',
    confirmLine1: 'Miller',
    line2Type: 'date',
    dateIso: '2026-03-04',
    dateFormat: 'DD MON YYYY',
    confirmLine2: true,
    font: 'clean-sans',
    layout: 'stacked',
    confirmSpelling: true,
    ...overrides,
  };
}

export function fakeStripe() {
  const sessions = new Map<string, Stripe.Checkout.Session>();
  const created: Stripe.Checkout.SessionCreateParams[] = [];
  let n = 0;
  const stripe: StripeLike = {
    checkout: {
      sessions: {
        async create(params) {
          created.push(params);
          const id = `cs_test_fake${String(++n).padStart(12, '0')}`;
          const amount = (params.line_items ?? []).reduce(
            (s, li) => s + (li.price_data?.unit_amount ?? 0) * (li.quantity ?? 1),
            0,
          );
          sessions.set(id, {
            id,
            object: 'checkout.session',
            livemode: false,
            amount_total: amount,
            currency: 'usd',
            payment_status: 'unpaid',
            metadata: params.metadata ?? {},
            client_reference_id: params.client_reference_id ?? null,
          } as unknown as Stripe.Checkout.Session);
          return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
        },
        async retrieve(id) {
          const s = sessions.get(id);
          if (!s) throw new Error('No such session');
          return s;
        },
      },
    },
    webhooks: { constructEventAsync: (p, h, s) => realStripe.webhooks.constructEventAsync(p, h, s) },
  };
  return { stripe, sessions, created };
}

/** A completed, paid Checkout Session as Stripe would send it. */
export function paidSession(base: Stripe.Checkout.Session, overrides: Partial<Stripe.Checkout.Session> = {}) {
  return {
    ...base,
    status: 'complete',
    payment_status: 'paid',
    customer_details: { email: 'buyer@example.com', name: 'Jordan Miller', address: null, phone: null },
    collected_information: {
      shipping_details: {
        name: 'Jordan Miller',
        address: { line1: '100 Main St', line2: null, city: 'Tacoma', state: 'WA', postal_code: '98402', country: 'US' },
      },
    },
    ...overrides,
  } as unknown as Stripe.Checkout.Session;
}

export async function signedEventRequest(type: string, object: unknown, secret = WEBHOOK_SECRET, id = 'evt_test_1') {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object }, api_version: '2026-11-18.endive' });
  const header = await realStripe.webhooks.generateTestHeaderStringAsync({ payload, secret });
  return new Request('http://localhost/api/webhooks/stripe', {
    method: 'POST',
    headers: { 'stripe-signature': header, 'content-type': 'application/json' },
    body: payload,
  });
}

export function fakePrintify(opts: { failCreate?: { status: number } } = {}) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const orders = new Map<string, PrintifyOrder>();
  let n = 0;
  const client: PrintifyClient = {
    async createOrder(body: PrintifyCreateOrder) {
      calls.push({ method: 'POST', path: '/orders.json', body });
      if (opts.failCreate) {
        const { PrintifyApiError } = await import('../../src/server/printify');
        throw new PrintifyApiError(opts.failCreate.status, 'fake failure');
      }
      const id = `pfy_${++n}`;
      orders.set(id, { id, status: 'on-hold' });
      return { id };
    },
    async getOrder(id) {
      calls.push({ method: 'GET', path: `/orders/${id}.json` });
      const o = orders.get(id);
      if (!o) throw new Error('not found');
      return o;
    },
    async calculateShipping(body) {
      calls.push({ method: 'POST', path: '/orders/shipping.json', body });
      return { standard: 799, express: 1999 };
    },
  };
  return { client, calls, orders };
}

export function fakeEmail(provider: EmailSender['provider'] = 'log', fail = false) {
  const sent: EmailMessage[] = [];
  const sender: EmailSender = {
    provider,
    async send(msg) {
      if (fail) throw new Error('email down');
      sent.push(msg);
    },
  };
  return { sender, sent };
}

export function makeDeps(parts: Partial<Deps> & { envOverrides?: Record<string, string> } = {}) {
  resetRateLimits();
  const env = readEnv({
    STRIPE_SECRET_KEY: 'sk_test_dummy',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    SITE_URL: 'https://store.example',
    CONTACT_EMAIL: 'owner@example.com',
    ORDER_STORE: 'memory',
    ...(parts.envOverrides ?? {}),
  });
  const silent = { info: () => {}, warn: () => {}, error: () => {} };
  const kv = createMemoryKV();
  const deps: Deps = {
    env,
    kv,
    stripe: parts.stripe === undefined ? fakeStripe().stripe : parts.stripe,
    printify: parts.printify === undefined ? null : parts.printify,
    email: parts.email ?? fakeEmail().sender,
    log: parts.log ?? silent,
    now: parts.now ?? (() => new Date('2026-12-09T18:00:00Z')),
  };
  return { deps, kv };
}

export function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
