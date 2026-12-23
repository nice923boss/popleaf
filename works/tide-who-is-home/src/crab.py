"""The fiddler crab: one enormous claw, eyes on stalks. Looks along +z, 0.55 high with its eyes up."""
import numpy as np

from forge import Model, Part, near
from paint import mix, noise, rgb, step
from rig import Rig
from sdf import Field, ball, egg, join, melt, stick, tube, vec
from skipper import blink as _b, dots, over

L, R = 1, -1
TOP = {s: vec(s * 0.092, 0.500, 0.150) for s in (L, R)}

shell = melt(egg((0, 0.230, -0.005), (0.245, 0.135, 0.175)), egg((0, 0.250, 0.075), (0.240, 0.110, 0.110)), k=0.05)
shell = shell.melt(melt(*[ball((s * 0.226, 0.290, 0.095), 0.028) for s in (L, R)], k=0.01), 0.04)
shell = shell.melt(egg((0, 0.180, 0.110), (0.145, 0.080, 0.080)), 0.04)

LEGS = {}  # (side, i): hip, knee, tip
for s in (L, R):
    for i, (hz, kz, tz, kx, tx) in enumerate(((0.075, 0.120, 0.160, 0.325, 0.375), (0.020, 0.030, 0.040, 0.355, 0.420), (-0.035, -0.070, -0.085, 0.345, 0.405), (-0.085, -0.150, -0.195, 0.300, 0.345))):
        LEGS[s, i] = (vec(s * 0.165, 0.190, hz), vec(s * kx, 0.232, kz), vec(s * tx, 0.012, tz))


def leg(s, i):
    a, k, t = LEGS[s, i]
    m = (k + t) / 2 + vec(s * 0.022, 0.025, 0)
    return tube([(*a, 0.046), (*((a + k) / 2 + vec(0, 0.012, 0)), 0.048), (*k, 0.038), (*m, 0.029), (*t, 0.014)], 14)


# --- the big claw, held up at its left side like a mitten ---------------------------

SHOULDER, ELBOW, WRIST = vec(0.175, 0.215, 0.130), vec(0.285, 0.165, 0.200), vec(0.330, 0.225, 0.235)
upper = tube([(*SHOULDER, 0.040), (0.235, 0.175, 0.170, 0.044), (*ELBOW, 0.046), (*WRIST, 0.040)], 14)
palm = melt(egg((0.350, 0.325, 0.245), (0.098, 0.120, 0.064), (0, 0, -6)), ball((0.335, 0.235, 0.238), 0.048), k=0.04)
fixed = tube([(0.400, 0.390, 0.245, 0.055), (0.455, 0.500, 0.247, 0.042), (0.462, 0.610, 0.249, 0.027), (0.425, 0.700, 0.250, 0.013)], 16)
hand = melt(palm, fixed, k=0.03).melt(join(*[ball((0.432 - 0.012 * abs(k - 1), 0.475 + 0.058 * k, 0.249), 0.016) for k in range(3)]), 0.014)
finger = tube([(0.300, 0.400, 0.246, 0.046), (0.262, 0.500, 0.248, 0.038), (0.275, 0.615, 0.250, 0.027), (0.345, 0.715, 0.251, 0.012)], 16)
finger = finger.melt(join(*[ball((0.302 + 0.004 * k, 0.490 + 0.056 * k, 0.250), 0.014) for k in range(3)]), 0.014)
KNUCKLE = vec(0.300, 0.385, 0.246)

# --- the small claw it eats with --------------------------------------------------------

S0, S1, S2 = vec(-0.150, 0.190, 0.145), vec(-0.205, 0.130, 0.210), vec(-0.165, 0.110, 0.290)
small = melt(tube([(*S0, 0.026), (*S1, 0.027), (*S2, 0.022)], 12), egg(tuple(S2 + vec(0.008, -0.008, 0.012)), (0.028, 0.026, 0.034)),
             stick(tuple(S2), tuple(S2 + vec(0.036, -0.030, 0.070)), 0.017, 0.010), stick(tuple(S2), tuple(S2 + vec(0.000, -0.042, 0.066)), 0.017, 0.010), k=0.014)


