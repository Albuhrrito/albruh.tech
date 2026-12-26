"""Portrait -> dithered bust assets. Runs fully offline.

Inputs come from the private folder outside the repo (ALBRUH_PRIVATE or the untracked .albruh.local.json):
  <private>/<portrait>                                   the hero photograph ("portrait" key, or ALBRUH_PORTRAIT)
  <private>/<about>                                      optional: the photograph in the About section ("about" key)
  <private>/models/onnx-community__depth-anything-v2-small/onnx/model.onnx  (Apache-2.0)
  <private>/models/Xenova__modnet/onnx/model.onnx                          (Apache-2.0)

Public outputs (metadata-free): public/gl/bust-maps.webp, bust-depth.webp, bluenoise.png, poster-*.png,
src/assets/portrait/bust-photo.jpg and about.jpg. Review artefacts go to <private>/work/ only.

Run:  python -I scripts/bust/build_bust.py
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageCms

ROOT = Path(__file__).resolve().parents[2]

def _local_config(root):
    import json
    f = root / ".albruh.local.json"
    return json.loads(f.read_text(encoding="utf8")) if f.exists() else {}


def _private_dir(root):
    import os
    p = os.environ.get("ALBRUH_PRIVATE") or _local_config(root).get("private")
    if not p or not Path(p).exists():
        raise SystemExit("private folder not configured: set ALBRUH_PRIVATE or .albruh.local.json")
    return Path(p)


PRIVATE = _private_dir(ROOT)
SRC = PRIVATE / (os.environ.get("ALBRUH_PORTRAIT") or _local_config(ROOT).get("portrait") or "source/portrait.jpg")
ABOUT_SRC = _local_config(ROOT).get("about")
MODELS = PRIVATE / "models"
WORK = PRIVATE / "work"
OUT_GL = ROOT / "public" / "gl"
OUT_IMG = ROOT / "src" / "assets" / "portrait"

# Crop boxes in source pixels. Bust (4076 x 6114): 4:5 head-and-shoulders ending above the forearms.
BUST_BOX = (153, 612, 3910, 5308)
# About (5152 x 7728)
ABOUT_BOX = (450, 1250, 4750, 6983)  # 3:4, includes crossed arms and foliage

TEX_W, TEX_H = 768, 960
GEO_W, GEO_H = 256, 320  # the geometry is smooth, so it needs few samples (but fine steps, see below)
K = TEX_W / 512  # filter radii below were tuned at 512 px wide
# face pass, as fractions of the bust crop
FACE_BOX = (0.22, 0.04, 0.78, 0.55)

# Six inks, dark to light (the default palette's --r0..--r5). The blue channel rises monotonically, which is
# what lets the page recolour the posters for the other palettes with one SVG filter.
RAMP = [(15, 31, 22), (30, 61, 43), (63, 110, 69), (127, 160, 79), (197, 221, 106), (233, 227, 207)]


def load_srgb(path: Path) -> Image.Image:
    im = Image.open(path)
    icc = im.info.get("icc_profile")
    if icc:
        src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        dst = ImageCms.createProfile("sRGB")
        im = ImageCms.profileToProfile(im, src, dst, outputMode="RGB")
    return im.convert("RGB")


def clean_save(im: Image.Image, path: Path, **kw) -> None:
    """Re-encode from pixels into a fresh container: no EXIF, XMP or ICC."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fresh = Image.frombytes(im.mode, im.size, im.tobytes())
    if im.mode == "P":
        fresh.putpalette(im.getpalette())
    fresh.save(path, **kw)


def run_modnet(img: Image.Image) -> np.ndarray:
    sess = ort.InferenceSession(str(MODELS / "Xenova__modnet/onnx/model.onnx"), providers=["CPUExecutionProvider"])
    w, h = 512, 640  # multiples of 32, same aspect as the crop
    x = np.asarray(img.resize((w, h), Image.LANCZOS), dtype=np.float32) / 255.0
    x = (x - 0.5) / 0.5
    x = x.transpose(2, 0, 1)[None]
    m = sess.run(None, {"input": x})[0][0, 0]
    return np.clip(m, 0, 1).astype(np.float32)


