"""What the girl can do."""
from moves import FACE, arm, blink, brows, eyes, layer, leg, merge, mouth, stride
from rig import Rig

DOWN = merge(arm('l', 6, -16, 0, 6, 12), arm('r', 4, -22, 0, 8, 10))
STAND = merge(DOWN, leg('l'), leg('r'), {'hips.ty': 0, 'hips.tx': 0, 'hips.tz': 0, 'hips.rx': 0, 'hips.ry': 0, 'hips.rz': 0, 'spine.rx': 0, 'spine.rz': 0, 'chest.rx': 0, 'chest.ry': 0, 'chest.rz': 0,
              'head.rx': 0, 'head.ry': 0, 'head.rz': 0, 'cloak.rx': 0, 'tail.rx': 0, 'hand_l.rx': 0, 'hand_r.rz': 0, 'hand_r.rx': 0}, brows())
CROUCH = merge(leg('l', 74, 116), leg('r', 58, 112), {'hips.ty': -0.088, 'hips.tz': -0.030})

DANGLES = [
    ('braid_l', (-0.028, -0.218, 0.068), 150, 11, 0), ('braid_r', (0.028, -0.218, 0.068), 150, 11, 0),
    ('cloak', (0, -0.140, -0.070), 130, 13, 0), ('tail', (0, -0.150, -0.050), 90, 10, 0),
    ('basket', (0, -0.122, 0), 0, 4.0, 70),
]


