"""大野狼 / the wolf: big, shaggy and shy. y is up, he looks towards +z, about 1.25 tall."""
import numpy as np

from forge import Model, Part
from paint import mix, noise, rgb, step, strokes
from parts import L, R, arc, arm_weights, ink, lock, oval, pair, side_part
from sdf import Field, ball, egg, half, join, lathe, melt, ring, seam, smooth, stick, tube, vec

FUR, FUR_LOW, FUR_HIGH, CREAM = '#6f8196', '#4d5c73', '#a9bccb', '#efe3cb'
CLOTH, SCARF = '#7a5a3a', '#e0a02e'


def tuft(root, tip, r, bend=(0, 0, 0)):
    """A pointed lick of fur."""
    a, b = np.array(root, float), np.array(tip, float)
    m = (a + b) / 2 + np.array(bend, float)
    return lock([(*a, r), (*m, r * 0.80), (*b, r * 0.10)], n=10)


def pairs(make):
    return [make(s) for s in (L, R)]


# ---- head ------------------------------------------------------------------
SKULL = (0, 0.985, 0.020)
muzzle = melt(stick((0, 0.952, 0.080), (0, 0.936, 0.268), 0.080, 0.053), egg((0, 0.955, 0.275), (0.050, 0.036, 0.042)), k=0.03)
skull = melt(
    egg(SKULL, (0.150, 0.136, 0.138)),
    egg((0.070, 0.925, 0.060), (0.078, 0.066, 0.074)).mirror(),
    muzzle, k=0.055)
jaw_out = melt(stick((0, 0.888, 0.090), (0, 0.874, 0.226), 0.050, 0.034), egg((0, 0.878, 0.110), (0.052, 0.034, 0.080)), k=0.03)
jaw = jaw_out.carve(egg((0, 0.914, 0.190), (0.034, 0.020, 0.080)), 0.006)
cheeks = [t for s in (L, R) for t in (
    tuft((s * 0.118, 0.945, 0.040), (s * 0.205, 0.905, 0.010), 0.034, (0, 0.008, 0)),
    tuft((s * 0.112, 0.915, 0.040), (s * 0.190, 0.850, 0.020), 0.034, (s * 0.008, 0.004, 0)),
    tuft((s * 0.094, 0.890, 0.040), (s * 0.150, 0.812, 0.030), 0.030, (s * 0.010, 0, 0)))]
crown = [tuft((x, 1.095, 0.050), (x * 2.4 + 0.012, 1.168 - abs(x) * 0.7, 0.074), 0.026, (0, 0.016, 0.004)) for x in (-0.028, 0.0, 0.030)]
nape = [tuft((x, 1.010 - i * 0.070, -0.100), (x * 1.6, 0.955 - i * 0.075, -0.176), 0.042, (0, 0.018, -0.010)) for i in range(3) for x in (-0.055, 0.055)]


def fur(p):
    """Low ridges that run down the body."""
    a = np.arctan2(p[:, 0], p[:, 2] + 0.02)
    return 0.0022 * np.cos(a * 30 + 5 * noise(p, 9, 3)) + 0.0014 * np.cos(p[:, 1] * 70 + a * 6 + 7 * noise(p, 7, 8))


head_solid = melt(skull, *cheeks, *crown, *nape, k=0.024)
socket = jaw_out.grow(0.0035)


def on(solid, *points):
    """The points moved onto the surface of a solid."""
    p = np.array(points, float)
    for _ in range(6):
        g = np.stack([(solid(p + e) - solid(p - e)) / 0.002 for e in np.eye(3) * 0.001], axis=1)
        p = p - g * (solid(p) / np.maximum((g * g).sum(1), 0.25))[:, None]
    return [tuple(q) for q in p]


grin = tube([(*q, r) for q, r in zip(on(head_solid, (0.056, 0.882, 0.112), (0.080, 0.884, 0.112), (0.104, 0.904, 0.100), (0.116, 0.936, 0.088)), (0.0050, 0.0050, 0.0046, 0.0022))], 12).mirror()
head = head_solid.bump(fur).carve(socket, 0.006).carve(grin, 0.003)
face = head_solid
nose = melt(egg((0, 0.974, 0.316), (0.034, 0.024, 0.024)), egg((0, 0.960, 0.318), (0.016, 0.018, 0.016)), k=0.014)


