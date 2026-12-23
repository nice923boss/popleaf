"""Targets and negatives from photographs on this machine (Windows wallpapers)."""
import cv2, numpy as np, glob, os, random
from concurrent.futures import ThreadPoolExecutor
random.seed(4); rng = np.random.default_rng(4)
out = 'spike/data/multi'; os.makedirs(out, exist_ok=True)
for f in glob.glob(out + '/*'): os.remove(f)
imgs = []
for p in sorted(glob.glob('C:/Windows/Web/**/*.jpg', recursive=True)):
    im = cv2.imread(p)
    if im is None or max(im.shape) < 900: continue
    k = 1200 / max(im.shape[:2]); im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    s = cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (32, 32)).astype(np.float32); s = (s - s.mean()) / (s.std() + 1e-3)
    if any((s * t).mean() > 0.8 for _, t, _ in imgs): continue
    imgs.append((im, s, p))
random.shuffle(imgs)
# The same artwork on another background is not a negative: drop such twins.
sift = cv2.SIFT_create(1500)
def feat(im): return sift.detectAndCompute(cv2.resize(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), None, fx=.6, fy=.6), None)[1]
with ThreadPoolExecutor(8) as ex: ds = list(ex.map(lambda i: feat(i[0]), imgs))
keep = []
for i, d in enumerate(ds):
    def twin(j):
        if d is None or ds[j] is None or min(len(d), len(ds[j])) < 2: return False
        return sum(1 for m in cv2.BFMatcher().knnMatch(d, ds[j], k=2) if len(m) == 2 and m[0].distance < 0.7 * m[1].distance) > 40
    if not any(twin(j) for j in keep): keep.append(i)
imgs = [imgs[i] for i in keep]
print(len(imgs), 'distinct photographs')
half = min(12, len(imgs) // 2)
tg = [cv2.imread('spike/data/cover.png')] + [i[0] for i in imgs[:half]]
# Unrelated photographs from Python sample data. Windows art shares geometry
# between wallpapers, so it cannot serve as a negative.
import skimage, sklearn, matplotlib
src = [p for m in (skimage, sklearn, matplotlib) for e in ('png', 'jpg', 'jpeg') for p in glob.glob(os.path.dirname(m.__file__) + f'/**/*.{e}', recursive=True) if os.path.getsize(p) > 60000]
others = [cv2.imread(p) for p in sorted(src)]
others = [o for o in others if o is not None and min(o.shape[:2]) >= 250]
print(len(others), 'negatives')
for k, t in enumerate(tg):
    g = cv2.cvtColor(t, cv2.COLOR_BGR2GRAY)
    open(f'{out}/t{k:02}_{g.shape[1]}x{g.shape[0]}.gray', 'wb').write(g.tobytes()); print(k, g.shape, round(float(cv2.Laplacian(g, cv2.CV_32F).std()), 1))
def clip(img, bg, seed):
    r = np.random.default_rng(seed); h, w = img.shape[:2]
    f = 531; size = r.uniform(0.35, 0.95); tilt = np.radians(r.uniform(0, 55)); az, roll = r.uniform(0, 2 * np.pi, 2)
    ax = np.array([np.cos(az), np.sin(az), 0]) * tilt
    R = cv2.Rodrigues(ax)[0] @ cv2.Rodrigues(np.array([0, 0, roll]))[0]
    long = max(w, h); d = f / (size * 640) * (1.0)
    fr = b''
    b = cv2.resize(bg, (640, 360))
    for i in range(6):
        dt = r.normal(0, 0.004, 3)
        M = np.array([[1 / long, 0, -w / 2 / long], [0, 1 / long, -h / 2 / long], [0, 0, 1]])
        H = np.array([[f, 0, 319.5], [0, f, 179.5], [0, 0, 1]]) @ np.column_stack([R[:, 0], R[:, 1], np.array([0, 0, d]) + dt]) @ M
        S = np.diag([3, 3, 1.0]); H3 = S @ H
        warp = cv2.warpPerspective(img, H3, (1920, 1080), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        m = cv2.warpPerspective(np.full((h, w), 255, np.uint8), H3, (1920, 1080))
        a = cv2.resize(m, (640, 360), interpolation=cv2.INTER_AREA)[..., None] / 255
        o = cv2.resize(warp, (640, 360), interpolation=cv2.INTER_AREA) + b * (1 - a)
        o = cv2.cvtColor(np.clip(o, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32)
        o = o * r.uniform(0.6, 1.0) + r.normal(0, 3, o.shape)
        fr += np.clip(o, 0, 255).astype(np.uint8).tobytes()
    return fr
with ThreadPoolExecutor(12) as ex:
    ids = [k for k in range(len(tg)) for _ in range(12)]
    pos = list(ex.map(lambda a: clip(tg[a[1]], others[a[0] % len(others)], a[0]), enumerate(ids)))
    neg = list(ex.map(lambda i: clip(others[i % len(others)], others[(i * 7 + 1) % len(others)], 1000 + i), range(200)))
open(out + '/pos.gray', 'wb').write(b''.join(pos)); open(out + '/neg.gray', 'wb').write(b''.join(neg)); open(out + '/pos.txt', 'w').write(' '.join(map(str, ids)))
def tile(c): return np.frombuffer(c[:640 * 360], np.uint8).reshape(360, 640)
cv2.imwrite('spike/out/multi.jpg', np.vstack([np.hstack([cv2.resize(tile(pos[i * 12 + j]), (320, 180)) for i in range(6)]) for j in range(3)]))
cv2.imwrite('spike/out/sheet.jpg', np.vstack([np.hstack([cv2.resize(i, (200, 120)) for i in others[k:k + 6]]) for k in range(0, 12, 6)]))

