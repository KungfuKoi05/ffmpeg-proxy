// POST /api/checkout — validate personalization + variant + quantity, price it from the
// server price list, save the pending order, create a Stripe Checkout Session.
import { SITE } from '../../config/site';
import { getVariant, PRODUCT } from '../../config/catalog';
import { CURRENCY, priceCart } from '../../lib/pricing';
import { validatePersonalization, type FieldErrors, type PersonalizationInput } from '../../lib/validation';
import { isLiveStripeKey } from '../env';
import { clientIp, HttpError, json, rateLimited, randomCode, readJsonBody, serverError } from '../http';
import { keys, variantLabel, type PendingCheckout, type PendingItem } from '../orders';
import type { Deps } from '../deps';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

interface CheckoutBody {
  items?: { variantId?: unknown; quantity?: unknown; personalization?: PersonalizationInput }[];
  email?: unknown;
}

export async function handleCheckout(req: Request, deps: Deps, ctx: { ip?: string } = {}): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (rateLimited(`checkout:${clientIp(req, ctx.ip)}`, 10, 60_000)) {
    return json({ error: 'Too many attempts. Please wait a minute and try again.' }, 429);
  }

  let body: CheckoutBody;
  try {
    body = (await readJsonBody(req)) as CheckoutBody;
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    throw e;
  }
  if (!body || typeof body !== 'object' || !Array.isArray(body.items)) return json({ error: 'Invalid request.' }, 400);

  // Price is ALWAYS computed here. Any price-like field the browser sends is ignored.
  const priced = priceCart(body.items.map((i) => ({ variantId: i?.variantId, quantity: i?.quantity })));
  if (!priced.ok) return json({ error: priced.error }, 400);

  const items: PendingItem[] = [];
  const itemErrors: { index: number; errors: FieldErrors }[] = [];
  for (const [index, raw] of body.items.entries()) {
    const result = validatePersonalization(raw?.personalization ?? {});
    if (!result.ok) {
      if (result.blocked) {
        // Text only — no personal data — so false blocks can be found and fixed.
        deps.log.info(`[blocked-text] "${result.blocked.text}" matched "${result.blocked.phrase}"`);
      }
      itemErrors.push({ index, errors: result.errors });
      continue;
    }
    const value = result.value;
    if (!SITE.giftNoteEnabled) {
      delete value.giftMessage;
      value.isGift = false;
    }
    const line = priced.lines[index];
    const variant = getVariant(line.variantId)!;
    items.push({
      variantId: variant.id,
      variantLabel: variantLabel(variant),
      quantity: line.quantity,
      unitCents: line.unitCents,
      personalization: value,
    });
  }
  if (itemErrors.length > 0) {
    return json({ error: 'Please fix the engraving details.', itemErrors }, 400);
  }

  const email = typeof body.email === 'string' && EMAIL_RE.test(body.email.trim()) ? body.email.trim() : undefined;

  if (!deps.stripe || !deps.env.STRIPE_SECRET_KEY) {
    deps.log.warn('[checkout] STRIPE_SECRET_KEY is not set — checkout is disabled.');
    return json({ error: 'Checkout is not switched on yet. Please try again later.' }, 503);
  }
  if (isLiveStripeKey(deps.env.STRIPE_SECRET_KEY)) {
    // Hard blockers for taking real money (plan §11 item 8, §7.4 step 8, §13).
    const problems: string[] = [];
    if (!deps.env.LIVE_PAYMENTS_APPROVED) problems.push('LIVE_PAYMENTS_APPROVED is not "true" (outside-employment approval)');
    if (deps.email.provider === 'log') problems.push('no email provider configured (proof emails would not be sent)');
    if (!deps.printify) problems.push('Printify is not configured');
    for (const item of items) {
      const p = getVariant(item.variantId)!.printify;
      if (p.blueprintId == null || p.printProviderId == null || p.variantId == null) {
        problems.push(`Printify IDs missing for ${item.variantId}`);
      }
    }
    if (problems.length) {
      deps.log.error(`[checkout] live key refused: ${problems.join('; ')}`);
      return json({ error: 'Checkout is not switched on yet. Please try again later.' }, 503);
    }
  }

  try {
    const now = deps.now();
    const orderNumber = randomCode(7);
    const pending: PendingCheckout = {
      orderNumber,
      createdAt: now.toISOString(),
      items,
      totalCents: priced.totalCents,
      currency: CURRENCY,
      ...(email ? { email } : {}),
    };
    await deps.kv.setJSON(keys.pending(orderNumber), pending);

    const site = deps.env.SITE_URL;
    const session = await deps.stripe.checkout.sessions.create({
      mode: 'payment',
      client_reference_id: orderNumber,
      ...(email ? { customer_email: email } : {}),
      line_items: items.map((item) => {
        const p = item.personalization;
        const engraving = `Engraving: "${p.line1}"${p.line2 ? ` / "${p.line2}"` : ''} · ${p.fontLabel}`;
        return {
          quantity: item.quantity,
          price_data: {
            currency: CURRENCY,
            unit_amount: item.unitCents,
            product_data: { name: `${PRODUCT.name} — ${item.variantLabel}`, description: engraving.slice(0, 300) },
          },
        };
      }),
      shipping_address_collection: { allowed_countries: ['US'] },
      shipping_options: [
        {
          shipping_rate_data: {
            display_name: 'Free US shipping',
            type: 'fixed_amount',
            fixed_amount: { amount: priced.shippingCents, currency: CURRENCY },
          },
        },
      ],
      metadata: { orderNumber },
      payment_intent_data: { metadata: { orderNumber }, description: `Order ${orderNumber}` },
      success_url: `${site}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${site}/checkout/cancelled`,
    });
    if (!session.url) throw new Error('Stripe returned no session URL');
    deps.log.info(`[checkout] order ${orderNumber} session ${session.id} total ${priced.totalCents}`);
    return json({ url: session.url, orderNumber });
  } catch (e) {
    return serverError(deps.log, 'checkout', e);
  }
}
