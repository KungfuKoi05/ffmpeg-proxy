"""Full-size smoke test: 60 bills and 1,000 logged transactions still calculate correctly."""
import copy
import datetime as dt
import time

import pytest

from conftest import build_variant, load_example


@pytest.fixture(scope="module")
def full(tmp_path_factory):
    data = copy.deepcopy(load_example())
    data["bills"] = [{"name": f"Bill {i + 1}", "amount": 10 + i, "due_day": i % 28 + 1,
                      "category": "Other", "autopay": "Yes"} for i in range(60)]
    start = dt.date(2027, 1, 1)
    data["transactions"] = [{"date": start + dt.timedelta(days=i % 365), "desc": f"Item {i + 1}",
                             "category": "Groceries", "amount": 5, "dir": "Out"} for i in range(1000)]
    t0 = time.time()
    wb = build_variant(tmp_path_factory.mktemp("full"), data, "full")
    return wb, time.time() - t0


def test_full_workbook_recalculates(full):
    wb, seconds = full
    assert seconds < 180, f"build + recalc took {seconds:.0f}s"
    ws = wb["Transactions"]
    assert ws["E1005"].value == 5 and ws["I1005"].value  # last row has a pay period
    plan = wb["Paycheck Plan"]
    spent = sum(plan[f"O{r}"].value or 0 for r in range(6, 31))
    assert spent == pytest.approx(5000)  # every logged dollar lands in exactly one pay period
    bills_tab = wb["Bills"]
    assert bills_tab["B65"].value == "Bill 60" and bills_tab["G65"].value  # 60th bill has a next due date


def test_full_year_grid_total(full):
    wb, _ = full
    ws = wb["Dashboard"]
    total_row = max(r for r in range(42, 90) if ws[f"B{r}"].value == "Total spent")
    assert ws[f"O{total_row}"].value == pytest.approx(5000)
