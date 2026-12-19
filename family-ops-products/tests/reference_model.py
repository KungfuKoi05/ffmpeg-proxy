"""Plain-Python reference math. The workbook must agree with these functions.

Every rule here mirrors one formula in build_workbook.py. If you change a rule,
change it in both places and the tests will tell you if they drift apart.
"""
from __future__ import annotations

import calendar
import datetime as dt
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ROOT / "products" / "military-budget-2027"

D = dt.date


def load_holidays() -> list[dt.date]:
    data = yaml.safe_load((PRODUCT / "holidays_2027.yaml").read_text())
    return [h if isinstance(h, dt.date) else D.fromisoformat(str(h)) for h in data["holidays"]]


def shift_back(nominal: dt.date, holidays: list[dt.date]) -> dt.date:
    """Same as Excel WORKDAY(nominal+1, -1, Holidays): the nominal day, or the
    business day before it if it is a weekend or holiday."""
    d = nominal
    while d.weekday() >= 5 or d in holidays:
        d -= dt.timedelta(days=1)
    return d


def payday_rows(holidays=None):
    """25 rows: the Dec 31, 2026 payday plus 24 paydays in 2027.
    Each row: (kind, nominal, actual, period_start, period_end)."""
    holidays = holidays if holidays is not None else load_holidays()
    rows = [("End", D(2027, 1, 1), None, D(2026, 12, 16), D(2026, 12, 31))]
    for m in range(1, 13):
        rows.append(("Mid", D(2027, m, 15), None, D(2027, m, 1), D(2027, m, 15)))
        nxt = D(2028, 1, 1) if m == 12 else D(2027, m + 1, 1)
        last = calendar.monthrange(2027, m)[1]
        rows.append(("End", nxt, None, D(2027, m, 16), D(2027, m, last)))
    return [(k, n, shift_back(n, holidays), s, e) for k, n, _, s, e in rows]


PREV_PAYDAY_BEFORE_FIRST = D(2026, 12, 15)
NEXT_PAYDAY_AFTER_LAST = D(2028, 1, 14)  # Jan 15, 2028 is a Saturday


def edate(d: dt.date, months: int) -> dt.date:
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    day = min(d.day, calendar.monthrange(y, m)[1])
    return D(y, m, day)


def eomonth(d: dt.date) -> dt.date:
    return D(d.year, d.month, calendar.monthrange(d.year, d.month)[1])


def _n(x) -> float:
    return float(x) if x not in (None, "") else 0.0


# ---------------------------------------------------------------- paycheck plan
def military_net_monthly(s: dict) -> float:
    raise_pct = _n(s.get("raise_pct"))
    ent = _n(s.get("base_pay")) * (1 + raise_pct)
    for k in ("bah", "bas", "cola", "other_entitlement"):
        ent += _n(s.get(k))
    ent += sum(_n(a) for _, a in s.get("special_pays", []))
    ded = sum(_n(v) for v in s.get("deductions", {}).values())
    allot = sum(_n(a) for _, a in s.get("allotments", []))
    return ent - ded - allot


