"""DarkClips Face-Guard + burned-caption scan, fully local (OpenCV only).

Usage: python -I clean_segments.py <video> <out.json> [--box x,y,w,h] [--fps 4]

Looks only inside the clean camera box (Borda-Zero output, or the full frame) and writes:
  faceIntervals   [[start, end], ...]  seconds where a human face is on screen (padded, merged)
  keepIntervals   [[start, end], ...]  the complement, minus fragments too short to be worth keeping
  captionBands    [{y0, y1, coverage}] source-pixel rows where burned-in captions keep showing up
  suggestedBox    the box with caption bands on its top/bottom edge trimmed off (null if no change)

YuNet (OpenCV zoo, yunet.onnx next to this file) is the same detector the cuts worker uses.
"""
import json
import os
import sys

import cv2
import numpy as np

args = sys.argv[1:]
if len(args) < 2:
    print(__doc__)
    sys.exit(2)
src, out = args[0], args[1]
box_arg, fps_s = None, 4.0
i = 2
while i < len(args):
    if args[i] == "--box" and i + 1 < len(args):
        box_arg = [int(float(v)) for v in args[i + 1].split(",")]
        i += 2
    elif args[i] == "--fps" and i + 1 < len(args):
        fps_s = float(args[i + 1])
        i += 2
    else:
        i += 1

cap = cv2.VideoCapture(src)
if not cap.isOpened():
    print(f"cannot open {src}", file=sys.stderr)
    sys.exit(1)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
vfps = cap.get(cv2.CAP_PROP_FPS) or 30.0
nframes = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
duration = nframes / vfps if nframes else 0.0
step = max(1, int(round(vfps / fps_s)))

bx, by, bw, bh = box_arg if box_arg and len(box_arg) == 4 else (0, 0, W, H)
bx, by = max(0, min(bx, W - 2)), max(0, min(by, H - 2))
bw, bh = max(2, min(bw, W - bx)), max(2, min(bh, H - by))

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "yunet.onnx")
DW = 640
DH = max(2, int(round(bh * DW / bw)))
det = cv2.FaceDetectorYN.create(MODEL, "", (DW, DH), 0.72, 0.3, 50)

# A face counts when it is a visible person, not a far-away speck in the background.
MIN_FACE_FRAC = 0.045
# Gloves, sponges and faucets score up to ~0.80 on YuNet, even for a few samples in a row; real
# faces (also mirror reflections) sit around 0.85-0.95. A lone sample needs a higher score.
RUN_SCORE, SINGLE_SCORE = 0.82, 0.84


def faces_in(crop):
    small = cv2.resize(crop, (DW, DH))
    _, res = det.detect(small)
    if res is None:
        return []
    k = bw / DW
    return [(float(r[0] * k), float(r[1] * k), float(r[2] * k), float(r[3] * k), float(r[14])) for r in res
            if r[2] * k >= MIN_FACE_FRAC * bw and r[14] >= RUN_SCORE]


# Burned captions: bright (white/yellow) strokes with a strong edge, grouped into wide, short blobs.
def text_rows(crop):
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    bright = (gray > 205) & (hsv[:, :, 1] < 70)
    yellow = (hsv[:, :, 0] >= 18) & (hsv[:, :, 0] <= 38) & (hsv[:, :, 1] > 110) & (hsv[:, :, 2] > 190)
    grad = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    strong = grad > 70
    strong = cv2.dilate(strong.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    mask = ((bright | yellow) & strong).astype(np.uint8) * 255
    kx = max(9, int(bw * 0.035))
    merged = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (kx, 5)))
    n, _lbl, stats, _ = cv2.connectedComponentsWithStats(merged, 8)
    rows = np.zeros(bh, dtype=bool)
    for j in range(1, n):
        x, y, w, h, area = stats[j]
        if w < bw * 0.18 or h < bh * 0.012 or h > bh * 0.14 or w < 2.2 * h:
            continue
        ink = mask[y:y + h, x:x + w].mean() / 255.0
        # Glyph strokes cover a slice of their box; solid bright surfaces (tiles, sky) cover most of it.
        if not 0.08 <= ink <= 0.55:
            continue
        # A caption line closes into a near-solid bar; sky through leaves closes into ragged blobs.
        if area < 0.55 * w * h:
            continue
        rows[y:y + h] = True
    return rows


