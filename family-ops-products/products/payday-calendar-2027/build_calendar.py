"""Free lead magnet: 2027 Military Payday Calendar (one letter-size page).

A printable 12-month calendar with every payday marked, early paydays in orange,
the 1-payday and 3-payday months called out, the DFAS/myPay note, the disclaimer
and one line pointing to the planner. No email collection inside the file.

Dates come from the same tested payday logic as the workbook (tests/reference_model.py).
"""
import calendar
import sys
from collections import Counter
from pathlib import Path

import yaml
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from reference_model import load_holidays, payday_rows  # noqa: E402

VERSION = (ROOT / "VERSION").read_text().strip()
CFG = yaml.safe_load((ROOT / "shop_config.yaml").read_text()) or {}

NAVY = colors.HexColor("#1F3A5F")
EARLY = colors.HexColor("#D9822B")       # paid early
GREEN = colors.HexColor("#2E8B57")
HOLI_BG = colors.HexColor("#E6E9ED")
GRID = colors.HexColor("#C9D3DE")
TEXT = colors.HexColor("#222222")
MUTED = colors.HexColor("#5A6470")
LIGHT = colors.HexColor("#E8F1FB")

PAGE_W, PAGE_H = letter
M = 0.5 * inch
DISCLAIMER = "For planning only. Not financial, tax or legal advice. Never share your LES with anyone."
DFAS_NOTE = "Dates follow the standard rule. DFAS can change a date. Always check myPay."


def planner_link():
    url = (CFG.get("payhip_planner_url") or "").strip()
    return url, (url or "[PAYHIP_LINK]")


def facts():
    rows = payday_rows()
    paid = {a: (a < n) for _, n, a, _, _ in rows}           # date -> early?
    in_2027 = [a for a in paid if a.year == 2027]
    counts = Counter(a.month for a in in_2027)
    one = [calendar.month_abbr[m] for m in range(1, 13) if counts[m] == 1]
    three = [calendar.month_abbr[m] for m in range(1, 13) if counts[m] >= 3]
    return rows, paid, counts, one, three


def draw_month(c, x, y_top, w, h, month, paid, holidays, counts):
    """One mini calendar. (x, y_top) is the top-left corner."""
    band = 20
    c.setFillColor(NAVY)
    c.roundRect(x, y_top - band, w, band, 4, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(x + 7, y_top - 14, calendar.month_name[month])
    n = counts[month]
    c.setFont("Helvetica-Bold", 8.5)
    c.drawRightString(x + w - 7, y_top - 13.5, f"{n} payday" + ("" if n == 1 else "s"))

    cw = w / 7
    days_y = y_top - band - 12
    c.setFont("Helvetica-Bold", 7.5)
    c.setFillColor(MUTED)
    for i, d in enumerate("SMTWTFS"):
        c.drawCentredString(x + cw * i + cw / 2, days_y, d)

    weeks = calendar.Calendar(firstweekday=6).monthdatescalendar(2027, month)
    rh = (h - band - 18) / 6
    for wi, week in enumerate(weeks):
        cy = days_y - 6 - rh * wi - rh / 2          # vertical centre of this row
        for di, day in enumerate(week):
            if day.month != month:
                continue
            cx = x + cw * di + cw / 2
            if day in paid:
                c.setFillColor(EARLY if paid[day] else NAVY)
                c.circle(cx, cy, min(cw, rh) * 0.46, stroke=0, fill=1)
                c.setFillColor(colors.white)
                c.setFont("Helvetica-Bold", 8.5)
            elif day in holidays:
                c.setFillColor(HOLI_BG)
                c.rect(cx - cw / 2 + 1.5, cy - rh / 2 + 1, cw - 3, rh - 2, stroke=0, fill=1)
                c.setFillColor(TEXT)
                c.setFont("Helvetica-Oblique", 8)
            else:
                c.setFillColor(MUTED if di in (0, 6) else TEXT)
                c.setFont("Helvetica", 8)
            c.drawCentredString(cx, cy - 3, str(day.day))


def legend(c, x, y):
    items = [(NAVY, "circle", "Payday"), (EARLY, "circle", "Paid early (weekend or holiday)"),
             (HOLI_BG, "box", "Federal holiday (observed)")]
    c.setFont("Helvetica", 9)
    for col, shape, label in items:
        c.setFillColor(col)
        if shape == "circle":
            c.circle(x + 5, y + 3, 5, stroke=0, fill=1)
        else:
            c.rect(x, y - 2, 10, 10, stroke=0, fill=1)
        c.setFillColor(TEXT)
        c.drawString(x + 14, y, label)
        x += 28 + c.stringWidth(label, "Helvetica", 9)


def footer(c):
    url, shown = planner_link()
    c.setFillColor(LIGHT)
    c.rect(M, M, PAGE_W - 2 * M, 34, stroke=0, fill=1)
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 10)
    lead = "Want every payday planned automatically?  "
    c.drawString(M + 10, M + 20, lead)
    c.setFont("Helvetica", 10)
    rest = f"Military Family Budget & Paycheck Planner 2027: {shown}"
    lx = M + 10 + c.stringWidth(lead, "Helvetica-Bold", 10)
    c.drawString(lx, M + 20, rest)
    if url:
        c.linkURL(url, (lx, M + 16, lx + c.stringWidth(rest, "Helvetica", 10), M + 30), relative=0)
    c.setFillColor(MUTED)
    c.setFont("Helvetica", 7.5)
    c.drawString(M + 10, M + 7, f"{DISCLAIMER}  v{VERSION}")


