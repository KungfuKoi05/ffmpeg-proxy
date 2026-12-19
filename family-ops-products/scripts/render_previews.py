"""Render real preview images of the EXAMPLE workbook for the listing.

How it works: build the EXAMPLE workbook once per tab with only that tab visible and a print
area set, let LibreOffice (headless) recalculate it and print it to PDF, then turn the PDF page
into a PNG (at least 2000 px on the long side) and trim the white edges. Nothing is mocked up:
every number in the images comes from the real formulas.

Usage:
    python scripts/render_previews.py            # writes products/military-budget-2027/previews/*.png
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import pypdfium2 as pdfium
import yaml
from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ROOT / "products" / "military-budget-2027"
sys.path.insert(0, str(PRODUCT))
import build_workbook  # noqa: E402

OUT = PRODUCT / "previews"
MIN_LONG_SIDE = 2000

# (file name, tab, print area). Order = listing image order. Image 1 is a clean Dashboard shot.
SHOTS = [
    ("01-dashboard.png", "Dashboard", "A1:P40"),
    ("02-simple-mode.png", "Simple Mode", "A1:E42"),
    ("03-paycheck-plan.png", "Paycheck Plan", "A1:Q33"),
    ("04-payday-calendar.png", "Payday Calendar", "A1:O31"),
    ("05-settings-les.png", "Settings", "A1:I70"),
    ("06-pcs.png", "PCS", "A1:R22"),
    ("07-deployment.png", "Deployment", "A1:I34"),
    ("08-debt.png", "Debt", "A1:L16"),
    ("09-start-here.png", "Start Here", "A1:D60"),
    ("10-bills.png", "Bills", "A1:J16"),
]
BADGE_TEXT = "Correct 2027 paydays  •  LES  •  PCS  •  Deployment"


def soffice() -> str:
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    if not exe:
        sys.exit("LibreOffice is needed to render previews (apt install libreoffice-calc).")
    return exe


def build_single_tab(tab: str, area: str, path: Path) -> None:
    example = yaml.safe_load((PRODUCT / "example_data.yaml").read_text())
    wb = build_workbook.Book(example).build()
    for ws in wb.worksheets:
        if ws.title != tab:
            ws.sheet_state = "hidden"
    ws = wb[tab]
    ws.print_area = area
    ws.page_setup.fitToHeight = 1
    ws.page_setup.fitToWidth = 1
    ws.print_options.horizontalCentered = False
    wb.active = wb.worksheets.index(ws)
    wb.save(path)


def trim(img: Image.Image, pad: int = 40) -> Image.Image:
    bg = Image.new(img.mode, img.size, (255, 255, 255))
    box = ImageChops.difference(img, bg).getbbox()
    if not box:
        return img
    l, t, r, b = box
    return img.crop((max(0, l - pad), max(0, t - pad), min(img.width, r + pad), min(img.height, b + pad)))


def pdf_to_png(pdf: Path, png: Path) -> tuple[int, int]:
    doc = pdfium.PdfDocument(str(pdf))
    page = doc[0]
    w, h = page.get_size()
    scale = 1.0
    img = None
    # Render, trim, and re-render bigger until the trimmed image is big enough.
    for _ in range(4):
        img = trim(page.render(scale=scale).to_pil().convert("RGB"))
        if max(img.size) >= MIN_LONG_SIDE:
            break
        scale *= (MIN_LONG_SIDE + 100) / max(img.size)
    img.save(png, optimize=True)
    return img.size


def badge(src: Path, dst: Path, text: str = BADGE_TEXT) -> None:
    img = Image.open(src).convert("RGB")
    font_path = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
    size = max(28, img.width // 34)
    font = ImageFont.truetype(font_path, size) if Path(font_path).exists() else ImageFont.load_default()
    draw = ImageDraw.Draw(img)
    tw, th = draw.textbbox((0, 0), text, font=font)[2:]
    pad = size // 2
    bar_h = th + pad * 2
    canvas = Image.new("RGB", (img.width, img.height + bar_h), (31, 58, 95))
    canvas.paste(img, (0, bar_h))
    d2 = ImageDraw.Draw(canvas)
    d2.text(((img.width - tw) // 2, pad - size // 8), text, font=font, fill=(255, 255, 255))
    canvas.save(dst, optimize=True)


def render(only: list[str] | None = None) -> list[Path]:
    OUT.mkdir(parents=True, exist_ok=True)
    exe = soffice()
    made = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for fname, tab, area in SHOTS:
            if only and fname not in only and tab not in only:
                continue
            x = tmp / f"{Path(fname).stem}.xlsx"
            build_single_tab(tab, area, x)
            subprocess.run([exe, "--headless", "--calc", "--convert-to", "pdf", "--outdir", str(tmp), str(x)],
                           check=True, capture_output=True, timeout=240)
            size = pdf_to_png(tmp / f"{x.stem}.pdf", OUT / fname)
            print(f"{fname:28s} {size[0]}x{size[1]}")
            made.append(OUT / fname)
    first = OUT / SHOTS[0][0]
    if first.exists() and (not only or SHOTS[0][0] in only or SHOTS[0][1] in only):
        alt = OUT / "01b-dashboard-with-badge.png"
        badge(first, alt)
        print(f"{alt.name:28s} (A/B test version of image 1)")
        made.append(alt)
    web_copies()
    return made


SITE_IMAGES = ROOT / "site" / "images"
# (source, web name, (share of width, share of height) to keep from the top-left corner).
# The calendar is cropped to its date columns so it stays readable at web size.
WEB = [("02-simple-mode.png", "simple-mode.jpg", (1.0, 1.0)),
       ("04-payday-calendar.png", "payday-calendar.jpg", (0.34, 0.935)),
       ("01-dashboard.png", "dashboard.jpg", (1.0, 1.0))]


def web_copies(max_side: int = 1400) -> None:
    """Smaller JPEG copies of three listing images for the landing page."""
    SITE_IMAGES.mkdir(parents=True, exist_ok=True)
    for src, dst, keep in WEB:
        if not (OUT / src).exists():
            continue
        img = Image.open(OUT / src).convert("RGB")
        if keep != (1.0, 1.0):
            img = img.crop((0, 0, int(img.width * keep[0]), int(img.height * keep[1])))
        img.thumbnail((max_side, max_side), Image.LANCZOS)
        img.save(SITE_IMAGES / dst, "JPEG", quality=82, optimize=True, progressive=True)
        print(f"site/images/{dst:22s} {img.width}x{img.height}")


if __name__ == "__main__":
    render(sys.argv[1:] or None)
