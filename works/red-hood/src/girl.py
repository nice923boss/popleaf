"""小紅帽 / the girl in the red hood. y is up, she looks towards +z, about 0.92 tall."""
import numpy as np

from forge import Model, Part, near
from paint import fbm, mix, noise, rgb, step, strokes
from parts import L, R, arc, arm_weights, ink, lock, oval, pair, side, side_part
from sdf import Field, F, ball, box, egg, half, join, lathe, melt, ring, seam, smooth, spline, stick, tube, vec

RED, RED_IN = '#c8322b', '#8f1f24'
GOLD, CREAM, STOCK = '#d99a2b', '#f6ead2', '#f3e6cc'
SKIN, HAIR = '#f6c9a4', '#b5592a'
BOOT, SOLE = '#7a4a2c', '#4c2d1c'
WICKER = '#c08a4a'


# ---- head ------------------------------------------------------------------
skull = melt(
    egg((0, 0.705, -0.004), (0.146, 0.142, 0.138)),
    egg((0.062, 0.655, 0.048), (0.072, 0.062, 0.070)).mirror(),
    egg((0, 0.612, 0.050), (0.052, 0.034, 0.048)), k=0.06)
nose = egg((0, 0.668, 0.140), (0.017, 0.014, 0.014))
face = skull.melt(nose, 0.022)
neck = stick((0, 0.50, -0.004), (0, 0.60, 0.0), 0.036)
head = face.melt(neck, 0.025)


def decal(outline, high=0.004, deep=0.012):
    """A flat shape pressed onto the face; outline(x, y) is a 2D distance."""
    flat = Field(lambda p: outline(p[:, 0], p[:, 1]))
    return flat & skull.grow(high) & half(2, 0.02, -1) - skull.grow(-deep)


EX, EY = 0.054, 0.688
EYE = (0.0175, 0.0260)


def skin_paint(b):
    c = b.flat(SKIN)
    front = step(b.z, 0.06, 0.05)
    for s in (L, R):
        d = np.hypot((b.x - s * 0.088) / 1.15, b.y - 0.648)
        c = mix(c, rgb('#ee7f63'), np.clip(1 - d / 0.040, 0, 1) ** 1.2 * 0.72 * front)
        lash = np.hypot((b.x - s * EX) / 0.030, (b.y - EY - 0.004) / 0.036)
        c = mix(c, rgb('#e39a78'), np.clip(1.25 - lash, 0, 0.3) * 0.7 * front)
    d = np.hypot(b.x, (b.y - 0.669) * 1.1)
    c = mix(c, rgb('#ec8a69'), np.clip(1 - d / 0.024, 0, 1) * 0.60 * front)
    for x, y in ((0.072, 0.664), (0.086, 0.657), (0.097, 0.667), (0.081, 0.672)):
        for s in (L, R):
            c = mix(c, rgb('#c97a50'), step(-np.hypot(b.x - s * x, b.y - y), -0.0026, 0.0012) * 0.75 * front)
    return b.paint(c, (1, 0.3, 0), 0.010, 0.05, 0.22, 0.85, seed=1, dark=(0.86, 0.60, 0.50))


def eye_paint(side):
    def f(b):
        u, v = (b.x - side * EX) / EYE[0], (b.y - EY) / EYE[1]
        c = b.flat('#2a1712')
        c = mix(c, rgb('#8a4a22'), step(-np.hypot(u * 1.15, (v + 0.42) * 1.15), -0.62, 0.35) * 0.95)
        c = mix(c, rgb('#d58a3c'), step(-np.hypot(u * 1.2, (v + 0.68) * 1.9), -0.40, 0.25) * 0.55)
        c = mix(c, rgb('#fffdf6'), step(-np.hypot(u + 0.30, (v - 0.40) * 1.25), -0.36, 0.07))
        return mix(c, rgb('#fff3dc'), step(-np.hypot(u - 0.36, (v + 0.44) * 1.3), -0.17, 0.06) * 0.9)
    return f


def eye(s):
    return decal(oval(s * EX, EY, *EYE), 0.0045)


def lid(s):
    return decal(arc([(s * (EX - 0.021), EY - 0.004), (s * EX, EY + 0.011), (s * (EX + 0.021), EY - 0.004)], 0.0042), 0.0055)


def lash(s):
    return decal(arc([(s * (EX - 0.016), EY + 0.020), (s * (EX + 0.002), EY + 0.0285), (s * (EX + 0.018), EY + 0.018), (s * (EX + 0.026), EY + 0.020)], 0.0034), 0.0052)


