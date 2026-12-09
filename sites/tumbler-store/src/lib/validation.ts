// Personalization validation — shared by the browser (instant feedback) and the
// server (authoritative). The server never trusts what the browser says passed.
import { ALLOWED_PHRASES, BLOCKED_PHRASES, PROFANITY } from './blocklist';
import {
  DEFAULT_DATE_FORMAT,
  formatEngravedDate,
  isDateFormat,
  parseIsoDate,
  spellOutDate,
  type DateFormatId,
} from './dates';
import { layoutText } from './layout';
import { ENGRAVING_FONTS, LAYOUTS, type FontId, type LayoutId } from '../config/catalog';

export const LIMITS = { line1Max: 20, line2Max: 24, giftMax: 200 } as const;

// Letters, numbers, spaces and . , - ' & / only (plan §5).
export const ALLOWED_CHARS_RE = /^[A-Za-z0-9 .,\-'&/]*$/;
export const BLOCKED_MESSAGE =
  "That text needs a license or can't be engraved — try a name, date, or coordinates.";

export type Line2Type = 'none' | 'date' | 'coordinates' | 'custom';
const LINE2_TYPES: Line2Type[] = ['none', 'date', 'coordinates', 'custom'];

export interface PersonalizationInput {
  line1?: unknown;
  confirmLine1?: unknown;
  line2Type?: unknown;
  line2Text?: unknown;
  dateIso?: unknown;
  dateFormat?: unknown;
  confirmLine2?: unknown;
  font?: unknown;
  layout?: unknown;
  confirmSpelling?: unknown;
  isGift?: unknown;
  giftMessage?: unknown;
}

/** The canonical, validated personalization. Stored with the order as the proof record. */
export interface Personalization {
  line1: string;
  line2: string;
  line2Type: Line2Type;
  dateIso?: string;
  dateFormat?: DateFormatId;
  dateSpelledOut?: string;
  font: FontId;
  fontLabel: string;
  layout: LayoutId;
  capHeightsMm: number[];
  isGift: boolean;
  giftMessage?: string;
}

export type FieldErrors = Partial<Record<keyof PersonalizationInput | 'layoutFit', string>>;

export type ValidationResult =
  | { ok: true; value: Personalization }
  | { ok: false; errors: FieldErrors; blocked?: { text: string; phrase: string } };

/** Trim and collapse runs of whitespace. Does not remove any other character. */
export function normalizeText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim();
}

