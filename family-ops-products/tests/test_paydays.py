import datetime as dt

from reference_model import load_holidays, payday_rows

D = dt.date

EXPECTED = {  # month: (mid-month payday, end-of-month payday)
    1: (D(2027, 1, 15), D(2027, 2, 1)),
    2: (D(2027, 2, 12), D(2027, 3, 1)),
    3: (D(2027, 3, 15), D(2027, 4, 1)),
    4: (D(2027, 4, 15), D(2027, 4, 30)),
    5: (D(2027, 5, 14), D(2027, 6, 1)),
    6: (D(2027, 6, 15), D(2027, 7, 1)),
    7: (D(2027, 7, 15), D(2027, 7, 30)),
    8: (D(2027, 8, 13), D(2027, 9, 1)),
    9: (D(2027, 9, 15), D(2027, 10, 1)),
    10: (D(2027, 10, 15), D(2027, 11, 1)),
    11: (D(2027, 11, 15), D(2027, 12, 1)),
    12: (D(2027, 12, 15), D(2027, 12, 30)),
}


def expected_list():
    out = [D(2026, 12, 31)]
    for m in range(1, 13):
        out += list(EXPECTED[m])
    return out


def test_holidays_match_opm():
    assert len(load_holidays()) == 12


def test_reference_paydays():
    assert [r[2] for r in payday_rows()] == expected_list()


def test_workbook_paydays(recalced_example):
    ws = recalced_example["Payday Calendar"]
    got = [ws.cell(row=r, column=4).value for r in range(5, 30)]
    got = [g.date() if isinstance(g, dt.datetime) else g for g in got]
    assert got == expected_list()
