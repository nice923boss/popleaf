"""The slice of tidal flat (scene units: the picture is 1 wide), a mangrove, and small things."""
import numpy as np

from forge import Model, Part
from paint import mix, noise, rgb, step
from sdf import Field, ball, box, egg, join, melt, stick, tube, vec

FRONT = 0.205


def creek(z):
    """Where the creek runs: x at depth z. Comes from the sea and leaves at the front between the two homes."""
    return 0.035 + 0.10 * np.sin((z + 0.05) * 9.0)


def height(x, z):
    """The top of the mud."""
    y = 0.012 * np.sin(x * 9 + z * 5) + 0.008 * np.sin(x * 17 - z * 13) + 0.0022 * np.sin(z * 95 + np.sin(x * 14) * 2.2)
    y = y + 0.045 * np.clip((np.abs(x) - 0.27) / 0.18, 0, 1) ** 2                 # rises to the sides
    w = 0.050 + 0.018 * np.clip(z / 0.2, -1, 1)
    y = y - 0.062 * np.exp(-((x - creek(z)) / w) ** 4)
    for hx in (-0.235, 0.235):                                                    # a rim of mud round each door
        d = np.hypot(x - hx, (z - 0.165) * 1.0)
        y = y + 0.026 * np.exp(-((d - 0.075) / 0.030) ** 2)
    # A puddle to roll in.
    y = y - 0.024 * np.exp(-(((x + 0.215) / 0.085) ** 2 + ((z + 0.045) / 0.055) ** 2) ** 2)
    return y


block = box((0, -0.20, -0.075), (0.430, 0.215, 0.280), 0.035)
top = Field(lambda p: (p[:, 1] - height(p[:, 0], p[:, 2])) * 0.8)
flat = block & top
# Home one: a door straight down and a long room. Home two: a bent tunnel and a round room.
burrow1 = melt(tube([(-0.235, 0.09, 0.180, 0.056), (-0.235, -0.04, 0.182, 0.054), (-0.232, -0.13, 0.182, 0.056)], 8), egg((-0.225, -0.215, 0.180), (0.158, 0.072, 0.085)), k=0.05)
burrow2 = melt(tube([(0.235, 0.09, 0.180, 0.060), (0.232, -0.03, 0.182, 0.058), (0.262, -0.10, 0.182, 0.056), (0.240, -0.17, 0.182, 0.058)], 14), egg((0.215, -0.235, 0.180), (0.138, 0.082, 0.085)), k=0.05)
side = tube([(0.02, -0.30, 0.200, 0.012), (0.05, -0.24, 0.205, 0.016), (0.02, -0.17, 0.205, 0.012), (0.03, -0.11, 0.205, 0.008)], 12)
mud = flat.carve(burrow1, 0.02).carve(burrow2, 0.02).carve(side, 0.012)


def ground(b):
    h = height(b.x, b.z)
    depth = h - b.y
    n, m = noise(b.p, 9, 3), noise(b.p, 28, 5)
    # From above: wet mud with purple shadows and golden green films of algae.
    c = mix(b.flat('#a97f63'), rgb('#8c7288'), np.clip(n * 1.7 - 0.45, 0, 1) * 0.75)
    c = mix(c, rgb('#d6ae7e'), np.clip(noise(b.p, 14, 8) * 2 - 1.05, 0, 1) * 0.8)
    film = noise(b.p, 11, 12) * 0.7 + m * 0.3
    c = mix(c, rgb('#9aa04a'), step(film, 0.60, 0.06) * 0.75)
    bed = np.exp(-((b.x - creek(b.z)) / 0.075) ** 4)
    c = mix(c, rgb('#5f7f80'), bed * 0.55)
    # In section: tan where air gets in, grey blue below, darker stripes, a rusty ring round each home.
    wavy = depth + (n - 0.5) * 0.030 + (m - 0.5) * 0.010
    s = mix(b.flat('#b98a62'), rgb('#7f7084'), step(wavy, 0.075, 0.020))
    s = mix(s, rgb('#575570'), step(wavy, 0.215, 0.026))
    s = mix(s, rgb('#cf9f72'), step(0.007 - np.abs(wavy - 0.048), 0, 0.004) * 0.7)
    s = mix(s, rgb('#a498a4'), step(0.006 - np.abs(wavy - 0.150), 0, 0.004) * 0.6)
    s = mix(s, rgb('#a498a4'), step(0.005 - np.abs(wavy - 0.265), 0, 0.004) * 0.5)
    home = np.minimum(burrow1(b.p), burrow2(b.p))
    s = mix(s, rgb('#d08a52'), step(0.020 - home + (m - 0.5) * 0.012, 0, 0.008) * 0.85)
    s = mix(s, rgb('#7a4f42'), step(0.004 - home, 0, 0.004) * 0.75)
    specks = step(noise(b.p, 70, 21), 0.86, 0.03)
    s = mix(s, rgb('#f1e2c4'), specks * 0.75)
    c = mix(c, s, np.maximum(step(depth, 0.012, 0.006), step(0.006 - home, 0, 0.004) * step(depth, 0.004, 0.004)))
    return b.paint(c, (1, 0, 0), 0.007, 0.06, 0.45)


