# Etsy listing DRAFT: Military Family Budget & Paycheck Planner 2027 (v1.0.0)

Koi: this is a draft. Read it out loud and change anything that doesn't sound like you. The test
`tests/test_listing_rules.py` reads the Title, Tags and Description sections below, so keep those three
headings. Re-check both limits in the Etsy form itself: title 140 characters, 13 tags of 20 characters.

## Title

Military Budget Spreadsheet 2027, Budget by Paycheck Planner, LES BAH PCS Deployment, Debt Snowball, Google Sheets & Excel

## Tags

- military budget
- budget by paycheck
- paycheck budget
- military spouse
- pcs budget
- pcs move planner
- deployment budget
- debt snowball
- budget spreadsheet
- google sheets budget
- excel budget 2027
- les budget planner
- 2027 budget planner

## Description

A paycheck-by-paycheck budget built around military pay: every 2027 payday on the right date, your LES
numbers in the right boxes, and your PCS and deployment money in one place.

WHO IT'S FOR
Military families who get paid on the 1st and 15th and want to know, each payday, which bills that check
has to cover and what's left to spend.

WHAT MAKES IT DIFFERENT
- 2027 paydays already worked out. Paid on the 1st and 15th, moved to the business day before for
  weekends and federal holidays. All 25 paydays from Thu Dec 31, 2026 to Thu Dec 30, 2027. Seven come early,
  and the planner shows which. Months with 1 or 3 paydays are flagged.
- Set up like your LES. Entitlements, deductions and allotments go in the same order you see them on your
  LES. A map shows which LES line goes in which box.
- Simple Mode. One screen for payday: the bills this check covers, what's left to spend, and whether
  you're on track. Pick any payday to look ahead.
- PCS money-back tracker. Log out-of-pocket move costs, what you expect back, what you've received and
  what's still owed. Overdue claims are flagged. Advance pay repayment comes out of each paycheck in the plan.
- Deployment switch. Turn it on, enter the deployment pays from your LES, and they show only on the
  paydays inside your deployment months. Add spending that goes up or down while deployed.
- Pay raise box. Type the 2027 raise once it's final. It starts with the Jan 15 paycheck.
- Also: bills with due dates and autopay, a spending log that sorts itself into pay periods, debt
  snowball or avalanche with a debt-free month, savings goals with a per-paycheck amount, a DFAS
  surprise buffer, a month-to-month LES check, and a dashboard with charts.

WHAT YOU GET (instant download)
- Military-Family-Budget-2027-EXAMPLE.xlsx: filled with a fictional family so you can see how it works
- Military-Family-Budget-2027-BLANK.xlsx: the same planner, empty, for your numbers
- Google-Sheets-Access.pdf: buttons that make your own private Google Sheets copy
- A 2027 payday calendar tab is inside the planner

WHAT IT IS NOT
- Not a pay calculator. It has no pay tables, BAH rates or tax math. You type your own amounts from
  your LES.
- Not advice. It adds things up and shows dates. It never tells you what to do with your money.
- Not a guarantee of pay dates. DFAS can change a date; myPay has the final word, and you can override
  any payday in the planner.

WORKS WITH
Made for Excel (Windows, Mac, mobile app) and Google Sheets. No macros. Not tested in Apple Numbers.

PRICE
Launch price $14 through Jan 31, 2027. Regular price $19 from Feb 1.

HOW I MADE IT
I designed this planner and wrote its instructions myself. I used AI tools to help build and check the spreadsheet formulas, and I tested every tab by hand.

For planning only. Not financial, tax or legal advice. Never share your LES with anyone, including me.

Not affiliated with or endorsed by the Department of Defense or DFAS.

Version 1.0.0

## Etsy form notes (not part of the listing text)

- Type: Digital. Files: the 3 files in `release/.../buyer-files/` (Etsy allows 5 files, 20 MB each).
- About this listing: Who made it: I did. What is it: A finished product.
- Price: $14.00. **Put a reminder on Feb 1, 2027** to change the price to $19 on Etsy and Payhip and to
  delete the "Launch price" line. If the price doesn't change on Feb 1, the line stops being true.
- No sale price, no "was" price, no countdown, no reviews or ratings in photos or text.
- Photos, in this order (from `products/military-budget-2027/previews/`):

| # | File | Alt text |
|---|---|---|
| 1 | `01-dashboard.png` (A/B: `01b-dashboard-with-badge.png`) | Budget dashboard with monthly totals, top spending and left-to-spend for every 2027 payday |
| 2 | `02-simple-mode.png` | Simple Mode: next payday, bills it covers and left to spend |
| 3 | `03-paycheck-plan.png` | Paycheck plan listing all 25 paydays with bills, savings and left to spend |
| 4 | `04-payday-calendar.png` | 2027 military payday calendar with early paydays in orange |
| 5 | `05-settings-les.png` | Settings tab laid out like an LES: entitlements, deductions, allotments |
| 6 | `06-pcs.png` | PCS tracker: move costs, money owed back, advance pay repayment |
| 7 | `07-deployment.png` | Deployment mode: deployment pay only on paydays inside the deployment months |
| 8 | `08-debt.png` | Debt snowball and avalanche with debt-free month |
| 9 | `09-start-here.png` | Start Here tab with setup steps and links to every tab |
| 10 | `10-bills.png` | Bills with due dates, autopay and which payday pays each one |

All screenshots show the EXAMPLE file with fictional numbers. Re-render them (`python scripts/release.py`)
after writing `docs/start_here_koi.md`, or image 9 will show the placeholder.
