"""Every formula may only use functions that work in Excel desktop, Excel mobile,
older Excel and Google Sheets. Fails on anything else."""
import re

import openpyxl
import pytest

ALLOW = set("""SUM SUMIF SUMIFS SUMPRODUCT COUNT COUNTA COUNTIF COUNTIFS AVERAGE MIN MAX ROUND ROUNDUP
ROUNDDOWN ABS IF IFERROR AND OR NOT INDEX MATCH VLOOKUP DATE YEAR MONTH DAY EOMONTH EDATE WEEKDAY
WORKDAY NETWORKDAYS TODAY TEXT LEN ISBLANK ISNUMBER CONCATENATE INT MOD SMALL ROW""".split())
# INT, MOD, SMALL and ROW were added to the original allowlist: all four exist in every Excel
# version since 2007 and in Google Sheets, and none are volatile.
BANNED = set("""QUERY IMPORTRANGE IMPORTHTML IMPORTXML IMPORTDATA IMPORTFEED REGEXMATCH REGEXEXTRACT
REGEXREPLACE SPARKLINE GOOGLEFINANCE GOOGLETRANSLATE DETECTLANGUAGE FLATTEN COUNTUNIQUEIFS ISEMAIL
ISURL ISDATE EPOCHTODATE ARRAYFORMULA FILTER SORT UNIQUE SEQUENCE XLOOKUP LET LAMBDA MAP BYROW
TEXTJOIN IFS SWITCH MAXIFS MINIFS INDIRECT OFFSET""".split())

FUNC = re.compile(r"([A-Z][A-Z0-9\.]*)\s*\(")
STRING = re.compile(r'"[^"]*"')


def all_formulas(path):
    wb = openpyxl.load_workbook(path)
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith("="):
                    yield wb, ws.title, c.coordinate, c.value


@pytest.mark.parametrize("label", ["EXAMPLE", "BLANK"])
def test_only_allowed_functions(built, label):
    bad = []
    sheetnames = None
    for wb, sheet, coord, f in all_formulas(built[label]):
        sheetnames = sheetnames or set(wb.sheetnames)
        body = STRING.sub('""', f)
        for fn in FUNC.findall(body):
            fn = fn.replace("_XLFN.", "")
            if fn in BANNED or fn not in ALLOW:
                bad.append(f"{sheet}!{coord}: {fn}")
        if "#REF!" in f:
            bad.append(f"{sheet}!{coord}: #REF!")
        for ref_sheet in re.findall(r"'([^']+)'!|([A-Za-z][A-Za-z0-9]*)!", body):
            name = ref_sheet[0] or ref_sheet[1]
            if name not in sheetnames:
                bad.append(f"{sheet}!{coord}: missing sheet {name}")
    assert bad == [], bad[:20]


@pytest.mark.parametrize("label", ["EXAMPLE", "BLANK"])
def test_no_macros_checkboxes_or_external_links(built, label):
    p = built[label]
    assert p.suffix == ".xlsx"
    import zipfile
    names = zipfile.ZipFile(p).namelist()
    assert not any("vbaProject" in n or "externalLink" in n or "pivot" in n.lower() for n in names)


def test_no_hardcoded_pay_rates_in_blank(built):
    """The BLANK file must have no numbers in any pay input."""
    import build_workbook
    wb = openpyxl.load_workbook(built["BLANK"])
    ws = wb["Settings"]
    for r in build_workbook.SET_PAY_INPUT_ROWS:
        assert ws[f"C{r}"].value in (None, ""), f"Settings!C{r} = {ws[f'C{r}'].value}"
    dep = wb["Deployment"]
    assert all(dep[f"I{r}"].value in (None, "") for r in range(7, 17))


def test_no_number_constants_hide_in_formulas(built):
    """Pay math must come from cells, never from a number typed into a formula (e.g. =C10*1.045)."""
    wb = openpyxl.load_workbook(built["BLANK"])
    money_words = re.compile(r"\d{3,}(?:\.\d+)?")
    allowed = {"1000000", "100000", "2026", "2027", "2028", "120"}
    bad = []
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith("="):
                    body = STRING.sub('""', c.value)
                    body = re.sub(r"\$?[A-Z]{1,3}\$?\d+", "", body)  # drop cell refs like $C$10
                    for num in money_words.findall(body):
                        if num not in allowed and not num.startswith("1E"):
                            bad.append(f"{ws.title}!{c.coordinate}: {num}")
    assert bad == [], bad[:20]
