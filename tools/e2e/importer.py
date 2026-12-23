"""Imports a package through the studio the way the owner would, and saves a picture of each step.

python importer.py STUDIO_URL PASSWORD_FILE OUT_DIR PACKAGE [--swap PICTURE] [--slug NEW] [--title TITLE] [--save]
"""
import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright

a = argparse.ArgumentParser()
a.add_argument("base"); a.add_argument("password", type=Path); a.add_argument("out", type=Path); a.add_argument("package")
a.add_argument("--swap"); a.add_argument("--slug"); a.add_argument("--title"); a.add_argument("--save", action="store_true")
a.add_argument("--size", default="1360x860")
o = a.parse_args()
o.out.mkdir(parents=True, exist_ok=True)
w, h = map(int, o.size.split("x"))

with sync_playwright() as p:
    page = p.chromium.launch(channel="chromium").new_page(viewport={"width": w, "height": h})
    page.on("pageerror", lambda e: print("[pageerror]", e))
    page.on("console", lambda m: m.type == "error" and print("[error]", m.text))
    page.request.post(o.base + "/api/login", data={"password": o.password.read_text().strip()})
    page.goto(o.base + "/add")
    shot = lambda name: page.screenshot(path=o.out / f"{name}.png", full_page=True)
    done = lambda: (page.wait_for_timeout(300), page.wait_for_selector(".progress", state="detached", timeout=60000), page.wait_for_timeout(300))
    page.wait_for_selector(".drop")
    shot("1-start")
    page.set_input_files(".drop input", o.package)
    done()
    shot("2-offer")
    if o.slug:
        page.get_by_label("網址名稱").fill(o.slug)
        page.get_by_role("button", name="套用").click()
        done()
    if o.title:
        page.get_by_label("標題").fill(o.title)
    if o.swap:
        page.set_input_files(".target input[type=file]", o.swap)
        done()
    shot("3-adjusted")
    if o.save:
        page.locator(".btn.main").click()
        page.wait_for_url("**/works/**")
        page.wait_for_timeout(4000)
        shot("4-saved")
        print(page.url)
