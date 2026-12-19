# Digital Bundles — shared foundation

One website, one PDF pipeline and one design language for five small digital products,
shipped one launch at a time. This folder is **Prompt 0** of the execution pack: the shared
setup only. No product content exists yet.

> **Status:** local preview only. Nothing is deployed, listed, sold or sent.
> Every page says **"Placeholder — not for sale."**

---

## STOP GATES — the owner must say yes to the exact item first

Claude Code (or anyone working in this repo) must **stop and ask the owner** before any of these.
Drafting is free. Doing is not.

| Action | Examples | Why it is gated |
|---|---|---|
| **Spending money** | paid plans, paid APIs, ads, stock photos, fonts, tools | budget is $0 until first revenue |
| **Buying a domain** | any registrar | no domain until a product has revenue |
| **Publishing** | deploying the site, uploading PDFs anywhere public, pushing to a public host | publishing is outward-facing and hard to undo |
| **Listing on a marketplace** | Whop, Etsy, Gumroad, any store | listings need approved copy, price, disclaimers and AI disclosure |
| **Contacting anyone** | emails, DMs, group posts, comments, outreach, beta invites | every post and message needs approval of its exact wording |
| **Creating accounts** | form tools, hosting, email, analytics, payment | accounts tie the project to real identities and terms |

Also never, with or without approval: invent reviews, testimonials, sales numbers, credentials,
prices or product claims; add analytics trackers; collect personal data; add a backend,
database or user accounts.

---

## What is in here

```
digital-bundles/
  README.md                 this file
  run-qa.sh                 runs every acceptance test, writes QA-REPORT.md
  QA-REPORT.md              results of the last ./run-qa.sh
  requirements.txt          Python packages for PDFs (WeasyPrint, pdfplumber)
  site/                     Astro + TypeScript + Tailwind static site (and the phone apps)
    src/pages/              home, one placeholder page per product, offline-test page
    src/components/         Header, Footer, ProductCard, PlaceholderNotice, DataStaysNote
    src/lib/local-store.ts  saves app data in the browser only (localStorage)
    src/data/products.ts    the five products: name, audience, launch order, storage key
    src/data/site.ts        working site name and the two standard notices
    src/sw/sw-template.js   offline service worker (the build fills in the file list)
    integrations/           build step that writes dist/sw.js
    public/                 manifest.webmanifest + app icons
    tests/                  site acceptance tests (Playwright) and contrast check
  products/<slug>/          content/ (Markdown), build/ (scripts), qa/ (product tests)
  shared/
    design-tokens.css       colors, type, spacing, radius, shadow — used by site AND PDFs
    pdf-template.html       print stylesheet + demo: cover, contents, page numbers
    build_pdf.py            renders the template to Letter + A4 PDFs
    check_pdf.py            measures a PDF: paper size, margins, page numbers, contents
    qa_report.py            turns test results into QA-REPORT.md
    qa-known-answers.md     test ledger every product fills in
  launch/
    validation-log.md       the pass bar, set before each test window, judged once
    content-calendar.md     3 posts/week per live product, each approved first
```

---

## One-time setup (Mac)

1. **Node 22.23.4 or newer** (Astro 7 needs it). Check with `node -v`.
   With nvm: `nvm install 22 && nvm use` (this folder has an `.nvmrc`).
2. **Site packages:**
   ```bash
   cd site
   npm install
   npx playwright install chromium   # only needed for the tests
   cd ..
   ```
3. **PDF tools (Python 3.10+):**
   ```bash
   brew install pango                       # WeasyPrint's text engine on macOS
   python3 -m pip install -r requirements.txt
   ```
   If `pip` refuses ("externally managed"), use a virtual environment:
   `python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt`.
   Without WeasyPrint you still get the print-ready HTML (`--html-only`), just no PDF.

---

## Run the site locally

```bash
cd site
npm run dev        # http://localhost:4321 — live reload; offline mode is OFF in dev
npm run build      # type-check + build to site/dist/ (writes dist/sw.js)
npm run preview    # serve the built site at http://localhost:4321 — offline mode ON
```

**Try it on your phone (same Wi-Fi):** `npx astro preview --host`, then open the "Network"
address it prints. Phones only allow offline mode and "Add to Home Screen" on `https://` or
`localhost`, so a plain LAN address shows the pages but not the install button. The real
install test happens after an approved deploy (HTTPS).

