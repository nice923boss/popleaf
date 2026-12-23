"""Pastes the sticker into photographs the way a phone would see it and counts
how often the detector finds it, by size. Also counts false finds without it.

    python tools/sticker/measure.py [folder with photographs ...]

Needs a release build of the beacon example.
"""
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import skimage.data

sys.path.insert(0, str(Path(__file__).parent))
sys.dont_write_bytecode = True
import make

ROOT = Path(__file__).resolve().parents[2]
EXE = ROOT / "target/release/examples/beacon.exe"
W, H, EACH = 640, 480, 150
# Drawn once, since drawing it for every frame takes longer than all the rest.
NOISE = np.random.default_rng(3).standard_normal((H + 200, W + 200, 3), np.float32)
SIZES = [14, 17, 20, 24, 28, 34, 45, 70, 130, 260, 400]


def photos(folders):
    # Those that come with the package, so nothing is downloaded.
    for n in "astronaut camera chelsea coffee coins brick grass gravel page rocket text clock".split():
        im = getattr(skimage.data, n)()
        yield cv2.cvtColor(im, cv2.COLOR_RGB2BGR) if im.ndim == 3 else cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    for f in folders:
        for p in sorted(Path(f).rglob("*")):
            if p.suffix.lower() in {".jpg", ".png", ".webp", ".jpeg"}:
                im = cv2.imdecode(np.fromfile(p, np.uint8), cv2.IMREAD_COLOR)
                if im is not None and min(im.shape[:2]) > 200:
                    yield im


def crop(im):
    h, w = im.shape[:2]
    s = rng.uniform(0.45, 1.0) * min(w / W, h / H)
    cw, ch = int(W * s), int(H * s)
    x, y = rng.integers(0, w - cw + 1), rng.integers(0, h - ch + 1)
    return cv2.resize(im[y:y + ch, x:x + cw], (W, H), interpolation=cv2.INTER_AREA if s > 1 else cv2.INTER_LINEAR)


def seen(im):
    """What the camera makes of it: light, softness, movement, noise, compression."""
    f = im.astype(np.float32) * rng.uniform(0.45, 1.15)
    x = np.linspace(-1, 1, W)[None, :, None] * rng.uniform(-0.25, 0.25)
    f = cv2.GaussianBlur(f * (1 + x), (0, 0), rng.uniform(0.45, 0.95))
    n = int(rng.integers(1, 5))
    if n > 1:
        k = np.zeros((n, n), np.float32)
        cv2.line(k, (0, int(rng.integers(0, n))), (n - 1, int(rng.integers(0, n))), 1)
        f = cv2.filter2D(f, -1, k / k.sum())
    y, x = rng.integers(0, 200, 2)
    f += NOISE[y:y + H, x:x + W] * rng.uniform(1, 6)
    ok, j = cv2.imencode(".jpg", np.clip(f, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(55, 92))])
    return cv2.cvtColor(cv2.imdecode(j, 1), cv2.COLOR_BGR2GRAY)


def paste(bg, art, size):
    """Turns the sticker in space, up to 55 degrees away from the camera."""
    turn, lean, toward = rng.uniform(0, 2 * np.pi), np.radians(rng.uniform(0, 55)), rng.uniform(0, 2 * np.pi)
    def rot(v, a):
        k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        return np.eye(3) + np.sin(a) * k + (1 - np.cos(a)) * k @ k
    r = rot([np.cos(toward), np.sin(toward), 0], lean) @ rot([0, 0, 1], turn)
    f = 0.8 * W
    z = f / size
    m = size * 0.55
    cx, cy = rng.uniform(m, W - m), rng.uniform(min(m, H / 2), max(H - m, H / 2 + 1))
    world = np.array([[-.5, -.5, 0], [.5, -.5, 0], [.5, .5, 0], [-.5, .5, 0]])
    cam = world @ r.T + [(cx - W / 2) / f * z, (cy - H / 2) / f * z, z]
    dst = (cam[:, :2] / cam[:, 2:] * f + [W / 2, H / 2]).astype(np.float32)
    # Drawn larger, then averaged down, so edges look like optics made them.
    up = 4 if size < 200 else 2
    n = min(art, key=lambda k: abs(k - size * up))
    x0, y0 = np.clip(np.floor(dst.min(0)).astype(int) - 2, 0, None)
    x1, y1 = np.minimum(np.ceil(dst.max(0)).astype(int) + 2, [W, H])
    corner = np.float32([x0, y0])
    h = cv2.getPerspectiveTransform(np.float32([[0, 0], [n, 0], [n, n], [0, n]]), (dst - corner) * up)
    big = cv2.warpPerspective(art[n], h, (int(x1 - x0) * up, int(y1 - y0) * up), flags=cv2.INTER_LINEAR)
    layer = cv2.resize(big, (int(x1 - x0), int(y1 - y0)), interpolation=cv2.INTER_AREA).astype(np.float32)
    a = layer[..., 3:] / 255
    out = bg.copy()
    out[y0:y1, x0:x1] = bg[y0:y1, x0:x1] * (1 - a) + layer[..., :3]
    return out, (cx, cy)


def run(frames):
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "f.gray"
        p.write_bytes(b"".join(f.tobytes() for f in frames))
        out = subprocess.run([str(EXE), str(p), str(W), str(H)], capture_output=True, text=True, check=True).stdout
    return np.array([[float(v) for v in l.split()] for l in out.splitlines()])


def sizes(job):
    """One size, or with size 0 only photographs."""
    global rng
    size, seed, pool, art = job
    rng = np.random.default_rng(seed)
    cv2.setNumThreads(1)
    pick = lambda: crop(pool[rng.integers(len(pool))])
    if not size:
        r = run([seen(pick()) for _ in range(500)])
        return f"{(r[:, 0] > 0).sum()} {len(r)} {r[:, 0].max():.2f}"
    made = [paste(pick(), art, size) for _ in range(EACH)]
    r = run([seen(m[0]) for m in made])
    off = np.hypot(r[:, 1] - [m[1][0] for m in made], r[:, 2] - [m[1][1] for m in made])
    hit = (r[:, 0] > 0) & (off < size * 0.3)
    bad = (r[:, 0] > 0) & ~hit
    med = lambda v: np.median(v[hit]) if hit.any() else 0
    return f"{size:7} {hit.mean():6.1%} {bad.mean():6.1%} {med(r[:, 0]):9.2f} {med(off):7.2f} {np.median(r[:, 5]):5.2f}"


def main():
    base = make.raster(make.SVG.read_text(encoding="utf-8"), 960)
    yy, xx = np.mgrid[:960, :960]
    alpha = np.clip(960 * make.EDGE / make.SIZE - np.hypot(xx - 479.5, yy - 479.5) + 0.5, 0, 1)[..., None]
    full = np.dstack([base * alpha, alpha * 255]).astype(np.uint8)
    art = {n: cv2.resize(full, (n, n), interpolation=cv2.INTER_AREA) for n in (60, 90, 140, 220, 360, 600, 960)}
    pool = list(photos(sys.argv[1:]))
    print(f"{len(pool)} photographs", flush=True)
    print("size px  found  wrong  score med  off px  ms", flush=True)
    with ProcessPoolExecutor(6) as ex:
        for line in ex.map(sizes, [(s, i, pool, art) for i, s in enumerate(SIZES)]):
            print(line, flush=True)
        for line in ex.map(sizes, [(0, 100 + i, pool, {}) for i in range(6)]):
            print("without sticker, false finds, frames, best score:", line, flush=True)


if __name__ == "__main__":
    main()
