"""場景道具 / the cottage, the forest floor and small things. y is up."""
import numpy as np

import rig as rigging
from forge import Model, Part
from paint import deeper, fbm, lighter, mix, noise, rgb, step, strokes
from parts import L, R, arc, ink, oval
from sdf import F, Field, ball, box, egg, half, join, lathe, melt, ring, seam, smooth, spline, stick, tube, vec


def slab(outline, z0, z1, axis=2):
    """An outline drawn on a wall, given thickness. axis 2 faces front, axis 0 faces sideways."""
    a = 0 if axis == 2 else 2
    return Field(lambda p: np.maximum(outline(p[:, a], p[:, 1]), np.abs(p[:, axis] - (z0 + z1) / 2) - (z1 - z0) / 2))


def arch(cx, y0, y1, r):
    """A doorway: straight sides and a round top."""
    def f(x, y):
        q = np.hypot(x - cx, np.maximum(y - (y1 - r), 0)) - r
        return np.maximum(q, y0 - y)
    return f


# ---- cottage ---------------------------------------------------------------
W, D, EAVE = 0.27, 0.25, 0.44


def roof_top(p):
    x, z = np.abs(p[:, 0]), p[:, 2]
    crooked = 0.018 * np.sin(z * 5 + 0.7) + 0.05 * p[:, 0]
    return 0.905 + 0.42 * z * z + crooked - (1.62 * x - 1.05 * x * x)


def under_roof(gap):
    return Field(lambda p: (p[:, 1] - roof_top(p) + gap) * 0.60)


def rows(p):
    """Which shingle: row down the slope and column along the ridge."""
    s = np.abs(p[:, 0]) * 1.55 * 11.5 + 0.10 * np.sin(p[:, 2] * 21) + 0.12
    row = np.floor(s)
    c = p[:, 2] * 11 + row * 0.5 + np.sign(p[:, 0]) * 0.25
    return s - row, row, c - np.floor(c), np.floor(c)


def shingle(p):
    s, row, c, col = rows(p)
    gap = np.minimum(c, 1 - c)
    round_ = s - 0.30 * (1 - (2 * np.abs(c - 0.5)) ** 2.4)
    return 0.016 * np.clip(s, 0, 1) - 0.012 * np.exp(-(gap / 0.06) ** 2) - 0.004 * noise(np.column_stack([row, col, row * 0]) * 1.7, 1, 4) * (round_ > 0)


walls = Field(lambda p: np.maximum(np.maximum(np.abs(p[:, 0]) - W - 0.10 * np.maximum(0.10 - p[:, 1], 0), np.abs(p[:, 2]) - D), -p[:, 1])) & under_roof(0.03)
front_door, frame_door = arch(0.045, 0.03, 0.375, 0.088), arch(0.045, 0.03, 0.405, 0.118)
gable_window = lambda x, y: np.hypot(x - 0.0, y - 0.635) - 0.056
front_window = lambda x, y: np.maximum(np.abs(x + 0.158) - 0.056, np.abs(y - 0.272) - 0.066)
side_window = lambda z, y: np.maximum(np.abs(z + 0.02) - 0.070, np.abs(y - 0.275) - 0.068)

plaster = walls.bump(lambda p: 0.0045 * (fbm(p, 14, 2) - 0.5))
plaster = plaster - slab(front_door, D - 0.035, D + 0.1) - slab(gable_window, D - 0.025, D + 0.1) - slab(front_window, D - 0.025, D + 0.1)
plaster = plaster - slab(side_window, W - 0.025, W + 0.1, 0) - slab(side_window, -W - 0.1, -W + 0.025, 0)

roof = Field(lambda p: np.maximum.reduce([
    (np.abs(p[:, 1] - roof_top(p) + 0.018) - 0.026) * 0.60 - shingle(p) * (p[:, 1] > roof_top(p) - 0.018),
    np.abs(p[:, 0]) - 0.435 - 0.008 * np.sin(p[:, 2] * 60), np.abs(p[:, 2]) - 0.335 - 0.008 * np.sin(np.abs(p[:, 0]) * 50)])).grow(0.002)
ridge = tube([(0, 0.940 + 0.42 * z * z + 0.018 * np.sin(z * 5 + 0.7), z, 0.030) for z in np.linspace(-0.345, 0.345, 7)], 24).bump(lambda p: 0.006 * np.cos(p[:, 2] * 95))
boards = Field(lambda p: np.maximum((np.abs(p[:, 1] - roof_top(p) + 0.062) - 0.024) * 0.62, np.abs(np.abs(p[:, 2]) - 0.318) - 0.014)) & half(0, 0.418) & half(0, -0.418, -1)


