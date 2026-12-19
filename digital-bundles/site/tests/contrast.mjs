// Checks that the color pairs the design actually uses pass WCAG AA.
//   node tests/contrast.mjs
// Reads the real values from shared/design-tokens.css, so changing a color
// there and re-running this is the whole test.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const tokensPath = fileURLToPath(new URL("../../shared/design-tokens.css", import.meta.url));
const css = await readFile(tokensPath, "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--db-(color-[a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground, background, minimum, what it is]
const TEXT = 4.5;
const UI = 3.0;
const pairs = [
  ["color-text", "color-bg", TEXT, "body text on page"],
  ["color-text", "color-surface", TEXT, "body text on cards"],
  ["color-text", "color-surface-muted", TEXT, "text in footer / quiet sections"],
  ["color-text-muted", "color-bg", TEXT, "secondary text on page"],
  ["color-text-muted", "color-surface", TEXT, "secondary text on cards"],
  ["color-text-muted", "color-surface-muted", TEXT, "secondary text in footer, badges"],
  ["color-primary", "color-bg", TEXT, "links on page"],
  ["color-primary", "color-surface", TEXT, "links on cards"],
  ["color-primary", "color-surface-muted", TEXT, "links in footer"],
  ["color-primary-hover", "color-bg", TEXT, "hovered links"],
  ["color-on-primary", "color-primary", TEXT, "button text"],
  ["color-on-primary", "color-primary-hover", TEXT, "hovered button text"],
  ["color-text", "color-primary-soft", TEXT, "text in data-stays note"],
  ["color-accent", "color-bg", TEXT, "accent text on page"],
  ["color-accent", "color-surface", TEXT, "accent text on cards"],
  ["color-warning-text", "color-warning-soft", TEXT, "placeholder notice"],
  ["color-success", "color-success-soft", TEXT, "success message"],
  ["color-danger", "color-danger-soft", TEXT, "error message"],
  ["color-danger", "color-surface", TEXT, "error text on cards"],
  ["color-border-strong", "color-surface", UI, "form field outline"],
  ["color-focus", "color-bg", UI, "keyboard focus ring on page"],
  ["color-focus", "color-surface", UI, "keyboard focus ring on cards"],
];

const results = [];
for (const [fg, bg, min, label] of pairs) {
  if (!tokens[fg] || !tokens[bg]) {
    results.push({ name: `${label}`, pass: false, detail: `missing token ${!tokens[fg] ? fg : bg}` });
    continue;
  }
  const r = ratio(tokens[fg], tokens[bg]);
  results.push({
    name: `${label}`,
    pass: r >= min,
    detail: `${fg} ${tokens[fg]} on ${bg} ${tokens[bg]} = ${r.toFixed(2)}:1 (needs ${min}:1)`,
  });
}

for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}  — ${r.detail}`);
const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} contrast pairs pass WCAG AA`);
const outDir = fileURLToPath(new URL("../test-results/", import.meta.url));
await mkdir(outDir, { recursive: true });
await writeFile(outDir + "contrast.json", JSON.stringify({ passed, total: results.length, results }, null, 2));
process.exit(passed === results.length ? 0 : 1);
