// Product page: live preview, instant validation, confirmation summary, add to cart.
// Uses the same validation + layout code as the server; the server re-checks everything.
import {
  checkEngravedLine,
  findBlockedPhrase,
  LIMITS,
  normalizeText,
  resolveLine2,
  validatePersonalization,
  BLOCKED_MESSAGE,
  type FieldErrors,
  type PersonalizationInput,
} from '../lib/validation';
import { layoutText } from '../lib/layout';
import { ENGRAVING_FONTS, VARIANTS, type FontId, type LayoutId } from '../config/catalog';
import { estimateArrival, formatRange, todayIn } from '../lib/delivery';
import { SITE } from '../config/site';
import { MAX_TOTAL_QUANTITY } from '../lib/pricing';
import { readCart, roomLeft, writeCart } from './cart-store';

const form = document.getElementById('personalize') as HTMLFormElement;
const $ = <T extends Element = HTMLElement>(sel: string) => form.querySelector<T>(sel) ?? document.querySelector<T>(sel);
const val = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
const radio = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
const checked = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.checked === true;

// ---- Arrives by (calculated in the browser from today's date) ----
const today = todayIn(SITE.businessTimeZone);
const us = document.querySelector('[data-arrives-us]');
const apo = document.querySelector('[data-arrives-apo]');
if (us) us.textContent = formatRange(estimateArrival(today, 'us'));
if (apo) apo.textContent = formatRange(estimateArrival(today, 'apo'));

function readInput(): PersonalizationInput {
  return {
    line1: val('line1'),
    confirmLine1: val('confirmLine1'),
    line2Type: radio('line2Type') || 'none',
    line2Text: val('line2Text'),
    dateIso: val('dateIso'),
    dateFormat: val('dateFormat'),
    confirmLine2: checked('confirmLine2'),
    font: radio('font'),
    layout: radio('layout'),
    confirmSpelling: checked('confirmSpelling'),
    isGift: checked('isGift'),
    giftMessage: val('giftMessage'),
  };
}

function selectedVariantId(): string | null {
  const v = VARIANTS.find((x) => x.colour === radio('colour') && x.size === radio('size') && x.available);
  return v?.id ?? null;
}