def brow(s):
    return decal(arc([(s * (EX - 0.022), 0.7365), (s * (EX - 0.002), 0.7395), (s * (EX + 0.022), 0.7275)], 0.0048), 0.0045)


smile = decal(arc([(-0.027, 0.6385), (-0.013, 0.6295), (0.013, 0.6295), (0.027, 0.6385)], 0.0036, 0.0018), 0.0045)
MOUTH = (0, 0.6265)


def grin(x, y):
    """An open, laughing mouth: flat on top, round below."""
    return np.maximum(oval(0, 0.636, 0.0255, 0.0260)(x, y), y - 0.637 - 6 * x * x)


def grin_paint(b):
    c = b.flat('#7c2323')
    c = mix(c, rgb('#ee7a6c'), step(-np.hypot(b.x / 1.25, b.y - 0.611), -0.0125, 0.003))
    return mix(c, rgb('#fffaf0'), step(b.y, 0.6322, 0.0008))


# ---- hair ------------------------------------------------------------------
def combed(p):
    """The way the hair falls: outwards from the parting."""
    d = p - vec(0, 0.850, 0.070)
    return d / np.maximum(np.linalg.norm(d, axis=1), 1e-4)[:, None]


def grooves(p):
    """Strands fan out from the parting."""
    a = np.arctan2(p[:, 0], p[:, 1] - 0.905)
    return 0.0022 * np.cos(a * 34 + 3 * noise(p, 14, 5)) + 0.0010 * np.cos(a * 71)


fringe = melt(
    lock([(0.004, 0.842, 0.060, 0.020), (0.045, 0.812, 0.108, 0.030), (0.098, 0.760, 0.104, 0.031), (0.132, 0.700, 0.070, 0.024), (0.136, 0.655, 0.052, 0.010)]),
    lock([(0.000, 0.838, 0.064, 0.020), (0.026, 0.803, 0.120, 0.026), (0.066, 0.768, 0.130, 0.024), (0.102, 0.738, 0.112, 0.007)]),
    lock([(-0.004, 0.842, 0.060, 0.020), (-0.050, 0.810, 0.106, 0.031), (-0.102, 0.757, 0.102, 0.031), (-0.134, 0.700, 0.068, 0.024), (-0.137, 0.655, 0.050, 0.010)]),
    lock([(0.010, 0.840, 0.064, 0.020), (-0.014, 0.806, 0.120, 0.027), (-0.058, 0.765, 0.132, 0.026), (-0.100, 0.735, 0.112, 0.007)]),
    lock([(0.012, 0.838, 0.066, 0.016), (0.012, 0.800, 0.126, 0.019), (-0.018, 0.768, 0.141, 0.014), (-0.040, 0.752, 0.141, 0.004)]),
    k=0.012).bump(grooves)
back = egg((0, 0.700, -0.022), (0.152, 0.146, 0.138)) & half(2, 0.055)


def braid(s):
    """Three strands, each crossing over the next."""
    path = spline([(0.118, 0.645, 0.046), (0.125, 0.592, 0.078), (0.113, 0.540, 0.106), (0.101, 0.490, 0.118), (0.096, 0.440, 0.126), (0.094, 0.392, 0.135)], 40)
    t = np.linspace(0, 1, len(path))
    wide = 0.0150 - 0.0035 * t
    out = []
    for i in range(3):
        a = t * 4.6 * np.pi + i * 2 * np.pi / 3
        x, z = path[:, 0] + wide * np.sin(a), path[:, 2] + 0.55 * wide * np.sin(2 * a)
        out.append(lock(np.column_stack([s * x, path[:, 1], z, 0.0148 - 0.0035 * t]), n=30))
    return melt(*out, k=0.003)


def tuft(s):
    e = (s * 0.094, 0.392, 0.134)
    return melt(*[lock([(*e, 0.010), (e[0] + dx, 0.368, e[2] + dz, 0.013), (e[0] + dx * 1.6, 0.338, e[2] + dz * 1.4, 0.003)])
                  for dx, dz in ((0.006, 0.006), (-0.007, 0.004), (0.0, -0.006))], k=0.012)


def bow(s):
    c = (s * 0.095, 0.392, 0.136)
    loop = [stick(c, (c[0] + d * 0.026, c[1] + 0.010, c[2] + 0.006), 0.005, 0.0115) for d in (1, -1)]
    return melt(ball(c, 0.0115), *loop, k=0.008)