def decal(outline, high=0.004, deep=0.014, z=0.06):
    flat = Field(lambda p: outline(p[:, 0], p[:, 1]))
    return flat & skull.grow(high) & half(2, z, -1) - skull.grow(-deep)


EX, EY = 0.056, 1.018
EYE = (0.0270, 0.0335)


def eye(s):
    return decal(oval(s * EX, EY, *EYE, s * -0.10), 0.0045)


def lid(s):
    return decal(arc([(s * (EX - 0.028), EY - 0.004), (s * EX, EY + 0.016), (s * (EX + 0.028), EY - 0.006)], 0.0052), 0.0058)


def brow(s):
    return decal(arc([(s * (EX - 0.030), EY + 0.050), (s * (EX - 0.004), EY + 0.058), (s * (EX + 0.032), EY + 0.040)], 0.0095, 0.0040), 0.0085)


def eye_paint(s):
    def f(b):
        u, v = b.x - s * EX, b.y - EY
        c = b.flat('#fffaf0')
        px, py = u + s * 0.007, v + 0.001
        d = np.hypot(px, py)
        c = mix(c, rgb('#8a5a16'), step(0.0190 - d, 0, 0.0012))
        c = mix(c, rgb('#e6a62e'), step(0.0172 - np.hypot(px, py + 0.002), 0, 0.0030))
        c = mix(c, rgb('#22150f'), step(0.0112 - d, 0, 0.0012))
        c = mix(c, rgb('#ffffff'), step(0.0050 - np.hypot(px + 0.0062, py - 0.0072), 0, 0.0010))
        edge = np.hypot(u / EYE[0], v / EYE[1])
        return mix(c, rgb('#2f3648'), step(edge, 0.93, 0.05))
    return f


def ear(s):
    outer = melt(stick((s * 0.086, 1.075, 0.000), (s * 0.128, 1.268, -0.020), 0.056, 0.014), tuft((s * 0.120, 1.20, -0.018), (s * 0.138, 1.302, -0.030), 0.022), k=0.02)
    flat = outer & Field(lambda p: np.abs(p[:, 2] + 0.006 + (p[:, 1] - 1.075) * 0.09) - 0.034)
    return flat.carve(stick((s * 0.090, 1.085, 0.052), (s * 0.126, 1.225, 0.026), 0.036, 0.012), 0.010)


def ear_paint(s):
    hollow = stick((s * 0.090, 1.085, 0.052), (s * 0.126, 1.225, 0.026), 0.036, 0.012)

    def f(b):
        c = coat(b)
        return mix(c, b.paint(b.flat('#e8a893'), (0, 1, 0), 0.006, 0.06, 0.7, 0.9, 51), step(-hollow(b.p), -0.009, 0.004))
    return f


TIP = rgb('#5b6b80')


def coat(b, pale=None, seed=50):
    """Shaggy grey fur, lighter where `pale` says so."""
    c = b.flat(FUR)
    tone = noise(b.p, 11, seed)
    c = mix(c, rgb(FUR_LOW), np.clip(tone * 1.6 - 0.75, 0, 1) * 0.75)
    c = mix(c, rgb(FUR_HIGH), np.clip(0.42 - tone, 0, 0.4) * 1.3)
    out = np.column_stack([b.x, b.y * 0 - 0.09, b.z + 0.02])
    flow = b.along(out + np.array([0, -0.10, 0]))
    s = strokes(b.p, flow, 0.0062, 0.075, seed + 1, 9)
    if pale is not None:
        # The boundary is torn along the strands.
        c = mix(c, rgb(CREAM), step(pale + s * 0.016, 0, 0.007))
    c = mix(c, rgb(FUR_LOW), np.clip(-s, 0, 1) * 0.42)
    c = mix(c, rgb('#dbe6ea'), np.clip(s - 0.25, 0, 1) * 0.42)
    return b.paint(c, flow, 0.004, 0.05, 0.45, 1.0, seed + 2, dark=(0.52, 0.52, 0.68))


