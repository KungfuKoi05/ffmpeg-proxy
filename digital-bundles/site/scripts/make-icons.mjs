// Renders the PNG app icons from the SVG sources in public/icons/.
// Only needed when the icon design changes; the PNGs are committed.
// Usage: npm run icons   (needs: npx playwright install chromium)
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const iconsDir = fileURLToPath(new URL("../public/icons/", import.meta.url));
const jobs = [
  { src: "icon.svg", out: "icon-192.png", size: 192 },
  { src: "icon.svg", out: "icon-512.png", size: 512 },
  { src: "icon-maskable.svg", out: "icon-maskable-512.png", size: 512 },
  { src: "icon-maskable.svg", out: "apple-touch-icon.png", size: 180 },
];

const browser = await chromium.launch();
try {
  for (const job of jobs) {
    const svg = await readFile(iconsDir + job.src, "utf8");
    const page = await browser.newPage({ viewport: { width: job.size, height: job.size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${job.size}" height="${job.size}" `)}</body></html>`,
    );
    await page.screenshot({ path: iconsDir + job.out, omitBackground: true });
    await page.close();
    console.log(`wrote public/icons/${job.out} (${job.size}x${job.size})`);
  }
} finally {
  await browser.close();
}
