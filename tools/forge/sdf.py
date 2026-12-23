"""Shapes as distance fields: soft, organic forms from a few lines.

Axes follow the scene: x to the right, y up, z towards the viewer. A field is
called with an (N, 3) array and returns the distance to its surface, negative
inside. Fields combine with | (join), - (cut), & (overlap) and, for clay-like
transitions, melt() and carve().
"""
import numpy as np

F = np.float32


def vec(*a):
    return np.asarray(a, F).reshape(-1)


def norm(a):
    return np.sqrt(np.einsum('ij,ij->i', a, a))


def smooth(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def rotation(x=0, y=0, z=0):
    """Degrees, applied x then y then z."""
    a, b, c = np.radians([x, y, z])
    rx = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])
    ry = np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
    rz = np.array([[np.cos(c), -np.sin(c), 0], [np.sin(c), np.cos(c), 0], [0, 0, 1]])
    return (rz @ ry @ rx).astype(F)


class Field:
    def __init__(self, f):
        self.f = f

    def __call__(self, p):
        return self.f(p).astype(F)

    def __or__(self, o):
        return Field(lambda p: np.minimum(self(p), o(p)))

    def __sub__(self, o):
        return Field(lambda p: np.maximum(self(p), -o(p)))

    def __and__(self, o):
        return Field(lambda p: np.maximum(self(p), o(p)))

    def melt(self, o, k=0.02):
        def f(p):
            a, b = self(p), o(p)
            h = np.maximum(k - np.abs(a - b), 0) / k
            return np.minimum(a, b) - h * h * h * k / 6
        return Field(f)

    def carve(self, o, k=0.02):
        def f(p):
            a, b = -self(p), o(p)
            h = np.maximum(k - np.abs(a - b), 0) / k
            return -(np.minimum(a, b) - h * h * h * k / 6)
        return Field(f)

    def grow(self, r):
        return Field(lambda p: self(p) - r)

    def shell(self, t):
        """A skin of thickness 2t around the surface."""
        return Field(lambda p: np.abs(self(p)) - t)

    def bump(self, g):
        return Field(lambda p: self(p) - g(p))

    def move(self, *d):
        d = vec(*d)
        return Field(lambda p: self(p - d))

    def turn(self, x=0, y=0, z=0, at=(0, 0, 0)):
        r, c = rotation(x, y, z), vec(*at)
        return Field(lambda p: self((p - c) @ r + c))

    def mirror(self):
        """The shape and its reflection in the plane x = 0."""
        return Field(lambda p: self(np.column_stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]])))

    def flip(self):
        return Field(lambda p: self(p * vec(-1, 1, 1)))

    def warp(self, g):
        return Field(lambda p: self(g(p)))


def ball(c, r):
    c = vec(*c)
    return Field(lambda p: norm(p - c) - r)


def egg(c, r, turn=(0, 0, 0)):
    """Ellipsoid with radii r."""
    c, r, m = vec(*c), vec(*r), rotation(*turn)

    def f(p):
        q = (p - c) @ m
        k0 = norm(q / r)
        k1 = np.maximum(norm(q / (r * r)), 1e-6)
        return k0 * (k0 - 1) / k1
    return Field(f)


def stick(a, b, ra, rb=None):
    """Rounded cone from a to b."""
    a, b, rb = vec(*a), vec(*b), ra if rb is None else rb
    ab = b - a
    n = float(ab @ ab) or 1e-9

    def f(p):
        q = p - a
        t = np.clip(q @ ab / n, 0, 1)
        return norm(q - t[:, None] * ab) - (ra + (rb - ra) * t)
    return Field(f)


def spline(points, n=24):
    """Catmull-Rom through the points; works for any number of columns."""
    k = np.asarray(points, float)
    k = np.vstack([2 * k[0] - k[1], k, 2 * k[-1] - k[-2]])
    out = []
    for u in np.linspace(0, len(k) - 3 - 1e-9, n):
        i, t = int(u), u - int(u)
        a, b, c, d = k[i:i + 4]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out, F)