def beam(a, b, r=0.017):
    return stick(a, b, r, r)


F0, S0 = D + 0.004, W + 0.004
timber = join(
    *[beam((s * 0.262, 0.05, z * F0), (s * 0.262, 0.52, z * F0), 0.020) for s in (L, R) for z in (1, -1)],
    *[beam((-0.262, 0.455, z * F0), (0.262, 0.455, z * F0)) for z in (1, -1)],
    *[beam((s * 0.150, 0.455, z * F0), (s * 0.085, 0.660, z * F0), 0.013) for s in (L, R) for z in (1, -1)],
    *[beam((s * S0, 0.43, -0.24), (s * S0, 0.43, 0.24)) for s in (L, R)],
    *[beam((s * S0, 0.06, z), (s * S0, 0.43, z), 0.014) for s in (L, R) for z in (-0.135, 0.095)],
    beam((-0.245, 0.10, -F0), (0.0, 0.445, -F0), 0.014), beam((0.245, 0.10, -F0), (0.0, 0.445, -F0), 0.014),
).bump(lambda p: 0.0016 * np.cos(p[:, 1] * 160 + p[:, 0] * 90 + 4 * noise(p, 20, 1)))

glass = join(slab(gable_window, D - 0.022, D - 0.014), slab(front_window, D - 0.022, D - 0.014),
             slab(side_window, W - 0.022, W - 0.014, 0), slab(side_window, -W + 0.014, -W + 0.022, 0))


def rim(outline, at, axis=2, r=0.013):
    a = 0 if axis == 2 else 2
    return Field(lambda p: np.hypot(outline(p[:, a], p[:, 1]), p[:, axis] - at) - r)


z1, x1 = D + 0.002, W + 0.002
frames = join(
    rim(gable_window, z1), rim(front_window, z1), rim(side_window, x1, 0), rim(side_window, -x1, 0),
    beam((0, 0.585, z1 - 0.010), (0, 0.685, z1 - 0.010), 0.006), beam((-0.05, 0.635, z1 - 0.010), (0.05, 0.635, z1 - 0.010), 0.006),
    beam((-0.158, 0.21, z1 - 0.010), (-0.158, 0.335, z1 - 0.010), 0.006), beam((-0.21, 0.272, z1 - 0.010), (-0.106, 0.272, z1 - 0.010), 0.006),
    *[beam((s * (x1 - 0.010), 0.21, -0.02), (s * (x1 - 0.010), 0.34, -0.02), 0.006) for s in (L, R)],
    *[beam((s * (x1 - 0.010), 0.275, -0.088), (s * (x1 - 0.010), 0.275, 0.048), 0.006) for s in (L, R)])

door = slab(front_door, D - 0.034, D - 0.012).bump(lambda p: -0.005 * np.exp(-((np.abs(((p[:, 0] - 0.045) * 21) % 1 - 0.5) - 0.5) / 0.10) ** 2))
heart = Field(lambda p: np.maximum(np.minimum(np.hypot(np.abs(p[:, 0] - 0.045) - 0.013, p[:, 1] - 0.306) - 0.017,
                                              np.maximum(np.abs(p[:, 0] - 0.045) * 0.75 + (0.312 - p[:, 1]) * 0.66 - 0.027, p[:, 1] - 0.306)), np.abs(p[:, 2] - D + 0.012) - 0.005))
hinges = join(*[beam((-0.036, y, D - 0.010), (0.045, y + 0.004, D - 0.010), 0.006) for y in (0.105, 0.245)], ball((0.108, 0.180, D - 0.002), 0.013))


def stones(points, seed, r=0.036):
    rnd = np.random.default_rng(seed)
    return join(*[egg(q, r * rnd.uniform(0.78, 1.15, 3) * (1.15, 0.82, 1), tuple(rnd.uniform(-20, 20, 3))) for q in points]).bump(lambda p: 0.004 * (fbm(p, 30, seed) - 0.5))