def hair_paint(flow, seed=5):
    def f(b):
        c = b.flat(HAIR)
        c = mix(c, rgb('#dd8238'), np.clip(noise(b.p, 34, 3) * 1.5 - 0.55, 0, 1) * 0.65)
        shine = np.exp(-((b.n[:, 1] * 0.75 + b.n[:, 2] * 0.55 - 0.83) / 0.13) ** 2)
        c = mix(c, rgb('#f2ab5c'), shine * 0.55)
        return b.paint(c, flow(b.p) if callable(flow) else flow, 0.0036, 0.07, 0.85, 1.0, seed)
    return f


# ---- hood and cloak ---------------------------------------------------------
def folds(a, y):
    k = smooth(-y, -0.50, -0.22)
    return 1 + k * (0.055 * np.cos(a * 9 + 0.6) + 0.030 * np.cos(a * 5 + 2.1))


cloak_solid = lathe([(0.150, 0.240), (0.190, 0.234), (0.260, 0.214), (0.340, 0.186), (0.420, 0.156), (0.470, 0.134), (0.505, 0.112), (0.540, 0.102), (0.580, 0.108)], (1.0, 0.88), folds, 60).move(0, 0, -0.012)


def opening(p):
    """Distance to the wedge that leaves the front of the cloak open."""
    a = np.abs(np.arctan2(p[:, 0], p[:, 2] + 0.012))
    wide = np.interp(p[:, 1], [0.15, 0.30, 0.42, 0.50, 0.55], [1.62, 1.36, 0.98, 0.58, 0.40])
    return (a - wide) * np.maximum(np.hypot(p[:, 0], p[:, 2] + 0.012), 0.03)


hem = Field(lambda p: p[:, 1] - 0.182 + 0.022 * np.cos(np.arctan2(p[:, 0], -p[:, 2])))
front = Field(opening)
hood_out = melt(
    egg((0, 0.716, -0.016), (0.180, 0.182, 0.168)),
    stick((0, 0.800, -0.085), (0, 0.862, -0.205), 0.095, 0.016),
    stick((0, 0.640, -0.044), (0, 0.530, -0.030), 0.116, 0.084), k=0.09)
gap = melt(egg((0, 0.690, 0.190), (0.148, 0.176, 0.190)), stick((0, 0.50, 0.20), (0, 0.62, 0.20), 0.135, 0.150), k=0.05)
hood = hood_out.shell(0.0065).carve(gap, 0.008) - half(1, 0.532)
cape = (cloak_solid.shell(0.0055).carve(front, 0.006) - hem) & half(1, 0.570)
cloak = hood.melt(cape, 0.045)
rim = seam(hood_out, gap, 0.0105) - half(1, 0.545)
edge = (seam(cloak_solid, front, 0.0072) & half(1, 0.540) & half(1, 0.182, -1)) | (seam(cloak_solid, hem, 0.0075) - front.grow(0.002))
knot = melt(ball((0, 0.532, 0.098), 0.0165),
            *[tube([(0, 0.532, 0.098, 0.007), (s * 0.034, 0.549, 0.108, 0.0135), (s * 0.052, 0.530, 0.106, 0.012), (s * 0.026, 0.522, 0.102, 0.006)], 10) for s in (L, R)],
            *[tube([(0, 0.528, 0.100, 0.007), (s * 0.018, 0.495, 0.114, 0.0085), (s * 0.026, 0.456, 0.118, 0.0095)], 10, ((0, 0, 1), 0.6)) for s in (L, R)], k=0.008)


def cloak_paint(b):
    around = np.arctan2(b.x, b.z + 0.012)
    out = np.column_stack([b.x, (b.y - 0.70) * (b.y > 0.58), b.z + 0.014])
    outside = np.einsum('ij,ij->i', b.n, out) > 0
    c = np.where(outside[:, None], b.flat(RED), b.flat(RED_IN))
    c = mix(c, rgb('#e2503a'), np.clip(fbm(b.p, 7, 8) * 1.6 - 0.62, 0, 1) * 0.55 * outside)
    # A sprig of pale leaves stitched around the hem.
    t = around * 7 / np.pi
    k = np.round(t)
    u, v = (t - k) * np.pi / 7 * 0.22, b.y - 0.222 - 0.004 * np.cos(k * 3)
    for lean, dx, dy, a, w in ((0.0, 0, 0.014, 0.017, 0.0062), (0.9, 0.013, 0.002, 0.014, 0.0052), (-0.9, -0.013, 0.002, 0.014, 0.0052)):
        x, y = u - dx, v - dy
        x, y = x * np.cos(lean) - y * np.sin(lean), x * np.sin(lean) + y * np.cos(lean)
        c = mix(c, rgb('#f2c46a'), step(1 - np.hypot(x / w, y / a), 0, 0.14) * outside * 0.92)
    c = mix(c, rgb('#f2c46a'), step(0.0035 - np.hypot(u, v + 0.012), 0, 0.001) * outside)
    return b.paint(c, (0, 1, 0), 0.0065, 0.08, 0.60, 1.0, seed=9)


