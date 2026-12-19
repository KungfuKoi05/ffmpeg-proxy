#!/usr/bin/env python3
"""Measure a rendered PDF and check it against the print spec.

  python3 shared/check_pdf.py shared/build-preview/pdf-template-letter.pdf --size letter
  python3 shared/check_pdf.py shared/build-preview/pdf-template-a4.pdf --size a4 --json out.json

Checks (from the text positions actually drawn in the PDF, not from the CSS):
  1. every page is the right paper size (Letter 612x792 pt, A4 595.28x841.89 pt)
  2. body text stays inside the 0.75in (54 pt) margins on every side
  3. some body line starts exactly at the left margin (the margin really is 0.75in, not more)
  4. every page after the cover says "Page N of M" with the right N and M, inside the bottom margin
  5. each contents entry points at the page where that heading really starts (optional)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import pdfplumber

SIZES = {"letter": (612.0, 792.0), "a4": (595.28, 841.89)}
MARGIN = 54.0  # 0.75in in PDF points
TOL = 1.0


def check(pdf_path: Path, size: str, check_toc: bool = True) -> list[dict]:
    results: list[dict] = []

    def record(name: str, ok: bool, detail: str) -> None:
        results.append({"name": f"{pdf_path.name}: {name}", "pass": bool(ok), "detail": detail})

    want_w, want_h = SIZES[size]
    with pdfplumber.open(pdf_path) as pdf:
        pages = pdf.pages
        total = len(pages)

        # 1. paper size
        wrong = [i + 1 for i, p in enumerate(pages) if abs(p.width - want_w) > TOL or abs(p.height - want_h) > TOL]
        record(
            f"all {total} pages are {size} ({want_w}x{want_h} pt)",
            not wrong,
            "sizes " + ", ".join(sorted({f"{p.width:.2f}x{p.height:.2f}" for p in pages})) + (f"; wrong on pages {wrong}" if wrong else ""),
        )

        # 2 + 3. margins, measured from drawn characters
        min_left, max_right, min_top, max_bottom = 1e9, 0.0, 1e9, 0.0
        outside: list[str] = []
        for i, page in enumerate(pages):
            for ch in page.chars:
                if not ch["text"].strip():
                    continue
                in_header = ch["bottom"] <= MARGIN + TOL
                in_footer = ch["top"] >= page.height - MARGIN - TOL
                if ch["x0"] < MARGIN - TOL or ch["x1"] > page.width - MARGIN + TOL:
                    outside.append(f"p{i + 1} '{ch['text']}' x={ch['x0']:.1f}")
                if in_header or in_footer:
                    continue
                min_left = min(min_left, ch["x0"])
                max_right = max(max_right, ch["x1"])
                min_top = min(min_top, ch["top"])
                max_bottom = max(max_bottom, ch["bottom"])
        record(
            "no text in the left/right margins (0.75in = 54 pt)",
            not outside,
            f"{len(outside)} characters outside" + (f": {outside[:3]}" if outside else "") + f"; body text spans x {min_left:.1f}–{max_right:.1f} pt",
        )
        record(
            "body text starts at the 0.75in left margin",
            abs(min_left - MARGIN) <= 1.5,
            f"leftmost body text at {min_left:.2f} pt (want {MARGIN} ± 1.5)",
        )
        record(
            "body text stays inside the top and bottom margins",
            min_top >= MARGIN - TOL and max_bottom <= want_h - MARGIN + TOL,
            f"body text spans y {min_top:.1f}–{max_bottom:.1f} pt; allowed {MARGIN}–{want_h - MARGIN:.1f}",
        )

        # 4. page numbers
        problems: list[str] = []
        texts: list[str] = []
        for i, page in enumerate(pages):
            footer = page.crop((0, page.height - MARGIN, page.width, page.height))
            footer_text = footer.extract_text() or ""
            texts.append(page.extract_text() or "")
            found = re.search(r"Page (\d+) of (\d+)", footer_text)
            if i == 0:
                if found:
                    problems.append("cover shows a page number")
                continue
            if not found:
                problems.append(f"p{i + 1}: no 'Page N of M' in bottom margin")
            elif (int(found.group(1)), int(found.group(2))) != (i + 1, total):
                problems.append(f"p{i + 1}: says {found.group(0)}")
        record(
            "\"Page N of M\" correct on every page after the cover, inside the bottom margin",
            not problems,
            "; ".join(problems) or f"pages 2–{total} numbered, cover unnumbered",
        )

        # 5. contents page targets
        if check_toc:
            toc_index = next((i for i, t in enumerate(texts) if "\nContents\n" in f"\n{t}\n"), None)
            if toc_index is None:
                record("contents entries point at the right pages", False, "no Contents page found")
            else:
                entries = re.findall(r"^(.+?)\.{3,}\s*(\d+)\s*$", texts[toc_index], flags=re.MULTILINE)
                bad = []
                for title, num in entries:
                    title = title.strip()
                    actual = next(
                        (j + 1 for j in range(toc_index + 1, total) if any(line.strip() == title for line in texts[j].splitlines())),
                        None,
                    )
                    if actual != int(num):
                        bad.append(f"'{title}' says {num}, found on {actual}")
                record(
                    "contents entries point at the right pages",
                    bool(entries) and not bad,
                    "; ".join(bad) or f"{len(entries)} entries checked",
                )
    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf")
    parser.add_argument("--size", choices=sorted(SIZES), required=True)
    parser.add_argument("--no-toc", action="store_true")
    parser.add_argument("--json", help="also write results to this JSON file")
    args = parser.parse_args()
    results = check(Path(args.pdf), args.size, check_toc=not args.no_toc)
    for r in results:
        print(f"{'PASS' if r['pass'] else 'FAIL'}  {r['name']}  — {r['detail']}")
    passed = sum(r["pass"] for r in results)
    print(f"\n{passed}/{len(results)} PDF checks passed")
    if args.json:
        Path(args.json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.json).write_text(json.dumps({"passed": passed, "total": len(results), "results": results}, indent=2))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
