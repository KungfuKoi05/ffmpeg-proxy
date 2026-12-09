import { describe, expect, test } from 'vitest';
import { findBlockedPhrase, normalizeText, validatePersonalization, BLOCKED_MESSAGE } from '../../src/lib/validation';
import { formatEngravedDate, parseIsoDate, spellOutDate } from '../../src/lib/dates';
import { layoutText } from '../../src/lib/layout';
import { LETTER_HEIGHT_MM } from '../../src/config/catalog';
import { validPersonalization } from './helpers';

describe('normalizeText', () => {
  test('trims and collapses spaces', () => {
    expect(normalizeText('  Jordan   Miller \t')).toBe('Jordan Miller');
  });
});

describe('plan §13 checklist rules', () => {
  test('rejects line 1 over 20 characters (reject, not truncate)', () => {
    const r = validatePersonalization(validPersonalization({ line1: 'A'.repeat(21), confirmLine1: 'A'.repeat(21) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.line1).toMatch(/limit is 20/);
  });

  test('rejects emoji', () => {
    const r = validatePersonalization(validPersonalization({ line1: 'Miller 🔥', confirmLine1: 'Miller 🔥' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.line1).toMatch(/only use letters/);
  });

  test('blocks "U.S. Army" with the licence message', () => {
    const r = validatePersonalization(validPersonalization({ line1: 'U.S. Army', confirmLine1: 'U.S. Army' }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.line1).toBe(BLOCKED_MESSAGE);
      expect(r.blocked?.phrase).toBeTruthy();
    }
  });

  test('rejects empty line 1', () => {
    const r = validatePersonalization(validPersonalization({ line1: '   ', confirmLine1: '' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.line1).toMatch(/required/);
  });

  test('rejects a mismatched re-type (case-sensitive)', () => {
    const r = validatePersonalization(validPersonalization({ confirmLine1: 'miller' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.confirmLine1).toBeTruthy();
  });

  test('[v2] "Navy Blue" accepted, "U.S. Navy" blocked', () => {
    expect(findBlockedPhrase('Navy Blue')).toBeNull();
    expect(findBlockedPhrase('Old Navy')).toBeNull();
    expect(findBlockedPhrase('U.S. Navy')).toBe('navy');
    expect(findBlockedPhrase('Navy Blue Navy')).toBe('navy');
    const ok = validatePersonalization(validPersonalization({ line2Type: 'custom', line2Text: 'Navy Blue' }));
    expect(ok.ok).toBe(true);
  });

  test('blocklist variants and whole-word matching', () => {
    expect(findBlockedPhrase('USMC 2010')).toBe('usmc');
    expect(findBlockedPhrase('Air-Force')).toBe('air force');
    expect(findBlockedPhrase('AirForce')).toBe('airforce');
    expect(findBlockedPhrase('Marine Biologist')).toBeNull();
    expect(findBlockedPhrase('Armstrong')).toBeNull();
    expect(findBlockedPhrase('Dickens')).toBeNull(); // whole words only
  });

  test('[v2] line 2 requires its own confirmation', () => {
    const r = validatePersonalization(validPersonalization({ confirmLine2: false }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.confirmLine2).toBeTruthy();
  });

  test('requires the spelling checkbox', () => {
    const r = validatePersonalization(validPersonalization({ confirmSpelling: undefined }));
    expect(r.ok).toBe(false);
  });

  test('rejects unknown font or layout', () => {
    expect(validatePersonalization(validPersonalization({ font: 'comic' })).ok).toBe(false);
    expect(validatePersonalization(validPersonalization({ layout: 'circle' })).ok).toBe(false);
  });
});

describe('[v2] dates', () => {
  test('03.04.2026 means March 4, 2026 (US month.day)', () => {
    const d = parseIsoDate('2026-03-04')!;
    expect(formatEngravedDate(d, 'MM.DD.YYYY')).toBe('03.04.2026');
    expect(spellOutDate(d)).toBe('March 4, 2026');
  });

  test('military format is the default', () => {
    const r = validatePersonalization(validPersonalization({ dateFormat: undefined, dateIso: '2026-12-12' }));
    expect(r.ok && r.value.line2).toBe('12 DEC 2026');
    expect(r.ok && r.value.dateSpelledOut).toBe('December 12, 2026');
  });

  test('server rejects impossible dates like 31 Feb', () => {
    expect(parseIsoDate('2026-02-31')).toBeNull();
    expect(parseIsoDate('2026-13-01')).toBeNull();
    expect(parseIsoDate('2028-02-29')).not.toBeNull(); // leap year
    const r = validatePersonalization(validPersonalization({ dateIso: '2026-02-31' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.dateIso).toMatch(/real calendar date/);
  });

  test('date text comes from the ISO date, never from a typed line 2', () => {
    const r = validatePersonalization(validPersonalization({ line2Text: 'U.S. Army' }));
    expect(r.ok && r.value.line2).toBe('04 MAR 2026');
  });
});

describe('[v2] minimum letter height', () => {
  test('text that would need to shrink below the minimum is rejected with a "fewer characters" message', () => {
    const long = 'ABCDEFGHIJKLMNOPQRST'; // 20 capitals
    const r = validatePersonalization(validPersonalization({ line1: long, confirmLine1: long }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.layoutFit).toMatch(/characters or fewer/);
  });

  test('accepted text is never below the minimum height', () => {
    for (const font of ['clean-sans', 'classic-serif', 'mono'] as const) {
      const fit = layoutText('Miller', '04 MAR 2026', font, 'stacked');
      expect(fit.ok).toBe(true);
      if (fit.ok) for (const l of fit.lines) expect(l.capHeightMm).toBeGreaterThanOrEqual(LETTER_HEIGHT_MM.min);
    }
  });

  test('single-line layout joins both lines and can be too wide', () => {
    const fit = layoutText('Jordan Miller', '47.11N 122.44W', 'clean-sans', 'single');
    expect(fit.ok).toBe(false);
    if (!fit.ok) expect(fit.message).toMatch(/two-line layout/);
  });
});
