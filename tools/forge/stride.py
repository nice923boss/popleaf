"""Measures walking clips, for the `stride` option of kit.actor.

    python tools/forge/stride.py MODEL.glb [MODEL.glb ...]
"""
import functools
import http.server
import os
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    page = p.chromium.launch(channel='chromium').new_page()
    for model in sys.argv[1:]:
        path = os.path.relpath(os.path.abspath(model), ROOT).replace('\\', '/')
        page.goto(f'http://127.0.0.1:{server.server_port}/tools/forge/stride.html?glb=/{path}')
        page.wait_for_function("document.title[0] === '{'", timeout=40000)
        print(os.path.basename(model), page.title())
