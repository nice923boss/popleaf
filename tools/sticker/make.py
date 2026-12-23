"""Draws the hint sticker and the template its detector compares with.

    python tools/sticker/make.py

Writes web/shared/sticker.svg and crates/tracker/src/beacon_art.rs. The rings
are what the detector looks for, so change their sizes here and nowhere else.
Needs fontTools, brotli, numpy, opencv-python and playwright.
"""
import math
from pathlib import Path

import cv2
import numpy as np
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SVG = ROOT / "web/shared/sticker.svg"
RUST = ROOT / "crates/tracker/src/beacon_art.rs"

SIZE = 240          # whole sticker, cut along a circle of radius EDGE
EDGE, OUTER, RING, DISC = 118, 110, 85, 61
FOREST, CREAM, TEXT = "#1f5b45", "#fffaf0", "#a9cf7c"
RADII, ANGLES = 12, 72

LOGO = """<path fill="#fffaf0" d="M8 38C16 34.500 25 35.500 32 41V55C25 49.800 16 48.800 8 51.500z"/>
<path fill="#efe3c8" d="M56 38C48 34.500 39 35.500 32 41V55C39 49.800 48 48.800 56 51.500z"/>
<path d="M8 54.200C16 51.600 25 52.600 32 57.800 39 52.600 48 51.600 56 54.200" fill="none" stroke="#fffaf0" stroke-width="1.600" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M32 43C30.800 33 31 27 33 20" fill="none" stroke="#fffaf0" stroke-width="2.800" stroke-linecap="round"/>
<path fill="#a9cf7c" d="M32 27.500C20.500 29.500 12.500 22.500 12 9.500 24 9.500 32.300 15.500 32 27.500z"/>
<path fill="#ffd35c" d="M32.300 34.500C31.800 23 39 15.500 51.500 15.500 52 27.500 44 35 32.300 34.500z"/>
<circle fill="#ec6a4c" cx="36" cy="11.500" r="4.600"/>"""


def fonts():
    for f in sorted((ROOT / "web/shared/fonts").glob("huninn-*.woff2")):
        font = TTFont(f)
        yield font, font.getBestCmap(), font.getGlyphSet()


def glyph(ch, faces):
    for font, cmap, shapes in faces:
        if ord(ch) in cmap:
            g = shapes[cmap[ord(ch)]]
            box = BoundsPen(shapes)
            g.draw(box)
            return g, shapes, box.bounds, font["head"].unitsPerEm
    raise SystemExit(f"no glyph for {ch}")


def around(text, faces, size, middle, step, top=True):
    """Letters standing on the dark ring, as outlines so print shops need no font."""
    out = []
    for i, ch in enumerate(text):
        g, shapes, (x0, y0, x1, y1), em = glyph(ch, faces)
        k = size / em
        a = (i - (len(text) - 1) / 2) * step
        turn = math.radians(a if top else 180 - a)
        cx, cy = 120 + middle * math.sin(turn), 120 - middle * math.cos(turn)
        r = turn if top else turn + math.pi
        c, s = math.cos(r), math.sin(r)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2 if top is None else (em * 0.38 if ord(ch) > 255 else (y0 + y1) / 2)
        # Font units have y up, so flip while turning.
        t = (k * c, k * s, k * s, -k * c, cx - k * (c * mx + s * my), cy - k * (s * mx - c * my))
        pen = SVGPathPen(shapes, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
        g.draw(TransformPen(pen, t))
        out.append(pen.getCommands())
    return " ".join(out)


def draw():
    faces = list(fonts())
    middle = (OUTER + RING) / 2
    words = around("就在附近", faces, 19, middle, 13.5) + " " + around("POPLEAF", faces, 15, middle, 8.2, top=False)
    spots = "".join(f'<circle cx="{120 + middle * math.sin(math.radians(a)):.1f}" cy="{120 - middle * math.cos(math.radians(a)):.1f}" r="{r}"/>'
                    for a, r in ((62, 2.6), (90, 4), (118, 2.6), (-62, 2.6), (-90, 4), (-118, 2.6)))
    k = 1.62
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}">
<circle cx="120" cy="120" r="{EDGE}" fill="#fff"/>
<circle cx="120" cy="120" r="{OUTER}" fill="{FOREST}"/>
<g fill="{TEXT}"><path d="{words}"/>{spots}</g>
<circle cx="120" cy="120" r="{RING}" fill="{CREAM}"/>
<circle cx="120" cy="120" r="{DISC}" fill="{FOREST}"/>
<g transform="translate({120 - 32 * k:.2f} {120 - 33.6 * k:.2f}) scale({k})">
{LOGO}
</g>
</svg>
"""


def raster(svg, px):
    html = f"<style>*{{margin:0}}svg{{display:block;width:{px}px}}</style>{svg}"
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium", headless=True)
        page = b.new_page(viewport={"width": px, "height": px})
        page.set_content(html)
        data = page.screenshot()
        b.close()
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


def template(gray, px):
    """Brightness of the disc on a polar grid, softened to what a small sticker looks like."""
    unit = OUTER / SIZE * px
    soft = cv2.GaussianBlur(gray.astype(np.float32), (0, 0), unit * 0.045)
    rows = []
    for i in range(RADII):
        r = (i + 1) / RADII * (DISC / OUTER) * 0.94
        a = np.arange(ANGLES) * 2 * np.pi / ANGLES
        x = (px / 2 + unit * r * np.sin(a)).astype(np.float32)
        y = (px / 2 - unit * r * np.cos(a)).astype(np.float32)
        rows.append(cv2.remap(soft, x[None], y[None], cv2.INTER_LINEAR)[0].round().astype(int))
    return rows


def main():
    svg = draw()
    SVG.write_text(svg, encoding="utf-8", newline="\n")
    px = 960
    gray = cv2.cvtColor(raster(svg, px), cv2.COLOR_BGR2GRAY)
    rows = template(gray, px)
    lines = "\n".join("    [" + ", ".join(map(str, r)) + "]," for r in rows)
    RUST.write_text(f"""//! Written by tools/sticker/make.py. Do not edit.

/// Outer radius of the light ring, in units of the outer radius of the dark ring.
pub const RING: f32 = {RING / OUTER:.4f};
/// Outer radius of the dark disc with the mark.
pub const DISC: f32 = {DISC / OUTER:.4f};
/// Outer radius of the dark ring, as a share of the width of the whole sticker.
pub const OUTER_SHARE: f32 = {OUTER / (2 * EDGE):.4f};
pub const RADII: usize = {RADII};
pub const ANGLES: usize = {ANGLES};

/// Brightness of the disc: rows from the middle outwards, clockwise from the top.
#[rustfmt::skip]
pub const MARK: [[u8; ANGLES]; RADII] = [
{lines}
];
""", encoding="utf-8", newline="\n")
    print(f"{SVG.stat().st_size} bytes, template {len(rows)}x{len(rows[0])}")


if __name__ == "__main__":
    main()
