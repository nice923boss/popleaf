"""Colouring by function: every texel knows where it sits on the model."""
import numpy as np

F = np.float32


def rgb(hex_):
    h = hex_.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], F)


#: Turns the grid of the noise away from the axes, where models have most of their flat sides.
TILT = np.linalg.qr(np.array([[0.62, 0.35, -0.70], [-0.48, 0.87, 0.10], [0.63, 0.31, 0.72]]))[0].astype(F)


def _hash(i, seed):
    h = (i[:, 0] * 374761393 + i[:, 1] * 668265263 + i[:, 2] * 1274126177 + seed * 144665) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1103515245) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF).astype(F) / 65535


def noise(p, scale=1.0, seed=0):
    """Smooth value noise, 0 to 1. scale is the number of cells per unit."""
    q = (p @ TILT) * scale
    i = np.floor(q)
    f = (q - i).astype(F)
    f = f * f * (3 - 2 * f)
    i = i.astype(np.int64)
    out = 0
    for x in (0, 1):
        for y in (0, 1):
            for z in (0, 1):
                w = (f[:, 0] if x else 1 - f[:, 0]) * (f[:, 1] if y else 1 - f[:, 1]) * (f[:, 2] if z else 1 - f[:, 2])
                out = out + w * _hash(i + np.array([x, y, z]), seed)
    return out


def fbm(p, scale=1.0, seed=0, octaves=3):
    return sum(noise(p, scale * 2 ** o, seed + o) * 0.5 ** (o + 1) for o in range(octaves)) / (1 - 0.5 ** octaves)


def strokes(p, flow, width=0.006, length=0.05, seed=0, taps=7):
    """Brush marks along a direction: noise smeared along `flow`. Returns about -1 to 1."""
    flow = np.broadcast_to(np.asarray(flow, F), p.shape)
    s = (np.arange(taps) / taps - 0.5 + _hash(np.floor(p * 900).astype(np.int64), seed)[:, None] / taps) * length
    v = sum(noise(p + flow * s[:, i:i + 1], 1 / width, seed) for i in range(taps)) / taps
    return np.clip((v - 0.5) * 4.2, -1, 1)


def mix(a, b, k):
    k = np.asarray(k, F)
    return a + (b - a) * (k[:, None] if k.ndim == 1 else k)


def step(x, at=0.0, soft=0.001):
    t = np.clip((x - at) / soft * 0.5 + 0.5, 0, 1)
    return t * t * (3 - 2 * t)


def deeper(c, k=1.0, tint=(0.60, 0.52, 0.62)):
    """The shadow side of a colour: darker, richer, a little cooler."""
    grey = c.mean(-1, keepdims=True)
    rich = grey + (c - grey) * 1.12
    return np.clip(c + (np.clip(rich, 0, 1) * np.array(tint, F) - c) * k, 0, 1)


def lighter(c, k=1.0):
    """The sunny side: brighter and a little warmer."""
    return np.clip(c + (1 - c) * np.array([0.34, 0.28, 0.14], F) * k, 0, 1)


class Brush:
    """What a paint function gets: p position, n normal, ao openness 0..1, q its own coordinates."""

    def __init__(self, p, n, ao, q=None):
        self.p, self.n, self.ao, self.q = p, n, ao, q

    @property
    def x(self): return self.p[:, 0]

    @property
    def y(self): return self.p[:, 1]

    @property
    def z(self): return self.p[:, 2]

    def flat(self, colour):
        return np.broadcast_to(rgb(colour), self.p.shape).copy()

    def along(self, d):
        """A direction laid onto the surface."""
        d = np.broadcast_to(np.asarray(d, F), self.p.shape)
        t = d - self.n * np.einsum('ij,ij->i', d, self.n)[:, None]
        return t / np.maximum(np.linalg.norm(t, axis=1), 1e-4)[:, None]

    def paint(self, c, flow=(0, 1, 0), width=0.006, length=0.05, amount=0.5, shade=1.0, seed=0, dark=(0.60, 0.52, 0.62)):
        """Turns flat colour into brushwork: strokes, soft shade in the folds, light from above."""
        s = strokes(self.p, self.along(flow), width, length, seed)
        wash = fbm(self.p, 9, seed + 40) - 0.5
        k = s * amount + wash * 0.55
        c = np.where((k > 0)[:, None], lighter(c, np.clip(k, 0, 1)[:, None] * 0.8), deeper(c, np.clip(-k, 0, 1)[:, None] * 0.6, dark))
        up = self.n[:, 1]
        c = lighter(c, (np.clip(up, 0, 1) * 0.28 * shade)[:, None])
        c = deeper(c, (np.clip(-up, 0, 1) * 0.35 * shade)[:, None], dark)
        # Shade breaks up along the strokes instead of fading evenly.
        hidden = np.clip((1 - self.ao) * (1.12 + 0.22 * s), 0, 1)
        return deeper(c, (hidden * 0.95 * shade)[:, None], dark)
