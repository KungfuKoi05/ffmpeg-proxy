import { describe, expect, test } from 'vitest';
import { priceCart } from '../../src/lib/pricing';
import { addBusinessDays, estimateArrival, federalHolidays, isBusinessDay, todayIn } from '../../src/lib/delivery';
import { contributionCents, passesFloor, stripeFeeCents } from '../../src/server/costs';

describe('server price list', () => {
  test('prices from the server list, free US shipping', () => {
    const r = priceCart([{ variantId: '20oz-matte-black', quantity: 2 }]);
    expect(r).toMatchObject({ ok: true, subtotalCents: 7990, shippingCents: 0, totalCents: 7990 });
  });
  test('refuses unavailable variants and bad quantities', () => {
    expect(priceCart([{ variantId: '30oz-matte-black', quantity: 1 }]).ok).toBe(false);
    expect(priceCart([{ variantId: 'nope', quantity: 1 }]).ok).toBe(false);
    expect(priceCart([{ variantId: '20oz-matte-black', quantity: 3 }]).ok).toBe(false);
    expect(priceCart([{ variantId: '20oz-matte-black', quantity: 1.5 }]).ok).toBe(false);
    expect(priceCart([{ variantId: '20oz-matte-black', quantity: '1' }]).ok).toBe(false);
    expect(
      priceCart([
        { variantId: '20oz-matte-black', quantity: 2 },
        { variantId: '20oz-matte-black', quantity: 1 },
      ]).ok,
    ).toBe(false);
  });
});

describe('margin (plan §6 worked examples)', () => {
  test('Stripe fee on $39.95 ≈ $1.46', () => {
    expect(stripeFeeCents(3995)).toBe(146);
  });
  test('$18.91 cost + $8 shipping → ≈ $11.58; $23.20 → ≈ $7.29', () => {
    expect(contributionCents(3995, 1891, 800)).toBe(1158);
    expect(contributionCents(3995, 2320, 800)).toBe(729);
    expect(passesFloor(729)).toBe(true);
    expect(passesFloor(contributionCents(3995, 2400, 900))).toBe(false);
  });
});

describe('[v2] arrives-by calculator', () => {
  test('federal holidays by rule', () => {
    const h2026 = federalHolidays(2026);
    expect(h2026.has('2026-11-26')).toBe(true); // Thanksgiving
    expect(h2026.has('2026-12-25')).toBe(true);
    expect(h2026.has('2026-7-3')).toBe(true); // July 4 2026 is a Saturday → observed Fri 3rd
    expect(isBusinessDay({ y: 2026, m: 12, d: 25 })).toBe(false);
    expect(isBusinessDay({ y: 2026, m: 12, d: 12 })).toBe(false); // Saturday
  });
  test('skips weekends and holidays', () => {
    // Wed Dec 23 2026 + 2 business days → Thu 24, (Fri 25 holiday, weekend) Mon 28
    expect(addBusinessDays({ y: 2026, m: 12, d: 23 }, 2)).toEqual({ y: 2026, m: 12, d: 28 });
  });
  test('US and APO ranges use the configured (UNVERIFIED) day counts', () => {
    const start = { y: 2026, m: 12, d: 9 };
    const us = estimateArrival(start, 'us');
    const apo = estimateArrival(start, 'apo');
    expect(us.verified).toBe(false);
    expect(addBusinessDays(start, 1 + 2 + 2)).toEqual(us.earliest);
    expect(addBusinessDays(start, 1 + 7 + 5)).toEqual(us.latest);
    expect(addBusinessDays(start, 1 + 7 + 30)).toEqual(apo.latest);
  });
  test('today in the business time zone', () => {
    expect(todayIn('America/Los_Angeles', new Date('2026-12-10T03:00:00Z'))).toEqual({ y: 2026, m: 12, d: 9 });
  });
});
