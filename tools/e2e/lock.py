"""How well does the scene stick to the picture on screen?

Plays a rendered handheld film as the camera, takes screenshots, reads the printed frame number and
compares the outline the app drew with the true outline of that very frame.

Large errors in the first third of a second after the picture is found are the scene growing in, not drift.

URL needs `?view=camera&debug=1`.
python lock.py URL FILM.mjpeg TRUTH.json OUT_PREFIX [--shots 16] [--throttle 4] [--scale 1]
"""
import argparse, io, json, time
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser()
a.add_argument('url'); a.add_argument('film'); a.add_argument('truth'); a.add_argument('out')
a.add_argument('--shots', type=int, default=16); a.add_argument('--throttle', type=float); a.add_argument('--every', type=float, default=0.7)
o = a.parse_args()
truth = json.load(open(o.truth))
W, H = truth['size']
f, asp = truth['focal'], truth['aspect']
corners = np.array([[-.5, -asp / 2, 0, 1], [.5, -asp / 2, 0, 1], [.5, asp / 2, 0, 1], [-.5, asp / 2, 0, 1]])


def project(i, pts=corners):
    p = pts @ np.array(truth['poses'][i]).T
    return p[:, :2] / p[:, 2:] * f + [W / 2, H / 2], p[:, 2]


with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', headless=True, args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={o.film}'])
    c = b.new_context(viewport={'width': W, 'height': H}, locale='zh-TW', permissions=['camera'])
    page = c.new_page()
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:300]) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:400]))
    if o.throttle:
        c.new_cdp_session(page).send('Emulation.setCPUThrottlingRate', {'rate': o.throttle})
    page.goto(o.url)
    page.add_style_tag(content='.debug-outline, .player button { opacity: 0 !important }')
    start = time.time()
    errors, lost, seen = [], 0, 0
    for k in range(o.shots):
        page.wait_for_timeout(o.every * 1000)
        im = Image.open(io.BytesIO(page.screenshot(type='png'))).convert('RGB')
        # Magenta balls in the scene sit on the corners of the picture; compare them with where that frame really had them.
        g = np.asarray(im.convert('L')).astype(int)
        s = H // 40
        bits = [int(g[H * 2 // 5 + n * s + s // 2, W - s // 2] > 128) for n in range(11)]
        i = sum(v << n for n, v in enumerate(bits[1:]))
        if not bits[0] or i >= len(truth['poses']):
            print('no frame number at', round(time.time() - start, 1)); continue
        im.save(f'{o.out}-{k:02d}.png')
        want, z = project(i)
        rgb = np.asarray(im).astype(int)
        marks = (rgb[..., 0] > 200) & (rgb[..., 1] < 60) & (rgb[..., 2] > 200)
        inside = [(16 < x < W - 40 and 16 < y < H - 16) for x, y in want]
        seen += all(z > 0) and any(inside)
        got = []
        for (x, y), ok in zip(want, inside):
            if not ok: continue
            x0, y0 = int(max(0, x - 60)), int(max(0, y - 60))
            sub = marks[y0:int(y + 60), x0:int(x + 60)]
            if sub.sum() < 6: continue
            ys, xs = np.nonzero(sub)
            got.append(np.hypot(xs.mean() + x0 + .5 - x, ys.mean() + y0 + .5 - y))
        if got: errors += got
        elif any(inside): lost += 1
        print(f'frame {i:4d} corners {sum(inside)} errors', ' '.join(f'{e:.1f}' for e in got) or '-')
    print('debug', page.evaluate("document.querySelector('.debug').textContent"))
    b.close()
e = np.array(errors) if errors else np.array([np.nan])
print(f'{len(errors)} corners, median {np.median(e):.2f}px, p90 {np.percentile(e, 90):.2f}px, max {e.max():.2f}px of {W}px; frames without marks {lost}')