around = [(x, y, z * (D + 0.004)) for z in (1, -1) for i, y in enumerate((0.022, 0.070)) for x in np.arange(-0.262 + i * 0.028, 0.29, 0.058) if not (z > 0 and -0.065 < x < 0.155)]
around += [(s * (W + 0.004), y, z) for s in (L, R) for i, y in enumerate((0.022, 0.070)) for z in np.arange(-0.225 + i * 0.028, 0.25, 0.058)]
base = stones(around, 3)
porch = stones([(0.045 + 0.118 * np.cos(t), 0.287 + 0.118 * np.sin(t), D + 0.004) for t in np.linspace(0, np.pi, 8)] + [(0.045 + s * 0.122, y, D + 0.004) for s in (L, R) for y in (0.05, 0.11, 0.17, 0.23)], 5, 0.027)
stair = join(box((0.045, 0.014, D + 0.075), (0.118, 0.016, 0.070), 0.012), box((0.045, 0.030, D + 0.035), (0.100, 0.016, 0.045), 0.012)).bump(lambda p: 0.003 * (fbm(p, 20, 9) - 0.5))
stack = [(0.205 + dx, y, -0.115 + dz) for i, y in enumerate(np.arange(0.60, 0.99, 0.050)) for dx, dz in (((-0.036, -0.036), (0.036, -0.036), (-0.036, 0.036), (0.036, 0.036)) if i % 2 else ((0, -0.045), (0, 0.045), (-0.045, 0), (0.045, 0)))]
rnd = np.random.default_rng(7)
bricks = join(*[box(q, tuple(0.030 * rnd.uniform(0.85, 1.15, 3) * (1.1, 0.72, 1.1)), 0.010, tuple(rnd.uniform(-7, 7, 3))) for q in stack]).bump(lambda p: 0.004 * (fbm(p, 30, 7) - 0.5))
chimney = melt(bricks, box((0.205, 0.78, -0.115), (0.046, 0.20, 0.046), 0.01), box((0.205, 1.000, -0.115), (0.072, 0.014, 0.072), 0.008), k=0.006)
chimney = chimney - box((0.205, 1.06, -0.115), (0.036, 0.12, 0.036), 0.01)
planter = join(box((-0.158, 0.168, D + 0.036), (0.076, 0.020, 0.026), 0.006), *[beam((-0.158 + s * 0.05, 0.13, D + 0.006), (-0.158 + s * 0.05, 0.155, D + 0.045), 0.006) for s in (L, R)])
rnd = np.random.default_rng(12)
bloom_at = [(-0.158 + x, 0.202 + rnd.uniform(0, 0.014), D + 0.040 + rnd.uniform(-0.012, 0.014)) for x in np.linspace(-0.064, 0.064, 7)]
greens = join(*[egg((x, 0.190, z), (0.020, 0.014, 0.020)) for x, _, z in bloom_at], *[stick((x, 0.19, z), (x * 1.0 + 0.004, 0.158, z + 0.022), 0.008, 0.003) for x, _, z in bloom_at[::2]])
blooms = join(*[ball(q, 0.0125) for q in bloom_at]).bump(lambda p: 0.002 * np.cos(p[:, 0] * 500) * np.cos(p[:, 1] * 500))
lamp_at = (0.205, 0.300, D + 0.052)
bracket = join(tube([(0.205, 0.335, D, 0.006), (0.205, 0.372, D + 0.020, 0.006), (0.205, 0.360, D + 0.052, 0.005), (0.205, 0.330, D + 0.052, 0.004)], 14),
               lathe([(0.322, 0.024), (0.330, 0.020), (0.342, 0.006)]).move(0.205, 0, D + 0.052), lathe([(0.268, 0.020), (0.274, 0.024), (0.280, 0.022)]).move(0.205, 0, D + 0.052),
               *[beam((0.205 + 0.019 * np.cos(t), 0.278, D + 0.052 + 0.019 * np.sin(t)), (0.205 + 0.019 * np.cos(t), 0.324, D + 0.052 + 0.019 * np.sin(t)), 0.0026) for t in np.arange(4) * np.pi / 2 + 0.78])
light = egg(lamp_at, (0.016, 0.022, 0.016))
ivy_paths = [[(0.268, 0.03, 0.262), (0.280, 0.20, 0.268), (0.262, 0.36, 0.272), (0.290, 0.44, 0.262)], [(0.285, 0.04, 0.20), (0.284, 0.17, 0.19), (0.284, 0.30, 0.215), (0.284, 0.40, 0.18)],
             [(-0.284, 0.04, -0.20), (-0.284, 0.20, -0.17), (-0.284, 0.36, -0.20)]]
leaf_at = [q + rnd.uniform(-0.022, 0.022, 3) for path in ivy_paths for q in spline(path, 26)]
ivy = join(*[egg(tuple(q), (0.017, 0.015, 0.010), tuple(rnd.uniform(-50, 50, 3))) for q in leaf_at])


