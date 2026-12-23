"""What the wolf can do. He slouches unless he is happy."""
from moves import arm, blink, brows, eyes, layer, leg, merge, stride
from rig import Rig

DROOP = merge(arm('l', 10, -30, 0, 4, 16), arm('r', 10, -30, 0, 4, 16))
STAND = merge(DROOP, leg('l', 10, 18), leg('r', 10, 18), {
    'hips.ty': -0.006, 'hips.tx': 0, 'hips.tz': 0, 'hips.rx': 0, 'hips.ry': 0, 'hips.rz': 0, 'spine.rx': 9, 'spine.ry': 0, 'spine.rz': 0, 'chest.rx': 9, 'chest.ry': 0, 'chest.rz': 0,
    'head.rx': -13, 'head.ry': 0, 'head.rz': 0, 'head.ty': 0, 'jaw.rx': 0, 'ear_l.rx': 0, 'ear_r.rx': 0, 'ear_l.rz': 0, 'ear_r.rz': 0, 'hand_l.rx': 0, 'hand_r.rx': 0, 'hand_l.rz': 0, 'hand_r.rz': 0}, eyes(), brows())
#: Ears back and to the side.
SAD = merge({'ear_l.rz': -34, 'ear_r.rz': 34, 'ear_l.rx': -22, 'ear_r.rx': -22}, brows(0.004, 16))
DANGLES = [('tail', (0.02, -0.04, -0.20), 60, 7, 0), ('tip', (0.045, 0.21, -0.09), 70, 7, 0), ('scarf', (-0.030, -0.200, 0.030), 110, 11, 6)]


