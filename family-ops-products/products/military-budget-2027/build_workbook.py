"""Build the Military Family Budget & Paycheck Planner 2027 (.xlsx).

Usage:
    python build_workbook.py            # writes EXAMPLE and BLANK files to dist/

Rules this file follows (see tests/):
  * Only allowlisted, cross-platform functions (tests/test_formulas_allowlist.py).
  * No hardcoded pay rates. Every amount is entered by the buyer.
  * Hidden helper sheets use 0 (not "") for empty dates so comparisons stay safe.
  * SUMIFS on same-shaped grids instead of heavy array math, so the file stays fast.
  * Conditional formatting only points at cells on its own sheet (Google Sheets rule).
  * Every buyer-facing label and hint comes from spec.yaml; Start Here text from docs/start_here_koi.md.
"""
from __future__ import annotations

import datetime as dt
from pathlib import Path

import yaml
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Protection, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.hyperlink import Hyperlink

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
VERSION = (ROOT / "VERSION").read_text().strip()
SPEC = yaml.safe_load((HERE / "spec.yaml").read_text())


def shop_config() -> dict:
    p = ROOT / "shop_config.yaml"
    return (yaml.safe_load(p.read_text()) or {}) if p.exists() else {}


# ------------------------------------------------------------------ style
NAVY = "1F3A5F"
INPUT_FILL = PatternFill("solid", fgColor="E8F1FB")
CALC_FILL = PatternFill("solid", fgColor="F4F6F8")
HEAD_FILL = PatternFill("solid", fgColor=NAVY)
SUB_FILL = PatternFill("solid", fgColor="DCE6F0")
NOTE_FONT = Font(italic=True, color="555555", size=10)
TITLE_FONT = Font(bold=True, size=16, color=NAVY)
HEAD_FONT = Font(bold=True, color="FFFFFF")
LINK_FONT = Font(color="1A5FB4", underline="single", bold=True)
BOLD = Font(bold=True)
HIDDEN_FONT = Font(color="FFFFFF", size=6)
THIN = Side(style="thin", color="C9D3DE")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
MONEY = '"$"#,##0.00'
MONEY0 = '"$"#,##0;-"$"#,##0;""'  # whole dollars, zero shows blank (year grid)
DATE = "mmm d, yyyy"
DATE_LONG = "ddd mmm d, yyyy"
PCT = "0.0%"
RED_FILL = PatternFill("solid", fgColor="F8D7DA")
ORANGE_FILL = PatternFill("solid", fgColor="FFE5B4")
GREEN_FILL = PatternFill("solid", fgColor="D4EDDA")
GRAY_FONT = Font(color="9AA5B1")

DISCLAIMER = " ".join(SPEC["disclaimer"].split())
EXAMPLE_NOTE = SPEC["example_note"]
TABS = {t["name"]: t for t in SPEC["tabs"]}
TAB_ORDER = [t["name"] for t in SPEC["tabs"]]
HELPER_TABS = ["Calc", "DebtCalc", "Lists"]

CORE_CATS = SPEC["core_categories"]
N_CATS = SPEC["category_slots"]
CAT_FIRST = 6                       # Settings!I6 is the first category
CAT_LAST = CAT_FIRST + N_CATS - 1   # Settings!I35
# Dropdowns use plain ranges (not names): safest for the Google Sheets import.
CAT_REF = f"Settings!$I${CAT_FIRST}:$I${CAT_LAST}"
MONTHS = [dt.date(2027, m, 1).strftime("%b %Y") for m in range(1, 13)]

N_BILLS, N_TX, N_DEBTS, N_GOALS = 60, 1000, 30, 20
N_PCS_EXP, N_PCS_REIMB = 30, 20
N_DEPLOY_CHANGES = 10
DEBT_MONTHS = 120
N_PAYDAYS = 25   # Dec 31, 2026 + 24 paydays in 2027
SIMPLE_BILL_ROWS = 12
FIRST_SERIAL, LAST_SERIAL = 43831, 49674  # 2020-01-01 .. 2035-12-31 (date validation)

# Settings rows (the tests read these)
SET_ENTITLEMENT_ROWS = list(range(10, 18))
SET_DEDUCTION_ROWS = list(range(21, 33))
SET_ALLOTMENT_ROWS = list(range(36, 39))
SET_PAY_INPUT_ROWS = (SET_ENTITLEMENT_ROWS + SET_DEDUCTION_ROWS + SET_ALLOTMENT_ROWS
                      + [42, 44, 45, 57, 58] + list(range(64, 68)))


def d(x):
    if x in (None, ""):
        return None
    return x if isinstance(x, dt.date) else dt.date.fromisoformat(str(x))


