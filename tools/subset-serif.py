"""제목용 명조(Noto Serif KR 700)를 앱이 쓰는 글자만 남겨 src/fonts/ 에 woff2로 만든다.

한글 명조 전체는 수 MB라 폰 캐시에 넣기 무겁다. 제목에 올 수 있는 글자(과목 이름, 출제 포인트 제목,
화면 문구)만 모아 서브셋한다. 데이터에 새 글자가 생기면 build.mjs가 경고하니, 그때 다시 실행한다.

  pip install fonttools brotli
  python tools/subset-serif.py <NotoSerifKR[wght].ttf 경로>

원본 글꼴: https://github.com/google/fonts/tree/main/ofl/notoserifkr (SIL OFL 1.1)
"""
import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "fonts" / "noto-serif-kr-700.woff2"
CHARS = ROOT / "src" / "fonts" / "serif-chars.txt"


def heading_chars():
    text = []
    for s in json.loads((ROOT / "data" / "subjects.json").read_text(encoding="utf-8")):
        text += [s["name"], s["short"]]
    for f in sorted((ROOT / "data" / "points").glob("*.json")):
        text += [p["title"] for p in json.loads(f.read_text(encoding="utf-8"))]
    for f in ["src/js/app.js", "src/index.html", "tools/build.mjs"]:
        text.append((ROOT / f).read_text(encoding="utf-8"))
    hangul = {c for c in "".join(text) if "가" <= c <= "힣"}
    ascii_ = {chr(i) for i in range(0x20, 0x7F)}
    return sorted(hangul | ascii_ | set("·…–—‘’“”"))


def main(src):
    chars = heading_chars()
    font = TTFont(src)
    if "fvar" in font:
        font = instancer.instantiateVariableFont(font, {"wght": 700})
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["kern", "liga", "calt"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(text="".join(chars))
    sub.subset(font)
    font.flavor = "woff2"
    font.save(OUT)
    covered = sorted(chr(c) for c in font.getBestCmap())
    CHARS.write_text("".join(c for c in covered if c >= "가"), encoding="utf-8")
    hangul = sum(1 for c in covered if c >= "가")
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1024:.0f}KB, 한글 {hangul}자")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
