"""Open a page like a phone would and save screenshots at given moments.

python shoot.py URL OUT_PREFIX [--at 1,3,6] [--size 390x844] [--scale 2] [--video cam.y4m|cam.mjpeg]
                [--click SELECTOR@SECOND ...] [--eval JS] [--desktop] [--throttle 4]
"""
import argparse, json, time
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser()
a.add_argument('url'); a.add_argument('out')
a.add_argument('--at', default='2'); a.add_argument('--size', default='390x844'); a.add_argument('--scale', type=float, default=2)
a.add_argument('--video'); a.add_argument('--click', action='append', default=[]); a.add_argument('--eval')
a.add_argument('--desktop', action='store_true'); a.add_argument('--throttle', type=float); a.add_argument('--full', action='store_true')
o = a.parse_args()
w, h = map(int, o.size.split('x'))
args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
if o.video:
    args += ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={o.video}']
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', headless=True, args=args)
    c = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=o.scale, is_mobile=not o.desktop, has_touch=not o.desktop, locale='zh-TW',
                      permissions=['camera'] if o.video else [])
    page = c.new_page()
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:400]) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:600]))
    page.on('requestfailed', lambda r: print('[failed]', r.url[:160], r.failure))
    if o.throttle:
        c.new_cdp_session(page).send('Emulation.setCPUThrottlingRate', {'rate': o.throttle})
    page.goto(o.url)
    start = time.time()
    todo = [(float(t), 'shot', t) for t in o.at.split(',')]
    for k in o.click:
        sel, at = k.rsplit('@', 1)
        todo.append((float(at), 'click', sel))
    for at, what, arg in sorted(todo, key=lambda x: x[0]):
        page.wait_for_timeout(max(0, (at - (time.time() - start)) * 1000))
        if what == 'click':
            if ',' in arg and arg.replace(',', '').replace('.', '').isdigit():
                page.mouse.click(*map(float, arg.split(',')))
            else:
                page.click(arg, timeout=4000)
        else:
            page.screenshot(path=f'{o.out}-{arg}.png', full_page=o.full)
    if o.eval:
        print(json.dumps(page.evaluate(o.eval), ensure_ascii=False)[:3000])
    b.close()
