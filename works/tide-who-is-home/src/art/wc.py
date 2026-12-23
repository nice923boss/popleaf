"""A small watercolour set: washes with dark rims, granulation, wobbling edges, pencil lines, gouache."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, zoom

F = np.float32


def rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], F)


def spline(pts, closed=False, n=14):
    p = np.asarray(pts, float)
    k = np.vstack([p[-1], p, p[:2]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(len(k) - 3):
        a, b, c, d = k[i:i + 4]
        t = np.linspace(0, 1, n, endpoint=False)[:, None]
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        out.append(p[-1:])
    return np.vstack(out)


class Paper:
    def __init__(self, w, h, s=1.0, base='#fbf5e6', seed=1):
        self.w, self.h, self.s = w, h, s
        self.W, self.H = round(w * s), round(h * s)
        self.rng = np.random.default_rng(seed)
        self.n = {c: self._noise(c, seed * 100 + c) for c in (4, 11, 36, 120)}
        fine = np.random.default_rng(seed + 5).random((round(h / 1.6), round(w / 1.6))).astype(F)
        grain = self._fit(gaussian_filter(fine, .7))
        self.grain = (grain - grain.mean()) / grain.std()
        self.a = np.ones((self.H, self.W, 3), F) * rgb(base)
        self.k = 0

    def _fit(self, g):
        z = zoom(g, (self.H / g.shape[0], self.W / g.shape[1]), order=1, grid_mode=True, mode='nearest')
        return z[:self.H, :self.W].astype(F)

    def _noise(self, cell, seed):
        r = np.random.default_rng(seed)
        g = r.random((int(self.h / cell) + 3, int(self.w / cell) + 3)).astype(F)
        z = zoom(g, (self.H / (g.shape[0] - 1), self.W / (g.shape[1] - 1)), order=3 if cell > 11 else 1, mode='nearest')[:self.H, :self.W]
        return (z - .5).astype(F) * 2

    def _slice(self, name, box):
        x0, y0, x1, y1 = box
        self.k += 1
        a = self.n[name]
        dy, dx = (self.k * 137) % self.H, (self.k * 211) % self.W
        yy = (self.H - 1) - np.abs((np.arange(y0, y1) + dy) % (2 * self.H) - self.H).clip(1)
        xx = (self.W - 1) - np.abs((np.arange(x0, x1) + dx) % (2 * self.W) - self.W).clip(1)
        return a[np.ix_(yy, xx)]

    def _mask(self, polys, pad, wobble, soft, holes=()):
        s = self.s
        P = np.vstack(polys) * s
        pad = int(pad * s + 6)
        x0, y0 = np.maximum(np.floor(P.min(0)).astype(int) - pad, 0)
        x1, y1 = np.minimum(np.ceil(P.max(0)).astype(int) + pad, (self.W, self.H))
        if x1 <= x0 or y1 <= y0:
            return None, None
        im = Image.new('L', (x1 - x0, y1 - y0), 0)
        d = ImageDraw.Draw(im)
        for p in polys:
            d.polygon([tuple(q) for q in np.asarray(p) * s - (x0, y0)], fill=255)
        for p in holes:
            d.polygon([tuple(q) for q in np.asarray(p) * s - (x0, y0)], fill=0)
        return self._edge(np.asarray(im, F) / 255, (x0, y0, x1, y1), wobble, soft), (x0, y0, x1, y1)

    def _edge(self, m, box, wobble, soft):
        s = self.s
        r = max(.6, (wobble * .9 + .5) * s)
        g = gaussian_filter(m, r)
        n = self._slice(11, box) * .6 + self._slice(4, box) * .4
        w = max(.04, soft / (wobble + 1) * .35 + .06)
        return np.clip((g + n * .26 * min(1, wobble / 2) - .5) / w / 2 + .5, 0, 1)

    # -- paint -------------------------------------------------------------

    def _wash(self, m, box, colour, alpha, rim, vary, gran, fade=None, second=None):
        x0, y0, x1, y1 = box
        s = self.s
        edge = np.clip(m - gaussian_filter(m, 5 * s), 0, 1) * 2
        v = self._slice(36, box) * .6 + self._slice(120, box) * .6 + self._slice(11, box) * .15
        den = m * alpha * np.clip(1 + v * vary + edge * rim - .12, .05, 2) * (1 + self.grain[y0:y1, x0:x1] * gran)
        if fade is not None:
            ramp = np.linspace(fade[0], fade[1], y1 - y0, dtype=F)[:, None]
            den = den * ramp
        c = rgb(colour)
        if second is not None:
            t = np.clip(.5 + self._slice(120, box) * .9 + self._slice(36, box) * .5, 0, 1)[..., None]
            c = c * (1 - t) + rgb(second) * t
        view = self.a[y0:y1, x0:x1]
        den = np.clip(den, 0, 1.25)[..., None]
        view *= np.clip(1 - den * (1 - c), .03, 1)

    def wash(self, poly, colour, alpha=.8, rim=.7, vary=.35, gran=.07, wobble=2.5, soft=1., lift=0., fade=None, second=None, holes=()):
        """One layer of transparent paint. lift clears what lies below first, so near things cover far ones."""
        polys = poly if isinstance(poly, list) and np.ndim(poly[0]) == 2 else [np.asarray(poly)]
        m, box = self._mask(polys, wobble * 3 + 8, wobble, soft, holes)
        if m is None:
            return self
        if lift:
            self._lay(m, box, '#fbf5e6', lift)
        self._wash(m, box, colour, alpha, rim, vary, gran, fade, second)
        return self

    def _lay(self, m, box, colour, alpha):
        x0, y0, x1, y1 = box
        k = np.clip(m * alpha, 0, 1)[..., None]
        view = self.a[y0:y1, x0:x1]
        view += (rgb(colour) - view) * k

    def gouache(self, poly, colour, alpha=.95, wobble=1.):
        polys = poly if isinstance(poly, list) and np.ndim(poly[0]) == 2 else [np.asarray(poly)]
        m, box = self._mask(polys, 10, wobble, .5)
        if m is not None:
            x0, y0, x1, y1 = box
            self._lay(m * (1 + np.minimum(0, self.grain[y0:y1, x0:x1]) * .06), box, colour, alpha)
        return self

    def line(self, pts, colour='#4a3b3a', width=1.6, alpha=.75, taper=True, curve=True, lay=False):
        """A pencil or brush line that swells and thins."""
        p = spline(pts, n=10) if curve and len(pts) > 2 else np.asarray(pts, float)
        if len(p) < 6:
            p = np.column_stack([np.interp(np.linspace(0, 1, 12), np.linspace(0, 1, len(p)), p[:, i]) for i in (0, 1)])
        t = np.linspace(0, 1, len(p))
        w = width * (.55 + .45 * np.sin(np.pi * t) ** .5 if taper else np.ones(len(p)))
        w = w * (1 + .25 * np.sin(t * 17 + self.k))
        d = np.gradient(p, axis=0)
        d /= np.maximum(np.linalg.norm(d, axis=1), 1e-6)[:, None]
        nrm = np.column_stack([-d[:, 1], d[:, 0]]) * w[:, None] / 2
        poly = np.vstack([p + nrm, (p - nrm)[::-1]])
        m, box = self._mask([poly], 6, .25, .3)
        if m is None:
            return self
        x0, y0, x1, y1 = box
        m = m * np.clip(1 + self.grain[y0:y1, x0:x1] * .16, 0, 1.2)
        if lay:
            self._lay(m, box, colour, alpha)
        else:
            self._lay(m, box, colour, alpha * .95)
        return self

    def text(self, words, xy, size, font, colour, index=0, weight=None, alpha=.95, anchor='mm', wash=True, second=None, halo=None, space=0):
        s = self.s
        f = ImageFont.truetype(font, round(size * s), index=index)
        if weight:
            f.set_variation_by_axes([weight])
        im = Image.new('L', (self.W, self.H), 0)
        d = ImageDraw.Draw(im)
        if space:
            total = sum(f.getlength(c) for c in words) + space * s * (len(words) - 1)
            x = xy[0] * s - total / 2
            for i, c in enumerate(words):
                d.text((x, xy[1] * s + np.sin(i * 1.9) * size * .04 * s), c, 255, f, 'lm')
                x += f.getlength(c) + space * s
        else:
            d.text((xy[0] * s, xy[1] * s), words, 255, f, anchor)
        x0, y0, x1, y1 = im.getbbox()
        p = int(16 * s)
        box = (max(0, x0 - p), max(0, y0 - p), min(self.W, x1 + p), min(self.H, y1 + p))
        g = np.asarray(im.crop(box), F) / 255
        if halo:
            self._lay(np.clip(gaussian_filter(g, size * .10 * s) * 2.6, 0, 1), box, halo, .9)
        if wash:
            m = self._edge(g, box, size / 90, .3)
            self._lay(m, box, '#fbf5e6', .97)
            self._wash(m, box, colour, alpha, .5, .3, .05, None, second)
        else:
            self._lay(g, box, colour, alpha)
        return self

    # -- shapes ------------------------------------------------------------

    def blob(self, x, y, rx, ry=None, rough=.08, n=14, turn=0):
        ry = rx if ry is None else ry
        a = np.linspace(0, 2 * np.pi, n, endpoint=False)
        r = 1 + self.rng.normal(0, rough, n)
        q = np.column_stack([np.cos(a) * rx * r, np.sin(a) * ry * r])
        c, s_ = np.cos(np.radians(turn)), np.sin(np.radians(turn))
        return spline(q @ np.array([[c, s_], [-s_, c]]) + (x, y), closed=True, n=6)

    def spatter(self, area, colour, count=40, size=(1, 4), alpha=.5):
        x0, y0, x1, y1 = area
        for _ in range(count):
            r = self.rng.uniform(*size) * self.rng.random()
            self.wash(self.blob(self.rng.uniform(x0, x1), self.rng.uniform(y0, y1), r + .7), colour, alpha, wobble=.6, rim=.4)
        return self

    def save(self, path, size=None, **kw):
        a = np.clip(self.a + self.grain[..., None] * .008, 0, 1)
        im = Image.fromarray(np.round(a * 255).astype('u1'))
        if size:
            im = im.resize(size, Image.LANCZOS)
        im.save(path, **kw)
