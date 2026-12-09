import { expect, test, type Page } from '@playwright/test';

async function fillValidEngraving(page: Page, line1 = 'Miller') {
  await page.goto('/products/tumbler-20oz');
  await page.getByLabel('Line 1 — name or text').fill(line1);
  await page.locator('input[name="line2Type"][value="date"]').check();
  await page.locator('#dateIso').fill('2026-03-04');
  await page.locator('#dateFormat').selectOption('MM.DD.YYYY');
  await page.getByLabel('Type Line 1 again, exactly').fill(line1);
  await page.locator('#confirmLine2').check();
  await page.locator('#confirmSpelling').check();
}

test('pages load with honest labels: test banner, remake promise, arrives-by, no "tone-on-tone"', async ({ page }) => {
  for (const path of ['/', '/shop', '/products/tumbler-20oz', '/faq', '/shipping-returns', '/cart', '/track', '/contact', '/bulk', '/privacy', '/terms']) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.getByTestId('test-banner')).toBeVisible();
    expect((await page.content()).toLowerCase()).not.toContain('tone-on-tone');
  }
  await page.goto('/');
  await expect(page.getByText('If we make a mistake, we remake it free.').first()).toBeVisible();
  await page.goto('/products/tumbler-20oz');
  await expect(page.getByTestId('price')).toHaveText('$39.95');
  await expect(page.getByText('If we make a mistake, we remake it free.')).toBeVisible();
  await expect(page.locator('[data-arrives-us]')).toHaveText(/^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/);
  await expect(page.locator('[data-arrives-apo]')).toHaveText(/^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/);
  await expect(page.getByText('bright steel on matte black').first()).toBeVisible();
  await expect(page.getByText('UNVERIFIED').first()).toBeVisible();
});

test('personalization form: blocks, limits, date safety, allowlist, fit, re-type', async ({ page }) => {
  await page.goto('/products/tumbler-20oz');
  const line1 = page.getByLabel('Line 1 — name or text');
  const err1 = page.locator('[data-error-for="line1"]');

  await line1.fill('U.S. Army');
  await expect(err1).toContainText('needs a license');
  await line1.fill('Miller 🔥');
  await expect(err1).toContainText('only use letters');
  await line1.fill('ABCDEFGHIJKLMNOPQRST');
  await expect(err1).toHaveText('');
  await expect(page.locator('[data-error-for="layoutFit"]')).toContainText('characters or fewer');

  await line1.fill('Miller');
  await expect(page.locator('[data-error-for="layoutFit"]')).toHaveText('');
  await expect(page.locator('#preview text[data-line="0"]')).toHaveText('Miller');
  await expect(page.locator('[data-scale-note]')).toContainText('Letter height ≈');

  await page.locator('input[name="line2Type"][value="date"]').check();
  await page.locator('#dateIso').fill('2026-03-04');
  await page.locator('#dateFormat').selectOption('MM.DD.YYYY');
  await expect(page.locator('[data-date-spelled]')).toContainText('03.04.2026');
  await expect(page.locator('[data-date-spelled]')).toContainText('= March 4, 2026');
  await expect(page.locator('[data-summary-text]')).toContainText('"Miller" / "03.04.2026" (= March 4, 2026)');

  await page.locator('input[name="line2Type"][value="custom"]').check();
  await page.locator('#line2Text').fill('Navy Blue');
  await expect(page.locator('[data-error-for="line2Text"]')).toHaveText('');
  await page.locator('#line2Text').fill('U.S. Navy');
  await expect(page.locator('[data-error-for="line2Text"]')).toContainText('needs a license');

  await page.locator('input[name="line2Type"][value="none"]').check();
  await page.getByLabel('Type Line 1 again, exactly').fill('miller');
  await page.locator('#confirmSpelling').check();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('[data-error-for="confirmLine1"]')).toContainText('does not match');
  await expect(page).toHaveURL(/tumbler-20oz/);
});

