"""One-page PDF that ships in the download: big buttons to open the planner.

Etsy delivers files, not links, so this PDF carries the Google Sheets copy links.
All links come from shop_config.yaml. Any empty link prints as a visible [PLACEHOLDER]
and scripts/release.py (strict mode) refuses to ship it.
The only sentence of how-to text comes from docs/access_note_koi.md, which Koi writes.
"""
from pathlib import Path

import yaml
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SPEC = yaml.safe_load((HERE / "spec.yaml").read_text())
VERSION = (ROOT / "VERSION").read_text().strip()

NAVY = colors.HexColor("#1F3A5F")
GREEN = colors.HexColor("#2E8B57")
GRAY = colors.HexColor("#8A939C")
TEXT = colors.HexColor("#222222")
MUTED = colors.HexColor("#5A6470")
LIGHT = colors.HexColor("#E8F1FB")
PAGE_W, PAGE_H = letter
M = 0.75 * inch
FILE_NAME = "Google-Sheets-Access.pdf"


def koi_note() -> list[str]:
    p = ROOT / "docs" / "access_note_koi.md"
    if p.exists() and p.read_text().strip():
        return [ln.strip() for ln in p.read_text().strip().splitlines() if ln.strip()]
    return ["[KOI: write 1-2 lines on how to open your planner]"]


def wrap(c, text, font, size, width):
    words, lines, line = text.split(), [], ""
    for w in words:
        test = (line + " " + w).strip()
        if c.stringWidth(test, font, size) > width and line:
            lines.append(line)
            line = w
        else:
            line = test
    return lines + ([line] if line else [])


def button(c, y, label, sub, url, placeholder, color=NAVY):
    """Full-width button. Returns the y below it."""
    h = 62
    live = bool(url)
    c.setFillColor(color if live else GRAY)
    c.roundRect(M, y - h, PAGE_W - 2 * M, h, 10, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 17)
    c.drawString(M + 20, y - 27, label)
    c.setFont("Helvetica", 10.5)
    c.drawString(M + 20, y - 46, sub if live else placeholder)
    c.setFont("Helvetica-Bold", 22)
    c.drawRightString(PAGE_W - M - 20, y - 39, ">")
    if live:
        c.linkURL(url, (M, y - h, PAGE_W - M, y), relative=0)
    return y - h - 14


def build(out_dir: Path | None = None, cfg: dict | None = None) -> Path:
    cfg = cfg if cfg is not None else (yaml.safe_load((ROOT / "shop_config.yaml").read_text()) or {})
    out_dir = out_dir or HERE / "dist"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / FILE_NAME
    c = canvas.Canvas(str(out), pagesize=letter)
    c.setTitle(f"{SPEC['product_name']}: open your planner")

    y = PAGE_H - M
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 22)
    c.drawString(M, y - 20, SPEC["product_name"])
    c.setFillColor(MUTED)
    c.setFont("Helvetica", 10)
    c.drawString(M, y - 38, f"Version {VERSION}")
    y -= 64
    c.setFillColor(TEXT)
    for para in koi_note():
        for line in wrap(c, para, "Helvetica", 12, PAGE_W - 2 * M):
            c.setFont("Helvetica", 12)
            c.drawString(M, y, line)
            y -= 16
        y -= 4
    y -= 10

    ex = (cfg.get("sheets_copy_link_example") or "").strip()
    bl = (cfg.get("sheets_copy_link_blank") or "").strip()
    vid = (cfg.get("video_url") or "").strip()
    y = button(c, y, "Google Sheets: EXAMPLE", "Filled with fictional numbers so you can look around",
               ex, "[SHEETS_COPY_LINK_EXAMPLE]")
    y = button(c, y, "Google Sheets: BLANK", "Your own copy, ready for your numbers",
               bl, "[SHEETS_COPY_LINK_BLANK]")
    y = button(c, y, "Setup video", "Watch the 4 setup steps", vid, "[VIDEO_LINK]", color=GREEN)

    # Excel box
    c.setFillColor(LIGHT)
    c.roundRect(M, y - 58, PAGE_W - 2 * M, 58, 10, stroke=0, fill=1)
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(M + 20, y - 24, "Excel: the two .xlsx files in this download")
    c.setFillColor(TEXT)
    c.setFont("Helvetica", 10.5)
    c.drawString(M + 20, y - 42, "Military-Family-Budget-2027-EXAMPLE and -BLANK. Same planner, no macros.")
    y -= 80

    email = (cfg.get("support_email") or "").strip() or "[SUPPORT_EMAIL]"
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 12)
    c.drawString(M, y, "Questions or something broken?")
    c.setFillColor(TEXT)
    c.setFont("Helvetica", 12)
    c.drawString(M + c.stringWidth("Questions or something broken?  ", "Helvetica-Bold", 12), y, email)
    if "@" in email:
        x0 = M + c.stringWidth("Questions or something broken?  ", "Helvetica-Bold", 12)
        c.linkURL(f"mailto:{email}", (x0, y - 3, x0 + c.stringWidth(email, "Helvetica", 12), y + 12), relative=0)
    y -= 22
    c.setFillColor(MUTED)
    c.setFont("Helvetica", 9.5)
    for line in wrap(c, " ".join(SPEC["compatibility"].split()), "Helvetica", 9.5, PAGE_W - 2 * M):
        c.drawString(M, y, line)
        y -= 13

    c.setFont("Helvetica-Oblique", 9)
    fy = M + 16
    for line in reversed(wrap(c, " ".join(SPEC["disclaimer"].split()), "Helvetica-Oblique", 9, PAGE_W - 2 * M)):
        c.drawString(M, fy, line)
        fy += 12
    c.showPage()
    c.save()
    return out


if __name__ == "__main__":
    print(build())