def income_dates(amount, freq, first):
    if not first or not amount or not freq:
        return []
    out = []
    for k in range(27):
        if freq == "Monthly":
            out.append(edate(first, k))
        elif freq == "Twice monthly":
            out.append(edate(first, k // 2) + dt.timedelta(days=15 * (k % 2)))
        elif freq == "Every 2 weeks":
            out.append(first + dt.timedelta(days=14 * k))
        elif freq == "One-time" and k == 0:
            out.append(first)
    return out


def bill_due_dates(due_day: int):
    out = []
    for i in range(14):  # Dec 2026 .. Jan 2028
        first = edate(D(2026, 12, 1), i)
        last = calendar.monthrange(first.year, first.month)[1]
        out.append(D(first.year, first.month, min(int(due_day), last)))
    return out


def plan(data: dict):
    s = data["settings"]
    rows = payday_rows()
    actual = [r[2] for r in rows]
    start = s.get("plan_start") or dt.date.today()
    monthly = military_net_monthly(s)
    if s.get("split", "Split monthly net 50/50") == "Split monthly net 50/50":
        mid_amt = end_amt = monthly / 2
    else:
        mid_amt, end_amt = _n(s.get("net_mid_override")), _n(s.get("net_end_override"))

    dep = s.get("deployment", {}) or {}
    dep_on = dep.get("mode") == "On"
    pcs = data.get("pcs", {}) or {}
    adv = pcs.get("advance", {}) or {}

    goals = savings_goals(data, actual)
    spent_by_period: dict = {}
    for t in data.get("transactions", []):
        if counts_as_spending(t):
            per = pay_period(t["date"], actual)
            if per:
                spent_by_period[per] = spent_by_period.get(per, 0.0) + _n(t["amount"])
    out = []
    for i, (kind, nominal, P, pstart, pend) in enumerate(rows):
        prev = PREV_PAYDAY_BEFORE_FIRST if i == 0 else actual[i - 1]
        nxt = NEXT_PAYDAY_AFTER_LAST if i == len(rows) - 1 else actual[i + 1]
        base = mid_amt if kind == "Mid" else end_amt
        if i == 0 and s.get("split", "Split monthly net 50/50") == "Split monthly net 50/50":
            base -= _n(s.get("base_pay")) * _n(s.get("raise_pct")) / 2  # Dec 2026 pay has no 2027 raise
        deploy = 0.0
        dep_change = 0.0
        if dep_on and dep.get("start") and dep.get("end"):
            if D(dep["start"].year, dep["start"].month, 1) <= pstart <= eomonth(dep["end"]):
                deploy = (_n(dep.get("hfp_idp")) + _n(dep.get("fsa")) + _n(dep.get("other"))) / 2
                if dep.get("combat_fed_tax") not in (None, ""):
                    deploy += (_n(s["deductions"].get("federal_tax")) - _n(dep["combat_fed_tax"])) / 2
                dep_change = sum(_n(c.get("monthly")) for c in dep.get("budget_changes") or []) / 2
        repay = 0.0
        if _n(adv.get("amount")) > 0 and _n(adv.get("months")) > 0 and adv.get("start"):
            first_idx = sum(1 for a in actual if a < adv["start"])  # 0-based index of first repayment
            if first_idx <= i < first_idx + int(adv["months"]) * 2:
                repay = _n(adv["amount"]) / (_n(adv["months"]) * 2)
        other = 0.0
        for inc in s.get("other_income", []):
            for d in income_dates(inc.get("amount"), inc.get("freq"), inc.get("first")):
                if prev < d <= P:
                    other += _n(inc["amount"])
        bills = 0.0
        for b in data.get("bills", []):
            if b.get("amount") and b.get("due_day"):
                for d in bill_due_dates(b["due_day"]):
                    if P <= d < nxt:
                        bills += _n(b["amount"])
        sav = sum(g["per_paycheck"] for g in goals if start <= P <= g["target_date"])
        extra = _n(data.get("debt", {}).get("extra_monthly")) / 2 if P >= start else 0.0
        mil = base + deploy - repay
        left = mil + other - bills - sav - extra - dep_change
        spent = spent_by_period.get(P, 0.0)
        out.append(dict(kind=kind, date=P, mil=mil, other=other, bills=bills, savings=sav, extra=extra,
                        dep_change=dep_change, left=left, spent=spent, still=left - spent))
    return out


def counts_as_spending(t: dict) -> bool:
    """Same rule as Transactions column K: Out (or blank), not a bill, not a debt, not Savings."""
    return bool(t.get("date") and t.get("amount") and t.get("dir") != "In" and not t.get("bill")
                and not t.get("debt") and t.get("category") != "Savings")


def pay_period(day: dt.date, actual_paydays) -> dt.date | None:
    """Latest payday on or before the date (MATCH type 1)."""
    earlier = [p for p in actual_paydays if p <= day]
    return earlier[-1] if earlier else None


def savings_goals(data: dict, actual_paydays):
    start = data["settings"].get("plan_start") or dt.date.today()
    out = []
    for i, g in enumerate(data.get("savings", [])):
        if i == 1:  # DFAS surprise buffer row: target comes from Settings
            g = dict(g, target=data["settings"].get("buffer_goal"))
        if not g.get("target") or not g.get("target_date"):
            continue
        remaining = max(0.0, _n(g["target"]) - _n(g.get("saved")))
        left = sum(1 for p in actual_paydays if start <= p <= g["target_date"])
        per = remaining / left if left > 0 else remaining
        out.append(dict(name=g["name"], per_paycheck=per, target_date=g["target_date"]))
    return out


# ---------------------------------------------------------------- debt payoff
def debt_payoff(data: dict, months: int = 120):
    """Snowball or avalanche with minimums rolled over to the next debt.
    Returns (per-debt dict, debt-free month index or None, total interest)."""
    debt = data.get("debt", {}) or {}
    method = debt.get("method", "Snowball")
    extra = _n(debt.get("extra_monthly"))
    paid = {}
    for t in data.get("transactions", []):
        if t.get("debt") and t.get("dir") != "In":
            paid[t["debt"]] = paid.get(t["debt"], 0.0) + _n(t["amount"])
    debts = []
    for i, d in enumerate(debt.get("debts", [])):
        bal = max(0.0, _n(d["balance"]) - paid.get(d["name"], 0.0))
        if bal <= 0:
            continue
        key = bal if method == "Snowball" else -_n(d["apr"])
        debts.append(dict(name=d["name"], bal=bal, r=_n(d["apr"]) / 12, mn=_n(d["minimum"]), key=key, row=i))
    debts.sort(key=lambda x: (x["key"], x["row"]))
    budget = sum(d["mn"] for d in debts) + extra
    bal = [d["bal"] for d in debts]
    payoff = [None] * len(debts)
    interest = [0.0] * len(debts)
    for t in range(1, months + 1):
        owed = [b * (1 + d["r"]) for b, d in zip(bal, debts)]
        for i, (b, d) in enumerate(zip(bal, debts)):
            interest[i] += b * d["r"]
        after_min = [max(0.0, o - d["mn"]) for o, d in zip(owed, debts)]
        minpaid = sum(owed) - sum(after_min)
        remaining = budget - minpaid
        cum = 0.0
        new = []
        for a in after_min:
            x = min(a, max(0.0, remaining - cum))
            cum += a
            new.append(a - x)
        bal = new
        for i, b in enumerate(bal):
            if payoff[i] is None and b <= 0.005:
                payoff[i] = t
    payoff = [p if p is not None else months + 1 for p in payoff]
    per = {d["name"]: dict(order=i + 1, payoff_month=payoff[i], interest=interest[i])
           for i, d in enumerate(debts)}
    free = max(payoff) if debts else 0
    return per, free, sum(interest)


# ---------------------------------------------------------------- PCS
def pcs_summary(data: dict):
    pcs = data.get("pcs", {}) or {}
    spent = sum(_n(x["amount"]) for x in pcs.get("expenses", []))
    expected = sum(_n(x["amount"]) for x in pcs.get("reimbursements", []))
    received = sum(_n(x.get("received_amount")) for x in pcs.get("reimbursements", [])
                   if x.get("received") == "Yes")
    owed = expected - received
    unreimbursed = max(0, spent - expected)
    return dict(spent=spent, expected=expected, received=received, owed=owed,
                unreimbursed=unreimbursed)


def bills_in_window(data: dict, start: dt.date, nxt: dt.date):
    """Bills due on or after a payday and before the next one, sorted like Simple Mode."""
    out = []
    for i, b in enumerate(data.get("bills", [])):
        if b.get("amount") and b.get("due_day"):
            for d in bill_due_dates(b["due_day"]):
                if start <= d < nxt:
                    out.append((d, i, b["name"], _n(b["amount"])))
    return [(name, d, amt) for d, i, name, amt in sorted(out)]


def pre_first_payday(data: dict):
    """Starting cash minus bills due from plan start until the first payday on/after it."""
    s = data["settings"]
    start = s.get("plan_start") or dt.date.today()
    actual = [r[2] for r in payday_rows()]
    first = next((p for p in actual if p >= start), actual[-1])
    bills = 0.0
    for b in data.get("bills", []):
        if b.get("amount") and b.get("due_day"):
            bills += sum(_n(b["amount"]) for d in bill_due_dates(b["due_day"]) if start <= d < first)
    return _n(s.get("starting_cash")) - bills
