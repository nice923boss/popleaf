"""Clips from poses: named poses on a time line, then springs for whatever dangles."""
import numpy as np

from sdf import rotation

FPS = 24


def quat(x, y, z):
    """Degrees to quaternions (x, y, z, w); x first, then y, then z."""
    a = np.radians(np.stack(np.broadcast_arrays(x, y, z), -1)) / 2
    (cx, cy, cz), (sx, sy, sz) = np.moveaxis(np.cos(a), -1, 0), np.moveaxis(np.sin(a), -1, 0)
    return np.stack([sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz], -1)


def times(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def turn(q, v):
    t = 2 * np.cross(q[..., :3], v)
    return v + q[..., 3:] * t + np.cross(q[..., :3], t)


def between(a, b):
    """The shortest rotation taking direction a to b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    q = np.append(np.cross(a, b), 1 + a @ b)
    return q / max(np.linalg.norm(q), 1e-9)


def curve(keys, count, loop):
    """keys: [(frame, value)], eased between them; loops wrap smoothly."""
    keys = sorted(keys)
    t = np.arange(count, dtype=float)
    if len(keys) == 1:
        return np.full(count, float(keys[0][1]))
    k, v = np.array([a for a, _ in keys], float), np.array([b for _, b in keys], float)
    if loop:
        span = count - 1
        if k[-1] < span:
            k, v = np.append(k, k[0] + span), np.append(v, v[0])
        k, v = np.concatenate([[k[-2] - span], k, [k[1] + span]]), np.concatenate([[v[-2]], v, [v[1]]])
    else:
        k, v = np.concatenate([[k[0] - 1], k, [k[-1] + 1]]), np.concatenate([[v[0]], v, [v[-1]]])
    # Monotone tangents: holds stay still, nothing overshoots by accident.
    d = np.diff(v) / np.maximum(np.diff(k), 1e-9)
    m = np.zeros(len(v))
    for i in range(1, len(v) - 1):
        if d[i - 1] * d[i] > 0:
            m[i] = 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])
    i = np.clip(np.searchsorted(k, t, 'right') - 1, 0, len(k) - 2)
    h = k[i + 1] - k[i]
    s = np.clip((t - k[i]) / h, 0, 1)
    return (2 * s ** 3 - 3 * s ** 2 + 1) * v[i] + (s ** 3 - 2 * s ** 2 + s) * h * m[i] + (3 * s ** 2 - 2 * s ** 3) * v[i + 1] + (s ** 3 - s ** 2) * h * m[i + 1]


class Rig:
    def __init__(self, bones, dangles=(), rest=None):
        """dangles: [(bone, tip offset, stiffness, damping, gravity)]; rest: pose every clip starts from."""
        self.bones, self.dangles, self.rest = bones, dangles, rest or {}
        self.names = [b for b, *_ in bones]
        self.parent = {b: p for b, p, _ in bones}
        self.at = {b: np.array(p, float) for b, _, p in bones}

    def clip(self, seconds, poses, loop=True, waves=None):
        """poses: {frame: {'bone.channel': value}}. Channels rx ry rz (degrees), tx ty tz, sx sy sz, s.
        A channel missing from a pose is simply not keyed there; one never mentioned rests.
        waves: {'bone.channel': (amplitude, cycles, phase)} is added on top."""
        count = int(round(seconds * FPS)) + 1
        t = np.arange(count) / (count - 1)
        keys = {}
        for frame, pose in poses.items():
            for c, x in pose.items():
                keys.setdefault(c, []).append((frame, x))
        value = {c: curve(k, count, loop) for c, k in keys.items()}
        for c, x in self.rest.items():
            value.setdefault(c, np.full(count, float(x)))
        for c, (amount, cycles, phase) in (waves or {}).items():
            value[c] = value.get(c, np.zeros(count)) + amount * np.sin(2 * np.pi * (cycles * t + phase))

        def get(b, c, default=0.0):
            return value.get(f'{b}.{c}', np.full(count, default))

        tracks = {}
        for b in self.names:
            s = get(b, 's', 1.0)
            tracks[b] = {'r': quat(get(b, 'rx'), get(b, 'ry'), get(b, 'rz')), 't': np.stack([get(b, 'tx'), get(b, 'ty'), get(b, 'tz')], -1),
                         's': np.stack([get(b, 'sx', 1.0) * s, get(b, 'sy', 1.0) * s, get(b, 'sz', 1.0) * s], -1)}
        self._dangle(tracks, count, loop)
        out = {}
        for b, x in tracks.items():
            r = x['r'].copy()
            for i in range(1, count):
                if r[i] @ r[i - 1] < 0:
                    r[i] = -r[i]
            keep = {'r': r}
            if np.abs(x['t']).max() > 1e-6:
                keep['t'] = x['t']
            if np.ptp(x['s']) > 1e-6 or np.abs(x['s'] - 1).max() > 1e-6:
                keep['s'] = np.maximum(x['s'], 0.001)
            out[b] = keep
        # A mixer blends clips track by track, so every clip carries the same ones.
        for b in {c.split('.')[0] for c in self.rest}:
            if any(c.startswith(b + '.s') for c in self.rest):
                out[b]['s'] = np.maximum(tracks[b]['s'], 0.001)
        if 'hips' in out:
            out['hips'].setdefault('t', tracks['hips']['t'])
        return out

    def world(self, tracks, i, bone, upto=None):
        chain = []
        while bone:
            chain.append(bone)
            bone = self.parent[bone]
        p, q = np.zeros(3), np.array([0, 0, 0, 1.0])
        for b in reversed(chain):
            above = self.parent[b]
            rest = self.at[b] - (self.at[above] if above else 0)
            p = p + turn(q, rest + tracks[b]['t'][i])
            q = times(q, tracks[b]['r'][i])
        return p, q

    def _dangle(self, tracks, count, loop):
        """Spring simulation of braids, cloak and basket; loops run several rounds until they repeat."""
        dt = 1 / FPS / 4
        for bone, tip, stiff, damp, gravity in self.dangles:
            tip = np.array(tip, float)
            reach = np.linalg.norm(tip)
            frames = [self.world({**tracks}, i, bone) for i in range(count)]
            tail, speed = frames[0][0] + turn(frames[0][1], tip), np.zeros(3)
            for _ in range(5 if loop else 1):
                for i in range(count):
                    p0, q0 = frames[i - 1 if i else (count - 2 if loop else 0)]
                    p1, q1 = frames[i]
                    for s in range(4):
                        k = (s + 1) / 4
                        p = p0 + (p1 - p0) * k
                        goal = p + turn(q0 + ((q1 if q0 @ q1 > 0 else -q1) - q0) * k, tip)
                        speed = speed + ((goal - tail) * stiff + np.array([0, -gravity * reach, 0]) - speed * damp) * dt
                        tail = tail + speed * dt
                        way = tail - p
                        tail = p + way / max(np.linalg.norm(way), 1e-9) * reach
                    q = q1 / np.linalg.norm(q1)
                    local = turn(q * [-1, -1, -1, 1], tail - p1)
                    tracks[bone]['r'][i] = times(between(tip, local), quat(0, 0, 0))
            if loop:
                tracks[bone]['r'][0] = tracks[bone]['r'][-1]
