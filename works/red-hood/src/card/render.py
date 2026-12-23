"""Save the picture painted by scene.js: python render.py PREVIEW_URL OUT.png"""
import base64, sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = b.new_page(viewport={'width': 500, 'height': 500})
    page.on('console', lambda m: print(f'[{m.type}]', m.text[:900]) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: print('[pageerror]', str(e)[:600]))
    page.goto(sys.argv[1])
    # The page's security policy refuses wait_for_function, so ask again until the picture is there.
    for _ in range(120):
        page.wait_for_timeout(500)
        picture = page.evaluate('() => globalThis.card ?? null')
        if picture:
            break
    else:
        sys.exit('no picture after 60 seconds')
    open(sys.argv[2], 'wb').write(base64.b64decode(picture.split(',')[1]))
    b.close()
