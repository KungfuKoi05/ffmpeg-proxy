# Engraved tumbler store (MVP)

A small store that takes a paid, personalized tumbler order and sends it to Printify as a **held** order. A person checks the proof before anything is made.

Stack: Astro (static pages) + Tailwind, Netlify Functions for all server code, Stripe Checkout (hosted), Printify REST API, and Netlify Blobs for order records.

> **Status: built and tested in a test harness. NOT live.** No accounts were created, no money was spent, and no real Stripe or Printify call has been made. The build environment could not reach Stripe, Printify or developers.printify.com. Everything marked **UNVERIFIED** in the code and on the site still has to be checked with your real accounts.

---

## What happens when someone orders

1. **Product page** (`/products/tumbler-20oz`): the customer types line 1, picks an optional line 2 (date picker, coordinates or custom text), a font and a layout. The preview updates as they type. Dates are always spelled out ("= March 4, 2026").
2. **Checks in the browser and on the server** (`src/lib/validation.ts`, the same code in both places): allowed characters only, length limits, a blocklist with an allowlist checked first, letters at least 6 mm tall, re-typing line 1, and confirming line 2. The server is the one that decides.
3. **Cart → `POST /api/checkout`**: the server prices everything from `src/lib/pricing.ts`, so a price sent by the browser is ignored. It saves the engraving as the proof record, then creates a Stripe Checkout Session (US addresses only, free shipping).
4. **Stripe webhook → `POST /api/webhooks/stripe`**: checks the signature, then works once per checkout session. A lock and saved state stop a repeated event from making a second Printify order. Then it:
   - creates the Printify order **on hold**. The code has no "send to production" call at all.
   - emails the customer a proof: the exact text, the spelled-out date, the font, a preview image, and the reply-by deadline (default 12 hours).
   - emails you that there is a proof to check, including anything that needs your attention.
5. **You** check the proof once the change window has closed, then approve the order in the Printify dashboard.
6. **Tracking**: Printify webhooks (`/api/webhooks/printify`) or the `/track` page itself re-read the order from Printify. The page shows: Received › Proof checked › In production › Shipped › Delivered. A customer needs both the order number and their email to see anything.

The engraving file: the text is turned into outlines and saved as a 300-DPI PNG (`src/server/artwork.ts`), using the same fonts and layout as the preview. It is served at an address with a secret token, and Printify downloads it from there. This is the plan's fallback route, because Printify's public API reference (as far as could be checked) has no personalization endpoints.

## Run it locally

```bash
cd sites/tumbler-store
npm install
npm test               # unit tests (validation, pricing, delivery dates, all handlers)
npm run test:e2e       # builds the site, then Playwright on phone + desktop with a fake Stripe page
npm run preview:full   # site + API on http://localhost:8888 (in-memory orders)
```

`preview:full` uses real Stripe test mode if `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` are set in your shell. To get webhooks on your laptop, run `stripe listen --forward-to localhost:8888/api/webhooks/stripe` (Stripe CLI). The `E2E_FAKES=1` mode, with its fake checkout page, exists only for the automated tests and is never deployed.

## Deploy to Netlify (test mode first)

1. Netlify → Add new site → Import from GitHub → this repo.
   **Base directory:** `sites/tumbler-store` (the plan wanted its own **private** repo, and this repo is public, so moving it is recommended). The build command and publish folder come from `netlify.toml`.
2. Site configuration → Environment variables: copy the names from `.env.example`. Use `sk_test_` keys only.
3. Stripe → Developers → Webhooks → add `https://<site>.netlify.app/api/webhooks/stripe` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `payment_intent.payment_failed`. Put the signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Netlify → Forms → enable form detection, and add an email notification to the business email for the `contact` and `bulk` forms.
5. Printify webhooks (optional, since `/track` works without them): create them with your token for the topics `order:updated`, `order:sent-to-production`, `order:shipment:created` and `order:shipment:delivered`. Point them at `https://<site>/api/webhooks/printify` with `secret` = `PRINTIFY_WEBHOOK_SECRET`. **UNVERIFIED:** the signature header format (assumed `X-Pfy-Signature: sha256=<hex HMAC>`). If the first real event gets a 401, check developers.printify.com.
6. Place a test order with the card `4242 4242 4242 4242`.

`npm run build` on Netlify also runs `check:secrets`, which fails the deploy if a key, a key's real value, or any server-only code shows up in the built site.

## Credentials and decisions still needed (nothing here was guessed)