def clips(bones):
    rig = Rig(bones, DANGLES, FACE | STAND)
    c = {}

    c['idle'] = rig.clip(4.0, layer({
        0: STAND,
        24: {'hips.tx': 0.006, 'hips.rz': -1.6, 'spine.rz': 2.0, 'head.rz': 3, 'head.ry': -4, 'chest.rx': -1.6, 'leg_l.rz': 1.6, 'leg_r.rz': 1.6},
        52: {'hips.tx': 0.0, 'hips.rz': 0.6, 'spine.rz': -0.6, 'head.rz': -1, 'head.ry': 10, 'chest.rx': 0.4, 'leg_l.rz': -0.6, 'leg_r.rz': -0.6},
        76: {'hips.tx': -0.005, 'hips.rz': 1.4, 'spine.rz': -1.6, 'head.rz': -3, 'head.ry': 4, 'chest.rx': -1.4, 'leg_l.rz': -1.4, 'leg_r.rz': -1.4},
    }, {0: eyes()}, blink(30, 80)), waves={'chest.rx': (0.9, 2, 0), 'arm_l.rz': (1.2, 2, 0.1), 'arm_r.rz': (-1.2, 2, 0.1)})

    up = merge(arm('r', 14, 74, 0, 14, 0), mouth(1.0), brows(0.004), {'spine.rz': 4, 'head.rz': 7, 'hips.rz': -2, 'hips.tx': 0.008, 'leg_l.rz': 2, 'leg_r.rz': 2, 'chest.rx': -4})
    left, right = {'fore_r.rz': 6, 'hand_r.rz': 16}, {'fore_r.rz': -34, 'hand_r.rz': -16}
    c['wave'] = rig.clip(2.0, layer({0: up | left, 6: right, 12: left, 18: right, 24: left, 30: right, 36: left, 42: right}, {0: eyes()}, blink(20)),
                         waves={'hips.ty': (0.004, 4, 0), 'head.rz': (2, 2, 0)})
    c['hello'] = rig.clip(2.6, layer({0: STAND | mouth(0), 5: {'arm_r.rz': 26, 'spine.rz': -2}, 13: up | left, 19: right, 25: left, 31: right, 37: left, 43: right, 48: up | left, 62: STAND | mouth(0)},
                                     {0: eyes()}, blink(9, 56)), loop=False)

    c['walk'] = rig.clip(22 / 24, layer(stride(22, 27, 52, 4, 0.2), {
        0: merge(arm('r', 30, -24, 0, 8, 14), arm('l', 2, -12, 0, 10, 14), {'cloak.rx': 9, 'tail.rx': 8}), 11: merge(arm('r', -26, -24, 0, 4, 6), arm('l', 12, -12, 0, 10, 14)),
    }, {0: eyes()}), waves={'head.rx': (1.6, 2, 0.1), 'chest.rz': (1.5, 1, 0.25)})

    c['skip'] = rig.clip(20 / 24, layer(stride(20, 36, 72, 6, 0.2), {
        0: merge(arm('r', 46, -10, 0, 20, 20), arm('l', 6, 6, 0, 10, 14), mouth(0.9), {'cloak.rx': 16, 'tail.rx': 12}), 10: merge(arm('r', -36, -10, 0, 10, 6), arm('l', 20, 6, 0, 10, 14)),
    }, {0: eyes()}), waves={'hips.ty': (0.018, 2, 0.6), 'head.rx': (2.5, 2, 0.2)})

    reach = merge(CROUCH, arm('r', 58, -34, 0, 0, 22), arm('l', 0, 6, 0, 12, 10), {'spine.rx': 20, 'chest.rx': 14, 'head.rx': 4, 'head.ry': -10, 'cloak.rx': -14}, brows(0.002))
    smell = merge(arm('r', 44, -18, 0, 0, 34, 88), {'spine.rx': -3, 'chest.rx': -2, 'head.rx': 10, 'head.ry': -8})
    c['pick'] = rig.clip(4.2, layer({
        0: STAND, 14: reach, 22: reach | {'arm_r.rx': -66, 'head.rx': 8}, 28: reach | {'arm_r.rx': -52},
        44: merge(STAND, smell), 50: merge(STAND, smell, {'head.rx': 14}), 70: merge(STAND, smell, {'head.rx': 12, 'head.rz': 5}), 86: STAND, 101: STAND,
    }, {0: eyes(), 45: eyes(1), 47: eyes(0.35), 48: eyes(0), 72: eyes(0), 73: eyes(0.35), 75: eyes(1)}, {0: mouth(0)}), loop=False)

    jump = merge(arm('r', 10, 104, 0, 22, 0), arm('l', 16, 62, 0, 22, 10), mouth(1.0, 1.05), eyes(0), brows(0.006))
    c['joy'] = rig.clip(18 / 24, layer({
        0: jump | leg('l', 26, 48) | leg('r', 26, 48) | {'hips.ty': -0.020, 'chest.rx': 5, 'cloak.rx': -4},
        5: leg('l', -6, 14, -30) | leg('r', 2, 20, -30) | {'hips.ty': 0.070, 'chest.rx': -7, 'arm_r.rz': -112, 'arm_l.rz': 70, 'cloak.rx': 16},
        9: leg('l', -10, 26, -30) | leg('r', 8, 34, -30) | {'hips.ty': 0.086, 'chest.rx': -8, 'head.rx': -8},
        14: leg('l', 0, 6, 0) | leg('r', 0, 6, 0) | {'hips.ty': 0.012, 'chest.rx': 0, 'head.rx': 2},
    }))

    shock = merge(arm('r', 34, -6, 0, 10, 40, 84), arm('l', 20, 26, 0, 24, 20), eyes(1.12, 1.12), mouth(0.75, 0.62), brows(0.010, 10),
                  {'hips.tz': -0.030, 'spine.rx': -9, 'chest.rx': -7, 'head.rx': 3, 'hips.ty': 0.0, 'cloak.rx': 8}, leg('l', -4, 10), leg('r', 14, 6))
    c['gasp'] = rig.clip(2.4, layer({
        0: STAND, 3: {'hips.ty': -0.014, 'chest.rx': 5} | leg('l', 14, 28) | leg('r', 14, 28), 8: shock | {'hips.ty': 0.026}, 13: shock | {'hips.ty': 0},
        30: shock | {'head.rz': 3}, 44: shock | {'head.rz': -3}, 57: shock | {'head.rz': 0},
    }), loop=False)
    c['afraid'] = rig.clip(1.5, {0: shock, 18: {'head.rz': 3, 'chest.rx': -5}}, waves={'arm_r.rx': (1.4, 9, 0), 'arm_l.rx': (1.4, 9, 0.3), 'head.ry': (0.9, 9, 0.1)})

    give = merge(arm('l', 74, -8, 0, 24, 34), arm('r', 66, -26, 0, 14, 60), {'spine.rx': 9, 'chest.rx': 5, 'head.rx': -2, 'head.rz': 6, 'hand_l.rx': 20}, brows(0.004), mouth(1.0))
    c['offer'] = rig.clip(2.6, layer({0: STAND | mouth(0), 5: {'spine.rx': -4, 'arm_l.rx': 6}, 17: give, 22: give | {'spine.rx': 7}, 62: give | {'spine.rx': 8, 'head.rz': 4}}, {0: eyes()}, blink(24, 50)), loop=False)
    c['offering'] = rig.clip(2.0, layer({0: give | {'spine.rx': 8, 'head.rz': 4}, 24: {'spine.rx': 10, 'head.rz': 7}}, {0: eyes()}, blink(30)))

    seek = merge(arm('r', 34, 52, 0, 88, 34), {'spine.rx': 5, 'head.rx': -3}, brows(0.005))
    c['look'] = rig.clip(4.0, layer({0: seek | {'head.ry': 0, 'chest.ry': 0, 'spine.rz': 0}, 18: {'head.ry': 30, 'chest.ry': 10, 'spine.rz': -3}, 40: {'head.ry': 30, 'chest.ry': 12, 'spine.rz': -4},
                                     62: {'head.ry': -30, 'chest.ry': -10, 'spine.rz': 3}, 84: {'head.ry': -30, 'chest.ry': -12, 'spine.rz': 4}}, {0: eyes()}, blink(28, 52)))
    return c
