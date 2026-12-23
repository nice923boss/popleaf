"""Builds a work in the studio from a picture, a green-screen video and a cut-out, then publishes it.

python builder.py STUDIO_URL PASSWORD_FILE OUT_DIR TARGET PIECE [PIECE ...]
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base, password, out, target, *pieces = sys.argv[1:]
out = Path(out)
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chromium", args=["--use-angle=d3d11", "--enable-gpu"])
    page = browser.new_page(viewport={"width": 1360, "height": 860}, locale="zh-TW")
    page.set_default_timeout(12000)
    page.on("pageerror", lambda e: print("pageerror", e))
    page.goto(base)
    page.fill(".gate input[type=password]", Path(password).read_text().strip())
    page.keyboard.press("Enter")
    page.wait_for_selector("aside")

    page.click("nav a[href='/check']")
    page.set_input_files("input[type=file]", [target])
    page.wait_for_selector(".facts", timeout=12000)
    page.screenshot(path=out / "check.png", full_page=True)

    page.click("nav a[href='/add']")
    page.click("text=用圖片和素材組成")
    page.set_input_files("input[type=file]", [target])
    page.wait_for_selector(".target .facts", timeout=12000)
    page.fill("input[type=text] >> nth=0", "素材組成測試")
    page.fill("input[type=text] >> nth=1", "build-test")
    page.set_input_files("input[type=file][multiple]", pieces)
    page.wait_for_selector(".piece")
    for i, x in enumerate([-0.4, 0.4]):
        page.locator(".piece").nth(i).locator("input[type=range]").nth(1).fill(str(x))
    page.locator(".piece").nth(0).locator("select").select_option("green")
    page.click("button:has-text('看看效果')")
    page.wait_for_selector(".frame iframe", timeout=12000)
    page.wait_for_timeout(6000)
    page.screenshot(path=out / "build.png", full_page=True)
    page.click("text=完成，去作品頁發布")
    page.click("main button:has-text('發布')")
    page.wait_for_timeout(1500)
    if page.locator("dialog[open]").count():
        page.screenshot(path=out / "ask.png")
        page.locator("dialog[open] .btn").last.click()
    page.wait_for_timeout(4000)
    page.screenshot(path=out / "work.png")
    print("title:", page.inner_text("main h1"), "| state:", page.inner_text("main h1 + *"))
    browser.close()
