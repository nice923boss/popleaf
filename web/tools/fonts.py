"""Splits jf open Huninn (SIL OFL 1.1) into small WOFF2 files, so a page only
loads the characters it shows. The split follows Google Fonts' slices for Noto
Sans TC, which group characters by how often they appear together.

    python web/tools/fonts.py <jf-openhuninn.ttf>
"""
import re
import sys
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

OUT = Path(__file__).resolve().parents[1] / "shared" / "fonts"
CSS = "https://fonts.googleapis.com/css2?family=Noto+Sans+TC"
AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36"


def slices(known):
    req = urllib.request.Request(CSS, headers={"User-Agent": AGENT})
    css = urllib.request.urlopen(req, timeout=30).read().decode()
    seen = set()
    for ranges in re.findall(r"unicode-range:\s*([^;]+);", css):
        points = set()
        for part in ranges.replace("U+", "").split(","):
            lo, _, hi = part.strip().partition("-")
            points |= set(range(int(lo, 16), int(hi or lo, 16) + 1))
        points = (points & known) - seen
        seen |= points
        if points:
            yield sorted(points)


def css_range(points):
    runs = []
    for p in points:
        if runs and runs[-1][1] == p - 1:
            runs[-1][1] = p
        else:
            runs.append([p, p])
    return ",".join(f"U+{a:x}" if a == b else f"U+{a:x}-{b:x}" for a, b in runs)


def build(job):
    source, index, points = job
    options = subset.Options(flavor="woff2", layout_features=["kern", "vert"], hinting=False, notdef_outline=True)
    font = subset.load_font(source, options)
    cut = subset.Subsetter(options)
    cut.populate(unicodes=points)
    cut.subset(font)
    path = OUT / f"huninn-{index:03}.woff2"
    subset.save_font(font, str(path), options)
    return path.stat().st_size


def main(source):
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("huninn*"):
        old.unlink()
    parts = list(slices(set(TTFont(source).getBestCmap())))
    with ProcessPoolExecutor(max_workers=8) as pool:
        sizes = list(pool.map(build, [(source, i, p) for i, p in enumerate(parts)]))
    faces = [
        "@font-face{font-family:Huninn;font-display:swap;"
        f"src:url(./huninn-{i:03}.woff2) format('woff2');unicode-range:{css_range(p)}}}"
        for i, p in enumerate(parts)
    ]
    head = "/* jf open Huninn, Copyright justfont, SIL Open Font License 1.1 (see OFL.txt). Made by web/tools/fonts.py. */\n"
    (OUT / "huninn.css").write_text(head + "\n".join(faces) + "\n", encoding="utf-8")
    print(f"{len(parts)} files, {sum(sizes) / 1e6:.1f} MB, largest {max(sizes) / 1e3:.0f} KB, {sum(map(len, parts))} characters")


if __name__ == "__main__":
    main(sys.argv[1])
