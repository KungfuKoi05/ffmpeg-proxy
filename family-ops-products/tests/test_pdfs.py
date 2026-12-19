"""The free calendar and the access PDF: right dates, right warnings, no silent blanks."""
import sys

import pypdfium2 as pdfium
import pytest

from conftest import ROOT
from reference_model import payday_rows

sys.path.insert(0, str(ROOT / "products" / "payday-calendar-2027"))
import build_calendar  # noqa: E402
import build_access_pdf  # noqa: E402


def pdf_text(path):
    doc = pdfium.PdfDocument(str(path))
    return len(doc), "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))


@pytest.fixture(scope="module")
def calendar_pdf(tmp_path_factory):
    return pdf_text(build_calendar.build(tmp_path_factory.mktemp("cal") / "cal.pdf"))


def test_calendar_is_one_page_and_names_every_early_payday(calendar_pdf):
    pages, text = calendar_pdf
    assert pages == 1
    text = text.replace("\u00a0", " ")
    early = [a for _, n, a, _, _ in payday_rows() if a < n]
    assert len(early) == 7
    for a in early:
        assert f"{a:%a %b %-d}" in text, a
    assert "Your first 2027 money: Thu Dec 31, 2026" in text
    for month in ("January", "June", "December"):
        assert month in text


def test_calendar_warnings_and_disclaimer(calendar_pdf):
    _, text = calendar_pdf
    assert "Only ONE payday in: Jan, May, Aug" in text
    assert "THREE paydays in: Apr, Jul, Dec" in text
    assert "Always check myPay" in text
    assert "Not financial, tax or legal advice" in text
    assert "Want every payday planned automatically?" in text


def test_access_pdf_shows_placeholders_when_links_missing(tmp_path):
    _, text = pdf_text(build_access_pdf.build(tmp_path, {}))
    for ph in ("[SHEETS_COPY_LINK_EXAMPLE]", "[SHEETS_COPY_LINK_BLANK]", "[VIDEO_LINK]", "[SUPPORT_EMAIL]"):
        assert ph in text
    assert "do not share your LES" in text


def test_access_pdf_links_are_clickable(tmp_path):
    cfg = {"sheets_copy_link_example": "https://docs.google.com/spreadsheets/d/A/copy",
           "sheets_copy_link_blank": "https://docs.google.com/spreadsheets/d/B/copy",
           "video_url": "https://example.com/video", "support_email": "help@example.com"}
    out = build_access_pdf.build(tmp_path, cfg)
    raw = out.read_bytes()
    for url in list(cfg.values())[:3] + ["mailto:help@example.com"]:
        assert url.encode() in raw, url
    _, text = pdf_text(out)
    assert "[SHEETS_COPY_LINK" not in text and "[VIDEO_LINK]" not in text
