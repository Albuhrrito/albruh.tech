"""Open Graph card and favicons, built from the public dithered poster (never from the raw photo).

Run:  python -I scripts/bust/make_og.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "public"
FONTS = Path("C:/Windows/Fonts")


def gradient(w: int, h: int) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w * 0.68, h * 0.2
    d = np.sqrt(((xx - cx) / (w * 1.1)) ** 2 + ((yy - cy) / (h * 0.95)) ** 2)
    stops = [(0.0, (51, 94, 66)), (0.38, (40, 80, 58)), (0.72, (26, 53, 38)), (1.0, (17, 36, 26))]
    out = np.zeros((h, w, 3), np.float32)
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        t = np.clip((d - a) / (b - a), 0, 1)[..., None]
        m = ((d >= a) & (d <= b))[..., None]
        out = np.where(m, np.array(ca) * (1 - t) + np.array(cb) * t, out)
    out = np.where((d > 1.0)[..., None], np.array(stops[-1][1], np.float32), out)
    noise = np.random.default_rng(1).normal(0, 1.2, out.shape)
    return Image.fromarray(np.clip(out + noise, 0, 255).astype(np.uint8), "RGB")


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for n in (name, "georgia.ttf", "arial.ttf"):
        p = FONTS / n
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def clean(im: Image.Image, path: Path, **kw):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.frombytes(im.mode, im.size, im.tobytes()).save(path, **kw)


def main():
    W, H = 1200, 630
    og = gradient(W, H).convert("RGBA")
    poster = Image.open(PUB / "gl" / "poster-320.png").convert("RGBA")
    scale = 2
    poster = poster.resize((poster.width * scale, poster.height * scale), Image.NEAREST)
    og.alpha_composite(poster, (W - poster.width - 40, H - poster.height + 40))
    d = ImageDraw.Draw(og)
    cream, lime = (233, 227, 207, 255), (197, 221, 106, 255)
    d.text((64, 70), "ALBERT YOUSSEF  ·  AI SOFTWARE ENGINEER", font=font("consola.ttf", 20), fill=lime)
    serif, serif_i = font("georgia.ttf", 64), font("georgiai.ttf", 64)
    lines = [("Albert Youssef builds", serif), ("AI software that turns", serif), ("plain English into", serif)]
    y = 140
    for text, f in lines:
        d.text((64, y), text, font=f, fill=cream)
        y += 76
    d.text((64, y), "working", font=serif_i, fill=cream)
    d.text((64 + d.textlength("working", font=serif_i), y), " code.", font=serif, fill=cream)
    d.text((64, H - 70), "albruh.tech", font=font("consola.ttf", 22), fill=cream)
    clean(og.convert("RGB"), PUB / "og" / "home.png", optimize=True)

    # favicons: the nav mark (lime square, cream offset) on deep green
    for size, name in ((32, "favicon-32.png"), (192, "favicon-192.png"), (180, "apple-touch-icon.png")):
        im = Image.new("RGB", (size, size), (17, 36, 26))
        dd = ImageDraw.Draw(im)
        s = round(size * 0.42)
        o = round(size * 0.14)
        x0 = (size - s - o) // 2
        dd.rectangle([x0 + o, x0 + o, x0 + o + s, x0 + o + s], fill=(233, 227, 207))
        dd.rectangle([x0, x0, x0 + s, x0 + s], fill=(197, 221, 106))
        clean(im, PUB / name, optimize=True)
    print("ok")


if __name__ == "__main__":
    main()