def trim_paint(b):
    return b.paint(b.flat(GOLD), (1, 0, 0), 0.004, 0.02, 0.8, 0.9, seed=12)


def ribbon_paint(b):
    return b.paint(b.flat(GOLD), (1, 0, 0), 0.004, 0.03, 0.6, 0.8, seed=13)


# ---- dress -----------------------------------------------------------------
def skirt(a, y):
    return 1 + smooth(-y, -0.385, -0.24) * 0.060 * np.cos(a * 11)


PROFILE = [(0.215, 0.150), (0.232, 0.153), (0.275, 0.140), (0.325, 0.116), (0.370, 0.090), (0.392, 0.082), (0.420, 0.084), (0.465, 0.082), (0.500, 0.066), (0.525, 0.042)]
dress = lathe(PROFILE, (1, 0.86), skirt, 60)
plain = lathe(PROFILE, (1, 0.86), lambda a, y: 1 + smooth(-y, -0.385, -0.24) * 0.030 * np.cos(a * 11), 60)
petticoat = lathe([(0.196, 0.143), (0.225, 0.141), (0.26, 0.128)], (1, 0.86), lambda a, y: 1 + 0.05 * np.cos(a * 22), 20)


def pinafore(p):
    x, y = p[:, 0], p[:, 1]
    low = np.sqrt(np.maximum(np.abs(x) - 0.060, 0) ** 2 + np.maximum(np.abs(y - 0.322) - 0.030, 0) ** 2) - 0.034
    bib = np.sqrt(np.maximum(np.abs(x) - 0.030, 0) ** 2 + np.maximum(np.abs(y - 0.430) - 0.034, 0) ** 2) - 0.012
    h = np.maximum(0.012 - np.abs(low - bib), 0) / 0.012
    return np.minimum(low, bib) - h ** 3 * 0.002


bib = Field(pinafore)
apron = (plain.grow(0.0105) & bib & half(2, 0, -1)) - plain.grow(-0.012)
frill = seam(plain.grow(0.008), bib, 0.0068) & half(2, 0.01, -1) & half(1, 0.374)
belt = (plain.grow(0.0145) & Field(lambda p: np.abs(p[:, 1] - 0.388) - 0.0085)) - plain.grow(-0.01)


def dress_paint(b):
    c = b.flat('#2f7f86')
    c = mix(c, rgb('#256a76'), step(np.cos(np.arctan2(b.x, b.z) * 11), 0.1, 0.8) * 0.0 + step(-b.y, -0.236, 0.002) * 0.8)
    t, r = np.arctan2(b.x, b.z / 0.86) * 0.115 / 0.034, b.y / 0.032
    shift = np.round(r) % 2 * 0.5
    d = np.hypot(t + shift - np.round(t + shift), r - np.round(r))
    c = mix(c, rgb('#bfe3d2'), step(-d, -0.13, 0.04) * (b.y > 0.245) * 0.9)
    return b.paint(c, (0, 1, 0), 0.006, 0.05, 0.5, 1.0, seed=20)


def linen(colour=CREAM, seed=21, amount=0.40):
    return lambda b: b.paint(b.flat(colour), (0, 1, 0), 0.005, 0.04, amount, 0.85, seed)


def apron_paint(b):
    c = b.flat(CREAM)
    for x, y in ((-0.045, 0.312), (0.045, 0.312)):
        w = np.maximum(np.abs(b.x - x) - 0.022, np.abs(b.y - y) - 0.017)
        c = mix(c, rgb('#d9b98a'), step(-np.abs(w), -0.0018, 0.0008) * 0.9)
    # One small heart on the bib.
    u, v = b.x / 0.0125, (b.y - 0.437) / 0.0125
    c = mix(c, rgb('#d4402f'), step(-((u * u + v * v - 0.62) ** 3 - u * u * v ** 3), 0, 0.05) * (np.abs(u) < 1.3))
    return b.paint(c, (0, 1, 0), 0.005, 0.05, 0.38, 0.85, seed=22)


# ---- arms and legs -----------------------------------------------------------
SHOULDER, ELBOW, WRIST = (0.074, 0.478, 0.006), (0.148, 0.402, 0.026), (0.196, 0.322, 0.066)
GRIP = (0.214, 0.292, 0.082)


