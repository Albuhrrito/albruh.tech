"""Portrait -> dithered bust assets. Runs fully offline.

Inputs come from the private folder outside the repo (ALBRUH_PRIVATE or the untracked .albruh.local.json):
  <private>/<portrait>                                   the source photograph ("portrait" key, or ALBRUH_PORTRAIT)
  <private>/models/onnx-community__depth-anything-v2-small/onnx/model.onnx  (Apache-2.0)
  <private>/models/Xenova__modnet/onnx/model.onnx                          (Apache-2.0)

Public outputs (metadata-free): public/gl/bust-tone.png, bust-geo.png, bluenoise.png, poster-*.png,
src/assets/portrait/bust-photo.jpg and about.jpg. Review artefacts go to <private>/work/ only.

Run:  python -I scripts/bust/build_bust.py
"""
from __future__ import annotations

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
MODELS = PRIVATE / "models"
WORK = PRIVATE / "work"
OUT_GL = ROOT / "public" / "gl"
OUT_IMG = ROOT / "src" / "assets" / "portrait"

# Crop boxes in source pixels (5152 x 7728). Bust: 4:5 head-and-shoulders ending above the forearms.
BUST_BOX = (1180, 1650, 3820, 4950)
ABOUT_BOX = (450, 1250, 4750, 6983)  # 3:4, includes crossed arms and foliage

TEX_W, TEX_H = 512, 640
# face pass, as fractions of the bust crop
FACE_BOX = (0.27, 0.07, 0.73, 0.55)

PALETTE = {
    "ink": (15, 31, 22),
    "lime": (197, 221, 106),
    "cream": (233, 227, 207),
}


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


def gauss(a: np.ndarray, radius: float) -> np.ndarray:
    return cv2.GaussianBlur(a.astype(np.float32), (0, 0), sigmaX=radius, borderType=cv2.BORDER_REFLECT)