def tube(points, n=24, flat=None):
    """Points are (x, y, z, radius). flat=(direction, factor) squeezes it like a ribbon."""
    s = spline(points, n)
    if flat is not None:
        d = vec(*flat[0]) / np.linalg.norm(flat[0])
        k = 1 / flat[1] - 1

    def f(p):
        best = np.full(len(p), 9, F)
        for a, b in zip(s[:-1], s[1:]):
            ab = b[:3] - a[:3]
            q = p - a[:3]
            t = np.clip(q @ ab / max(float(ab @ ab), 1e-12), 0, 1)
            e = q - t[:, None] * ab
            if flat is not None:
                e = e + (e @ d)[:, None] * d * k
            best = np.minimum(best, norm(e) - (a[3] + (b[3] - a[3]) * t))
        return best if flat is None else best * 0.7
    return Field(f)


def ring(c, r, t, turn=(0, 0, 0), squash=(1, 1)):
    """Torus lying in the xz plane."""
    c, m = vec(*c), rotation(*turn)

    def f(p):
        q = (p - c) @ m
        a = np.sqrt((q[:, 0] / squash[0]) ** 2 + (q[:, 2] / squash[1]) ** 2) - r
        return np.sqrt(a * a + q[:, 1] ** 2) - t
    return Field(f)


def box(c, half, r=0.0, turn=(0, 0, 0)):
    c, h, m = vec(*c), vec(*half) - r, rotation(*turn)

    def f(p):
        q = np.abs((p - c) @ m) - h
        return norm(np.maximum(q, 0)) + np.minimum(q.max(1), 0) - r
    return Field(f)


def lathe(profile, squash=(1, 1), fold=None, n=40):
    """Turned shape: profile is [(y, radius)], fold(angle, y) scales the radius."""
    s = spline(profile, n)
    order = np.argsort(s[:, 0])
    ys, rs = s[order, 0], s[order, 1]

    def f(p):
        x, z = p[:, 0] / squash[0], p[:, 2] / squash[1]
        a = np.sqrt(x * x + z * z)
        r = np.interp(p[:, 1], ys, rs)
        if fold:
            r = r * fold(np.arctan2(x, z), p[:, 1])
        side = (a - r) * 0.75
        cap = np.maximum(ys[0] - p[:, 1], p[:, 1] - ys[-1])
        return np.maximum(side, cap)
    return Field(f)


def half(axis, at, sign=1):
    """Everything where sign * coordinate < sign * at."""
    return Field(lambda p: sign * (p[:, axis] - at))


def seam(a, b, r):
    """A cord where two surfaces meet: hems, rims and piping."""
    return Field(lambda p: np.sqrt(a(p) ** 2 + b(p) ** 2) - r)


def melt(*fields, k=0.02):
    out = fields[0]
    for f in fields[1:]:
        out = out.melt(f, k)
    return out


def join(*fields):
    return Field(lambda p: np.minimum.reduce([f(p) for f in fields]))


def gradient(field, p, e=0.0015):
    g = np.column_stack([field(p + d) - field(p - d) for d in np.eye(3, dtype=F) * e])
    return g / np.maximum(norm(g), 1e-9)[:, None]


def mesh(field, lo, hi, step):
    """Triangles of the surface. Only blocks near it are sampled."""
    from skimage.measure import marching_cubes
    lo, hi = vec(*lo), vec(*hi)
    b = 12
    blocks = np.ceil((hi - lo) / (step * b)).astype(int)
    grid = np.full(blocks * b + 1, 1.0, F)
    idx = np.stack(np.meshgrid(*[np.arange(k) for k in blocks], indexing='ij'), -1).reshape(-1, 3)
    mid = lo + (idx + 0.5) * b * step
    d = field(mid.astype(F))
    near = np.abs(d) < 0.87 * b * step * 1.7
    for i, inside in zip(idx[~near], d[~near] < 0):
        if inside:
            x, y, z = i * b
            grid[x:x + b + 1, y:y + b + 1, z:z + b + 1] = -1
    cell = np.stack(np.meshgrid(*[np.arange(b + 1)] * 3, indexing='ij'), -1).reshape(-1, 3)
    todo = idx[near]
    for part in np.array_split(todo, max(1, len(todo) // 120)):
        at = (part[:, None] * b + cell).reshape(-1, 3)
        grid[tuple(at.T)] = field((lo + at * step).astype(F))
    v, f, *_ = marching_cubes(grid, 0)
    v = (lo + v * step).astype(F)
    for _ in range(2):
        v = v - gradient(field, v, step * 0.4) * field(v)[:, None] * 0.8
    return v.astype(F), f.astype(np.int32)
