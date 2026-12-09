// Order records and helpers. One record per paid Stripe Checkout Session.
import type { Personalization } from '../lib/validation';
import { getVariant, PRODUCT, type Variant } from '../config/catalog';
import type { KV } from './kv';
import { CUSTOMER_STEPS } from '../lib/order-steps';
import type { PrintifyAddress, PrintifyCreateOrder, PrintifyOrder } from './printify';

export interface PendingItem {
  variantId: string;
  variantLabel: string;
  quantity: number;
  unitCents: number;
  personalization: Personalization;
}

/** Saved at checkout, before payment. Read by the Stripe webhook. */
export interface PendingCheckout {
  orderNumber: string;
  createdAt: string;
  items: PendingItem[];
  totalCents: number;
  currency: string;
  email?: string;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export type OrderStatus =
  | 'awaiting_payment' // async payment method still clearing
  | 'paid' // payment confirmed, fulfilment steps running
  | 'awaiting_proof_review' // held Printify order exists; the owner has not approved yet
  | 'needs_attention' // something needs the owner (Printify not set up, API error, amount mismatch...)
  | 'in_production'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface OrderEvent {
  at: string;
  type: string;
  note?: string;
}

export interface OrderRecord {
  orderNumber: string;
  stripeSessionId: string;
  livemode: boolean;
  email: string;
  customerName: string;
  shipping: ShippingAddress | null;
  items: PendingItem[];
  amountCents: number;
  currency: string;
  status: OrderStatus;
  attention?: string;
  createdAt: string;
  paidAt?: string;
  updatedAt: string;
  // [v2] proof / change window
  changeWindowEndsAt?: string;
  proofEmailedAt?: string;
  proofEmailProvider?: string;
  ownerNotifiedAt?: string;
  customerChangeRequested: boolean;
  /** Secret for the artwork URL Printify downloads. */
  artworkToken: string;
  // Printify
  printifyOrderId?: string;
  printifyStatus?: string;
  printifyError?: string;
  printifyShippingQuoteCents?: number;
  lastPrintifySyncAt?: string;
  tracking?: { carrier?: string; number?: string; url?: string; deliveredAt?: string | null };
  events: OrderEvent[];
}

export const keys = {
  pending: (orderNumber: string) => `pending/${orderNumber}`,
  order: (orderNumber: string) => `orders/${orderNumber}`,
  bySession: (sessionId: string) => `sessions/${sessionId}`,
  byPrintify: (printifyId: string) => `printify/${printifyId}`,
  lock: (sessionId: string) => `locks/${sessionId}`,
};

export async function loadOrder(kv: KV, orderNumber: string): Promise<OrderRecord | null> {
  return kv.getJSON<OrderRecord>(keys.order(orderNumber.toUpperCase()));
}

export async function loadOrderBySession(kv: KV, sessionId: string): Promise<OrderRecord | null> {
  const idx = await kv.getJSON<{ orderNumber: string }>(keys.bySession(sessionId));
  return idx ? loadOrder(kv, idx.orderNumber) : null;
}

export async function saveOrder(kv: KV, order: OrderRecord, now: Date): Promise<void> {
  order.updatedAt = now.toISOString();
  await kv.setJSON(keys.order(order.orderNumber), order);
}

export function addEvent(order: OrderRecord, now: Date, type: string, note?: string) {
  order.events.push({ at: now.toISOString(), type, ...(note ? { note } : {}) });
}

export function variantLabel(v: Variant): string {
  return `${v.size} ${v.colour}`;
}

export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: 'Customer', last: '-' };
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}

export function toPrintifyAddress(order: OrderRecord): PrintifyAddress | null {
  const s = order.shipping;
  if (!s) return null;
  const { first, last } = splitName(s.name || order.customerName);
  return {
    first_name: first,
    last_name: last,
    email: order.email,
    country: s.country,
    region: s.state, // US state code; APO/FPO/DPO use AA / AE / AP (UNVERIFIED with provider)
    address1: s.line1,
    ...(s.line2 ? { address2: s.line2 } : {}),
    city: s.city,
    zip: s.postalCode,
  };
}

export function artworkUrl(siteUrl: string, order: OrderRecord, itemIndex: number, style: 'print' | 'proof') {
  return `${siteUrl}/api/artwork/${order.orderNumber}/${itemIndex}.png?k=${order.artworkToken}&style=${style}`;
}

