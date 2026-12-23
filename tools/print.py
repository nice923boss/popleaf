"""Makes the sheets people print (A4, true size): python tools/print.py popleaf.example.com  ->  print/*.pdf"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

if len(sys.argv) != 2:
    sys.exit(__doc__)
SITE = sys.argv[1]
ROOT = Path(__file__).resolve().parent.parent
STICKER = (ROOT / 'web/shared/sticker.svg').as_uri()
art = lambda path: (ROOT / 'works' / path).as_uri()
CSS = """@page { size: A4; margin: 0 } * { box-sizing: border-box; margin: 0 }
body { width: 210mm; height: 296mm; padding: 14mm; font: 10.5pt/1.7 'Noto Sans TC','Microsoft JhengHei',sans-serif; color: #23332c }
h1 { font-size: 15pt } p { color: #5b6a5e } img { display: block }
.card { width: 150mm; margin: 12mm auto; outline: .2mm dashed #b9ad8e; outline-offset: 1.5mm }
.row { display: flex; gap: 9mm; align-items: flex-end; justify-content: center; margin-top: 9mm }
body:has(.poster) { padding: 0; display: grid; place-items: center }
.poster { max-width: 190mm; max-height: 276mm }
figure { text-align: center; font-size: 9pt; color: #5b6a5e }"""
row = lambda mm, n, far: '<div class="row">' + ''.join(
    f'<figure><img src="{STICKER}" style="width:{mm}mm"><figcaption>{mm // 10} 公分，約 {far} 公尺內</figcaption></figure>' for _ in range(n)) + '</div>'
card = lambda title, path: (
    f'<h1>Popleaf 示範卡：{title}</h1><p>用「實際大小 100%」列印，圖片寬 15 公分。紙張放平，避免反光。</p>'
    f'<img class="card" src="{art(path)}"><p>手機開啟 {SITE}，按「開啟相機」，對準圖片。</p>')
# Wall posters fill the sheet: hung on a wall, they are read from further away.
poster = lambda path: f'<img class="poster" src="{art(path)}">'
PAGES = {
    '示範卡_小紅帽.pdf': card('小紅帽與餓肚子的大野狼', 'red-hood/images/card.png'),
    '示範卡_小鳥的捉迷藏.pdf': card('小鳥的捉迷藏', 'library-bird/images/card.png'),
    '示範卡_小鳥的小島.pdf': card('小鳥的小島', 'bird-island/images/card.png'),
    '示範海報_退潮了誰在家.pdf': poster('tide-who-is-home/target.png'),
    '示範海報_貓頭鷹的窗.pdf': poster('owl-window/images/card.png'),
    '提示貼紙.pdf': '<h1>Popleaf 提示貼紙</h1><p>用「實際大小 100%」列印，沿外框剪下，貼在目標圖片附近。相機看到它就提示「就在附近」。距離是模擬值，現場請先試一次。</p>'
                + row(80, 2, 1.4) + row(50, 3, 0.9),
}
(ROOT / 'print').mkdir(exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chromium')
    page = browser.new_page()
    for name, body in PAGES.items():
        sheet = ROOT / 'print' / '_sheet.html'
        sheet.write_text(f'<!doctype html><meta charset="utf-8"><style>{CSS}</style>{body}', encoding='utf-8')
        page.goto(sheet.as_uri())
        page.pdf(path=str(ROOT / 'print' / name), prefer_css_page_size=True, print_background=True)
        sheet.unlink()
    browser.close()
