"""Renders synthetic hand-held camera sequences with ground-truth poses.

Usage: python make_sequences.py <reference image> <output dir> [names...]
Output: <name>.gray (raw 8-bit frames) and <name>.json (poses, focal).
"""
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

FPS = 30
LONG = 1280
FOCAL = 0.79  # relative to the long side, close to phone main cameras


def rodrigues(v):
    return cv2.Rodrigues(np.asarray(v, float).reshape(3, 1))[0]


def smooth_noise(n, rng, bands, fps=FPS):
    """Sum of random sinusoids: [(f_lo, f_hi, rms), ...]."""
    t = np.arange(n) / fps
    out = np.zeros(n)
    for lo, hi, rms in bands:
        s = sum(np.sin(6.2832 * rng.uniform(lo, hi) * t + rng.uniform(0, 6.28))
                for _ in range(8))
        out += s / math.sqrt(4) * rms
    return out


def look_at(tilt, az, dist, roll, off=(0, 0)):
    """Pose for a camera orbiting the page centre."""
    r = rodrigues([0, 0, roll]) @ rodrigues([0, 0, az]) @ rodrigues([tilt, 0, 0]) @ rodrigues([0, 0, -az])
    return r, np.array([off[0], off[1], dist], float)


class Path6:
    """Continuous pose path so sub-frame samples exist for blur."""

    def __init__(self, n, fn, rng, shake):
        self.n, self.fn = n, fn
        deg = math.pi / 180
        lo, hi = shake
        self.rot = [smooth_noise(n * 8, rng, [(0.15, 0.9, lo * deg), (4, 9, hi * deg)], FPS * 8) for _ in range(3)]
        self.pos = [smooth_noise(n * 8, rng, [(0.15, 0.9, lo * 0.006), (4, 9, hi * 0.004)], FPS * 8) for _ in range(3)]

    def at(self, t):
        r, p = look_at(*self.fn(t))
        i = min(max(t * 8, 0), self.n * 8 - 1.001)
        k, a = int(i), i - int(i)
        g = lambda s: s[k] * (1 - a) + s[k + 1] * a if k + 1 < len(s) else s[-1]
        dr = rodrigues([g(s) for s in self.rot])
        return dr @ r, dr @ p + np.array([g(s) for s in self.pos])


def table_texture(rng, size=2048):
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    g = 150 + 14 * np.sin(y / 9 + 5 * np.sin(x / 230) + 2 * np.sin(y / 71)) + 9 * np.sin(y / 3.1 + 3 * np.sin(x / 170))
    img = np.dstack([g * 0.62, g * 0.8, g]).astype(np.float32)
    img += rng.normal(0, 5, img.shape)
    for _ in range(70):  # clutter: papers, pens, toys
        c = rng.integers(0, size, 2)
        s = rng.integers(20, 190, 2)
        ang = rng.uniform(0, 180)
        box = cv2.boxPoints(((float(c[0]), float(c[1])), (float(s[0]), float(s[1])), ang)).astype(np.int32)
        col = rng.integers(20, 245, 3).tolist()
        cv2.fillPoly(img, [box], col)
        for k in range(6):
            p = box.mean(0) + rng.normal(0, s.min() / 4, 2)
            cv2.circle(img, (int(p[0]), int(p[1])), int(rng.integers(2, 9)), rng.integers(0, 255, 3).tolist(), -1)
    return np.clip(img, 0, 255).astype(np.uint8)


