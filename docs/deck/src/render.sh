# Build the deck and its PDF. Needs: npm i pptxgenjs, Pretendard and Outfit fonts installed, LibreOffice.
set -e
cd "$(dirname "$0")"
node build.js $1.pptx >/dev/null && zip -dq $1.pptx '*/' || true
timeout 200 python3 pdf_noautospace.py $1.pptx $1.pdf >/dev/null 2>&1
