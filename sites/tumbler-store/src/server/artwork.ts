// Engraving artwork renderer. Turns a validated personalization into the exact file
// Printify engraves: text converted to vector outlines (no font needed downstream),
// laid out with the same rules as the live preview, rasterised to PNG at 300 DPI.
//
// The plan's preferred route was Printify Personalization (textbox fields). Those
// endpoints are not in the API reference available here, so this is the plan's
// documented fallback: the text is rendered as artwork and attached to an
// on-the-fly Printify line item. The site never claims the preview came from Printify.
//
// UNVERIFIED: what colour engraving providers expect for the artwork (black on
// transparent is used here). Confirm with the sample order.
import * as opentypeNs from 'opentype.js';
import type { Font } from 'opentype.js';
import { Resvg } from '@resvg/resvg-js';
import { FONT_DATA } from './font-data';
import { layoutText } from '../lib/layout';
import type { Personalization } from '../lib/validation';
import type { FontId } from '../config/catalog';

// opentype.js ships a UMD main file and an ESM "module" file. Node (Netlify Functions)
// loads the UMD one, bundlers/test runners the ESM one — accept either shape.
const ot = opentypeNs as unknown as { parse?: (b: ArrayBuffer) => Font; default?: { parse: (b: ArrayBuffer) => Font } };
const parse = (ot.parse ?? ot.default?.parse) as (b: ArrayBuffer) => Font;

const fontCache = new Map<FontId, Font>();
function loadFont(id: FontId): Font {
  let f = fontCache.get(id);
  if (!f) {
    const buf = Buffer.from(FONT_DATA[id], 'base64');
    f = parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    fontCache.set(id, f);
  }
  return f;
}

export type ArtworkStyle = 'print' | 'proof';

export function renderArtworkSvg(p: Personalization, style: ArtworkStyle): string {
  const fit = layoutText(p.line1, p.line2, p.font, p.layout);
  if (!fit.ok) throw new Error(`Artwork does not fit: ${fit.message}`);
  const pxPerMm = fit.area.dpi / 25.4;
  const W = Math.round(fit.area.widthMm * pxPerMm);
  const H = Math.round(fit.area.heightMm * pxPerMm);
  const font = loadFont(p.font);
  const paths = fit.lines.map((line) => {
    const size = line.fontSizeMm * pxPerMm;
    const width = font.getAdvanceWidth(line.text, size, { kerning: true });
    const x = (W - width) / 2;
    const y = line.baselineMm * pxPerMm;
    const path = font.getPath(line.text, x, y, size, { kerning: true });
    // opentype.js v2 flips Y by default (letters come out upside down); @types/opentype.js
    // still describes v1, so the options object needs a cast. Covered by the "upright" test.
    return (path.toPathData as unknown as (o: { decimalPlaces: number; flipY: boolean }) => string).call(path, {
      decimalPlaces: 2,
      flipY: false,
    });
  });
  const fill = style === 'print' ? '#000000' : '#d4d7dc';
  const bg = style === 'proof' ? `<rect width="${W}" height="${H}" fill="#151515"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${bg}<path fill="${fill}" d="${paths.join(' ')}"/></svg>`;
}

export function renderArtworkPng(p: Personalization, style: ArtworkStyle): Buffer {
  const svg = renderArtworkSvg(p, style);
  const png = new Resvg(svg, { background: style === 'print' ? 'rgba(0,0,0,0)' : undefined }).render().asPng();
  return Buffer.from(png);
}
