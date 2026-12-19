# Changelog

All notable changes to the Military Family Budget & Paycheck Planner. Format: Keep a Changelog.

## [1.0.0] - unreleased

### Added
- Automatic test run on GitHub (free GitHub Actions) for every pull request that changes these files.
  Pinned package versions in `requirements.txt`.
- Workbook generated from code: Start Here, Settings, Bills, Savings, Debt, Simple Mode, Paycheck Plan,
  Dashboard, Transactions, LES Check, Payday Calendar, PCS, Deployment.
- 2027 paydays on the 1st and 15th, moved earlier for weekends and federal holidays. Holiday list checked
  against the federal-holiday law by an automated test. Any payday can be overridden.
- Start Here setup checklist (Step 1-4) with Done / To do status, a clickable list of every tab with
  "what it's for" and "when to use it", and an LES map that links to the right Settings cell.
- Every tab has a "<< Start Here" link; setup tabs have "Step N of 4" and a "Next" link. Tabs are
  color-coded: set up once, look on payday, log as you go, only when it applies.
- Simple Mode: pick any payday; shows days until payday, what's coming in, the bills that check covers
  (listed by name), left to spend, spent so far, still left, a one-sentence summary and the next 3 paydays.
- Starting cash: the days before the first payday are checked against bills due before it.
- DFAS surprise buffer goal in Settings, tracked as savings goal 2 and on the Dashboard.
- Editable spending categories (30 slots) that feed every dropdown, chart and the year grid.
- Transactions: blank In/Out counts as money out; "Bill paid" and "Debt paid" links so a payment isn't
  counted twice; Bills show "Last paid" from the log.
- Paycheck Plan: spent so far and still left per payday, with OVER status.
- Dashboard: month picker, top 8 spending categories, next 3 paydays, PCS money owed and overdue,
  short paychecks left, 3 charts, and a spending-by-month grid for the year.
- Deployment Mode: deployment pays only on paydays inside the deployment months, plus per-category
  spending changes while deployed.
- PCS: optional expected-by date per reimbursement (default filed + 42 days) and a status column
  (Received / Not filed yet / Waiting / Overdue: follow up).
- LES Check tab flags any LES line that changed from last month.
- Other income can arrive monthly, twice monthly, every 2 weeks or once (3-paycheck months handled).
- Free one-page 2027 Military Payday Calendar PDF (12-month wall calendar, early paydays, 1- and
  3-payday months).
- Google-Sheets-Access.pdf with copy-link buttons from `shop_config.yaml`.
- Release script, listing drafts, FAQ, Google Sheets and manual test checklists, metrics tracker, site.

### Fixed (before release)
- The 2027 raise no longer applies to the Thu Dec 31, 2026 paycheck (that's December pay).
- PCS "Not covered so far" can't show a negative number.
- Example file: Deployment Mode is really on (a YAML `on:` key was being read as true/false).
- Advance-pay repayment counts paychecks, not calendar months. Before the fix, a 6-month repayment
  starting in July also hit the Dec 30 payday (the early Jan 1, 2028 payday), taking 13 deductions instead of 12.