test('full order: personalize → cart → checkout → pay → held Printify order → proof email → success → tracking', async ({ page, request }) => {
  await fillValidEngraving(page);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page).toHaveURL(/\/cart/);
  await expect(page.getByTestId('cart-item')).toContainText('"Miller" / "03.04.2026" (= March 4, 2026)');
  await expect(page.locator('#cart-total')).toHaveText('$39.95');

  await page.getByRole('button', { name: 'Checkout securely' }).click();
  await expect(page).toHaveURL(/__fake-stripe\//);
  await expect(page.getByRole('heading', { name: 'Pay $39.95' })).toBeVisible();
  await page.locator('#fake-pay').click();

  await expect(page).toHaveURL(/\/checkout\/success\?session_id=cs_test_/);
  await expect(page.getByText('Payment received.')).toBeVisible();
  const orderNumber = (await page.locator('[data-order-number]').textContent())!.trim();
  expect(orderNumber).toMatch(/^[A-Z0-9]{7}$/);
  await expect(page.locator('#order-items')).toContainText('"Miller" / "03.04.2026" (= March 4, 2026)');
  await expect(page.locator('[data-cart-count]').first()).toHaveText('0');

  // Server state: held Printify order, never sent to production; proof email with change window.
  const state = await (await request.get('/__e2e/state')).json();
  const create = state.printifyCalls.find((c: { path: string; body: { label: string } }) => c.path === '/orders.json' && c.body.label === orderNumber);
  expect(create.body.send_shipping_notification).toBe(false);
  expect(create.body.address_to).toMatchObject({ region: 'AE', zip: '09012', country: 'US' }); // APO address accepted
  expect(state.printifyCalls.some((c: { path: string }) => c.path.includes('send_to_production'))).toBe(false);
  const order = state.kv[`orders/${orderNumber}`];
  expect(order.status).toBe('awaiting_proof_review');
  expect(order.changeWindowEndsAt).toBeTruthy();
  const proof = state.sent.find((m: { to: string; subject: string }) => m.to === 'buyer@example.com' && m.subject.includes(orderNumber));
  expect(proof.text).toContain('"Miller" / 03.04.2026 (= March 4, 2026)');
  expect(proof.text).toMatch(/Reply to this email by /);

  // The artwork file Printify downloads is a real PNG.
  const artworkSrc: string = create.body.line_items[0].print_areas.front[0].src;
  const png = await request.get(artworkSrc.replace(/^http:\/\/localhost:\d+/, ''));
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type']).toBe('image/png');

  // Tracking: wrong email shows nothing; right email shows status.
  await page.goto('/track');
  await page.getByLabel('Order number').fill(orderNumber);
  await page.getByLabel('Email').fill('wrong@example.com');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.locator('#track-error')).toContainText('No order found');
  await expect(page.locator('#track-result')).toBeHidden();

  await page.getByLabel('Email').fill('buyer@example.com');
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.locator('#track-result')).toBeVisible();
  await expect(page.locator('[data-step-label]')).toHaveText('Received');

  // Printify ships it → webhook → tracking page shows the USPS link.
  const printifyId = order.printifyOrderId;
  await request.post('/__e2e/printify', {
    data: { id: printifyId, status: 'fulfilled', shipments: [{ carrier: 'usps', number: '9400111111111111111111', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111111111111111111' }] },
  });
  const crypto = await import('node:crypto');
  const payload = JSON.stringify({ type: 'order:shipment:created', resource: { id: printifyId, type: 'order' } });
  const sig = 'sha256=' + crypto.createHmac('sha256', 'local').update(payload).digest('hex');
  const hook = await request.post('/api/webhooks/printify', { data: payload, headers: { 'x-pfy-signature': sig, 'content-type': 'application/json' } });
  expect(hook.status()).toBe(200);
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.locator('[data-step-label]')).toHaveText('Shipped');
  await expect(page.locator('[data-tracking-link]')).toHaveText('USPS 9400111111111111111111');
});

test('a tampered browser price is ignored: the server charges its own price', async ({ request }) => {
  const res = await request.post('/api/checkout', {
    data: {
      items: [
        {
          variantId: '20oz-matte-black',
          quantity: 1,
          unit_amount: 1,
          price: 0.01,
          personalization: {
            line1: 'Miller', confirmLine1: 'Miller', line2Type: 'none', font: 'mono', layout: 'stacked', confirmSpelling: true,
          },
        },
      ],
      total: 1,
    },
  });
  expect(res.status()).toBe(200);
  const { url } = await res.json();
  const page = await request.get(new URL(url).pathname);
  expect(await page.text()).toContain('Pay $39.95');

  const blocked = await request.post('/api/checkout', {
    data: { items: [{ variantId: '20oz-matte-black', quantity: 1, personalization: { line1: 'USMC', confirmLine1: 'USMC', line2Type: 'none', font: 'mono', layout: 'stacked', confirmSpelling: true } }] },
  });
  expect(blocked.status()).toBe(400);
});
