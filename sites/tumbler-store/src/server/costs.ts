// Margin model (server only — never shipped to the browser).
// Every cost here is an ESTIMATE until read live from the Printify dashboard and
// Stripe dashboard (plan §6). Used by tests and the launch checklist, not by checkout.

export const COSTS = {
  // UNVERIFIED — plan lists $18.91 (free plan); Phase 1 report listed $23.20. Read the live number.
  printifyProductCents: { '20oz-matte-black': 1891, '20oz-gunmetal': 1891, '30oz-matte-black': null as number | null },
  // ESTIMATE — replace with Printify's shipping cost for the chosen provider.
  shippingFirstItemCents: 800,
  // UNVERIFIED — Stripe US online card rate at build time; check the Stripe dashboard.
  stripePercent: 0.029,
  stripeFixedCents: 30,
  // Plan §6 floor rule: do not launch if contribution after real shipping is under $7.00.
  contributionFloorCents: 700,
  // Plan §6: budget 1 remake in 20 orders until real data exists.
  remakeRate: 1 / 20,
};

export function stripeFeeCents(chargeCents: number): number {
  return Math.round(chargeCents * COSTS.stripePercent + COSTS.stripeFixedCents);
}

/** Contribution per order = retail − product cost − shipping − Stripe fee. */
export function contributionCents(retailCents: number, productCostCents: number, shippingCents: number): number {
  return retailCents - productCostCents - shippingCents - stripeFeeCents(retailCents);
}

export function passesFloor(contribution: number): boolean {
  return contribution >= COSTS.contributionFloorCents;
}
