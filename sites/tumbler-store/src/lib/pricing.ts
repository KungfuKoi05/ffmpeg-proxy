// Retail price list. The server recalculates every total from this file — the
// browser never sends a price, and any price it might send is ignored.
// Provider costs are NOT here (they are server-only, see src/server/costs.ts).
import { getVariant } from '../config/catalog';

export const CURRENCY = 'usd';

// Cents. Re-check after the Printify provider + shipping cost is confirmed live (plan §6).
export const RETAIL_CENTS: Record<string, number> = {
  '20oz-matte-black': 3995,
  '20oz-gunmetal': 3995,
  '30oz-matte-black': 4495,
};

export const MAX_TOTAL_QUANTITY = 2;
// Free US shipping is included in the retail price.
export const SHIPPING_CENTS = 0;

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export interface PricedLine {
  variantId: string;
  quantity: number;
  unitCents: number;
  lineCents: number;
}

export type PriceResult =
  | { ok: true; lines: PricedLine[]; subtotalCents: number; shippingCents: number; totalCents: number }
  | { ok: false; error: string };

export function priceCart(items: { variantId: unknown; quantity: unknown }[]): PriceResult {
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: 'Your cart is empty.' };
  const lines: PricedLine[] = [];
  let totalQty = 0;
  for (const item of items) {
    const variant = typeof item.variantId === 'string' ? getVariant(item.variantId) : undefined;
    if (!variant || !variant.available) return { ok: false, error: 'That option is not available.' };
    const unit = RETAIL_CENTS[variant.id];
    if (!unit) return { ok: false, error: 'That option is not available.' };
    const q = item.quantity;
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 1 || q > MAX_TOTAL_QUANTITY) {
      return { ok: false, error: `Quantity must be between 1 and ${MAX_TOTAL_QUANTITY}.` };
    }
    totalQty += q;
    lines.push({ variantId: variant.id, quantity: q, unitCents: unit, lineCents: unit * q });
  }
  if (totalQty > MAX_TOTAL_QUANTITY) {
    return { ok: false, error: `You can order up to ${MAX_TOTAL_QUANTITY} tumblers per order for now.` };
  }
  const subtotalCents = lines.reduce((s, l) => s + l.lineCents, 0);
  return { ok: true, lines, subtotalCents, shippingCents: SHIPPING_CENTS, totalCents: subtotalCents + SHIPPING_CENTS };
}