def sleeve(s):
    def at(p, r): return (s * p[0], p[1], p[2], r)
    puff = tube([at(SHOULDER, 0.030), at((0.108, 0.446, 0.012), 0.043), at(ELBOW, 0.038), at((0.176, 0.358, 0.048), 0.038), at((0.190, 0.333, 0.060), 0.029)], 18)
    return puff


def cuff(s):
    return stick((s * 0.187, 0.337, 0.058), (s * 0.194, 0.326, 0.064), 0.0265)


def hand(s):
    palm = egg((s * 0.208, 0.303, 0.076), (0.0225, 0.0275, 0.0185), (-28, 0, s * 32))
    finger = [stick((s * (0.206 + 0.010 * i), 0.296 + 0.004 * i, 0.086 - 0.004 * i), (s * (0.214 + 0.012 * i), 0.272 + 0.005 * i, 0.092 - 0.006 * i), 0.0098, 0.0082) for i in (-0.5, 0.45, 1.4)]
    thumb = stick((s * 0.196, 0.304, 0.088), (s * 0.194, 0.286, 0.103), 0.0092, 0.0078)
    wrist = stick((s * 0.190, 0.332, 0.061), (s * 0.204, 0.310, 0.073), 0.0165)
    return melt(palm, *finger, thumb, wrist, k=0.010)


HIP, KNEE, ANKLE = (0.050, 0.265, 0.0), (0.052, 0.165, 0.006), (0.053, 0.062, -0.004)


def leg(s):
    return tube([(s * 0.050, 0.275, 0, 0.037), (s * 0.052, 0.165, 0.006, 0.030), (s * 0.053, 0.085, -0.002, 0.029)], 10)


def boot(s):
    shaft = stick((s * 0.053, 0.108, -0.004), (s * 0.053, 0.045, -0.006), 0.0350, 0.0330)
    toe = egg((s * 0.058, 0.032, 0.036), (0.0385, 0.0300, 0.0520), (0, s * 7, 0))
    heel = egg((s * 0.054, 0.026, -0.010), (0.033, 0.026, 0.034))
    return melt(shaft, toe, heel, k=0.030) - half(1, 0.010)


def sole(s):
    return (boot(s).grow(0.0045) & half(1, 0.0145)) - half(1, 0.0005)


def top(s):
    return ring((s * 0.053, 0.128, -0.004), 0.0315, 0.0105, squash=(1, 1))


def lace(s):
    out = []
    for i, y in enumerate((0.066, 0.083, 0.100)):
        for d in (1, -1):
            out.append(stick((s * 0.053 - d * 0.013, y - 0.007, 0.0305 - 0.05 * (y - 0.066)), (s * 0.053 + d * 0.013, y + 0.007, 0.0305 - 0.05 * (y - 0.066)), 0.0030))
    return join(*out)


def boot_paint(b):
    c = b.flat(BOOT)
    c = mix(c, rgb('#a8693c'), step(b.z, 0.052, 0.022) * 0.55)
    return b.paint(c, (0, 1, 0.3), 0.007, 0.04, 0.6, 1.0, seed=30)


# ---- basket ----------------------------------------------------------------
BX, BY, BZ = 0.222, 0.168, 0.086


def weave(p):
    a = np.arctan2(p[:, 0], p[:, 2])
    row = np.round(p[:, 1] / 0.0125)
    over = np.cos(a * 13 + np.pi * (row % 2))
    return 0.0024 * (1 - ((p[:, 1] / 0.0125 - row) * 2) ** 2) * (0.55 + 0.45 * over)


pail = lathe([(-0.034, 0.046), (-0.028, 0.050), (0.0, 0.0585), (0.030, 0.0630)], (1, 0.88), None, 16)
body = (pail.bump(weave) - (pail.grow(-0.007) - half(1, -0.022))).move(BX, BY, BZ)
brim = ring((BX, BY + 0.030, BZ), 0.0625, 0.0068, squash=(1, 0.88)).bump(lambda p: 0.0014 * np.sin(np.arctan2(p[:, 0] - BX, p[:, 2] - BZ) * 26))
handle = tube([(BX, BY + 0.026, BZ - 0.056, 0.0058), (BX, BY + 0.075, BZ - 0.049, 0.0054), (BX - 0.002, BY + 0.112, BZ - 0.024, 0.0052), (BX - 0.004, BY + 0.122, BZ, 0.0052),
               (BX - 0.002, BY + 0.112, BZ + 0.024, 0.0052), (BX, BY + 0.075, BZ + 0.049, 0.0054), (BX, BY + 0.026, BZ + 0.056, 0.0058)], 26)
