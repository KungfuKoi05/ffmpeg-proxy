// POST /api/webhooks/stripe
// 1. Verify the Stripe signature (invalid → 400, nothing happens).
// 2. One order per Checkout Session, guarded by a lock + stored state, so a replayed
//    or duplicated event never creates a second Printify order (idempotency).
// 3. Steps, each done once and saved: proof email → owner email → HELD Printify order.
//    The Printify order is never sent to production here.
// 4. A retryable failure returns 500 so Stripe retries; finished steps are skipped.
import type Stripe from 'stripe';
import { SITE } from '../../config/site';
import { json, randomToken } from '../http';
import {
  addEvent,
  buildPrintifyOrder,
  keys,
  loadOrderBySession,
  saveOrder,
  type OrderRecord,
  type PendingCheckout,
  type ShippingAddress,
} from '../orders';
import { ownerNewOrderEmail, proofEmail } from '../emails';
import { PrintifyApiError } from '../printify';
import type { Deps } from '../deps';

const LOCK_MS = 120_000;

export async function handleStripeWebhook(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!deps.env.STRIPE_WEBHOOK_SECRET || !deps.stripe) {
    deps.log.error('[stripe-webhook] STRIPE_WEBHOOK_SECRET / STRIPE_SECRET_KEY not set.');
    return json({ error: 'Not configured.' }, 503);
  }
  const signature = req.headers.get('stripe-signature');
  const payload = await req.text();
  if (!signature) return json({ error: 'Missing signature.' }, 400);

  let event: Stripe.Event;
  try {
    event = await deps.stripe.webhooks.constructEventAsync(payload, signature, deps.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    deps.log.warn('[stripe-webhook] signature verification failed.');
    return json({ error: 'Invalid signature.' }, 400);
  }

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return fulfil(event.data.object as Stripe.Checkout.Session, event.type, deps);
    case 'checkout.session.async_payment_failed':
    case 'payment_intent.payment_failed': {
      const obj = event.data.object as { id: string; metadata?: Record<string, string> | null };
      deps.log.warn(`[stripe-webhook] ${event.type} ${obj.id} order=${obj.metadata?.orderNumber ?? '?'}`);
      return json({ received: true });
    }
    default:
      return json({ received: true, ignored: event.type });
  }
}

function shippingFromSession(s: Stripe.Checkout.Session): ShippingAddress | null {
  // Newer API versions put it under collected_information; older ones at the top level.
  const legacy = (s as unknown as { shipping_details?: Stripe.Checkout.Session.CollectedInformation.ShippingDetails | null })
    .shipping_details;
  const sd = s.collected_information?.shipping_details ?? legacy ?? null;
  const a = sd?.address;
  if (!sd || !a || !a.line1 || !a.city || !a.postal_code || !a.country) return null;
  return {
    name: sd.name,
    line1: a.line1,
    ...(a.line2 ? { line2: a.line2 } : {}),
    city: a.city,
    state: a.state ?? '',
    postalCode: a.postal_code,
    country: a.country,
  };
}