samples = []  # (t, faces)
text_hits = np.zeros(bh, dtype=np.int32)
text_frames = 0
text_every = max(1, int(round(fps_s / 2)))  # captions: ~2 fps is plenty
idx = 0
sample_no = 0
while True:
    ok = cap.grab()
    if not ok:
        break
    if idx % step == 0:
        ok, fr = cap.retrieve()
        if not ok:
            break
        crop = fr[by:by + bh, bx:bx + bw]
        fl = faces_in(crop)
        if os.environ.get("DC_DEBUG") and fl:
            print(f"face t={idx / vfps:.2f} " + " ".join(f"w={f[2]:.0f} s={f[4]:.2f}" for f in fl))
        samples.append((idx / vfps, fl))
        if sample_no % text_every == 0:
            text_hits += text_rows(crop)
            text_frames += 1
        sample_no += 1
    idx += 1
cap.release()
if not duration and samples:
    duration = samples[-1][0] + 1.0 / fps_s

# Faces: one positive sample is enough (a face flashing on screen still shows), pad and merge.
PAD, MERGE_GAP, MIN_KEEP = 0.3, 0.7, 0.8
raw = []
half = 0.5 / fps_s
for j, (t, fl) in enumerate(samples):
    if fl:
        lone = not (j > 0 and samples[j - 1][1]) and not (j + 1 < len(samples) and samples[j + 1][1])
        if lone and max(f[4] for f in fl) < SINGLE_SCORE:
            continue
        s, e = max(0.0, t - half - PAD), min(duration, t + half + PAD)
        if raw and s - raw[-1][1] <= MERGE_GAP:
            raw[-1][1] = max(raw[-1][1], e)
        else:
            raw.append([s, e])
face_intervals = [[round(s, 2), round(e, 2)] for s, e in raw]

keep, cur = [], 0.0
for s, e in raw:
    if s - cur >= MIN_KEEP:
        keep.append([round(cur, 2), round(s, 2)])
    cur = max(cur, e)
if duration - cur >= MIN_KEEP:
    keep.append([round(cur, 2), round(duration, 2)])

# Caption bands: rows with text in a good share of the sampled frames.
bands = []
if text_frames:
    cov = text_hits / float(text_frames)
    # Typewriter/karaoke captions move between rows and come and go, so a row only needs a few hits.
    on = text_hits >= max(2, int(np.ceil(0.06 * text_frames)))
    on = cv2.morphologyEx(on.astype(np.uint8).reshape(-1, 1), cv2.MORPH_CLOSE, np.ones((int(bh * 0.02) | 1, 1), np.uint8)).ravel() > 0
    y = 0
    while y < bh:
        if on[y]:
            y0 = y
            while y < bh and on[y]:
                y += 1
            if y - y0 >= bh * 0.015:
                bands.append({"y0": int(by + y0), "y1": int(by + y - 1), "coverage": round(float(cov[y0:y].mean()), 3)})
        y += 1

# Trim bands that sit on the top or bottom part of the box; a caption in the middle can't be cropped.
nx1, ny1, nx2, ny2 = bx, by, bx + bw - 1, by + bh - 1
MARGIN = max(6, int(bh * 0.01))
for b in bands:
    if b["y1"] <= by + bh * 0.45:
        ny1 = max(ny1, b["y1"] + MARGIN)
    elif b["y0"] >= by + bh * 0.55:
        ny2 = min(ny2, b["y0"] - MARGIN)
suggested = None
if (ny1, ny2) != (by, by + bh - 1) and (ny2 - ny1) >= bh * 0.5:
    suggested = {"x": nx1, "y": ny1, "width": (nx2 - nx1 + 1) & ~1, "height": (ny2 - ny1 + 1) & ~1}

face_time = sum(e - s for s, e in raw)
result = {
    "width": W,
    "height": H,
    "duration": round(duration, 3),
    "box": {"x": bx, "y": by, "width": bw, "height": bh},
    "samples": len(samples),
    "faceSamples": sum(1 for _, f in samples if f),
    "faceDetections": [{"t": round(t, 2), "score": round(max(f[4] for f in fl), 2)} for t, fl in samples if fl],
    "faceIntervals": face_intervals,
    "faceSeconds": round(face_time, 2),
    "keepIntervals": keep,
    "keepSeconds": round(sum(e - s for s, e in keep), 2),
    "captionBands": bands,
    "suggestedBox": suggested,
}
with open(out, "w", encoding="utf-8") as f:
    json.dump(result, f)
print(f"faces {result['faceSamples']}/{len(samples)} samples, {result['faceSeconds']}s cut, keep {result['keepSeconds']}s;"
      f" caption bands {[(b['y0'], b['y1']) for b in bands]}; box -> {suggested}")
