"""From fields to a finished model: mesh, simplify, unwrap, paint, rig, export."""
import io
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field as attr
from typing import Callable

import numpy as np

import glb
from paint import Brush
from sdf import F, Field, gradient, join, mesh, norm


@dataclass
class Part:
    name: str
    shape: Field
    lo: tuple
    hi: tuple
    step: float
    tris: int
    paint: Callable
    #: Bone name, or a function of positions giving {bone: weight}.
    bones: object = 'root'
    #: Texture pixels per unit compared with the other parts.
    detail: float = 1.0
    #: Whether it darkens the parts around it.
    shades: bool = True
    glow: Callable = None


@dataclass
class Model:
    name: str
    parts: list
    #: [(name, parent name or None, (x, y, z))]
    bones: list = attr(default_factory=list)
    clips: dict = attr(default_factory=dict)
    texture: int = 1024
    ground: float = None


def _load(module, call):
    """Fields are closures and cannot be sent to another process, so each one rebuilds the model."""
    sys.path[:0] = [p for p in os.environ.get('FORGE_PATH', '').split(os.pathsep) if p]
    return getattr(__import__(module), call)()


_model = None


def _start(module, call):
    global _model
    _model = _load(module, call)


def _mesh(i):
    import fast_simplification
    p = _model.parts[i]
    v, f = mesh(p.shape, p.lo, p.hi, p.step)
    if len(v) == 0:
        raise SystemExit(f'{p.name}: nothing inside its bounds')
    edge = [f'{sign}{axis}' for sign, side in (('-', p.lo), ('+', p.hi)) for axis, hit in zip('xyz', np.isclose(v, side, atol=p.step).any(0)) if hit]
    if len(f) > p.tris:
        v2, f2 = fast_simplification.simplify(v, f, target_count=p.tris, agg=4)
        v, f = v2.astype(F), f2.astype(np.int32)
        v = v - gradient(p.shape, v, p.step * 0.4) * np.clip(p.shape(v), -p.step, p.step)[:, None] * 0.8
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    f = f[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-10]
    return v, f, gradient(p.shape, v, p.step * 0.5), edge


RAYS = None


def _openness(args):
    """How much of the sky around each point is free, from the distance field itself."""
    p, n, reach = args
    global RAYS
    if RAYS is None:
        k = np.arange(14) + 0.5
        a, z = k * 2.39996, 1 - k / 14 * 0.92
        r = np.sqrt(1 - z * z)
        RAYS = np.column_stack([r * np.cos(a), r * np.sin(a), z]).astype(F)
    everything = join(*[q.shape for q in _model.parts if q.shades])
    side = np.cross(n, np.where(np.abs(n[:, :1]) > 0.8, [[0, 1, 0]], [[1, 0, 0]]))
    side = (side / np.maximum(norm(side), 1e-6)[:, None]).astype(F)
    up = np.cross(n, side)
    total = np.zeros(len(p), F)
    for d in RAYS:
        way = side * d[0] + up * d[1] + n * d[2]
        free = np.ones(len(p), F)
        for t in (0.10, 0.28, 0.6, 1.0):
            q = p + n * 0.003 + way * t * reach
            s = everything(q)
            if _model.ground is not None:
                s = np.minimum(s, q[:, 1] - _model.ground)
            free = np.minimum(free, np.clip(s / (t * reach) * 1.9 + 0.12 * t, 0, 1))
        total += free * d[2]
    return total / RAYS[:, 2].sum()


def _colour(args):
    i, p, n, ao = args
    part = _model.parts[i]
    b = Brush(p, n, ao)
    c = np.clip(part.paint(b), 0, 1)
    return c, (np.clip(part.glow(b), 0, 1) if part.glow else None)


def raster(uv, tri, size):
    """For every texel: its triangle and barycentric position. -1 where empty."""
    owner = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), F)
    t = uv[tri] * size - 0.5
    lo = np.maximum(np.floor(t.min(1)).astype(int) - 1, 0)
    hi = np.minimum(np.ceil(t.max(1)).astype(int) + 2, size)
    for i, (a, b, c) in enumerate(t):
        (x0, y0), (x1, y1) = lo[i], hi[i]
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-9:
            continue
        x, y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d
        w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d
        u = 1 - v - w
        inside = np.minimum(np.minimum(u, v), w) >= -0.02
        # Border texels just outside still belong to the chart, so filtering stays clean.
        rim = (np.minimum(np.minimum(u, v), w) * np.sqrt(abs(d)) > -1.2) & (owner[y0:y1, x0:x1] < 0)
        m = inside | rim
        owner[y0:y1, x0:x1][m] = i
        bary[y0:y1, x0:x1][m] = np.stack([u, v, w], -1)[m]
    return owner, bary


def bleed(img, full, turns=10):
    img, full = img.copy(), full.copy()
    for _ in range(turns):
        total, count = np.zeros_like(img), np.zeros(full.shape, F)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            s = np.roll(full, (dy, dx), (0, 1))
            total += np.roll(img, (dy, dx), (0, 1)) * s[..., None]
            count += s
        new = ~full & (count > 0)
        img[new] = total[new] / count[new][:, None]
        full |= new
    img[~full] = img[full].mean(0)
    return img


def jpeg(a, quality=90):
    from PIL import Image
    out = io.BytesIO()
    Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype('u1')).save(out, 'JPEG', quality=quality, optimize=True, subsampling=0)
    return out.getvalue()


