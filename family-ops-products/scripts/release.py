"""Build, test and package a release.

    python scripts/release.py            # strict: refuses to package if anything is unfinished
    python scripts/release.py --draft    # same checks, but packages anyway and names the zip -DRAFT
    python scripts/release.py --draft --no-previews   # skip re-rendering listing images (faster)

What it does, in order:
 1. Builds the EXAMPLE + BLANK workbooks, Google-Sheets-Access.pdf and the free payday calendar.
 2. Runs the whole test suite.
 3. Re-renders the listing images from the EXAMPLE file (so they always match what ships).
 4. Looks for placeholders. Strict mode allows only PRODUCT_KEY (site) and [PAYHIP_LINK] (free calendar).
 5. Checks the version number is on Start Here, in every file name and in CHANGELOG.md.
 6. Zips buyer files, the free calendar, listing images and listing text into release/.

Nothing here uploads, publishes or sends anything.
"""
import argparse
import re
import subprocess
import sys
import zipfile
from pathlib import Path

import openpyxl
import pypdfium2 as pdfium
import yaml

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ROOT / "products" / "military-budget-2027"
CALENDAR = ROOT / "products" / "payday-calendar-2027"
sys.path.insert(0, str(PRODUCT))
sys.path.insert(0, str(CALENDAR))

VERSION = (ROOT / "VERSION").read_text().strip()
PLACEHOLDER = re.compile(r"\[(?:KOI:[^\]]*|[A-Z][A-Z_]{3,})\]")
# The free calendar may ship before the Payhip page exists; the site's Payhip keys are filled in at deploy time.
ALLOWED_IN_STRICT = {"[PAYHIP_LINK]", "PRODUCT_KEY", "FREE_PRODUCT_KEY"}
OPTIONAL_CONFIG = {"payhip_planner_url"}
ETSY_MAX_BYTES = 20 * 1024 * 1024


def step(msg):
    print(f"\n== {msg}")


def build():
    import build_access_pdf
    import build_calendar
    import build_workbook
    paths = build_workbook.build_all()
    paths["ACCESS"] = build_access_pdf.build()
    paths["CALENDAR"] = build_calendar.build()
    for k, p in paths.items():
        print(f"   {k:9} {Path(p).relative_to(ROOT)}")
    return paths


def run_tests() -> bool:
    r = subprocess.run([sys.executable, "-m", "pytest", "tests", "-q"], cwd=ROOT)
    return r.returncode == 0


def xlsx_strings(path):
    wb = openpyxl.load_workbook(path)
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str):
                    yield f"{ws.title}!{c.coordinate}", c.value


def pdf_text(path):
    doc = pdfium.PdfDocument(str(path))
    return "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))


def find_placeholders(paths) -> list[tuple[str, str]]:
    found = []
    for key in ("EXAMPLE", "BLANK"):
        for where, text in xlsx_strings(paths[key]):
            found += [(f"{Path(paths[key]).name} {where}", m) for m in PLACEHOLDER.findall(text)]
    for key in ("ACCESS", "CALENDAR"):
        found += [(Path(paths[key]).name, m) for m in set(PLACEHOLDER.findall(pdf_text(paths[key])))]
    for doc in ["docs/listing/etsy_listing_DRAFT.md", "docs/listing/payhip_listing_DRAFT.md",
                "docs/FAQ_support.md"]:
        text = (ROOT / doc).read_text()
        found += [(doc, m) for m in set(re.findall(r"\[KOI:[^\]]*\]", text))]
    site = ROOT / "site" / "index.html"
    if site.exists():
        html = site.read_text()
        found += [("site/index.html", m) for m in set(PLACEHOLDER.findall(html))]
        found += [("site/index.html (fill before deploying)", m)
                  for m in sorted(set(re.findall(r"\b(?:FREE_)?PRODUCT_KEY\b", html)))]
    return found


