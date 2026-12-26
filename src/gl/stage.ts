/* One persistent WebGL2 canvas for the whole site. It lives on <html> (outside the body the client
   router swaps), sits BEHIND the page, and renders at dither-cell resolution. Every frame it draws the
   backdrop (the relief Earth, see earth.ts) and then, over it, the DOM "slots":
     <div data-gl="bust">                      the portrait (hero)
     <div data-gl="specimen" data-specimen="W03">   a procedural specimen
   Static posters sit inside every slot; they fade out only once the slot has really been drawn. */
import { BUST_FS, BUST_VS, FULL_VS, PRELUDE, RIPPLE_FS } from './glsl';
import { EARTH_FS, HOME, PATH_FS, PATH_VS, POSES, POSES_NARROW, apply, globeMatrix, mixPose, pathPoints, subsolar, type Pose, type V3 } from './earth';
import { specimenCamera, specimenSource } from './specimens';
import { trackProgress } from '../scripts/track';

type Prog = { prog: WebGLProgram; vs: WebGLShader; fs: WebGLShader; linked: boolean | null; u: Map<string, WebGLUniformLocation | null> };
type Slot = {
  el: HTMLElement;
  kind: 'bust' | 'specimen';
  spec: string;
  prev: string;
  morphAt: number;
  from: DOMRect | null;
  fromAt: number;
  drawn: boolean;
};
type Ripple = { x: number; y: number; t0: number; el: HTMLElement };

