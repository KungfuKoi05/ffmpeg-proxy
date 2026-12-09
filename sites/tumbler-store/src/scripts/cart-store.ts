// Cart lives in localStorage (cart only — orders are never stored in the browser).
// It holds what the customer typed; the server re-validates and re-prices everything.
import type { PersonalizationInput } from '../lib/validation';
import { MAX_TOTAL_QUANTITY } from '../lib/pricing';

export interface CartItem {
  id: string;
  variantId: string;
  quantity: number;
  personalization: PersonalizationInput;
  addedAt: string;
}

const KEY = 'tumbler-cart-v1';

export function readCart(): CartItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function writeCart(items: CartItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  for (const el of document.querySelectorAll('[data-cart-count]')) el.textContent = String(cartCount(items));
}

export function cartCount(items: CartItem[] = readCart()): number {
  return items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
}

export function roomLeft(items: CartItem[] = readCart()): number {
  return Math.max(0, MAX_TOTAL_QUANTITY - cartCount(items));
}

export function clearCart() {
  writeCart([]);
}
