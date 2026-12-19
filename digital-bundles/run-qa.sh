#!/usr/bin/env bash
# Runs every Prompt 0 acceptance test and writes QA-REPORT.md.
#   ./run-qa.sh
# Needs: Node 22.23.4+, `npm install` and `npx playwright install chromium` in site/,
#        and `python3 -m pip install -r requirements.txt` (macOS: brew install pango).
# Local only: builds and tests files on this computer. Deploys nothing.
set -u
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/qa-output"
rm -rf "$OUT"
mkdir -p "$OUT/pdf" "$OUT/screens"
cd "$ROOT"

echo "== 1/5 Site build: astro check + astro build =="
(cd site && npm run build) > "$OUT/build.log" 2>&1
echo $? > "$OUT/build.exit"
grep -E "errors|warnings|hints|page\(s\) built|sw.js written|error" "$OUT/build.log" | sed 's/^/   /'

echo "== 2/5 Site: 390px layout, manifest, service worker, offline =="
if [ "$(cat "$OUT/build.exit")" = "0" ]; then
  (cd site && node tests/site-acceptance.mjs) 2>&1 | tail -n 1
  cp site/test-results/site-acceptance.json "$OUT/" 2>/dev/null
  cp site/test-results/*.png "$OUT/screens/" 2>/dev/null
else
  echo "   skipped: build failed (see qa-output/build.log)"
fi

echo "== 3/5 Design tokens: WCAG AA contrast =="
(cd site && node tests/contrast.mjs) 2>&1 | tail -n 1
cp site/test-results/contrast.json "$OUT/" 2>/dev/null

echo "== 4/5 PDF template: render Letter + A4 and measure =="
if python3 -c "import weasyprint, pdfplumber" 2>/dev/null; then
  python3 shared/build_pdf.py --out "$OUT/pdf/pdf-template" > "$OUT/pdf/build.log" 2>&1
  python3 shared/check_pdf.py "$OUT/pdf/pdf-template-letter.pdf" --size letter --json "$OUT/pdf-template-letter.json" | tail -n 1
  python3 shared/check_pdf.py "$OUT/pdf/pdf-template-a4.pdf" --size a4 --json "$OUT/pdf-template-a4.json" | tail -n 1

  echo "== 5/5 PDF reuse path: long document through --body (fills pages to the bottom margin) =="
  python3 - "$OUT/pdf/long-body.html" <<'PY'
import sys
parts = []
for c in range(1, 4):
    parts.append(f"<h1>Chapter {c}</h1>")
    for s in range(1, 3):
        parts.append(f"<h2>Chapter {c} part {s}</h2>")
        parts += ["<p>" + "Long body text that fills the page so the bottom margin gets tested. " * 12 + "</p>"] * 6
open(sys.argv[1], "w").write("\n".join(parts))
PY
  python3 shared/build_pdf.py --body "$OUT/pdf/long-body.html" --title "QA Long Document" \
    --subtitle "Bottom-margin stress test" --footer "QA fixture — not for sale." --out "$OUT/pdf/long" >> "$OUT/pdf/build.log" 2>&1
  python3 shared/check_pdf.py "$OUT/pdf/long-letter.pdf" --size letter --json "$OUT/pdf-long-letter.json" | tail -n 1
  python3 shared/check_pdf.py "$OUT/pdf/long-a4.pdf" --size a4 --json "$OUT/pdf-long-a4.json" | tail -n 1
else
  echo "   skipped: WeasyPrint or pdfplumber not installed (python3 -m pip install -r requirements.txt)"
fi

python3 shared/qa_report.py "$OUT" "$ROOT/QA-REPORT.md"