APPLES = [(-0.026, 0.040, 0.022), (0.022, 0.043, 0.026), (-0.004, 0.047, -0.018)]
apples = join(*[ball((BX + x, BY + y, BZ + z), 0.0215).carve(ball((BX + x, BY + y + 0.0265, BZ + z), 0.0085), 0.010) for x, y, z in APPLES])
stems = join(*[stick((BX + x, BY + y + 0.014, BZ + z), (BX + x + 0.003, BY + y + 0.029, BZ + z), 0.0019) for x, y, z in APPLES])
loaf = stick((BX + 0.030, BY + 0.030, BZ - 0.020), (BX + 0.052, BY + 0.082, BZ - 0.026), 0.0165, 0.0150)
napkin = melt(egg((BX, BY + 0.030, BZ), (0.057, 0.012, 0.049)), *[egg((BX + x, BY + 0.022, BZ + z), (0.020, 0.024, 0.020)) for x, z in ((-0.052, 0.026), (0.046, 0.040), (-0.02, 0.050))], k=0.012)


def wicker_paint(b):
    q = b.p - vec(BX, BY, BZ)
    a, row = np.arctan2(q[:, 0], q[:, 2]), np.round(q[:, 1] / 0.0125)
    over = np.cos(a * 13 + np.pi * (row % 2))
    c = mix(b.flat('#8f5d2b'), rgb('#dcaa62'), np.clip(over * 0.5 + 0.55, 0, 1))
    return b.paint(c, (1, 0, 0), 0.004, 0.03, 0.5, 1.0, seed=40)


def napkin_paint(b):
    q = b.p - vec(BX, BY, BZ)
    k = 0.5 * (step(np.cos(q[:, 0] / 0.0095 * np.pi), 0, 0.3) + step(np.cos(q[:, 2] / 0.0095 * np.pi), 0, 0.3))
    return b.paint(mix(b.flat('#fbf3e2'), rgb('#d9473a'), k * 0.95), (1, 0, 0), 0.004, 0.02, 0.3, 0.8, seed=41)


def apple_paint(b):
    c = mix(b.flat('#cf2f2a'), rgb('#e9b23c'), np.clip(noise(b.p, 40, 6) * 1.6 - 0.9, 0, 1))
    c = mix(c, rgb('#fff1e0'), step(b.n @ vec(-0.4, 0.75, 0.52), 0.955, 0.02) * 0.8)
    return b.paint(c, (0, 1, 0), 0.004, 0.02, 0.4, 0.8, seed=42)


def loaf_paint(b):
    q = b.p - vec(BX + 0.041, BY + 0.056, BZ - 0.023)
    return b.paint(mix(b.flat('#c57f36'), rgb('#f3d49a'), step(np.cos((q[:, 1] + q[:, 0] * 0.6) / 0.0075 * np.pi), 0.72, 0.15)), (1, 0, 0), 0.004, 0.02, 0.5, 0.9, seed=43)


