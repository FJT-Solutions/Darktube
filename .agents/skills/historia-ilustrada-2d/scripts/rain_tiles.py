# Generate 3 seamless rain tiles (near/mid/far). Usage: python rain_tiles.py OUTDIR TILT WIDTH ALPHA
# WIDTH = near-layer streak width in px at 1080 wide, ALPHA = near-layer opacity: both come from measure_rain.py (never fixed).
# TILT = dx per dy of a streak going DOWN: 0 = vertical, -0.2 = leans left (down-left), +0.2 = down-right.
import sys, random, numpy as np
from PIL import Image, ImageDraw
W, H = 1080, 1920
out, tilt, WID, ALP = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
def tile(name, n, wid, lmin, lmax, alpha, seed):
    random.seed(seed); S = 3
    im = Image.new('L', (W*S, H*S), 0); d = ImageDraw.Draw(im)
    for _ in range(n):
        x = random.uniform(0, W); y = random.uniform(0, H); L = random.uniform(lmin, lmax)
        a = int(255*alpha*random.uniform(0.6, 1))
        for oy in (-H, 0, H):
            d.line([(x*S, (y+oy)*S), ((x+tilt*L)*S, (y+oy+L)*S)], fill=a, width=max(1, int(wid*S)))
    a = np.array(im.resize((W, H), Image.LANCZOS), dtype=np.float32)/255
    rgb = a[..., None]*np.array([225, 235, 242])/255
    Image.fromarray((rgb*255).astype(np.uint8)).save(f'{out}/{name}.png')
k = WID/3.2
tile('rain_near', 90, WID, 180*max(k,.7), 320*max(k,.7), min(.95, ALP), 1)
tile('rain_mid', 130, WID*.75, 120*max(k,.7), 220*max(k,.7), min(.95, ALP*.82), 2)
tile('rain_far', 170, WID*.53, 70*max(k,.7), 140*max(k,.7), min(.95, ALP*.65), 3)