def shingle_paint(b):
    s, row, c, col = rows(b.p)
    k = noise(np.column_stack([row * 1.7, col * 1.3, np.sign(b.x) * 3]).astype(F), 1.0, 21)
    base_ = mix(rgb('#b5532f') + np.zeros_like(b.p), rgb('#d98144'), np.clip(k * 1.5 - 0.3, 0, 1))
    base_ = mix(base_, rgb('#8d4a3c'), np.clip(noise(np.column_stack([col, row, row * 0]).astype(F), 0.9, 33) * 2.2 - 1.3, 0, 1))
    line = np.maximum(np.exp(-(np.minimum(c, 1 - c) / 0.07) ** 2), np.exp(-(s / 0.10) ** 2))
    base_ = deeper(base_, (line * 0.7)[:, None])
    moss = np.clip((fbm(b.p, 6, 5) - 0.52) * 7, 0, 1) * (b.n[:, 1] > 0.2)
    base_ = mix(base_, rgb('#7f9a45'), moss * 0.75)
    under = b.y < roof_top(b.p) - 0.022
    base_ = np.where(under[:, None], rgb('#6b4a35'), base_)
    return b.paint(base_, (np.sign(b.x).mean(), -1, 0), 0.007, 0.05, 0.55, 0.9)


def wood(colour, flow=(0, 1, 0), seed=0, amount=0.75):
    def f(b):
        grain = strokes(b.p, b.along(flow), 0.004, 0.14, seed)
        return b.paint(deeper(b.flat(colour), (np.clip(grain - 0.35, 0, 1) * 0.6)[:, None]), flow, 0.006, 0.09, amount, 0.9, seed)
    return f


def stone(colour='#b7ab9b', seed=0):
    def f(b):
        c = mix(b.flat(colour), rgb('#8f8a86'), np.clip(noise(b.p, 17, seed) * 1.8 - 0.5, 0, 1))
        c = mix(c, rgb('#cbb48f'), np.clip(noise(b.p, 15, seed + 8) * 2.4 - 1.4, 0, 1))
        moss = np.clip((fbm(b.p, 13, seed + 3) - 0.56) * 8, 0, 1) * np.clip(b.n[:, 1] + 0.4, 0, 1)
        return b.paint(mix(c, rgb('#86a04c'), moss * 0.8), (1, 0.3, 0), 0.008, 0.03, 0.5, 1.0, seed)
    return f


def plaster_paint(b):
    c = mix(b.flat('#f4e3bd'), rgb('#e7c78f'), np.clip((0.30 - b.y) * 2.2, 0, 0.6))
    c = mix(c, rgb('#dba86c'), np.clip((fbm(b.p, 9, 4) - 0.60) * 5, 0, 0.5))
    return b.paint(c, (1, 0.25, 0), 0.010, 0.06, 0.42, 1.0, 3)


def pane(b):
    c = mix(b.flat('#7fb0bf'), rgb('#cfe9e6'), step(np.sin((b.x + b.y + b.z) * 60), 0.55, 0.15) * 0.8)
    return b.paint(c, (0, 1, 0), 0.006, 0.05, 0.3, 0.4)


def pane_glow(b):
    return b.flat('#ffb648') * (0.80 + 0.20 * noise(b.p, 30, 2))[:, None]


def leafy(b):
    c = mix(b.flat('#4f8a3f'), rgb('#9cc154'), np.clip(noise(b.p, 40, 6) * 1.7 - 0.35, 0, 1))
    return b.paint(c, (0, 1, 0), 0.004, 0.02, 0.5, 1.1)


def bloom_paint(b):
    k = noise(np.round(b.p * vec(46, 0, 0) + 0.3), 1.0, 3)
    return b.paint(mix(b.flat('#e4502e'), rgb('#f5b73a'), step(k, 0.5, 0.01)), (0, 1, 0), 0.004, 0.02, 0.4, 0.8)


