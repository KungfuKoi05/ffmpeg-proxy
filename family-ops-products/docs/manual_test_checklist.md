# Manual test checklist (Koi)

The automated tests recalculate the file in LibreOffice. They can't tap a phone screen or open Excel or
Google Sheets. This list covers what only a person can check. Do it before every release.

Write **P** (pass), **F** (fail) or **-** (can't do on this app). Any F: note what you saw at the bottom.

Version tested: ________  Date: ________

## EXAMPLE file

| # | Check | Excel desktop | Excel mobile | Sheets web | Sheets mobile |
|---|---|---|---|---|---|
| 1 | File opens with no repair/error message | | | | |
| 2 | Start Here: setup checklist says "Setup done" | | | | |
| 3 | Start Here: tap a tab name, it jumps to that tab | | | | |
| 4 | Payday Calendar: 7 orange early paydays (Dec 31, Feb 12, Apr 30, May 14, Jul 30, Aug 13, Dec 30) | | | | |
| 5 | Simple Mode: pick "Mon Feb 1, 2027" in the blue cell; payday, bills list and sentence change | | | | |
| 6 | Dashboard: 3 charts show; change the month, the tables change | | | | |
| 7 | Deployment: green rows Mar 15 to Sep 1; Paycheck Plan shows $300 deployment pay on those rows | | | | |
| 8 | PCS: DLA "Waiting", TLE "Received" in green | | | | |
| 9 | No `####`, `#VALUE!`, `#REF!`, `#NAME?` or `#N/A` anywhere | | | | |

## BLANK file

| # | Check | Excel desktop | Excel mobile | Sheets web | Sheets mobile |
|---|---|---|---|---|---|
| 10 | Opens with no amounts anywhere; Start Here says "3 steps to go" | | | | |
| 11 | Simple Mode shows "Enter your pay on the Settings tab (Step 1)..." | | | | |
| 12 | Settings: type Base Pay 3000, BAH 1000, federal tax 200. Mid-month paycheck = $1,900 | | | | |
| 13 | Settings: change split to "actual", type 1,800 and 2,000. Paycheck Plan uses them | | | | |
| 14 | Bills: add a bill (Rent, 1,000, due day 1, Housing, Yes). Shows on Paycheck Plan and Simple Mode | | | | |
| 15 | Transactions: add Jan 5, 2027, "Groceries", Groceries, 50. Paycheck Plan: the Fri Jan 15 row's "Spent so far" goes up by $50 | | | | |
| 16 | Transactions: add a row with "Bill paid" = Rent. Bills "Last paid" fills in; spending does NOT go up | | | | |
| 17 | Debt: add a debt (Card, 1,000, 20%, 50). Debt-free month appears on Dashboard | | | | |
| 18 | Settings: Deployment Mode On, months Mar-Aug, HFP/IDP 100. Deployment tab turns green | | | | |
| 19 | Settings: type 4% raise. Paycheck Plan: Fri Jan 15 military pay goes up; Thu Dec 31, 2026 stays the same | | | | |
| 20 | Every dropdown opens and offers its list (Settings, Bills, Transactions, Debt, PCS, Simple Mode, Dashboard) | | | | |
| 21 | Type in a gray formula cell: Excel blocks it / Sheets shows a warning | | | | |
| 22 | Type a word into a money cell: you get a "numbers only" message | | | | |
| 23 | Delete everything you typed (Undo or clear blue cells). File is blank again | | | | |

## Phone-only checks

| # | Check | Excel mobile | Sheets mobile |
|---|---|---|---|
| 24 | Simple Mode is readable without zooming (portrait) | | |
| 25 | Dropdowns open with a tap | | |
| 26 | Scrolling Transactions to row 1005 isn't painfully slow | | |

## Notes on failures

| # | App | What happened |
|---|---|---|
| | | |
