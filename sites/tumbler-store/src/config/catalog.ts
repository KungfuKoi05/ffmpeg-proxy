// Product + variant catalogue. Retail prices live in src/lib/pricing.ts.
// Printify IDs are NOT guesses: they stay null until read from your Printify account
// with `npm run printify:discover` (see README). Checkout refuses any variant that is
// not `available`, and the Stripe webhook refuses to build a Printify order for a
// variant whose IDs are still null (the paid order is kept and flagged instead).

export type FontId = 'clean-sans' | 'classic-serif' | 'mono';
export type LayoutId = 'stacked' | 'single';

export const ENGRAVING_FONTS: { id: FontId; label: string; cssFamily: string }[] = [
  { id: 'clean-sans', label: 'Clean Sans', cssFamily: 'Engrave Clean Sans' },
  { id: 'classic-serif', label: 'Classic Serif', cssFamily: 'Engrave Classic Serif' },
  { id: 'mono', label: 'Mono', cssFamily: 'Engrave Mono' },
];
// [v2] Legibility gate: any font that is hard to read at arm's length on the real
// sample gets removed from ENGRAVING_FONTS before launch.

export const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: 'stacked', label: 'Centered, two lines' },
  { id: 'single', label: 'Single line' },
];

export interface PrintifyIds {
  blueprintId: number | null;
  printProviderId: number | null;
  variantId: number | null;
  // Print-area name on the blueprint ("front" is the common one). UNVERIFIED.
  position: string;
}

export interface Variant {
  id: string;
  size: '20 oz' | '30 oz';
  colour: string;
  colourHex: string;
  available: boolean;
  note?: string;
  printify: PrintifyIds;
}

export const PRODUCT = {
  slug: 'tumbler-20oz',
  name: 'Engraved Insulated Tumbler',
  shortName: 'Engraved Tumbler',
  summary: 'Stainless, double-wall insulated, laser-engraved through a matte black coating.',
};

export const VARIANTS: Variant[] = [
  {
    id: '20oz-matte-black',
    size: '20 oz',
    colour: 'Matte Black',
    colourHex: '#141414',
    available: true,
    printify: { blueprintId: null, printProviderId: null, variantId: null, position: 'front' },
  },
  {
    id: '20oz-gunmetal',
    size: '20 oz',
    colour: 'Gunmetal',
    colourHex: '#2a2e33',
    available: false,
    note: 'UNVERIFIED — enable only after the chosen Printify provider confirms this colour.',
    printify: { blueprintId: null, printProviderId: null, variantId: null, position: 'front' },
  },
  {
    id: '30oz-matte-black',
    size: '30 oz',
    colour: 'Matte Black',
    colourHex: '#141414',
    available: false,
    note: 'UNVERIFIED — enable only if the same provider offers 30 oz and the cost supports $44.95.',
    printify: { blueprintId: null, printProviderId: null, variantId: null, position: 'front' },
  },
];

export function getVariant(id: string): Variant | undefined {
  return VARIANTS.find((v) => v.id === id);
}

// Engraving area on the tumbler. UNVERIFIED placeholder — replace with the print-area
// size Printify reports for the chosen blueprint/provider (printify:discover prints it),
// then confirm on the real sample. The fit check and the artwork file both use this.
export const ENGRAVE_AREA = {
  widthMm: 76, // ≈ 3 in — UNVERIFIED
  heightMm: 51, // ≈ 2 in — UNVERIFIED
  sideMarginMm: 3,
  dpi: 300,
  verified: false,
};

// [v2] Minimum letter height. Start at 6 mm, confirm on the sample (plan §5).
export const LETTER_HEIGHT_MM = {
  min: 6,
  line1Max: 10,
  line2Max: 7,
};