def cottage():
    lo, hi = (-0.50, -0.01, -0.40), (0.50, 1.10, 0.42)
    wide = lambda y0, y1: ((-0.33, y0, -0.32), (0.33, y1, 0.34))
    return Model('cottage', [
        Part('roof', roof, (-0.48, 0.32, -0.38), (0.48, 1.06, 0.38), 0.0085, 6500, shingle_paint, detail=1.05),
        Part('ridge', ridge, (-0.05, 0.86, -0.39), (0.05, 1.08, 0.39), 0.0060, 700, wood('#a4502f', (0, 0, 1))),
        Part('boards', boards, (-0.44, 0.24, -0.35), (0.44, 0.98, 0.35), 0.0070, 700, wood('#6f4a30', (1, 0.8, 0)), detail=0.8),
        Part('walls', plaster, (-0.31, -0.02, -0.28), (0.31, 0.95, 0.28), 0.0085, 1800, plaster_paint, detail=0.95),
        Part('timber', timber, *wide(0.0, 0.70), 0.0060, 2000, wood('#74492d'), detail=0.8),
        Part('glass', glass, *wide(0.18, 0.72), 0.0040, 220, pane, glow=pane_glow, shades=False),
        Part('frames', frames, *wide(0.17, 0.72), 0.0046, 1700, wood('#f3e8cf', amount=0.4), detail=0.8),
        Part('door', door, (-0.06, 0.01, 0.20), (0.16, 0.40, 0.26), 0.0040, 500, wood('#3f8a80', seed=8), detail=1.3),
        Part('heart', heart, (0.0, 0.26, 0.22), (0.09, 0.34, 0.26), 0.0022, 120, pane, glow=pane_glow, shades=False),
        Part('hinges', hinges, (-0.06, 0.08, 0.22), (0.14, 0.27, 0.27), 0.0030, 260, ink('#3b3335'), shades=False),
        Part('base', base, (-0.34, -0.03, -0.32), (0.34, 0.13, 0.32), 0.0066, 2600, stone(), detail=0.8),
        Part('porch', porch, (-0.13, 0.0, 0.21), (0.22, 0.45, 0.30), 0.0052, 1300, stone('#c4b6a0', 4)),
        Part('stair', stair, (-0.10, -0.01, 0.20), (0.20, 0.06, 0.42), 0.0050, 300, stone('#c4b6a0', 6)),
        Part('chimney', chimney, (0.10, 0.52, -0.22), (0.31, 1.04, -0.01), 0.0060, 1500, stone('#b89c88', 9)),
        Part('planter', planter, (-0.25, 0.12, 0.24), (-0.07, 0.20, 0.33), 0.0036, 260, wood('#8a5a36', (1, 0, 0))),
        Part('greens', greens, (-0.26, 0.14, 0.25), (-0.06, 0.22, 0.34), 0.0034, 420, leafy),
        Part('blooms', blooms, (-0.25, 0.18, 0.25), (-0.07, 0.24, 0.33), 0.0026, 420, bloom_paint),
        Part('bracket', bracket, (0.17, 0.25, 0.24), (0.24, 0.39, 0.34), 0.0024, 500, ink('#3b3335'), detail=0.6, shades=False),
        Part('light', light, (0.18, 0.27, 0.27), (0.23, 0.33, 0.33), 0.0026, 120, ink('#ffd98a'), glow=lambda b: b.flat('#ffc258'), shades=False),
        Part('ivy', ivy, (-0.33, 0.0, -0.26), (0.34, 0.50, 0.32), 0.0048, 2600, leafy, detail=0.7),
    ], texture=1536, ground=0.0)


# ---- forest floor ----------------------------------------------------------
#: Shared with scene.js: the path from the front edge to the cottage door, in picture widths.
PATH = [(-0.20, 0.47), (-0.15, 0.33), (-0.03, 0.22), (0.05, 0.10), (0.03, -0.02), (0.10, -0.10), (0.185, -0.155)]
POND = (0.285, 0.245)


def along_path(x, z):
    s = spline([(a, 0, b) for a, b in PATH], 40)[:, [0, 2]]
    q = np.column_stack([x, z])
    best = np.full(len(q), 9.0)
    for a, b in zip(s[:-1], s[1:]):
        ab = b - a
        t = np.clip((q - a) @ ab / max(float(ab @ ab), 1e-9), 0, 1)
        best = np.minimum(best, np.hypot(*(q - a - t[:, None] * ab).T))
    return best


def rim_of(x, z):
    """Below 0 inside the island; the edge wobbles."""
    a = np.arctan2(z - 0.01, x)
    r = np.hypot(x / 0.480, (z - 0.01) / 0.470)
    return r * (1 + 0.030 * np.sin(a * 3 + 1.0) + 0.018 * np.sin(a * 7 + 2) + 0.008 * np.sin(a * 17)) - 0.985


def pond_of(x, z):
    a = np.arctan2(z - POND[1], x - POND[0])
    return np.hypot((x - POND[0]) / 1.12, z - POND[1]) - 0.098 - 0.008 * np.sin(a * 3 + 0.5) - 0.004 * np.sin(a * 7)


