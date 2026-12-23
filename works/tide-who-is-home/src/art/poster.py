"""The poster (400 x 560 mm) and the painted sky behind the stage. python poster.py <scale> <out.png> [sky]"""
import sys
import numpy as np
from wc import Paper, spline

FONT = 'C:/Windows/Fonts/NotoSerifTC-VF.ttf'
SANS = 'C:/Windows/Fonts/NotoSansTC-VF.ttf'
MUD, MUD2, DARK, INK = '#a98b78', '#8c86a0', '#5d4a4d', '#4a3b3f'


def sky(p, horizon, w, top=0):
    p.wash([(-20, top - 20), (w + 20, top - 20), (w + 20, horizon * .72), (-20, horizon * .8)], '#7cc4d6', .75, rim=0, vary=.8, fade=(1.1, .1), soft=6, wobble=9, second='#9cc3e6')
    p.wash([(-20, horizon * .45), (w + 20, horizon * .4), (w + 20, horizon + 6), (-20, horizon + 6)], '#f9c9a2', .6, rim=0, vary=.6, fade=(.0, 1.1), soft=6, wobble=9, second='#f7d9a0')


def cloud(p, x, y, k=1.):
    bits = [p.blob(x + dx * k, y + dy * k, r * k, r * k * .72, .08) for dx, dy, r in ((-62, 8, 34), (-24, -10, 46), (26, -4, 40), (66, 10, 28))] + [p.blob(x, y + 14 * k, 92 * k, 22 * k, .05)]
    p.gouache(bits, '#fffaf0', .93, 3)
    p.wash([p.blob(x + dx * k, y + 24 * k, 36 * k, 8 * k, .1) for dx in (-44, 4, 48)], '#a9b7d6', .32, wobble=4, rim=.1)


def hills(p, horizon, w):
    r = p.rng
    for base, col, al, amp in ((-46, '#8db3c9', .7, 24), (-24, '#7fa99a', .75, 15)):
        xs = np.linspace(-30, w + 30, 11)
        top = spline(np.column_stack([xs, horizon + base + r.normal(0, amp, 11)]))
        p.wash(np.vstack([top, [(w + 30, horizon + 3), (-30, horizon + 3)]]), col, al, lift=.6, wobble=2)


def mangrove(p, x, y, k=1., flip=1):
    """A round-headed tree on stilts."""
    r = p.rng
    for dx in (-46, -28, -9, 12, 30, 50):
        p.line([(x + dx * .12 * k * flip, y - 92 * k), (x + dx * .75 * k * flip, y - 52 * k), (x + dx * k * flip, y + r.uniform(-2, 7) * k)], '#6d4c44', 7 * k, .95)
    p.line([(x, y - 84 * k), (x + 6 * k * flip, y - 140 * k), (x - 4 * k * flip, y - 190 * k)], '#6d4c44', 13 * k, .95)
    crown = [(-62, -170, 44), (-24, -212, 52), (30, -206, 50), (66, -166, 42), (4, -160, 58)]
    p.wash([p.blob(x + a * k, y + b * k, c * k, c * .82 * k, .1) for a, b, c in crown], '#4f9a6b', .95, lift=.95, wobble=4, second='#2f7d74', rim=.9)
    p.wash([p.blob(x + (a + 10) * k, y + (b + 16) * k, c * .7 * k, c * .45 * k, .12) for a, b, c in crown], '#2d6b63', .55, wobble=4)
    for _ in range(int(34)):
        a, b, c = crown[r.integers(5)]
        q = r.uniform(0, 2 * np.pi)
        cx, cy = x + (a + np.cos(q) * c * .8) * k, y + (b + np.sin(q) * c * .62) * k
        t = r.uniform(0, 180)
        p.wash(p.blob(cx, cy, 9 * k, 4 * k, .05, 8, t), r.choice(['#b8d46a', '#1f5c50', '#e3d56b', '#2f7d5a']), .85, lift=.55, wobble=.7)


