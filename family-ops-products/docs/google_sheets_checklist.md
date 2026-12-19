# Google Sheets build/import checklist (Koi)

Do this once per release, for the BLANK file first, then the EXAMPLE file.

## Make the Sheets copy

1. [ ] Run `python scripts/release.py --draft` so `dist/` has fresh files.
2. [ ] Upload `Military-Family-Budget-2027-BLANK-v1.0.0.xlsx` to Google Drive.
3. [ ] Right-click > Open with > Google Sheets. Then File > **Save as Google Sheets** (converts it).
4. [ ] Rename the Google file: `Military Family Budget 2027 - BLANK - v1.0.0`.
5. [ ] Close the original `.xlsx` in Drive (keep it, don't share it).

## Check every tab

6. [ ] No `#ERROR!`, `#REF!`, `#VALUE!`, `#N/A` or `#NAME?` on any tab. Check: Start Here, Settings, Bills,
       Savings, Debt, Simple Mode, Paycheck Plan, Dashboard, Transactions, LES Check, Payday Calendar, PCS,
       Deployment.
7. [ ] **Payday Calendar:** Actual payday column shows Thu Dec 31, 2026 / Fri Feb 12 / Fri Apr 30 / Fri May 14 /
       Fri Jul 30 / Fri Aug 13 / Thu Dec 30 in orange. If any cell is blank or wrong, the holiday range
       (column L) didn't come through. Tell Claude.
8. [ ] **Dropdowns:** Settings branch, split, Deployment Mode; Bills category and autopay; Transactions
       category, In/Out, Bill paid, Debt paid; Simple Mode payday picker; Dashboard month picker.
9. [ ] **Colors (conditional formats):** red SHORT on Paycheck Plan, orange early paydays, orange bills due
       within 7 days, green deployment window, red/orange LES Check changes.
10. [ ] **Charts:** 3 charts on Dashboard draw. (Styling can look different from Excel. That's fine.)
11. [ ] **Links:** click "<< Start Here" on a tab and a tab name in the Start Here list. See "Known
        differences" if they don't jump.
12. [ ] Type in a blue cell on Settings, check Paycheck Plan updates, then **Undo** (Ctrl+Z) so the BLANK stays blank.

## Protection (warning-only)

13. [ ] Data > **Protect sheets and ranges** > Add a sheet. For each visible tab: pick the tab, tick
        **Except certain cells**, add that tab's blue input ranges, then Set permissions > **Show a warning
        when editing this range**. (Warning-only, so buyers can still fix things.)
        Input ranges per tab are listed below.

| Tab | Blue (editable) ranges |
|---|---|
| Settings | C5:C7, C10:C17, D14:D16, C21:C32, C36:D38, C42:C45, B52:E54, C57:C58, C61:C67, I9:I35 |
| Bills | B6:F65, J6:J65 |
| Savings | B6:C6, B8:C25, D6:E25 (row 7 is the DFAS buffer; its name and goal come from Settings) |
| Debt | C4:C5, B8:E37 |
| Simple Mode | C5 |
| Dashboard | C4 |
| Transactions | B6:H1005 |
| LES Check | C6:N12 |
| Payday Calendar | E5:E29, L5:L20 |
| PCS | C5:C7, B11:F40, H11:K30, M11:N30, R5:R7 |
| Deployment | H7:I16 |
| Start Here, Paycheck Plan | none: protect the whole tab |

(Generated from the unlocked cells in the BLANK file, v1.0.0. If a future version moves cells, ask Claude to
regenerate this table.)

## Share the copy link

14. [ ] Share > General access > **Anyone with the link** > **Viewer**.
15. [ ] Copy the link. Change the end from `/edit?usp=sharing` (or `/edit#gid=...`) to **`/copy`**.
16. [ ] Paste it into `shop_config.yaml` as `sheets_copy_link_blank` (or `_example`).
17. [ ] Run `python products/military-budget-2027/build_access_pdf.py` so `Google-Sheets-Access.pdf` gets the link.
18. [ ] Test the link in a **private/incognito window, logged into a different Google account** (or none):
        you should see "Make a copy". Then test it in the **Google Sheets phone app**.
19. [ ] Repeat steps 2-18 for the EXAMPLE file.

## Known differences in Sheets (predicted, confirm when you test)

Claude couldn't open Google Sheets from here, so these are predictions. Confidence in brackets.

- **Internal links** ("<< Start Here", tab names on Start Here, LES map links) may not jump after import.
  [Likely] Fix if broken: in Sheets, right-click the cell > Insert link > Sheets and named ranges > pick the
  tab. It's 13 + 12 links; or just tell buyers to use the tab bar.
- **Sheet protection doesn't import.** [Likely] That's why step 13 exists.
- **Hidden helper tabs** (Calc, DebtCalc, Lists) stay hidden. [Likely] Don't unhide or delete them; every
  number depends on them.
- **Print settings** (landscape, fit to width) don't carry over. [Likely] Doesn't matter for buyers.
- **Fonts:** Sheets substitutes its own default if a font is missing. [Likely] Layout may shift a little;
  check no column shows `####` (widen it if so).
- **Data validation messages** show Sheets' own style of warning. [Likely]
- **Charts** keep their data but may lose colors or axis formats. [Likely]
- **WORKDAY with a holiday range** is supported in Sheets. [Certain: it's a standard Sheets function]
  Step 7 confirms the range imported.
- **Conditional formats** were built to reference only cells on the same tab, because Sheets can't use
  other-tab references in conditional formats. [Certain about the build; Likely they import cleanly]
- **Dropdown lists** point at plain cell ranges, not named ranges, for the same reason. [Likely fine]