def stalk(s):
    return melt(tube([(s * 0.056, 0.300, 0.115, 0.027), (s * 0.074, 0.390, 0.135, 0.022), (*(TOP[s] - vec(0, 0.04, 0)), 0.024)], 10), k=0.01)


# --- paint --------------------------------------------------------------------------------

def carapace(b):
    c = mix(b.flat('#3f4a72'), rgb('#6b4a78'), np.clip(noise(b.p, 6, 2) * 1.6 - 0.4, 0, 1))
    n = noise(b.p, 13, 5) + 0.35 * noise(b.p, 27, 7)
    lace = step(0.055 - np.abs(n - 0.70), 0, 0.03) * step(b.y, 0.225, 0.03)
    c = mix(c, rgb('#f4e2b8'), lace * 0.85)
    c = mix(c, rgb('#f3c98f'), step(0.224 - b.y + noise(b.p, 14, 1) * 0.02, 0, 0.018) * step(b.z, 0.02, 0.05))
    c = mix(c, rgb('#d8a07a'), step(0.180 - b.y, 0, 0.02) * step(-b.z, 0, 0.05) * 0.7)
    front = step(b.z, 0.10, 0.02)
    for s in (L, R):
        c = mix(c, rgb('#f0755c'), step(0.036 - np.linalg.norm(b.p - vec(s * 0.135, 0.205, 0.165), axis=1), 0, 0.016) * 0.85)
    smile = np.abs(b.y - (0.176 + 2.4 * b.x ** 2)) - 0.0066 * (1 - (b.x / 0.11) ** 2)
    c = mix(c, rgb('#54262a'), step(-smile, 0, 0.0022) * step(0.092 - np.abs(b.x), 0, 0.006) * front)
    return b.paint(c, (1, 0, 0), 0.007, 0.05, 0.4)


def legs(b):
    c = mix(b.flat('#6b4a63'), rgb('#e8b27a'), step(np.sin(np.abs(b.x) * 62 + b.y * 34), 0.25, 0.3) * 0.75)
    return b.paint(mix(c, rgb('#3b3248'), step(0.05 - b.y, 0, 0.02) * 0.8), (0, 1, 0), 0.007, 0.04, 0.4)


def red(b):
    c = mix(b.flat('#e2472c'), rgb('#f58a3c'), np.clip(noise(b.p, 8, 3) * 1.5 - 0.4, 0, 1) * 0.8)
    c = mix(c, rgb('#ffdf9e'), dots(b.p, 26, 0.20, 3) * step(b.y, 0.24, 0.02) * step(0.45 - b.y, 0, 0.05) * 0.8)
    return b.paint(mix(c, rgb('#fff0d2'), step(b.y, 0.545, 0.06)), (0, 1, 0), 0.007, 0.05, 0.4)


def little(b):
    return b.paint(mix(b.flat('#f08a45'), rgb('#fff0d2'), step(b.z, 0.305, 0.02)), (0, 0, 1), 0.006, 0.04, 0.35)


def eye(s):
    def f(b):
        d = (b.p - TOP[s]) / vec(0.056, 0.064, 0.056)
        look = np.hypot(d[:, 0] + s * 0.06, d[:, 1] - 0.0)
        ahead = step(d[:, 2], 0, 0.05)
        c = mix(b.flat('#fffdf2'), rgb('#5a93c7'), step(0.66 - look, 0, 0.05) * ahead)
        c = mix(c, rgb('#17131c'), step(0.52 - look, 0, 0.04) * ahead)
        c = mix(c, rgb('#ffffff'), step(0.18 - np.hypot(d[:, 0] + s * 0.06 + 0.17, d[:, 1] - 0.24), 0, 0.03) * ahead)
        return mix(c, rgb('#6b4a78'), step(-d[:, 2] - 0.30 + d[:, 1] * 0.45, 0, 0.05))
    return f


