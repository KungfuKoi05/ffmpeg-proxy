// Prompt 0 acceptance tests for the site. Run after `npm run build`.
//   node tests/site-acceptance.mjs
// Serves dist/ on localhost, drives Chromium with Playwright, and checks:
//   1. every page fits a 390px phone with no sideways scroll (plus no prices / buy buttons)
//   2. the PWA manifest is valid and Chrome reports the site installable
//   3. the service worker registers and takes control
//   4. after one visit, pages open with the server switched OFF, and saved data survives
// Writes test-results/site-acceptance.json and phone screenshots to test-results/.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const siteDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(siteDir, "dist");
const outDir = join(siteDir, "test-results");
const PAGES = ["/", "/pcs-reset/", "/garden/", "/paycheck/", "/airfryer/", "/puppy/", "/offline-test/"];
const PHONE = { width: 390, height: 844 };

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};

// --- tiny static server (so the test can switch the "internet" off for real) ---
function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
      let filePath = normalize(join(distDir, urlPath));
      if (!filePath.startsWith(distDir)) throw new Error("outside dist");
      let info = await stat(filePath).catch(() => null);
      if (info?.isDirectory()) {
        if (!urlPath.endsWith("/")) {
          res.writeHead(301, { Location: urlPath + "/" }).end();
          return;
        }
        filePath = join(filePath, "index.html");
        info = await stat(filePath).catch(() => null);
      }
      if (!info) {
        res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
        return;
      }
      const body = await readFile(filePath);
      const headers = { "Content-Type": TYPES[extname(filePath)] ?? "application/octet-stream" };
      if (filePath.endsWith("sw.js")) headers["Cache-Control"] = "no-cache";
      res.writeHead(200, headers).end(body);
    } catch {
      res.writeHead(500).end("error");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function pngSize(buffer) {
  const signature = "89504e470d0a1a0a";
  if (buffer.subarray(0, 8).toString("hex") !== signature) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

await mkdir(outDir, { recursive: true });
let server = await startServer();
const port = server.address().port;
const base = `http://localhost:${port}`;
const browser = await chromium.launch();

try {
  // ---------- 1. Phone layout at 390px ----------
  {
    const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 1, serviceWorkers: "block" });
    const page = await context.newPage();
    for (const path of PAGES) {
      const response = await page.goto(base + path, { waitUntil: "load" });
      const metrics = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const overflowing = [...document.querySelectorAll("body *")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.position === "absolute" && el.classList.contains("sr-only")) return false;
            return r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5);
          })
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join(".")}`);
        const text = document.body.innerText;
        return {
          vw,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          overflowing: overflowing.slice(0, 5),
          hasPlaceholderNotice: text.includes("Placeholder — not for sale."),
          priceMatches: text.match(/\$\s?\d/g) ?? [],
          buyButtons: [...document.querySelectorAll("a,button")]
            .map((el) => el.textContent.trim())
            .filter((t) => /\b(buy|add to cart|checkout|purchase|order now)\b/i.test(t)),
          h1: document.querySelector("h1")?.textContent.trim() ?? "",
        };
      });
      const name = path === "/" ? "home" : path.replaceAll("/", "");
      await page.screenshot({ path: join(outDir, `phone-390-${name}.png`), fullPage: true });
      const fits =
        response?.status() === 200 &&
        metrics.scrollWidth <= PHONE.width &&
        metrics.bodyScrollWidth <= PHONE.width &&
        metrics.overflowing.length === 0;
      record(
        `390px no horizontal scroll: ${path}`,
        fits,
        `status ${response?.status()}, scrollWidth ${metrics.scrollWidth}px, h1 "${metrics.h1}"` +
          (metrics.overflowing.length ? `, overflowing: ${metrics.overflowing.join(", ")}` : ""),
      );
      record(
        `guardrails (placeholder notice, no prices, no buy buttons): ${path}`,
        metrics.hasPlaceholderNotice && metrics.priceMatches.length === 0 && metrics.buyButtons.length === 0,
        `notice ${metrics.hasPlaceholderNotice ? "shown" : "MISSING"}, prices ${metrics.priceMatches.length}, buy buttons ${metrics.buyButtons.length}`,
      );
    }
    const cards = await (async () => {
      await page.goto(base + "/");
      return page.locator("[data-testid='product-card']").count();
    })();
    record("home lists five coming-soon product cards", cards === 5, `${cards} cards`);
    await context.close();
  }

  // ---------- 2. Manifest + installability ----------
  {
    const raw = await readFile(join(distDir, "manifest.webmanifest"), "utf8");
    const problems = [];
    let manifest = null;
    try {
      manifest = JSON.parse(raw);
    } catch (e) {
      problems.push(`not valid JSON: ${e.message}`);
    }
    if (manifest) {
      for (const field of ["name", "short_name", "start_url", "scope", "display", "background_color", "theme_color", "icons"]) {
        if (!manifest[field]) problems.push(`missing ${field}`);
      }
      if (!["standalone", "fullscreen", "minimal-ui"].includes(manifest.display)) problems.push(`display is ${manifest.display}`);
      const pngIcons = (manifest.icons ?? []).filter((i) => i.type === "image/png");
      for (const need of ["192x192", "512x512"]) {
        if (!pngIcons.some((i) => i.sizes === need)) problems.push(`no ${need} PNG icon`);
      }
      if (!(manifest.icons ?? []).some((i) => (i.purpose ?? "").includes("maskable"))) problems.push("no maskable icon");
      for (const icon of pngIcons) {
        const buf = await readFile(join(distDir, icon.src)).catch(() => null);
        if (!buf) {
          problems.push(`icon file missing: ${icon.src}`);
          continue;
        }
        const size = pngSize(buf);
        if (!size || `${size.width}x${size.height}` !== icon.sizes) {
          problems.push(`${icon.src} is ${size ? `${size.width}x${size.height}` : "not a PNG"}, manifest says ${icon.sizes}`);
        }
      }
    }
    record("manifest.webmanifest fields and icon files valid", problems.length === 0, problems.join("; ") || "all required fields present; icon sizes match files");

    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await page.goto(base + "/", { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await context.newCDPSession(page);
    const appManifest = await cdp.send("Page.getAppManifest");
    const manifestErrors = (appManifest.errors ?? []).filter((e) => e.critical);
    record(
      "Chrome parses the manifest with no critical errors",
      manifestErrors.length === 0,
      manifestErrors.map((e) => e.message).join("; ") || `${(appManifest.errors ?? []).length} non-critical notes`,
    );
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    record(
      "Chrome reports the site installable (Page.getInstallabilityErrors is empty)",
      installabilityErrors.length === 0,
      installabilityErrors.map((e) => e.errorId).join(", ") || "no installability errors",
    );
    await context.close();
  }

  // ---------- 3 + 4. Service worker + offline + localStorage ----------
  {
    const context = await browser.newContext({ viewport: PHONE });
    const page = await context.newPage();
    await page.goto(base + "/offline-test/", { waitUntil: "load" });
    const swInfo = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
      }
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((k) => k.startsWith("db-precache-")));
      const cached = (await cache.keys()).map((r) => new URL(r.url).pathname);
      return { scope: reg.scope, state: reg.active?.state, controlled: !!navigator.serviceWorker.controller, cached };
    });
    record(
      "service worker registers, activates and controls the page",
      swInfo.state === "activated" && swInfo.controlled,
      `state ${swInfo.state}, scope ${new URL(swInfo.scope).pathname}, ${swInfo.cached.length} files saved for offline`,
    );
    const mustBeCached = [...PAGES, "/manifest.webmanifest", "/icons/icon-192.png"];
    const missing = mustBeCached.filter((p) => !swInfo.cached.includes(p));
    record("every page and the manifest are saved for offline on first load", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : `${mustBeCached.length} checked`);

    const swStatus = await page.locator("[data-testid='sw-status']").textContent();
    record("offline-test page shows offline mode ready", /Ready/.test(swStatus ?? ""), `"${swStatus}"`);
    const noteVisible = await page.locator("[data-testid='data-stays-note']").isVisible();
    const noteText = (await page.locator("[data-testid='data-stays-note']").textContent()) ?? "";
    record("PWA page shows \"Your data stays on your device.\"", noteVisible && noteText.includes("Your data stays on your device."), noteVisible ? "visible" : "not visible");

    const testNote = `offline test ${Date.now()}`;
    await page.fill("[data-testid='note-input']", testNote);
    await page.click("[data-testid='note-save']");
    const stored = await page.evaluate(() => localStorage.getItem("offline-test-v1"));
    record("note saves to localStorage under its own versioned key", !!stored && JSON.parse(stored).note === testNote, stored ? `offline-test-v1 = ${stored.slice(0, 60)}…` : "nothing stored");

    // Switch the internet OFF for real: stop the server AND emulate offline.
    await new Promise((resolve) => server.close(resolve));
    server = null;
    await context.setOffline(true);

    let offlineOk = false;
    let offlineDetail = "";
    try {
      await page.reload({ waitUntil: "load" });
      const h1 = await page.locator("h1").textContent();
      const value = await page.inputValue("[data-testid='note-input']");
      const net = await page.locator("[data-testid='net-status']").textContent();
      offlineOk = h1 === "Offline check" && value === testNote;
      offlineDetail = `h1 "${h1}", note ${value === testNote ? "kept" : "LOST"}, page says "${net}"`;
      await page.screenshot({ path: join(outDir, "offline-reload-390.png"), fullPage: true });
    } catch (e) {
      offlineDetail = e.message.split("\n")[0];
    }
    record("offline-test page reloads with server OFF and the note survives", offlineOk, offlineDetail);

    for (const path of ["/garden/", "/puppy", "/"]) {
      let ok = false;
      let detail = "";
      try {
        await page.goto(base + path, { waitUntil: "load" });
        const h1 = (await page.locator("h1").textContent())?.trim();
        const styled = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        ok = !!h1 && styled === "rgb(250, 248, 245)";
        detail = `h1 "${h1}", styles ${styled === "rgb(250, 248, 245)" ? "loaded" : "MISSING"}`;
      } catch (e) {
        detail = e.message.split("\n")[0];
      }
      record(`never-visited page opens offline with styles: ${path}`, ok, detail);
    }
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.close();
}

const passed = results.filter((r) => r.pass).length;
await writeFile(join(outDir, "site-acceptance.json"), JSON.stringify({ passed, total: results.length, results }, null, 2));
console.log(`\n${passed}/${results.length} site checks passed`);
process.exit(passed === results.length ? 0 : 1);