| What | Where it goes | Why |
|---|---|---|
| Brand name (checked on USPTO, Etsy and Google) | `src/config/site.ts` → `brandName` | It currently says "BRAND NAME TBD" |
| Printify Personal Access Token + shop ID | `PRINTIFY_API_TOKEN`, `PRINTIFY_SHOP_ID` (Netlify only) | Creating held orders |
| Printify blueprint / provider / variant IDs, print-area size | `src/config/catalog.ts` | Run `PRINTIFY_API_TOKEN=… npm run printify:discover` (read-only) |
| Real provider production days, USPS days, APO days | `src/lib/delivery.ts`, then set `verified: true` | The "arrives by" dates are placeholders until this is done |
| Real product cost + shipping | `src/server/costs.ts`; re-price in `src/lib/pricing.ts` if contribution is under $7 | Plan §6 floor rule |
| Stripe test keys + webhook secret | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Checkout |
| Email sender | `EMAIL_PROVIDER=smtp` + a Gmail app password, or `resend` + a verified domain | The proof email. With `log`, nothing is sent |
| Change window 12 or 24 h; time zone | `src/config/site.ts` | Proof email deadline |
| Gift note yes/no | `giftNoteEnabled` in `src/config/site.ts` | Built, hidden until decided |
| Outside-employment approval | `LIVE_PAYMENTS_APPROVED=true` | Live keys are refused until this is set |
| Real sample photos | `public/images/` + the product page "Photos" card | No mockups as the hero |

**Live keys are blocked in code.** If `STRIPE_SECRET_KEY` starts with `sk_live_`, checkout refuses to start until all of these are true: `LIVE_PAYMENTS_APPROVED=true`, a real email provider is set, Printify is set up, and every variant has its Printify IDs.

## Known gaps, found during the build

- **The 20-character limit and the 6 mm minimum letter height conflict.** On the placeholder 3-inch engraving area, the longest line that fits is about **12–14 capital letters** (a 15-character name in capitals does not fit). The form tells the customer to use fewer characters, as the plan says. The real limit depends on Printify's actual print area.
- **Classic Serif:** in that font the digit "1" looks like a lowercase "l" ("47.11N" reads like "47.llN"). Check it on the sample, and consider dropping that font for coordinates.
- Printify endpoints were checked against the community SDK `printify-sdk-js@1.5.0`, not against developers.printify.com, which could not be reached. Re-check them before going live.
- Stripe's acceptance of APO/FPO/DPO state codes (AA/AE/AP) is untested here. The fake checkout in the tests uses an AE address, and our side handles it.
- The rate limiting is best-effort and only counts within one serverless instance.

## Plan §13 checklist — what was tested here

| Item | Status |
|---|---|
| Product page loads on mobile + desktop | ✅ e2e (Pixel 7 + desktop). Photos: ❌ waiting on the sample |
| Validation rejects >20 chars, emoji, "U.S. Army", empty line 1, mismatched re-type | ✅ unit + e2e |
| Preview says bright steel on matte black | ✅ e2e |
| Wrong price from the browser is ignored | ✅ unit + e2e |
| Stripe test card checkout | ⚠️ simulated with a signed webhook. A real Stripe test-mode run needs your keys |
| Webhook creates a HELD Printify order, never sent to production | ✅ unit + e2e (fake Printify) |
| Replayed Stripe session doesn't create a second order | ✅ unit |
| Tracking needs order number + email | ✅ unit + e2e |
| Contact + bulk forms deliver to email | ⚠️ Netlify Forms. Works only after deploy and the step 4 notification setup |
| No secrets in the built site | ✅ `check:secrets` (also checked that it catches a planted key) |
| APO address accepted, shipping quote doesn't crash | ✅ on our side. ⚠️ Stripe form untested |
| [v2] 3 fonts legible on the sample; letter height measured | ❌ needs the sample |
| [v2] "tone-on-tone" appears nowhere | ✅ e2e |
| [v2] 03.04.2026 shows "= March 4, 2026"; 31 Feb rejected by the server | ✅ unit + e2e |
| [v2] "Navy Blue" accepted, "U.S. Navy" blocked | ✅ unit + e2e |
| [v2] Too-long text rejected, not shrunk | ✅ unit + e2e |
| [v2] Arrives-by shown for US + APO | ✅ e2e (values UNVERIFIED) |
| [v2] Proof email has exact text, spelled-out date, font, deadline | ✅ unit + e2e |
| [v2] Remake promise on home + product page | ✅ e2e |
| [v2] Packing slip / gift copy matches reality | ❌ needs the sample |

## Files

```
src/config/      site.ts (brand, email, change window), catalog.ts (variants, Printify IDs, engraving area)
src/lib/         shared browser + server: validation, blocklist, dates, layout (fit), pricing, delivery
src/server/      server only: env, kv (Netlify Blobs), printify, email, emails, artwork, costs, orders, handlers/
netlify/functions/  thin wrappers: checkout, webhooks-stripe, webhooks-printify, track-order, order-status, artwork
src/pages/       index, shop, products/tumbler-20oz, cart, checkout/success|cancelled, track, faq,
                 shipping-returns, contact, bulk, privacy, terms, thanks, 404
scripts/         prepare-fonts.mjs, check-secrets.mjs, printify-discover.mjs, local-server.ts
tests/           unit/ (vitest), e2e/ (Playwright)
```

Order storage is **Netlify Blobs**, not the Supabase table the plan suggested. It needs no extra account or secret, and the `KV` interface in `src/server/kv.ts` is small, so Supabase can be swapped in later.
