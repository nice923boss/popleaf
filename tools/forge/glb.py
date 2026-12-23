"""Writes one textured, skinned, animated model as a compact GLB."""
import json
import struct

import numpy as np

FLOAT, SHORT, USHORT, UINT, UBYTE, BYTE = 5126, 5122, 5123, 5125, 5121, 5120
KIND = {np.dtype('f4'): FLOAT, np.dtype('i2'): SHORT, np.dtype('u2'): USHORT, np.dtype('u4'): UINT, np.dtype('u1'): UBYTE, np.dtype('i1'): BYTE}
TYPE = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}


class Bin:
    def __init__(self):
        self.data, self.views, self.accessors = bytearray(), [], []

    def view(self, raw, target=None, stride=None):
        self.data += b'\0' * (-len(self.data) % 4)
        v = {'buffer': 0, 'byteOffset': len(self.data), 'byteLength': len(raw)}
        if target:
            v['target'] = target
        if stride:
            v['byteStride'] = stride
        self.data += raw
        self.views.append(v)
        return len(self.views) - 1

    def put(self, a, target=None, normalized=False, bounds=False):
        a = np.ascontiguousarray(a)
        a = a[:, None] if a.ndim == 1 else a
        kind, n = KIND[a.dtype], a.shape[1]
        stride = None
        if target == 34962 and (a.dtype.itemsize * n) % 4:
            wide = np.zeros((len(a), n + (-n % (4 // a.dtype.itemsize))), a.dtype)
            wide[:, :n] = a
            raw, stride = wide.tobytes(), wide.shape[1] * a.dtype.itemsize
        else:
            raw = a.tobytes()
        acc = {'bufferView': self.view(raw, target, stride), 'componentType': kind, 'count': len(a), 'type': TYPE[n]}
        if normalized:
            acc['normalized'] = True
        if bounds:
            acc['min'], acc['max'] = a.min(0).tolist(), a.max(0).tolist()
        self.accessors.append(acc)
        return len(self.accessors) - 1


def write(path, name, v, n, uv, tri, texture, mime='image/jpeg', bones=None, joints=None, weights=None, clips=None, glow=None, roughness=0.92, fps=24):
    """bones: [(name, parent index or -1, (x, y, z) in the model)]; clips: {name: {bone: {'r': quats, 't': offsets, 's': scales}}}."""
    b = Bin()
    lo, hi = v.min(0), v.max(0)
    mid, half = (lo + hi) / 2, float((hi - lo).max()) / 2
    q = np.round((v - mid) / half * 32767).astype('i2')
    attributes = {
        'POSITION': b.put(q, 34962, True, True),
        'NORMAL': b.put(np.round(n * 127).astype('i1'), 34962, True),
        'TEXCOORD_0': b.put(np.round(np.clip(uv, 0, 1) * 65535).astype('u2'), 34962, True),
    }
    if bones:
        w = np.round(weights / weights.sum(1, keepdims=True) * 255).astype(int)
        w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1)
        attributes['JOINTS_0'] = b.put(joints.astype('u1'), 34962)
        attributes['WEIGHTS_0'] = b.put(w.astype('u1'), 34962, True)
    index = b.put(tri.reshape(-1).astype('u2' if len(v) < 65536 else 'u4'), 34963)

    images = [{'bufferView': b.view(texture), 'mimeType': mime}]
    look = {'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': roughness}, 'name': name}
    if glow is not None:
        images.append({'bufferView': b.view(glow), 'mimeType': 'image/jpeg'})
        look |= {'emissiveTexture': {'index': 1}, 'emissiveFactor': [1, 1, 1]}
    g = {
        'asset': {'version': '2.0', 'generator': 'Popleaf forge'}, 'scene': 0,
        'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'materials': [look], 'images': images, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
        'textures': [{'source': i, 'sampler': 0} for i in range(len(images))],
        'meshes': [{'name': name, 'primitives': [{'attributes': attributes, 'indices': index, 'material': 0}]}],
    }
    body = {'name': name, 'mesh': 0}
    if not bones:
        g['nodes'] = [body | {'translation': mid.tolist(), 'scale': [half] * 3}]
        g['scenes'] = [{'nodes': [0]}]
    else:
        nodes, at = [], np.array([p for *_, p in bones], 'f8')
        for i, (bone, parent, p) in enumerate(bones):
            rest = at[i] - (at[parent] if parent >= 0 else 0)
            nodes.append({'name': bone, 'translation': rest.tolist()})
            if parent >= 0:
                nodes[parent].setdefault('children', []).append(i)
        # Skinned meshes ignore their node, so undoing the quantisation goes here.
        inverse = np.zeros((len(bones), 16), 'f4')
        inverse[:, [0, 5, 10]] = half
        inverse[:, 12:15] = mid - at
        inverse[:, 15] = 1
        g['skins'] = [{'joints': list(range(len(bones))), 'inverseBindMatrices': b.put(inverse)}]
        nodes.append(body | {'skin': 0})
        roots = [i for i, (_, parent, _) in enumerate(bones) if parent < 0]
        g |= {'nodes': nodes, 'scenes': [{'nodes': roots + [len(bones)]}]}
        names = {bone: i for i, (bone, *_) in enumerate(bones)}
        g['animations'] = []
        for clip, tracks in (clips or {}).items():
            count = max(len(a) for t in tracks.values() for a in t.values())
            time = b.put(np.arange(count, dtype='f4') / fps, bounds=True)
            channels, samplers = [], []
            for bone, t in tracks.items():
                i = names[bone]
                for path_, a in t.items():
                    if path_ == 'r':
                        out = b.put(np.round(a * 32767).astype('i2'), normalized=True)
                    else:
                        out = b.put((a + nodes[i]['translation'] if path_ == 't' else a).astype('f4'))
                    samplers.append({'input': time, 'output': out, 'interpolation': 'LINEAR'})
                    channels.append({'sampler': len(samplers) - 1, 'target': {'node': i, 'path': {'r': 'rotation', 't': 'translation', 's': 'scale'}[path_]}})
            g['animations'].append({'name': clip, 'channels': channels, 'samplers': samplers})
    g |= {'accessors': b.accessors, 'bufferViews': b.views}
    b.data += b'\0' * (-len(b.data) % 4)
    g['buffers'] = [{'byteLength': len(b.data)}]
    text = json.dumps(g, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(b.data)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(b.data), b'BIN\0') + b.data)
    return 28 + len(text) + len(b.data)
