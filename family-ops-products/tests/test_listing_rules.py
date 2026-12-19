"""Listing copy rules from the kickoff: honest price, AI disclosure, no advice, no fake proof.

Limits to re-check by hand in the Etsy form (Etsy can change them): title 140 characters,
13 tags of 20 characters each.
"""
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
LISTING = ROOT / "docs" / "listing"
SITE = ROOT / "site" / "index.html"

AI_DISCLOSURE = ("I designed this planner and wrote its instructions myself. I used AI tools to help build "
                 "and check the spreadsheet formulas, and I tested every tab by hand.")
NO_ADVICE = "For planning only. Not financial, tax or legal advice."
PRICE_LINE = "Launch price $14 through Jan 31, 2027. Regular price $19 from Feb 1."

BANNED = {
    "was-price": r"\bwas\s*\$",
    "percent off": r"\d+\s*%\s*off\b",
    "strikethrough": r"~~|<\s*(s|del|strike)\b|\u0336|text-decoration\s*:\s*line-through",
    "best-selling": r"best[\s-]*sell|bestseller|top[\s-]*rated|#\s*1\b|number one",
    "reviews/ratings": r"\breviews?\b|\brated\b|\bratings?\b|testimonial|\bstars?\b|★|☆",
    "sales counts": r"\b\d[\d,]*\+?\s*(sold|sales|happy customers|families use)",
    "fake urgency": r"\bhurry\b|limited time|ends soon|act now|last chance|only \d+ left|today only",
    "advice wording": r"\byou should (pay|save|invest|spend)\b|\bwe recommend\b|\bguaranteed\b",
}


def sections(path: Path) -> dict[str, str]:
    out, current = {}, None
    for line in path.read_text().splitlines():
        if line.startswith("## "):
            current = line[3:].strip()
            out[current] = ""
        elif current:
            out[current] += line + "\n"
    return out


@pytest.fixture(scope="module")
def etsy():
    return sections(LISTING / "etsy_listing_DRAFT.md")


@pytest.fixture(scope="module")
def payhip():
    return sections(LISTING / "payhip_listing_DRAFT.md")


def title_of(sec):
    return next(ln.strip() for ln in sec["Title"].splitlines() if ln.strip())


def test_etsy_title_length_and_symbols(etsy):
    title = title_of(etsy)
    assert len(title) <= 140, len(title)
    for ch in "%:&+":  # Etsy allows each of these at most once in a title (re-check in the form)
        assert title.count(ch) <= 1, ch


def test_etsy_has_exactly_13_short_tags(etsy):
    tags = [ln[2:].strip() for ln in etsy["Tags"].splitlines() if ln.startswith("- ")]
    assert len(tags) == 13, tags
    assert len(set(tags)) == 13, "duplicate tag"
    for t in tags:
        assert len(t) <= 20, t
        assert re.fullmatch(r"[a-z0-9 ]+", t), f"letters, numbers and spaces only: {t!r}"


@pytest.mark.parametrize("which", ["etsy", "payhip"])
def test_required_lines(which, request):
    sec = request.getfixturevalue(which)
    desc = " ".join(sec["Description"].split())
    assert AI_DISCLOSURE in desc
    assert NO_ADVICE in desc
    assert "Never share your LES with anyone, including me." in desc
    assert PRICE_LINE in desc
    assert re.search(r"Version \d+\.\d+\.\d+", desc)
    assert (ROOT / "VERSION").read_text().strip() in desc


def buyer_facing(sec):
    return "\n".join(sec.get(k, "") for k in ("Title", "Tags", "Description"))


@pytest.mark.parametrize("which", ["etsy", "payhip"])
def test_no_banned_claims(which, request):
    text = buyer_facing(request.getfixturevalue(which)).lower()
    hits = {name: re.findall(rx, text, flags=re.I) for name, rx in BANNED.items()}
    assert not any(hits.values()), {k: v for k, v in hits.items() if v}


@pytest.mark.parametrize("which", ["etsy", "payhip"])
def test_only_the_two_real_prices(which, request):
    text = buyer_facing(request.getfixturevalue(which))
    assert sorted(set(re.findall(r"\$\d+(?:\.\d\d)?", text))) == ["$14", "$19"]


def test_site_follows_the_same_rules():
    if not SITE.exists():
        pytest.skip("site not built yet")
    html = SITE.read_text()
    text = " ".join(re.sub(r"<[^>]+>", " ", html).split())
    assert AI_DISCLOSURE in text
    assert NO_ADVICE in text
    assert PRICE_LINE in text
    low = text.lower()
    hits = {name: re.findall(rx, low, flags=re.I) for name, rx in BANNED.items()}
    assert not any(hits.values()), {k: v for k, v in hits.items() if v}
    assert sorted(set(re.findall(r"\$\d+(?:\.\d\d)?", text))) == ["$14", "$19"]


@pytest.mark.parametrize("bad", ["Was $29, now $14", "50% off today", "~~$19~~", "<s>$19</s>",
                                 "Best-selling planner", "500+ sold", "★★★★★ reviews", "Hurry, limited time!",
                                 "Rated 5 stars by military spouses"])
def test_banned_patterns_catch_examples(bad):
    assert any(re.search(rx, bad.lower(), flags=re.I) for rx in BANNED.values()), bad
