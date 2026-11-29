"""
Chromakey #00FF00 cutout preserving dark ink outlines (is_ink),
applying 3px border green despill, optional Reinhard background color harmony,
and tight bounding box crop.
Usage: python chroma_cutout.py input.png output.png [--grade ref_bg.webp --strength 0.25] [--trim]
"""
import argparse
import numpy as np
from PIL import Image


def chroma_cutout(img_rgba: np.ndarray, grade_ref: np.ndarray | None = None, strength: float = 0.25) -> np.ndarray:
    arr = img_rgba.astype(np.float32)
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]

    max_rb = np.maximum(r, b)
    chroma_g = g - max_rb
    max_rgb = np.maximum(g, max_rb)
    min_rgb = np.minimum(g, np.minimum(r, b))

    # Protect black/dark neutral ink outlines from transparency erosion & despill
    is_ink = (max_rgb < 68.0) & ((max_rgb - min_rgb) < 28.0)

    # Background green mask
    bg_alpha = np.clip((48.0 - chroma_g) / 28.0, 0.0, 1.0) * 255.0
    new_a = np.where(is_ink, a, np.minimum(a, bg_alpha))

    # Edge detection for 3px despill band
    fg_mask = new_a > 128
    opaque_near_edge = fg_mask.copy()
    for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1), (-2, 0), (2, 0), (0, -2), (0, 2), (-3, 0), (3, 0), (0, -3), (0, 3)]:
        shifted = np.roll(fg_mask, shift=(dy, dx), axis=(0, 1))
        opaque_near_edge &= shifted
    border = (new_a > 5) & (~opaque_near_edge) & (~is_ink)

    # Green despill along border pixels without corrupting skin/clothes interior or ink
    despill_g = np.minimum(g, max_rb + 4.0)
    g = np.where(border & (chroma_g > 0), despill_g, g)

    # Optional subtle Reinhard luminance/tint match to scene plate
    if grade_ref is not None and strength > 0:
        fg_idx = (new_a > 180) & (~is_ink)
        if np.any(fg_idx):
            ref_rgb = grade_ref[..., :3].astype(np.float32)
            for c_idx, ch in enumerate([r, g, b]):
                fg_mean = float(np.mean(ch[fg_idx]))
                ref_mean = float(np.mean(ref_rgb[..., c_idx]))
                ch_adj = ch + (ref_mean - fg_mean) * strength
                if c_idx == 0:
                    r = np.where(~is_ink, np.clip(ch_adj, 0, 255), r)
                elif c_idx == 1:
                    g = np.where(~is_ink, np.clip(ch_adj, 0, 255), g)
                else:
                    b = np.where(~is_ink, np.clip(ch_adj, 0, 255), b)

    out = np.stack([np.clip(r, 0, 255), np.clip(g, 0, 255), np.clip(b, 0, 255), np.clip(new_a, 0, 255)], axis=-1)
    return out.astype(np.uint8)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("input")
    p.add_argument("output")
    p.add_argument("--grade", default=None, help="Optional reference background image for color match")
    p.add_argument("--strength", type=float, default=0.25)
    p.add_argument("--trim", action="store_true", help="Trim transparent margins while keeping clean tight bounds")
    args = p.parse_args()

    img = Image.open(args.input).convert("RGBA")
    ref = Image.open(args.grade).convert("RGB") if args.grade else None
    res = Image.fromarray(chroma_cutout(np.array(img), np.array(ref) if ref else None, args.strength), "RGBA")
    if args.trim:
        bbox = res.getbbox()
        if bbox:
            res = res.crop(bbox)
    res.save(args.output)
    print(f"Saved {args.output} ({res.size[0]}x{res.size[1]})")


if __name__ == "__main__":
    main()
