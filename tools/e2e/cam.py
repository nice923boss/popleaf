"""Turn rendered frames into a fake camera file for Chromium, with the frame number printed on the right edge.

python cam.py FRAMES_DIR OUT.mjpeg [--portrait-crop]
"""
import glob, os, subprocess, sys, tempfile
import cv2, numpy as np

src, out = sys.argv[1:3]
files = sorted(glob.glob(os.path.join(src, 'f*.jpg')))
ff = None
rng = np.random.default_rng(1)
for i, f in enumerate(files):
    im = cv2.imread(f)
    h, w = im.shape[:2]
    # Sensor noise, like an ordinary phone indoors.
    im = np.clip(im.astype(np.float32) + rng.normal(0, 3.0, im.shape).astype(np.float32), 0, 255).astype(np.uint8)
    s = h // 40
    for b in range(11):  # start mark, then 10 bits
        on = 1 if b == 0 else (i >> (b - 1)) & 1
        y = h * 2 // 5 + b * s
        im[y:y + s, w - s:w] = 255 if on else 0
    if ff is None:
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{w}x{h}', '-r', '30', '-i', '-',
                               '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', '-huffman', 'default', out], stdin=subprocess.PIPE)
    ff.stdin.write(im.tobytes())
ff.stdin.close(); ff.wait()
print(len(files), 'frames', os.path.getsize(out) // 1024, 'KB')