def hole(p, x, y, k=1., eyes=None, balls=True):
    """A burrow with a rim of mud. Whoever lives there shows nothing but a pair of eyes."""
    r = p.rng
    p.wash(p.blob(x, y + 4 * k, 62 * k, 25 * k, .06), MUD, .9, lift=.75, second='#c39a72', rim=1.)
    p.wash(p.blob(x, y + 13 * k, 56 * k, 15 * k, .08), '#6f5a68', .4, wobble=3)
    p.wash(p.blob(x, y - 1 * k, 36 * k, 14 * k, .05), '#3a2a32', 1.15, lift=.4, rim=.6, vary=.15)
    if eyes:
        g, look = eyes
        for d in (-1, 1):
            ex, ey = x + d * g * k, y - 11 * k
            p.gouache(p.blob(ex, ey, 9.5 * k, 10.5 * k, .02), '#fffdf4', 1, .5)
            p.line(np.vstack([p.blob(ex, ey, 9.5 * k, 10.5 * k, .02)]), INK, 1.6 * k, .85, curve=False)
            p.gouache(p.blob(ex + look * 3 * k, ey + 1.5 * k, 5.2 * k, 6 * k, .02), '#2b1f27', 1, .4)
            p.gouache(p.blob(ex + (look * 3 - 1.8) * k, ey - 1.4 * k, 1.7 * k, 1.8 * k, .02), '#ffffff', 1, .2)
        # The near rim hides the rest.
        p.wash(p.blob(x, y + 11 * k, 38 * k, 8 * k, .06), MUD, .95, lift=1, second='#c39a72', rim=.8)
    if balls:
        for i in range(int(r.integers(7, 12))):
            a = r.uniform(.1, np.pi - .1)
            d = r.uniform(1.15, 1.75)
            bx, by = x + np.cos(a) * 58 * k * d, y + 6 * k + np.sin(a) * 25 * k * d
            p.wash(p.blob(bx, by, 5.2 * k, 4.4 * k, .06), '#7d6257', 1, lift=.8, wobble=.7, rim=1)


def reeds(p, x, y, n, height, lean=0., cols=('#4f8f5a', '#8fb14f', '#2f6f5c', '#c5a94b')):
    r = p.rng
    for i in range(n):
        bx = x + r.normal(0, 34)
        h = height * r.uniform(.6, 1.1)
        l = lean + r.normal(0, 38)
        tip = (bx + l, y - h)
        p.line([(bx, y), (bx + l * .25, y - h * .5), tip], r.choice(cols), r.uniform(5, 10), .96)
        if r.random() < .38:
            for j in range(9):
                t = j / 9
                p.wash(p.blob(tip[0] + l * .06 * t + r.normal(0, 4), tip[1] - 8 + t * 46, 8, 4.4, .1, 8, r.uniform(30, 80)), r.choice(['#c98a4b', '#a5643f', '#e0b06a']), .85, lift=.6, wobble=.8)


def snail(p, x, y, k=1., col='#c96f4a', turn=1):
    p.wash(spline([(x - 26 * k * turn, y + 8 * k), (x, y + 2 * k), (x + 34 * k * turn, y + 4 * k), (x + 38 * k * turn, y + 9 * k), (x, y + 12 * k)], True), '#8f7a86', 1, lift=.9, wobble=1)
    cone = [(x - 34 * k * turn, y - 16 * k), (x - 6 * k * turn, y - 20 * k), (x + 18 * k * turn, y - 8 * k), (x + 16 * k * turn, y + 6 * k), (x - 8 * k * turn, y + 6 * k)]
    p.wash(spline(cone, True), col, 1, lift=.95, wobble=1, second='#e2a45c', rim=1)
    for t in (.2, .42, .66, .86):
        cx = x + (-30 + 46 * t) * k * turn
        p.line([(cx + 3 * k * turn, y - (16 - 6 * t) * k), (cx + 6 * k * turn, y - 6 * k), (cx, y + 4 * k)], INK, 1.7 * k, .8)


def shell(p, x, y, k=1., col='#f0b9a0', turn=0):
    a = np.radians(np.linspace(200, 340, 9) + turn)
    fan = np.column_stack([x + np.cos(a) * 24 * k, y + np.sin(a) * 24 * k])
    c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    foot = np.array([[x + 5 * k * c, y + 5 * k * s], [x - 5 * k * c, y - 5 * k * s]])
    p.wash(np.vstack([fan, foot]), col, .95, lift=.95, wobble=1, rim=1.2)
    for q in fan[1:-1]:
        p.line([(x, y), tuple(q)], '#a5614f', 1.4 * k, .7)