# ---- skeleton --------------------------------------------------------------
HEAD = (0, 0.585, -0.005)
BONES = [
    ('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.300, 0)), ('spine', 'hips', (0, 0.370, 0)), ('chest', 'spine', (0, 0.440, 0)), ('head', 'chest', HEAD),
    *pair('arm', 'chest', SHOULDER), *pair('fore', 'arm', ELBOW), *pair('hand', 'fore', WRIST),
    *pair('leg', 'hips', HIP), *pair('shin', 'leg', KNEE), *pair('foot', 'shin', ANKLE),
    *pair('eye', 'head', (EX, EY, 0.130)), *pair('lid', 'head', (EX, EY, 0.130)), *pair('brow', 'head', (EX, 0.738, 0.125)),
    ('smile', 'head', (0, 0.634, 0.135)), ('mouth', 'head', (0, 0.637, 0.135)),
    ('braid_l', 'head', (0.122, 0.610, 0.066)), ('braid_r', 'head', (-0.122, 0.610, 0.066)),
    ('cloak', 'chest', (0, 0.470, -0.090)), ('tail', 'cloak', (0, 0.330, -0.160)),
    ('basket', 'hand_l', (BX - 0.004, BY + 0.122, BZ)),
]


def w_head(p):
    k = smooth(p[:, 1], 0.545, 0.605)
    return {'head': k, 'chest': 1 - k}


def w_cloak(p):
    up = smooth(p[:, 1], 0.525, 0.600)
    low = smooth(-p[:, 1], -0.400, -0.215)
    mid = smooth(-p[:, 1], -0.510, -0.400) * (1 - low)
    out = smooth(np.abs(p[:, 0]), 0.075, 0.165) * smooth(-p[:, 1], -0.500, -0.430) * (1 - smooth(-p[:, 1], -0.360, -0.230)) * smooth(p[:, 2], -0.110, 0.020) * 0.38
    body = 1 - up
    rest = np.maximum(1 - low - mid, 0)
    w = {'head': up, 'chest': body * rest * (1 - out), 'cloak': body * mid * (1 - out), 'tail': body * low * (1 - out)}
    return w | {'arm_l': body * out * (p[:, 0] > 0), 'arm_r': body * out * (p[:, 0] <= 0)}


def w_dress(p):
    y = p[:, 1]
    c = smooth(y, 0.400, 0.470)
    s = smooth(y, 0.340, 0.400) * (1 - c)
    h = 1 - c - s
    k = smooth(-y, -0.300, -0.215) * 0.42 * h
    r = smooth(p[:, 0], -0.05, 0.05)
    return {'chest': c, 'spine': s, 'hips': h - k, 'leg_l': k * r, 'leg_r': k * (1 - r)}


def w_arm(s):
    return arm_weights(s, (SHOULDER, ELBOW, WRIST))


def w_leg(s):
    k = 'l' if s > 0 else 'r'

    def f(p):
        bend, end = smooth(-p[:, 1], -0.195, -0.135), smooth(-p[:, 1], -0.080, -0.050)
        return {f'leg_{k}': 1 - bend, f'shin_{k}': bend * (1 - end), f'foot_{k}': end}
    return f


def w_braid(s):
    k = 'braid_l' if s > 0 else 'braid_r'

    def f(p):
        t = smooth(-p[:, 1], -0.640, -0.575)
        return {'head': 1 - t, k: t}
    return f


def model():
    from girl_moves import clips
    parts = [
        Part('head', head, (-0.17, 0.44, -0.16), (0.17, 0.88, 0.18), 0.0040, 3000, skin_paint, w_head, detail=1.7),
        Part('fringe', fringe, (-0.18, 0.62, 0.0), (0.18, 0.88, 0.17), 0.0034, 2600, hair_paint(combed), 'head', detail=1.3),
        Part('back', back, (-0.17, 0.53, -0.18), (0.17, 0.87, 0.07), 0.007, 500, hair_paint((0, 1, 0)), 'head', detail=0.5),
        Part('cloak', cloak, (-0.30, 0.12, -0.29), (0.30, 0.95, 0.25), 0.0040, 5200, cloak_paint, w_cloak),
        Part('rim', rim, (-0.20, 0.53, -0.05), (0.20, 0.92, 0.17), 0.0036, 900, trim_paint, w_cloak, detail=0.8),
        Part('edge', edge, (-0.30, 0.12, -0.29), (0.30, 0.58, 0.25), 0.0036, 1800, trim_paint, w_cloak, detail=0.7),
        Part('knot', knot, (-0.09, 0.42, 0.06), (0.09, 0.58, 0.15), 0.0028, 900, ribbon_paint, 'chest'),
        Part('dress', dress, (-0.18, 0.20, -0.16), (0.18, 0.54, 0.16), 0.0050, 2600, dress_paint, w_dress),
        Part('petticoat', petticoat, (-0.17, 0.18, -0.15), (0.17, 0.28, 0.15), 0.0050, 700, linen(seed=25), w_dress, detail=0.7),
        Part('apron', apron, (-0.13, 0.22, -0.02), (0.13, 0.52, 0.19), 0.0036, 900, apron_paint, w_dress, detail=1.2),
        Part('frill', frill, (-0.12, 0.24, 0.0), (0.12, 0.40, 0.17), 0.0032, 700, linen(seed=26), w_dress, detail=0.8),
        Part('belt', belt, (-0.12, 0.36, -0.11), (0.12, 0.42, 0.12), 0.0036, 500, linen('#efd9ae', 27), w_dress),
        Part('body', body, (BX - 0.08, BY - 0.045, BZ - 0.075), (BX + 0.08, BY + 0.045, BZ + 0.075), 0.0026, 2600, wicker_paint, 'basket'),
        Part('brim', brim, (BX - 0.085, BY + 0.01, BZ - 0.075), (BX + 0.085, BY + 0.05, BZ + 0.075), 0.0026, 800, wicker_paint, 'basket'),
        Part('handle', handle, (BX - 0.03, BY, BZ - 0.08), (BX + 0.03, BY + 0.14, BZ + 0.08), 0.0024, 600, wicker_paint, 'basket'),
        Part('apples', apples, (BX - 0.06, BY + 0.005, BZ - 0.055), (BX + 0.06, BY + 0.08, BZ + 0.06), 0.0028, 800, apple_paint, 'basket'),
        Part('stems', stems, (BX - 0.04, BY + 0.04, BZ - 0.03), (BX + 0.04, BY + 0.09, BZ + 0.04), 0.0014, 120, ink('#5b3a20'), 'basket'),
        Part('loaf', loaf, (BX, BY, BZ - 0.06), (BX + 0.08, BY + 0.11, BZ + 0.01), 0.0030, 260, loaf_paint, 'basket'),
        Part('napkin', napkin, (BX - 0.085, BY - 0.02, BZ - 0.06), (BX + 0.08, BY + 0.06, BZ + 0.085), 0.0030, 700, napkin_paint, 'basket'),
        Part('smile', smile, (-0.04, 0.61, 0.08), (0.04, 0.65, 0.17), 0.0012, 160, ink('#8c3a2c'), 'smile', shades=False),
        Part('grin', decal(grin, 0.0050), (-0.04, 0.60, 0.08), (0.04, 0.65, 0.17), 0.0014, 260, grin_paint, 'mouth', detail=2.5, shades=False),
    ]
    for s in (L, R):
        parts += [
            side_part('eye', eye, s, (EX - 0.03, EY - 0.04, 0.08), (EX + 0.03, EY + 0.04, 0.17), 0.0014, 260, eye_paint(s), 'eye', detail=3.0, shades=False),
            side_part('lash', lash, s, (EX - 0.03, EY, 0.06), (EX + 0.04, EY + 0.04, 0.17), 0.0011, 140, ink('#3a2015'), 'eye', shades=False),
            side_part('lid', lid, s, (EX - 0.03, EY - 0.02, 0.08), (EX + 0.03, EY + 0.03, 0.17), 0.0011, 140, ink('#3a2015'), 'lid', shades=False),
            side_part('brow', brow, s, (EX - 0.03, 0.72, 0.06), (EX + 0.04, 0.76, 0.17), 0.0012, 120, ink('#9a4a22'), 'brow', shades=False),
            side_part('braid', braid, s, (0.06, 0.36, 0.0), (0.16, 0.68, 0.18), 0.0032, 1700, hair_paint((0.35, 1, 0.2), 6), w_braid),
            side_part('tuft', tuft, s, (0.06, 0.32, 0.10), (0.13, 0.42, 0.18), 0.0028, 260, hair_paint((0, 1, 0), 7), 'braid'),
            side_part('bow', bow, s, (0.05, 0.36, 0.11), (0.14, 0.43, 0.17), 0.0026, 260, lambda b: b.paint(b.flat('#d33a30'), (1, 0, 0), 0.004, 0.02, 0.5, 0.8), 'braid'),
            side_part('sleeve', sleeve, s, (0.02, 0.28, -0.05), (0.24, 0.53, 0.12), 0.0045, 900, linen(seed=23), w_arm),
            side_part('cuff', cuff, s, (0.14, 0.28, 0.01), (0.24, 0.38, 0.11), 0.0036, 260, linen('#e9c98f', 24), w_arm),
            side_part('hand', hand, s, (0.15, 0.25, 0.03), (0.26, 0.36, 0.13), 0.0026, 900, skin_paint, w_arm, detail=1.3),
            side_part('leg', leg, s, (0.0, 0.04, -0.05), (0.10, 0.32, 0.05), 0.0045, 420, linen(STOCK, 31), w_leg, detail=0.8),
            side_part('boot', boot, s, (0.0, 0.0, -0.07), (0.12, 0.16, 0.11), 0.0038, 900, boot_paint, w_leg),
            side_part('sole', sole, s, (0.0, -0.006, -0.07), (0.12, 0.03, 0.12), 0.0032, 420, ink(SOLE), 'foot', detail=0.6),
            side_part('top', top, s, (0.0, 0.10, -0.06), (0.11, 0.15, 0.05), 0.0032, 320, linen('#e8c79a', 32), 'shin'),
            side_part('lace', lace, s, (0.02, 0.045, 0.01), (0.09, 0.12, 0.05), 0.0016, 260, ink('#f0d9b0'), w_leg, shades=False),
        ]
    return Model('girl', parts, BONES, clips(BONES), texture=1536, ground=0.0)
