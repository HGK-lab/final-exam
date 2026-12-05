"""원본 PDF 쪽을 WebP 이미지로 뽑아 pages/{subject}/ 에 저장하고 pages/manifest.json 을 갱신한다.

사용법: python -I tools/extract_pages.py <doc-key> <first> <last>
  예) python -I tools/extract_pages.py java12 1 54

원본 경로는 아래 DOCS 에 상수로 둔다. scratchpad 가 지워져도 이 스크립트로 다시 만들 수 있다.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

# 이 저장소 폴더는 강의 자료 폴더 안에 있다. 다른 곳이면 LECTURE_DIR 환경변수로 지정한다.
LECTURE_DIR = Path(os.environ.get("LECTURE_DIR", Path(__file__).resolve().parents[2]))
# 시험 강조 모음.pdf 는 받은 zip 안에 있다: 압축을 풀고 그 경로를 네 번째 인자로 넘긴다.

# key: (subject, label, pdf path)
DOCS = {
    "java12": ("java", "12장 스레드와 멀티태스킹", LECTURE_DIR / "자바심화" / "12장 스레드와 멀티태스킹(11장 건너뜀).pdf"),
    "java13": ("java", "13장 입출력 스트림과 파일 입출력", LECTURE_DIR / "자바심화" / "13장 입출력 스트림과 파일 입출력.pdf"),
    "crisis": ("crisis", "위기대응 교안", LECTURE_DIR / "위기대응 교안(전체).pdf"),
    "emphasis": ("crisis", "시험 강조 모음", None),  # zip 안에 있음: 먼저 압축을 풀어 경로를 넘겨야 함
    "mobile04": ("mobile", "수업자료 4", LECTURE_DIR / "모바일 프로그래밍" / "26_MobilePB_04.pdf"),
    "mobile05": ("mobile", "수업자료 5", LECTURE_DIR / "모바일 프로그래밍" / "26_MobilePB_05.pdf"),
}

ROOT = Path(__file__).resolve().parent.parent
PAGES = ROOT / "pages"
MANIFEST = PAGES / "manifest.json"
DPI = 110
QUALITY = 70


def main() -> None:
    key, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    subject, label, pdf = DOCS[key]
    if pdf is None:
        pdf = Path(sys.argv[4])
    out_dir = PAGES / subject
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {"docs": {}, "pages": {}}
    manifest["docs"][key] = {"subject": subject, "label": label}
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["pdftoppm", "-r", str(DPI), "-png", "-f", str(first), "-l", str(last), str(pdf), f"{tmp}/p"], check=True, capture_output=True)
        for png in sorted(Path(tmp).glob("p-*.png")):
            page = int(png.stem.split("-")[-1])
            name = f"{key}-p{page:03d}.webp"
            Image.open(png).convert("RGB").save(out_dir / name, "WEBP", quality=QUALITY, method=6)
            manifest["pages"][f"{key}:{page}"] = f"pages/{subject}/{name}"
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    print(f"{key} p{first}-{last} -> {out_dir}")


if __name__ == "__main__":
    main()