def resize_f(a: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    interp = cv2.INTER_AREA if size[0] < a.shape[1] else cv2.INTER_CUBIC
    return cv2.resize(a.astype(np.float32), size, interpolation=interp)


def box(a: np.ndarray, r: int) -> np.ndarray:
    return cv2.boxFilter(a.astype(np.float32), -1, (2 * r + 1, 2 * r + 1), borderType=cv2.BORDER_REFLECT)


def guided(guide: np.ndarray, src: np.ndarray, r: int, eps: float) -> np.ndarray:
    """He et al. guided filter: smooths src while keeping the edges present in guide."""
    mi, ms = box(guide, r), box(src, r)
    cov = box(guide * src, r) - mi * ms
    var = box(guide * guide, r) - mi * mi
    a = cov / (var + eps)
    b = ms - a * mi
    return box(a, r) * guide + box(b, r)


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


def shade(tone, detail, depth, nx, ny, light=(-0.5, -0.45, 0.85)) -> np.ndarray:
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
    """4 inks: 0 transparent, 1 ink, 2 lime, 3 cream. Same rule as composite.frag."""
    h, w = tone.shape
    th = np.tile(bn, (h // bn.shape[0] + 1, w // bn.shape[1] + 1))[:h, :w]
    q = np.clip(np.floor(tone * 2.0 + th), 0, 2).astype(np.uint8) + 1
    # silhouette dissolves into grain at the edge
    th2 = np.roll(th, (37, 61), axis=(0, 1))
    body = matte > (0.15 + 0.7 * th2)
    q[~body] = 0
    return q


def ink_image(q: np.ndarray) -> Image.Image:
    pal = [0, 0, 0] + list(PALETTE["ink"]) + list(PALETTE["lime"]) + list(PALETTE["cream"])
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
    about = full.crop(ABOUT_BOX)

    # --- matte -------------------------------------------------------------------------------
    raw = resize_f(run_modnet(bust), (TEX_W, TEX_H))  # subject matte, no fades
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

    # --- depth: three passes fused -------------------------------------------------------------
    # whole bust at two scales, plus a tight face crop so the features get real resolution
    d_lo = resize_f(run_depth(bust, (518, 644)), (TEX_W, TEX_H))
    d_hi = align(resize_f(run_depth(bust, (1036, 1288)), (TEX_W, TEX_H)), d_lo, msk)
    bw, bh = bust.size
    fx0, fy0, fx1, fy1 = (int(FACE_BOX[0] * bw), int(FACE_BOX[1] * bh), int(FACE_BOX[2] * bw), int(FACE_BOX[3] * bh))
    face = bust.crop((fx0, fy0, fx1, fy1))
    fw, fh = face.size
    tw = 14 * round(840 / 14)
    th = 14 * round(840 * fh / fw / 14)
    d_face_c = run_depth(face, (tw, th))
    # place the face pass into texture space
    tx0, ty0 = round(fx0 / bw * TEX_W), round(fy0 / bh * TEX_H)
    tx1, ty1 = round(fx1 / bw * TEX_W), round(fy1 / bh * TEX_H)
    d_face = d_hi.copy()
    d_face[ty0:ty1, tx0:tx1] = resize_f(d_face_c, (tx1 - tx0, ty1 - ty0))
    fmask = np.zeros_like(d_lo)
    fmask[ty0:ty1, tx0:tx1] = 1
    inner = (fmask > 0) & msk
    # fit the crop pass to d_hi inside the box, and only replace the box: outside stays exactly d_hi
    d_face_al = align(d_face, d_hi, inner)
    d_face = d_hi.copy()
    d_face[ty0:ty1, tx0:tx1] = d_face_al[ty0:ty1, tx0:tx1]
    fmask = gauss(cv2.erode(fmask, np.ones((25, 25), np.uint8)), 10)

    # low frequencies from the whole-bust pass, edge-aware so the jaw, hair and collar stay crisp
    base = guided(lum, gauss(d_lo, 3), 10, 2e-3)
    det_hi = d_hi - gauss(d_hi, 6)
    det_face = d_face - gauss(d_face, 6)
    depth = base + det_hi * 0.8 * (1 - fmask) + det_face * 1.1 * fmask
    # the crossed arms sit far in front of the face; compress that large-scale slope so the
    # relief budget goes to the head's own forms (brow, nose, cheeks, jaw)
    big = guided(lum, gauss(depth, 30), 16, 5e-3)
    depth = 0.4 * big + (depth - big) * 1.6
    lo, hi = np.percentile(depth[msk], [1, 99.5])
    depth = np.clip((depth - lo) / (hi - lo + 1e-6), 0, 1)
    # volume prior: soft inflation from the matte rounds the silhouette instead of a cliff edge
    infl = gauss(raw, 14)
    infl = np.clip(infl / (infl.max() + 1e-6), 0, 1) ** 0.5
    depth = (0.78 * depth + 0.22 * infl) * np.clip(gauss(raw, 2.5) * 1.1, 0, 1)
    depth = guided(lum, depth, 2, 1e-3)
    depth = np.clip(depth, 0, 1)

    # normals: geometry from depth, plus a gentle micro-relief from luminance (brows, nose, lips, beard)
    micro = (gauss(lum, 1.0) - gauss(lum, 5.0)) * raw
    gy, gx = np.gradient(depth * 34.0 + micro * 2.2)
    nrm = np.sqrt(gx * gx + gy * gy + 1.0)
    nx, ny = -gx / nrm, -gy / nrm

    # --- tone: an albedo with the photo's own lighting partly removed ----------------------------
    lum_s = gauss(lum, 0.8)
    delit = lum_s / (gauss(lum_s, 34) + 0.25)
    clahe = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(6, 8))
    loc = clahe.apply((np.clip(delit / (delit[msk].max() + 1e-6), 0, 1) * 255).astype(np.uint8)).astype(np.float32) / 255
    # baked cavity occlusion from the depth (eye sockets, under the nose and jaw read as recessed)
    cav = np.clip((depth - gauss(depth, 9)) * 6.0, -1, 0.4)
    alb = loc * (1 + 0.55 * cav)
    # distribute into the inks: shadows -> ink, most of the face in lime, only true highlights cream
    p = np.percentile(alb[msk], [2, 50, 98])
    alb = np.interp(alb, p, [0.06, 0.5, 0.82])
    tone = np.clip(alb, 0, 1)
    detail = np.clip(0.5 + (lum_s - gauss(lum_s, 3.0)) * 2.2, 0, 1)
    print("tone pct (subject)", np.percentile(tone[msk], [5, 25, 50, 75, 95]).round(2))

    # background colours (palette check): mean of the defocused foliage outside the matte
    bg = rgb[matte < 0.05]
    dark = bg[bg.mean(1) < np.percentile(bg.mean(1), 40)]
    print("background mean sRGB", (bg.mean(0) * 255).round(), "darker foliage", (dark.mean(0) * 255).round())

    # --- write textures ---------------------------------------------------------------------
    def u8(a: np.ndarray) -> np.ndarray:
        return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

    tone_img = np.stack([u8(tone), u8(matte), u8(detail)], -1)
    clean_save(Image.fromarray(tone_img, "RGB"), OUT_GL / "bust-tone.png", optimize=True)
    geo_img = np.stack([u8(depth), u8(nx * 0.5 + 0.5), u8(ny * 0.5 + 0.5)], -1)
    clean_save(Image.fromarray(geo_img, "RGB"), OUT_GL / "bust-geo.png", optimize=True)

    review = np.concatenate([np.stack([u8(tone)] * 3, -1), np.stack([u8(detail)] * 3, -1), np.stack([u8(depth)] * 3, -1), geo_img], 1)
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
    clean_save(about.resize((1500, 2000), Image.LANCZOS), OUT_IMG / "about.jpg", quality=86, optimize=True, progressive=True)

    # --- posters: cells per bust width ------------------------------------------------------
    shaded = shade(tone, detail, depth, nx, ny)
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
