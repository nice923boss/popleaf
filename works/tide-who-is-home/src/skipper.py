"""The mudskipper: 1.05 long, looks along +z, props itself up on its breast fins."""
import numpy as np

from forge import Model, Part, near
from paint import lighter, mix, noise, rgb, step
from rig import Rig
from sdf import Field, ball, egg, join, melt, stick, tube, vec

L, R = 1, -1
EYE = {s: vec(s * 0.074, 0.372, 0.318) for s in (L, R)}

trunk = tube([(0, 0.075, -0.47, 0.040), (0, 0.085, -0.30, 0.072), (0, 0.115, -0.10, 0.108), (0, 0.155, 0.10, 0.128), (0, 0.185, 0.24, 0.135)], 22)
head = melt(egg((0, 0.215, 0.29), (0.168, 0.132, 0.160)), egg((0, 0.170, 0.350), (0.150, 0.088, 0.130)), k=0.05)
cheeks = melt(*[egg((s * 0.105, 0.165, 0.300), (0.075, 0.072, 0.085)) for s in (L, R)], k=0.02)
sockets = melt(*[ball(EYE[s] - vec(0, 0.030, 0.012), 0.062) for s in (L, R)], k=0.02)
body = melt(trunk, head, k=0.06).melt(cheeks, 0.05).melt(sockets, 0.045)
#: A wide mouth: a groove that curls up at the corners.
groove = Field(lambda p: np.hypot(p[:, 1] - (0.172 + 1.55 * p[:, 0] ** 2), np.maximum(0, 0.36 - p[:, 2])) + np.maximum(0, np.abs(p[:, 0]) - 0.125) - 0.0052)
body = body.carve(groove, 0.008)


def fan(z, y, start, end, reach, spikes=0.0, rays=9, t=0.008):
    """A fin in the plane x = 0: a sector around (y, z) with rays and a scalloped rim."""
    a0, a1 = np.radians([start, end])

    def f(p):
        dz, dy = p[:, 2] - z, p[:, 1] - y
        r, a = np.hypot(dz, dy), np.arctan2(dy, dz)
        k = np.clip((a - a0) / (a1 - a0), 0, 1)
        rim = np.interp(k, np.linspace(0, 1, len(reach)), reach) * (1 + spikes * np.abs(np.cos(k * np.pi * rays)))
        side = np.maximum(a0 - a, a - a1) * np.maximum(r, 0.02)
        ridge = 0.0035 * np.abs(np.cos(k * np.pi * rays)) ** 6
        return np.maximum(np.maximum((r - rim) * 0.7, side), np.abs(p[:, 0]) - t * (1.25 - 0.6 * np.clip(r / 0.25, 0, 1)) - ridge) * 0.8
    return Field(f)


sail = fan(0.020, 0.215, 55, 158, (0.17, 0.225, 0.235, 0.215, 0.16), 0.13, 5)
ribbon = Field(lambda p: np.maximum(np.maximum(np.abs(p[:, 0]) - 0.0075 - 0.003 * np.abs(np.cos(p[:, 2] * 75)) ** 6,
                                               p[:, 1] - (np.interp(p[:, 2], [-0.43, -0.40, -0.25, -0.12, -0.085], [0.09, 0.185, 0.235, 0.265, 0.19]) + 0.007 * np.abs(np.cos(p[:, 2] * 75)))),
                                    np.maximum(0.06 - p[:, 1], np.abs(p[:, 2] + 0.257) - 0.172)) * 0.75)
tail = fan(-0.440, 0.078, 128, 180, (0.10, 0.17, 0.205, 0.215), 0.05, 5) | fan(-0.440, 0.078, -180, -150, (0.215, 0.18, 0.12), 0.05, 3)


def arm(s):
    upper = tube([(s * 0.105, 0.130, 0.190, 0.050), (s * 0.170, 0.095, 0.215, 0.042), (s * 0.205, 0.045, 0.262, 0.032)], 12)
    hand = (s * 0.205, 0.028, 0.262)
    rays = [stick(hand, (s * (0.205 + 0.112 * np.sin(np.radians(a))), 0.011, 0.262 + 0.112 * np.cos(np.radians(a))), 0.017, 0.012) for a in (-28, 4, 36, 68, 100)]
    web = Field(lambda p: np.maximum(np.hypot(p[:, 0] - hand[0], p[:, 2] - hand[2]) - 0.098, np.abs(p[:, 1] - 0.013) - 0.006) * 0.9)
    wedge = Field(lambda p: np.maximum(-(p[:, 2] - hand[2]) - 0.02 - 0.35 * s * (p[:, 0] - hand[0]), -s * (p[:, 0] - hand[0]) - 0.055))
    return melt(upper, melt(*rays, k=0.014), web & wedge, k=0.02)


