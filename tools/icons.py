"""Draws the app icons from the logo: python tools/icons.py"""
import io
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
OUT = ROOT / 'crates/app/icons'
svg = (ROOT / 'web/scan/public/favicon.svg').read_text('utf-8')

with sync_playwright() as p:
    page = p.chromium.launch(channel='chromium').new_page(viewport={'width': 1024, 'height': 1024})
    page.set_content(f'<style>body{{margin:0}}svg{{display:block;width:1024px}}</style>{svg}')
    big = Image.open(io.BytesIO(page.screenshot(omit_background=True)))

at = lambda n: big.resize((n, n), Image.LANCZOS)
at(32).save(OUT / '32x32.png')
at(128).save(OUT / '128x128.png')
at(512).save(OUT / 'icon.png')
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
at(256).save(OUT / 'icon.ico', sizes=[(n, n) for n in sizes], append_images=[at(n) for n in sizes])