def head_paint(b):
    # Cream over the muzzle, the cheeks and above the eyes.
    low = 0.952 - b.y + (b.z - 0.05) * 0.30 - np.abs(b.x) * 0.10
    pale = np.minimum(low, b.z - 0.035)
    spots = 0.030 - np.hypot(np.abs(b.x) - EX - 0.006, (b.y - EY - 0.030) * 1.2)
    pale = np.maximum(pale, np.where(b.z > 0.05, spots, -1))
    c = coat(b, pale)
    c = mix(c, rgb('#5d3a3c'), step(-jaw_out(b.p), -0.0085, 0.0025) * (b.z > 0.03))
    c = mix(c, rgb('#5d3a3c'), step(0.0012 - grin(b.p), 0, 0.0016))
    for s in (L, R):
        for x, y, z in ((0.040, 0.940, 0.262), (0.048, 0.950, 0.236), (0.046, 0.930, 0.232)):
            c = mix(c, rgb('#7a6a5c'), step(0.0042 - np.linalg.norm(b.p - vec(s * x, y, z), axis=1), 0, 0.0014) * 0.8)
        d = np.linalg.norm((b.p - vec(s * 0.102, 0.940, 0.110)) / vec(1, 1, 1.2), axis=1)
        c = mix(c, rgb('#ee9c86'), np.clip(1 - d / 0.040, 0, 1) * 0.55)
    return c


def jaw_paint(b):
    c = coat(b, b.y * 0 + 1)
    inside = step(-(0.893 - b.y), 0, 0.002) * step(0.036 - np.abs(b.x), 0, 0.002) * step(b.n[:, 1], 0.1, 0.1)
    return mix(c, rgb('#8c3a40'), inside * (b.z > 0.09))


tongue = egg((0, 0.899, 0.178), (0.026, 0.0085, 0.062), (4, 0, 0)).carve(stick((0, 0.910, 0.12), (0, 0.908, 0.24), 0.0035), 0.004)
fangs = join(*[stick((s * 0.034, 0.922, 0.256), (s * 0.035, 0.892, 0.262), 0.0085, 0.0022) for s in (L, R)])


def nose_paint(b):
    c = b.flat('#2b2430')
    c = mix(c, rgb('#8d8296'), step(b.n @ vec(-0.25, 0.86, 0.44), 0.90, 0.06) * 0.85)
    return mix(c, rgb('#120d14'), step(0.0075 - np.hypot(np.abs(b.x) - 0.016, b.y - 0.966), 0, 0.002) * (b.n[:, 2] > 0.3))


# ---- body ------------------------------------------------------------------
torso_solid = melt(
    egg((0, 0.500, 0.004), (0.152, 0.150, 0.142)),
    egg((0, 0.690, -0.004), (0.132, 0.150, 0.116)),
    stick((0, 0.760, -0.004), (0, 0.900, 0.004), 0.082, 0.080), k=0.07)
ruff = [tuft((x, 0.800 - abs(x) * 0.3, 0.088), (x * 1.35, 0.690 - abs(abs(x) - 0.03) * 0.8, 0.134), 0.038, (0, -0.006, 0.020)) for x in (-0.062, -0.022, 0.022, 0.062)]
sides = [tuft((s * 0.110, 0.640 - i * 0.06, z), (s * 0.158, 0.575 - i * 0.055, z - 0.012), 0.036, (s * 0.010, 0, 0)) for s in (L, R) for i, z in ((0, 0.030), (1, -0.040))]
torso = melt(torso_solid, *ruff, *sides, k=0.022).bump(fur) - half(1, 0.44)


def torso_paint(b):
    belly = 0.092 - np.hypot(b.x, (b.y - 0.665) * 0.55) + (b.z - 0.05) * 0.25
    return coat(b, np.where(b.z > 0.02, belly, -1))


SHOULDER, ELBOW, WRIST = (0.112, 0.745, 0.004), (0.205, 0.622, 0.026), (0.276, 0.498, 0.070)


def arm(s):
    def at(p, r): return (s * p[0], p[1], p[2], r)
    limb = tube([at((0.080, 0.765, 0.0), 0.052), at((0.150, 0.690, 0.012), 0.051), at(ELBOW, 0.043), at((0.242, 0.560, 0.048), 0.046), at(WRIST, 0.036)], 18)
    licks = [tuft((s * 0.205, 0.640, 0.0), (s * 0.262, 0.590, -0.048), 0.028), tuft((s * 0.235, 0.585, 0.020), (s * 0.300, 0.545, -0.012), 0.026), tuft((s * 0.262, 0.540, 0.040), (s * 0.322, 0.505, 0.020), 0.022),
             tuft((s * 0.130, 0.740, 0.0), (s * 0.198, 0.715, -0.010), 0.034)]
    return melt(limb, *licks, k=0.018).bump(fur)