/* Palette: read from the CSS custom properties, so the page and the 3D always agree (even mid-transition). */
const RAMP_VARS = ['--ink', '--r1', '--r2', '--r3', '--lime', '--cream'];
const parseColor = (v: string): V3 => {
  const h = v.trim().match(/^#([0-9a-f]{6})$/i);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16) / 255) as V3;
  const n = v.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return [n[0] / 255, n[1] / 255, n[2] / 255];
};
const MORPH_MS = 900;
const BLEED = 1.24;
const DOCK_MS = 750;
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clampN = (x: number) => Math.min(0.95, Math.max(-0.95, x));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

declare global {
  interface Window {
    __albruhStage?: Stage | null;
  }
}

export class Stage {
  static boot(): Stage | null {
    if (window.__albruhStage !== undefined) return window.__albruhStage;
    let s: Stage | null = null;
    try {
      s = new Stage();
    } catch (e) {
      console.warn('[stage] disabled:', e);
      s = null;
    }
    window.__albruhStage = s;
    return s;
  }

  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private progs = new Map<string, Prog>();
  private blueTex: WebGLTexture | null = null;
  private mapsTex: WebGLTexture | null = null;
  private geoTex: WebGLTexture | null = null;
  private photoTex: WebGLTexture | null = null;
  private photoEl: HTMLImageElement | null = null;
  private earthTex: WebGLTexture | null = null;
  private earthW = 2048;
  private moonTex: WebGLTexture | null = null;
  private pathVao: WebGLVertexArrayObject | null = null;
  private pathCount = 0;
  private ramp = new Float32Array(18);
  private hot: V3 = [1, 1, 1];
  private paletteUntil = Infinity;
  private zones: { el: HTMLElement; pose: string; at: HTMLElement | null }[] = [];
  private pinEl: HTMLElement | null = null;
  private turn = 0;                 // accumulated spin, degrees
  private drag = { on: false, lon: 0, lat: 0, vLon: 0, x: 0, y: 0 };
  private sway = [0, 0];            // damped pointer, -1..1
  private sunV: V3 = [-0.6, 0.45, 0.6];
  private damage = 0;
  private fit = [1, 1];
  private lastFrame = 0;
  private lastInput = 0;
  private skip = false;
  private fade = 0;                 // backdrop fade-in once its textures arrive
  private geo: Float32Array | null = null;
  private geoSize = [256, 320];
  private bustVao: WebGLVertexArrayObject | null = null;
  private bustCount = 0;
  private emptyVao: WebGLVertexArrayObject | null = null;
  private bustAssets: Promise<void> | null = null;
  private slots: Slot[] = [];
  private snapshot = new Map<string, DOMRect>();
  private ripples: Ripple[] = [];
  private W = 1;
  private H = 1;
  private k = 2;
  private kBase = 2;
  private dpr = 1;
  private cssCell = 1;
  private px = -1;
  private py = -1;
  private pointerAt = -1e9;
  private pointerIn = false;
  private virtual = false;           // the pointer is the phone's tilt, not a finger or a mouse
  private level = [0, 45];
  private orbit = [0, 0];
  private light = [-0.4, 0.4, 0.6];
  private click = { depth: 0, t0: -1e9 };
  private raf = 0;
  private t0 = performance.now();
  private running = true;
  private dead = false;
  private frameTimes: number[] = [];
  private stepSpan = 0;
  private governed = false;
  private visible = true;
  private ac = new AbortController();
  private io: IntersectionObserver | null = null;
  private still = /[?&]still\b/.test(location.search);

  private constructor() {
    const canvas = document.createElement('canvas');
    canvas.id = 'gl-stage';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: true,
      stencil: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('no webgl2');
    this.canvas = canvas;
    this.gl = gl;
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    document.documentElement.appendChild(canvas);

    const signal = this.ac.signal;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.teardown('context lost');
    }, { signal });

    const coarse = matchMedia('(pointer: coarse)').matches;
    if (coarse) addEventListener('deviceorientation', this.onTilt, { signal });
    this.resize();
    addEventListener('resize', this.onResize, { passive: true, signal });
    addEventListener('pointermove', this.onMove, { passive: true, signal });
    addEventListener('pointerdown', this.onDown, { passive: true, signal });
    // the loop idles when nothing is on screen; any scroll wakes it again
    addEventListener('scroll', () => { this.lastInput = performance.now(); this.loop(); }, { passive: true, signal });
    addEventListener('albruh:palette', () => { this.paletteUntil = performance.now() + 1200; this.loop(); }, { signal });
    addEventListener('albruh:damage', (e) => { this.damage = (e as CustomEvent<number>).detail; this.lastInput = performance.now(); this.loop(); }, { signal });
    addEventListener('pointermove', this.onDrag, { passive: true, signal });
    for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, () => (this.drag.on = false), { signal });
    document.documentElement.addEventListener('pointerleave', () => (this.pointerIn = false), { signal });
    document.addEventListener('visibilitychange', () => {
      this.visible = !document.hidden;
      if (this.visible) this.loop();
    }, { signal });
    this.io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) this.loop(); }, { rootMargin: '40px' });

    this.emptyVao = gl.createVertexArray();
    this.readPalette();
    this.loadBlue();
    this.loadEarth();
    this.loop();
  }

  private readPalette() {
    const cs = getComputedStyle(document.documentElement);
    RAMP_VARS.forEach((v, i) => this.ramp.set(parseColor(cs.getPropertyValue(v)), i * 3));
    this.hot = parseColor(cs.getPropertyValue('--lime-hot'));
  }

  /* ---------------------------------------------------------------- lifecycle (router) */
  scan() {
    if (this.dead) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-gl]'));
    const now = performance.now();
    this.slots = els.map((el) => {
      const kind = el.dataset.gl === 'bust' ? 'bust' : 'specimen';
      const spec = el.dataset.specimen ?? '';
      const key = kind === 'bust' ? 'bust' : `specimen:${spec}`;
      const from = this.snapshot.get(key) ?? null;
      return { el, kind, spec, prev: '', morphAt: -1e9, from, fromAt: now, drawn: false } as Slot;
    });
    this.snapshot.clear();
    this.zones = Array.from(document.querySelectorAll<HTMLElement>('[data-earth]')).map((el) => ({ el, pose: el.dataset.earth!, at: el.querySelector<HTMLElement>('[data-earth-at]') }));
    this.pinEl = document.querySelector<HTMLElement>('[data-earth-pin]');
    this.damage = 0;
    this.drag = { on: false, lon: 0, lat: 0, vLon: 0, x: 0, y: 0 };
    document.querySelectorAll<HTMLElement>('[data-earth-drag]').forEach((el) => {
      el.onpointerdown = (e) => {
        if (e.button !== 0) return;
        Object.assign(this.drag, { on: true, x: e.clientX, y: e.clientY, vLon: 0 });
      };
    });
    this.photoEl = document.querySelector<HTMLImageElement>('.hero__photo');
    if (this.photoTex) this.gl.deleteTexture(this.photoTex);
    this.photoTex = null;
    this.io?.disconnect();
    for (const s of this.slots) this.io?.observe(s.el);
    if (this.slots.some((s) => s.kind === 'bust')) this.ensureBust();
    this.loop();
  }

  beforeSwap() {
    this.snapshot.clear();
    for (const s of this.slots) {
      const key = s.kind === 'bust' ? 'bust' : `specimen:${s.spec}`;
      const r = s.el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) this.snapshot.set(key, r);
    }
    this.slots = [];
    this.zones = [];
    this.pinEl = null;
  }

  /* ---------------------------------------------------------------- input */
  private onResize = () => {
    this.resize();
    this.loop();
  };
  private onMove = (e: PointerEvent) => {
    this.px = e.clientX;
    this.py = e.clientY;
    this.pointerAt = performance.now();
    this.pointerIn = true;
    this.virtual = false;
    this.lastInput = this.pointerAt;
    this.loop();
  };
  /* On a phone, tilting the device moves the sun. It feeds the same pointer everything else follows; a finger on
     the screen takes over for a moment. iOS only sends these after the visitor allows it (effTiltPermission). */
  private onTilt = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    const now = performance.now();
    document.documentElement.classList.add('has-tilt');
    if (!this.virtual && now - this.pointerAt < 1500) return;
    const a = screen.orientation?.angle ?? 0;
    const [x, y] = a === 90 ? [e.beta, -e.gamma] : a === 270 ? [-e.beta, e.gamma] : [e.gamma, e.beta];
    // however the phone is being held is "level", and that adapts slowly
    if (!this.virtual) this.level = [x, y];
    this.level[0] += (x - this.level[0]) * 0.004;
    this.level[1] += (y - this.level[1]) * 0.004;
    const nx = innerWidth * (0.5 + 0.5 * clampN((x - this.level[0]) / 24)), ny = innerHeight * (0.42 + 0.5 * clampN((y - this.level[1]) / 28));
    if (Math.hypot(nx - this.px, ny - this.py) > 3 || !this.virtual) this.pointerAt = now;
    this.px = nx;
    this.py = ny;
    this.pointerIn = this.virtual = true;
    this.loop();
  };
  private onDrag = (e: PointerEvent) => {
    const d = this.drag;
    if (!d.on) return;
    const k = 0.28;
    d.vLon = -(e.clientX - d.x) * k;
    d.lon += d.vLon;
    d.lat = Math.max(-70, Math.min(50, d.lat + (e.clientY - d.y) * k));
    d.x = e.clientX;
    d.y = e.clientY;
  };
  private slotAt(x: number, y: number) {
    return this.slots.find((s) => {
      const r = s.el.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }
  private onDown = (e: PointerEvent) => {
    if (this.dead) return;
    const now = performance.now();
    // ripples only inside a drawing, never on the portrait or controls, and never across text
    const hit = this.slotAt(e.clientX, e.clientY);
    const onControl = (e.target as Element | null)?.closest?.('a,button,input,label,select,textarea,[role="slider"]');
    if (hit && hit.kind !== 'bust' && !onControl) {
      this.ripples.push({ x: e.clientX, y: e.clientY, t0: now, el: hit.el });
      if (this.ripples.length > 6) this.ripples.shift();
    }
    for (const s of this.slots) {
      if (s.kind !== 'bust' || !this.geo) continue;
      const r = s.el.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width;
      const v = (e.clientY - r.top) / r.height;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const [gw, gh] = this.geoSize;
      this.click = { depth: this.geo[Math.min(gh - 1, Math.floor(v * gh)) * gw + Math.min(gw - 1, Math.floor(u * gw))], t0: now };
    }
    this.loop();
  };

  private resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 3);
    // two device pixels per cell at 1x, finer grain on dense screens
    this.k = Math.max(this.kBase, Math.round(this.kBase * 0.75 * this.dpr));
    const devW = Math.round(innerWidth * this.dpr);
    const devH = Math.round(innerHeight * this.dpr);
    this.W = Math.max(1, Math.ceil(devW / this.k));
    this.H = Math.max(1, Math.ceil(devH / this.k));
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.cssCell = this.k / this.dpr;
    this.canvas.style.width = `${this.W * this.cssCell}px`;
    this.canvas.style.height = `${this.H * this.cssCell}px`;
  }

  /* ---------------------------------------------------------------- GL helpers */
  private compile(key: string, vsSrc: string, fsSrc: string): Prog {
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = mk(gl.VERTEX_SHADER, vsSrc);
    const fs = mk(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aUv');
    gl.bindAttribLocation(prog, 1, 'aKind');
    gl.linkProgram(prog);
    const p: Prog = { prog, vs, fs, linked: null, u: new Map() };
    this.progs.set(key, p);
    return p;
  }

  private ready(p: Prog | undefined): boolean {
    if (!p) return false;
    if (p.linked !== null) return p.linked;
    const gl = this.gl;
    if (this.parallel && !gl.getProgramParameter(p.prog, this.parallel.COMPLETION_STATUS_KHR)) return false;
    p.linked = !!gl.getProgramParameter(p.prog, gl.LINK_STATUS);
    if (!p.linked) {
      console.warn('[stage] link failed', gl.getProgramInfoLog(p.prog), gl.getShaderInfoLog(p.fs), gl.getShaderInfoLog(p.vs));
    }
    return p.linked;
  }

  private loc(p: Prog, name: string) {
    let l = p.u.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(p.prog, name);
      p.u.set(name, l);
    }
    return l;
  }

  private specimenProg(id: string): Prog | undefined {
    const key = `spec:${id}`;
    const have = this.progs.get(key);
    if (have) return have;
    const src = specimenSource(id);
    if (!src) return undefined;
    return this.compile(key, FULL_VS, PRELUDE + src);
  }

  private async bitmap(url: string) {
    const res = await fetch(url, { priority: 'low' } as RequestInit);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  private upload(bmp: ImageBitmap | HTMLImageElement, linear: boolean, repeat = false) {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    return tex;
  }

  /** Greyscale maps stacked in one image -> one array texture, one byte per texel, with its own mip chain. */
  private async layers(url: string, n: number, repeat = false) {
    const gl = this.gl;
    const bmp = await this.bitmap(url);
    const w = bmp.width, h = bmp.height / n;
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => createImageBitmap(bmp, 0, i * h, w, h, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
    if (this.dead) throw new Error('stage gone');
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.floor(Math.log2(Math.max(w, h))), gl.R8, w, h, n);
    parts.forEach((b, i) => {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, b);
      b.close();
    });
    bmp.close();
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { tex, w, h };
  }

  private async loadBlue() {
    try {
      this.blueTex = this.upload(await this.bitmap('/gl/bluenoise.png'), false, true);
      this.compile('ripple', FULL_VS, PRELUDE + RIPPLE_FS);
    } catch (e) {
      this.teardown(String(e));
    }
  }

  private async loadEarth() {
    const gl = this.gl;
    this.compile('earth', FULL_VS, PRELUDE + EARTH_FS);
    this.compile('path', PATH_VS, PRELUDE + PATH_FS);
    const pts = pathPoints();
    this.pathCount = pts.length / 6;
    this.pathVao = gl.createVertexArray();
    gl.bindVertexArray(this.pathVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    gl.bindVertexArray(null);
    try {
      const [earth, moon] = await Promise.all([this.layers('/gl/earth.webp', 3, true), this.bitmap('/gl/moon.webp')]);
      if (this.dead) return;
      this.moonTex = this.upload(moon, true, true);
      this.earthTex = earth.tex;
      this.earthW = earth.w;
      this.loop();
    } catch (e) {
      console.warn('[stage] earth assets', e); // the page still works, on its plain ground
    }
  }

  private ensureBust() {
    if (this.bustAssets) return;
    this.compile('bust', BUST_VS, PRELUDE + BUST_FS);
    this.bustAssets = (async () => {
      const [maps, geo] = await Promise.all([this.layers('/gl/bust-maps.webp', 5), this.bitmap('/gl/bust-depth.webp')]);
      const gl = this.gl;
      const gw = geo.width, gh = geo.height;
      const oc = new OffscreenCanvas(gw, gh);
      const cx = oc.getContext('2d', { willReadFrequently: true })!;
      cx.drawImage(geo, 0, 0);
      const px = cx.getImageData(0, 0, gw, gh).data;
      // 12 bits split over two channels; a float texture keeps the filtering smooth
      const depth = new Float32Array(gw * gh);
      for (let i = 0; i < depth.length; i++) depth[i] = (px[i * 4] * 16 + (px[i * 4 + 1] >> 4)) / 4095;
      this.geo = depth;
      this.geoSize = [gw, gh];
      this.geoTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.geoTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, gw, gh, 0, gl.RED, gl.FLOAT, depth);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
      this.mapsTex = maps.tex;
      // relief mesh; the surface is smooth, so it does not need to be dense
      const NX = 160, NY = 200;
      const uv = new Float32Array(NX * NY * 2);
      for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
        uv[(y * NX + x) * 2] = x / (NX - 1);
        uv[(y * NX + x) * 2 + 1] = y / (NY - 1);
      }
      const idx = new Uint32Array((NX - 1) * (NY - 1) * 6);
      let o = 0;
      for (let y = 0; y < NY - 1; y++) for (let x = 0; x < NX - 1; x++) {
        const a = y * NX + x, b = a + 1, c = a + NX, d = c + 1;
        idx.set([a, c, b, b, c, d], o);
        o += 6;
      }
      this.bustCount = idx.length;
      this.bustVao = gl.createVertexArray();
      gl.bindVertexArray(this.bustVao);
      const vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.loop();
    })().catch((e) => console.warn('[stage] bust assets', e));
  }

  /* ---------------------------------------------------------------- frame */
  private loop = () => {
    if (this.dead || !this.running || !this.visible) return;
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    this.raf = 0;
    if (this.dead) return;
    // nothing has moved for a while: the slow drift looks the same at half the frame rate
    this.skip = !this.skip && now - this.lastInput > 4000 && now > this.paletteUntil && !this.slots.some((s) => s.from || s.prev);
    if (this.skip) return this.loop();
    try {
      this.draw(now);
    } catch (e) {
      this.teardown(String(e));
      return;
    }
    this.govern(now);
    this.loop(); // the globe never stops turning
  };

  /* Slow machine: use coarser cells, one step at a time (at most two). If a step does not help, the display
     itself is slow (a 30 Hz panel, a battery saver), so take the step back and leave it. */
  private govern(now: number) {
    if (this.governed) return;
    if (now - this.lastInput > 3800) { this.frameTimes.length = 0; return; } // idling at half rate on purpose
    this.frameTimes.push(now);
    if (this.frameTimes.length < 90 || now - this.t0 < 3000) {
      if (this.frameTimes.length >= 90) this.frameTimes.shift();
      return;
    }
    const span = (this.frameTimes[this.frameTimes.length - 1] - this.frameTimes[0]) / (this.frameTimes.length - 1);
    this.frameTimes.length = 0;
    if (this.stepSpan) {
      if (span > this.stepSpan * 0.88) { this.kBase -= 1; this.governed = true; this.resize(); return; }
      if (this.kBase >= 4) { this.governed = true; return; }
    }
    if (span > 23) {
      this.stepSpan = span;
      this.kBase += 1;
      this.resize();
    }
  }

  private cellRect(r: DOMRect) {
    const c = this.cssCell;
    const x = Math.round(r.left / c);
    const w = Math.max(1, Math.round(r.width / c));
    const h = Math.max(1, Math.round(r.height / c));
    const yTop = Math.round(r.top / c);
    return { x, y: this.H - yTop - h, w, h };
  }

  private slotRect(s: Slot, now: number): DOMRect {
    const r = s.el.getBoundingClientRect();
    if (!s.from) return r;
    const t = clamp01((now - s.fromAt) / DOCK_MS);
    if (t >= 1) {
      s.from = null;
      return r;
    }
    const e = easeIO(t), f = s.from;
    return new DOMRect(f.left + (r.left - f.left) * e, f.top + (r.top - f.top) * e, f.width + (r.width - f.width) * e, f.height + (r.height - f.height) * e);
  }

  private draw(now: number) {
    const gl = this.gl;
    const time = this.still ? 4 : (now - this.t0) / 1000;
    gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.blueTex) return;
    if (now < this.paletteUntil) this.readPalette();
    if (this.paletteUntil === Infinity) this.paletteUntil = 0;
    this.drawBackdrop(time, now);

    let anyDrawn = false;
    const vh = innerHeight;
    let loupe: [number, number, number] = [0, 0, 0];
    let loupeEl: HTMLElement | null = null;

    for (const s of this.slots) {
      if (!s.el.isConnected) continue;
      // specimen swaps driven by the DOM (work cabinet)
      const want = s.el.dataset.specimen ?? '';
      if (s.kind === 'specimen' && want !== s.spec) {
        if (this.ready(this.specimenProg(want))) {
          s.prev = s.spec;
          s.spec = want;
          s.morphAt = now;
        }
      }
      const r = this.slotRect(s, now);
      if (r.width < 4) continue; // hidden at this screen size
      // compile a drawing's shader a screen ahead, not all of them at load
      if (s.kind === 'specimen' && r.top < vh * 2 && r.bottom > -vh) this.specimenProg(s.spec);
      if (r.bottom < -40 || r.top > vh + 40) continue;
      const cr = this.cellRect(r);
      gl.enable(gl.SCISSOR_TEST);
      const sx = Math.max(0, cr.x), sy = Math.max(0, cr.y);
      const sw = Math.min(this.W, cr.x + cr.w) - sx, sh = Math.min(this.H, cr.y + cr.h) - sy;
      if (sw <= 0 || sh <= 0) continue;
      gl.scissor(sx, sy, sw, sh);
      gl.viewport(cr.x, cr.y, cr.w, cr.h);

      const inside = this.pointerIn && this.px >= r.left && this.px <= r.right && this.py >= r.top && this.py <= r.bottom;
      const pn: [number, number] = inside ? [((this.px - r.left) / r.width) * 2 - 1, 1 - ((this.py - r.top) / r.height) * 2] : [9, 9];
      if (inside && s.kind === 'specimen' && !this.virtual) {
        loupe = [this.px / this.cssCell, this.H - this.py / this.cssCell, 64 / this.cssCell];
        loupeEl = s.el;
      }

      let ok = false;
      if (s.kind === 'bust') {
        // relief leans out of its frame: give it room, so the shoulders fade out instead of being cut
        const mx = Math.round(cr.w * (BLEED - 1) / 2), my = Math.round(cr.h * (BLEED - 1) / 2);
        gl.viewport(cr.x - mx, cr.y - my, cr.w + 2 * mx, cr.h + 2 * my);
        gl.scissor(cr.x - mx, cr.y - my, cr.w + 2 * mx, cr.h + 2 * my);
        this.fit = [cr.w / (cr.w + 2 * mx), cr.h / (cr.h + 2 * my)];
        ok = this.drawBust(s, pn, time, now);
      }
      else ok = this.drawSpecimen(s, cr, pn, time, now);
      if (ok) {
        anyDrawn = true;
        if (!s.drawn) {
          s.drawn = true;
          s.el.setAttribute('data-live', '');
        }
      }
    }

    // ripples + loupe ring, each scissored to its own plate so rings never cross text
    const rp = this.progs.get('ripple');
    this.ripples = this.ripples.filter((r) => now - r.t0 < 1200 && r.el.isConnected);
    const groups = new Set<HTMLElement>(this.ripples.map((r) => r.el));
    if (loupeEl) groups.add(loupeEl);
    if (groups.size && this.ready(rp)) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, this.W, this.H);
      gl.useProgram(rp!.prog);
      this.common(rp!, time);
      gl.uniform1f(this.loc(rp!, 'uCell'), this.cssCell);
      gl.bindVertexArray(this.emptyVao);
      for (const el of groups) {
        const cr = this.cellRect(el.getBoundingClientRect());
        const sx = Math.max(0, cr.x), sy = Math.max(0, cr.y);
        const sw = Math.min(this.W, cr.x + cr.w) - sx, sh = Math.min(this.H, cr.y + cr.h) - sy;
        if (sw <= 0 || sh <= 0) continue;
        gl.scissor(sx, sy, sw, sh);
        const arr = new Float32Array(24);
        this.ripples.filter((r) => r.el === el).forEach((r, i) => arr.set([r.x / this.cssCell, this.H - r.y / this.cssCell, (now - r.t0) / 1000, 1], i * 4));
        gl.uniform4fv(this.loc(rp!, 'uRipples'), arr);
        const l = el === loupeEl ? loupe : [0, 0, 0];
        gl.uniform3f(this.loc(rp!, 'uLoupe'), l[0], l[1], l[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    if (anyDrawn && !document.documentElement.classList.contains('gl-live')) document.documentElement.classList.add('gl-live');
  }

  /* ---------------------------------------------------------------- backdrop */
  private pose(): Pose {
    const narrow = innerWidth <= 980;
    const get = (z: { pose: string; at: HTMLElement | null }): Pose => {
      const n = z.pose, base = POSES[n] ?? POSES.page;
      const p = narrow ? { ...base, ...POSES_NARROW[n] } : base;
      if (!p.at || !z.at) return p;
      const r = z.at.getBoundingClientRect();
      if (!r.height) return p;
      return { ...p, x: (r.left + r.width * (0.5 + p.at[0])) / innerWidth, y: (r.top + r.height * (0.5 + p.at[1])) / innerHeight, r: (Math.min(r.height, r.width * 1.25) * p.at[2]) / innerHeight };
    };
    const vh = innerHeight, mid = vh * 0.62;
    let cur: Pose | null = null;
    for (const z of this.zones) {
      const top = z.el.getBoundingClientRect().top;
      if (!cur) cur = get(z);
      else {
        const t = smooth(-0.34 * vh, 0.34 * vh, mid - top);
        if (t <= 0) break;
        cur = mixPose(cur, get(z), t);
      }
    }
    return cur ?? get({ pose: 'page', at: null });
  }

  private drawBackdrop(time: number, now: number) {
    const gl = this.gl;
    const p = this.progs.get('earth');
    if (!this.earthTex || !this.moonTex || !this.ready(p)) return;
    const dt = this.lastFrame ? Math.min(0.1, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    this.fade = this.still ? 1 : Math.min(1, this.fade + dt / 0.9);
    const q = this.pose();
    const vh = innerHeight, c = this.cssCell;

    // pointer: a little parallax, and the sun
    const live = this.pointerIn && !this.still;
    const nx = live ? (this.px / innerWidth) * 2 - 1 : 0, ny = live ? 1 - (this.py / vh) * 2 : 0;
    const ease = 1 - Math.exp(-dt * 5);
    this.sway[0] += (nx - this.sway[0]) * ease;
    this.sway[1] += (ny - this.sway[1]) * ease;

    const d = this.drag;
    if (!this.still) this.turn = (this.turn + q.spin * dt) % 360;
    if (!d.on) {
      d.lon += d.vLon * Math.min(1, dt * 60);
      d.vLon *= Math.exp(-dt * 2.6);
      // away from the section that owns it, the drag unwinds
      if (q.arcs < 0.5) { d.lon *= Math.exp(-dt * 2); d.lat *= Math.exp(-dt * 2); }
    }
    const lon = q.lon - this.turn * Math.min(1, q.spin * 2) + d.lon + this.sway[0] * 3;
    const lat = q.lat + d.lat - this.sway[1] * 2;
    const m = globeMatrix(lon, lat, 0.16 * (1 - q.pin));

    const R = (q.r * vh * (0.965 + 0.035 * easeIO(this.fade))) / c;
    const cx = (q.x * innerWidth - this.sway[0] * 9) / c, cy = this.H - (q.y * vh + this.sway[1] * 7) / c;

    const f = q.follow * 1.25;
    const aim: V3 = [q.sun[0] * (1 - q.follow * 0.6 * +live) + this.sway[0] * f, q.sun[1] * (1 - q.follow * 0.6 * +live) + this.sway[1] * f, q.sun[2]];
    const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const a = norm(aim), s = apply(m, subsolar());
    const sun = norm([a[0] + (s[0] - a[0]) * q.real, a[1] + (s[1] - a[1]) * q.real, a[2] + (s[2] - a[2]) * q.real]);
    const es = this.still ? 1 : 1 - Math.exp(-dt * 6);
    this.sunV = norm([0, 1, 2].map((i) => this.sunV[i] + (sun[i] - this.sunV[i]) * es) as V3);

    // the Moon keeps its own slow, tilted orbit
    const ma = this.still ? 2.4 : time * 0.05 + 2.4, mr = 1.42;
    const tall = innerWidth < vh ? 0.7 : 1; // upright screens: a narrower, higher orbit, so it stays in the picture
    const mv: V3 = [Math.cos(ma) * mr * tall, (Math.sin(ma) * 0.42 + 0.5) / tall ** 0.7, Math.sin(ma) * mr];
    const pin = apply(m, HOME);

    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(p!.prog);
    this.common(p!, time);
    const bind = (unit: number, tex: WebGLTexture, name: string, target: number = gl.TEXTURE_2D) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, tex);
      gl.uniform1i(this.loc(p!, name), unit);
    };
    bind(1, this.earthTex, 'uEarth', gl.TEXTURE_2D_ARRAY);
    gl.uniform1f(this.loc(p!, 'uLod'), Math.max(0, Math.log2(this.earthW / (2 * Math.PI * R)) - 0.35));
    bind(2, this.moonTex, 'uMoonTex');
    gl.uniform2f(this.loc(p!, 'uView'), this.W, this.H);
    gl.uniform3f(this.loc(p!, 'uGlobe'), cx, cy, R);
    gl.uniformMatrix3fv(this.loc(p!, 'uRotE'), false, m);
    gl.uniform3f(this.loc(p!, 'uSun'), ...this.sunV);
    gl.uniform1f(this.loc(p!, 'uCap'), q.cap * easeIO(this.fade));
    gl.uniform3f(this.loc(p!, 'uVeil'), ...q.veil);
    gl.uniform4f(this.loc(p!, 'uLook'), q.lights, q.clouds, q.draft, this.damage * q.hurt);
    gl.uniform4f(this.loc(p!, 'uMoon'), cx + mv[0] * R, cy + mv[1] * R, R * 0.13 * q.moon, mv[2]);
    gl.uniform3f(this.loc(p!, 'uPin'), ...pin);
    gl.uniform1f(this.loc(p!, 'uPinA'), smooth(0.6, 1, q.pin) * this.fade);
    gl.uniform2f(this.loc(p!, 'uDrift'), Math.round(this.sway[0] * 5), Math.round((-scrollY * 0.12) / c));
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const pp = this.progs.get('path');
    if ((q.arcs > 0.01 || q.orbits > 0.01) && this.ready(pp)) {
      gl.useProgram(pp!.prog);
      this.common(pp!, time);
      gl.uniform2f(this.loc(pp!, 'uView'), this.W, this.H);
      gl.uniform3f(this.loc(pp!, 'uGlobe'), cx, cy, R);
      gl.uniformMatrix3fv(this.loc(pp!, 'uRotE'), false, m);
      gl.uniform2f(this.loc(pp!, 'uShow'), q.arcs, q.orbits);
      gl.bindVertexArray(this.pathVao);
      gl.drawArrays(gl.POINTS, 0, this.pathCount);
    }

    // the DOM label rides on the pin
    if (this.pinEl) {
      const on = q.pin > 0.75 && q.arcs < 0.5 && pin[2] > 0.15;
      this.pinEl.toggleAttribute('data-on', on);
      if (on) this.pinEl.style.transform = `translate(${((cx + pin[0] * R) * c).toFixed(1)}px, ${((this.H - cy - pin[1] * R) * c - 30 * c).toFixed(1)}px)`;
    }
  }

  private common(p: Prog, time: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.blueTex);
    gl.uniform1i(this.loc(p, 'uBlue'), 0);
    gl.uniform3fv(this.loc(p, 'uRamp[0]'), this.ramp);
    gl.uniform3fv(this.loc(p, 'uLime'), this.ramp.subarray(12, 15));
    gl.uniform3fv(this.loc(p, 'uCream'), this.ramp.subarray(15, 18));
    gl.uniform3fv(this.loc(p, 'uLimeHot'), this.hot);
    gl.uniform1f(this.loc(p, 'uTime'), time);
  }

  private drawSpecimen(s: Slot, cr: { x: number; y: number; w: number; h: number }, pn: [number, number], time: number, now: number): boolean {
    const gl = this.gl;
    const cur = this.specimenProg(s.spec);
    if (!this.ready(cur)) return false;
    gl.disable(gl.DEPTH_TEST);
    const m = s.prev ? clamp01((now - s.morphAt) / MORPH_MS) : 1;
    if (m >= 1) s.prev = '';
    const yaw = (this.still ? 0 : Math.sin(time * 0.12) * 0.5) + (pn[0] < 5 ? pn[0] * 0.17 : 0);
    const pitch = 0.32 + (pn[0] < 5 ? -pn[1] * 0.1 : 0);
    const draw = (id: string, side: number) => {
      const p = this.specimenProg(id);
      if (!this.ready(p)) return;
      gl.useProgram(p!.prog);
      this.common(p!, time);
      gl.uniform2f(this.loc(p!, 'uOrigin'), cr.x, cr.y);
      gl.uniform2f(this.loc(p!, 'uRes'), cr.w, cr.h);
      gl.uniform2f(this.loc(p!, 'uPointer'), pn[0], pn[1]);
      gl.uniform2f(this.loc(p!, 'uOrbit'), yaw, pitch);
      gl.uniform1f(this.loc(p!, 'uProgress'), 0);
      gl.uniform1f(this.loc(p!, 'uMorph'), easeIO(m));
      gl.uniform1f(this.loc(p!, 'uSide'), side);
      gl.uniform1f(this.loc(p!, 'uCamDist'), specimenCamera(id));
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    if (s.prev && m < 1) draw(s.prev, 0);
    draw(s.spec, 1);
    return true;
  }

  private trackProgress(el: HTMLElement): number {
    const track = el.closest<HTMLElement>('[data-track]');
    return track ? trackProgress(track) : 0;
  }

  private drawBust(s: Slot, pn: [number, number], time: number, now: number): boolean {
    const gl = this.gl;
    const p = this.progs.get('bust');
    if (!this.ready(p) || !this.bustVao || !this.mapsTex || !this.geoTex) return false;
    const prog = p!;

    const prog01 = this.trackProgress(s.el);
    const rest = smooth(0.24, 0.56, prog01);
    const full = smooth(0.34, 0.6, prog01);
    if (!this.photoTex && this.photoEl?.complete && this.photoEl.naturalWidth) this.photoTex = this.upload(this.photoEl, true);
    const reveal = this.photoTex ? smooth(0.62, 0.9, prog01) : 0;

    // pointer is the key light; the camera orbits a little. Idle: slow autonomous sweep.
    // the whole window steers it, not just the plate: the same sun lights the Earth behind
    if (pn[0] > 5 && this.pointerIn) {
      const r = s.el.getBoundingClientRect();
      pn = [clampN(((this.px - r.left) / r.width) * 2 - 1), clampN(1 - ((this.py - r.top) / r.height) * 2)];
    }
    const idle = !this.pointerIn || now - this.pointerAt > 6000;
    const tl = idle
      ? [0.55 * Math.sin(time * 0.31), 0.3 + 0.25 * Math.sin(time * 0.23 + 1.3), 0.62]
      : [pn[0] * 0.6, pn[1] * 0.6 + 0.06, 0.62];
    const restLight = [0.05, 0.25, 1.4];
    const tgt = tl.map((v, i) => v + (restLight[i] - v) * rest);
    const kL = idle ? 0.03 : 0.16;
    for (let i = 0; i < 3; i++) this.light[i] += (tgt[i] - this.light[i]) * kL;
    const oy = (pn[0] < 5 ? pn[0] * 0.135 : 0.08 * Math.sin(time * 0.2)) * (1 - rest);
    const ox = (pn[0] < 5 ? -pn[1] * 0.09 : 0.03 * Math.sin(time * 0.17)) * (1 - rest);
    this.orbit[0] += (oy - this.orbit[0]) * 0.08;
    this.orbit[1] += (ox - this.orbit[1]) * 0.08;
    const [yaw, pitch] = this.orbit;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // R = Ry(yaw) * Rx(pitch), column-major
    const rot = new Float32Array([cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp]);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog.prog);
    this.common(prog, time);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.mapsTex);
    gl.uniform1i(this.loc(prog, 'uMaps'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.geoTex);
    gl.uniform1i(this.loc(prog, 'uGeo'), 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.photoTex ?? this.geoTex);
    gl.uniform1i(this.loc(prog, 'uPhoto'), 3);
    gl.uniformMatrix3fv(this.loc(prog, 'uRot'), false, rot);
    gl.uniform2f(this.loc(prog, 'uFit'), this.fit[0], this.fit[1]);
    gl.uniform1f(this.loc(prog, 'uDepth'), 0.42);
    gl.uniform1f(this.loc(prog, 'uFlatten'), rest);
    gl.uniform1f(this.loc(prog, 'uAspect'), this.geoSize[0] / this.geoSize[1]);
    gl.uniform1f(this.loc(prog, 'uPivot'), -0.2);
    // the key light keeps a fixed distance and never sits dead-on, so relief always reads
    const key = [this.light[0] - 0.16, this.light[1] + 0.24, Math.max(this.light[2], 0.35)];
    {
      const k = 2.2 / Math.hypot(key[0], key[1], key[2]);
      gl.uniform3f(this.loc(prog, 'uLight'), key[0] * k, key[1] * k, key[2] * k);
    }
    gl.uniform1f(this.loc(prog, 'uFull'), full);
    gl.uniform1f(this.loc(prog, 'uReveal'), reveal);
    const since = (now - this.click.t0) / 1000;
    gl.uniform2f(this.loc(prog, 'uClick'), this.click.depth, since < 3 ? since : -1);
    gl.bindVertexArray(this.bustVao);
    gl.drawElements(gl.TRIANGLES, this.bustCount, gl.UNSIGNED_INT, 0);
    gl.disable(gl.DEPTH_TEST);

    return true;
  }

  teardown(reason: string) {
    if (this.dead) return;
    console.warn('[stage] teardown:', reason);
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ac.abort();
    this.io?.disconnect();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    document.documentElement.classList.remove('gl-live');
    document.querySelectorAll('[data-gl][data-live]').forEach((el) => el.removeAttribute('data-live'));
    this.pinEl?.removeAttribute('data-on');
    this.canvas.remove();
    window.__albruhStage = null;
  }
}