def egret(p, x, y, k=1.):
    P = lambda *a: [(x + i * k, y + j * k) for i, j in a]
    p.line(P((2, 0), (0, -34), (-3, -66)), '#3c3236', 3.2 * k, .95)
    p.line(P((14, 0), (17, -30), (10, -66)), '#3c3236', 3.2 * k, .95)
    p.gouache(spline(P((-52, -72), (-20, -98), (16, -102), (30, -84), (12, -62), (-20, -60)), True), '#fffdf6', 1, 1.2)
    p.gouache(np.array(P((14, -96), (34, -118), (20, -138), (24, -160), (36, -158), (32, -140), (46, -118), (30, -84))), '#fffdf6', 1, 1.8)
    p.gouache(p.blob(x + 34 * k, y - 162 * k, 12 * k, 9 * k, .03), '#fffdf6', 1, 1)
    p.wash(np.array(P((44, -165), (80, -156), (43, -157))), '#e8a33a', 1.1, lift=1, wobble=.5)
    p.gouache(p.blob(x + 38 * k, y - 164 * k, 2.1 * k), '#2b1f27', 1, .2)
    p.wash(spline(P((-54, -72), (-18, -84), (14, -78), (4, -64), (-24, -61)), True), '#93a9cc', .55, wobble=2)
    for a in (P((-50, -72), (-20, -98), (16, -102), (34, -119), (21, -138), (25, -160)), P((30, -84), (46, -118), (33, -140), (40, -154)), P((-52, -71), (-20, -60), (12, -62), (30, -84)), P((-44, -74), (-20, -80), (4, -76))):
        p.line(a, INK, 1.7 * k, .8)


def boardwalk(p):
    """Comes in from the lower right and bends away to the horizon."""
    left = spline([(640, 1420), (700, 1180), (820, 960), (800, 760), (690, 640), (640, 560), (640, 500)], n=10)
    right = spline([(960, 1420), (960, 1190), (985, 960), (905, 750), (745, 632), (672, 556), (660, 500)], n=10)
    p.wash(np.vstack([left + (10, 26), (right + (16, 30))[::-1]]), '#4d4257', .5, wobble=4)
    p.wash(np.vstack([left, right[::-1]]), '#c99a62', .95, lift=.97, wobble=1.4, second='#b98457')
    y = 1400.
    while y > 505:
        i, j = np.argmin(abs(left[:, 1] - y)), np.argmin(abs(right[:, 1] - y))
        wide = np.interp(y, [500, 1400], [.5, 3.4])
        p.line([tuple(left[i]), tuple(right[j])], '#6d4636', wide, .75)
        y -= np.interp(y, [500, 1400], [4, 40])
    for edge, sign in ((right, 1), (left, -1)):
        hs = np.interp(edge[:, 1], [500, 1400], [16, 150])
        rail = edge - np.column_stack([hs * 0, hs])
        mid = edge - np.column_stack([hs * 0, hs * .5])
        order = range(0, len(edge), 4)
        for i in order:
            p.line([tuple(edge[i] + (0, 3)), tuple(rail[i])], '#8a5a3e', np.interp(edge[i, 1], [500, 1400], [2, 15]), 1, False)
        for r_, w0 in ((rail, 12), (mid, 7)):
            for a in range(0, len(r_) - 6, 5):
                p.line(r_[a:a + 7], '#a8703f', np.interp(r_[a + 3, 1], [480, 1300], [2, w0]), 1, False, False)
        p.line(rail, '#5d3a30', 1.6, .6, False, False)


def mudflat(p, horizon, w, h):
    r = p.rng
    p.wash([(-20, horizon - 2), (w + 20, horizon - 2), (w + 20, horizon + 46), (-20, horizon + 40)], '#4c9fb3', .9, wobble=2, second='#6fb9bd', rim=.2)
    top = spline(np.column_stack([np.linspace(-30, w + 30, 9), horizon + 30 + r.normal(0, 7, 9)]))
    p.wash(np.vstack([top, [(w + 30, h + 30), (-30, h + 30)]]), '#c2a083', .95, lift=.95, vary=.5, second='#a8939f', wobble=3, gran=.12)
    p.wash(np.vstack([top + (0, 260), [(w + 30, h + 30), (-30, h + 30)]]), '#97776c', .55, vary=.7, second='#7d7492', wobble=12, soft=8, gran=.14, rim=0, fade=(.2, 1.1))


