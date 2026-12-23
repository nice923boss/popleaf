"""A small rigged character from start to finish: shapes, paint, bones and four clips.

    python ../make.py frog.py frog frog.glb

x is right, y is up, z points towards the viewer. The frog is about 0.62 tall and looks along +z.
"""
import numpy as np

from forge import Model, Part, near
from paint import lighter, mix, noise, rgb, step
from rig import Rig
from sdf import ball, egg, join, melt, stick, tube, vec

L, R = 1, -1

# --- shapes ------------------------------------------------------------------

BUMP = {s: vec(s * 0.115, 0.545, 0.045) for s in (L, R)}
EYE = {s: vec(s * 0.120, 0.556, 0.074) for s in (L, R)}

body = melt(egg((0, 0.22, 0), (0.185, 0.20, 0.165)), egg((0, 0.42, 0.03), (0.225, 0.145, 0.175)), k=0.07)
body = melt(body, *[ball(BUMP[s], 0.070) for s in (L, R)], k=0.03)


def arm(s):
    hand = (s * 0.165, 0.028, 0.205)
    limb = tube([(s * 0.150, 0.29, 0.085, 0.040), (s * 0.222, 0.165, 0.130, 0.032), (*hand, 0.026)], 16)
    fingers = [stick(hand, (s * 0.165 + d, 0.016, 0.262 - abs(d) * 0.3), 0.014, 0.019) for d in (-0.045, 0.0, 0.045)]
    return melt(limb, *fingers, k=0.012)


def leg(s):
    thigh = egg((s * 0.190, 0.115, -0.010), (0.075, 0.105, 0.135), (20, 0, s * -12))
    foot = stick((s * 0.205, 0.028, -0.01), (s * 0.265, 0.022, 0.125), 0.030, 0.022)
    toes = [stick((s * 0.255, 0.020, 0.105), (s * (0.275 + d), 0.016, 0.190 - abs(d) * 0.4), 0.015, 0.020) for d in (-0.05, 0.005, 0.06)]
    return melt(thigh, melt(foot, *toes, k=0.012), k=0.03)


# --- paint: every function gets a Brush b with b.p, b.n and b.x/y/z --------------

GREEN, DARK, CREAM = '#6fb63f', '#3f8a3a', '#f3edb4'


def skin(b):
    """Green, darker freckles on the back, a cream belly, a wide smile and rosy cheeks."""
    c = mix(b.flat(GREEN), rgb(DARK), np.clip(noise(b.p, 11, 2) * 1.6 - 0.75, 0, 1) * step(-b.z, -0.05, 0.08) * 0.9)
    belly = egg((0, 0.21, 0.16), (0.135, 0.175, 0.10))(b.p)
    c = mix(c, rgb(CREAM), step(-belly, 0, 0.02))
    front = step(b.z, 0.10, 0.02)
    for s in (L, R):
        cheek = np.linalg.norm(b.p - vec(s * 0.165, 0.405, 0.145), axis=1)
        c = mix(c, rgb('#f0957a'), step(0.034 - cheek, 0, 0.014) * 0.75)
    smile = 0.385 + 0.9 * b.x ** 2
    line = np.abs(b.y - smile) - 0.0055 * (1 - (b.x / 0.15) ** 2)
    c = mix(c, rgb('#3c4a22'), step(-line, 0, 0.002) * step(0.142 - np.abs(b.x), 0, 0.01) * front)
    return b.paint(c, (0, 1, 0), 0.008, 0.05, 0.45)


def limb(b):
    c = mix(b.flat(GREEN), rgb(DARK), np.clip(noise(b.p, 13, 5) * 1.6 - 0.85, 0, 1) * 0.8)
    return b.paint(mix(c, rgb('#a9cf5a'), step(0.035 - b.y, 0, 0.02)), (0, 0, 1), 0.007, 0.04, 0.45,
                   shade=np.where(b.y < 0.045, 0.3, 1.0))  # the palm is seen when it waves


def eye(s):
    def f(b):
        d = (b.p - EYE[s]) / 0.056
        look = np.hypot(d[:, 0] - s * -0.06, d[:, 1] - 0.02)
        ahead = step(d[:, 2], 0, 0.05)
        c = mix(b.flat('#fffdf2'), rgb('#e2a321'), step(0.68 - look, 0, 0.05) * ahead)
        c = mix(c, rgb('#241c14'), step(0.47 - look, 0, 0.04) * ahead)
        shine = np.hypot(d[:, 0] + 0.20, d[:, 1] - 0.25)
        return mix(c, rgb('#ffffff'), step(0.15 - shine, 0, 0.03) * ahead)
    return f


