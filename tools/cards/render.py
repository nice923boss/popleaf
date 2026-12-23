"""Paint and letter the cards of the sample works: python tools/cards/render.py PREVIEW_URL OUT_DIR

PREVIEW_URL is a stage preview of this folder, pushed to a test server as a work.
"""
import base64, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
# size, title, letter size, spacing, height of the title, face, outline, tilts
CARDS = {
    'library-bird': ((2000, 1282), '小鳥的捉迷藏', 212, 226, 170, '#ffffff 30%,#ffe27a 95%', '#1d5a3a', [-8, 5, -4, 6, -5, 8]),
    'owl-window': ((1428, 1999), '貓頭鷹的窗', 226, 238, 205, '#fff6d8 30%,#ffc861 95%', '#1a2358', [-8, 5, -3, 6, -7]),
    'bird-island': ((2048, 2048), '小鳥的小島', 262, 278, 215, '#ffffff 30%,#ffe27a 95%', '#0f5a7c', [-8, 6, -4, 5, 9]),
}


def page_html(art, size, title, px, step, top, face, edge, tilts):
    w, h = size
    spans = ''
    for i, ch in enumerate(title):
        k = i - (len(title) - 1) / 2
        spans += (f'<span style="left:{w / 2 + k * step:.0f}px;top:{top + abs(k) ** 1.7 * px * .07 + (i % 2) * px * .05:.0f}px;'
                  f'transform:translate(-50%,-50%) rotate({tilts[i]}deg)"><b>{ch}</b><i>{ch}</i></span>')
    return f'''<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="{(ROOT / 'web/shared/fonts/huninn.css').as_uri()}">
<style>body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;position:relative;font-family:Huninn}}
img{{position:absolute;inset:0;width:{w}px}} span{{position:absolute;font-size:{px}px;line-height:1}}
b{{position:absolute;font-weight:400;color:{edge};-webkit-text-stroke:{px * .18:.0f}px {edge};stroke-linejoin:round;paint-order:stroke;filter:drop-shadow(0 {px * .04:.0f}px 0 #0005)}}
i{{position:relative;font-style:normal;background:linear-gradient({face});-webkit-background-clip:text;color:transparent}}</style>
<img src="{art.as_uri()}">{spans}'''


with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = b.new_page(viewport={'width': 500, 'height': 500})
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:900]) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:600]))
    page.goto(sys.argv[1])
    # The page's security policy refuses wait_for_function, so ask again until the pictures are there.
    for _ in range(120):
        page.wait_for_timeout(500)
        if page.evaluate('() => !!globalThis.cards'):
            break
    else:
        sys.exit('no pictures after 60 seconds')
    for name, card in CARDS.items():
        art, html = OUT / f'{name}.art.png', OUT / f'{name}.html'
        art.write_bytes(base64.b64decode(page.evaluate('(n) => globalThis.cards[n]', name).split(',')[1]))
        html.write_text(page_html(art, *card), encoding='utf-8')
        sheet = b.new_page(viewport={'width': card[0][0], 'height': card[0][1]})
        sheet.goto(html.as_uri())
        sheet.evaluate('() => document.fonts.ready.then(() => true)')
        sheet.wait_for_timeout(300)
        sheet.screenshot(path=str(OUT / f'{name}.png'))
        sheet.close()
        html.unlink()
        art.unlink()
    b.close()
