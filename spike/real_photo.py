"""Real photographs as input: the iPad screenshot and the cover photo."""
import cv2, numpy as np, subprocess, sys
D = 'spike/data/'; EXE = './target/release/examples/still.exe'
src = cv2.imread(D + 'ref_app_screenshot.webp')
def frames(img, w, h, n, amp, name, out_draw=None):
    s = max(w / img.shape[1], h / img.shape[0])
    base = np.array([[s, 0, (w - img.shape[1] * s) / 2], [0, s, (h - img.shape[0] * s) / 2], [0, 0, 1]])
    buf = b''; col = []
    for i in range(n):
        t = i / 30
        a = amp * 0.05 * np.sin(t * 2.1)
        c, sn = np.cos(a), np.sin(a)
        z = 1 + amp * 0.08 * np.sin(t * 1.3)
        m = np.array([[z * c, -z * sn, amp * 12 * np.sin(t * 1.7)], [z * sn, z * c, amp * 9 * np.sin(t * 2.3)], [amp * 1e-4 * np.sin(t), amp * 1e-4 * np.cos(t), 1]])
        o = np.array([[1, 0, w / 2], [0, 1, h / 2], [0, 0, 1]])
        f = cv2.warpPerspective(img, o @ m @ np.linalg.inv(o) @ base, (w, h), flags=cv2.INTER_AREA)
        col.append(f); buf += cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).tobytes()
    open(D + name, 'wb').write(buf)
    r = subprocess.run([EXE, D + 'cover.gray', '1400', '1385', D + name, str(w), str(h)], capture_output=True, text=True)
    print(name); print(r.stdout[-1500:], r.stderr[-500:])
    ln = [l for l in r.stdout.splitlines() if l.startswith('0 ')][0].split()
    if ln[1] != 'Searching':
        q = np.array([[float(v) for v in p.split(',')] for p in ln[-4:]])
        cv2.polylines(col[0], [np.round(q * 8).astype(np.int32)], True, (0, 0, 255), 1, cv2.LINE_AA, 3)
    cv2.imwrite('spike/out/' + name.replace('.gray', '.png'), col[0])
frames(src, 640, 480, 90, 1.0, 'real_screenshot.gray')
frames(cv2.imread(D + 'ref_book_photo.jpg'), 640, 480, 60, 1.0, 'real_photo.gray')
