"""Shapes, skeleton and weight helpers shared by the characters."""
import numpy as np

from forge import Part, near
from paint import rgb
from sdf import F, Field, smooth, spline, tube, vec

L, R = 1, -1


def oval(cx, cy, a, b, lean=0.0):
    c, s = np.cos(lean), np.sin(lean)

    def f(x, y):
        u, v = x - cx, y - cy
        u, v = u * c + v * s, -u * s + v * c
        k0 = np.sqrt((u / a) ** 2 + (v / b) ** 2)
        k1 = np.maximum(np.sqrt((u / a ** 2) ** 2 + (v / b ** 2) ** 2), 1e-6)
        return k0 * (k0 - 1) / k1
    return f


def arc(points, r0, r1=None):
    """A brush line through 2D points, thick in the middle."""
    r1 = r0 * 0.45 if r1 is None else r1
    s = spline([(*p, 0) for p in points], 14)[:, :2]
    rr = r1 + (r0 - r1) * np.sin(np.linspace(0, np.pi, len(s)))

    def f(x, y):
        q, best = np.column_stack([x, y]), np.full(len(x), 9, F)
        for a, b, ra, rb in zip(s[:-1], s[1:], rr[:-1], rr[1:]):
            ab = b - a
            t = np.clip((q - a) @ ab / max(ab @ ab, 1e-12), 0, 1)
            d = q - a - t[:, None] * ab
            best = np.minimum(best, np.sqrt((d ** 2).sum(1)) - (ra + (rb - ra) * t))
        return best
    return f


def ink(colour):
    return lambda b: b.flat(colour)


def lock(points, flat=None, n=20):
    return tube(points, n, flat)


def pair(name, parent, at):
    up = parent if parent in ('hips', 'chest', 'head') else None
    return [(f'{name}_{k}', up or f'{parent}_{k}', (s * at[0], at[1], at[2])) for k, s in (('l', L), ('r', R))]


def side(p, name):
    return {f'{name}_l': (p[:, 0] > 0) * 1.0, f'{name}_r': (p[:, 0] <= 0) * 1.0}


def arm_weights(s, joints):
    """Shoulder, elbow and wrist share the sleeve between them."""
    k = 'l' if s > 0 else 'r'

    def f(p):
        a, b, c = (vec(s * q[0], q[1], q[2]) for q in joints)
        d = c - a
        t = (p - a) @ d / (d @ d)
        e = float((b - a) @ d / (d @ d))
        bend, end, start = smooth(t, e - 0.16, e + 0.16), smooth(t, 0.92, 1.06), smooth(t, -0.14, 0.10)
        return {'chest': 1 - start, f'arm_{k}': start * (1 - bend), f'fore_{k}': bend * (1 - end), f'hand_{k}': end}
    return f


def side_part(name, make, s, lo, hi, step_, tris, paint, bones, **kw):
    k = 'l' if s > 0 else 'r'
    a, b = (lo, hi) if s > 0 else ((-hi[0], lo[1], lo[2]), (-lo[0], hi[1], hi[2]))
    return Part(f'{name}_{k}', make(s), a, b, step_, tris, paint, bones(s) if callable(bones) else f'{bones}_{k}', **kw)
