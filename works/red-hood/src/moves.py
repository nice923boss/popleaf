"""Pose shorthand shared by the characters. Angles in degrees.

arm(side, swing, lift, twist): swing brings the arm forwards, lift raises it sideways.
leg(side, thigh, knee, foot): thigh forwards, knee bent, foot flat again when it is knee - thigh.
"""


def merge(*poses):
    out = {}
    for p in poses:
        out |= p
    return out


def arm(side, swing=0, lift=0, twist=0, elbow=0, bend=0, turn=0):
    """elbow bends the forearm upwards, bend brings it to the front."""
    s = 1 if side == 'l' else -1
    return {f'arm_{side}.rx': -swing, f'arm_{side}.rz': s * lift, f'arm_{side}.ry': -s * twist,
            f'fore_{side}.rz': s * elbow, f'fore_{side}.ry': -s * bend, f'fore_{side}.rx': -turn}


def leg(side, thigh=0, knee=0, foot=None):
    return {f'leg_{side}.rx': -thigh, f'shin_{side}.rx': knee, f'foot_{side}.rx': (thigh - knee) if foot is None else -foot}


def eyes(open_=1.0, wide=1.0):
    shut = 1.0 if open_ < 0.3 else 0.0
    return {'eye_l.sx': wide, 'eye_r.sx': wide, 'eye_l.sy': max(open_, 0.04) * wide, 'eye_r.sy': max(open_, 0.04) * wide,
            'eye_l.s': 1 - shut, 'eye_r.s': 1 - shut, 'lid_l.s': shut, 'lid_r.s': shut}


def mouth(open_=0.0, wide=1.0):
    return {'mouth.sx': wide, 'mouth.sy': max(open_, 0.02), 'mouth.s': 0.0 if open_ < 0.05 else 1.0, 'smile.s': 1.0 if open_ < 0.05 else 0.0}


FACE = merge(eyes(), mouth(), {'brow_l.ty': 0, 'brow_r.ty': 0})


def brows(up=0.0, sad=0.0):
    return {'brow_l.ty': up, 'brow_r.ty': up, 'brow_l.rz': -sad, 'brow_r.rz': sad}


def blink(*frames):
    """Two frames shut, with the face held on either side."""
    out = {}
    for f in frames:
        for d, k in ((-2, 1.0), (-1, 0.35), (0, 0.0), (1, 0.0), (2, 0.35), (4, 1.0)):
            out[f + d] = eyes(k)
    return out


def layer(*tracks):
    """Lays several {frame: pose} lines over each other."""
    out = {}
    for t in tracks:
        for f, p in t.items():
            out[f] = out.get(f, {}) | p
    return out


def stride(count, reach, lift, fall, legs=0.2, carry=()):
    """A walk in place: poses for one whole cycle of `count` frames."""
    q = count / 4
    import math
    drop = -legs * (1 - math.cos(math.radians(reach)))

    def side(a, b, back):
        front = merge(leg(a, reach, 6, 12), leg(b, -reach * 0.9, 16, -20))
        up = merge(leg(a, 4, 8, 0), leg(b, reach * 0.35, lift, -8))
        t = 1 if a == 'l' else -1
        return ({back: front | {'hips.ty': drop, 'hips.rz': 0, 'hips.ry': -7 * t, 'chest.ry': 11 * t, 'spine.rx': fall, 'head.ry': -5 * t}},
                {back + q: up | {'hips.ty': 0.004, 'hips.rz': 2.5 * t, 'hips.ry': 0, 'chest.ry': 0, 'spine.rx': fall - 1, 'head.ry': 0}})
    return layer(*side('l', 'r', 0), *side('r', 'l', 2 * q))
