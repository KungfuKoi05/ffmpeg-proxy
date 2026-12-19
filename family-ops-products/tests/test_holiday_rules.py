"""Rebuild the 2027 holiday list from the law itself and compare it to holidays_2027.yaml.

Rules: 5 U.S.C. 6103(a) names the holidays. A holiday on Saturday is observed on Friday,
on Sunday it is observed on Monday (Executive Order 11582 / OPM practice).
"""
import datetime as dt

from reference_model import load_holidays

D = dt.date


def nth_weekday(year, month, weekday, n):
    """n-th weekday (Mon=0) of a month; n=-1 means the last one."""
    if n > 0:
        d = D(year, month, 1)
        d += dt.timedelta(days=(weekday - d.weekday()) % 7)
        return d + dt.timedelta(weeks=n - 1)
    nxt = D(year + (month == 12), month % 12 + 1, 1)
    d = nxt - dt.timedelta(days=1)
    return d - dt.timedelta(days=(d.weekday() - weekday) % 7)


def observed(d):
    if d.weekday() == 5:
        return d - dt.timedelta(days=1)
    if d.weekday() == 6:
        return d + dt.timedelta(days=1)
    return d


def federal_holidays(year):
    mon, thu = 0, 3
    return [
        observed(D(year, 1, 1)),           # New Year's Day
        nth_weekday(year, 1, mon, 3),      # Birthday of Martin Luther King, Jr.
        nth_weekday(year, 2, mon, 3),      # Washington's Birthday
        nth_weekday(year, 5, mon, -1),     # Memorial Day
        observed(D(year, 6, 19)),          # Juneteenth
        observed(D(year, 7, 4)),           # Independence Day
        nth_weekday(year, 9, mon, 1),      # Labor Day
        nth_weekday(year, 10, mon, 2),     # Columbus Day
        observed(D(year, 11, 11)),         # Veterans Day
        nth_weekday(year, 11, thu, 4),     # Thanksgiving Day
        observed(D(year, 12, 25)),         # Christmas Day
    ]


def test_yaml_matches_the_law():
    want = set(federal_holidays(2027))
    want.add(observed(D(2028, 1, 1)))  # Saturday -> Fri Dec 31, 2027; moves the last 2027 payday
    got = set(load_holidays())
    assert got == want, {"missing": sorted(want - got), "extra": sorted(got - want)}


def test_every_holiday_is_a_weekday():
    assert all(d.weekday() < 5 for d in load_holidays())


def test_rule_helpers_on_known_dates():
    # 2026 dates anyone can check on a wall calendar
    assert nth_weekday(2026, 11, 3, 4) == D(2026, 11, 26)   # Thanksgiving 2026
    assert nth_weekday(2026, 5, 0, -1) == D(2026, 5, 25)    # Memorial Day 2026
    assert observed(D(2026, 7, 4)) == D(2026, 7, 3)         # Saturday -> Friday
