"""The workbook must show no errors and must agree with reference_model.py."""
import copy
import datetime as dt

import pytest
import build_workbook
from conftest import build_variant, load_example

import reference_model as ref

ERRORS = ("#VALUE!", "#N/A", "#DIV/0!", "#NAME?", "#REF!", "#NUM!", "Err:", "#NULL!")
VISIBLE = build_workbook.TAB_ORDER
HELPERS = build_workbook.HELPER_TABS


def as_date(v):
    return v.date() if isinstance(v, dt.datetime) else v


def scan_errors(wb):
    bad = []
    for name in VISIBLE + HELPERS:
        for row in wb[name].iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith(ERRORS):
                    bad.append(f"{name}!{c.coordinate}={c.value}")
    return bad


def test_example_has_no_errors(recalced_example):
    assert scan_errors(recalced_example) == []


def test_blank_has_no_errors(recalced_blank):
    assert scan_errors(recalced_blank) == []


def check_plan(wb, data):
    ws = wb["Paycheck Plan"]
    expected = ref.plan(data)
    for i, e in enumerate(expected):
        r = 6 + i
        assert as_date(ws[f"B{r}"].value) == e["date"]
        got = dict(mil=ws[f"E{r}"].value + ws[f"F{r}"].value - ws[f"G{r}"].value,
                   other=ws[f"H{r}"].value, bills=ws[f"J{r}"].value, savings=ws[f"K{r}"].value,
                   extra=ws[f"L{r}"].value, dep_change=ws[f"M{r}"].value, left=ws[f"N{r}"].value,
                   spent=ws[f"O{r}"].value, still=ws[f"P{r}"].value)
        for k, v in got.items():
            assert v == pytest.approx(e[k], abs=0.01), (r, k, v, e[k])


def check_debt(wb, data):
    per, free, total_int = ref.debt_payoff(data)
    ws = wb["Debt"]
    for r in range(8, 38):
        name = ws[f"B{r}"].value
        if name in per:
            assert ws[f"I{r}"].value == per[name]["order"], name
            months = ws[f"J{r}"].value
            assert abs(months - per[name]["payoff_month"]) <= 1, (name, months, per[name])
            assert ws[f"L{r}"].value == pytest.approx(per[name]["interest"], rel=0.01, abs=1)
    return free


def check_pcs(wb, data):
    s = ref.pcs_summary(data)
    ws = wb["PCS"]
    got = dict(spent=ws["R12"].value, expected=ws["R13"].value, received=ws["R14"].value,
               owed=ws["R15"].value, unreimbursed=ws["R16"].value)
    for k in s:
        assert got[k] == pytest.approx(s[k], abs=0.01), k


def test_example_matches_reference(recalced_example):
    data = load_example()
    check_plan(recalced_example, data)
    check_debt(recalced_example, data)
    check_pcs(recalced_example, data)


def test_debt_payment_logged_lowers_balance(recalced_example):
    ws = recalced_example["Debt"]
    assert ws["B8"].value == "Store card (example)"
    assert ws["G8"].value == pytest.approx(900 - 150)


# ---------------------------------------------------------------- edge cases
def test_edge_zero_debts(tmp_path):
    data = load_example()
    data["debt"]["debts"] = []
    wb = build_variant(tmp_path, data, "nodebt")
    assert scan_errors(wb) == []
    check_plan(wb, data)
    assert wb["Debt"]["C39"].value == "No debts"
    assert wb["Start Here"]  # checklist still renders


def test_edge_deployment_mar_sep(tmp_path):
    data = load_example()
    data["settings"]["deployment"] = {"mode": "On", "start": dt.date(2027, 3, 1), "end": dt.date(2027, 9, 1),
                                      "hfp_idp": 400, "fsa": 300, "other": None, "combat_fed_tax": 0,
                                      "budget_changes": [{"category": "Groceries", "monthly": -150},
                                                         {"category": "Phone & Internet", "monthly": 40}]}
    wb = build_variant(tmp_path, data, "deploy")
    assert scan_errors(wb) == []
    check_plan(wb, data)
    plan = wb["Paycheck Plan"]
    deploy_rows = [plan[f"F{r}"].value for r in range(6, 31)]
    assert sum(1 for v in deploy_rows if v and v > 0) == 14  # Mar..Sep, 2 paydays each
    changes = [plan[f"M{r}"].value for r in range(6, 31)]
    assert sum(1 for v in changes if v) == 14 and min(changes) == pytest.approx(-55)


