"""Shared fixtures: build both workbooks, recalculate them in LibreOffice, reload values."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

import openpyxl
import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = ROOT / "products" / "military-budget-2027"
sys.path.insert(0, str(PRODUCT))
sys.path.insert(0, str(Path(__file__).parent))

import build_workbook  # noqa: E402


def recalc(xlsx: Path, out_dir: Path) -> Path:
    """Open in LibreOffice headless, recalculate, save values. Returns new path."""
    out_dir.mkdir(parents=True, exist_ok=True)
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        if os.environ.get("REQUIRE_LIBREOFFICE"):  # set in CI so a missing install fails loudly
            pytest.fail("LibreOffice not installed, but REQUIRE_LIBREOFFICE is set")
        pytest.skip("LibreOffice not installed; cannot recalculate formulas")
    subprocess.run([soffice, "--headless", "--calc", "--convert-to", "xlsx:Calc MS Excel 2007 XML",
                    "--outdir", str(out_dir), str(xlsx)], check=True, capture_output=True, timeout=240)
    return out_dir / xlsx.name


def load_example():
    return yaml.safe_load((PRODUCT / "example_data.yaml").read_text())


def build_variant(tmp: Path, data: dict, label: str):
    """Build a workbook from a modified example dict, recalc, return (formulas_wb, values_wb)."""
    p = tmp / f"{label}.yaml"
    p.write_text(yaml.safe_dump(data, sort_keys=False))
    paths = build_workbook.build_all(out_dir=tmp / label, example_path=p)
    if data.get("simple_pick"):  # test hook: pick a payday on Simple Mode before recalculating
        import openpyxl as ox
        wb = ox.load_workbook(paths["EXAMPLE"])
        wb["Simple Mode"]["C5"] = data["simple_pick"]
        wb.save(paths["EXAMPLE"])
    rec = recalc(paths["EXAMPLE"], tmp / label / "recalc")
    return openpyxl.load_workbook(rec, data_only=True)


@pytest.fixture(scope="session")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("dist")
    return build_workbook.build_all(out_dir=out)


@pytest.fixture(scope="session")
def recalced_example(built, tmp_path_factory):
    out = tmp_path_factory.mktemp("recalc_ex")
    return openpyxl.load_workbook(recalc(built["EXAMPLE"], out), data_only=True)


@pytest.fixture(scope="session")
def recalced_blank(built, tmp_path_factory):
    out = tmp_path_factory.mktemp("recalc_blank")
    return openpyxl.load_workbook(recalc(built["BLANK"], out), data_only=True)