# --- bones and clips -----------------------------------------------------------

BONES = [
    ('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.10, 0)), ('head', 'hips', (0, 0.33, 0)),
    ('eye_l', 'head', EYE[L] - vec(0, 0.012, 0.03)), ('eye_r', 'head', EYE[R] - vec(0, 0.012, 0.03)), ('throat', 'head', (0, 0.345, 0.150)),
    ('arm_l', 'hips', (0.150, 0.29, 0.085)), ('arm_r', 'hips', (-0.150, 0.29, 0.085)),
    ('hand_l', 'arm_l', (0.222, 0.165, 0.130)), ('hand_r', 'arm_r', (-0.222, 0.165, 0.130)),
    ('leg_l', 'root', (0.19, 0.11, -0.05)), ('leg_r', 'root', (-0.19, 0.11, -0.05)),
]

#: The skin follows two bones and blends between them at the neck.
follow = near({'hips': ((0, 0.10, 0), (0, 0.25, 0), 1), 'head': ((0, 0.42, 0), (0, 0.55, 0), 1)})


def elbow(s, side):
    """Upper arm and forearm, blended at the elbow."""
    return near({f'arm_{side}': ((s * 0.150, 0.29, 0.085), (s * 0.205, 0.195, 0.12), 1), f'hand_{side}': ((s * 0.215, 0.14, 0.14), (s * 0.165, 0.02, 0.25), 1)})


def blink(*frames):
    """The eyeballs shrink into the green lids for two frames."""
    out = {}
    for f in frames:
        for d, k in ((-2, 1.0), (0, 0.62), (1, 0.62), (3, 1.0)):
            out[f + d] = {'eye_l.s': k, 'eye_r.s': k}
    return out


def crouch(k):
    """0 sits, 1 presses down before a jump."""
    return {'hips.ty': -0.045 * k, 'hips.sy': 1 - 0.12 * k, 'hips.sx': 1 + 0.06 * k, 'hips.sz': 1 + 0.06 * k}


def frog():
    rig = Rig(BONES, rest={'throat.s': 0.2, 'eye_l.s': 1, 'eye_r.s': 1, 'hips.sx': 1, 'hips.sy': 1, 'hips.sz': 1})
    breath = {'hips.sy': (0.012, 2, 0), 'hips.sx': (-0.008, 2, 0), 'throat.s': (0.05, 8, 0)}
    clips = {
        'idle': rig.clip(4, blink(30, 74) | {0: {'head.ry': 0}, 40: {'head.ry': 9}, 62: {'head.ry': -7}}, waves=breath),
        # One hop per second, in place. The scene moves the model; the air time hides the ground passing by.
        'hop': rig.clip(1, {
            0: crouch(0) | {'root.ty': 0, 'root.rx': 0, 'leg_l.rx': 0, 'leg_r.rx': 0, 'arm_l.rx': 0, 'arm_r.rx': 0},
            5: crouch(1) | {'root.ty': 0, 'root.rx': 0, 'leg_l.rx': 0, 'leg_r.rx': 0, 'arm_l.rx': 0, 'arm_r.rx': 0},
            10: {'root.ty': 0.17, 'root.rx': -10, 'hips.ty': 0.02, 'hips.sy': 1.10, 'hips.sx': 0.95, 'hips.sz': 0.95, 'leg_l.rx': 55, 'leg_r.rx': 55, 'arm_l.rx': 35, 'arm_r.rx': 35},
            16: {'root.ty': 0.09, 'root.rx': 8, 'leg_l.rx': 20, 'leg_r.rx': 20, 'arm_l.rx': -25, 'arm_r.rx': -25},
            19: crouch(0.8) | {'root.ty': 0, 'root.rx': 0, 'leg_l.rx': 0, 'leg_r.rx': 0, 'arm_l.rx': 0, 'arm_r.rx': 0},
        }),
        'wave': rig.clip(2, blink(40) | {
            0: {'arm_l.rz': 0, 'hand_l.rx': 0, 'hand_l.rz': 0, 'head.rz': 0}, 9: {'arm_l.rz': 62, 'hand_l.rx': -118, 'hand_l.rz': -75, 'head.rz': -7},
            15: {'hand_l.rz': -108}, 21: {'hand_l.rz': -60}, 27: {'hand_l.rz': -108}, 33: {'arm_l.rz': 62, 'hand_l.rx': -118, 'hand_l.rz': -75, 'head.rz': -7},
            46: {'arm_l.rz': 0, 'hand_l.rx': 0, 'hand_l.rz': 0, 'head.rz': 0},
        }, loop=False),
        'croak': rig.clip(2, {
            0: {'throat.s': 0.2, 'head.rx': 0}, 8: {'throat.s': 1.15, 'head.rx': -10}, 15: {'throat.s': 0.5, 'head.rx': -4},
            23: {'throat.s': 1.2, 'head.rx': -10}, 34: {'throat.s': 0.2, 'head.rx': 0},
        }, loop=False),
    }
    parts = [
        Part('body', body, (-0.27, -0.01, -0.20), (0.27, 0.65, 0.24), 0.0085, 4200, skin, bones=follow, detail=1.2),
        Part('throat', egg((0, 0.335, 0.170), (0.085, 0.070, 0.070)), (-0.10, 0.25, 0.08), (0.10, 0.42, 0.26), 0.006, 500, lambda b: b.paint(b.flat(CREAM), amount=0.3), bones='throat', shades=False),
    ]
    for s, side in ((L, 'l'), (R, 'r')):
        parts += [
            Part(f'eye_{side}', ball(EYE[s], 0.056), EYE[s] - 0.07, EYE[s] + 0.07, 0.005, 700, eye(s), bones=f'eye_{side}', detail=1.6, shades=False),
            Part(f'arm_{side}', arm(s), (0.08 if s > 0 else -0.29, -0.01, 0.02), (0.29 if s > 0 else -0.08, 0.35, 0.30), 0.0058, 900, limb, bones=elbow(s, side)),
            Part(f'leg_{side}', leg(s), (0.08 if s > 0 else -0.37, -0.012, -0.18), (0.37 if s > 0 else -0.08, 0.25, 0.23), 0.0062, 1300, limb, bones=f'leg_{side}'),
        ]
    return Model('frog', parts, bones=BONES, clips=clips, texture=1024, ground=0.0)


# --- something without bones ---------------------------------------------------

def lotus():
    """A water lily: petals are flattened balls, set in two rings."""
    def petal(turn, tilt, size):
        a = np.radians(turn)
        out = vec(np.sin(a), 0, np.cos(a))
        up = np.radians(tilt)
        way = out * np.cos(up) + vec(0, np.sin(up), 0)
        return egg(tuple(way * size * 0.62 + vec(0, 0.03, 0)), (size * 0.24, size * 0.05, size * 0.62), (-tilt, turn, 0))

    outer = join(*[petal(k * 45, 28, 0.20) for k in range(8)])
    inner = join(*[petal(k * 60 + 20, 58, 0.17) for k in range(6)])

    def pink(b):
        return b.paint(mix(b.flat('#e8638f'), rgb('#fff2ee'), np.clip(np.hypot(b.x, b.z) * 5.5 - 0.1, 0, 1)), (0, 1, 0), 0.006, 0.05, 0.4)
    heart = egg((0, 0.095, 0), (0.042, 0.045, 0.042))
    pad = egg((0.03, 0.012, -0.03), (0.23, 0.013, 0.23))
    return Model('lotus', [
        Part('outer', outer, (-0.26, -0.02, -0.26), (0.26, 0.20, 0.26), 0.0055, 2400, pink),
        Part('inner', inner, (-0.20, 0.0, -0.20), (0.20, 0.26, 0.20), 0.0055, 1800, pink),
        Part('heart', heart, (-0.06, 0.03, -0.06), (0.06, 0.16, 0.06), 0.005, 400, lambda b: lighter(b.flat('#f2b52c'), noise(b.p, 60)[:, None] * 0.6)),
        Part('pad', pad, (-0.22, -0.02, -0.28), (0.28, 0.04, 0.22), 0.006, 600, lambda b: b.paint(mix(b.flat('#3f8f4f'), rgb('#7fbf58'), step(noise(b.p, 24), 0, 0.5)), (1, 0, 0), 0.006, 0.06, 0.4)),
    ], texture=512, ground=0.0)