def test_edge_pcs_with_advance(tmp_path):
    data = load_example()
    data["pcs"] = {
        "move": {"from": "A", "to": "B", "report_date": dt.date(2027, 6, 1)},
        "expenses": [{"date": dt.date(2027, 5, 20), "item": "Hotel", "amount": 640, "reimbursable": "Yes", "receipt": "Yes"},
                     {"date": dt.date(2027, 5, 22), "item": "Gas", "amount": 210, "reimbursable": "Maybe", "receipt": "No"}],
        "reimbursements": [{"type": "TLE", "amount": 600, "filed": dt.date(2027, 6, 5), "received": "Yes", "received_amount": 600},
                           {"type": "DLA", "amount": 1500, "filed": dt.date(2027, 6, 5), "received": "No", "received_amount": None}],
        "advance": {"amount": 1800, "months": 6, "start": dt.date(2027, 7, 1)},
    }
    wb = build_variant(tmp_path, data, "pcs")
    assert scan_errors(wb) == []
    check_plan(wb, data)
    check_pcs(wb, data)
    plan = wb["Paycheck Plan"]
    repays = [plan[f"G{r}"].value for r in range(6, 31)]
    assert sum(1 for v in repays if v and v > 0) == 12
    assert max(repays) == pytest.approx(150)


def test_edge_avalanche_and_split(tmp_path):
    data = load_example()
    data["debt"]["method"] = "Avalanche"
    data["settings"]["split"] = "Enter actual net per paycheck"
    data["settings"]["net_mid_override"] = 2400
    data["settings"]["net_end_override"] = 2380
    wb = build_variant(tmp_path, data, "aval")
    assert scan_errors(wb) == []
    check_plan(wb, data)
    check_debt(wb, data)


def test_deployment_off_ignores_window(tmp_path):
    data = load_example()
    data["settings"]["deployment"]["mode"] = "Off"
    wb = build_variant(tmp_path, data, "deployoff")
    assert scan_errors(wb) == []
    check_plan(wb, data)
    plan = wb["Paycheck Plan"]
    assert all(not plan[f"F{r}"].value and not plan[f"M{r}"].value for r in range(6, 31))
    assert wb["Deployment"]["B4"].value.startswith("Deployment Mode is off")


# ---------------------------------------------------------------- new UX features
def find_row(ws, col, text, start=1, stop=80):
    for r in range(start, stop):
        if ws[f"{col}{r}"].value == text:
            return r
    raise AssertionError(f"{text!r} not found in column {col}")


def test_setup_checklist_status(recalced_example, recalced_blank):
    for wb, expected in ((recalced_example, ["✓ Done"] * 4), (recalced_blank, ["To do", "To do", "To do", "Optional"])):
        ws = wb["Start Here"]
        r = find_row(ws, "B", "Step 1: Settings")
        assert [ws[f"D{r + i}"].value for i in range(4)] == expected
    assert find_row(recalced_example["Start Here"], "C", "Setup done. Check Simple Mode on payday.")
    assert find_row(recalced_blank["Start Here"], "C", "3 steps to go")


def test_simple_mode_lists_every_bill_for_the_picked_payday(tmp_path):
    """Pick the Feb 1 payday: the listed bills must add up to that row of the Paycheck Plan."""
    data = load_example()
    data["simple_pick"] = "Mon Feb 1, 2027"
    wb = build_variant(tmp_path, data, "pick")
    ws = wb["Simple Mode"]
    assert as_date(ws["C7"].value) == dt.date(2027, 2, 1)
    listed = [(ws[f"B{r}"].value, ws[f"D{r}"].value) for r in range(23, 35) if ws[f"B{r}"].value]
    expected = ref.bills_in_window(data, dt.date(2027, 2, 1), dt.date(2027, 2, 12))
    assert [n for n, _ in listed] == [n for n, _, _ in expected]
    plan_row = next(e for e in ref.plan(data) if e["date"] == dt.date(2027, 2, 1))
    assert sum(a for _, a in listed) == pytest.approx(plan_row["bills"])
    assert ws["C13"].value == pytest.approx(plan_row["left"])
    assert "you get" in ws["B18"].value


