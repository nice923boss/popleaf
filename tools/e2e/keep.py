"""Checks that a phone fetches a work once: reopening the browser, losing the network, a small update.

python keep.py WORK_URL OUT_DIR [--then "command that publishes an update"]
"""
import argparse, pathlib, shutil, subprocess, tempfile, time
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser()
p.add_argument('url'); p.add_argument('out'); p.add_argument('--then')
a = p.parse_args()
out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
profile = tempfile.mkdtemp()
ready = "() => !!document.querySelector('.stock.ready')"
bad = []


def visit(pw, name, scene=False, cut=False):
    """Opens the browser anew on the same profile and returns the files it asked for."""
    c = pw.chromium.launch_persistent_context(profile, channel='chromium', headless=True, viewport={'width': 390, 'height': 844},
                                              device_scale_factor=2, args=['--use-angle=d3d11', '--enable-gpu'])
    page = c.pages[0]
    asked, errors = [], []
    page.on('request', lambda r: asked.append(r.url.split('/', 3)[3]) if '/d/' in r.url or '/f/' in r.url else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    t = time.time()
    page.goto(a.url)
    page.screenshot(path=out / f'{name}-start.png')
    while not page.evaluate(ready) and time.time() - t < 40:
        time.sleep(.05)
    took = time.time() - t
    page.screenshot(path=out / f'{name}-ready.png')
    if cut:
        c.set_offline(True)
    if scene:
        page.click('.intro .plain')
        time.sleep(4)
        said = page.evaluate("() => document.querySelector('.caption')?.textContent")
        if not said: bad.append(f'{name}: the story did not start')
        page.screenshot(path=out / f'{name}-scene.png')
    store = page.evaluate("async () => { const c = await caches.open('popleaf-files'); return [(await c.keys()).length, Object.keys(JSON.parse(localStorage.getItem('popleaf-files') ?? '{}')).length, await navigator.storage.persisted()] }")
    c.close()
    if [e for e in errors if 'INTERNET_DISCONNECTED' not in e]: bad.append(f'{name}: {errors}')
    kept = [u for u in asked if u.startswith('d/')]
    print(f'{name}: {len(kept)} kept files and {[u for u in asked if u not in kept]} asked, ready after {took:.1f}s, kept/diary/persisted {store}, errors {errors[:3]}')
    return kept


with sync_playwright() as pw:
    first = visit(pw, 'first')
    again = visit(pw, 'again', scene=True, cut=True)
    if not first: bad.append('nothing fetched the first time')
    if again: bad.append(f'fetched again: {again}')
    if a.then:
        subprocess.run(a.then, shell=True, check=True, capture_output=True)
        update = visit(pw, 'update')
        if len(update) != 1: bad.append(f'update fetched {len(update)} files')
shutil.rmtree(profile, ignore_errors=True)
print('FAILED: ' + '; '.join(bad) if bad else 'ok')