def run_depth(img: Image.Image, size: tuple[int, int]) -> np.ndarray:
    sess = ort.InferenceSession(
        str(MODELS / "onnx-community__depth-anything-v2-small/onnx/model.onnx"), providers=["CPUExecutionProvider"]
    )
    w, h = size
    x = np.asarray(img.resize((w, h), Image.BICUBIC), dtype=np.float32) / 255.0
    x = (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
    x = x.transpose(2, 0, 1)[None].astype(np.float32)
    d = sess.run(None, {"pixel_values": x})[0][0]
    return d.astype(np.float32)


def cached(name: str, img: Image.Image, fn) -> np.ndarray:
    """Model passes take most of the time and only change with the photo: keep them in the private work folder."""
    key = hashlib.sha1(img.tobytes()).hexdigest()[:12]
    f = WORK / "cache" / f"{name}-{key}.npy"
    if f.exists():
        return np.load(f)
    out = fn(img)
    f.parent.mkdir(parents=True, exist_ok=True)
    np.save(f, out)
    return out


def gauss(a: np.ndarray, radius: float) -> np.ndarray:
    return cv2.GaussianBlur(a.astype(np.float32), (0, 0), sigmaX=radius, borderType=cv2.BORDER_REFLECT)


def resize_f(a: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    interp = cv2.INTER_AREA if size[0] < a.shape[1] else cv2.INTER_CUBIC
    return cv2.resize(a.astype(np.float32), size, interpolation=interp)


def fill(a: np.ndarray, keep: np.ndarray) -> np.ndarray:
    """Replace everything outside `keep` with a smooth continuation of what is inside (pull-push)."""
    a, w = a.astype(np.float32) * keep, keep.astype(np.float32)
    pyr = [(a, w)]
    while min(pyr[-1][0].shape) > 2:
        pa, pw = pyr[-1]
        size = ((pa.shape[1] + 1) // 2, (pa.shape[0] + 1) // 2)
        pyr.append((cv2.resize(pa, size, interpolation=cv2.INTER_AREA), cv2.resize(pw, size, interpolation=cv2.INTER_AREA)))
    out = pyr[-1][0] / np.maximum(pyr[-1][1], 1e-6)
    for pa, pw in reversed(pyr[:-1]):
        up = cv2.resize(out, (pa.shape[1], pa.shape[0]), interpolation=cv2.INTER_LINEAR)
        out = pa + up * (1 - np.clip(pw, 0, 1))
    return out


def limit_slope(a: np.ndarray, step: float) -> np.ndarray:
    """Raise the ground behind every drop until nothing is steeper than `step` per texel, so no part of the mesh
    can fold over another at the angles the camera reaches. Nearer surfaces keep their shape."""
    out = a.astype(np.float32).copy()
    diag = step * 1.41421
    k = np.ones((3, 3), np.uint8)
    cross = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    for _ in range(160):
        nxt = np.maximum(out, np.maximum(cv2.dilate(out, cross) - step, cv2.dilate(out, k) - diag))
        if float((nxt - out).max()) < 1e-5:
            break
        out = nxt
    return out


def align(d: np.ndarray, ref: np.ndarray, mask: np.ndarray) -> np.ndarray:
    a, b = np.polyfit(d[mask], ref[mask], 1)
    return a * d + b


def blue_noise(n: int = 128, sigma: float = 1.9, seed: int = 7) -> np.ndarray:
    """Void-and-cluster (Ulichney). Returns ranks normalised to [0, 1)."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(n)[:, None]
    fx = np.fft.fftfreq(n)[None, :]
    kern = np.exp(-2 * (np.pi**2) * (sigma**2) * (fx**2 + fy**2))  # Fourier transform of a Gaussian

    def energy(mask: np.ndarray) -> np.ndarray:
        return np.real(np.fft.ifft2(np.fft.fft2(mask.astype(np.float64)) * kern))

    total = n * n
    ones = int(total * 0.1)
    pattern = np.zeros((n, n), bool)
    pattern.flat[rng.choice(total, ones, replace=False)] = True
    # relax initial pattern
    for _ in range(total):
        e = energy(pattern)
        tight = np.unravel_index(np.argmax(np.where(pattern, e, -np.inf)), pattern.shape)
        pattern[tight] = False
        e = energy(pattern)
        void = np.unravel_index(np.argmin(np.where(~pattern, e, np.inf)), pattern.shape)
        if void == tight:
            pattern[tight] = True
            break
        pattern[void] = True
    rank = np.zeros((n, n), np.int64)
    proto = pattern.copy()
    p = proto.copy()
    for r in range(ones - 1, -1, -1):
        e = energy(p)
        tight = np.unravel_index(np.argmax(np.where(p, e, -np.inf)), p.shape)
        p[tight] = False
        rank[tight] = r
    p = proto.copy()
    for r in range(ones, total):
        e = energy(p)
        void = np.unravel_index(np.argmin(np.where(~p, e, np.inf)), p.shape)
        p[void] = True
        rank[void] = r
    return (rank.astype(np.float64) / total).astype(np.float32)


def shoulder(x: np.ndarray, knee: float = 0.6, top: float = 0.9) -> np.ndarray:
    """Linear below the knee, then rolls off towards `top` so highlights keep separation."""
    over = np.maximum(x - knee, 0.0)
    span = top - knee
    return np.where(x > knee, knee + span * (1 - np.exp(-over / span)), x)


def shade(tone, detail, nx, ny, light=(-0.5, -0.45, 0.85)) -> np.ndarray:
    # normals here are y-down (image rows), so a negative ly puts the light above, as at runtime
    """Numpy port of the runtime lighting (BUST_FS) for the static poster (directional key light)."""
    lx, ly, lz = light
    ln = np.sqrt(lx * lx + ly * ly + lz * lz)
    nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
    d = (nx * lx + ny * ly + nz * lz) / ln
    d = np.clip((d + 0.18) / 1.18, 0, 1)
    d = d * d * (3 - 2 * d)
    lit = 0.14 + 1.0 * d
    t = shoulder(tone * lit * 1.18, 0.5, 0.8)
    t = t + (detail - 0.5) * 0.6 * (0.45 + t)
    return np.clip(t, 0, 1)


def dither_ink(tone: np.ndarray, matte: np.ndarray, bn: np.ndarray) -> np.ndarray:
    """Index 0 is transparent, 1..6 are the inks. Same rule as inks() in glsl.ts."""
    h, w = tone.shape
    th = np.tile(bn, (h // bn.shape[0] + 1, w // bn.shape[1] + 1))[:h, :w]
    n = len(RAMP) - 1
    q = np.clip(np.floor(tone * n + th), 0, n).astype(np.uint8) + 1
    # silhouette dissolves into grain at the edge
    th2 = np.roll(th, (37, 61), axis=(0, 1))
    body = matte > (0.15 + 0.7 * th2)
    q[~body] = 0
    return q


def ink_image(q: np.ndarray) -> Image.Image:
    pal = [0, 0, 0] + [v for c in RAMP for v in c]
    im = Image.fromarray(q, mode="P")
    im.putpalette(pal + [0] * (768 - len(pal)))
    im.info["transparency"] = 0
    return im


def main() -> int:
    if not SRC.exists():
        print(f"missing source: {SRC}", file=sys.stderr)
        return 1
    OUT_GL.mkdir(parents=True, exist_ok=True)
    OUT_IMG.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)

    full = load_srgb(SRC)
    print("source", full.size)
    bust = full.crop(BUST_BOX)

    # --- matte -------------------------------------------------------------------------------
    raw = resize_f(cached("matte", bust, run_modnet), (TEX_W, TEX_H))  # subject matte, no fades
    # cover: what the dither shows. The lower body and the sides dissolve into grain (cover only, not depth)
    yy = np.linspace(0, 1, TEX_H, dtype=np.float32)[:, None]
    fade = np.clip((0.97 - yy) / (0.97 - 0.66), 0, 1)
    xx = np.linspace(0, 1, TEX_W, dtype=np.float32)[None, :]
    side = np.clip(np.minimum(xx, 1 - xx) / 0.09, 0, 1)
    matte = raw * (fade * fade * (3 - 2 * fade)) * (side * side * (3 - 2 * side))
    msk = raw > 0.5
    print("matte coverage", float(msk.mean()))

    rgb = np.asarray(bust.resize((TEX_W, TEX_H), Image.LANCZOS), dtype=np.float32) / 255.0
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722

    # --- depth ---------------------------------------------------------------------------------
    # Two maps with two jobs. GEOMETRY moves the mesh and casts shadows: it must be smooth, or thin things (curls,
    # shirt stripes, the glasses) turn into spikes when the head turns. RELIEF only bends the light (normals).
    d_lo = resize_f(cached("depth-lo", bust, lambda i: run_depth(i, (518, 644))), (TEX_W, TEX_H))
    d_hi = align(resize_f(cached("depth-hi", bust, lambda i: run_depth(i, (1036, 1288))), (TEX_W, TEX_H)), d_lo, msk)
    inside = cv2.erode((raw > 0.92).astype(np.float32), np.ones((5, 5), np.uint8))
    lo, hi = np.percentile(d_lo[msk], [1, 99.5])
    d_lo, d_hi = (d_lo - lo) / (hi - lo), (d_hi - lo) / (hi - lo)

    # continue the subject past its own outline: without this the depth falls off a cliff at the silhouette and
    # the last column of pixels is smeared across the drop. The matte does the cutting out, not the depth.
    solid = fill(0.5 * (d_lo + d_hi), inside)
    # opening removes ridges thinner than the brush (frames, single curls), the blur takes the steps it leaves
    brush = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * round(9 * K) + 1,) * 2)
    geo = gauss(cv2.morphologyEx(solid, cv2.MORPH_OPEN, brush), 4 * K)
    # the forearms sit far in front of the face: flatten that slope, spend the range on the head
    wide = gauss(geo, 70 * K)
    geo = 0.32 * wide + (geo - wide) * 1.7
    # and turn the outline away from the viewer, so the head reads as round
    dist = cv2.distanceTransform((raw > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    geo = geo - 0.16 * gauss(np.exp(-dist / (22 * K)), 5 * K)
    geo = limit_slope(geo, 0.0042)
    geo = gauss(geo, 2 * K)
    lo, hi = np.percentile(geo[msk], [0.5, 99.8])
    geo = np.clip((geo - lo) / (hi - lo + 1e-6), 0, 1)

    # relief: a tight face crop gives the features real resolution; keep only its middle frequencies
    bw, bh = bust.size
    fx0, fy0, fx1, fy1 = (int(FACE_BOX[0] * bw), int(FACE_BOX[1] * bh), int(FACE_BOX[2] * bw), int(FACE_BOX[3] * bh))
    face = bust.crop((fx0, fy0, fx1, fy1))
    fw, fh = face.size
    d_face_c = cached("depth-face", face, lambda i: run_depth(i, (840, 14 * round(840 * fh / fw / 14))))
    tx0, ty0 = round(fx0 / bw * TEX_W), round(fy0 / bh * TEX_H)
    tx1, ty1 = round(fx1 / bw * TEX_W), round(fy1 / bh * TEX_H)
    fmask = np.zeros_like(d_lo)
    fmask[ty0:ty1, tx0:tx1] = 1
    d_face = d_hi.copy()
    d_face[ty0:ty1, tx0:tx1] = resize_f(d_face_c, (tx1 - tx0, ty1 - ty0))
    al = align(d_face, d_hi, (fmask > 0) & msk)
    d_face = np.where(fmask > 0, al, d_hi)
    fmask = gauss(cv2.erode(fmask, np.ones((37, 37), np.uint8)), 10 * K)

    def band(d: np.ndarray) -> np.ndarray:
        f = fill(d, inside)
        # soft limit: the big steps (jaw against hair) would otherwise print as outlines
        return 0.022 * np.tanh((gauss(f, 1.1 * K) - gauss(f, 9 * K)) / 0.022)

    relief = (band(d_hi) * (1 - fmask) + band(d_face) * fmask) * raw
    # a little of the photograph's own texture (strands, brows, lips, stubble), but not the shirt's stripes
    shirt = gauss(np.clip((rgb[..., 2] - rgb[..., 0] - 0.05) * 9, 0, 1), 4 * K)
    micro = (gauss(lum, 1.1 * K) - gauss(lum, 5.0 * K)) * raw * (1 - shirt)
    gy, gx = np.gradient(geo * 62.0 * K + relief * 30.0 * K + micro * 2.0 * K)
    nrm = np.sqrt(gx * gx + gy * gy + 1.0)
    nx, ny = -gx / nrm, -gy / nrm
    print("steepest geometry, depth per texel", float(np.hypot(*np.gradient(geo)).max()).__round__(4))

    # --- tone: an albedo with the photo's own lighting partly removed ----------------------------
    # clean the edge first: half-covered cells and the gaps between curls still hold the bright garden. Take the
    # nearest solid subject tone there instead (skin is exempt: an ear can sit close to the outline)
    near = fill(lum, (raw > 0.97) & (lum < 0.3) & (yy < 0.6))
    skin = gauss(np.clip((rgb[..., 0] / (rgb[..., 1] + 0.02) - 1.2) * 8, 0, 1), 1.5 * K)
    rim = np.exp(-cv2.distanceTransform((raw > 0.97).astype(np.uint8), cv2.DIST_L2, 5) / (7 * K))
    rim = np.clip(rim * 1.3, 0, 1) * (1 - skin) * np.clip((0.56 - yy) / 0.03, 0, 1)
    lum = lum + (np.minimum(lum, near + 0.012) - lum) * rim
    lum_s = gauss(lum, 0.7 * K)
    # light estimated from the subject only, so the bright garden does not leave a halo round the hair
    delit = lum_s / (gauss(fill(lum_s, inside), 34 * K) + 0.25)
    clahe = cv2.createCLAHE(clipLimit=1.3, tileGridSize=(4, 5))
    loc = clahe.apply((np.clip(delit / (np.percentile(delit[msk], 99.7) + 1e-6), 0, 1) * 255).astype(np.uint8)).astype(np.float32) / 255
    loc = 0.45 * loc + 0.55 * np.clip(delit / np.percentile(delit[msk], 99.7), 0, 1.1)
    # recesses (eye sockets, under the nose and jaw) read a touch darker
    cav = np.clip(relief * 9.0 + (geo - gauss(geo, 9 * K)) * 5.0, -0.8, 0.35)
    alb = loc * (1 + 0.45 * cav)
    # distribute into the inks: shadows -> ink, most of the face in lime, only true highlights cream
    # (the top of the range is set on the skin, so cheeks and forehead keep their modelling)
    p2, p50 = np.percentile(alb[msk], [2, 50])
    f50, f97 = np.percentile(alb[msk & (skin > 0.6)], [55, 97])
    alb = np.interp(alb, [p2, p50, max(f50, p50 + 0.02), f97, f97 * 1.25], [0.05, 0.44, 0.58, 0.8, 0.9])
    tone = np.clip(alb, 0, 1)
    detail = np.clip(0.5 + (lum_s - gauss(lum_s, 3.0 * K)) * 2.2, 0, 1)
    print("tone pct (subject)", np.percentile(tone[msk], [5, 25, 50, 75, 95]).round(2))

    # background colours (palette check): mean of the defocused foliage outside the matte
    bg = rgb[matte < 0.05]
    dark = bg[bg.mean(1) < np.percentile(bg.mean(1), 40)]
    print("background mean sRGB", (bg.mean(0) * 255).round(), "darker foliage", (dark.mean(0) * 255).round())

    # --- write textures ---------------------------------------------------------------------
    def u8(a: np.ndarray) -> np.ndarray:
        return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

    # five greyscale layers stacked in one image. Not packed into R, G and B: lossy WebP shares colour between
    # neighbouring pixels, which smears one map into the next.
    layers = [tone, matte, detail, nx * 0.5 + 0.5, ny * 0.5 + 0.5]
    clean_save(Image.fromarray(np.concatenate([u8(a) for a in layers], 0)).convert("RGB"), OUT_GL / "bust-maps.webp", quality=90, method=6)
    # geometry: 12 bits, lossless (8 bits shows up as terraces across the cheeks). R = high byte, G = low nibble
    g12 = np.round(np.clip(resize_f(geo, (GEO_W, GEO_H)), 0, 1) * 4095).astype(np.uint16)
    clean_save(Image.fromarray(np.stack([(g12 >> 4).astype(np.uint8), ((g12 & 15) << 4).astype(np.uint8), np.zeros_like(g12, np.uint8)], -1), "RGB"), OUT_GL / "bust-depth.webp", lossless=True, quality=100, method=6)

    nimg = np.stack([u8(nx * 0.5 + 0.5), u8(ny * 0.5 + 0.5), np.full_like(u8(nx), 200)], -1)
    review = np.concatenate([np.stack([u8(tone)] * 3, -1), np.stack([u8(detail)] * 3, -1), np.stack([u8(geo)] * 3, -1), nimg], 1)
    Image.fromarray(review).save(WORK / "bust-textures.png")

    bn_path = OUT_GL / "bluenoise.png"
    if bn_path.exists():
        bn = np.asarray(Image.open(bn_path), dtype=np.float32) / 256.0
    else:
        print("generating blue noise (once)...")
        bn = blue_noise(128)
        clean_save(Image.fromarray((bn * 256).astype(np.uint8), "L"), bn_path, optimize=True)

    # --- colour photos (published) ----------------------------------------------------------
    clean_save(bust.resize((1200, 1500), Image.LANCZOS), OUT_IMG / "bust-photo.jpg", quality=86, optimize=True, progressive=True)
    if ABOUT_SRC:
        about = load_srgb(PRIVATE / ABOUT_SRC).crop(ABOUT_BOX)
        clean_save(about.resize((1500, 2000), Image.LANCZOS), OUT_IMG / "about.jpg", quality=86, optimize=True, progressive=True)

    # --- posters: cells per bust width ------------------------------------------------------
    shaded = shade(tone, detail, nx, ny)
    variants = {}
    for cells in (160, 224, 320):
        ch = cells * TEX_H // TEX_W
        t = resize_f(shaded, (cells, ch))
        m = resize_f(matte, (cells, ch))
        q = dither_ink(t, m, bn)
        im = ink_image(q)
        clean_save(im, OUT_GL / f"poster-{cells}.png", optimize=True, transparency=0)
        variants[cells] = im
    # review contact sheet (private): posters on the site background, scaled up crisp
    sheet = Image.new("RGB", (3 * 520 + 40, 650 + 20), (40, 80, 58))
    for i, (cells, im) in enumerate(variants.items()):
        rgba = im.convert("RGBA")
        scale = max(1, 500 // cells)
        rgba = rgba.resize((cells * scale, rgba.height * scale), Image.NEAREST)
        rgba = rgba.resize((500, 500 * rgba.height // rgba.width), Image.NEAREST)
        sheet.paste(rgba, (10 + i * 530, 10), rgba)
    sheet.save(WORK / "poster-contact-sheet.png")

    meta = {
        "texture": [TEX_W, TEX_H],
        "bust_box": BUST_BOX,
        "about_box": ABOUT_BOX,
        "models": {
            "depth": "onnx-community/depth-anything-v2-small (Apache-2.0)",
            "matte": "Xenova/modnet (Apache-2.0)",
        },
    }
    (WORK / "bust-build.json").write_text(json.dumps(meta, indent=2))
    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