def clips(bones):
    rig = Rig(bones, DANGLES, STAND)
    c = {}
    c['idle'] = rig.clip(4.0, layer({
        0: STAND, 24: {'hips.rz': 1.5, 'spine.rz': -2, 'head.rz': 4, 'head.ry': 6}, 54: {'hips.rz': 0, 'spine.rz': 0, 'head.rz': 0, 'head.ry': -8}, 76: {'hips.rz': -1.5, 'spine.rz': 2, 'head.rz': -4, 'head.ry': -3},
        40: {'ear_l.rz': 0}, 43: {'ear_l.rz': -16}, 46: {'ear_l.rz': 0},
    }, blink(20, 70)), waves={'chest.rx': (1.6, 2, 0), 'tail.ry': (12, 2, 0), 'tip.ry': (10, 2, -0.2)})

    walk = stride(26, 26, 54, 12, 0.36)
    c['walk'] = rig.clip(26 / 24, layer(walk, {0: arm('l', -22, -26, 0, 6, 16) | arm('r', 32, -26, 0, 6, 16), 13: arm('l', 32, -26, 0, 6, 16) | arm('r', -22, -26, 0, 6, 16)}),
                         waves={'head.rx': (2, 2, 0.1), 'tail.ry': (14, 1, 0)})

    paws = merge(arm('l', 58, 6, 0, 30, 34, 26), arm('r', 58, 6, 0, 30, 34, 26), {'hand_l.rx': 34, 'hand_r.rx': 34})
    high = 34
    sneak = {}
    for f, a, b, t in ((0, 'l', 'r', 1), (high // 2, 'r', 'l', -1)):
        sneak[f] = merge(leg(a, 40, 44, 16), leg(b, -4, 46, -26), {'hips.ty': -0.062, 'hips.rz': 3 * t, 'spine.rz': -3 * t, 'head.ry': 7 * t})
        sneak[f + 9] = merge(leg(a, 18, 40), leg(b, 46, 86, 10), {'hips.ty': -0.040, 'hips.rz': 4 * t, 'spine.rz': -4 * t, 'head.ry': 0})
    c['sneak'] = rig.clip(high / 24, layer(sneak, {0: paws | {'spine.rx': 20, 'chest.rx': 16, 'head.rx': -30}}), waves={'tail.ry': (10, 1, 0)})

    lean = merge(arm('l', 46, 18, 0, 50, 30, 10), arm('r', 20, -20, 0, 6, 16), leg('l', 14, 26), leg('r', 8, 16), {'spine.rz': -17, 'chest.rz': -13, 'head.rz': 18, 'hips.tx': 0.03, 'spine.rx': 12, 'head.rx': -16})
    c['peek'] = rig.clip(3.6, layer({0: lean | {'head.ry': 0}, 26: {'head.ry': 14}, 58: {'head.ry': -12}, 0 + 70: {'head.ry': -6}}, blink(14, 44, 50)), waves={'ear_l.rz': (5, 2, 0), 'ear_r.rz': (5, 3, 0), 'chest.rx': (1.2, 2, 0)})

    rub = merge(arm('r', 44, -44, 0, -4, 76, 30), arm('l', 6, -34, 0, 4, 12), SAD, {'spine.rx': 16, 'chest.rx': 14, 'head.rx': -4, 'head.rz': -6})
    c['hungry'] = rig.clip(2.6, layer({0: rub, 30: rub | {'head.rx': -10, 'head.rz': 5}}, blink(24)), waves={'fore_r.rz': (9, 2, 0), 'arm_r.rx': (5, 2, 0.25), 'spine.rx': (1.5, 2, 0), 'tail.rx': (3, 1, 0)})

    c['startle'] = rig.clip(1.6, layer({
        0: STAND, 3: {'hips.ty': -0.050} | leg('l', 34, 62) | leg('r', 34, 62),
        9: merge(arm('l', 26, 62, 0, 44, 20), arm('r', 26, 62, 0, 44, 20), leg('l', 10, 24, -26), leg('r', -4, 20, -26), eyes(1.18, 1.18), brows(0.014), {'hips.ty': 0.070, 'jaw.rx': 22, 'ear_l.rz': 8, 'ear_r.rz': -8, 'spine.rx': -4, 'chest.rx': -4, 'head.rx': 0}),
        16: merge(arm('l', 26, 46, 0, 50, 20), arm('r', 26, 46, 0, 50, 20), leg('l', 16, 30), leg('r', 16, 30), eyes(1.18, 1.18), {'hips.ty': -0.020, 'jaw.rx': 16}),
        37: merge(arm('l', 26, 40, 0, 54, 24), arm('r', 26, 40, 0, 54, 24), leg('l', 12, 22), leg('r', 12, 22), eyes(1.1, 1.1), {'hips.ty': -0.010, 'jaw.rx': 8}),
    }), loop=False)

    c['hello'] = rig.clip(2.4, layer({
        0: merge(arm('r', 30, 50, 0, 40, 18), arm('l', 24, -28, 0, 0, 60, 20), brows(0.005, 8), {'fore_r.rz': -10, 'jaw.rx': 9, 'head.rz': 8, 'spine.rx': 8, 'head.rx': -10}),
        10: {'fore_r.rz': -48, 'hand_r.rz': -14}, 20: {'fore_r.rz': -10, 'hand_r.rz': 14}, 30: {'fore_r.rz': -48, 'hand_r.rz': -14}, 40: {'fore_r.rz': -10, 'hand_r.rz': 14}, 49: {'fore_r.rz': -48, 'hand_r.rz': -14},
    }, blink(26)), waves={'tail.ry': (24, 3, 0), 'tip.ry': (16, 3, -0.2), 'head.rz': (2, 2, 0)})

    bite = merge(arm('r', 46, -28, 0, 0, 36, 92), arm('l', 34, -34, 0, 0, 40, 74), {'spine.rx': 8, 'chest.rx': 8, 'head.rx': -4})
    c['eat'] = rig.clip(1.2, layer({0: bite | eyes(0) | {'jaw.rx': 24, 'head.rx': -8}, 5: {'jaw.rx': 0, 'head.rx': 6}, 11: {'jaw.rx': 13}, 16: {'jaw.rx': 1}, 22: {'jaw.rx': 13, 'head.rx': 0}, 26: {'jaw.rx': 3}}),
                        waves={'tail.ry': (26, 3, 0), 'tip.ry': (16, 3, -0.2), 'ear_l.rz': (5, 3, 0), 'ear_r.rz': (5, 3, 0.5)})

    up = merge(arm('l', 14, 88, 0, 34, 0), arm('r', 14, 88, 0, 34, 0), eyes(0), {'jaw.rx': 22, 'spine.rx': -3, 'chest.rx': -5, 'head.rx': -4})
    c['happy'] = rig.clip(20 / 24, layer({
        0: up | leg('l', 30, 54) | leg('r', 30, 54) | {'hips.ty': -0.044, 'hips.rz': 3, 'head.rz': -5},
        5: leg('l', -4, 14, -30) | leg('r', 6, 24, -30) | {'hips.ty': 0.076, 'arm_l.rz': 106, 'arm_r.rz': -106},
        10: up | leg('l', 30, 54) | leg('r', 30, 54) | {'hips.ty': -0.044, 'hips.rz': -3, 'head.rz': 5},
        15: leg('r', -4, 14, -30) | leg('l', 6, 24, -30) | {'hips.ty': 0.076, 'arm_l.rz': 106, 'arm_r.rz': -106},
    }), waves={'tail.ry': (30, 2, 0), 'tip.ry': (20, 2, -0.2)})
    return c