# --- paint ---------------------------------------------------------------------

BACK, DEEP, SAND, CREAM, BLUE = '#8c8a52', '#4f5a45', '#c9ab6b', '#f6e6bd', '#37b6ea'


def dots(p, scale, size, seed):
    """Round spots on a jittered lattice."""
    q = p * scale
    cell = np.floor(q)
    best = np.full(len(p), 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = cell + (dx, dy, dz)
                h = np.sin(c @ np.array([[127.1, 269.5, 113.5], [311.7, 183.3, 271.9], [74.7, 246.1, 124.6]]) + seed) * 43758.5453
                at = c + 0.5 + (h - np.floor(h) - 0.5) * 0.7
                best = np.minimum(best, np.linalg.norm(q - at, axis=1))
    return step(size - best, 0, 0.09)


def skin(b):
    c = mix(b.flat(BACK), rgb(SAND), np.clip(noise(b.p, 7, 3) * 1.8 - 0.55, 0, 1) * 0.8)
    bands = step(np.sin(b.z * 24 + noise(b.p, 6, 9) * 2.6 + b.y * 5), 0.45, 0.35) * step(b.y, 0.12, 0.05)
    c = mix(c, rgb(DEEP), bands * 0.7 * step(0.30 - b.z, 0, 0.04))
    low = np.interp(b.z, [-0.5, -0.1, 0.15, 0.45], [0.055, 0.075, 0.105, 0.150])
    c = mix(c, rgb(CREAM), step(low - b.y + noise(b.p, 16, 1) * 0.02, 0, 0.022))
    c = mix(c, rgb(BLUE), dots(b.p, 17, 0.27, 4) * step(b.y, low + 0.03, 0.02) * step(np.hypot(b.x, (b.z - 0.46) * 0.8) - 0.085, 0, 0.01) * 0.95)
    for s in (L, R):
        cheek = np.linalg.norm(b.p - vec(s * 0.150, 0.190, 0.375), axis=1)
        c = mix(c, rgb('#f2866a'), step(0.040 - cheek, 0, 0.018) * 0.85)
        nose = np.linalg.norm(b.p - vec(s * 0.022, 0.262, 0.440), axis=1)
        c = mix(c, rgb('#4a3a2c'), step(0.0085 - nose, 0, 0.003))
    line = np.abs(b.y - (0.172 + 1.55 * b.x ** 2)) - 0.0062 * (1 - (b.x / 0.15) ** 2)
    c = mix(c, rgb('#5a2f2a'), step(-line, 0, 0.0025) * step(0.128 - np.abs(b.x), 0, 0.008) * step(b.z, 0.33, 0.02))
    return b.paint(c, (0, 0, 1), 0.008, 0.06, 0.4)


def fin(b):
    c = mix(b.flat('#7a5a66'), rgb('#e0a25a'), np.clip(noise(b.p, 9, 6) * 1.2 - 0.2, 0, 1) * 0.6)
    c = mix(c, rgb('#5fd0f5'), dots(b.p * (0, 1, 1), 27, 0.29, 8))
    return b.paint(c, (0, 1, 0), 0.006, 0.05, 0.35)


def paw(b):
    c = mix(b.flat('#a89a5c'), rgb('#f2c178'), step(0.045 - b.y, 0, 0.025))
    c = mix(c, rgb(BLUE), dots(b.p, 22, 0.22, 11) * step(b.y, 0.055, 0.01) * 0.8)
    return b.paint(c, (0, 1, 0), 0.007, 0.05, 0.4)


def eye(s):
    def f(b):
        d = (b.p - EYE[s]) / 0.055
        look = np.hypot(d[:, 0] - s * 0.10, d[:, 1] - 0.02)
        ahead = step(d[:, 2], 0, 0.05)
        c = mix(b.flat('#fffdf2'), rgb('#e88f2a'), step(0.66 - look, 0, 0.05) * ahead)
        c = mix(c, rgb('#20160f'), step(0.50 - look, 0, 0.04) * ahead)
        c = mix(c, rgb('#ffffff'), step(0.17 - np.hypot(d[:, 0] - s * 0.10 + 0.17, d[:, 1] - 0.24), 0, 0.03) * ahead)
        c = mix(c, rgb('#ffffff'), step(0.07 - np.hypot(d[:, 0] - s * 0.10 - 0.2, d[:, 1] + 0.18), 0, 0.02) * ahead)
        # The lid sits behind the eye like a little cap.
        return mix(c, rgb(DEEP), step(-d[:, 2] - 0.28 + d[:, 1] * 0.35, 0, 0.05))
    return f


# --- bones and clips -------------------------------------------------------------

BONES = [
    ('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.12, 0)), ('head', 'hips', (0, 0.175, 0.17)),
    ('eye_l', 'head', EYE[L]), ('eye_r', 'head', EYE[R]),
    ('arm_l', 'hips', (0.105, 0.13, 0.19)), ('arm_r', 'hips', (-0.105, 0.13, 0.19)),
    ('foot_l', 'arm_l', (0.205, 0.04, 0.262)), ('foot_r', 'arm_r', (-0.205, 0.04, 0.262)),
    ('sail', 'hips', (0, 0.225, 0.02)), ('ribbon', 'hips', (0, 0.19, -0.10)),
    ('tail', 'hips', (0, 0.105, -0.16)), ('tip', 'tail', (0, 0.08, -0.36)),
]
spine = near({'hips': ((0, 0.13, -0.10), (0, 0.15, 0.12), 1), 'head': ((0, 0.20, 0.27), (0, 0.20, 0.42), 1),
              'tail': ((0, 0.09, -0.20), (0, 0.085, -0.34), 1), 'tip': ((0, 0.075, -0.41), (0, 0.075, -0.60), 1)})


def elbow(s, side):
    return near({f'arm_{side}': ((s * 0.105, 0.13, 0.19), (s * 0.180, 0.085, 0.22), 1), f'foot_{side}': ((s * 0.205, 0.03, 0.262), (s * 0.27, 0.01, 0.33), 1)})


def blink(*frames):
    """Mudskippers pull the eyes down into the head to wet them."""
    out = {}
    for f in frames:
        for d, k in ((-3, 0), (0, 1), (2, 1), (6, 0)):
            out[f + d] = {'eye_l.ty': -0.062 * k, 'eye_r.ty': -0.062 * k, 'eye_l.s': 1 - 0.14 * k, 'eye_r.s': 1 - 0.14 * k}
    return out


def arms(rx, ry=0, rz=0, foot=0):
    return {'arm_l.rx': rx, 'arm_r.rx': rx, 'arm_l.ry': ry, 'arm_r.ry': -ry, 'arm_l.rz': rz, 'arm_r.rz': -rz, 'foot_l.rx': foot, 'foot_r.rx': foot}


def over(*poses):
    out = {}
    for p in poses:
        for f, v in p.items():
            out[f] = {**out.get(f, {}), **v}
    return out


FOLD = {'sail.sy': 0.22, 'ribbon.sy': 0.45}
UP = {'sail.sy': 1.0, 'ribbon.sy': 1.0}


def skipper():
    rig = Rig(BONES, rest={'eye_l.s': 1, 'eye_r.s': 1, 'sail.sy': 0.22, 'ribbon.sy': 0.45, 'head.sx': 1, 'hips.sy': 1})
    sway = {'tail.ry': (7, 1, 0), 'tip.ry': (12, 1, -0.18)}
    breath = {'head.sx': (0.022, 4, 0), 'hips.sy': (0.012, 2, 0)}
    clips = {
        'idle': rig.clip(4, over(blink(22, 70), {0: {'head.ry': 0, 'head.rx': 0}, 34: {'head.ry': 14, 'head.rx': -3}, 60: {'head.ry': -12, 'head.rx': 0}}), waves=sway | breath),
        # Both fins swing like crutches: reach, plant, heave.
        'walk': rig.clip(1, {
            0: arms(0) | {'root.ty': 0, 'root.rx': 0, 'head.rx': 0},
            5: arms(-34, 0, 14, 20) | {'root.ty': -0.012, 'root.rx': 5, 'head.rx': -8},
            10: arms(-26, 0, 0, 10) | {'root.ty': 0, 'root.rx': 2, 'head.rx': -4},
            16: arms(12, 0, -4, -6) | {'root.ty': 0.034, 'root.rx': -7, 'head.rx': 5},
            21: arms(26, 0, 0, -14) | {'root.ty': 0.012, 'root.rx': -3, 'head.rx': 3},
        }, waves={'tail.ry': (15, 1, 0.1), 'tip.ry': (22, 1, -0.08)}),
        'flare': rig.clip(2.6, over(blink(50), {
            0: FOLD | {'head.rx': 0, 'root.rx': 0} | arms(0), 9: UP | {'head.rx': -16, 'root.rx': -8} | arms(-8, 0, 10),
            14: {'sail.sy': 0.82}, 19: {'sail.sy': 1.05}, 25: {'sail.sy': 0.85}, 30: {'sail.sy': 1.05}, 44: UP | {'head.rx': -14, 'root.rx': -7} | arms(-8, 0, 10),
            60: FOLD | {'head.rx': 0, 'root.rx': 0} | arms(0)}), loop=False, waves={'tail.ry': (10, 2, 0), 'tip.ry': (16, 2, -0.15)}),
        # Skims the film of algae off the mud, left and right.
        'graze': rig.clip(2.4, over(blink(40), {
            0: {'head.rx': 20, 'head.ry': 0, 'root.rx': 5, 'root.ty': -0.01, 'head.rz': 0}, 14: {'head.rx': 22, 'head.ry': 26, 'root.rx': 6, 'head.rz': -5},
            28: {'head.rx': 18, 'head.ry': 0, 'root.rx': 4, 'root.ty': -0.01, 'head.rz': 0}, 42: {'head.rx': 22, 'head.ry': -26, 'root.rx': 6, 'head.rz': 5}}), waves=sway),
        'jump': rig.clip(1.3, {
            0: FOLD | {'root.ty': 0, 'root.rx': 0, 'head.rx': 0, 'tail.rx': 0, 'tip.rx': 0} | arms(0),
            6: FOLD | {'root.ty': -0.03, 'root.rx': 6, 'head.rx': 8, 'tail.rx': -10, 'tip.rx': -15} | arms(16, 0, 6),
            13: UP | {'root.ty': 0.42, 'root.rx': -34, 'head.rx': -8, 'tail.rx': 24, 'tip.rx': 26} | arms(-38, 20, 34),
            17: UP | {'root.ty': 0.46, 'root.rx': -8, 'head.rx': -4, 'tail.rx': 4, 'tip.rx': 10} | arms(-30, 20, 40),
            23: UP | {'root.ty': 0.0, 'root.rx': 10, 'head.rx': 10, 'tail.rx': -14, 'tip.rx': -18} | arms(-14, 0, 10),
            31: FOLD | {'root.ty': 0, 'root.rx': 0, 'head.rx': 0, 'tail.rx': 0, 'tip.rx': 0} | arms(0)}, loop=False),
        # A roll in the puddle keeps the skin wet.
        'roll': rig.clip(1.9, over(blink(18), {
            0: {'hips.rz': 0, 'root.ty': 0} | arms(0), 7: {'hips.rz': 24, 'root.ty': 0.01} | arms(-10, 0, 30), 16: {'hips.rz': -175, 'root.ty': 0.03} | arms(-10, 0, 50),
            23: {'hips.rz': -215, 'root.ty': 0.03} | arms(0, 0, 50), 33: {'hips.rz': -360, 'root.ty': 0} | arms(0), 45: {'hips.rz': -360}}), loop=False, waves={'tip.ry': (24, 3, 0)}),
        # Tucked into the burrow.
        'hide': rig.clip(4, over(blink(20, 26, 66), {0: {'head.rx': 6, 'head.ry': 0} | arms(34, 0, -14), 50: {'head.ry': 10, 'head.rx': 4}}), waves=breath | {'tail.ry': (5, 1, 0), 'tip.ry': (9, 1, -0.2)}),
    }
    parts = [
        Part('body', body, (-0.26, -0.03, -0.60), (0.26, 0.48, 0.57), 0.0085, 6200, skin, bones=spine, detail=1.4),
        Part('sail', sail, (-0.02, 0.19, -0.26), (0.02, 0.51, 0.19), 0.0046, 900, fin, bones='sail', shades=False),
        Part('ribbon', ribbon, (-0.02, 0.05, -0.44), (0.02, 0.29, -0.07), 0.0046, 600, fin, bones=near({'ribbon': ((0, 0.2, -0.12), (0, 0.2, -0.22), 1), 'tail': ((0, 0.12, -0.30), (0, 0.12, -0.44), 1)}), shades=False),
        Part('tail', tail, (-0.02, -0.05, -0.69), (0.02, 0.26, -0.42), 0.0046, 500, fin, bones='tip', shades=False),
    ]
    for s, side in ((L, 'l'), (R, 'r')):
        parts += [
            Part(f'eye_{side}', ball(EYE[s], 0.055), EYE[s] - 0.07, EYE[s] + 0.07, 0.005, 700, eye(s), bones=f'eye_{side}', detail=1.7, shades=False),
            Part(f'arm_{side}', arm(s), (0.03 if s > 0 else -0.36, -0.02, 0.10), (0.36 if s > 0 else -0.03, 0.21, 0.41), 0.0058, 1300, paw, bones=elbow(s, side)),
        ]
    return Model('skipper', parts, bones=BONES, clips=clips, texture=1024, ground=0.0)