FINGERS = [(-1.0, 0.0), (0.0, 0.006), (1.0, 0.0)]


def finger(s, i, long):
    a = (s * (0.291 + 0.014 * i), 0.448 + 0.006 * i, 0.092 - 0.010 * i)
    return a, (s * (0.301 + 0.020 * i), 0.404 - long + 0.008 * i, 0.104 - 0.014 * i)


def hand(s):
    palm = egg((s * 0.291, 0.462, 0.084), (0.036, 0.040, 0.030), (-26, 0, s * 30))
    thumb = stick((s * 0.272, 0.462, 0.104), (s * 0.266, 0.436, 0.130), 0.0150, 0.0125)
    return melt(palm, *[stick(*finger(s, i, l), 0.0165, 0.0135) for i, l in FINGERS], thumb, stick((s * 0.268, 0.510, 0.066), (s * 0.288, 0.470, 0.080), 0.030), k=0.012)


def claws(s):
    out = []
    for i, l in FINGERS:
        a, b = (np.array(q) for q in finger(s, i, l))
        d = (b - a) / np.linalg.norm(b - a)
        out.append(stick(b + d * 0.008 + (0, 0, 0.004), b + d * 0.021 + (0, 0, 0.007), 0.0075, 0.0026))
    return join(*out, stick((s * 0.265, 0.430, 0.138), (s * 0.264, 0.421, 0.148), 0.0070, 0.0026))


HIP, KNEE, ANKLE = (0.076, 0.420, 0.0), (0.084, 0.245, 0.022), (0.088, 0.085, -0.012)


def shank(s):
    limb = tube([(s * 0.084, 0.260, 0.018, 0.040), (s * 0.087, 0.160, 0.0, 0.034), (s * 0.088, 0.070, -0.012, 0.036)], 10)
    return melt(limb, tuft((s * 0.088, 0.150, -0.020), (s * 0.092, 0.095, -0.072), 0.026), tuft((s * 0.105, 0.130, 0.0), (s * 0.140, 0.075, -0.012), 0.022), k=0.018).bump(fur)


def paw(s):
    foot = melt(egg((s * 0.092, 0.040, 0.020), (0.056, 0.042, 0.080)), stick((s * 0.088, 0.090, -0.012), (s * 0.090, 0.045, 0.0), 0.040, 0.044), k=0.03)
    toes = [egg((s * (0.092 + 0.037 * i), 0.032, 0.092 - 0.012 * abs(i)), (0.0235, 0.029, 0.036), (0, s * i * 12, 0)) for i in (-1, 0, 1)]
    return melt(foot, *toes, k=0.010) - half(1, 0.002)


def toe_claws(s):
    return join(*[stick((s * (0.092 + 0.040 * i), 0.026, 0.120 - 0.014 * abs(i)), (s * (0.092 + 0.043 * i), 0.016, 0.137 - 0.014 * abs(i)), 0.0085, 0.0030) for i in (-1, 0, 1)])


tail_shape = melt(
    tube([(0, 0.430, -0.110, 0.036), (0.012, 0.372, -0.220, 0.062), (0.040, 0.372, -0.330, 0.086), (0.072, 0.460, -0.410, 0.082), (0.084, 0.580, -0.420, 0.050), (0.076, 0.672, -0.392, 0.008)], 26),
    *[tuft((x, y, z), (x + dx, y + dy, z + dz), 0.034) for x, y, z, dx, dy, dz in (
        (0.045, 0.330, -0.330, 0.004, -0.045, -0.085), (0.080, 0.420, -0.430, 0.010, 0.010, -0.085), (0.105, 0.500, -0.400, 0.060, 0.060, -0.020), (0.045, 0.540, -0.400, -0.052, 0.075, -0.010), (0.010, 0.380, -0.340, -0.075, 0.030, -0.045))],
    k=0.030).bump(fur)


def tail_paint(b):
    return coat(b, np.where(b.z < -0.25, b.y - 0.545 - (b.z + 0.40) * 0.4, -1))


# ---- clothes ----------------------------------------------------------------
def breeches_solid():
    seat = torso_solid.grow(0.014) & half(1, 0.560)
    legs = [tube([(s * 0.066, 0.440, 0.0, 0.088), (s * 0.080, 0.330, 0.012, 0.076), (s * 0.086, 0.215, 0.012, 0.062)], 12) for s in (L, R)]
    return melt(seat, *legs, k=0.035)


