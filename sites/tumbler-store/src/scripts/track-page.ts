const form = document.getElementById('track-form') as HTMLFormElement;
const err = document.getElementById('track-error')!;
const result = document.getElementById('track-result')!;

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  result.hidden = true;
  const order = (form.elements.namedItem('order') as HTMLInputElement).value.trim();
  const email = (form.elements.namedItem('email') as HTMLInputElement).value.trim();
  if (!order || !email) {
    err.textContent = 'Enter both your order number and email.';
    return;
  }
  try {
    const res = await fetch('/api/track', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order, email }),
    });
    const body = await res.json();
    if (!res.ok) {
      err.textContent = body.error ?? 'Lookup failed.';
      return;
    }
    const o = body.order;
    result.querySelector('[data-order]')!.textContent = o.orderNumber;
    result.querySelector('[data-step-label]')!.textContent = o.stepLabel;
    const note = result.querySelector<HTMLElement>('[data-note]')!;
    note.hidden = !o.note;
    note.textContent = o.note ?? '';
    result.querySelectorAll('[data-steps] li').forEach((li, i) => {
      const done = o.step >= 0 && i <= o.step;
      li.querySelector('[data-bar]')!.className = `w-full h-1.5 rounded ${done ? 'bg-steel-bright' : 'bg-gunmetal'}`;
      li.querySelector('[data-label]')!.className = done ? 'text-white' : 'text-[#9aa0a6]';
    });
    const tr = result.querySelector<HTMLElement>('[data-tracking]')!;
    tr.hidden = !o.tracking?.number;
    if (o.tracking?.number) {
      const a = result.querySelector<HTMLAnchorElement>('[data-tracking-link]')!;
      a.textContent = `${(o.tracking.carrier ?? '').toUpperCase()} ${o.tracking.number}`.trim();
      a.href = o.tracking.url || `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(o.tracking.number)}`;
    }
    const ul = result.querySelector('[data-items]')!;
    ul.replaceChildren(
      ...o.items.map((i: { quantity: number; label: string; line1: string; line2: string; dateSpelledOut?: string }) => {
        const li = document.createElement('li');
        li.textContent = `${i.quantity} × ${i.label}: "${i.line1}"${i.line2 ? ` / "${i.line2}"` : ''}${i.dateSpelledOut ? ` (= ${i.dateSpelledOut})` : ''}`;
        return li;
      }),
    );
    result.hidden = false;
  } catch {
    err.textContent = 'Could not reach the server. Try again in a moment.';
  }
});
