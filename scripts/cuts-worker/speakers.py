"""Active-speaker framing for 16:9 podcast cuts, fully local (OpenCV only).

Usage: python -I speakers.py <video.mp4> <out.json> [fps=5]

Writes {"w":..,"h":..,"track":[{"t":sec,"cx":0..1}]} where cx is the horizontal centre
(fraction of frame width) of the face with the most mouth/face motion in a smoothed window.
YuNet (OpenCV zoo, yunet.onnx next to this file) handles the profile views typical of podcasts.
"""
import json
import sys

import cv2
import numpy as np

src, out = sys.argv[1], sys.argv[2]
fps_s = float(sys.argv[3]) if len(sys.argv) > 3 else 5.0
cap = cv2.VideoCapture(src)
W, H = int(cap.get(3)), int(cap.get(4))
vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
step = max(1, int(round(vfps / fps_s)))
import os

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "yunet.onnx")
DW = 640
DH = int(H * DW / W)
det = cv2.FaceDetectorYN.create(MODEL, "", (DW, DH), 0.6, 0.3, 50)


def faces_of(frame):
    small = cv2.resize(frame, (DW, DH))
    _, res = det.detect(small)
    if res is None:
        return []
    k = W / DW
    return [(r[0] * k, r[1] * k, r[2] * k, r[3] * k) for r in res]


track, prev, i = [], None, 0
anchors = []  # persistent face centres (px), so a face keeps its identity between samples
while True:
    ok, fr = cap.read()
    if not ok:
        break
    if i % step == 0:
        g = cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY)
        t = i / vfps
        score = {}
        fl = [f for f in faces_of(fr) if f[2] >= 0.04 * W]
        if prev is not None:
            diff = cv2.absdiff(g, prev)
            for x, y, w, h in fl:
                # lower half of the face = mouth/jaw region (with generous margin)
                y0, y1 = int(y + h * 0.5), int(y + h * 1.2)
                x0, x1 = int(x - w * 0.1), int(x + w * 1.1)
                reg = diff[max(0, y0):y1, max(0, x0):x1]
                if reg.size:
                    cx = x + w / 2
                    score[cx] = float(reg.mean())
        track.append((t, score, [round(float((f[0] + f[2] / 2) / W), 3) for f in fl]))
        prev = g
    i += 1
cap.release()

# per-sample speaker = face whose mouth moves clearly more than the others; low-confidence samples are None
MIN_SCORE, MIN_RATIO = 2.0, 1.6
raw = []
for t, sc, _fc in track:
    cx = None
    if sc:
        ranked = sorted(sc.items(), key=lambda kv: -kv[1])
        best = ranked[0][1]
        second = ranked[1][1] if len(ranked) > 1 else 0.0
        if best >= MIN_SCORE and best >= MIN_RATIO * second:
            cx = ranked[0][0] / W
    raw.append((t, cx))
# majority smoothing over ~1.6 s, using only confident samples
k = max(1, int(1.6 * fps_s))
res = []
for j, (t, _) in enumerate(raw):
    win = [c for _, c in raw[max(0, j - k // 2): j + k // 2 + 1] if c is not None]
    res.append({"t": round(t, 2), "cx": round(float(np.median(win)), 3) if len(win) >= 2 else None, "faces": track[j][2]})
json.dump({"w": W, "h": H, "track": res}, open(out, "w"))
ok = [r["cx"] for r in res if r["cx"] is not None]
print(f"{len(res)} samples, {len(ok)} confident, cx range {min(ok):.2f}-{max(ok):.2f}" if ok else f"{len(res)} samples, none confident")