breeches_out = breeches_solid()
ragged = Field(lambda p: 0.186 + 0.010 * np.sign(np.sin(np.arctan2(p[:, 0] - np.sign(p[:, 0]) * 0.086, p[:, 2]) * 7)) * np.abs(np.sin(np.arctan2(p[:, 0] - np.sign(p[:, 0]) * 0.086, p[:, 2]) * 7)) ** 0.7 - p[:, 1])
waist = Field(lambda p: p[:, 1] - 0.545 - 0.010 * np.cos(np.arctan2(p[:, 0], p[:, 2]) * 2))
breeches = (breeches_out.shell(0.006) & ragged & waist)
band = breeches_out.grow(0.006) & Field(lambda p: np.abs(p[:, 1] - 0.535 - 0.010 * np.cos(np.arctan2(p[:, 0], p[:, 2]) * 2)) - 0.0135) - breeches_out.grow(-0.012)
STRAP = [(-0.070, 0.540, 0.150, 0.0155), (-0.030, 0.630, 0.150, 0.0150), (0.030, 0.730, 0.134, 0.0150), (0.085, 0.812, 0.070, 0.0150), (0.095, 0.820, -0.010, 0.0150), (0.060, 0.740, -0.108, 0.0150), (0.010, 0.640, -0.138, 0.0150), (-0.040, 0.545, -0.140, 0.0155)]
strap = (tube(STRAP, 40) & torso_solid.grow(0.017)) - torso_solid.grow(0.002)
button = melt(*[egg((-0.068, 0.538, 0.164), (0.017, 0.017, 0.008))], k=0.01).carve(ball((-0.068, 0.538, 0.176), 0.007), 0.004)


def cloth_paint(b):
    c = b.flat(CLOTH)
    thread = np.cos(b.x * 420) * np.cos(b.y * 420)
    c = mix(c, rgb('#a27c50'), np.clip(thread, 0, 1) * 0.30)
    c = mix(c, rgb('#5f432b'), step(0.0030 - np.abs(b.x), 0, 0.0014) * (b.y > 0.36) * 0.7)
    # A sewn-on patch on one knee.
    for x, y, w, h, front, colour in ((0.092, 0.292, 0.032, 0.030, 1, '#4f8a6a'), (-0.060, 0.450, 0.034, 0.028, -1, '#c4573f')):
        u, v = b.x - x + (b.y - y) * 0.12, b.y - y - (b.x - x) * 0.10
        k = np.maximum(np.abs(u) - w, np.abs(v) - h)
        on = (b.z * front > 0)
        c = mix(c, rgb(colour), step(-k, 0, 0.0015) * on)
        c = mix(c, rgb('#f3dfb4'), step(0.0016 - np.abs(k + 0.0065), 0, 0.0008) * step(np.cos((u + v) * 520), 0.0, 0.3) * on)
    return b.paint(c, (0, 1, 0), 0.006, 0.05, 0.55, 1.0, seed=60)


wrap_ = ring((0, 0.842, 0.010), 0.112, 0.036, turn=(10, 0, 0), squash=(1, 0.92))


def knit(p):
    a = np.arctan2(p[:, 0], p[:, 2])
    return 0.0030 * np.cos(a * 34 + np.cos(p[:, 1] * 230) * 0.9)


def flag(p):
    return 0.0024 * np.cos(p[:, 1] * 300)


scarf = wrap_.bump(knit)
ends = melt(ball((-0.070, 0.822, 0.120), 0.034),
            tube([(-0.070, 0.815, 0.130, 0.024), (-0.088, 0.740, 0.156, 0.033), (-0.100, 0.650, 0.160, 0.036), (-0.104, 0.590, 0.158, 0.034)], 14, ((0, 0, 1), 0.38)),
            tube([(-0.066, 0.815, 0.126, 0.022), (-0.040, 0.750, 0.160, 0.030), (-0.034, 0.690, 0.168, 0.030)], 12, ((0, 0, 1), 0.38)), k=0.010).move(0, 0, 0.008).bump(flag)