class Book:
    def __init__(self, example: dict | None):
        self.wb = Workbook()
        self.ex = example
        self.cfg = shop_config()
        self.wb.remove(self.wb.active)
        self.validations: dict = {}

    # -------------------------------------------------------------- helpers
    def name(self, name: str, ref: str):
        self.wb.defined_names[name] = DefinedName(name, attr_text=ref)

    def sheet(self, tab: str, widths: dict | None = None):
        """Create a visible tab with title, hint line, nav links, tab color and print setup."""
        spec = TABS[tab]
        ws = self.wb.create_sheet(tab)
        ws["A1"] = spec["title"]
        ws["A1"].font = TITLE_FONT
        if spec.get("hint"):
            ws["A2"] = spec["hint"]
            ws["A2"].font = NOTE_FONT
        ws.sheet_view.showGridLines = False
        ws.sheet_properties.tabColor = SPEC["colors"][spec["group"]]
        for col, w in (widths or {}).items():
            ws.column_dimensions[col].width = w
        if tab != "Start Here":
            self.link(ws["B3"], "Start Here", "<< Start Here")
            if spec.get("step"):
                ws["C3"] = f"Step {spec['step']} of 4"
                ws["C3"].font = Font(bold=True, color=SPEC["colors"]["setup"])
            if spec.get("next"):
                self.link(ws["D3"], spec["next"], f"Next: {spec['next']} >>")
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.print_options.horizontalCentered = True
        ws.page_margins.left = ws.page_margins.right = 0.4
        ws.page_margins.top = ws.page_margins.bottom = 0.5
        return ws

    @staticmethod
    def tidy_axes(chart):
        """Whole-dollar value axis, and axes that stay visible in current Excel."""
        chart.x_axis.delete = False
        chart.y_axis.delete = False
        chart.y_axis.number_format = '"$"#,##0'
        chart.y_axis.numFmt.sourceLinked = False

    @staticmethod
    def link(cell, tab: str, text: str | None = None, target: str = "A1"):
        cell.value = text or tab
        cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"'{tab}'!{target}", display=cell.value)
        cell.font = LINK_FONT
        return cell

    @staticmethod
    def inp(cell, value=None, fmt=None):
        if value not in (None, ""):
            cell.value = value
        cell.fill = INPUT_FILL
        cell.border = BOX
        cell.protection = Protection(locked=False)
        if fmt:
            cell.number_format = fmt
        return cell

    @staticmethod
    def calc(cell, formula, fmt=None, bold=False):
        cell.value = formula
        cell.border = BOX
        cell.fill = CALC_FILL
        if fmt:
            cell.number_format = fmt
        if bold:
            cell.font = BOLD
        return cell

    @staticmethod
    def header_row(ws, row, labels, start_col=2):
        for i, lab in enumerate(labels):
            c = ws.cell(row=row, column=start_col + i, value=lab)
            c.fill = HEAD_FILL
            c.font = HEAD_FONT
            c.alignment = Alignment(wrap_text=True, vertical="center")
            c.border = BOX
        ws.row_dimensions[row].height = 30

    @staticmethod
    def section(ws, row, text, col=2, span=4):
        c = ws.cell(row=row, column=col, value=text)
        c.font = Font(bold=True, color=NAVY, size=12)
        for i in range(span):
            ws.cell(row=row, column=col + i).fill = SUB_FILL

    @staticmethod
    def note(ws, ref, text):
        ws[ref] = text
        ws[ref].font = NOTE_FONT

    def dv(self, ws, ref_range: str, list_ref: str):
        key = (ws.title, "list", list_ref)
        v = self.validations.get(key)
        if v is None:
            v = DataValidation(type="list", formula1=list_ref, allow_blank=True)
            v.error = "Pick an option from the list."
            v.errorTitle = "Use the dropdown"
            v.showErrorMessage = True
            ws.add_data_validation(v)
            self.validations[key] = v
        v.add(ref_range)

    def money(self, ws, ref_range: str, allow_negative=False):
        key = (ws.title, "money", allow_negative)
        v = self.validations.get(key)
        if v is None:
            if allow_negative:
                v = DataValidation(type="decimal", operator="between", formula1="-1000000", formula2="1000000",
                                   allow_blank=True)
            else:
                v = DataValidation(type="decimal", operator="greaterThanOrEqual", formula1="0", allow_blank=True)
            v.error = "Type a number, like 1250 or 1250.50." + ("" if allow_negative else " No minus signs here.")
            v.errorTitle = "Numbers only"
            v.showErrorMessage = True
            ws.add_data_validation(v)
            self.validations[key] = v
        v.add(ref_range)

    def date_dv(self, ws, ref_range: str):
        key = (ws.title, "date")
        v = self.validations.get(key)
        if v is None:
            v = DataValidation(type="date", operator="between", formula1=str(FIRST_SERIAL),
                               formula2=str(LAST_SERIAL), allow_blank=True)
            v.error = "Type a date, like 1/15/2027."
            v.errorTitle = "Date needed"
            v.showErrorMessage = True
            ws.add_data_validation(v)
            self.validations[key] = v
        v.add(ref_range)

    def protect(self, ws):
        # No password: a guard against pasting over formulas, not a lock.
        # Review > Unprotect Sheet removes it (explained in the FAQ).
        ws.protection.sheet = True
        ws.protection.formatColumns = False
        ws.protection.formatRows = False
        ws.protection.formatCells = False

    # -------------------------------------------------------------- lists
    def build_lists(self):
        ws = self.wb.create_sheet("Lists")
        cols = {
            "A": ("Branch", SPEC["branches"]), "C": ("YesNo", ["Yes", "No"]),
            "D": ("YesNoMaybe", ["Yes", "No", "Maybe"]), "E": ("Freq", SPEC["income_frequencies"]),
            "F": ("Split", SPEC["split_options"]), "G": ("OnOff", ["Off", "On"]),
            "H": ("Method", ["Snowball", "Avalanche"]), "I": ("Months", MONTHS),
            "J": ("ReimbType", SPEC["reimbursement_types"]), "K": ("InOut", ["In", "Out"]),
        }
        self.lists = {}
        for col, (title, items) in cols.items():
            ws[f"{col}1"] = title
            for i, it in enumerate(items, start=2):
                ws[f"{col}{i}"] = it
            self.lists[title] = f"Lists!${col}${2}:${col}${len(items) + 1}"
        # Payday picker for Simple Mode: "Next payday" + one label per payday
        ws["L1"] = "PaydayPick"
        ws["L2"] = "Next payday"
        for i in range(N_PAYDAYS):
            ws[f"L{3 + i}"] = f"=TEXT('Payday Calendar'!D{5 + i},\"ddd mmm d, yyyy\")"
        self.lists["PaydayPick"] = f"Lists!$L$2:$L${2 + N_PAYDAYS}"
        self.name("PaydayLabels", f"Lists!$L$3:$L${2 + N_PAYDAYS}")
        ws["M1"] = "PlanStartMonth"
        ws["M2"] = "=DATE(YEAR(PlanStart),MONTH(PlanStart),1)"
        self.name("PlanStartMonth", "Lists!$M$2")
        ws.sheet_state = "hidden"

    # -------------------------------------------------------------- start here
    def build_start_here(self):
        ws = self.sheet("Start Here", {"A": 3, "B": 44, "C": 52, "D": 26})
        ws["A2"] = f"Version {VERSION}.  {DISCLAIMER}"
        ws["A2"].font = NOTE_FONT
        r = 4
        if self.ex:
            ws.cell(row=r, column=2, value=EXAMPLE_NOTE).font = Font(bold=True, color="B00020", size=12)
            r += 2

        # --- setup checklist with live status
        self.section(ws, r, "Your setup", span=3)
        ws.cell(row=r, column=4, value="Status").font = Font(bold=True, color=NAVY)
        status = {
            "Settings": '=IF(COUNT(Settings!$C$10:$C$17)>0,"✓ Done","To do")',
            "Bills": '=IF(COUNT(BillAmounts)>0,"✓ Done","To do")',
            "Savings": '=IF(COUNT(SavDates)>0,"✓ Done","To do")',
            "Debt": '=IF(COUNT(Debt!$C$8:$C$37)>0,"✓ Done","Optional")',
        }
        first = r + 1
        for i, step in enumerate(SPEC["setup_steps"]):
            r += 1
            self.link(ws.cell(row=r, column=2), step["tab"], f"Step {i + 1}: {step['tab']}")
            ws.cell(row=r, column=3, value=step["label"])
            c = ws.cell(row=r, column=4, value=status[step["tab"]])
            c.font = BOLD
            ws.row_dimensions[r].height = 20
        last = r
        ws.conditional_formatting.add(f"D{first}:D{last}",
                                      CellIsRule(operator="equal", formula=['"✓ Done"'], fill=GREEN_FILL))
        ws.conditional_formatting.add(f"D{first}:D{last}",
                                      CellIsRule(operator="equal", formula=['"To do"'], fill=ORANGE_FILL))
        r += 1
        todo = f'COUNTIF(D{first}:D{last},"To do")'
        ws.cell(row=r, column=3, value=f'=IF({todo}=0,"Setup done. Check Simple Mode on payday.",'
                                       f'IF({todo}=1,"1 step to go",{todo}&" steps to go"))').font = BOLD
        r += 1
        ws.cell(row=r, column=2, value="Then, on every payday:")
        self.link(ws.cell(row=r, column=3), "Simple Mode", "Open Simple Mode >>")

        # --- Koi's own words
        r += 2
        koi = ROOT / "docs" / "start_here_koi.md"
        text = koi.read_text().strip() if koi.exists() else "[KOI: write Start Here text]"
        for line in text.splitlines():
            c = ws.cell(row=r, column=2, value=line.lstrip("# ").rstrip())
            ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=4)
            c.alignment = Alignment(wrap_text=True, vertical="top")
            if line.startswith("#"):
                c.font = Font(bold=True, size=12, color=NAVY)
            ws.row_dimensions[r].height = 30 if len(line) > 95 else 16
            r += 1

        # --- table of contents
        r += 1
        self.section(ws, r, "Every tab (click a name to jump there)", span=3)
        r += 1
        self.header_row(ws, r, ["Tab", "What it's for", "When to use it"])
        for tab in TAB_ORDER[1:]:
            r += 1
            spec = TABS[tab]
            ws.cell(row=r, column=1).fill = PatternFill("solid", fgColor=SPEC["colors"][spec["group"]])
            self.link(ws.cell(row=r, column=2), tab).alignment = Alignment(vertical="top")
            ws.cell(row=r, column=3, value=spec["what"]).alignment = Alignment(wrap_text=True, vertical="top")
            ws.cell(row=r, column=4, value=spec["when"]).alignment = Alignment(wrap_text=True, vertical="top")
            ws.row_dimensions[r].height = 30
        r += 1
        legend = [("setup", "Blue tabs: fill in once"), ("check", "Green: look here on payday"),
                  ("track", "Purple: log as you go"), ("life", "Orange: only when it applies")]
        ws.cell(row=r, column=2, value="   ".join(t for _, t in legend)).font = NOTE_FONT

        # --- LES map
        r += 2
        self.section(ws, r, "Where each LES line goes (copy monthly amounts)", span=3)
        r += 1
        self.header_row(ws, r, ["On your LES (wording can differ)", "Put it in Settings"])
        for m in SPEC["les_map"]:
            r += 1
            ws.cell(row=r, column=2, value=m["les"])
            c = ws.cell(row=r, column=3)
            if m.get("row"):
                self.link(c, "Settings", m["goes"], f"C{m['row']}")
            else:
                c.value = m["goes"]
                c.font = Font(bold=True, color="B00020")
        r += 1
        ws.cell(row=r, column=2, value="Each month's actual LES lines go on the LES Check tab.").font = NOTE_FONT

        # --- help, compatibility, disclaimer
        r += 2
        video = self.cfg.get("video_url") or "[VIDEO_LINK]"
        email = self.cfg.get("support_email") or "[SUPPORT_EMAIL]"
        ws.cell(row=r, column=2, value="Setup video")
        c = ws.cell(row=r, column=3, value=video)
        if video.startswith("http"):
            c.hyperlink = video
            c.font = LINK_FONT
        r += 1
        ws.cell(row=r, column=2, value="Questions or something broken?")
        ws.cell(row=r, column=3, value=email)
        r += 1
        ws.cell(row=r, column=2, value="Works with")
        ws.cell(row=r, column=3, value=" ".join(SPEC["compatibility"].split())).alignment = Alignment(wrap_text=True)
        ws.row_dimensions[r].height = 30
        r += 2
        ws.cell(row=r, column=2, value=DISCLAIMER).font = NOTE_FONT
        ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=4)
        ws.cell(row=r, column=2).alignment = Alignment(wrap_text=True)
        ws.row_dimensions[r].height = 30
        r += 1
        ws.cell(row=r, column=2, value=f"Version {VERSION}").font = NOTE_FONT
        self.protect(ws)

    # -------------------------------------------------------------- settings
    def build_settings(self):
        ex = (self.ex or {}).get("settings", {})
        notes = SPEC["settings_notes"]
        ws = self.sheet("Settings", {"A": 2, "B": 44, "C": 18, "D": 26, "E": 16, "F": 52, "G": 3, "H": 4, "I": 24})
        if self.ex:
            ws["F1"] = EXAMPLE_NOTE
            ws["F1"].font = Font(bold=True, color="B00020")

        def row(r, label, key=None, value=None, fmt=MONEY, name=None, note=None, dv=None):
            ws.cell(row=r, column=2, value=label)
            v = ex.get(key) if key else value
            c = self.inp(ws.cell(row=r, column=3), v, fmt)
            if name:
                self.name(name, f"Settings!$C${r}")
            if note:
                ws.cell(row=r, column=6, value=note).font = NOTE_FONT
            if dv:
                self.dv(ws, f"C{r}", dv)
            elif fmt in (MONEY,):
                self.money(ws, f"C{r}")
            elif fmt in (DATE, "mmm yyyy"):
                self.date_dv(ws, f"C{r}")
            return c

        self.section(ws, 4, "Household")
        row(5, "Household name", "household", fmt=None, name="HouseholdName")
        row(6, "Branch (label only)", "branch", fmt=None, dv=self.lists["Branch"])
        row(7, "Plan start date (blank = today)", value=d(ex.get("plan_start")), fmt=DATE, note=notes["plan_start"])
        ws["B8"] = "Plan start date in use"
        self.calc(ws["C8"], '=IF(C7="",TODAY(),C7)', DATE)
        self.name("PlanStart", "Settings!$C$8")

        self.section(ws, 9, "Entitlements (monthly, from your LES)")
        ws["F9"] = "On your LES: ENTITLEMENTS column"
        ws["F9"].font = NOTE_FONT
        row(10, "Base Pay", "base_pay", name="BasePay")
        row(11, "BAH", "bah")
        row(12, "BAS", "bas")
        row(13, "COLA / OHA", "cola")
        sp = ex.get("special_pays", [["", None]] * 3)
        for i in range(3):
            r = 14 + i
            ws.cell(row=r, column=2, value=f"Special pay {i + 1} (name in column D)")
            self.inp(ws.cell(row=r, column=3), sp[i][1] if sp[i][1] else None, MONEY)
            self.money(ws, f"C{r}")
            self.inp(ws.cell(row=r, column=4), sp[i][0] or None)
        row(17, "Other entitlement", "other_entitlement")
        ws["B18"] = "Total entitlements (raise applied to Base Pay)"
        self.calc(ws["C18"], "=C10*(1+RaisePct)+SUM(C11:C17)", MONEY, bold=True)

        self.section(ws, 20, "Deductions (monthly)")
        ws["F20"] = notes["mid_month_warning"]
        ws["F20"].font = Font(bold=True, color="B00020", size=10)
        ded_labels = [("Federal tax", "federal_tax"), ("State tax", "state_tax"),
                      ("Social Security", "social_security"), ("Medicare", "medicare"),
                      ("SGLI", "sgli"), ("FSGLI", "fsgli"), ("AFRH", "afrh"),
                      ("TRICARE Dental", "tricare_dental"), ("TSP Traditional", "tsp_traditional"),
                      ("TSP Roth", "tsp_roth"), ("Debt / Recoupment", "debt_recoupment"),
                      ("Other deduction", "other_deduction")]
        deds = ex.get("deductions", {})
        for i, (lab, key) in enumerate(ded_labels):
            r = 21 + i
            ws.cell(row=r, column=2, value=lab)
            self.inp(ws.cell(row=r, column=3), deds.get(key), MONEY)
            self.money(ws, f"C{r}")
        self.name("FedTax", "Settings!$C$21")
        ws["B33"] = "Total deductions"
        self.calc(ws["C33"], "=SUM(C21:C32)", MONEY, bold=True)

        self.section(ws, 35, "Allotments (monthly)")
        al = ex.get("allotments", [["", None]] * 3)
        for i in range(3):
            r = 36 + i
            ws.cell(row=r, column=2, value=f"Allotment {i + 1} (name in column D)")
            self.inp(ws.cell(row=r, column=3), al[i][1] if al[i][1] else None, MONEY)
            self.money(ws, f"C{r}")
            self.inp(ws.cell(row=r, column=4), al[i][0] or None)
        ws["B39"] = "Total allotments"
        self.calc(ws["C39"], "=SUM(C36:C38)", MONEY, bold=True)

        self.section(ws, 41, "Pay settings")
        row(42, "2027 pay raise % (leave blank until final)", "raise_pct", fmt=PCT, name="RaisePct",
            note=notes["raise_pct"])
        pct = DataValidation(type="decimal", operator="between", formula1="0", formula2="0.5", allow_blank=True)
        pct.error, pct.errorTitle, pct.showErrorMessage = "Type the raise as a percent, like 4.5%.", "Percent", True
        ws.add_data_validation(pct)
        pct.add("C42")
        row(43, "How to split monthly net pay", value=ex.get("split") or SPEC["split_options"][0],
            fmt=None, name="SplitMode", dv=self.lists["Split"], note=notes["split"])
        row(44, "Actual mid-month net (if entering actual)", "net_mid_override")
        row(45, "Actual end-of-month net (if entering actual)", "net_end_override")
        ws["B46"] = "Monthly net military pay"
        self.calc(ws["C46"], "=C18-C33-C39", MONEY, bold=True)
        self.name("MonthlyNet", "Settings!$C$46")
        split50 = SPEC["split_options"][0]
        ws["B47"] = "Mid-month paycheck"
        self.calc(ws["C47"], f'=IF(SplitMode="{split50}",MonthlyNet/2,C44)', MONEY, bold=True)
        self.name("MidPay", "Settings!$C$47")
        ws["B48"] = "End-of-month paycheck"
        self.calc(ws["C48"], f'=IF(SplitMode="{split50}",MonthlyNet/2,C45)', MONEY, bold=True)
        self.name("EndPay", "Settings!$C$48")

        self.section(ws, 50, "Other income (spouse job, side work)", span=5)
        self.header_row(ws, 51, ["Name", "Amount each time", "How often", "First pay date"])
        oi = ex.get("other_income", [{}] * 3)
        for i in range(3):
            r = 52 + i
            o = oi[i] if i < len(oi) else {}
            self.inp(ws.cell(row=r, column=2), o.get("name") or None)
            self.inp(ws.cell(row=r, column=3), o.get("amount"), MONEY)
            self.inp(ws.cell(row=r, column=4), o.get("freq") or None)
            self.inp(ws.cell(row=r, column=5), d(o.get("first")), DATE)
            self.dv(ws, f"D{r}", self.lists["Freq"])
        self.money(ws, "C52:C54")
        self.date_dv(ws, "E52:E54")
        self.note(ws, "F52", notes["other_income"])

        self.section(ws, 56, "Cash & buffer")
        row(57, "Starting cash balance", "starting_cash", name="StartCash", note=notes["starting_cash"])
        row(58, "DFAS surprise buffer goal", "buffer_goal", name="BufferGoal", note=notes["buffer_goal"])

        self.section(ws, 60, "Deployment Mode")
        dep = ex.get("deployment", {}) or {}
        if True in dep or False in dep:
            raise ValueError('example_data.yaml: use "mode:" for Deployment Mode; YAML reads a bare on: as true')
        row(61, "Deployment Mode", value=dep.get("mode") or "Off", fmt=None, name="DeployOn", dv=self.lists["OnOff"])
        row(62, "First month of deployment pay", value=d(dep.get("start")), fmt="mmm yyyy", name="DeployStart")
        row(63, "Last month of deployment pay", value=d(dep.get("end")), fmt="mmm yyyy", name="DeployEnd")
        row(64, "HFP / IDP (monthly, from your LES)", value=dep.get("hfp_idp"), name="DeployHFP")
        row(65, "FSA (monthly, from your LES)", value=dep.get("fsa"), name="DeployFSA")
        row(66, "Other deployment pay (monthly)", value=dep.get("other"), name="DeployOther")
        row(67, "Combat-zone federal tax (optional)", value=dep.get("combat_fed_tax"),
            name="CombatFedTax", note=notes["combat_fed_tax"])
        self.link(ws["F61"], "Deployment", "See the Deployment tab >>")

        # --- categories (editable list, right side)
        self.section(ws, 4, "Your spending categories", col=8, span=2)
        self.note(ws, "H5", notes["categories"])
        ws.merge_cells("H5:I5")
        ws["H5"].alignment = Alignment(wrap_text=True, vertical="top")
        ws.row_dimensions[5].height = 30
        user_cats = (self.ex or {}).get("categories") or SPEC["default_categories"]
        for i in range(N_CATS):
            r = CAT_FIRST + i
            ws.cell(row=r, column=8, value=i + 1).font = NOTE_FONT
            c = ws.cell(row=r, column=9)
            if i < len(CORE_CATS):
                self.calc(c, CORE_CATS[i], bold=True)
            else:
                j = i - len(CORE_CATS)
                self.inp(c, user_cats[j] if j < len(user_cats) else None)
        self.name("Categories", f"Settings!$I${CAT_FIRST}:$I${CAT_LAST}")
        self.name("SavingsCat", f"Settings!$I${CAT_FIRST + 1}")

        ws.cell(row=70, column=2, value=DISCLAIMER).font = NOTE_FONT
        ws.freeze_panes = "A4"
        self.protect(ws)

    # -------------------------------------------------------------- payday calendar
    def build_paydays(self):
        ws = self.sheet("Payday Calendar",
                        {"A": 5, "B": 8, "C": 15, "D": 17, "E": 16, "F": 14, "G": 14, "H": 12,
                         "I": 14, "J": 14, "L": 19, "N": 12, "O": 12})
        self.header_row(ws, 4, ["Type", "Standard date", "Actual payday", "Your override (optional)",
                                "Period start", "Period end", "Days to next payday", "Previous payday",
                                "Next payday"], start_col=2)
        ws["A4"] = "#"
        rows = [("End", dt.date(2027, 1, 1), "=DATE(2026,12,16)", "=DATE(2026,12,31)")]
        for m in range(1, 13):
            rows.append(("Mid", dt.date(2027, m, 15), f"=DATE(2027,{m},1)", f"=DATE(2027,{m},15)"))
            nominal = dt.date(2028, 1, 1) if m == 12 else dt.date(2027, m + 1, 1)
            rows.append(("End", nominal, f"=DATE(2027,{m},16)", f"=EOMONTH(DATE(2027,{m},1),0)"))
        assert len(rows) == N_PAYDAYS
        for i, (kind, nominal, pstart, pend) in enumerate(rows):
            r = 5 + i
            ws.cell(row=r, column=1, value=i + 1)
            ws.cell(row=r, column=2, value=kind)
            self.calc(ws.cell(row=r, column=3), nominal, DATE)
            self.calc(ws.cell(row=r, column=4), f'=IF(E{r}<>"",E{r},WORKDAY(C{r}+1,-1,Holidays))', DATE_LONG,
                      bold=True)
            self.inp(ws.cell(row=r, column=5), None, DATE)
            self.calc(ws.cell(row=r, column=6), pstart, DATE)
            self.calc(ws.cell(row=r, column=7), pend, DATE)
            prev = "=DATE(2026,12,15)" if i == 0 else f"=D{r - 1}"
            nxt = "=WORKDAY(DATE(2028,1,16),-1,Holidays)" if i == len(rows) - 1 else f"=D{r + 1}"
            self.calc(ws.cell(row=r, column=9), prev, DATE)
            self.calc(ws.cell(row=r, column=10), nxt, DATE)
            self.calc(ws.cell(row=r, column=8), f"=J{r}-D{r}", "0")
        last = 4 + len(rows)
        self.date_dv(ws, f"E5:E{last}")
        pc = "'Payday Calendar'"
        self.name("PaydayDates", f"{pc}!$D$5:$D${last}")
        self.name("PaydayPrev", f"{pc}!$I$5:$I${last}")
        self.name("PaydayNext", f"{pc}!$J$5:$J${last}")
        self.name("PaydayStart", f"{pc}!$F$5:$F${last}")
        self.name("PaydayEnd", f"{pc}!$G$5:$G${last}")
        ws.conditional_formatting.add(f"D5:D{last}", FormulaRule(formula=["D5<C5"], fill=ORANGE_FILL))
        ws.conditional_formatting.add(f"E5:E{last}", FormulaRule(formula=['E5<>""'], fill=ORANGE_FILL))
        self.note(ws, f"D{last + 1}", "Orange = paid early (weekend or holiday), or a date you overrode.")

        ws["L4"] = "Holidays (observed)"
        ws["L4"].fill = HEAD_FILL
        ws["L4"].font = HEAD_FONT
        hol = yaml.safe_load((HERE / "holidays_2027.yaml").read_text())["holidays"]
        for i in range(16):
            self.inp(ws.cell(row=5 + i, column=12), d(hol[i]) if i < len(hol) else None, DATE)
        self.date_dv(ws, "L5:L20")
        self.name("Holidays", f"{pc}!$L$5:$L$20")

        ws["N4"], ws["O4"] = "Month", "Paydays"
        for c in ("N4", "O4"):
            ws[c].fill = HEAD_FILL
            ws[c].font = HEAD_FONT
        for m in range(1, 13):
            r = 4 + m
            self.calc(ws.cell(row=r, column=14), f"=DATE(2027,{m},1)", "mmm")
            self.calc(ws.cell(row=r, column=15),
                      f'=COUNTIFS(PaydayDates,">="&N{r},PaydayDates,"<="&EOMONTH(N{r},0))', "0")
        ws.conditional_formatting.add("O5:O16", CellIsRule(operator="equal", formula=["1"], fill=ORANGE_FILL))
        ws.conditional_formatting.add("O5:O16", CellIsRule(operator="equal", formula=["3"], fill=GREEN_FILL))
        self.note(ws, "N18", "Orange = 1 payday that month.")
        self.note(ws, "N19", "Green = 3 paydays that month.")
        ws.freeze_panes = "A5"
        self.protect(ws)

    # -------------------------------------------------------------- hidden calc
    def build_calc(self):
        ws = self.wb.create_sheet("Calc")
        ws["A1"] = "Helper sheet. Do not edit."
        # Other income dates (rows 3-5) and amounts (rows 8-10), 27 columns B..AB
        for i in range(3):
            r, s = 3 + i, 52 + i
            ar = 8 + i
            for k in range(27):
                col = L(2 + k)
                ws[f"{col}{r}"] = (
                    f'=IF(OR(Settings!$C${s}="",Settings!$D${s}="",Settings!$E${s}=""),0,'
                    f'IF(Settings!$D${s}="Monthly",EDATE(Settings!$E${s},{k}),'
                    f'IF(Settings!$D${s}="Twice monthly",EDATE(Settings!$E${s},INT({k}/2))+15*MOD({k},2),'
                    f'IF(Settings!$D${s}="Every 2 weeks",Settings!$E${s}+14*{k},'
                    f'IF(AND(Settings!$D${s}="One-time",{k}=0),Settings!$E${s},0)))))')
                ws[f"{col}{ar}"] = f"=IF({col}{r}=0,0,Settings!$C${s})"
        self.name("IncDates", "Calc!$B$3:$AB$5")
        self.name("IncAmts", "Calc!$B$8:$AB$10")
        # Bill due dates: rows 13..72 (one per Bills row 6..65), months Dec 2026..Jan 2028 in B..O
        ws["A12"] = "Month"
        for j in range(14):
            col = L(2 + j)
            ws[f"{col}12"] = "=DATE(2026,12,1)" if j == 0 else f"=EDATE({L(1 + j)}12,1)"
        for i in range(N_BILLS):
            r, b = 13 + i, 6 + i
            for j in range(14):
                col, acol = L(2 + j), L(17 + j)
                ws[f"{col}{r}"] = (f'=IF(OR(Bills!$C${b}="",Bills!$D${b}=""),0,'
                                   f'DATE(YEAR({col}$12),MONTH({col}$12),'
                                   f'MIN(Bills!$D${b},DAY(EOMONTH({col}$12,0)))))')
                ws[f"{acol}{r}"] = f"=IF({col}{r}=0,0,Bills!$C${b})"
            # Bills due inside the payday picked on Simple Mode (one due date per window at most)
            ws[f"AF{r}"] = (f'=IF(OR(Bills!$C${b}="",Bills!$D${b}=""),0,'
                            f'SUMIFS($B{r}:$O{r},$B{r}:$O{r},">="&SelP,$B{r}:$O{r},"<"&SelN))')
            ws[f"AG{r}"] = f'=IF(AF{r}=0,"",AF{r}+ROW()/100000)'
        end = 12 + N_BILLS
        ws["AF12"], ws["AG12"] = "Due in picked window", "Sort key"
        self.name("BillDue", f"Calc!$B$13:$O${end}")
        self.name("BillAmt", f"Calc!$Q$13:$AD${end}")
        self.name("WinDue", f"Calc!$AF$13:$AF${end}")
        self.name("WinKey", f"Calc!$AG$13:$AG${end}")

        # Single values used by Simple Mode, Dashboard and Paycheck Plan
        singles = [
            ("NextIdx", f'=MIN({N_PAYDAYS},COUNTIF(PaydayDates,"<"&TODAY())+1)'),
            ("SelIdx", f'=IF(OR(PickPayday="",PickPayday="Next payday"),NextIdx,'
                       f'IFERROR(MATCH(PickPayday,PaydayLabels,0),NextIdx))'),
            ("SelP", "=INDEX(PaydayDates,SelIdx)"),
            ("SelN", "=INDEX(PaydayNext,SelIdx)"),
            ("FirstIdx", f'=MIN({N_PAYDAYS},COUNTIF(PaydayDates,"<"&PlanStart)+1)'),
            ("FirstPay", "=INDEX(PaydayDates,FirstIdx)"),
            ("PreBills", '=SUMIFS(BillAmt,BillDue,">="&PlanStart,BillDue,"<"&FirstPay)'),
            ("PastYear", f'=IF(COUNTIF(PaydayDates,"<"&TODAY())>={N_PAYDAYS},1,0)'),
        ]
        for i, (nm, f) in enumerate(singles):
            ws[f"AH{2 + i}"] = nm
            ws[f"AI{2 + i}"] = f
            self.name(nm, f"Calc!$AI${2 + i}")

        # Top spending categories for the Dashboard month (rank via negative keys + SMALL)
        ws["AK12"], ws["AL12"], ws["AM12"] = "Category", "Spent in month", "Key"
        for i in range(N_CATS):
            r = 13 + i
            ws[f"AK{r}"] = f'=IF(Settings!$I${CAT_FIRST + i}="","",Settings!$I${CAT_FIRST + i})'
            ws[f"AL{r}"] = (f'=IF(AK{r}="",0,SUMIFS(TxAmt,TxCat,AK{r},TxDir,"<>In",'
                            f'TxDate,">="&DashMonth,TxDate,"<="&EOMONTH(DashMonth,0)))')
            ws[f"AM{r}"] = f'=IF(OR(AK{r}="",AL{r}<=0),"",-AL{r}+ROW()/1000000)'
        cend = 12 + N_CATS
        self.name("TopCatName", f"Calc!$AK$13:$AK${cend}")
        self.name("TopCatAmt", f"Calc!$AL$13:$AL${cend}")
        self.name("TopCatKey", f"Calc!$AM$13:$AM${cend}")
        ws.sheet_state = "hidden"

    # -------------------------------------------------------------- paycheck plan
    def build_plan(self):
        ws = self.sheet("Paycheck Plan",
                        {"A": 4, "B": 17, "C": 16, "D": 6, "E": 12, "F": 12, "G": 12, "H": 12, "I": 13,
                         "J": 13, "K": 12, "L": 12, "M": 13, "N": 14, "O": 13, "P": 13, "Q": 11, "S": 4})
        # Same-sheet copy of PlanStart so conditional formatting works in Google Sheets too
        ws["S4"] = "=PlanStart"
        ws["S4"].font = HIDDEN_FONT
        ws["B4"] = "Before payday 1:"
        ws["B4"].font = BOLD
        ws["C4"] = ('=IF(StartCash="","Enter your starting cash in Settings to check the days before your first '
                    'payday.","Starting cash "&TEXT(StartCash,"$#,##0")&" minus bills due before "&'
                    'TEXT(FirstPay,"mmm d")&" ("&TEXT(PreBills,"$#,##0")&") leaves")')
        self.calc(ws["N4"], '=IF(StartCash="","",StartCash-PreBills)', MONEY, bold=True)
        ws.conditional_formatting.add("N4", CellIsRule(operator="lessThan", formula=["0"], fill=RED_FILL))

        self.header_row(ws, 5, ["Payday", "Covers", "Type", "Military pay", "Deployment pay",
                                "PCS advance repay", "Other income", "Total in", "Bills before next payday",
                                "Savings", "Extra debt payment", "Deployment spending change", "Left to spend",
                                "Spent so far (logged)", "Still left", "Status"], start_col=2)
        ws.row_dimensions[5].height = 46
        ws["A5"] = "#"
        pc = "'Payday Calendar'"
        for i in range(N_PAYDAYS):
            r, p = 6 + i, 5 + i
            window = (f'AND(DeployOn="On",DeployStart<>"",DeployEnd<>"",'
                      f'{pc}!F{p}>=DATE(YEAR(DeployStart),MONTH(DeployStart),1),{pc}!F{p}<=EOMONTH(DeployEnd,0))')
            ws.cell(row=r, column=1, value=i + 1)
            self.calc(ws[f"B{r}"], f"={pc}!D{p}", DATE_LONG, bold=True)
            self.calc(ws[f"C{r}"], f'=TEXT({pc}!F{p},"mmm d")&" - "&TEXT({pc}!G{p},"mmm d")')
            self.calc(ws[f"D{r}"], f"={pc}!B{p}")
            pay = f'=IF(D{r}="Mid",MidPay,EndPay)'
            if i == 0:  # Thu Dec 31, 2026 pays Dec 16-31 at the old rate: take the raise back out
                split50 = SPEC["split_options"][0]
                pay += f'-IF(SplitMode="{split50}",Settings!$C$10*RaisePct/2,0)'
            self.calc(ws[f"E{r}"], pay, MONEY)
            self.calc(ws[f"F{r}"], f'=IF({window},(DeployHFP+DeployFSA+DeployOther)/2+'
                                   f'IF(CombatFedTax="",0,(FedTax-CombatFedTax)/2),0)', MONEY)
            self.calc(ws[f"G{r}"],
                      f'=IF(AND(AdvAmt>0,AdvMonths>0,AdvStart<>"",A{r}>=AdvIdx,A{r}<AdvIdx+AdvMonths*2),'
                      f'AdvAmt/(AdvMonths*2),0)', MONEY)
            self.calc(ws[f"H{r}"], f'=SUMIFS(IncAmts,IncDates,">"&{pc}!I{p},IncDates,"<="&B{r})', MONEY)
            self.calc(ws[f"I{r}"], f"=E{r}+F{r}-G{r}+H{r}", MONEY, bold=True)
            self.calc(ws[f"J{r}"], f'=SUMIFS(BillAmt,BillDue,">="&B{r},BillDue,"<"&{pc}!J{p})', MONEY)
            self.calc(ws[f"K{r}"], f'=IF(B{r}<PlanStart,0,SUMIFS(SavPerPay,SavDates,">="&B{r}))', MONEY)
            self.calc(ws[f"L{r}"], f"=IF(B{r}>=PlanStart,DebtExtra/2,0)", MONEY)
            self.calc(ws[f"M{r}"], f"=IF({window},DeployCost/2,0)", MONEY)
            self.calc(ws[f"N{r}"], f"=I{r}-J{r}-K{r}-L{r}-M{r}", MONEY, bold=True)
            self.calc(ws[f"O{r}"], f"=SUMIFS(TxSpend,TxPeriod,B{r})", MONEY)
            self.calc(ws[f"P{r}"], f"=N{r}-O{r}", MONEY, bold=True)
            self.calc(ws[f"Q{r}"], f'=IF(B{r}<$S$4,"Before plan",IF(N{r}<0,"SHORT",IF(P{r}<0,"OVER","OK")))')
        last = 5 + N_PAYDAYS
        for nm, col in (("PlanDates", "B"), ("PlanCovers", "C"), ("PlanIn", "I"), ("PlanBills", "J"),
                        ("PlanSav", "K"), ("PlanExtra", "L"), ("PlanDep", "M"), ("PlanLeft", "N"),
                        ("PlanSpent", "O"), ("PlanStill", "P")):
            self.name(nm, f"'Paycheck Plan'!${col}$6:${col}${last}")
        ws.conditional_formatting.add(f"B6:Q{last}", FormulaRule(formula=["$B6<$S$4"], font=GRAY_FONT))
        ws.conditional_formatting.add(f"N6:N{last}", FormulaRule(formula=["$N6<0"], fill=RED_FILL))
        ws.conditional_formatting.add(f"Q6:Q{last}", CellIsRule(operator="equal", formula=['"SHORT"'],
                                                                fill=RED_FILL))
        ws.conditional_formatting.add(f"P6:P{last}", FormulaRule(formula=["$P6<0"], fill=ORANGE_FILL))
        ws.conditional_formatting.add(f"Q6:Q{last}", CellIsRule(operator="equal", formula=['"OVER"'],
                                                                fill=ORANGE_FILL))
        ws.conditional_formatting.add(f"Q6:Q{last}", CellIsRule(operator="equal", formula=['"OK"'],
                                                                fill=GREEN_FILL))
        self.note(ws, f"B{last + 2}", "SHORT (red) = bills and savings are more than this paycheck. "
                                      "OVER (orange) = you logged more spending than was left.")
        self.note(ws, f"B{last + 3}", "Gray rows are paydays before your plan start date.")
        ws.freeze_panes = "C6"
        self.protect(ws)

    # -------------------------------------------------------------- LES check
    def build_les(self):
        ws = self.sheet("LES Check", {"A": 2, "B": 34} | {L(c): 11 for c in range(3, 15)})
        self.header_row(ws, 5, ["LES line"] + MONTHS, start_col=2)
        lines = ["Base Pay", "BAH", "BAS", "Special pays (total)", "Total deductions", "Allotments",
                 "Net pay (actual, from LES)"]
        for i, lab in enumerate(lines):
            r = 6 + i
            ws.cell(row=r, column=2, value=lab)
            for c in range(3, 15):
                self.inp(ws.cell(row=r, column=c), None, MONEY)
        self.money(ws, "C6:N12")
        ws["B13"] = "Expected net (from Settings)"
        ws["B14"] = "Actual minus expected"
        for c in range(3, 15):
            col = L(c)
            self.calc(ws[f"{col}13"], "=MonthlyNet", MONEY)
            self.calc(ws[f"{col}14"], f'=IF({col}12="","",{col}12-{col}13)', MONEY)
        self.section(ws, 16, "Flags", span=13)
        for i, lab in enumerate(lines):
            r = 17 + i
            ws.cell(row=r, column=2, value=f"{lab}: changed?")
            for c in range(3, 15):
                col, prev = L(c), L(c - 1)
                f = '=""' if c == 3 else (f'=IF(OR({col}{6 + i}="",{prev}{6 + i}=""),"",'
                                          f'IF(ABS({col}{6 + i}-{prev}{6 + i})>0.5,"CHANGED",""))')
                self.calc(ws.cell(row=r, column=c), f)
        ws["B24"] = "Net pay vs Settings"
        for c in range(3, 15):
            col = L(c)
            self.calc(ws[f"{col}24"], f'=IF({col}14="","",IF(ABS({col}14)>1,"CHECK","OK"))')
        ws.conditional_formatting.add("C17:N24", CellIsRule(operator="equal", formula=['"CHANGED"'],
                                                            fill=ORANGE_FILL))
        ws.conditional_formatting.add("C17:N24", CellIsRule(operator="equal", formula=['"CHECK"'], fill=RED_FILL))
        self.note(ws, "B26", "A flag is not an error. It means: look at this line on your LES and ask your "
                             "finance office if you don't know why it changed.")
        ws.freeze_panes = "C6"
        self.protect(ws)

    # -------------------------------------------------------------- bills
    def build_bills(self):
        ws = self.sheet("Bills", {"A": 2, "B": 28, "C": 12, "D": 9, "E": 18, "F": 9, "G": 16, "H": 18, "I": 14,
                                  "J": 28, "K": 4})
        self.header_row(ws, 5, ["Bill", "Amount", "Due day (1-31)", "Category", "Autopay?",
                                "Next due date", "Pay it from payday", "Last paid (logged)", "Notes"])
        bills = (self.ex or {}).get("bills", [])
        for i in range(N_BILLS):
            r = 6 + i
            b = bills[i] if i < len(bills) else {}
            self.inp(ws[f"B{r}"], b.get("name"))
            self.inp(ws[f"C{r}"], b.get("amount"), MONEY)
            self.inp(ws[f"D{r}"], b.get("due_day"), "0")
            self.inp(ws[f"E{r}"], b.get("category"))
            self.inp(ws[f"F{r}"], b.get("autopay"))
            self.calc(ws[f"G{r}"],
                      f'=IF(OR(C{r}="",D{r}=""),"",IF(DATE(YEAR(TODAY()),MONTH(TODAY()),'
                      f'MIN(D{r},DAY(EOMONTH(TODAY(),0))))>=TODAY(),DATE(YEAR(TODAY()),MONTH(TODAY()),'
                      f'MIN(D{r},DAY(EOMONTH(TODAY(),0)))),DATE(YEAR(EOMONTH(TODAY(),0)+1),'
                      f'MONTH(EOMONTH(TODAY(),0)+1),MIN(D{r},DAY(EOMONTH(EOMONTH(TODAY(),0)+1,0))))))', DATE)
            self.calc(ws[f"H{r}"],
                      f'=IF(G{r}="","",IFERROR(INDEX(PaydayDates,MATCH(G{r},PaydayDates,1)),"Before Dec 31, 2026"))',
                      DATE)
            self.calc(ws[f"I{r}"], f'=IF(B{r}="","",IF(SUMPRODUCT(MAX((TxBill=B{r})*TxDateN))=0,"",'
                                   f'SUMPRODUCT(MAX((TxBill=B{r})*TxDateN))))', DATE)
            self.inp(ws[f"J{r}"], b.get("notes"))
            ws[f"K{r}"] = f'=IF(G{r}="","",G{r}+ROW()/100000)'  # sort helper for Simple Mode
            ws[f"K{r}"].font = HIDDEN_FONT
        end = 5 + N_BILLS
        self.dv(ws, f"E6:E{end}", CAT_REF)
        self.dv(ws, f"F6:F{end}", self.lists["YesNo"])
        self.money(ws, f"C6:C{end}")
        dvd = DataValidation(type="whole", operator="between", formula1="1", formula2="31", allow_blank=True)
        dvd.error, dvd.errorTitle, dvd.showErrorMessage = "Enter a day from 1 to 31.", "Due day", True
        ws.add_data_validation(dvd)
        dvd.add(f"D6:D{end}")
        ws.conditional_formatting.add(f"G6:G{end}", FormulaRule(formula=['AND($G6<>"",$G6-TODAY()<=7)'],
                                                                fill=ORANGE_FILL))
        ws[f"B{end + 2}"] = "Total monthly bills"
        self.calc(ws[f"C{end + 2}"], f"=SUM(C6:C{end})", MONEY, bold=True)
        self.note(ws, f"B{end + 3}", "Orange = due in the next 7 days. Due day 31 means the last day of short months.")
        for nm, col in (("BillNames", "B"), ("BillAmounts", "C"), ("BillAutopay", "F"), ("BillNext", "G"),
                        ("BillKey", "K")):
            self.name(nm, f"Bills!${col}$6:${col}${end}")
        ws.column_dimensions["K"].hidden = True
        ws.freeze_panes = "C6"
        self.protect(ws)

    # -------------------------------------------------------------- transactions
    def build_tx(self):
        ws = self.sheet("Transactions", {"A": 2, "B": 13, "C": 30, "D": 18, "E": 12, "F": 8, "G": 22, "H": 22,
                                         "I": 16, "J": 11, "K": 4, "L": 4})
        self.header_row(ws, 5, ["Date", "Description", "Category", "Amount", "In/Out (blank = Out)",
                                "Bill paid (optional)", "Debt paid (optional)", "Pay period (payday)", "Month"])
        tx = (self.ex or {}).get("transactions", [])
        for i in range(N_TX):
            r = 6 + i
            t = tx[i] if i < len(tx) else {}
            self.inp(ws[f"B{r}"], d(t.get("date")), DATE)
            self.inp(ws[f"C{r}"], t.get("desc"))
            self.inp(ws[f"D{r}"], t.get("category"))
            self.inp(ws[f"E{r}"], t.get("amount"), MONEY)
            self.inp(ws[f"F{r}"], t.get("dir") or None)
            self.inp(ws[f"G{r}"], t.get("bill") or None)
            self.inp(ws[f"H{r}"], t.get("debt") or None)
            self.calc(ws[f"I{r}"], f'=IF(B{r}="","",IFERROR(INDEX(PaydayDates,MATCH(B{r},PaydayDates,1)),""))', DATE)
            self.calc(ws[f"J{r}"], f'=IF(B{r}="","",DATE(YEAR(B{r}),MONTH(B{r}),1))', "mmm yyyy")
            # Helpers (hidden): spending that counts against "Left to spend"; numeric date for MAX tricks
            ws[f"K{r}"] = (f'=IF(OR(B{r}="",E{r}="",F{r}="In",G{r}<>"",H{r}<>"",D{r}=SavingsCat),0,E{r})')
            ws[f"L{r}"] = f'=IF(B{r}="",0,B{r})'
            ws[f"K{r}"].font = ws[f"L{r}"].font = HIDDEN_FONT
        end = 5 + N_TX
        self.dv(ws, f"D6:D{end}", CAT_REF)
        self.dv(ws, f"F6:F{end}", self.lists["InOut"])
        self.dv(ws, f"G6:G{end}", f"Bills!$B$6:$B${5 + N_BILLS}")
        self.dv(ws, f"H6:H{end}", f"Debt!$B$8:$B${7 + N_DEBTS}")
        self.money(ws, f"E6:E{end}")
        self.date_dv(ws, f"B6:B{end}")
        for nm, col in (("TxDate", "B"), ("TxCat", "D"), ("TxAmt", "E"), ("TxDir", "F"), ("TxBill", "G"),
                        ("TxDebt", "H"), ("TxPeriod", "I"), ("TxSpend", "K"), ("TxDateN", "L")):
            self.name(nm, f"Transactions!${col}$6:${col}${end}")
        ws.column_dimensions["K"].hidden = True
        ws.column_dimensions["L"].hidden = True
        ws.freeze_panes = "C6"
        self.protect(ws)

    # -------------------------------------------------------------- debt
    def build_debt(self):
        dx = (self.ex or {}).get("debt", {})
        ws = self.sheet("Debt", {"A": 2, "B": 34, "C": 13, "D": 9, "E": 12, "F": 13, "G": 14, "H": 4, "I": 9,
                                 "J": 13, "K": 14, "L": 13})
        ws["B4"] = "Method"
        self.inp(ws["C4"], dx.get("method") or "Snowball")
        self.dv(ws, "C4", self.lists["Method"])
        self.name("DebtMethod", "Debt!$C$4")
        self.note(ws, "D4", "Snowball = smallest balance first. Avalanche = highest APR first.")
        ws["B5"] = "Extra paid toward debt each month"
        self.inp(ws["C5"], dx.get("extra_monthly"), MONEY)
        self.money(ws, "C5")
        self.name("DebtExtra", "Debt!$C$5")
        self.note(ws, "D5", "Half comes out of each paycheck on the Paycheck Plan.")
        self.header_row(ws, 7, ["Debt", "Starting balance", "APR", "Minimum payment",
                                "Payments logged", "Current balance", "", "Payoff order",
                                "Months to pay off", "Paid off by", "Interest paid"])
        debts = dx.get("debts", [])
        first, end = 8, 7 + N_DEBTS
        for i in range(N_DEBTS):
            r = 8 + i
            dd = debts[i] if i < len(debts) else {}
            self.inp(ws[f"B{r}"], dd.get("name"))
            self.inp(ws[f"C{r}"], dd.get("balance"), MONEY)
            self.inp(ws[f"D{r}"], dd.get("apr"), "0.00%")
            self.inp(ws[f"E{r}"], dd.get("minimum"), MONEY)
            self.calc(ws[f"F{r}"], f'=IF(B{r}="","",SUMIFS(TxAmt,TxDebt,B{r},TxDir,"<>In"))', MONEY)
            self.calc(ws[f"G{r}"], f'=IF(B{r}="","",MAX(0,C{r}-F{r}))', MONEY)
            ws[f"H{r}"] = (f'=IF(OR(B{r}="",G{r}=""),1E+12,IF(G{r}<=0,1E+12,'
                           f'IF(DebtMethod="Snowball",G{r},-D{r})))')
            ws[f"H{r}"].font = HIDDEN_FONT
            self.calc(ws[f"I{r}"], f'=IF(H{r}>=1E+12,"",COUNTIF($H${first}:$H${end},"<"&H{r})'
                                   f'+COUNTIF($H${first}:H{r},H{r}))', "0")
            self.calc(ws[f"J{r}"], f'=IF(I{r}="","",INDEX(DebtCalc!$NC$3:$NC$32,I{r}))', "0")
            self.calc(ws[f"K{r}"], f'=IF(J{r}="","",IF(J{r}>{DEBT_MONTHS},"10+ years",EDATE(PlanStartMonth,J{r}-1)))',
                      "mmm yyyy")
            self.calc(ws[f"L{r}"], f'=IF(I{r}="","",INDEX(DebtCalc!$ND$3:$ND$32,I{r}))', MONEY)
        self.money(ws, f"C{first}:C{end}")
        self.money(ws, f"E{first}:E{end}")
        apr = DataValidation(type="decimal", operator="between", formula1="0", formula2="1", allow_blank=True)
        apr.error, apr.errorTitle, apr.showErrorMessage = "Type the APR as a percent, like 19.99%.", "APR", True
        ws.add_data_validation(apr)
        apr.add(f"D{first}:D{end}")
        self.name("DebtNames", f"Debt!$B${first}:$B${end}")
        ws.column_dimensions["H"].hidden = True
        ws[f"B{end + 2}"] = "Debt-free month"
        self.calc(ws[f"C{end + 2}"],
                  f'=IF(COUNT(I{first}:I{end})=0,"No debts",IF(MAX(J{first}:J{end})>{DEBT_MONTHS},'
                  f'"More than 10 years",EDATE(PlanStartMonth,MAX(J{first}:J{end})-1)))', "mmm yyyy", bold=True)
        ws[f"C{end + 2}"].font = Font(bold=True, size=14, color=NAVY)
        self.name("DebtFree", f"Debt!$C${end + 2}")
        ws[f"B{end + 3}"] = "Total interest (estimate)"
        self.calc(ws[f"C{end + 3}"], f"=SUM(L{first}:L{end})", MONEY, bold=True)
        ws[f"B{end + 4}"] = "Total still owed"
        self.calc(ws[f"C{end + 4}"], f"=SUM(G{first}:G{end})", MONEY, bold=True)
        self.name("DebtOwed", f"Debt!$C${end + 4}")
        self.note(ws, f"B{end + 6}", "Estimates assume the same payments every month and monthly interest at APR/12. "
                                     "Your lender's numbers win.")
        ws.freeze_panes = "C8"
        self.protect(ws)

    def build_debt_calc(self):
        """Month-by-month payoff, debts sorted by payoff order (rank 1..30)."""
        ws = self.wb.create_sheet("DebtCalc")
        ws["A1"] = "Helper sheet. Do not edit."
        ws["A2"], ws["B2"], ws["C2"], ws["D2"], ws["E2"] = "Rank", "Row", "Start bal", "Rate/mo", "Minimum"
        dfirst, dend = 8, 7 + N_DEBTS
        T = DEBT_MONTHS
        A0, C0, E0 = 7, 7 + T, 7 + 2 * T
        ws["F1"] = "Budget"
        ws["F2"] = "=SUM(E3:E32)+DebtExtra"
        for i in range(N_DEBTS):
            r = 3 + i
            ws[f"A{r}"] = i + 1
            ws[f"B{r}"] = f"=IFERROR(MATCH(A{r},Debt!$I${dfirst}:$I${dend},0),0)"
            ws[f"C{r}"] = f"=IF(B{r}=0,0,INDEX(Debt!$G${dfirst}:$G${dend},B{r}))"
            ws[f"D{r}"] = f"=IF(B{r}=0,0,INDEX(Debt!$D${dfirst}:$D${dend},B{r})/12)"
            ws[f"E{r}"] = f"=IF(B{r}=0,0,INDEX(Debt!$E${dfirst}:$E${dend},B{r}))"
        for t in range(T):
            a, c, e = L(A0 + t), L(C0 + t), L(E0 + t)
            prev_e = "$C" if t == 0 else L(E0 + t - 1)
            ws[f"{a}1"] = f"=$F$2-(SUMPRODUCT({prev_e}3:{prev_e}32,1+$D$3:$D$32)-SUM({a}3:{a}32))"
            for i in range(N_DEBTS):
                r = 3 + i
                ws[f"{a}{r}"] = f"=MAX(0,{prev_e}{r}*(1+$D{r})-$E{r})"
                ws[f"{c}{r}"] = f"={a}{r}" if i == 0 else f"={c}{r - 1}+{a}{r}"
                ws[f"{e}{r}"] = f"={a}{r}-MIN({a}{r},MAX(0,{a}$1-({c}{r}-{a}{r})))"
        payoff_col, int_col = L(E0 + T), L(E0 + T + 1)
        assert payoff_col == "NC" and int_col == "ND", (payoff_col, int_col)
        e_first, e_last, e_prelast = L(E0), L(E0 + T - 1), L(E0 + T - 2)
        for i in range(N_DEBTS):
            r = 3 + i
            ws[f"{payoff_col}{r}"] = f'=IF(C{r}=0,"",COUNTIF({e_first}{r}:{e_last}{r},">0.005")+1)'
            ws[f"{int_col}{r}"] = f"=(C{r}+SUM({e_first}{r}:{e_prelast}{r}))*D{r}"
        ws.sheet_state = "hidden"

    # -------------------------------------------------------------- savings
    def build_savings(self):
        ws = self.sheet("Savings", {"A": 2, "B": 34, "C": 12, "D": 14, "E": 13, "F": 13, "G": 10, "H": 14, "I": 10})
        self.header_row(ws, 5, ["Goal", "Target", "Target date", "Saved so far", "Still needed",
                                "Paydays left", "Save each payday", "Progress"])
        presets = SPEC["savings_presets"]
        goals = (self.ex or {}).get("savings") or [{"name": presets[0], "target": 500}, {"name": presets[1]},
                                                    {"name": presets[2]}]
        for i in range(N_GOALS):
            r = 6 + i
            g = goals[i] if i < len(goals) else {}
            if i == 1:  # DFAS buffer: goal amount lives in Settings so there's one place to set it
                self.calc(ws[f"B{r}"], f"{presets[1]} (goal set in Settings)", bold=True)
                self.calc(ws[f"C{r}"], '=IF(BufferGoal="","",BufferGoal)', MONEY)
            else:
                self.inp(ws[f"B{r}"], g.get("name"))
                self.inp(ws[f"C{r}"], g.get("target"), MONEY)
            self.inp(ws[f"D{r}"], d(g.get("target_date")), DATE)
            self.inp(ws[f"E{r}"], g.get("saved"), MONEY)
            self.calc(ws[f"F{r}"], f'=IF(C{r}="","",MAX(0,C{r}-E{r}))', MONEY)
            self.calc(ws[f"G{r}"], f'=IF(D{r}="","",COUNTIFS(PaydayDates,">="&PlanStart,PaydayDates,"<="&D{r}))', "0")
            self.calc(ws[f"H{r}"], f'=IF(OR(C{r}="",D{r}=""),"",IF(G{r}>0,F{r}/G{r},F{r}))', MONEY, bold=True)
            self.calc(ws[f"I{r}"], f'=IF(OR(C{r}="",C{r}=0),"",MIN(1,E{r}/C{r}))', "0%")
        end = 5 + N_GOALS
        self.money(ws, f"C6:C{end}")
        self.money(ws, f"E6:E{end}")
        self.date_dv(ws, f"D6:D{end}")
        ws.conditional_formatting.add(f"I6:I{end}", CellIsRule(operator="greaterThanOrEqual", formula=["1"],
                                                               fill=GREEN_FILL))
        self.name("SavPerPay", f"Savings!$H$6:$H${end}")
        self.name("SavDates", f"Savings!$D$6:$D${end}")
        ws[f"B{end + 2}"] = "Total saved / total target"
        self.calc(ws[f"C{end + 2}"], f"=SUM(E6:E{end})", MONEY)
        self.calc(ws[f"D{end + 2}"], f"=SUM(C6:C{end})", MONEY)
        self.calc(ws[f"E{end + 2}"], f'=IF(D{end + 2}=0,"",C{end + 2}/D{end + 2})', "0%", bold=True)
        self.name("SavSaved", f"Savings!$C${end + 2}")
        self.name("SavTarget", f"Savings!$D${end + 2}")
        self.name("BufferSaved", "Savings!$E$7")
        self.note(ws, f"B{end + 4}", "Update 'Saved so far' when you move money to savings. "
                                     "A goal with no date is not split across paydays.")
        self.protect(ws)

    # -------------------------------------------------------------- PCS
    def build_pcs(self):
        p = (self.ex or {}).get("pcs", {}) or {}
        ws = self.sheet("PCS", {"A": 2, "B": 13, "C": 24, "D": 12, "E": 15, "F": 10, "G": 3, "H": 11, "I": 13,
                                "J": 13, "K": 14, "L": 13, "M": 10, "N": 13, "O": 20, "P": 3, "Q": 30, "R": 14})
        mv = p.get("move", {}) or {}
        self.section(ws, 4, "Move", span=3)
        for i, (lab, val, fmt) in enumerate([("From", mv.get("from"), None), ("To", mv.get("to"), None),
                                             ("Report date", d(mv.get("report_date")), DATE)]):
            ws.cell(row=5 + i, column=2, value=lab)
            self.inp(ws.cell(row=5 + i, column=3), val, fmt)
        self.date_dv(ws, "C7")
        self.section(ws, 9, "Money you spent", span=5)
        self.header_row(ws, 10, ["Date", "Out-of-pocket item", "Amount", "Reimbursable?", "Receipt saved?"])
        exp = p.get("expenses") or []
        for i in range(N_PCS_EXP):
            r = 11 + i
            e = exp[i] if i < len(exp) else {}
            self.inp(ws[f"B{r}"], d(e.get("date")), DATE)
            self.inp(ws[f"C{r}"], e.get("item"))
            self.inp(ws[f"D{r}"], e.get("amount"), MONEY)
            self.inp(ws[f"E{r}"], e.get("reimbursable"))
            self.inp(ws[f"F{r}"], e.get("receipt"))
        e_end = 10 + N_PCS_EXP
        self.dv(ws, f"E11:E{e_end}", self.lists["YesNoMaybe"])
        self.dv(ws, f"F11:F{e_end}", self.lists["YesNo"])
        self.money(ws, f"D11:D{e_end}")
        self.date_dv(ws, f"B11:B{e_end}")
        ws.conditional_formatting.add(f"F11:F{e_end}", CellIsRule(operator="equal", formula=['"No"'],
                                                                  fill=ORANGE_FILL))

        self.section(ws, 9, "Money owed back to you", col=8, span=8)
        self.header_row(ws, 10, ["Type", "Amount you expect", "Date filed", "Your expected date (optional)",
                                 "Expected by", "Received?", "Amount received", "Status"], start_col=8)
        reimb = p.get("reimbursements") or []
        for i in range(N_PCS_REIMB):
            r = 11 + i
            rb = reimb[i] if i < len(reimb) else {}
            self.inp(ws[f"H{r}"], rb.get("type"))
            self.inp(ws[f"I{r}"], rb.get("amount"), MONEY)
            self.inp(ws[f"J{r}"], d(rb.get("filed")), DATE)
            self.inp(ws[f"K{r}"], d(rb.get("expected")), DATE)
            self.calc(ws[f"L{r}"], f'=IF(K{r}<>"",K{r},IF(J{r}="","",J{r}+42))', DATE)
            self.inp(ws[f"M{r}"], rb.get("received"))
            self.inp(ws[f"N{r}"], rb.get("received_amount"), MONEY)
            self.calc(ws[f"O{r}"], f'=IF(AND(H{r}="",I{r}=""),"",IF(M{r}="Yes","Received",IF(J{r}="",'
                                   f'"Not filed yet",IF(TODAY()>L{r},"Overdue: follow up","Waiting"))))')
        r_end = 10 + N_PCS_REIMB
        self.dv(ws, f"H11:H{r_end}", self.lists["ReimbType"])
        self.dv(ws, f"M11:M{r_end}", self.lists["YesNo"])
        self.money(ws, f"I11:I{r_end}")
        self.money(ws, f"N11:N{r_end}")
        self.date_dv(ws, f"J11:K{r_end}")
        ws.conditional_formatting.add(f"O11:O{r_end}", CellIsRule(operator="equal", formula=['"Overdue: follow up"'],
                                                                  fill=RED_FILL))
        ws.conditional_formatting.add(f"O11:O{r_end}", CellIsRule(operator="equal", formula=['"Received"'],
                                                                  fill=GREEN_FILL))
        self.note(ws, f"H{r_end + 1}", "Expected by = filed date + 6 weeks unless you type your own date. "
                                       "Claims often take 2-6 weeks.")
        self.note(ws, f"B{e_end + 1}", "Orange = no receipt saved yet.")

        adv = p.get("advance", {}) or {}
        self.section(ws, 4, "Advance pay", col=17, span=2)
        for i, (lab, val, fmt, nm) in enumerate([
                ("Advance amount", adv.get("amount"), MONEY, "AdvAmt"),
                ("Months to repay", adv.get("months"), "0", "AdvMonths"),
                ("First repayment payday", d(adv.get("start")), DATE, "AdvStart")]):
            ws.cell(row=5 + i, column=17, value=lab)
            self.inp(ws.cell(row=5 + i, column=18), val, fmt)
            self.name(nm, f"PCS!$R${5 + i}")
        self.money(ws, "R5")
        self.date_dv(ws, "R7")
        ws["Q8"] = "Taken out of each paycheck"
        self.calc(ws["R8"], '=IF(OR(R5="",R6="",R6=0),0,R5/(R6*2))', MONEY, bold=True)
        ws["Q9"] = "First repayment is payday #"
        self.calc(ws["R9"], '=COUNTIF(PaydayDates,"<"&IF(R7="",0,R7))+1', "0")
        self.name("AdvIdx", "PCS!$R$9")
        self.section(ws, 11, "Summary", col=17, span=2)
        summ = [("Spent out of pocket", f"=SUM(D11:D{e_end})"),
                ("Expecting back", f"=SUM(I11:I{r_end})"),
                ("Received so far", f'=SUMIFS(N11:N{r_end},M11:M{r_end},"Yes")'),
                ("Still owed to you", "=R13-R14"),
                ("Not covered so far", "=MAX(0,R12-R13)")]
        for i, (lab, f) in enumerate(summ):
            ws.cell(row=12 + i, column=17, value=lab)
            self.calc(ws.cell(row=12 + i, column=18), f, MONEY, bold=True)
        self.name("PcsOwed", "PCS!$R$15")
        ws["Q17"] = "Claims overdue"
        self.calc(ws["R17"], f'=COUNTIF(O11:O{r_end},"Overdue: follow up")', "0", bold=True)
        self.name("PcsOverdue", "PCS!$R$17")
        ws.conditional_formatting.add("R17", CellIsRule(operator="greaterThan", formula=["0"], fill=RED_FILL))
        self.note(ws, "Q19", "Repayment shows on the Paycheck Plan.")
        self.protect(ws)

    # -------------------------------------------------------------- deployment
    def build_deployment(self):
        dep = ((self.ex or {}).get("settings", {}).get("deployment") or {})
        ws = self.sheet("Deployment", {"A": 2, "B": 18, "C": 16, "D": 16, "E": 16, "F": 16, "G": 3, "H": 22, "I": 16})
        self.calc(ws["B4"], '=IF(DeployOn="On","Deployment Mode is ON: "&IF(DeployStart="","(set first month)",'
                            'TEXT(DeployStart,"mmm yyyy"))&" to "&IF(DeployEnd="","(set last month)",'
                            'TEXT(DeployEnd,"mmm yyyy")),"Deployment Mode is off. Turn it on in Settings.")',
                  bold=True)
        ws["B4"].border = Border()
        ws["B4"].fill = PatternFill()
        self.link(ws["F4"], "Settings", "Open Settings >>", "C61")
        self.header_row(ws, 6, ["Payday", "Covers", "Deployment pay", "Spending change", "Total in"])
        for i in range(N_PAYDAYS):
            r, pr = 7 + i, 6 + i
            self.calc(ws[f"B{r}"], f"='Paycheck Plan'!B{pr}", DATE)
            self.calc(ws[f"C{r}"], f"='Paycheck Plan'!C{pr}")
            self.calc(ws[f"D{r}"], f"='Paycheck Plan'!F{pr}", MONEY)
            self.calc(ws[f"E{r}"], f"='Paycheck Plan'!M{pr}", MONEY)
            self.calc(ws[f"F{r}"], f"='Paycheck Plan'!I{pr}", MONEY)
        ws.conditional_formatting.add(f"B7:F{6 + N_PAYDAYS}", FormulaRule(formula=["OR($D7<>0,$E7<>0)"],
                                                                         fill=GREEN_FILL))
        self.header_row(ws, 6, ["Spending change while deployed", "Per month (+ more, - less)"], start_col=8)
        changes = dep.get("budget_changes") or []
        for i in range(N_DEPLOY_CHANGES):
            r = 7 + i
            ch = changes[i] if i < len(changes) else {}
            self.inp(ws[f"H{r}"], ch.get("category"))
            self.inp(ws[f"I{r}"], ch.get("monthly"), MONEY)
        cend = 6 + N_DEPLOY_CHANGES
        self.dv(ws, f"H7:H{cend}", CAT_REF)
        self.money(ws, f"I7:I{cend}", allow_negative=True)
        ws[f"H{cend + 1}"] = "Total change per month"
        ws[f"H{cend + 1}"].font = BOLD
        self.calc(ws[f"I{cend + 1}"], f"=SUM(I7:I{cend})", MONEY, bold=True)
        self.name("DeployCost", f"Deployment!$I${cend + 1}")
        self.note(ws, f"H{cend + 2}", "Minus = you spend less. Plus = you spend more.")
        self.note(ws, f"H{cend + 3}", "Half lands on each payday in the window.")
        self.note(ws, f"B{9 + N_PAYDAYS}", "Combat-zone tax changes only show if you enter them in Settings. "
                                           "This planner does not decide tax treatment.")
        self.protect(ws)

    # -------------------------------------------------------------- simple mode
    def build_simple(self):
        ws = self.sheet("Simple Mode", {"A": 2, "B": 36, "C": 28, "D": 18, "E": 14})
        big = Font(bold=True, size=18, color=NAVY)
        ws["B5"] = "Show paycheck"
        ws["B5"].font = Font(bold=True, size=12)
        self.inp(ws["C5"], "Next payday")
        ws["C5"].font = Font(bold=True, size=12)
        self.dv(ws, "C5", self.lists["PaydayPick"])
        self.name("PickPayday", "'Simple Mode'!$C$5")
        self.note(ws, "D5", "Pick a date to look ahead.")

        rows = [
            (7, "Payday", "=SelP", DATE_LONG, big),
            (8, "Covers", "=INDEX(PlanCovers,SelIdx)", None, Font(size=12)),
            (9, "Coming in", "=INDEX(PlanIn,SelIdx)", MONEY, big),
            (10, "Bills due before the next payday", "=INDEX(PlanBills,SelIdx)", MONEY, big),
            (11, "Savings + extra debt payment", "=INDEX(PlanSav,SelIdx)+INDEX(PlanExtra,SelIdx)", MONEY, big),
            (12, '=IF(DeployOn="On","Deployment spending change","")',
             '=IF(DeployOn="On",INDEX(PlanDep,SelIdx),"")', MONEY, big),
            (13, "LEFT TO SPEND", "=INDEX(PlanLeft,SelIdx)", MONEY, Font(bold=True, size=24, color=NAVY)),
            (14, "Spent so far (logged)", "=INDEX(PlanSpent,SelIdx)", MONEY, Font(size=14)),
            (15, "Still left", "=INDEX(PlanStill,SelIdx)", MONEY, Font(bold=True, size=16, color=NAVY)),
            (16, "On track?", '=IF(C9=0,"",IF(C13<0,"No: this paycheck is short",IF(C15<0,'
                              '"No: spent more than planned","Yes")))', None, Font(bold=True, size=14)),
        ]
        for r, lab, f, fmt, font in rows:
            ws[f"B{r}"] = lab
            ws[f"B{r}"].font = Font(size=14, bold=(r == 13))
            self.calc(ws[f"C{r}"], f, fmt)
            ws[f"C{r}"].font = font
            ws.row_dimensions[r].height = 34 if r == 13 else 26
        ws["D7"] = ('=IF(SelP=TODAY(),"Today!",IF(SelP-TODAY()=1,"Tomorrow",IF(SelP>TODAY(),'
                    '"in "&(SelP-TODAY())&" days",(TODAY()-SelP)&" days ago")))')
        ws["D7"].font = Font(bold=True, size=12, color="2E8B57")
        ws.conditional_formatting.add("C13", CellIsRule(operator="lessThan", formula=["0"], fill=RED_FILL))
        ws.conditional_formatting.add("C13", CellIsRule(operator="greaterThan", formula=["0"], fill=GREEN_FILL))
        ws.conditional_formatting.add("C15", CellIsRule(operator="lessThan", formula=["0"], fill=ORANGE_FILL))
        ws.conditional_formatting.add("C16", CellIsRule(operator="equal", formula=['"Yes"'], fill=GREEN_FILL))

        # Plain-English summary
        ws["B18"] = ('=IF(C9=0,"Enter your pay on the Settings tab (Step 1) to see this paycheck.",'
                     'IF(C13<0,"Heads up: this paycheck is short by "&TEXT(-C13,"$#,##0")&'
                     '". See the Paycheck Plan tab.","On "&TEXT(SelP,"mmm d")&" you get "&TEXT(C9,"$#,##0")&'
                     '". After bills, savings and debt, you have "&TEXT(C13,"$#,##0")&" to spend until "&'
                     'TEXT(SelN,"mmm d")&"."))')
        ws["B18"].font = Font(bold=True, size=13, color=NAVY)
        ws["B18"].alignment = Alignment(wrap_text=True, vertical="center")
        ws["B18"].fill = SUB_FILL
        ws.merge_cells("B18:E18")
        ws.row_dimensions[18].height = 52
        ws["B19"] = f'=IF(PastYear=1,"This planner covers paydays through Dec 30, 2027.","")'
        ws["B19"].font = NOTE_FONT

        # Bills this paycheck must cover
        self.section(ws, 21, "Bills to pay from this paycheck", span=4)
        self.header_row(ws, 22, ["Bill", "Due", "Amount", "Autopay?"])
        for k in range(1, SIMPLE_BILL_ROWS + 1):
            r = 22 + k
            key = f"IFERROR(SMALL(WinKey,{k}),0)"
            pos = f"MATCH({key},WinKey,0)"
            self.calc(ws[f"B{r}"], f'=IF({key}=0,"",INDEX(BillNames,{pos}))')
            self.calc(ws[f"C{r}"], f'=IF({key}=0,"",INDEX(WinDue,{pos}))', "ddd mmm d")
            self.calc(ws[f"D{r}"], f'=IF({key}=0,"",INDEX(BillAmounts,{pos}))', MONEY)
            self.calc(ws[f"E{r}"], f'=IF({key}=0,"",INDEX(BillAutopay,{pos}))')
        r = 23 + SIMPLE_BILL_ROWS
        ws[f"B{r}"] = (f'=IF(COUNT(WinKey)=0,"No bills due before the next payday.",IF(COUNT(WinKey)>'
                       f'{SIMPLE_BILL_ROWS},"+ "&(COUNT(WinKey)-{SIMPLE_BILL_ROWS})&" more on the Bills tab",""))')
        ws[f"B{r}"].font = NOTE_FONT

        # The next 3 paydays after the one shown
        r0 = r + 2
        self.section(ws, r0, "Coming up", span=4)
        self.header_row(ws, r0 + 1, ["Payday", "Coming in", "Left to spend"])
        for k in range(1, 4):
            r = r0 + 1 + k
            idx = f"SelIdx+{k}"
            self.calc(ws[f"B{r}"], f'=IF({idx}>{N_PAYDAYS},"",INDEX(PlanDates,{idx}))', DATE_LONG)
            self.calc(ws[f"C{r}"], f'=IF({idx}>{N_PAYDAYS},"",INDEX(PlanIn,{idx}))', MONEY)
            self.calc(ws[f"D{r}"], f'=IF({idx}>{N_PAYDAYS},"",INDEX(PlanLeft,{idx}))', MONEY)
        ws.conditional_formatting.add(f"D{r0 + 2}:D{r0 + 4}", CellIsRule(operator="lessThan", formula=["0"],
                                                                         fill=RED_FILL))
        self.protect(ws)

    # -------------------------------------------------------------- dashboard
    def build_dashboard(self):
        ws = self.sheet("Dashboard", {"A": 2, "B": 30, "C": 16, "D": 3, "E": 30, "F": 18, "G": 3}
                        | {L(c): 10 for c in range(8, 16)})
        if self.ex:
            ws["E1"] = EXAMPLE_NOTE
            ws["E1"].font = Font(bold=True, color="B00020")
        ws["B4"] = "Month"
        ws["B4"].font = Font(bold=True, size=12)
        self.inp(ws["C4"], "Jan 2027")
        ws["C4"].font = Font(bold=True, size=12)
        self.dv(ws, "C4", self.lists["Months"])
        ws["B5"] = "Month start"
        self.calc(ws["C5"], f'=DATE(2027,IFERROR(MATCH(C4,{self.lists["Months"]},0),1),1)', DATE)
        self.name("DashMonth", "Dashboard!$C$5")
        self.header_row(ws, 7, ["This month", "Amount"])
        stats = [
            ("Planned income (paydays)", '=SUMIFS(PlanIn,PlanDates,">="&C5,PlanDates,"<="&EOMONTH(C5,0))'),
            ("Money in (logged)", '=SUMIFS(TxAmt,TxDir,"In",TxDate,">="&C5,TxDate,"<="&EOMONTH(C5,0))'),
            ("Money out (logged)", '=SUMIFS(TxAmt,TxDir,"<>In",TxDate,">="&C5,TxDate,"<="&EOMONTH(C5,0))'),
            ("In minus out", "=C9-C10"),
        ]
        for i, (lab, f) in enumerate(stats):
            ws[f"B{8 + i}"] = lab
            self.calc(ws[f"C{8 + i}"], f, MONEY)
        ws["C11"].font = BOLD
        ws.conditional_formatting.add("C11", CellIsRule(operator="lessThan", formula=["0"], fill=RED_FILL))

        self.header_row(ws, 13, ["Top spending this month", "Amount"])
        for k in range(1, 9):
            r = 13 + k
            key = f"IFERROR(SMALL(TopCatKey,{k}),0)"
            self.calc(ws[f"B{r}"], f'=IF({key}=0,"",INDEX(TopCatName,MATCH({key},TopCatKey,0)))')
            self.calc(ws[f"C{r}"], f'=IF({key}=0,0,INDEX(TopCatAmt,MATCH({key},TopCatKey,0)))', MONEY)
        self.note(ws, "B22", "Spending logged on Transactions. Bills and debt payments count once you log them.")

        self.header_row(ws, 7, ["At a glance", ""], start_col=5)
        nxt = [("Next payday", "=INDEX(PaydayDates,NextIdx)", DATE_LONG),
               ("Left to spend that payday", "=INDEX(PlanLeft,NextIdx)", MONEY),
               ("Payday after that", f'=IF(NextIdx+1>{N_PAYDAYS},"",INDEX(PaydayDates,NextIdx+1))', DATE_LONG),
               ("Third payday", f'=IF(NextIdx+2>{N_PAYDAYS},"",INDEX(PaydayDates,NextIdx+2))', DATE_LONG),
               ("Debt-free month", "=DebtFree", "mmm yyyy"),
               ("Debt still owed", "=DebtOwed", MONEY),
               ("Savings progress (all goals)", '=IF(SavTarget=0,"",SavSaved/SavTarget)', "0%"),
               ("DFAS buffer saved", '=IF(BufferSaved="",0,BufferSaved)', MONEY),
               ("DFAS buffer goal", '=IF(BufferGoal="","",BufferGoal)', MONEY),
               ("PCS money still owed to you", "=PcsOwed", MONEY),
               ("PCS claims overdue", "=PcsOverdue", "0"),
               ("Short paychecks left in 2027", '=COUNTIFS(PlanLeft,"<0",PlanDates,">="&TODAY())', "0")]
        for i, (lab, f, fmt) in enumerate(nxt):
            ws[f"E{8 + i}"] = lab
            ws[f"E{8 + i}"].alignment = Alignment(vertical="center")
            self.calc(ws[f"F{8 + i}"], f, fmt).alignment = Alignment(vertical="center")
        ws.conditional_formatting.add("F9", CellIsRule(operator="lessThan", formula=["0"], fill=RED_FILL))
        ws.conditional_formatting.add("F18:F19", CellIsRule(operator="greaterThan", formula=["0"], fill=ORANGE_FILL))

        ch = BarChart()
        ch.type = "col"
        ch.title = "This month: planned vs logged"
        ch.add_data(Reference(ws, min_col=3, min_row=8, max_row=10), titles_from_data=False)
        ch.set_categories(Reference(ws, min_col=2, min_row=8, max_row=10))
        ch.legend = None
        ch.height, ch.width = 7, 13
        self.tidy_axes(ch)
        ws.add_chart(ch, "H4")
        ch2 = BarChart()
        ch2.type = "bar"
        ch2.title = "Top spending this month"
        ch2.add_data(Reference(ws, min_col=3, min_row=14, max_row=21), titles_from_data=False)
        ch2.set_categories(Reference(ws, min_col=2, min_row=14, max_row=21))
        ch2.y_axis.scaling.orientation = "minMax"
        ch2.x_axis.scaling.orientation = "maxMin"  # biggest at the top
        ch2.y_axis.crosses = "max"  # keeps the $ axis at the bottom once the bars are flipped
        ch2.legend = None
        ch2.height, ch2.width = 7, 13
        self.tidy_axes(ch2)
        ws.add_chart(ch2, "H19")
        plan = self.wb["Paycheck Plan"]
        ch3 = BarChart()
        ch3.type = "col"
        ch3.title = "Left to spend, every 2027 payday"
        ch3.add_data(Reference(plan, min_col=14, min_row=6, max_row=5 + N_PAYDAYS), titles_from_data=False)
        ch3.set_categories(Reference(plan, min_col=2, min_row=6, max_row=5 + N_PAYDAYS))
        ch3.legend = None
        ch3.height, ch3.width = 8, 17
        self.tidy_axes(ch3)
        ch3.x_axis.number_format = "mmm d"
        ch3.x_axis.numFmt.sourceLinked = False
        ws.add_chart(ch3, "B24")

        # Year at a glance: spending by category by month
        g0 = 42
        self.section(ws, g0, "Spending by month (logged on Transactions)", span=14)
        self.header_row(ws, g0 + 1, ["Category"] + [m[:3] for m in MONTHS] + ["Total"])
        for i in range(N_CATS):
            r = g0 + 2 + i
            src = f"Settings!$I${CAT_FIRST + i}"
            self.calc(ws[f"B{r}"], f'=IF({src}="","",{src})')
            for m in range(12):
                col = L(3 + m)
                self.calc(ws[f"{col}{r}"],
                          f'=IF($B{r}="","",SUMIFS(TxAmt,TxCat,$B{r},TxDir,"<>In",'
                          f'TxDate,">="&DATE(2027,{m + 1},1),TxDate,"<="&EOMONTH(DATE(2027,{m + 1},1),0)))', MONEY0)
            self.calc(ws[f"O{r}"], f'=IF($B{r}="","",SUM(C{r}:N{r}))', MONEY0, bold=True)
        tr = g0 + 2 + N_CATS
        ws[f"B{tr}"] = "Total spent"
        ws[f"B{tr}"].font = BOLD
        for m in range(13):
            col = L(3 + m)
            self.calc(ws[f"{col}{tr}"], f"=SUM({col}{g0 + 2}:{col}{tr - 1})", MONEY0, bold=True)
        self.note(ws, f"B{tr + 2}", DISCLAIMER)
        self.protect(ws)

    # -------------------------------------------------------------- build
    def build(self) -> Workbook:
        self.build_lists()
        self.build_start_here()
        self.build_settings()
        self.build_paydays()
        self.build_calc()
        self.build_plan()
        self.build_les()
        self.build_bills()
        self.build_tx()
        self.build_debt()
        self.build_debt_calc()
        self.build_savings()
        self.build_pcs()
        self.build_deployment()
        self.build_simple()
        self.build_dashboard()
        self.wb._sheets = [self.wb[n] for n in TAB_ORDER + HELPER_TABS]
        self.wb.active = 0
        return self.wb


def build_all(out_dir: Path | None = None, example_path: Path | None = None) -> dict[str, Path]:
    out_dir = out_dir or HERE / "dist"
    out_dir.mkdir(parents=True, exist_ok=True)
    example = yaml.safe_load((example_path or HERE / "example_data.yaml").read_text())
    paths = {}
    for label, data in (("EXAMPLE", example), ("BLANK", None)):
        p = out_dir / f"Military-Family-Budget-2027-{label}-v{VERSION}.xlsx"
        Book(data).build().save(p)
        paths[label] = p
    return paths


if __name__ == "__main__":
    for k, v in build_all().items():
        print(k, v)