def test_simple_mode_empty_state(recalced_blank):
    ws = recalced_blank["Simple Mode"]
    assert ws["B18"].value.startswith("Enter your pay on the Settings tab")


def test_before_first_payday_uses_starting_cash(recalced_example, recalced_blank):
    assert recalced_example["Paycheck Plan"]["N4"].value == pytest.approx(ref.pre_first_payday(load_example()))
    assert recalced_blank["Paycheck Plan"]["N4"].value in (None, "")


def test_spending_not_double_counted(recalced_example):
    """Bill, debt and savings transactions must not reduce 'Still left'."""
    data = load_example()
    jan15 = next(e for e in ref.plan(data) if e["date"] == dt.date(2027, 1, 15))
    plan = recalced_example["Paycheck Plan"]
    r = next(r for r in range(6, 31) if as_date(plan[f"B{r}"].value) == dt.date(2027, 1, 15))
    assert plan[f"O{r}"].value == pytest.approx(jan15["spent"])
    assert jan15["spent"] == pytest.approx(60 + 140 + 25 + 50)  # kids, groceries, pharmacy, gas; not insurance or savings


def test_bills_last_paid_from_transactions(recalced_example):
    ws = recalced_example["Bills"]
    assert as_date(ws["I6"].value) == dt.date(2027, 1, 1)   # rent logged Jan 1
    assert ws["I9"].value in (None, "")                       # phone never logged


def test_dashboard_top_spending_sorted(recalced_example):
    ws = recalced_example["Dashboard"]
    names = [ws[f"B{r}"].value for r in range(14, 22)]
    amts = [ws[f"C{r}"].value for r in range(14, 22)]
    assert names[0] == "Housing" and amts[0] == pytest.approx(1650)
    nonzero = [a for a in amts if a]
    assert nonzero == sorted(nonzero, reverse=True)
    # Year grid: January column, Groceries row
    g = find_row(ws, "B", "Groceries", 44, 80)
    assert ws[f"C{g}"].value == pytest.approx(180 + 160 + 140)


def test_pcs_status_and_expected_date(recalced_example):
    ws = recalced_example["PCS"]
    assert as_date(ws["L11"].value) == dt.date(2027, 10, 20) + dt.timedelta(days=42)
    assert as_date(ws["L13"].value) == dt.date(2027, 11, 15)   # buyer's own expected date wins
    assert ws["O12"].value == "Received"
    assert ws["O11"].value in ("Waiting", "Overdue: follow up")


def test_categories_are_editable_and_feed_dropdowns(built):
    import openpyxl
    wb = openpyxl.load_workbook(built["BLANK"])
    ws = wb["Settings"]
    assert ws["I6"].value == "Income" and ws["I6"].protection.locked
    assert ws["I9"].value == "Housing" and not ws["I9"].protection.locked
    refs = {str(dv.formula1) for dv in wb["Transactions"].data_validations.dataValidation}
    assert build_workbook.CAT_REF in refs


def test_every_tab_links_home_and_has_color(built):
    import openpyxl
    wb = openpyxl.load_workbook(built["EXAMPLE"])
    for name in build_workbook.TAB_ORDER:
        ws = wb[name]
        assert ws.sheet_properties.tabColor is not None, name
        if name != "Start Here":
            assert ws["B3"].hyperlink is not None and "Start Here" in ws["B3"].hyperlink.location, name
    toc = {c.value for row in wb["Start Here"].iter_rows() for c in row if c.hyperlink is not None}
    assert set(build_workbook.TAB_ORDER[1:]) <= toc


def test_raise_starts_with_the_jan_15_paycheck(tmp_path):
    data = load_example()
    data["settings"]["raise_pct"] = 0.04
    wb = build_variant(tmp_path, data, "raise")
    ws = wb["Paycheck Plan"]
    base = data["settings"]["base_pay"]
    end_pay = wb["Settings"]["C48"].value
    assert ws["E6"].value == pytest.approx(end_pay - base * 0.04 / 2)   # Thu Dec 31, 2026: old rate
    assert ws["E7"].value == pytest.approx(wb["Settings"]["C47"].value)  # Fri Jan 15, 2027: new rate
    assert ws["E7"].value - ws["E6"].value == pytest.approx(base * 0.04 / 2)
    check_plan(wb, data)
