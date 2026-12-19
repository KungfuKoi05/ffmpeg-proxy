// The five products, in launch order. Names and "who it's for" lines come
// from the execution pack. No prices, no promises, no claims: nothing here is
// for sale yet. Later prompts replace each product's page, not this list.

export type ProductStatus = "coming-soon";

export interface Product {
  slug: "pcs-reset" | "garden" | "paycheck" | "airfryer" | "puppy";
  name: string;
  audience: string;
  launchOrder: number;
  status: ProductStatus;
  /** localStorage key the product's phone app will use (from the pack). */
  storageKey: string;
}

export const products: readonly Product[] = [
  {
    slug: "pcs-reset",
    name: "PCS + Toddler Home Reset",
    audience: "For military families in small homes with kids under 5.",
    launchOrder: 1,
    status: "coming-soon",
    storageKey: "pcs-reset-v1",
  },
  {
    slug: "garden",
    name: "PNW Balcony & Patio Garden Calendar",
    audience: "For container gardeners in the Pacific Northwest (USDA Zones 8b–9a).",
    launchOrder: 2,
    status: "coming-soon",
    storageKey: "garden-v1",
  },
  {
    slug: "paycheck",
    name: "Junior Paycheck Tracker",
    audience: "For junior service members and young military families paid on the 1st and 15th.",
    launchOrder: 3,
    status: "coming-soon",
    storageKey: "paycheck-v1",
  },
  {
    slug: "airfryer",
    name: "High-Protein Air Fryer for Busy Dads",
    audience: "For busy parents who want high-protein dinners from the air fryer.",
    launchOrder: 4,
    status: "coming-soon",
    storageKey: "airfryer-v1",
  },
  {
    slug: "puppy",
    name: "New Puppy Organizer",
    audience: "For first-time puppy owners in their first 8 weeks at home.",
    launchOrder: 5,
    status: "coming-soon",
    storageKey: "puppy-v1",
  },
] as const;

export function getProduct(slug: Product["slug"]): Product {
  const product = products.find((p) => p.slug === slug);
  if (!product) throw new Error(`Unknown product: ${slug}`);
  return product;
}