/** Builds the Printify order. Returns a reason string if it cannot be built. */
export function buildPrintifyOrder(order: OrderRecord, siteUrl: string): PrintifyCreateOrder | string {
  const address = toPrintifyAddress(order);
  if (!address) return 'No shipping address on the Stripe session.';
  const lineItems: PrintifyCreateOrder['line_items'] = [];
  for (const [i, item] of order.items.entries()) {
    const v = getVariant(item.variantId);
    const p = v?.printify;
    if (!v || !p || p.blueprintId == null || p.printProviderId == null || p.variantId == null) {
      return `Printify IDs are not set for variant "${item.variantId}" in src/config/catalog.ts (run npm run printify:discover).`;
    }
    lineItems.push({
      blueprint_id: p.blueprintId,
      print_provider_id: p.printProviderId,
      variant_id: p.variantId,
      // Artwork is exactly the engraving-area size, so it is placed centred at scale 1.
      print_areas: { [p.position]: [{ src: artworkUrl(siteUrl, order, i, 'print'), scale: 1, x: 0.5, y: 0.5, angle: 0 }] },
      quantity: item.quantity,
    });
  }
  return {
    external_id: order.stripeSessionId,
    label: order.orderNumber,
    line_items: lineItems,
    shipping_method: 1,
    // MVP: the site sends its own emails; avoid double emails (plan §7.4).
    send_shipping_notification: false,
    address_to: address,
  };
}

/** Applies Printify's view of the order to ours. Printify is the source of truth after payment. */
export function applyPrintifyOrder(order: OrderRecord, p: PrintifyOrder, now: Date) {
  const before = order.status;
  order.printifyStatus = p.status;
  order.lastPrintifySyncAt = now.toISOString();
  const shipment = p.shipments?.find((s) => s.number) ?? p.shipments?.[0];
  if (shipment) {
    order.tracking = { carrier: shipment.carrier, number: shipment.number, url: shipment.url, deliveredAt: shipment.delivered_at ?? null };
  }
  if (p.status === 'canceled') order.status = 'cancelled';
  else if (shipment?.delivered_at) order.status = 'delivered';
  else if (shipment?.number || p.status === 'fulfilled' || p.status === 'partially-fulfilled') order.status = 'shipped';
  else if (p.status === 'in-production' || p.status === 'sending-to-production') order.status = 'in_production';
  else if (p.status === 'had-issues') {
    order.status = 'needs_attention';
    order.attention = 'Printify reports "had-issues" — check the order in the Printify dashboard.';
  } else if (p.status === 'on-hold' || p.status === 'pending') {
    if (order.status !== 'needs_attention') order.status = 'awaiting_proof_review';
  }
  if (order.status !== before) addEvent(order, now, 'status', `${before} -> ${order.status} (Printify: ${p.status})`);
}

// ---- Customer-facing view (never includes address, token, or Printify internals) ----

export { CUSTOMER_STEPS };

export interface PublicOrderView {
  orderNumber: string;
  placedAt: string;
  step: number; // index into CUSTOMER_STEPS, -1 = cancelled
  stepLabel: string;
  note?: string;
  changeWindowEndsAt?: string;
  items: { label: string; quantity: number; line1: string; line2: string; dateSpelledOut?: string; font: string }[];
  totalCents: number;
  tracking?: { carrier?: string; number?: string; url?: string };
}

export function publicView(order: OrderRecord): PublicOrderView {
  const stepByStatus: Record<OrderStatus, number> = {
    awaiting_payment: 0,
    paid: 0,
    awaiting_proof_review: 0,
    needs_attention: 0,
    in_production: 2,
    shipped: 3,
    delivered: 4,
    cancelled: -1,
  };
  let step = stepByStatus[order.status];
  // "Proof checked" = the owner approved it in Printify (sent to production, not yet in production).
  if (order.printifyStatus === 'sending-to-production') step = 1;
  const note =
    order.status === 'awaiting_payment'
      ? "We're confirming your payment."
      : order.status === 'cancelled'
        ? 'This order was cancelled. Contact us if that is unexpected.'
        : order.status === 'needs_attention'
          ? "We're checking a detail on your order and will email you if we need anything."
          : undefined;
  return {
    orderNumber: order.orderNumber,
    placedAt: order.paidAt ?? order.createdAt,
    step,
    stepLabel: step === -1 ? 'Cancelled' : CUSTOMER_STEPS[step],
    ...(note ? { note } : {}),
    ...(order.changeWindowEndsAt ? { changeWindowEndsAt: order.changeWindowEndsAt } : {}),
    items: order.items.map((i) => ({
      label: `${PRODUCT.shortName} — ${i.variantLabel}`,
      quantity: i.quantity,
      line1: i.personalization.line1,
      line2: i.personalization.line2,
      ...(i.personalization.dateSpelledOut ? { dateSpelledOut: i.personalization.dateSpelledOut } : {}),
      font: i.personalization.fontLabel,
    })),
    totalCents: order.amountCents,
    ...(order.tracking?.number
      ? { tracking: { carrier: order.tracking.carrier, number: order.tracking.number, url: order.tracking.url } }
      : {}),
  };
}
