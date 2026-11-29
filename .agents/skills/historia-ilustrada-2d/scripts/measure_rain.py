# Measure the rain already drawn in a plate: python measure_rain.py PLATE.jpg [MORE.jpg ...]
# Prints JSON: has_rain, tilt (dx/dy going down; 0 vertical, negative leans left), width (px at 1080 wide, near layer), alpha (0-1).
import sys, json, cv2, numpy as np
def measure(p):
    im = cv2.imread(p, cv2.IMREAD_GRAYSCALE)
    s = 1080 / im.shape[1]; im = cv2.resize(im, (1080, int(im.shape[0]*s)), interpolation=cv2.INTER_AREA).astype(np.float32)
    hp = im - cv2.GaussianBlur(im, (0, 0), 4)           # thin bright lines only
    m = hp > 18
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 1), np.uint8))  # needs vertical-ish length
    frac = float(m.mean())
    mm = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((15, 1), np.uint8))
    segs = cv2.HoughLinesP(mm*255, 1, np.pi/360, threshold=40, minLineLength=70, maxLineGap=12)
    t = []
    for x1, y1, x2, y2 in (segs.reshape(-1, 4) if segs is not None else []):
        if y1 > y2: x1, y1, x2, y2 = x2, y2, x1, y1
        if abs(x2-x1) <= 0.7*(y2-y1): t.append((x2-x1)/(y2-y1))   # within ~35 deg of vertical
    if len(t) < 12: return dict(plate=p, has_rain=False, streaks=len(t))
    tilt = float(np.median(t)); spread = float(np.std(t))
    runs = []
    for row in m[::8]:
        d = np.diff(np.concatenate([[0], row, [0]])); st = np.where(d == 1)[0]; en = np.where(d == -1)[0]
        runs += list(en - st)
    wpx = float(np.median(runs)) / np.sqrt(1 + tilt**2) if runs else 0.0
    return dict(plate=p, has_rain=True, tilt=round(tilt, 3), width=round(max(1.2, wpx*1.15), 2), alpha=round(float(np.clip(hp[m.astype(bool)].mean()/70, 0.4, 0.95)), 2), coverage=round(frac, 4), streaks=len(t), tilt_spread=round(spread, 3))
print(json.dumps([measure(p) for p in sys.argv[1:]], indent=1, ensure_ascii=False))