### How the phone apps work
- `public/manifest.webmanifest` + `dist/sw.js` make the whole site installable and usable
  offline after the first visit. Every page and file is saved on first load.
- Buyer data lives **only** in the browser, through `src/lib/local-store.ts`, under one
  versioned key per product (`pcs-reset-v1`, `garden-v1`, `paycheck-v1`, `airfryer-v1`, `puppy-v1`).
- Any page that saves data must show `<DataStaysNote />` ("Your data stays on your device.").
- `/offline-test/` is a working example of all three.
- A product app can use its own manifest later: `<BaseLayout manifestHref="/pcs-reset/app/manifest.webmanifest">`.

---

## Build PDFs

```bash
# The template's own demo, US Letter + A4:
python3 shared/build_pdf.py
#   -> shared/build-preview/pdf-template-letter.pdf and -a4.pdf

# A product document (an HTML body fragment) dropped into the template:
python3 shared/build_pdf.py --body products/pcs-reset/build/sample-day1.html \
  --title "PCS + Toddler Home Reset" --subtitle "Day 1 — Free Sample" \
  --footer "PCS + Toddler Home Reset — free sample, not for resale." \
  --no-toc --out products/pcs-reset/build/sample-day1

# Check any PDF against the print spec:
python3 shared/check_pdf.py products/pcs-reset/build/sample-day1-letter.pdf --size letter --no-toc
```

Print spec: **0.75in margins on all sides** (Letter and A4), header (title left, section right)
and footer (note left, "Page N of M" right) inside the margins, cover unnumbered, each `<h1>`
starts a new page, contents page built from the `<h1>`/`<h2>` headings with real page numbers.

Reusable blocks for product content: `.callout`, `.callout.note`, `ul.checklist`, tables
(header row repeats across pages, `td.write-in` for blank cells), `.two-col`, `.page-break`,
`.keep-together`. Product content is written in Markdown under `products/<slug>/content/`;
converting Markdown to the HTML fragment is each product's build step (not built yet).

---

## Run QA

```bash
./run-qa.sh
```

Runs, in order: `npm run build` (astro check + build), the site tests at 390px
(layout, no prices or buy buttons, manifest, installability, service worker, offline with the
server switched off, localStorage), the WCAG AA contrast check on the design tokens, and the
PDF checks on Letter + A4 (plus a long test document that fills pages to the bottom margin).
Results go to `QA-REPORT.md`; screenshots and PDFs go to `qa-output/` (not committed).

Product tests go in `shared/qa-known-answers.md` — expected value written first, actual value
copied from a real run, never assumed.

---

## Deploy to a free static host — STOP GATE: owner approval required

Deploying is publishing. Do not do this until the owner approves the exact pages going live.

The site is plain static files in `site/dist/` after `npm run build`. Either host works on
its free tier with its free subdomain (no domain purchase):

- **Netlify:** create a site from the Git repo with base directory `site`, build command
  `npm run build`, publish directory `site/dist`. (Or drag the `site/dist` folder onto Netlify Drop.)
- **Cloudflare Pages:** connect the repo, root directory `site`, build command `npm run build`,
  output directory `dist`, environment variable `NODE_VERSION=22`.

After a deploy, re-run the offline test on a real phone: open the site once, switch on airplane
mode, reopen it from the home-screen icon.

---

## Notes and known limits

- **"Digital Bundles" is a working name.** Change it in `site/src/data/site.ts` and
  `site/public/manifest.webmanifest`.
- Product pages are placeholders. Each product's Prompt 1 replaces `site/src/pages/<slug>/index.astro`.
- Fonts are the device's system fonts: nothing to download or license, works offline. PDFs
  therefore look slightly different on a Mac (Helvetica/SF) than on Linux (DejaVu/Liberation).
- Print preview in a recent Chrome (tested: Chromium 158) shows the right margins, header,
  footer and "Page N of M", but leaves the page numbers off the contents page (Chrome does not
  support dotted leaders or `target-counter`). Use `build_pdf.py` (WeasyPrint) for real PDFs.
- `npm audit` reports a moderate issue in `css-what` (via Astro's SVG optimizer). It runs only
  at build time on our own files; the "fix" downgrades Astro to v5. Recheck when Astro updates.
- Dates and the launch sequence live in the execution pack, not here.