def height(x, z):
    p = np.column_stack([x, x * 0, z]).astype(F)
    back = smooth(-z, -0.10, 0.42)
    y = 0.020 + 0.070 * back + 0.040 * np.exp(-((x + 0.33) ** 2 + (z + 0.12) ** 2) / 0.030) + 0.018 * (noise(p, 6, 3) - 0.5)
    # Flat where the cottage stands.
    k = np.exp(-(np.maximum(np.hypot(x - 0.235, z + 0.285) - 0.15, 0) / 0.05) ** 2)
    y = y * (1 - k) + 0.074 * k
    way = along_path(x, z)
    y = y - 0.007 * np.exp(-(way / 0.034) ** 4) + 0.004 * np.exp(-((way - 0.052) / 0.014) ** 2)
    pool = pond_of(x, z)
    y = np.where(pool < 0.03, y * smooth(pool, -0.02, 0.03) + (1 - smooth(pool, -0.02, 0.03)) * (-0.030), y)
    return y - 0.060 * smooth(rim_of(x, z), -0.10, 0.03) ** 2


floor = Field(lambda p: np.maximum((p[:, 1] - height(p[:, 0], p[:, 2])) * 0.80, np.maximum(rim_of(p[:, 0], p[:, 2]) * 0.42, -0.085 - p[:, 1])))


def floor_paint(b):
    x, z = b.x, b.z
    way = along_path(x, z) + 0.010 * (fbm(b.p, 26, 3) - 0.5)
    grass = mix(b.flat('#5f9440'), rgb('#a9c654'), np.clip(fbm(b.p, 8, 5) * 2.2 - 0.65, 0, 1))
    grass = mix(grass, rgb('#39733f'), np.clip(fbm(b.p, 6, 15) * 2.6 - 1.25, 0, 1) * 0.8)
    grass = mix(grass, rgb('#d6cf62'), np.clip(fbm(b.p, 12, 25) * 4 - 2.55, 0, 1) * 0.6)
    dirt = mix(b.flat('#d9b57c'), rgb('#b98a55'), np.clip(fbm(b.p, 18, 7) * 2.4 - 0.8, 0, 1))
    pebble = noise(b.p, 62, 9)
    dirt = mix(dirt, rgb('#efdcb2'), step(pebble, 0.80, 0.05) * 0.8)
    dirt = deeper(dirt, (np.exp(-((way - 0.034) / 0.007) ** 2) * 0.45)[:, None])
    c = mix(grass, dirt, 1 - step(way, 0.036, 0.007))
    pool = pond_of(x, z)
    c = mix(c, rgb('#cdb27c'), (1 - step(pool, 0.017 + 0.008 * (noise(b.p, 40, 2) - 0.5), 0.006)))
    c = mix(c, rgb('#3f7f86'), 1 - smooth(pool, -0.035, 0.002))
    # Fallen leaves and little blades.
    for colour, seed, at in (('#e58a26', 31, 0.885), ('#c9502c', 37, 0.900), ('#f2d06b', 41, 0.895)):
        c = mix(c, rgb(colour), step(noise(b.p, 75, seed), at, 0.02) * (pool > 0.02))
    soil = mix(b.flat('#7a5236'), rgb('#4e3426'), np.clip(noise(b.p * vec(1, 3, 1), 16, 4) * 1.6 - 0.3, 0, 1))
    side_ = (1 - step(b.n[:, 1], 0.42, 0.16)) * (pool > 0.03)
    c = mix(c, soil, side_)
    return b.paint(c, (0.3, 0, 1), 0.007, 0.030, 0.62, 0.9, 11)


rim_rnd = np.random.default_rng(5)
rocks_at = [(POND[0] + 1.12 * 0.112 * np.cos(t), POND[1] + 0.112 * np.sin(t), r) for t, r in ((0.2, 0.020), (0.65, 0.014), (2.2, 0.017), (2.65, 0.024), (3.05, 0.014), (4.3, 0.016), (5.4, 0.022), (5.85, 0.013))]
rocks_at += [(-0.41, 0.13, 0.026), (-0.375, 0.165, 0.016), (0.42, -0.02, 0.022), (-0.09, 0.395, 0.013), (0.10, 0.36, 0.015), (-0.245, 0.10, 0.014)]
rocks = join(*[egg((x, float(height(np.array([x]), np.array([z]))[0]) + r * 0.25, z), tuple(r * rim_rnd.uniform(0.8, 1.15, 3) * (1.2, 0.8, 1)), tuple(rim_rnd.uniform(-25, 25, 3))) for x, z, r in rocks_at]).bump(lambda p: 0.0025 * (fbm(p, 45, 8) - 0.5))


