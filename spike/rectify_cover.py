"""Rectify the photographed book cover into a flat reference image.

The true aspect ratio is recovered from the perspective of the photo
(iPhone 26 mm equivalent lens), so the target is metrically correct.
"""
import cv2
import numpy as np

SRC = "data/ref_book_photo.jpg"
# Corners of the cover (rounded corners extrapolated): TL, TR, BR, BL
CORNERS = np.float64([[541, 178], [1640, 209], [1839, 1351], [447, 1403]])

img = cv2.imread(SRC)
h, w = img.shape[:2]
f = 26 / 43.27 * np.hypot(w, h)
K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1]])
unit = np.float64([[0, 0], [1, 0], [1, 1], [0, 1]])
H, _ = cv2.findHomography(unit, CORNERS)
B = np.linalg.inv(K) @ H
aspect = np.linalg.norm(B[:, 1]) / np.linalg.norm(B[:, 0])  # height / width
b1, b2 = B[:, 0] / np.linalg.norm(B[:, 0]), B[:, 1] / np.linalg.norm(B[:, 1])
print("height/width =", round(aspect, 4), " axis dot (0 is ideal) =", round(float(b1 @ b2), 4))
W = 1400
Hh = int(round(W * aspect))
dst = np.float64([[0, 0], [W, 0], [W, Hh], [0, Hh]])
M, _ = cv2.findHomography(CORNERS, dst)
out = cv2.warpPerspective(img, M, (W, Hh), flags=cv2.INTER_AREA)
cv2.imwrite("data/cover.png", out)
print("saved", out.shape)