fringe = join(*[stick((x, y, z), (x * 1.02, y - 0.030, z + 0.004), 0.0052, 0.0042).move(0, 0, 0.008) for x, y, z in
                [(-0.104 + d, 0.566, 0.158) for d in (-0.026, -0.013, 0.0, 0.013, 0.026)] + [(-0.034 + d, 0.670, 0.168) for d in (-0.021, -0.007, 0.007, 0.021)]])


def scarf_paint(b):
    a = np.arctan2(b.x, b.z)
    ring_ = b.y > 0.800
    k = np.where(ring_, np.cos(a * 7), np.cos(b.y * 95))
    c = mix(b.flat(SCARF), rgb('#c94f34'), step(k, 0.45, 0.12))
    return b.paint(c, (0, 1, 0), 0.0045, 0.02, 0.6, 1.0, seed=65)


# ---- skeleton --------------------------------------------------------------
BONES = [
    ('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.440, 0)), ('spine', 'hips', (0, 0.550, 0)), ('chest', 'spine', (0, 0.660, 0)), ('head', 'chest', (0, 0.862, 0.0)),
    *pair('arm', 'chest', SHOULDER), *pair('fore', 'arm', ELBOW), *pair('hand', 'fore', WRIST),
    *pair('leg', 'hips', HIP), *pair('shin', 'leg', KNEE), *pair('foot', 'shin', ANKLE),
    *pair('eye', 'head', (EX, EY, 0.150)), *pair('lid', 'head', (EX, EY, 0.150)), *pair('brow', 'head', (EX, EY + 0.05, 0.140)),
    *pair('ear', 'head', (0.090, 1.090, 0.0)),
    ('jaw', 'head', (0, 0.905, 0.075)),
    ('tail', 'hips', (0, 0.425, -0.120)), ('tip', 'tail', (0.040, 0.375, -0.320)), ('scarf', 'chest', (-0.066, 0.815, 0.128)),
]


def w_torso(p):
    y = p[:, 1]
    h = smooth(y, 0.820, 0.910)
    c = smooth(y, 0.600, 0.700) * (1 - h)
    s = smooth(y, 0.500, 0.590) * (1 - h - c)
    return {'head': h, 'chest': c, 'spine': s, 'hips': 1 - h - c - s}


def w_head(p):
    k = smooth(p[:, 1] - np.minimum(p[:, 2], 0) * 0.3, 0.830, 0.915)
    return {'head': k, 'chest': 1 - k}


def w_breeches(p):
    y = p[:, 1]
    s = smooth(y, 0.500, 0.590)
    low = smooth(-y, -0.440, -0.330)
    knee = smooth(-y, -0.285, -0.205)
    r = smooth(p[:, 0], -0.030, 0.030)
    leg = (1 - s) * low
    return {'spine': s, 'hips': (1 - s) * (1 - low), 'leg_l': leg * r * (1 - knee), 'leg_r': leg * (1 - r) * (1 - knee), 'shin_l': leg * r * knee, 'shin_r': leg * (1 - r) * knee}


def w_arm(s):
    return arm_weights(s, (SHOULDER, ELBOW, WRIST))


def w_shank(s):
    k = 'l' if s > 0 else 'r'

    def f(p):
        end = smooth(-p[:, 1], -0.120, -0.070)
        return {f'shin_{k}': 1 - end, f'foot_{k}': end}
    return f


def w_tail(p):
    a, t = smooth(-p[:, 2], 0.085, 0.150), smooth(-p[:, 2] + (p[:, 1] - 0.40) * 0.5, 0.270, 0.400)
    return {'hips': 1 - a, 'tail': a * (1 - t), 'tip': a * t}


def model():
    from wolf_moves import clips
    parts = [
        Part('head', head, (-0.23, 0.76, -0.21), (0.23, 1.20, 0.35), 0.0052, 6200, head_paint, w_head, detail=1.25),
        Part('jaw', jaw, (-0.07, 0.82, 0.02), (0.07, 0.95, 0.28), 0.0036, 1000, jaw_paint, 'jaw'),
        Part('tongue', tongue, (-0.04, 0.88, 0.10), (0.04, 0.92, 0.25), 0.0026, 260, lambda b: b.paint(b.flat('#e8746e'), (0, 0, 1), 0.006, 0.03, 0.3, 0.6), 'jaw', shades=False),
        Part('fangs', fangs, (-0.05, 0.88, 0.24), (0.05, 0.94, 0.28), 0.0018, 120, ink('#fff8e8'), 'head', shades=False),
        Part('nose', nose, (-0.05, 0.93, 0.28), (0.05, 1.01, 0.35), 0.0026, 360, nose_paint, 'head', detail=1.3),
        Part('torso', torso, (-0.22, 0.42, -0.17), (0.22, 0.93, 0.21), 0.0056, 4200, torso_paint, w_torso),
        Part('breeches', breeches, (-0.19, 0.16, -0.17), (0.19, 0.57, 0.18), 0.0042, 3400, cloth_paint, w_breeches),
        Part('band', band, (-0.19, 0.49, -0.17), (0.19, 0.57, 0.18), 0.0040, 700, lambda b: b.paint(b.flat('#5f432b'), (1, 0, 0), 0.005, 0.04, 0.5, 0.9), w_breeches, detail=0.7),
        Part('strap', strap, (-0.12, 0.51, -0.18), (0.14, 0.85, 0.19), 0.0040, 900, lambda b: b.paint(b.flat('#5f432b'), (0, 1, 0), 0.005, 0.04, 0.5, 0.9), w_torso, detail=0.7),
        Part('button', button, (-0.10, 0.51, 0.14), (-0.04, 0.57, 0.18), 0.0022, 160, lambda b: b.paint(b.flat('#e9c46a'), (1, 0, 0), 0.004, 0.02, 0.4, 0.9), w_breeches),
        Part('tail', tail_shape, (-0.12, 0.24, -0.56), (0.21, 0.70, -0.06), 0.0056, 2600, tail_paint, w_tail),
        Part('scarf', scarf, (-0.16, 0.77, -0.15), (0.16, 0.91, 0.17), 0.0036, 2200, scarf_paint, lambda p: {'chest': 1 - smooth(p[:, 1], 0.83, 0.90) * 0.6, 'head': smooth(p[:, 1], 0.83, 0.90) * 0.6}),
        Part('ends', ends, (-0.15, 0.54, 0.08), (0.01, 0.87, 0.21), 0.0034, 1400, scarf_paint, 'scarf'),
        Part('fringe', fringe, (-0.15, 0.52, 0.14), (0.01, 0.69, 0.20), 0.0022, 360, ink('#f0c25a'), 'scarf', detail=0.5),
    ]
    for s in (L, R):
        parts += [
            side_part('eye', eye, s, (EX - 0.04, EY - 0.045, 0.06), (EX + 0.04, EY + 0.045, 0.20), 0.0016, 320, eye_paint(s), 'eye', detail=2.6, shades=False),
            side_part('lid', lid, s, (EX - 0.04, EY - 0.02, 0.06), (EX + 0.04, EY + 0.03, 0.20), 0.0013, 160, ink('#2f3648'), 'lid', shades=False),
            side_part('brow', brow, s, (EX - 0.05, EY + 0.02, 0.03), (EX + 0.05, EY + 0.08, 0.20), 0.0018, 260, ink('#3d4a60'), 'brow', shades=False),
            side_part('ear', ear, s, (0.02, 1.02, -0.07), (0.18, 1.32, 0.05), 0.0044, 900, ear_paint(s), 'ear'),
            side_part('arm', arm, s, (0.02, 0.44, -0.07), (0.35, 0.83, 0.13), 0.0052, 1700, lambda b: coat(b, seed=54), w_arm),
            side_part('hand', hand, s, (0.21, 0.36, 0.02), (0.36, 0.55, 0.16), 0.0036, 1200, lambda b: coat(b, seed=55), w_arm),
            side_part('claws', claws, s, (0.23, 0.35, 0.07), (0.36, 0.45, 0.17), 0.0020, 200, ink('#3a3340'), 'hand', shades=False),
            side_part('shank', shank, s, (0.02, 0.02, -0.09), (0.16, 0.31, 0.07), 0.0046, 700, lambda b: coat(b, seed=56), w_shank),
            side_part('paw', paw, s, (0.01, -0.004, -0.07), (0.18, 0.14, 0.14), 0.0040, 1200, lambda b: coat(b, 0.034 - b.y + (b.z - 0.06) * 0.5, seed=57), w_shank),
            side_part('toe', toe_claws, s, (0.02, 0.0, 0.08), (0.17, 0.04, 0.15), 0.0022, 160, ink('#3a3340'), 'foot', shades=False),
        ]
    return Model('wolf', parts, BONES, clips(BONES), texture=1536, ground=0.0)