def creek(p, line, colour='#6db7c4'):
    """line: [(x, y, half width)]"""
    q = spline(line, n=16)
    a, b = q[:, :2] - np.column_stack([q[:, 2], q[:, 2] * 0]), q[:, :2] + np.column_stack([q[:, 2], q[:, 2] * 0])
    p.wash(np.vstack([a - (9, -5), (b + (11, 7))[::-1]]), '#6c5561', .75, wobble=4, rim=.9)
    p.wash(np.vstack([a, b[::-1]]), colour, .95, lift=.95, wobble=3, second='#a9d3cf', rim=.9)
    for i in range(6, len(q) - 4, 7):
        x, y, k = q[i]
        d = p.rng.uniform(-.4, .3) * k
        p.line([(x + d - k * .35, y), (x + d, y - 2), (x + d + k * .35, y + 1)], '#fdfbf0', max(1., k * .05), .85)


def tracks(p, pts, gap=17, size=3.2):
    q = spline(pts, n=30)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
    for i, t in enumerate(np.arange(0, d[-1], gap)):
        x, y = np.interp(t, d, q[:, 0]), np.interp(t, d, q[:, 1])
        for s in (-1, 1):
            p.wash(p.blob(x + s * 8 + (i % 2) * 3, y + s * 2, size * 1.3, size * .7, .1), '#5f4a55', .8, wobble=.7)


def poster(scale):
    p = Paper(1000, 1400, scale, seed=3)
    r = p.rng
    sky(p, 470, 1000)
    # A pale sun with a ring of short strokes.
    p.gouache(p.blob(842, 262, 46, 46, .03), '#fff3cf', .9, 2)
    p.wash(p.blob(842, 262, 42, 42, .03), '#f6b04a', .9, wobble=2, second='#f7cf62', rim=.8)
    for a in np.radians(np.arange(0, 360, 24)):
        p.line([(842 + np.cos(a) * 58, 262 + np.sin(a) * 58), (842 + np.cos(a) * 78, 262 + np.sin(a) * 78)], '#f0a43c', 5, .85)
    cloud(p, 150, 300, 1.05)
    cloud(p, 560, 330, .8)
    cloud(p, 955, 372, .7)
    hills(p, 470, 1000)
    mudflat(p, 470, 1000, 1400)
    # Birds far away.
    for x, y, k in ((330, 352, 1), (378, 330, .8), (424, 362, .7), (700, 402, .6)):
        p.line([(x - 22 * k, y - 8 * k), (x - 10 * k, y - 13 * k), (x, y), (x + 11 * k, y - 14 * k), (x + 24 * k, y - 7 * k)], INK, 3.4 * k, .9)

    creek(p, [(-40, 690, 20), (30, 690, 17), (110, 712, 13), (190, 752, 12), (240, 800, 14)])
    creek(p, [(430, 508, 16), (505, 560, 24), (420, 640, 34), (250, 720, 46), (230, 830, 62), (420, 930, 74), (500, 1050, 84), (330, 1200, 96), (210, 1420, 130)])
    # Wet patches, ripple marks and trails keep every corner busy.
    for _ in range(46):
        x, y = r.uniform(0, 1000), r.uniform(560, 1390)
        k = np.interp(y, [560, 1390], [.4, 1.5])
        p.line([(x - 26 * k, y), (x - 8 * k, y - 5 * k), (x + 10 * k, y + 1 * k), (x + 28 * k, y - 4 * k)], r.choice(['#6f5866', '#8a6d62', '#e9d3b4']), 3 * k, .5)
    for _ in range(16):
        y = r.uniform(590, 1380)
        k = np.interp(y, [560, 1390], [.5, 1.6])
        p.wash(p.blob(r.uniform(0, 1000), y, 34 * k, 9 * k, .2), '#7ea39a', .5, second='#a9b36a', wobble=3)

    mangrove(p, 88, 610, .92)
    mangrove(p, 262, 562, .5, -1)
    mangrove(p, 902, 566, .52)
    boardwalk(p)

    hole(p, 356, 706 - 60, .5, None)
    hole(p, 560, 726, .62, (12, 1))
    hole(p, 92, 812, .72, None)
    hole(p, 596, 868, .84, (11, -1))
    hole(p, 146, 960, .98, (13, 1))
    hole(p, 660 - 40, 1092, .9, None)
    hole(p, 548, 1246, 1.35, (13, -1))
    hole(p, 118, 1130, .9, None)
    tracks(p, [(200, 985), (262, 1010), (300, 1080), (240, 1130), (170, 1140)])
    tracks(p, [(560, 900), (520, 830), (560, 760)], 13, 2.4)
    tracks(p, [(470, 1290), (420, 1350), (440, 1410)], 20, 4)
    for x, y, n, tall, lean in ((26, 722, 6, 90, 8), (978, 724, 7, 120, -8)):
        reeds(p, x, y, n, tall, lean)
        p.wash(p.blob(x, y + 8, 74, 13, .12), '#8d7164', .9, lift=.95, second='#a98b78')
    egret(p, 372, 838, 1.0)
    snail(p, 236, 1216 - 170, 1.05)
    snail(p, 706, 1330, .9, '#6f8fa8', -1)
    snail(p, 446, 770, .6, '#b8803f')
    shell(p, 640, 1386, 1.15, '#f0b9a0', 14)
    shell(p, 300, 1010 - 60, .7, '#f4e3c4', -20)
    shell(p, 38, 1030, 1.0, '#e9a0a0', 25)
    shell(p, 700, 1190 - 60, .7, '#f6dcae', -12)
    # Reeds frame the bottom corners.
    reeds(p, 20, 1425, 15, 300, 24)
    reeds(p, 968, 1425, 15, 330, -26)
    p.spatter((0, 540, 1000, 1400), '#5f4a55', 150, (1, 5), .6)
    p.spatter((0, 0, 1000, 460), '#6fb6cc', 40, (1, 5), .4)

    p.text('退潮了，誰在家？', (500, 118), 116, FONT, '#2c5a72', weight=900, alpha=1.05, second='#7a3f5a', halo='#fdf8ea', space=-6)
    p.text('掃一掃這張圖，聽泥灘說故事', (500, 212), 38, FONT, '#5a3d3f', weight=700, wash=False, halo='#fdf8ea')
    return p