def flatland():
    return Model('mud', [Part('mud', mud, (-0.46, -0.44, -0.38), (0.46, 0.09, 0.23), 0.0062, 26000, ground)], texture=2048, ground=None)


# --- a mangrove on stilts, 0.62 high -----------------------------------------------------------

def _roots():
    r = np.random.default_rng(4)
    out = [tube([(0, 0.14, 0, 0.026), (0.012, 0.24, 0.004, 0.022), (-0.008, 0.36, 0, 0.018), (0.01, 0.46, 0, 0.012)], 12)]
    for k in range(9):
        a = k * 2 * np.pi / 9 + r.uniform(-0.2, 0.2)
        d, h = r.uniform(0.10, 0.155), r.uniform(0.15, 0.25)
        x, z = np.sin(a), np.cos(a)
        out.append(tube([(0, h, 0, 0.012), (x * d * 0.45, h * 0.88, z * d * 0.45, 0.011), (x * d * 0.86, h * 0.45, z * d * 0.86, 0.010), (x * d, -0.03, z * d, 0.009)], 12))
    for a, d, h in ((0.5, 0.14, 0.46), (2.6, 0.13, 0.42), (4.4, 0.15, 0.44)):
        out.append(tube([(0, 0.30, 0, 0.013), (np.sin(a) * d * 0.6, 0.36, np.cos(a) * d * 0.6, 0.010), (np.sin(a) * d, h, np.cos(a) * d, 0.006)], 10))
    return melt(*out, k=0.018)


def mangrove():
    def bark(b):
        c = mix(b.flat('#8a5a44'), rgb('#6d4556'), np.clip(noise(b.p, 12, 2) * 1.8 - 0.5, 0, 1))
        return b.paint(mix(c, rgb('#5a5a4a'), step(0.05 - b.y, 0, 0.02) * 0.7), (0, 1, 0), 0.006, 0.06, 0.5)
    return Model('mangrove', [Part('wood', _roots(), (-0.21, -0.05, -0.21), (0.21, 0.50, 0.21), 0.0058, 4200, bark)], texture=512, ground=None)


# --- a mud snail and a scallop, both about 0.1 --------------------------------------------------

def snail():
    turns = [(0.050 - 0.082 * (1 - 0.76 ** k), 0.030 + 0.004 * k, 0, 0.030 * 0.76 ** k) for k in range(7)]
    cone = melt(*[egg((x - 0.012, y * 0.9, z), (r * 0.72, r, r)) for x, y, z, r in turns], k=0.006)
    foot = egg((0.030, 0.006, 0.0), (0.052, 0.010, 0.022))
    horns = join(stick((0.070, 0.010, 0.008), (0.094, 0.026, 0.016), 0.0045), stick((0.070, 0.010, -0.008), (0.094, 0.026, -0.016), 0.0045))

    def coat(b):
        c = mix(b.flat('#d9743c'), rgb('#f7cf7a'), step(np.sin(b.x * 260), 0.2, 0.4) * 0.7)
        return b.paint(c, (0, 1, 0), 0.004, 0.02, 0.4)
    return Model('snail', [
        Part('shell', cone, (-0.09, -0.01, -0.05), (0.08, 0.08, 0.05), 0.0032, 900, coat),
        Part('foot', melt(foot, horns, k=0.01), (-0.04, -0.012, -0.04), (0.11, 0.04, 0.04), 0.003, 500, lambda b: b.paint(b.flat('#9a8596'), (1, 0, 0), 0.004, 0.02, 0.3)),
    ], texture=256, ground=0.0)
