"""Drive the offline workbench (one HTML file, opened from disk) through everything it does.

python workbench.py WORKBENCH.html OUT_DIR GIVEN [--video cam.mjpeg] [--size 1200x860]
GIVEN: a .popleaf file, a picture, or the folder of a work
"""
import argparse, pathlib, time
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser()
a.add_argument('page'); a.add_argument('out'); a.add_argument('given')
a.add_argument('--video'); a.add_argument('--size', default='1200x860')
o = a.parse_args()
w, h = map(int, o.size.split('x'))
out = pathlib.Path(o.out); out.mkdir(parents=True, exist_ok=True)
given = pathlib.Path(o.given)
args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
if o.video:
    args += ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={o.video}']
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', headless=True, args=args)
    page = b.new_page(viewport={'width': w, 'height': h}, locale='zh-TW', accept_downloads=True)
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:400]) if m.type in ('error', 'warning') else None)
    page.set_default_timeout(15000)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:600]))
    page.on('requestfailed', lambda r: print('[failed]', r.url[:160], r.failure))
    page.goto(pathlib.Path(o.page).resolve().as_uri())
    page.wait_for_selector('.bench-start')
    page.screenshot(path=out / '1-start.png')
    start = time.time()
    if given.is_dir():
        page.set_input_files('input[webkitdirectory]', str(given))
    else:
        page.set_input_files('input:not([webkitdirectory])', str(given))
    if given.suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'):
        page.wait_for_selector('.target')
        page.screenshot(path=out / '2-picture.png')
    else:
        page.wait_for_selector('.bench header')
        print(f'manifest read after {time.time() - start:.1f}s')
        page.wait_for_selector('.bench .target, .bench .issues, .bench-start .issues', timeout=60000)
        print(f'checked after {time.time() - start:.1f}s')
        page.wait_for_timeout(300)
        page.screenshot(path=out / '2-report.png', full_page=True)
        page.get_by_role('button', name='立體預覽').click()
        page.wait_for_selector('.player[data-mode=stage]')
        page.wait_for_timeout(9000)
        page.screenshot(path=out / '3-stage.png')
        page.evaluate('() => window.popleaf.close()')
        with page.expect_download() as d:
            page.get_by_role('button', name='打包成').click()
        d.value.save_as(out / d.value.suggested_filename)
        print('packed', d.value.suggested_filename, (out / d.value.suggested_filename).stat().st_size)
        if o.video:
            page.get_by_role('button', name='用相機試').click()
            page.wait_for_timeout(9000)
            print(page.evaluate('() => JSON.stringify(window.popleaf.engine.stats)'))
            page.screenshot(path=out / '4-camera.png')
    b.close()
