"""Shoot one chapter of a work's stage preview, counting seconds from the moment the chapter starts.

python chapters.py URL OUT_PREFIX CHAPTER --at 1,3,6 [--size 1000x800] [--tap X,Y@SECOND]
                   [--film cam.mjpeg]   with view=camera in the URL: over a filmed camera
                   [--css '.x{}']       hide or change parts of the page
"""
import argparse, time
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser()
a.add_argument('url'); a.add_argument('out'); a.add_argument('chapter', type=int)
a.add_argument('--at', default='1,3,6'); a.add_argument('--size', default='1000x800'); a.add_argument('--tap', action='append', default=[]); a.add_argument('--film'); a.add_argument('--css', default='')
o = a.parse_args()
w, h = map(int, o.size.split('x'))
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
                                  *(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', f'--use-file-for-fake-video-capture={o.film}'] if o.film else [])])
    page = b.new_page(viewport={'width': w, 'height': h})
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:600]) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:600]))
    page.goto(o.url)
    page.wait_for_selector('.next.on', timeout=40000)
    page.wait_for_timeout(400)
    for _ in range(o.chapter - 1):
        page.click('.next')
        page.wait_for_timeout(250)
    if o.css:
        page.evaluate('(css) => { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s] }', o.css)
    start = time.time()
    todo = [(float(t), 'shot', t) for t in o.at.split(',')] + [(float(k.split('@')[1]), 'tap', k.split('@')[0]) for k in o.tap]
    for at, what, arg in sorted(todo):
        page.wait_for_timeout(max(0, (at - (time.time() - start)) * 1000))
        if what == 'tap':
            page.mouse.click(*map(float, arg.split(',')))
        else:
            page.screenshot(path=f'{o.out}-{arg}.png')
    b.close()
