"""Earth and Moon relief textures for the page backdrop. Runs offline.

Inputs, in <private>/source/earth/ (all derived from public-domain NASA imagery):
  topo.png    land elevation, equirectangular      water.png   water mask (white = water)
  night.jpg   night lights                         clouds.png  cloud cover (alpha)
  moonc.jpg   lunar relief

Outputs (greyscale, metadata-free):
  public/gl/earth.webp  2048 x 3072, three stacked maps: height, night lights, clouds
                        height: 0 = sea, 0.16..1 = land (lifted so the coastline is a real step)
  public/gl/moon.webp   768 x 384

Run:  python -I scripts/earth/build_earth.py
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
W, H = 2048, 1024


def private_dir() -> Path:
    cfg = ROOT / ".albruh.local.json"
    p = os.environ.get("ALBRUH_PRIVATE") or (json.loads(cfg.read_text(encoding="utf8")).get("private") if cfg.exists() else None)
    if not p or not Path(p).exists():
        raise SystemExit("private folder not configured: set ALBRUH_PRIVATE or .albruh.local.json")
    return Path(p)


def read(path: Path, flags: int = cv2.IMREAD_UNCHANGED) -> np.ndarray:
    im = cv2.imdecode(np.fromfile(str(path), np.uint8), flags)
    if im is None:
        raise SystemExit(f"cannot read {path.name}")
    return im


def fit(a: np.ndarray, size=(W, H)) -> np.ndarray:
    return cv2.resize(a.astype(np.float32), size, interpolation=cv2.INTER_AREA if a.shape[1] > size[0] else cv2.INTER_CUBIC)


def write(path: Path, a: np.ndarray, quality: int) -> None:
    u8 = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    ok, buf = cv2.imencode(".webp", cv2.cvtColor(u8, cv2.COLOR_GRAY2BGR), [cv2.IMWRITE_WEBP_QUALITY, quality])
    assert ok
    path.write_bytes(buf.tobytes())
    print(path.name, u8.shape[::-1], len(buf) // 1024, "KB")


def main() -> None:
    src = private_dir() / "source" / "earth"
    topo = fit(read(src / "topo.png", cv2.IMREAD_GRAYSCALE)) / 255
    land = 1 - fit(read(src / "water.png", cv2.IMREAD_GRAYSCALE)) / 255
    # rivers and small lakes are below the resolution of the relief: close them
    land = cv2.morphologyEx(np.clip(land, 0, 1), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    land = np.clip((cv2.GaussianBlur(land, (0, 0), 0.8) - 0.35) / 0.3, 0, 1)
    height = land * (0.16 + 0.84 * np.clip(topo, 0, 1) ** 0.62)

    night = read(src / "night.jpg", cv2.IMREAD_COLOR).astype(np.float32)
    warm = night[..., 2] - 0.42 * night[..., 0]  # city light is the only warm thing in the picture
    lights = np.clip(cv2.GaussianBlur(np.clip(warm / 60, 0, 1), (0, 0), 1.2) * 1.9, 0, 1)
    lights = np.clip(fit(lights), 0, 1) ** 0.8

    alpha = fit(read(src / "clouds.png")[..., 3]) / 255
    clouds = np.clip((alpha - 0.16) / 0.72, 0, 1)

    write(ROOT / "public/gl/earth.webp", np.concatenate([height, lights, clouds], 0), 84)
    moon = fit(read(src / "moonc.jpg", cv2.IMREAD_GRAYSCALE), (768, 384)) / 255
    write(ROOT / "public/gl/moon.webp", moon, 64)


if __name__ == "__main__":
    main()