function canonical(text: string): string {
  return (
    ' ' +
    text
      .toLowerCase()
      .replace(/[.'’]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim() +
    ' '
  );
}

/** Returns the blocked phrase found in `text`, or null. Allowlist is applied first. */
export function findBlockedPhrase(text: string): string | null {
  let c = canonical(text);
  for (const allowed of ALLOWED_PHRASES) {
    const a = canonical(allowed);
    while (c.includes(a)) c = c.replace(a, ' ');
  }
  for (const phrase of [...BLOCKED_PHRASES, ...PROFANITY]) {
    if (c.includes(canonical(phrase))) return phrase;
  }
  return null;
}

/** Character + length check for one engraved line. Returns an error message or null. */
export function checkEngravedLine(text: string, max: number, label: string): string | null {
  if (!ALLOWED_CHARS_RE.test(text)) {
    return `${label} can only use letters, numbers, spaces and . , - ' & / (no emoji or other symbols).`;
  }
  if ([...text].length > max) {
    return `${label} is ${[...text].length} characters — the limit is ${max}. Please shorten it.`;
  }
  if (findBlockedPhrase(text)) return BLOCKED_MESSAGE;
  return null;
}

/** Line 2 as it will be engraved, derived from the inputs (dates are always derived). */
export function resolveLine2(input: PersonalizationInput): {
  type: Line2Type;
  text: string;
  dateIso?: string;
  dateFormat?: DateFormatId;
  spelled?: string;
  error?: string;
} {
  const type = (LINE2_TYPES as unknown[]).includes(input.line2Type) ? (input.line2Type as Line2Type) : 'none';
  if (type === 'none') return { type, text: '' };
  if (type === 'date') {
    const d = parseIsoDate(input.dateIso);
    const format = isDateFormat(input.dateFormat) ? input.dateFormat : DEFAULT_DATE_FORMAT;
    if (!d) return { type, text: '', dateFormat: format, error: 'Please pick a real calendar date.' };
    return {
      type,
      text: formatEngravedDate(d, format),
      dateIso: `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`,
      dateFormat: format,
      spelled: spellOutDate(d),
    };
  }
  return { type, text: normalizeText(input.line2Text) };
}

export function validatePersonalization(input: PersonalizationInput): ValidationResult {
  const errors: FieldErrors = {};
  let blocked: { text: string; phrase: string } | undefined;

  const line1 = normalizeText(input.line1);
  if (!line1) {
    errors.line1 = 'Line 1 is required.';
  } else {
    const e = checkEngravedLine(line1, LIMITS.line1Max, 'Line 1');
    if (e) {
      errors.line1 = e;
      const p = findBlockedPhrase(line1);
      if (p) blocked = { text: line1, phrase: p };
    }
  }

  const l2 = resolveLine2(input);
  if (l2.error) {
    errors.dateIso = l2.error;
  } else if (l2.type !== 'none') {
    if (!l2.text) {
      errors.line2Text = 'Line 2 is empty — fill it in or choose "No second line".';
    } else {
      const e = checkEngravedLine(l2.text, LIMITS.line2Max, 'Line 2');
      if (e) {
        errors.line2Text = e;
        const p = findBlockedPhrase(l2.text);
        if (p) blocked = { text: l2.text, phrase: p };
      }
    }
  }

  const font = ENGRAVING_FONTS.find((f) => f.id === input.font);
  if (!font) errors.font = 'Please choose a font.';
  const layout = LAYOUTS.find((l) => l.id === input.layout);
  if (!layout) errors.layout = 'Please choose a layout.';

  // Typo defence: re-type line 1 exactly (case-sensitive).
  if (line1 && normalizeText(input.confirmLine1) !== line1) {
    errors.confirmLine1 = 'The re-typed text does not match Line 1 exactly (capitals count).';
  }
  if (l2.text && input.confirmLine2 !== true) {
    errors.confirmLine2 = 'Please confirm Line 2 is correct.';
  }
  if (input.confirmSpelling !== true) {
    errors.confirmSpelling = 'Please confirm the spelling is correct.';
  }

  const isGift = input.isGift === true;
  let giftMessage: string | undefined;
  if (isGift && typeof input.giftMessage === 'string' && input.giftMessage.trim()) {
    // Not engraved, so a wider character set is fine — but no control characters.
    giftMessage = input.giftMessage.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
    if ([...giftMessage].length > LIMITS.giftMax) {
      errors.giftMessage = `Gift note is limited to ${LIMITS.giftMax} characters.`;
    }
  }

  // [v2] Minimum letter height: reject instead of shrinking.
  let capHeightsMm: number[] = [];
  if (!errors.line1 && !errors.line2Text && !errors.dateIso && font && layout && line1) {
    const fit = layoutText(line1, l2.text, font.id, layout.id);
    if (!fit.ok) errors.layoutFit = fit.message;
    else capHeightsMm = fit.lines.map((l) => Math.round(l.capHeightMm * 10) / 10);
  }

  if (Object.keys(errors).length > 0 || !font || !layout) {
    return { ok: false, errors, blocked };
  }

  return {
    ok: true,
    value: {
      line1,
      line2: l2.text,
      line2Type: l2.type,
      ...(l2.type === 'date' ? { dateIso: l2.dateIso, dateFormat: l2.dateFormat, dateSpelledOut: l2.spelled } : {}),
      font: font.id,
      fontLabel: font.label,
      layout: layout.id,
      capHeightsMm,
      isGift,
      ...(giftMessage ? { giftMessage } : {}),
    },
  };
}
