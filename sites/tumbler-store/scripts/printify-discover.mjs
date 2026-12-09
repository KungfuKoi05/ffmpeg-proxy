// READ-ONLY helper: finds the Printify IDs the store needs, so nothing is guessed.
// It never creates, changes or orders anything.
//
//   PRINTIFY_API_TOKEN=... node scripts/printify-discover.mjs                 # shops + engraved tumbler blueprints
//   PRINTIFY_API_TOKEN=... node scripts/printify-discover.mjs <blueprintId>   # providers for a blueprint
//   PRINTIFY_API_TOKEN=... node scripts/printify-discover.mjs <blueprintId> <providerId>  # variants, print area, shipping
//
// Copy the results into src/config/catalog.ts (blueprintId, printProviderId, variantId,
// position, ENGRAVE_AREA) and src/lib/delivery.ts, then set `verified: true` there.
const token = process.env.PRINTIFY_API_TOKEN;
if (!token) {
  console.error('Set PRINTIFY_API_TOKEN (never commit it).');
  process.exit(1);
}
const api = async (path) => {
  const res = await fetch(`https://api.printify.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'tumbler-store-discover/0.1' },
  });
  if (!res.ok) throw new Error(`${res.status} ${path}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
};
const [blueprintId, providerId] = process.argv.slice(2);

if (!blueprintId) {
  console.log('== Shops (PRINTIFY_SHOP_ID) ==');
  for (const s of await api('/v1/shops.json')) console.log(`  ${s.id}  ${s.title}  (${s.sales_channel})`);
  console.log('\n== Blueprints matching tumbler + engrav ==');
  const bps = await api('/v1/catalog/blueprints.json');
  for (const b of bps.filter((b) => /tumbler/i.test(b.title) && /engrav/i.test(`${b.title} ${b.description}`))) {
    console.log(`  ${b.id}  ${b.title}  — ${b.brand} ${b.model}`);
  }
  console.log('\nNext: node scripts/printify-discover.mjs <blueprintId>');
} else if (!providerId) {
  console.log(`== Print providers for blueprint ${blueprintId} ==`);
  for (const p of await api(`/v1/catalog/blueprints/${blueprintId}/print_providers.json`)) {
    console.log(`  ${p.id}  ${p.title}  ${p.location ? `(${p.location.country ?? ''} ${p.location.region ?? ''})` : ''}`);
  }
  console.log(`\nNext: node scripts/printify-discover.mjs ${blueprintId} <providerId>`);
} else {
  const v = await api(`/v1/catalog/blueprints/${blueprintId}/print_providers/${providerId}/variants.json`);
  console.log(`== Variants (variantId) for blueprint ${blueprintId}, provider ${providerId} ==`);
  for (const x of v.variants ?? []) {
    console.log(`  ${x.id}  ${x.title}  ${JSON.stringify(x.options)}`);
    for (const ph of x.placeholders ?? []) {
      const mmW = ((ph.width / 300) * 25.4).toFixed(1);
      const mmH = ((ph.height / 300) * 25.4).toFixed(1);
      console.log(`       print area "${ph.position}": ${ph.width} x ${ph.height} px  (≈ ${mmW} x ${mmH} mm at 300 dpi — confirm the provider's dpi)`);
    }
  }
  try {
    const ship = await api(`/v1/catalog/blueprints/${blueprintId}/print_providers/${providerId}/shipping.json`);
    console.log('\n== Shipping ==');
    console.log(JSON.stringify(ship, null, 2).slice(0, 3000));
  } catch (e) {
    console.log(`(shipping info unavailable: ${e.message})`);
  }
  console.log('\nProduct cost per variant is shown in the Printify dashboard when you create the product (not in this catalog endpoint).');
}