def backdrop(scale):
    """1000 x 760: what hangs behind the stage. The horizon is at 470."""
    p = Paper(1200, 760, scale, seed=9)
    sky(p, 500, 1200)
    cloud(p, 230, 190, 1.4)
    cloud(p, 640, 120, 1.0)
    cloud(p, 960, 250, 1.3)
    cloud(p, 480, 330, .7)
    hills(p, 500, 1200)
    for x, y, k in ((430, 232, 1.2), (490, 206, .9), (548, 240, .8), (820, 170, .8)):
        p.line([(x - 22 * k, y - 8 * k), (x - 10 * k, y - 13 * k), (x, y), (x + 11 * k, y - 14 * k), (x + 24 * k, y - 7 * k)], INK, 3.4 * k, .9)
    p.wash([(-20, 498), (1220, 498), (1220, 790), (-20, 790)], '#4c9fb3', .9, wobble=2, second='#7cc3c0', rim=.2)
    for _ in range(70):
        y = p.rng.uniform(510, 750)
        k = np.interp(y, [500, 750], [.4, 1.8])
        x = p.rng.uniform(0, 1200)
        p.line([(x - 30 * k, y), (x, y - 3 * k), (x + 32 * k, y + 1)], p.rng.choice(['#fdfbf0', '#2f7f98', '#d9efe6']), 3 * k, .6)
    mangrove(p, 150, 560, .9)
    mangrove(p, 330, 530, .5, -1)
    mangrove(p, 1060, 556, .85)
    mangrove(p, 880, 526, .45, -1)
    return p


if __name__ == '__main__':
    k, out = float(sys.argv[1]), sys.argv[2]
    (backdrop if 'sky' in sys.argv else poster)(k).save(out)
