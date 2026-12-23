"""python look.py MODEL.glb OUT.png [key=value ...]: turntable or film strip of a model, lit like the scan page.
Keys: views=0,40,180 clip=walk times=0,.25,.5 y=0.46 d=2.3 up=0.35 cell=480 tall=1.25"""
import functools
import http.server
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def log_message(self, *a):
        pass


def main():
    glb, out, *keys = sys.argv[1:]
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    path = os.path.relpath(os.path.abspath(glb), ROOT).replace(os.sep, '/')
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chromium', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
        page = b.new_page(viewport={'width': 2400, 'height': 1200})
        page.on('pageerror', lambda e: print('page error:', e))
        page.on('console', lambda m: print(m.type, m.text) if m.type in ('error', 'warning') else None)
        page.goto(f'{base}/tools/forge/view.html?glb=/{path}&' + '&'.join(keys))
        page.wait_for_function("document.title === 'ready'", timeout=40000)
        page.locator('canvas').screenshot(path=out)
        b.close()


main()