function setError(key: string, msg: string | undefined) {
  const el = form.querySelector(`[data-error-for="${key}"]`);
  if (el) el.textContent = msg ?? '';
  const input = document.getElementById(key);
  if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

function showErrors(errors: FieldErrors) {
  for (const key of ['line1', 'line2Text', 'dateIso', 'confirmLine1', 'confirmLine2', 'confirmSpelling', 'layoutFit', 'giftMessage', 'font', 'layout']) {
    setError(key, (errors as Record<string, string | undefined>)[key]);
  }
}

// ---- Preview ----
const preview = document.getElementById('preview')!;
const areaY = Number(preview.dataset.areaY);
const textEls = [...preview.querySelectorAll<SVGTextElement>('text[data-line]')];
const scaleNote = preview.querySelector('[data-scale-note]')!;

function drawPreview(line1: string, line2: string, font: FontId, layout: LayoutId) {
  const family = ENGRAVING_FONTS.find((f) => f.id === font)?.cssFamily ?? 'Engrave Clean Sans';
  const fit = line1 ? layoutText(line1, line2, font, layout) : null;
  textEls.forEach((t) => {
    t.textContent = '';
    t.setAttribute('font-family', family);
  });
  if (!line1) {
    scaleNote.textContent = 'Dashed box = engraving area. Start typing to see your text.';
    return fit;
  }
  if (fit && fit.ok) {
    fit.lines.forEach((l, i) => {
      textEls[i].textContent = l.text;
      textEls[i].setAttribute('font-size', l.fontSizeMm.toFixed(2));
      textEls[i].setAttribute('y', (areaY + l.baselineMm).toFixed(2));
    });
    scaleNote.textContent = `Dashed box = engraving area. Letter height ≈ ${fit.lines.map((l) => `${l.capHeightMm.toFixed(1)} mm`).join(' / ')}.`;
  } else {
    // Show what they typed at a size that clearly overflows, alongside the error.
    textEls[0].textContent = layout === 'single' && line2 ? `${line1} · ${line2}` : line1;
    textEls[0].setAttribute('font-size', '8');
    textEls[0].setAttribute('y', String(areaY + 26));
    if (layout === 'stacked' && line2) {
      textEls[1].textContent = line2;
      textEls[1].setAttribute('font-size', '8');
      textEls[1].setAttribute('y', String(areaY + 40));
    }
    scaleNote.textContent = 'Too long to fit at a readable size — see the message under Layout.';
  }
  return fit;
}

// ---- Live update ----
let submitted = false;

function update() {
  const input = readInput();
  const line1 = normalizeText(input.line1);
  const l2 = resolveLine2(input);
  const type = l2.type;

  // Show/hide line-2 fields.
  (form.querySelector('[data-show-for="date"]') as HTMLElement).hidden = type !== 'date';
  (form.querySelector('[data-show-for="text"]') as HTMLElement).hidden = type !== 'coordinates' && type !== 'custom';
  (form.querySelector('[data-coords-hint]') as HTMLElement).hidden = type !== 'coordinates';
  (form.querySelector('[data-line2-label]') as HTMLElement).textContent = type === 'coordinates' ? 'Coordinates' : 'Line 2 text';
  const gift = form.querySelector<HTMLElement>('[data-gift]');
  if (gift) gift.hidden = !checked('isGift');

  // Counters.
  for (const name of ['line1', 'line2Text']) {
    const c = form.querySelector(`[data-count-for="${name}"]`);
    if (c) c.textContent = String([...val(name)].length);
  }

  // [v2] Spelled-out date under the field.
  const spelled = form.querySelector('[data-date-spelled]')!;
  spelled.textContent = type === 'date' && l2.spelled ? `Engraved as ${l2.text}  =  ${l2.spelled}` : '';

  // Instant character / length / blocklist feedback (no "required" nagging until submit).
  const instant: FieldErrors = {};
  if (line1) instant.line1 = checkEngravedLine(line1, LIMITS.line1Max, 'Line 1') ?? undefined;
  if ((type === 'coordinates' || type === 'custom') && l2.text) {
    instant.line2Text = checkEngravedLine(l2.text, LIMITS.line2Max, 'Line 2') ?? undefined;
  }
  if (type === 'date' && val('dateIso') && l2.error) instant.dateIso = l2.error;

  const font = (radio('font') || 'clean-sans') as FontId;
  const layout = (radio('layout') || 'stacked') as LayoutId;
  const canDraw = !instant.line1 && !instant.line2Text;
  const fit = canDraw ? drawPreview(line1, l2.text, font, layout) : drawPreview('', '', font, layout);
  if (fit && !fit.ok) instant.layoutFit = fit.message;

  // Confirmation summary.
  const fontLabel = ENGRAVING_FONTS.find((f) => f.id === font)?.label ?? '';
  const summary = form.querySelector('[data-summary-text]')!;
  summary.textContent = line1
    ? `"${line1}"${l2.text ? ` / "${l2.text}"${l2.spelled ? ` (= ${l2.spelled})` : ''}` : ''} · Font: ${fontLabel}. This is final once your change window closes.`
    : '—';
  (form.querySelector('[data-confirm-line2]') as HTMLElement).hidden = !l2.text;
  form.querySelector('[data-line2-echo]')!.textContent = l2.text ? `"${l2.text}"${l2.spelled ? ` (= ${l2.spelled})` : ''}` : '';

  if (submitted) {
    const full = validatePersonalization(input);
    showErrors(full.ok ? {} : full.errors);
  } else {
    showErrors(instant);
  }
}

form.addEventListener('input', update);
form.addEventListener('change', update);
document.getElementById('confirmLine1')?.addEventListener('paste', (e) => {
  e.preventDefault();
  setError('confirmLine1', 'Please type it rather than paste — that is what catches typos.');
});
document.fonts?.ready.then(update);
update();

// ---- Add to cart ----
form.addEventListener('submit', (e) => {
  e.preventDefault();
  submitted = true;
  const status = document.getElementById('form-status')!;
  status.textContent = '';
  const input = readInput();
  const result = validatePersonalization(input);
  if (!result.ok) {
    showErrors(result.errors);
    if (result.blocked || findBlockedPhrase(normalizeText(input.line1))) status.textContent = BLOCKED_MESSAGE;
    else status.textContent = 'Please fix the highlighted fields.';
    const first = form.querySelector('[aria-invalid="true"]') as HTMLElement | null;
    first?.focus();
    return;
  }
  const variantId = selectedVariantId();
  if (!variantId) {
    status.textContent = 'That colour and size combination is not available yet.';
    return;
  }
  const quantity = Number(val('quantity')) || 1;
  const cart = readCart();
  if (roomLeft(cart) < quantity) {
    status.textContent = `Your cart already has ${MAX_TOTAL_QUANTITY - roomLeft(cart)} — the limit is ${MAX_TOTAL_QUANTITY} per order for now.`;
    return;
  }
  cart.push({ id: crypto.randomUUID(), variantId, quantity, personalization: input, addedAt: new Date().toISOString() });
  writeCart(cart);
  window.location.href = '/cart';
});
