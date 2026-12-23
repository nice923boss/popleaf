"""Walks through every studio page and saves a picture of each.

python studio.py STUDIO_URL PASSWORD_FILE OUT_DIR [--size 1360x860] [--only works,add]
"""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright

PAGES = {
    "works": "/", "add": "/add", "collections": "/collections", "stickers": "/stickers", "check": "/check",
    "address": "/address", "claude": "/claude", "settings": "/settings",
}


async def shoot(context, base, name, path, out, problems):
    page = await context.new_page()
    page.on("pageerror", lambda e: problems.append(f"{name}: {e}"))
    page.on("console", lambda m: m.type == "error" and problems.append(f"{name}: {m.text}"))
    await page.goto(base + path)
    await page.wait_for_selector("main h1")
    await page.wait_for_timeout(5000 if path.startswith("/works/") else 1200)
    await page.screenshot(path=out / f"{name}.png", full_page=True)
    if name == "stickers":
        for i, b in enumerate(await page.query_selector_all(".tabs button")):
            await b.click()
            await page.pdf(path=out / f"stickers-{i}.pdf", prefer_css_page_size=True, print_background=False)
    wide = await page.evaluate("document.documentElement.scrollWidth - innerWidth")
    if wide > 0:
        problems.append(f"{name}: page is {wide}px wider than the window")
    await page.close()


async def main():
    a = argparse.ArgumentParser()
    a.add_argument("base")
    a.add_argument("password", type=Path)
    a.add_argument("out", type=Path)
    a.add_argument("--size", default="1360x860")
    a.add_argument("--only", default="")
    a.add_argument("--works", default="", help="slugs whose pages to visit as well")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    w, h = map(int, o.size.split("x"))
    pages = PAGES | {f"work-{s}": f"/works/{s}" for s in o.works.split(",") if s}
    chosen = {k: v for k, v in pages.items() if not o.only or k in o.only.split(",")}
    problems = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chromium", args=["--use-angle=d3d11", "--enable-gpu"])
        context = await browser.new_context(viewport={"width": w, "height": h}, locale="zh-TW")
        page = await context.new_page()
        await page.goto(o.base)
        await page.wait_for_selector(".gate input[type=password]")
        await page.screenshot(path=o.out / "gate.png")
        await page.fill(".gate input[type=password]", o.password.read_text().strip())
        await page.keyboard.press("Enter")
        await page.wait_for_selector("aside")
        await page.close()
        await asyncio.gather(*(shoot(context, o.base, k, v, o.out, problems) for k, v in chosen.items()))
        await browser.close()
    print("\n".join(problems) or "no page errors")


asyncio.run(main())