def build(module, call, out, draft=False, workers=None):
    workers = workers or max(1, min(10, (os.cpu_count() or 4) - 2))
    import xatlas
    from scipy.spatial import cKDTree
    t0 = time.time()
    model = _load(module, call)
    size = model.texture // 2 if draft else model.texture
    with ProcessPoolExecutor(workers, initializer=_start, initargs=(module, call)) as pool:
        order = sorted(range(len(model.parts)), key=lambda i: -np.prod(np.subtract(model.parts[i].hi, model.parts[i].lo) / model.parts[i].step))
        done = dict(zip(order, pool.map(_mesh, order)))
        made = [done[i] for i in range(len(model.parts))]
        for p, m in zip(model.parts, made):
            if m[3]:
                print(f'  ! {p.name} is cut off at {", ".join(m[3])}: its box ends at lo={tuple(np.round(p.lo, 3).tolist())} hi={tuple(np.round(p.hi, 3).tolist())}, make it bigger there')
        t1 = time.time()

        start = np.cumsum([0] + [len(m[0]) for m in made])
        v = np.concatenate([m[0] for m in made])
        n = np.concatenate([m[2] for m in made])
        f = np.concatenate([m[1] + s for m, s in zip(made, start)])
        of = np.concatenate([np.full(len(m[0]), i) for i, m in enumerate(made)])

        scale = np.concatenate([np.full(len(m[0]), p.detail, F) for p, m in zip(model.parts, made)])
        atlas = xatlas.Atlas()
        atlas.add_mesh((v * scale[:, None]).astype(F), f.astype(np.uint32), n.astype(F))
        chart = xatlas.ChartOptions()
        chart.max_iterations = 1 if draft else 3
        chart.normal_seam_weight = 1.0
        chart.max_cost = 3.0
        pack = xatlas.PackOptions()
        pack.resolution, pack.padding, pack.bilinear = size, 3, True
        atlas.generate(chart, pack)
        keep, tri, uv = atlas[0]
        keep, tri = keep.astype(int), tri.astype(np.int32)
        v, n, of = v[keep], n[keep], of[keep]
        t2 = time.time()

        chunks = np.array_split(np.arange(len(v)), workers * 2)
        extent = float(np.ptp(v[:, 1]))
        ao = np.concatenate(list(pool.map(_openness, [(v[c], n[c], extent * 0.16) for c in chunks])))
        t3 = time.time()

        owner, bary = raster(uv, tri, size)
        full = owner >= 0
        corner, k = tri[owner[full]], bary[full]
        p = np.einsum('ijk,ij->ik', v[corner], k)
        m = np.einsum('ijk,ij->ik', n[corner], k)
        m /= np.maximum(norm(m), 1e-6)[:, None]
        a = np.einsum('ij,ij->i', ao[corner], k)
        who = of[corner[:, 0]]
        jobs, where = [], []
        for i in range(len(model.parts)):
            mine = np.flatnonzero(who == i)
            for c in np.array_split(mine, max(1, len(mine) // 90000)):
                if len(c):
                    jobs.append((i, p[c], m[c], a[c]))
                    where.append(c)
        flat = np.zeros((len(p), 3), F)
        glow = np.zeros((len(p), 3), F)
        lit = False
        for c, (colour, g) in zip(where, pool.map(_colour, jobs)):
            flat[c] = colour
            if g is not None:
                glow[c], lit = g, True
        image = np.zeros((size, size, 3), F)
        image[full] = flat
        image = bleed(image, full)
        light = None
        if lit:
            light = np.zeros((size, size, 3), F)
            light[full] = glow
            light = jpeg(bleed(light, full), 85)

    joints = weights = None
    names = [b for b, *_ in model.bones]
    if names:
        table = np.zeros((len(v), len(names)), F)
        for i, part in enumerate(model.parts):
            mine = of == i
            share = part.bones(v[mine]) if callable(part.bones) else {part.bones: 1.0}
            for bone, w in share.items():
                table[mine, names.index(bone)] = w
        joints = np.argsort(-table, axis=1)[:, :4]
        weights = np.take_along_axis(table, joints, 1)
        joints = np.where(weights > 0, joints, 0)
    bones = [(b, names.index(q) if q else -1, at) for b, q, at in model.bones]
    clips = {k: c for k, c in model.clips.items()}
    picture = jpeg(image)
    bytes_ = glb.write(out, model.name, v, n, uv, tri, picture, bones=bones, joints=joints, weights=weights, clips=clips, glow=light)
    t4 = time.time()
    print(f'{model.name}: {len(tri):,} triangles, {len(v):,} points, texture {size} ({full.mean():.0%} used, {len(picture) // 1024} KB), file {bytes_ // 1024} KB; '
          f'shapes {t1 - t0:.0f}s, unwrap {t2 - t1:.0f}s, shade {t3 - t2:.0f}s, paint {t4 - t3:.0f}s')


def near(table, power=5):
    """Weights from distance to bone segments: {bone: (from, to, reach)}."""
    from sdf import stick

    def f(p):
        w = {b: 1 / np.maximum(stick(s, e, 1e-4)(p) / k, 0.004) ** power for b, (s, e, k) in table.items()}
        total = sum(w.values())
        w = {b: x / total for b, x in w.items()}
        return {b: np.where(x < 0.03, 0, x) for b, x in w.items()}
    return f