# --- bones and clips -----------------------------------------------------------------------

BONES = [('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.20, 0)),
         ('eye_l', 'hips', (0.056, 0.300, 0.115)), ('eye_r', 'hips', (-0.056, 0.300, 0.115)),
         ('ball_l', 'eye_l', TOP[L]), ('ball_r', 'eye_r', TOP[R]),
         ('arm', 'hips', SHOULDER), ('claw', 'arm', WRIST), ('finger', 'claw', KNUCKLE),
         ('sarm', 'hips', S0), ('sclaw', 'sarm', S1)]
BONES += [(f'leg_{"l" if s > 0 else "r"}{i}', 'root', LEGS[s, i][0]) for s in (L, R) for i in range(4)]


def blink(*frames):
    out = {}
    for f in frames:
        for d, k in ((-2, 1.0), (0, 0.12), (1, 0.12), (4, 1.0)):
            out[f + d] = {'ball_l.sy': k, 'ball_r.sy': k}
    return out


def stride(lift, swing, phase=0.0, count=14):
    """Sideways steps: neighbouring legs take turns, and each side mirrors the other."""
    poses = {}
    for f in range(0, count, 1):
        a = 2 * np.pi * (f / count + phase)
        p = {}
        for s, n in ((L, 'l'), (R, 'r')):
            for i in range(4):
                q = a + np.pi * ((i + (s < 0)) % 2)
                p[f'leg_{n}{i}.rz'] = swing * np.sin(q) + s * lift * max(0, np.cos(q))
        poses[f] = p
    return poses


def arm(rx=0, ry=0, rz=0, claw=0, twist=0, finger=0):
    return {'arm.rx': rx, 'arm.ry': ry, 'arm.rz': rz, 'claw.rz': claw, 'claw.ry': twist, 'finger.rz': finger}


def crab():
    rig = Rig(BONES, rest={'ball_l.sy': 1, 'ball_r.sy': 1, 'hips.sy': 1})
    eyes = {'eye_l.rz': (4, 2, 0), 'eye_r.rz': (4, 2, 0.13), 'eye_l.rx': (4, 1, 0.3), 'eye_r.rx': (4, 1, 0.45)}
    breath = {'hips.sy': (0.018, 3, 0), 'hips.ty': (0.005, 3, 0)}
    clips = {
        'idle': rig.clip(4, over(blink(30, 78), {0: arm() | {'hips.ry': 0, 'claw.rx': 0}, 24: arm(0, 0, 4, 3, 0, -10), 30: arm(0, 0, 4, 3, 0, 0), 40: {'hips.ry': 7}, 70: arm(0, 0, -3, -2) | {'hips.ry': -6}}),
                         waves=eyes | breath | {'sclaw.rx': (10, 4, 0), 'arm.rz': (2, 2, 0.2)}),
        'walk': rig.clip(14 / 24, stride(17, 13), waves={'hips.ty': (0.012, 2, 0), 'hips.rz': (3, 1, 0.1), 'eye_l.rz': (6, 1, 0.3), 'eye_r.rz': (6, 1, 0.4), 'arm.rz': (4, 1, 0.2)}),
        # Down, out, up over the head and back: "here I am".
        'wave': rig.clip(2, over(blink(4), {
            0: arm() | {'hips.ty': 0, 'hips.rz': 0, 'hips.rx': 0}, 7: arm(0, 0, -30, -26, 0, 0) | {'hips.ty': -0.035, 'hips.rz': -5, 'hips.rx': 3},
            16: arm(-6, 0, 44, -62, 0, -20) | {'hips.ty': 0.055, 'hips.rz': 5, 'hips.rx': -7}, 22: arm(-6, 0, 50, -26, 0, 8) | {'hips.ty': 0.06, 'hips.rz': 7, 'hips.rx': -8},
            28: arm(-6, 0, 44, -62, 0, -20) | {'hips.ty': 0.055, 'hips.rz': 5, 'hips.rx': -7}, 34: arm(-6, 0, 50, -26, 0, 8) | {'hips.ty': 0.05, 'hips.rz': 6, 'hips.rx': -7}, 40: arm(0, 0, 6, 0) | {'hips.ty': 0, 'hips.rz': 0, 'hips.rx': 0}, 47: arm()}), loop=False, waves=eyes),
        # Scoops mud to its mouth, small bite after small bite.
        'feed': rig.clip(1.5, over(blink(26), {
            0: {'sarm.rx': 26, 'sarm.ry': 0, 'sclaw.rx': 12, 'sclaw.ry': 0, 'hips.rx': 5}, 6: {'sarm.rx': 30, 'sclaw.rx': 20, 'hips.rx': 7},
            15: {'sarm.rx': -22, 'sarm.ry': 18, 'sclaw.rx': -44, 'sclaw.ry': 30, 'hips.rx': 0}, 19: {'sarm.rx': -20, 'sclaw.rx': -36}, 23: {'sarm.rx': -22, 'sarm.ry': 18, 'sclaw.rx': -44, 'sclaw.ry': 30, 'hips.rx': 0}}),
            waves={'hips.ty': (0.006, 2, 0), 'eye_l.rz': (3, 1, 0), 'eye_r.rz': (3, 1, 0.2)}),
        # Carries the claw low and folds its eyes, small enough for the tunnel.
        'hide': rig.clip(4, over(blink(16, 22, 60), {0: arm(6, -10, -22, -4) | {'claw.rx': 38} | {'eye_l.rx': 26, 'eye_r.rx': 26, 'hips.ty': -0.05}, 48: arm(6, -10, -19, -6) | {'claw.rx': 42} | {'eye_l.rx': 16, 'eye_r.rx': 20}}), waves=breath),
    }
    parts = [
        Part('shell', shell, (-0.30, 0.06, -0.21), (0.30, 0.40, 0.23), 0.0065, 4200, carapace, bones='hips', detail=1.5),
        Part('upper', upper, (0.10, 0.10, 0.04), (0.40, 0.29, 0.30), 0.006, 700, red, bones='arm'),
        Part('hand', hand, (0.22, 0.17, 0.16), (0.52, 0.73, 0.33), 0.006, 1900, red, bones='claw', detail=1.3),
        Part('finger', finger, (0.20, 0.33, 0.18), (0.38, 0.75, 0.31), 0.0055, 900, red, bones='finger', detail=1.2),
        Part('small', small, (-0.25, 0.03, 0.09), (-0.09, 0.23, 0.39), 0.005, 900, little, bones=near({'sarm': (S0, S0 * 0.4 + S1 * 0.6, 1), 'sclaw': (S1 * 0.7 + S2 * 0.3, S2 + vec(0, 0, 0.05), 1)})),
    ]
    for s, n in ((L, 'l'), (R, 'r')):
        lo, hi = TOP[s] - 0.075, TOP[s] + 0.075
        parts += [Part(f'stalk_{n}', stalk(s), (min(0.01 * s, 0.14 * s), 0.25, 0.06), (max(0.01 * s, 0.14 * s), 0.51, 0.20), 0.005, 300, lambda b: b.paint(b.flat('#f0b27a'), amount=0.3), bones=f'eye_{n}'),
                  Part(f'eye_{n}', egg(TOP[s], (0.056, 0.064, 0.056)), lo, hi, 0.0045, 600, eye(s), bones=f'ball_{n}', detail=1.8, shades=False)]
        for i in range(4):
            a, k, t = LEGS[s, i]
            lo, hi = np.minimum(np.minimum(a, k), t) - 0.055, np.maximum(np.maximum(a, k), t) + 0.055
            parts.append(Part(f'leg_{n}{i}', leg(s, i), lo, hi, 0.006, 420, legs, bones=f'leg_{n}{i}', detail=0.8))
    return Model('crab', parts, bones=BONES, clips=clips, texture=1024, ground=0.0)