def ground():
    return Model('ground', [
        Part('floor', floor, (-0.56, -0.095, -0.53), (0.56, 0.16, 0.55), 0.0075, 9000, floor_paint),
        Part('rocks', rocks, (-0.48, -0.07, -0.10), (0.48, 0.13, 0.46), 0.0042, 1500, stone('#a9a49c', 2), detail=0.8),
    ], texture=2048)


# ---- small things ----------------------------------------------------------
def toadstool(x, z, h, r, lean):
    top = (x + lean, h, z)
    foot = tube([(x, -0.02, z, r * 0.40), (x + lean * 0.2, h * 0.35, z, r * 0.30), (*top, r * 0.27)], 12)
    dome = egg(top, (r, r * 0.80, r)) & Field(lambda p: h - r * 0.10 - p[:, 1])
    cap = dome.melt(ring((top[0], h - r * 0.06, z), r * 0.90, r * 0.13), r * 0.12)
    gills = egg((top[0], h - r * 0.05, z), (r * 0.90, r * 0.16, r * 0.90))
    skirt = lathe([(h * 0.52, r * 0.52), (h * 0.60, r * 0.36), (h * 0.66, r * 0.26)], fold=lambda a, y: 1 + 0.06 * np.cos(a * 9)).move(x + lean * 0.5, 0, z)
    return foot, cap, gills, skirt, (np.array(top), r)


def mushroom():
    all_ = [toadstool(0.0, 0.0, 0.30, 0.170, 0.030), toadstool(0.20, 0.085, 0.165, 0.098, 0.020), toadstool(-0.155, 0.115, 0.110, 0.072, -0.016)]
    foot, cap, gills, skirt = (join(*[t[i] for t in all_]) for i in range(4))

    def cap_paint(b):
        c = mix(b.flat('#d8382a'), rgb('#ef7440'), np.clip(noise(b.p, 14, 3) * 1.5 - 0.5, 0, 1))
        for (top, r), n in zip([t[4] for t in all_], (17, 13, 11)):
            k = np.arange(n) + 0.5
            y = 1 - k / n * 0.92
            a = k * 2.39996
            u = np.column_stack([np.sqrt(1 - y * y) * np.cos(a), y, np.sqrt(1 - y * y) * np.sin(a)])
            q = (b.p - top) / (r * vec(1, 0.80, 1))
            for i, d in enumerate(u):
                size = 0.135 + 0.055 * np.sin(i * 2.7)
                c = mix(c, rgb('#fff6e2'), step(size - np.linalg.norm(q - d, axis=1), 0, 0.02))
        return b.paint(c, (0, 1, 0), 0.008, 0.05, 0.4, 0.9)
    pale = lambda b: b.paint(b.flat('#f8ecd2'), (0, 1, 0), 0.007, 0.08, 0.55, 1.0)
    return Model('mushroom', [
        Part('foot', foot, (-0.27, -0.01, -0.12), (0.32, 0.32, 0.22), 0.0058, 700, pale),
        Part('cap', cap, (-0.28, 0.05, -0.22), (0.36, 0.48, 0.23), 0.0062, 2000, cap_paint, detail=1.2),
        Part('gills', gills, (-0.28, 0.05, -0.22), (0.36, 0.36, 0.23), 0.0062, 400, lambda b: b.paint(b.flat('#ecd7b2'), (1, 0, 0), 0.006, 0.05, 0.6)),
        Part('skirt', skirt, (-0.25, 0.04, -0.12), (0.32, 0.22, 0.20), 0.0044, 500, pale),
    ], texture=512, ground=0.0)


