// [v2] Text sizing on the tumbler. Shared by the live preview (browser), the server
// fit check and the engraving artwork renderer, so all three agree.
//
// Rule from the plan: scale text down to fit, but never below the minimum letter
// height. If it still does not fit, reject and ask for fewer characters — never
// shrink below the minimum, never truncate.
import metrics from './font-metrics.json';
import { ENGRAVE_AREA, LETTER_HEIGHT_MM, type FontId, type LayoutId } from '../config/catalog';

export const SINGLE_LINE_SEPARATOR = ' · ';

interface FontMetrics {
  label: string;
  unitsPerEm: number;
  capHeight: number;
  ascender: number;
  descender: number;
  advances: Record<string, number>;
}

const FONT_METRICS = metrics as Record<FontId, FontMetrics>;

export function getFontMetrics(font: FontId): FontMetrics {
  return FONT_METRICS[font];
}

/** Text width in font units, without kerning (kerning only makes it narrower, so this is the safe side). */
export function textWidthUnits(text: string, font: FontId): number {
  const m = FONT_METRICS[font];
  let w = 0;
  for (const ch of text) w += m.advances[ch] ?? m.unitsPerEm * 0.6;
  return w;
}

export interface LaidOutLine {
  key: 'line1' | 'line2' | 'single';
  text: string;
  capHeightMm: number;
  fontSizeMm: number;
  widthMm: number;
  /** Baseline position from the top of the engraving area. */
  baselineMm: number;
}

export type LayoutResult =
  | { ok: true; lines: LaidOutLine[]; area: typeof ENGRAVE_AREA }
  | { ok: false; line: 'line1' | 'line2' | 'single'; maxChars: number; message: string };

const usableWidthMm = () => ENGRAVE_AREA.widthMm - 2 * ENGRAVE_AREA.sideMarginMm;

/** Largest cap height (mm) at which `text` fits the usable width. */
export function maxCapHeightForWidth(text: string, font: FontId): number {
  const m = FONT_METRICS[font];
  const w = textWidthUnits(text, font);
  if (w === 0) return Infinity;
  return (usableWidthMm() * m.capHeight) / w;
}

function suggestMaxChars(text: string, font: FontId): number {
  const capFit = maxCapHeightForWidth(text, font);
  const ratio = capFit / LETTER_HEIGHT_MM.min;
  return Math.max(1, Math.floor([...text].length * ratio));
}

function sizeLine(
  key: LaidOutLine['key'],
  text: string,
  font: FontId,
  maxCap: number,
): Omit<LaidOutLine, 'baselineMm'> | { tooWide: true } {
  const m = FONT_METRICS[font];
  const cap = Math.min(maxCap, maxCapHeightForWidth(text, font));
  if (cap + 1e-9 < LETTER_HEIGHT_MM.min) return { tooWide: true };
  const fontSizeMm = (cap * m.unitsPerEm) / m.capHeight;
  const widthMm = (textWidthUnits(text, font) * fontSizeMm) / m.unitsPerEm;
  return { key, text, capHeightMm: cap, fontSizeMm, widthMm };
}

const LINE_NAMES = { line1: 'Line 1', line2: 'Line 2', single: 'Your text' } as const;

function tooWide(key: LaidOutLine['key'], text: string, font: FontId): LayoutResult {
  const maxChars = suggestMaxChars(text, font);
  return {
    ok: false,
    line: key,
    maxChars,
    message: `${LINE_NAMES[key]} is too long to engrave at a readable size (letters at least ${LETTER_HEIGHT_MM.min} mm tall). Use about ${maxChars} characters or fewer${key === 'single' ? ', or switch to the two-line layout' : ''}.`,
  };
}

export function layoutText(line1: string, line2: string, font: FontId, layout: LayoutId): LayoutResult {
  const m = FONT_METRICS[font];
  const area = ENGRAVE_AREA;

  if (layout === 'single' || !line2) {
    const key = layout === 'single' && line2 ? 'single' : 'line1';
    const text = line2 && layout === 'single' ? `${line1}${SINGLE_LINE_SEPARATOR}${line2}` : line1;
    const sized = sizeLine(key, text, font, LETTER_HEIGHT_MM.line1Max);
    if ('tooWide' in sized) return tooWide(key, text, font);
    const baselineMm = (area.heightMm + sized.capHeightMm) / 2;
    return { ok: true, area, lines: [{ ...sized, baselineMm }] };
  }

  const l1 = sizeLine('line1', line1, font, LETTER_HEIGHT_MM.line1Max);
  if ('tooWide' in l1) return tooWide('line1', line1, font);
  const l2 = sizeLine('line2', line2, font, Math.min(LETTER_HEIGHT_MM.line2Max, l1.capHeightMm));
  if ('tooWide' in l2) return tooWide('line2', line2, font);

  // Gap between line 1's baseline and line 2's cap top: room for descenders plus air.
  const descent1 = (Math.abs(m.descender) / m.unitsPerEm) * l1.fontSizeMm;
  const gap = descent1 * 0.9 + l2.capHeightMm * 0.35;
  const blockHeight = l1.capHeightMm + gap + l2.capHeightMm;
  if (blockHeight > area.heightMm) {
    return {
      ok: false,
      line: 'line2',
      maxChars: [...line2].length,
      message: 'Two lines do not fit the engraving area at a readable size. Try the single-line layout.',
    };
  }
  const top = (area.heightMm - blockHeight) / 2;
  const base1 = top + l1.capHeightMm;
  const base2 = base1 + gap + l2.capHeightMm;
  return {
    ok: true,
    area,
    lines: [
      { ...l1, baselineMm: base1 },
      { ...l2, baselineMm: base2 },
    ],
  };
}
