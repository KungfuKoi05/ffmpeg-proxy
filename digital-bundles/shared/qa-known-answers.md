# QA Known-Answer Ledger

Every formula, calculation and app behavior that a buyer relies on gets a test here **before** it ships.
A test is only "PASS" when the actual result was produced by running the real file or app
(a script, the built spreadsheet, or the PWA in a browser) — never by reading the code and assuming.

## How to add a test

1. Write the row with **Expected** filled in *before* running anything.
2. Run the test programmatically (script, openpyxl read-back, or Playwright).
3. Copy the real output into **Actual**. Mark **PASS** only if Actual equals Expected.
4. If it fails: fix the product, re-run, and add a new row with the new date. Never edit an old result.

## Format

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|

<!-- Example of a filled row (format only — not a real result):
| 2027-01-10 | pcs-reset | Weekly completion % | 10 of 14 boxes checked | 71.4% | 71.4% | PASS | products/pcs-reset/qa/test_tracker.py |
-->

## pcs-reset

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|

## garden

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|

## paycheck

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|

## airfryer

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|

## puppy

| Date | Product | Test name | Input | Expected result | Actual result | Pass/Fail | How it was run |
|---|---|---|---|---|---|---|---|
