# Family Ops Products

> **Do not deploy the site until Koi confirms the Etsy listing is live.**

Code that builds Koi's digital products. Phase 1 is the **Military Family Budget & Paycheck Planner 2027**
(Excel + Google Sheets), its free **2027 Military Payday Calendar**, listing drafts, previews and a
one-page site. Nothing here uploads, publishes, emails or charges anything.

## Build

```bash
pip install -r requirements.txt   # LibreOffice is also needed (tests + previews)
python products/military-budget-2027/build_workbook.py     # EXAMPLE + BLANK .xlsx  -> products/military-budget-2027/dist/
python products/military-budget-2027/build_access_pdf.py   # Google-Sheets-Access.pdf -> same dist/
python products/payday-calendar-2027/build_calendar.py      # free one-page calendar  -> products/payday-calendar-2027/dist/
python scripts/render_previews.py                           # listing images          -> products/military-budget-2027/previews/
```

## Test

```bash
python -m pytest tests -q
```

GitHub runs the same build and tests by itself on every pull request that touches `family-ops-products/`
(`.github/workflows/family-ops-tests.yml`, a free GitHub Actions run that uploads nothing). It sets
`REQUIRE_LIBREOFFICE=1`, so a missing LibreOffice fails the run. Without that, those tests skip and the run
still looks green.

The tests open each workbook in **LibreOffice (headless)**, recalculate every formula, and check:

- all 25 paydays match the 2027 table, and the holiday list matches the federal-holiday law (5 U.S.C. 6103,
  Saturday -> Friday, Sunday -> Monday)
- no error values in the EXAMPLE or BLANK files
- Paycheck Plan, debt payoff, savings, PCS and deployment math match `tests/reference_model.py`
- the 2027 raise starts with the Jan 15 paycheck (the Dec 31, 2026 check is December pay)
- Simple Mode, the setup checklist, the dashboard and the "Last paid" column read the right rows
- a full file (60 bills, 1,000 transactions) still calculates
- only cross-platform functions are used (no QUERY, FILTER, XLOOKUP, INDIRECT, OFFSET, etc.)
- the BLANK file has no pay amounts in it
- the free calendar and access PDF show the right dates and visible placeholders
- the listing drafts and site follow the listing rules (13 tags, price line, AI disclosure, no fake proof)

## Release

```bash
python scripts/release.py --draft   # builds, tests, renders images, lists what's unfinished, zips a DRAFT
python scripts/release.py           # same, but refuses to package until everything is filled in
```

Strict mode allows only two placeholders: `PRODUCT_KEY` in the site and `[PAYHIP_LINK]` in the free calendar.

**Koi's release order** (the order matters, because the Google Sheets copy is made from the built file):

1. Write `docs/start_here_koi.md` and `docs/access_note_koi.md` (outline: `docs/start_here_OUTLINE.md`).
2. Fill `shop_config.yaml`: `shop_name`, `support_email`, `video_url`.
3. `python scripts/release.py --draft`.
4. Make the two Google Sheets copies from the new files (`docs/google_sheets_checklist.md`), and paste both
   `/copy` links into `shop_config.yaml`.
5. `python scripts/release.py` (strict). Upload the 3 files in `release/...zip/buyer-files/`.
6. Do `docs/manual_test_checklist.md` on all four apps before listing.

## Rules (from the kickoff)

- No hardcoded pay rates. Buyers enter every amount. Example numbers are fictional and labeled.
- No financial, tax or legal advice.
- No fake reviews, sale prices or urgency. Price: $14 launch, $19 from Feb 1, 2027.
- Buyer-facing Start Here text is written by Koi (`docs/start_here_koi.md`), not AI.
- Cross-platform formulas only. No macros.
- No customer data anywhere in this repo.
- Ask Koi before anything leaves this computer: publishing, deploying, pushing, emailing, paying.

## Layout

```
VERSION, CHANGELOG.md, shop_config.yaml (Koi fills), netlify.toml
products/military-budget-2027/   spec.yaml (tabs, labels, colors), build_workbook.py, build_access_pdf.py,
                                 example_data.yaml, holidays_2027.yaml, dist/, previews/
products/payday-calendar-2027/   build_calendar.py, dist/
docs/                            Start Here outline, FAQ, Sheets + manual checklists, listing drafts, backlog
scripts/                         render_previews.py, release.py
site/                            index.html, styles.css, images/ (not deployed)
metrics/                         metrics_tracker.csv
tests/                           reference model + tests
```

## Site

`netlify.toml` sits in this folder (`publish = "site"`), so on Netlify set the **base directory** to
`family-ops-products` (this repo holds other code at its root). Put the Payhip product key in the one marked
spot at the top of `site/index.html`. Don't deploy until the Etsy listing is live.
