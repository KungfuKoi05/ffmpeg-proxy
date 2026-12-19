#!/usr/bin/env python3
"""Render print-ready PDFs (US Letter + A4) from shared/pdf-template.html.

One source, two outputs. Uses WeasyPrint (pip install -r requirements.txt).

Examples
  # The template's own demo, both sizes -> shared/build-preview/pdf-template-{letter,a4}.pdf
  python3 shared/build_pdf.py

  # A product document: an HTML body fragment dropped into the template
  python3 shared/build_pdf.py --body products/pcs-reset/build/sample-day1.html \
      --title "PCS + Toddler Home Reset" --subtitle "Day 1 — Free Sample" \
      --footer "PCS + Toddler Home Reset — free sample, not for resale." \
      --out products/pcs-reset/build/sample-day1

What it does with --body
  - puts the fragment in the template's content slot,
  - builds the contents page from the fragment's <h1>/<h2> headings (adds ids if missing),
  - writes a cover from --title / --subtitle / --kicker / --footer,
  - use --no-toc for short documents (for example a 2-page sample).
"""
from __future__ import annotations

import argparse
import html
import re
import sys
from pathlib import Path

SHARED = Path(__file__).resolve().parent
DEFAULT_TEMPLATE = SHARED / "pdf-template.html"
DEFAULT_OUT = SHARED / "build-preview" / "pdf-template"
PAPER = {"letter": "letter", "a4": "A4"}


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "section"


def strip_tags(fragment: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", fragment)).strip()


def replace_slot(document: str, name: str, new_inner: str) -> str:
    pattern = re.compile(rf"(<!-- slot:{name} -->)(.*?)(<!-- /slot:{name} -->)", re.DOTALL)
    if not pattern.search(document):
        raise SystemExit(f"template is missing the <!-- slot:{name} --> markers")
    return pattern.sub(lambda m: f"{m.group(1)}\n{new_inner}\n{m.group(3)}", document, count=1)


def add_heading_ids(body: str) -> tuple[str, list[tuple[int, str, str]]]:
    """Give every h1/h2 an id and return (body, [(level, id, text), ...])."""
    headings: list[tuple[int, str, str]] = []
    used: set[str] = set()

    def fix(match: re.Match[str]) -> str:
        level, attrs, inner = int(match.group(1)), match.group(2), match.group(3)
        text = strip_tags(inner)
        found = re.search(r'\bid="([^"]+)"', attrs)
        if found:
            anchor = found.group(1)
        else:
            anchor = base = slugify(text)
            n = 2
            while anchor in used:
                anchor, n = f"{base}-{n}", n + 1
            attrs = f'{attrs} id="{anchor}"'
        used.add(anchor)
        headings.append((level, anchor, text))
        return f"<h{level}{attrs}>{inner}</h{level}>"

    body = re.sub(r"<h([12])([^>]*)>(.*?)</h\1>", fix, body, flags=re.DOTALL | re.IGNORECASE)
    return body, headings


def build_toc(headings: list[tuple[int, str, str]]) -> str:
    items = []
    for level, anchor, text in headings:
        css = ' class="toc-sub"' if level == 2 else ""
        items.append(f'<li{css}><a href="#{anchor}">{html.escape(text)}</a></li>')
    return '<nav class="toc" aria-label="Contents">\n<h2>Contents</h2>\n<ol>\n' + "\n".join(items) + "\n</ol>\n</nav>"


def build_cover(title: str, subtitle: str, kicker: str, footer: str) -> str:
    e = html.escape
    return f"""<section class="cover">
  <div class="cover-band">
    <p class="cover-kicker">{e(kicker)}</p>
    <h1 class="cover-title"><span class="doc-title">{e(title)}</span></h1>
    <p class="cover-subtitle">{e(subtitle)}</p>
  </div>
  <div class="cover-meta">
    <p class="doc-footer small muted">{e(footer)}</p>
  </div>
</section>"""


def assemble(args: argparse.Namespace) -> tuple[str, Path]:
    template_path = Path(args.template).resolve()
    document = template_path.read_text(encoding="utf-8")

    # Inline the design tokens so the PDF never depends on where it is rendered from.
    tokens = (template_path.parent / "design-tokens.css").read_text(encoding="utf-8")
    document = document.replace('<link rel="stylesheet" href="design-tokens.css" />', f"<style>\n{tokens}\n</style>")

    base_dir = template_path.parent
    if args.body:
        body_path = Path(args.body).resolve()
        body, headings = add_heading_ids(body_path.read_text(encoding="utf-8"))
        document = replace_slot(document, "content", f"<main>\n{body}\n</main>")
        document = replace_slot(document, "toc", "" if args.no_toc else build_toc(headings))
        document = replace_slot(document, "cover", build_cover(args.title, args.subtitle, args.kicker, args.footer))
        document = re.sub(r"<title>.*?</title>", f"<title>{html.escape(args.title)}</title>", document, count=1)
        base_dir = body_path.parent  # images in the body resolve next to the body file
    return document, base_dir


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE))
    parser.add_argument("--body", help="HTML fragment to place in the content slot")
    parser.add_argument("--title", default="Product Title")
    parser.add_argument("--subtitle", default="")
    parser.add_argument("--kicker", default="Placeholder — not for sale.")
    parser.add_argument("--footer", default="Placeholder — not for sale.")
    parser.add_argument("--no-toc", action="store_true", help="leave out the contents page")
    parser.add_argument("--sizes", default="letter,a4", help="comma list: letter,a4")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="output path without extension")
    parser.add_argument("--html-only", action="store_true", help="write the assembled HTML and skip PDF rendering")
    args = parser.parse_args(argv)

    document, base_dir = assemble(args)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    html_path = out.with_suffix(".html")
    html_path.write_text(document, encoding="utf-8")
    print(f"wrote {html_path}")
    if args.html_only:
        return 0

    try:
        from weasyprint import HTML
    except ImportError:
        print(
            "WeasyPrint is not installed, so only the HTML preview was written.\n"
            "Install it with: python3 -m pip install -r requirements.txt\n"
            "(macOS also needs: brew install pango)",
            file=sys.stderr,
        )
        return 2

    for size in [s.strip().lower() for s in args.sizes.split(",") if s.strip()]:
        if size not in PAPER:
            raise SystemExit(f"unknown size {size!r}; use letter or a4")
        pdf_path = Path(f"{out}-{size}.pdf")
        # A later author rule beats the template's "size: letter", so append it to <head>.
        sized = document.replace("</head>", f"<style>@page {{ size: {PAPER[size]}; }}</style>\n</head>", 1)
        doc = HTML(string=sized, base_url=str(base_dir) + "/").render()
        doc.write_pdf(pdf_path)
        print(f"wrote {pdf_path} ({len(doc.pages)} pages, {size})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