def butterfly():
    """Wings lie flat in the xz plane; it flies towards +z."""
    wing2 = {s: join_outline(s) for s in (L, R)}
    body = tube([(0, 0.0, 0.30, 0.050), (0, 0.0, 0.12, 0.060), (0, 0.0, -0.10, 0.052), (0, -0.01, -0.40, 0.026)], 14).melt(ball((0, 0.01, 0.34), 0.066), 0.03)
    feel = join(*[tube([(s * 0.02, 0.03, 0.39, 0.010), (s * 0.08, 0.12, 0.52, 0.009), (s * 0.17, 0.17, 0.60, 0.018)], 10) for s in (L, R)])

    def wing_paint(s):
        def f(b):
            d = wing2[s](b.x, b.z)
            r = np.hypot(b.x, b.z)
            c = mix(b.flat('#ffcf4d'), rgb('#f07a2c'), np.clip(r * 1.05 - 0.15, 0, 1))
            c = mix(c, rgb('#fff0b8'), np.clip(1 - r * 2.6, 0, 1))
            a = np.arctan2(b.z, np.abs(b.x))
            vein = np.minimum.reduce([np.abs(np.sin(a - t)) * r for t in (-0.95, -0.55, 0.25, 0.60, 0.95)])
            c = mix(c, rgb('#54281f'), step(0.010 - vein, 0, 0.005) * (r > 0.2) * 0.85)
            c = mix(c, rgb('#3a1f24'), step(d, -0.075, 0.014))
            for x, z, q in ((0.80, 0.50, 0.032), (0.86, 0.36, 0.024), (0.66, 0.67, 0.022), (0.60, -0.52, 0.026), (0.68, -0.38, 0.022), (0.46, -0.62, 0.020)):
                c = mix(c, rgb('#fff6e2'), step(q - np.hypot(np.abs(b.x) - x, b.z - z), 0, 0.006))
            return c
        return f
    dark = lambda b: b.paint(b.flat('#4a2a2a'), (0, 0, 1), 0.02, 0.1, 0.5)
    bones = [('root', None, (0, 0, 0)), ('body', 'root', (0, 0, 0)), ('wing_l', 'body', (0.03, 0.02, 0)), ('wing_r', 'body', (-0.03, 0.02, 0))]
    r = rigging.Rig(bones)
    beat = lambda a, y: {'wing_l.rz': a, 'wing_r.rz': -a, 'body.ty': y}
    clips = {
        'flap': r.clip(0.5, {0: beat(62, -0.10), 3: beat(20, 0.02), 6: beat(-32, 0.12), 9: beat(10, 0.04)}),
        'rest': r.clip(2.4, {0: beat(78, 0), 24: beat(28, 0), 40: beat(70, 0)}),
    }
    parts = [Part('body', body, (-0.09, -0.08, -0.45), (0.09, 0.10, 0.43), 0.010, 500, dark, 'body'),
             Part('feel', feel, (-0.21, 0.0, 0.34), (0.21, 0.21, 0.64), 0.0060, 240, dark, 'body', detail=0.5)]
    for s, k in ((L, 'l'), (R, 'r')):
        thin = Field(lambda p, s=s: np.maximum(wing2[s](p[:, 0], p[:, 2]), np.abs(p[:, 1] - 0.02) - 0.008))
        parts.append(Part(f'wing_{k}', thin, *(((-0.02, -0.02, -0.82), (1.12, 0.06, 0.90)) if s > 0 else ((-1.12, -0.02, -0.82), (0.02, 0.06, 0.90))), 0.0090, 420, wing_paint(s), f'wing_{k}', shades=False))
    return Model('butterfly', parts, bones, clips, texture=512)


def join_outline(s):
    fore, hind = oval(0.52, 0.38, 0.56, 0.33, 0.62), oval(0.40, -0.34, 0.46, 0.29, -0.75)
    return lambda x, z: np.minimum(fore(s * x, z), hind(s * x, z))


def bun():
    crust = egg((0, 0.10, 0), (0.50, 0.36, 0.50)) & half(1, 0.0, -1)
    cuts = join(*[tube([(-0.26, 0.41 - z * z * 0.8, z, 0.020), (0, 0.475 - z * z * 0.8, z, 0.026), (0.26, 0.41 - z * z * 0.8, z, 0.020)], 12) for z in (-0.17, 0.0, 0.17)])
    loaf = crust.carve(cuts, 0.03)

    def f(b):
        c = mix(b.flat('#d98d3e'), rgb('#f3cf8a'), step(0.075 - cuts(b.p), 0.0, 0.05))
        c = mix(c, rgb('#a85a24'), np.clip(b.y * 1.7 - 0.35, 0, 1) * 0.7 * step(cuts(b.p), 0.07, 0.04))
        return b.paint(mix(c, rgb('#fff3d6'), step(noise(b.p, 16, 5), 0.80, 0.04) * (b.y > 0.2) * 0.7), (1, 0, 0), 0.03, 0.1, 0.5)
    return Model('bun', [Part('loaf', loaf, (-0.58, -0.10, -0.58), (0.58, 0.62, 0.58), 0.016, 1100, f)], texture=256)
