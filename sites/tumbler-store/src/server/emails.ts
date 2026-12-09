// Email content. Plain, specific, and it shows exactly what will be engraved.
import { SITE } from '../config/site';
import { formatUsd } from '../lib/pricing';
import { artworkUrl, type OrderRecord } from './orders';
import type { EmailMessage } from './email';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function formatDeadline(iso: string, timeZone: string = SITE.businessTimeZone): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

function engravingLines(order: OrderRecord) {
  return order.items.map((item, i) => {
    const p = item.personalization;
    const line2 = p.line2 ? ` / ${p.line2}${p.dateSpelledOut ? ` (= ${p.dateSpelledOut})` : ''}` : '';
    return {
      text: `${item.quantity} × ${item.variantLabel} — "${p.line1}"${line2} — Font: ${p.fontLabel}, ${p.layout === 'stacked' ? 'two lines' : 'single line'}`,
      item,
      index: i,
    };
  });
}

export function proofEmail(order: OrderRecord, siteUrl: string): EmailMessage {
  const deadline = order.changeWindowEndsAt ? formatDeadline(order.changeWindowEndsAt) : 'soon';
  const lines = engravingLines(order);
  const text = [
    `Thanks for your order ${order.orderNumber}.`,
    '',
    'Please check your engraving. We will engrave exactly:',
    ...lines.map((l) => `  ${l.text}`),
    '',
    'Colour: the laser burns through the matte black coating, so your text shows as bright steel on matte black.',
    '',
    `Reply to this email by ${deadline} if anything needs changing. After that, it goes to engraving.`,
    '',
    'What happens next: we check your proof by hand, then it is engraved and shipped. You will get tracking when it ships.',
    `Track your order: ${siteUrl}/track (order ${order.orderNumber} + this email address)`,
    '',
    SITE.remakePromise,
    `— ${SITE.brandName}`,
  ].join('\n');

  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;max-width:560px;margin:0 auto;padding:16px">
<p>Thanks for your order <strong>${esc(order.orderNumber)}</strong>.</p>
<p><strong>Please check your engraving.</strong> We will engrave exactly:</p>
${lines
  .map(
    (l) => `<div style="border:1px solid #ddd;border-radius:8px;padding:12px;margin:8px 0">
<div style="font-size:18px;font-weight:600">“${esc(l.item.personalization.line1)}”${
      l.item.personalization.line2 ? `<br>“${esc(l.item.personalization.line2)}”` : ''
    }</div>
${l.item.personalization.dateSpelledOut ? `<div style="color:#555">= ${esc(l.item.personalization.dateSpelledOut)}</div>` : ''}
<div style="color:#555;font-size:14px">${l.item.quantity} × ${esc(l.item.variantLabel)} · Font: ${esc(l.item.personalization.fontLabel)}</div>
<img src="${esc(artworkUrl(siteUrl, order, l.index, 'proof'))}" alt="Preview of your engraving" width="360" style="margin-top:8px;max-width:100%;border-radius:6px">
<div style="color:#777;font-size:12px">Preview — bright steel on matte black. Not full colour.</div>
</div>`,
  )
  .join('')}
<p style="background:#fff7e0;border:1px solid #f0d58c;border-radius:8px;padding:12px"><strong>Reply to this email by ${esc(deadline)}</strong> if anything needs changing. After that, it goes to engraving.</p>
<p>Next: we check your proof by hand, then it is engraved and shipped. You will get tracking when it ships.<br>
<a href="${esc(siteUrl)}/track">Track your order</a> with order number ${esc(order.orderNumber)} and this email address.</p>
<p>${esc(SITE.remakePromise)}</p>
<p>— ${esc(SITE.brandName)}</p>
</body></html>`;

  return {
    to: order.email,
    subject: `Check your engraving — order ${order.orderNumber}`,
    text,
    html,
    replyTo: SITE.contactEmail,
  };
}

export function ownerNewOrderEmail(order: OrderRecord, ownerEmail: string): EmailMessage {
  const deadline = order.changeWindowEndsAt ? formatDeadline(order.changeWindowEndsAt) : 'unknown';
  const text = [
    `New order ${order.orderNumber} — ${formatUsd(order.amountCents)}${order.livemode ? '' : ' (TEST MODE)'}`,
    '',
    ...engravingLines(order).map((l) => `  ${l.text}`),
    ...order.items.filter((i) => i.personalization.giftMessage).map((i) => `  Gift note: ${i.personalization.giftMessage}`),
    '',
    `Change window ends: ${deadline}. Do NOT send to production before then.`,
    `Printify order: ${order.printifyOrderId ?? 'not created yet'}${order.attention ? ` — ATTENTION: ${order.attention}` : ''}`,
    '',
    'Proof rule: check the text above against the order record, then approve in the Printify dashboard.',
  ].join('\n');
  return {
    to: ownerEmail,
    subject: `${order.livemode ? '' : '[TEST] '}New order ${order.orderNumber} — proof check needed`,
    text,
    html: `<pre style="font-family:ui-monospace,Menlo,monospace;white-space:pre-wrap">${esc(text)}</pre>`,
  };
}