def page_one(c, paid, holidays, counts, rows, one, three):
    top = PAGE_H - M
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 24)
    c.drawString(M, top - 22, "2027 Military Payday Calendar")
    c.setFillColor(TEXT)
    c.setFont("Helvetica", 10.5)
    c.drawString(M, top - 40, "Paid on the 1st and 15th. If that day is a weekend or federal holiday, "
                              "you're paid the business day before.")
    first = rows[0]
    c.setFont("Helvetica-Bold", 10.5)
    c.drawString(M, top - 56, f"Your first 2027 money: {first[2]:%a %b %-d, %Y} (pay for Dec 16-31).")
    legend(c, M, top - 76)

    grid_top = top - 92
    grid_bottom = M + 34 + 112
    gap = 10
    w = (PAGE_W - 2 * M - 2 * gap) / 3
    h = (grid_top - grid_bottom - 3 * gap) / 4
    for i, month in enumerate(range(1, 13)):
        col, row = i % 3, i // 3
        draw_month(c, M + col * (w + gap), grid_top - row * (h + gap), w, h, month, paid, holidays, counts)
    callouts(c, grid_bottom - 8, rows, one, three)
    c.setFillColor(MUTED)
    c.setFont("Helvetica-Oblique", 8.5)
    c.drawString(M, M + 34 + 8, DFAS_NOTE)
    footer(c)


def callouts(c, y, rows, one, three):
    """Three short boxes under the calendar. y is the top edge."""
    early = [a for _, n, a, _, _ in rows if a < n]
    boxes = [(EARLY, f"Only ONE payday in: {', '.join(one)}",
              "The other check came early, at the end of the month before. Plan these bills ahead."),
             (GREEN, f"THREE paydays in: {', '.join(three)}",
              "An early end-of-month check lands in the same month. Don't spend it twice."),
             (NAVY, "Paid early in 2027",
              ", ".join((f"{a:%a %b %-d}" + (f", {a.year}" if a.year != 2027 else "")).replace(" ", "\u00a0")
                        for a in early) + ".")]
    gap = 10
    w = (PAGE_W - 2 * M - 2 * gap) / 3
    h = 80
    for i, (col, head, body) in enumerate(boxes):
        x = M + i * (w + gap)
        c.setFillColor(col)
        c.rect(x, y - h, 4, h, stroke=0, fill=1)
        c.setFont("Helvetica-Bold", 10)
        c.drawString(x + 10, y - 12, head)
        c.setFillColor(TEXT)
        c.setFont("Helvetica", 8.8)
        ly = y - 27
        for line in wrap(c, body, "Helvetica", 8.8, w - 16):
            c.drawString(x + 10, ly, line)
            ly -= 11.5


def wrap(c, text, font, size, width):
    words, lines, line = text.split(" "), [], ""  # split on plain spaces only, so dates stay whole
    for wd in words:
        test = (line + " " + wd).strip()
        if c.stringWidth(test, font, size) > width and line:
            lines.append(line)
            line = wd
        else:
            line = test
    return lines + ([line] if line else [])


def build(out: Path | None = None) -> Path:
    out = out or HERE / "dist" / "2027-Military-Payday-Calendar.pdf"
    out.parent.mkdir(parents=True, exist_ok=True)
    rows, paid, counts, one, three = facts()
    holidays = set(load_holidays())
    c = canvas.Canvas(str(out), pagesize=letter)
    c.setTitle("2027 Military Payday Calendar")
    c.setAuthor(CFG.get("shop_name") or "")
    c.setSubject("Every 2027 military payday on the 1st/15th rule")
    page_one(c, paid, holidays, counts, rows, one, three)
    c.showPage()
    c.save()
    return out


if __name__ == "__main__":
    print(build())