async function fulfil(session: Stripe.Checkout.Session, eventType: string, deps: Deps): Promise<Response> {
  const { kv, log } = deps;
  const now = deps.now();

  // Lock so two simultaneous deliveries of the same event cannot both create a Printify order.
  const lockKey = keys.lock(session.id);
  const got = await kv.setJSON(lockKey, { at: now.toISOString() }, { onlyIfNew: true });
  if (!got.modified) {
    const lock = await kv.getJSON<{ at: string }>(lockKey);
    if (lock && now.getTime() - new Date(lock.at).getTime() < LOCK_MS) {
      log.warn(`[stripe-webhook] ${session.id} is already being processed — asking Stripe to retry later.`);
      return json({ error: 'Busy, retry.' }, 409);
    }
    await kv.setJSON(lockKey, { at: now.toISOString() }); // stale lock: take it over
  }

  try {
    let order = await loadOrderBySession(kv, session.id);

    if (!order) {
      const orderNumber = session.metadata?.orderNumber ?? session.client_reference_id ?? '';
      const pending = orderNumber ? await kv.getJSON<PendingCheckout>(keys.pending(orderNumber)) : null;
      const email = session.customer_details?.email ?? pending?.email ?? '';
      order = {
        orderNumber: orderNumber || `UNKNOWN-${session.id.slice(-8)}`,
        stripeSessionId: session.id,
        livemode: session.livemode,
        email,
        customerName: session.customer_details?.name ?? '',
        shipping: shippingFromSession(session),
        items: pending?.items ?? [],
        amountCents: session.amount_total ?? 0,
        currency: session.currency ?? 'usd',
        status: 'paid',
        createdAt: pending?.createdAt ?? now.toISOString(),
        updatedAt: now.toISOString(),
        customerChangeRequested: false,
        artworkToken: randomToken(),
        events: [],
      } satisfies OrderRecord;
      addEvent(order, now, 'created', eventType);
      if (!pending) {
        order.status = 'needs_attention';
        order.attention = 'Paid Stripe session has no saved engraving details. Contact the customer before making anything.';
      } else if (session.amount_total !== pending.totalCents) {
        order.status = 'needs_attention';
        order.attention = `Amount mismatch: Stripe charged ${session.amount_total}, server price was ${pending.totalCents}. Do not produce until checked.`;
      }
      await saveOrder(kv, order, now);
      await kv.setJSON(keys.bySession(session.id), { orderNumber: order.orderNumber });
    }

    if (session.payment_status !== 'paid') {
      if (order.status === 'paid') {
        order.status = 'awaiting_payment';
        addEvent(order, now, 'awaiting_payment', session.payment_status);
        await saveOrder(kv, order, now);
      }
      return json({ received: true, orderNumber: order.orderNumber, status: order.status });
    }

    if (!order.paidAt) {
      order.paidAt = now.toISOString();
      order.changeWindowEndsAt = new Date(now.getTime() + SITE.changeWindowHours * 3600_000).toISOString();
      if (order.status === 'awaiting_payment') order.status = 'paid';
      addEvent(order, now, 'paid');
      await saveOrder(kv, order, now);
    }

    let retryable = false;

    // Step A — create the HELD Printify order (never sent to production here).
    if (!order.printifyOrderId && order.status !== 'needs_attention') {
      if (!deps.printify) {
        order.status = 'needs_attention';
        order.attention = 'Printify is not configured (PRINTIFY_API_TOKEN / PRINTIFY_SHOP_ID). Create the order manually.';
        order.printifyStatus = 'not_configured';
        addEvent(order, now, 'printify_skipped', 'not configured');
      } else {
        const body = buildPrintifyOrder(order, deps.env.SITE_URL);
        if (typeof body === 'string') {
          order.status = 'needs_attention';
          order.attention = body;
          addEvent(order, now, 'printify_skipped', body);
        } else {
          try {
            const created = await deps.printify.createOrder(body);
            order.printifyOrderId = created.id;
            order.printifyStatus = 'on-hold';
            order.printifyError = undefined;
            order.status = 'awaiting_proof_review';
            await kv.setJSON(keys.byPrintify(created.id), { orderNumber: order.orderNumber });
            addEvent(order, now, 'printify_order_created', created.id);
            // Log Printify's real shipping cost for margin tracking (plan §6). Best effort.
            try {
              const quote = await deps.printify.calculateShipping({
                line_items: body.line_items.map((l) => ({
                  blueprint_id: l.blueprint_id,
                  print_provider_id: l.print_provider_id,
                  variant_id: l.variant_id,
                  quantity: l.quantity,
                })),
                address_to: body.address_to,
              });
              if (typeof quote.standard === 'number') order.printifyShippingQuoteCents = quote.standard;
            } catch (e) {
              log.warn(`[stripe-webhook] shipping quote failed: ${e instanceof Error ? e.message : e}`);
            }
          } catch (e) {
            const err = e instanceof PrintifyApiError ? e : new PrintifyApiError(0, String(e));
            order.printifyError = err.message;
            addEvent(order, now, 'printify_error', err.message.slice(0, 200));
            log.error(`[stripe-webhook] Printify createOrder failed for ${order.orderNumber}: ${err.message}`);
            if (err.retryable) retryable = true;
            else {
              order.status = 'needs_attention';
              order.attention = `Printify rejected the order: ${err.message.slice(0, 300)}`;
            }
          }
        }
      }
      await saveOrder(kv, order, now);
    }

    // Step B — [v2] proof email with exact text and the change-window deadline.
    if (!order.proofEmailedAt && order.email && order.items.length > 0) {
      try {
        await deps.email.send(proofEmail(order, deps.env.SITE_URL));
        order.proofEmailedAt = now.toISOString();
        order.proofEmailProvider = deps.email.provider;
        addEvent(order, now, 'proof_emailed', deps.email.provider);
      } catch (e) {
        retryable = true;
        addEvent(order, now, 'proof_email_error', e instanceof Error ? e.message.slice(0, 200) : String(e));
        log.error(`[stripe-webhook] proof email failed for ${order.orderNumber}`);
      }
      await saveOrder(kv, order, now);
    }

    // Step C — tell the owner there is a proof to check (includes any "needs attention" reason).
    if (!order.ownerNotifiedAt) {
      try {
        await deps.email.send(ownerNewOrderEmail(order, deps.env.CONTACT_EMAIL));
        order.ownerNotifiedAt = now.toISOString();
      } catch {
        retryable = true;
        log.error(`[stripe-webhook] owner email failed for ${order.orderNumber}`);
      }
      await saveOrder(kv, order, now);
    }

    if (retryable) return json({ error: 'Partly done; please retry.', orderNumber: order.orderNumber }, 500);
    return json({ received: true, orderNumber: order.orderNumber, status: order.status });
  } finally {
    await kv.delete(lockKey);
  }
}