def render(ref, table, r, t, f, w, h, hand=None):
    rh, rw = ref.shape[:2]
    k = np.array([[f, 0, (w - 1) / 2], [0, f, (h - 1) / 2], [0, 0, 1.0]])
    hp = k @ np.column_stack([r[:, 0], r[:, 1], t])
    s = 5.0 / table.shape[0]  # the table spans five page widths
    m_t = hp @ np.array([[s, 0, -2.5], [0, s, -2.5], [0, 0, 1]])
    m_r = hp @ np.array([[1 / rw, 0, -0.5 + 0.5 / rw], [0, 1 / rw, -0.5 * rh / rw + 0.5 / rw], [0, 0, 1]])
    out = cv2.warpPerspective(table, m_t, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    # Pre-shrink the reference to avoid aliasing in distant views.
    size = f / t[2]
    ref_l, lv = ref, 0
    while ref_l.shape[1] > 2.2 * size:
        ref_l = cv2.pyrDown(ref_l)
        lv += 1
    if lv:
        sc = ref.shape[1] / ref_l.shape[1]
        m_r = m_r @ np.array([[sc, 0, 0.0], [0, ref.shape[0] / ref_l.shape[0], 0.0], [0, 0, 1]])
    lay = cv2.warpPerspective(ref_l, m_r, (w, h), flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(np.full(ref_l.shape[:2], 255, np.uint8), m_r, (w, h), flags=cv2.INTER_LINEAR)
    a = mask[..., None].astype(np.float32) / 255
    out = out * (1 - a) + lay * a
    if hand is not None:
        # An arm-like blob covering part of the page.
        pts = np.array([[x, y, 1] for x, y in hand]).T
        q = hp @ pts
        q = (q[:2] / q[2]).T.astype(np.int32)
        cv2.fillPoly(out, [q], (120, 150, 205))
        cv2.polylines(out, [q], True, (90, 110, 160), 5)
    return out


def photometric(img, rng, noise, gain, glare, r, t, f):
    h, w = img.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    vig = 1 - 0.22 * (((x / w - 0.5) ** 2 + (y / h - 0.5) ** 2) * 2)
    out = 255 * (np.clip(img / 255, 0, 1) ** 1.12) * vig[..., None] * gain
    if glare:
        c = r @ np.array([0.18, -0.12, 0]) + t
        u, v = f * c[0] / c[2] + w / 2, f * c[1] / c[2] + h / 2
        # Highlights slide as the camera moves.
        u, v = u + 260 * r[0, 2], v + 260 * r[1, 2]
        out += (glare * np.exp(-(((x - u) / 120) ** 2 + ((y - v) / 80) ** 2)))[..., None]
    out += rng.normal(0, 1, out.shape) * np.sqrt(np.clip(out, 0, 255) / 255 * noise ** 2 + (0.35 * noise) ** 2)
    return np.clip(out, 0, 255).astype(np.uint8)


def lerp(a, b, x):
    return a + (b - a) * min(max(x, 0), 1)


D = math.pi / 180
SCENES = {
    # name: (frames, path(t in frames) -> (tilt, az, dist, roll, off), shake(lo, hi deg), options)
    "a_tripod": (240, lambda t: (38 * D, 0.1, 1.45, 0.05, (0.02, 0.0)), (0.0, 0.0), dict(noise=5)),
    "b_handheld": (360, lambda t: (42 * D, 0.25 * math.sin(t / 60), 1.5 + 0.12 * math.sin(t / 50), 0.03, (0.03, -0.02)), (0.9, 0.10), dict(noise=5)),
    "c_orbit": (420, lambda t: (lerp(20, 68, t / 180) * D, t / 420 * 4.4, 1.7, 0.2 * math.sin(t / 70), (0, 0)), (0.7, 0.10), dict(noise=5)),
    "d_fast": (300, lambda t: (40 * D, 0.3 * math.sin(t / 25), 1.5, 0.25 * math.sin(t / 11), (0.22 * math.sin(t / 6.5), 0.10 * math.sin(t / 5.1))), (1.2, 0.2), dict(noise=6, exposure=0.55)),
    "e_occlusion": (300, lambda t: (40 * D, 0.2 * math.sin(t / 50), 1.45, 0.0, (0, 0)), (0.8, 0.10), dict(noise=5, hand=True)),
    "f_far": (300, lambda t: (45 * D, 0.2 * math.sin(t / 40), lerp(2.2, 4.4, t / 200), 0.0, (0.1, 0.05)), (0.5, 0.08), dict(noise=5)),
    "g_dark": (300, lambda t: (42 * D, 0.2 * math.sin(t / 45), 1.55, 0.0, (0, 0)), (0.8, 0.10), dict(noise=17, gain=0.34, exposure=0.9)),
    "h_leave_return": (330, lambda t: (40 * D, 0.1, 1.5, 0.0, (2.0 * math.exp(-((t - 160) / 32) ** 2), 0)), (0.8, 0.10), dict(noise=5)),
    "i_closeup_glare": (300, lambda t: (35 * D, 0.2 * math.sin(t / 45), lerp(1.4, 0.62, t / 160), 0.0, (0.05, 0.05)), (0.7, 0.10), dict(noise=5, glare=190)),
    "j_portrait_rs": (300, lambda t: (44 * D, 0.3 * math.sin(t / 45), 1.9, 0.05 * math.sin(t / 20), (0.05 * math.sin(t / 14), 0)), (0.9, 0.12), dict(noise=6, portrait=True, rolling=0.5)),
    "k_table_side": (300, lambda t: (55 * D, 2.6 + 0.3 * math.sin(t / 50), 1.7, 2.4, (0, 0)), (0.8, 0.10), dict(noise=5)),
}


def main():
    ref = cv2.imread(sys.argv[1])
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    names = sys.argv[3:] or list(SCENES)
    for name in names:
        n, fn, shake, o = SCENES[name]
        rng = np.random.default_rng(sum(map(ord, name)))
        table = table_texture(rng)
        path = Path6(n, fn, rng, shake)
        w, h = (720, 1280) if o.get("portrait") else (1280, 720)
        f = FOCAL * LONG
        poses = []
        with open(out / f"{name}.gray", "wb") as fh:
            for i in range(n):
                ex = o.get("exposure", 0.25)
                r0, t0 = path.at(i)
                hand = None
                if o.get("hand"):
                    p = lerp(-0.9, 0.05, (i - 60) / 60) if i < 200 else lerp(0.05, -0.9, (i - 200) / 50)
                    hand = [(p - 1.2, 0.0), (p + 0.25, -0.35), (p + 0.45, -0.1), (p + 0.4, 0.35), (p - 1.2, 0.5)]
                a, b = path.at(i - ex / 2), path.at(i + ex / 2)
                move = abs(a[1] - b[1]).max() * f / t0[2] + np.linalg.norm(a[0] - b[0]) * f
                subs = int(np.clip(move / 1.6, 1, 14))
                acc = np.zeros((h, w, 3), np.float32)
                for s in range(subs):
                    r, t = path.at(i + ex * ((s + 0.5) / subs - 0.5))
                    acc += render(ref, table, r, t, f, w, h, hand)
                img = acc / subs
                if o.get("rolling"):
                    # Rows are exposed at different times; truth refers to mid-frame.
                    strips, k = [], 24
                    edges = np.linspace(0, h, k + 1).astype(int)
                    for s in range(k):
                        r, t = path.at(i + o["rolling"] * ((s + 0.5) / k - 0.5))
                        strips.append(render(ref, table, r, t, f, w, h, hand)[edges[s]:edges[s + 1]])
                    img = np.concatenate(strips).astype(np.float32)
                img = photometric(img, rng, o.get("noise", 5), o.get("gain", 1.0) * (1 + 0.08 * math.sin(i / 23)), o.get("glare", 0), r0, t0, f)
                if i in (0, n // 2):
                    cv2.imwrite(str(out / f"{name}_{i}.jpg"), img)
                small = cv2.resize(img, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
                g = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                fh.write(g.tobytes())
                poses.append([*r0.ravel().tolist(), *t0.tolist()])
        json.dump(dict(w=w // 2, h=h // 2, f=f / 2, n=n, poses=poses), open(out / f"{name}.json", "w"))
        # Flat text twin for the dependency-free Rust reader.
        with open(out / f"{name}.txt", "w") as fh:
            fh.write(f"{w // 2} {h // 2} {f / 2} {n}\n")
            for p in poses:
                fh.write(" ".join(f"{v:.9g}" for v in p) + "\n")
        print(name, n, flush=True)


main()
