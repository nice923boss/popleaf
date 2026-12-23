"""Letter the painted picture: python letter.py ART.png CARD.png"""
import math, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[4]
TITLE = '小紅帽森林'
TILT = [-9, 5, -4, 7, 10]
letters = ''
for i, ch in enumerate(TITLE):
    k = i - 2
    letters += (f'<span style="left:{1024 + k * 262}px;top:{205 + abs(k) ** 1.7 * 26 + (i % 2) * 16:.0f}px;'
                f'transform:translate(-50%,-50%) rotate({TILT[i]}deg)"><b>{ch}</b><i>{ch}</i></span>')
page_html = f'''<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="{(ROOT / 'web/shared/fonts/huninn.css').as_uri()}">
<style>body{{margin:0;width:2048px;height:2048px;overflow:hidden;position:relative;font-family:Huninn}}
img{{position:absolute;inset:0;width:2048px}} span{{position:absolute;font-size:282px;line-height:1}}
b{{position:absolute;font-weight:400;color:#143d2e;-webkit-text-stroke:52px #143d2e;stroke-linejoin:round;paint-order:stroke;filter:drop-shadow(0 12px 0 #0c281e)}}
i{{position:relative;font-style:normal;background:linear-gradient(#fffdf2 35%,#ffd35c 95%);-webkit-background-clip:text;color:transparent;-webkit-text-stroke:0}}
.leaf{{position:absolute;left:1770px;top:70px;width:150px;transform:rotate(12deg)}}</style>
<img src="{pathlib.Path(sys.argv[1]).resolve().as_uri()}">{letters}'''
html = pathlib.Path(sys.argv[2]).resolve().with_suffix('.html')
html.write_text(page_html, encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium')
    page = b.new_page(viewport={'width': 2048, 'height': 2048})
    page.goto(html.as_uri())
    page.evaluate('() => document.fonts.ready.then(() => true)')
    page.wait_for_timeout(400)
    page.screenshot(path=sys.argv[2])
    b.close()
html.unlink()