def config_gaps() -> list[str]:
    cfg = yaml.safe_load((ROOT / "shop_config.yaml").read_text()) or {}
    gaps = [f"shop_config.yaml: {k} is empty" for k, v in cfg.items() if not v and k not in OPTIONAL_CONFIG]
    for f in ("docs/start_here_koi.md", "docs/access_note_koi.md"):
        if not (ROOT / f).exists():
            gaps.append(f"{f} is missing (Koi writes it)")
    return gaps


def version_checks(paths) -> list[str]:
    problems = []
    for key in ("EXAMPLE", "BLANK"):
        if f"v{VERSION}" not in Path(paths[key]).name:
            problems.append(f"{Path(paths[key]).name}: version missing from file name")
        texts = [t for w, t in xlsx_strings(paths[key]) if w.startswith("Start Here!")]
        if not any(f"Version {VERSION}" in t for t in texts):
            problems.append(f"{Path(paths[key]).name}: 'Version {VERSION}' not on Start Here")
    if f"## [{VERSION}]" not in (ROOT / "CHANGELOG.md").read_text():
        problems.append(f"CHANGELOG.md has no ## [{VERSION}] section")
    for p in paths.values():
        if Path(p).stat().st_size > ETSY_MAX_BYTES:
            problems.append(f"{Path(p).name} is over Etsy's 20 MB file limit")
    return problems


def package(paths, draft: bool) -> Path:
    out_dir = ROOT / "release"
    out_dir.mkdir(exist_ok=True)
    zpath = out_dir / f"Military-Family-Budget-2027-v{VERSION}{'-DRAFT' if draft else ''}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for key in ("EXAMPLE", "BLANK", "ACCESS"):
            z.write(paths[key], f"buyer-files/{Path(paths[key]).name}")
        z.write(paths["CALENDAR"], f"free-calendar/{Path(paths['CALENDAR']).name}")
        for png in sorted((PRODUCT / "previews").glob("*.png")):
            z.write(png, f"listing-images/{png.name}")
        for md in sorted((ROOT / "docs" / "listing").glob("*.md")):
            z.write(md, f"listing-text/{md.name}")
    return zpath


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--draft", action="store_true", help="package even if placeholders are left")
    ap.add_argument("--no-previews", action="store_true", help="don't re-render listing images")
    args = ap.parse_args(argv)

    step(f"Build v{VERSION}")
    paths = build()

    step("Tests")
    if not run_tests():
        print("\nRELEASE STOPPED: tests failed.")
        return 1

    if not args.no_previews:
        step("Listing images")
        r = subprocess.run([sys.executable, str(ROOT / "scripts" / "render_previews.py")], cwd=ROOT)
        if r.returncode != 0:
            print("\nRELEASE STOPPED: preview rendering failed.")
            return 1

    step("Unfinished items")
    holes = find_placeholders(paths)
    blocking = [(w, m) for w, m in holes if m not in ALLOWED_IN_STRICT]
    gaps = config_gaps()
    for w, m in holes:
        tag = "ok to ship" if m in ALLOWED_IN_STRICT else "MUST FIX"
        print(f"   [{tag}] {m}  in {w}")
    for g in gaps:
        print(f"   [MUST FIX] {g}")
    if not holes and not gaps:
        print("   none")

    step("Version and size checks")
    problems = version_checks(paths)
    for p in problems:
        print(f"   [MUST FIX] {p}")
    if problems:
        print("\nRELEASE STOPPED: fix the version/size problems above.")
        return 1
    print("   ok")

    ready = not blocking and not gaps
    if not ready and not args.draft:
        print(f"\nRELEASE STOPPED: {len(blocking) + len(gaps)} unfinished item(s) above. "
              "Fix them, or run with --draft to package a draft.")
        return 1

    step("Package")
    zpath = package(paths, draft=not ready)
    print(f"   {zpath.relative_to(ROOT)}")
    print("\nREADY TO SELL (nothing was uploaded)." if ready else
          "\nDRAFT ONLY: not ready to sell. See the MUST FIX list above.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
