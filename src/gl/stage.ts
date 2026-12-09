/* One persistent WebGL2 canvas for the whole site. It lives on <html> (outside the body the client
   router swaps), renders at dither-cell resolution, and draws into DOM "slots":
     <div data-gl="bust">                      the portrait (hero)
     <div data-gl="specimen" data-specimen="W03">   a procedural specimen
   Static posters sit inside every slot; they fade out only once the slot has really been drawn. */
import { BUST_FS, BUST_VS, FULL_VS, PRELUDE, RIPPLE_FS } from './glsl';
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

const PAL = { ink: [15, 31, 22], lime: [197, 221, 106], cream: [233, 227, 207], limeHot: [220, 235, 140] };
const MORPH_MS = 900;
const DOCK_MS = 750;
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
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
  private toneTex: WebGLTexture | null = null;
  private geoTex: WebGLTexture | null = null;
  private geoPixels: Uint8ClampedArray | null = null;
  private geoSize = [512, 640];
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
  private orbit = [0, 0];
  private light = [-0.4, 0.4, 0.6];
  private click = { depth: 0, t0: -1e9 };
  private raf = 0;
  private t0 = performance.now();
  private running = true;
  private dead = false;
  private frameTimes: number[] = [];
  private lastReadout = 0;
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
    this.kBase = coarse ? 2 : 2;
    this.resize();
    addEventListener('resize', this.onResize, { passive: true, signal });
    addEventListener('pointermove', this.onMove, { passive: true, signal });
    addEventListener('pointerdown', this.onDown, { passive: true, signal });
    // the loop idles when nothing is on screen; any scroll wakes it again
    addEventListener('scroll', this.loop, { passive: true, signal });
    document.documentElement.addEventListener('pointerleave', () => (this.pointerIn = false), { signal });
    document.addEventListener('visibilitychange', () => {
      this.visible = !document.hidden;
      if (this.visible) this.loop();
    }, { signal });
    this.io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) this.loop(); }, { rootMargin: '40px' });

    this.emptyVao = gl.createVertexArray();
    this.loadBlue();
    this.loop();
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
    this.io?.disconnect();
    for (const s of this.slots) this.io?.observe(s.el);
    if (this.slots.some((s) => s.kind === 'bust')) this.ensureBust();
    for (const s of this.slots) if (s.kind === 'specimen') this.specimenProg(s.spec);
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
    this.loop();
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
    // ripples only inside a plate, never on controls, and never across text
    const hit = this.slotAt(e.clientX, e.clientY);
    const onControl = (e.target as Element | null)?.closest?.('a,button,input,label,select,textarea,[role="slider"]');
    if (hit && !onControl) {
      this.ripples.push({ x: e.clientX, y: e.clientY, t0: now, el: hit.el });
      if (this.ripples.length > 6) this.ripples.shift();
    }
    for (const s of this.slots) {
      if (s.kind !== 'bust' || !this.geoPixels) continue;
      const r = s.el.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width;
      const v = (e.clientY - r.top) / r.height;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const [gw, gh] = this.geoSize;
      const i = (Math.min(gh - 1, Math.floor(v * gh)) * gw + Math.min(gw - 1, Math.floor(u * gw))) * 4;
      this.click = { depth: this.geoPixels[i] / 255, t0: now };
    }
    this.loop();
  };

  private resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 3);
    this.k = Math.max(this.kBase, Math.round(this.kBase * this.dpr));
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

  private upload(bmp: ImageBitmap, linear: boolean, repeat = false) {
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

  private async loadBlue() {
    try {
      this.blueTex = this.upload(await this.bitmap('/gl/bluenoise.png'), false, true);
      this.compile('ripple', FULL_VS, PRELUDE + RIPPLE_FS);
    } catch (e) {
      this.teardown(String(e));
    }
  }

  private ensureBust() {
    if (this.bustAssets) return;
    this.compile('bust', BUST_VS, PRELUDE + BUST_FS);
    this.bustAssets = (async () => {
      const [tone, geo] = await Promise.all([this.bitmap('/gl/bust-tone.png'), this.bitmap('/gl/bust-geo.png')]);
      this.toneTex = this.upload(tone, true);
      this.geoTex = this.upload(geo, true);
      this.geoSize = [geo.width, geo.height];
      const oc = new OffscreenCanvas(geo.width, geo.height);
      const cx = oc.getContext('2d', { willReadFrequently: true })!;
      cx.drawImage(geo, 0, 0);
      this.geoPixels = cx.getImageData(0, 0, geo.width, geo.height).data;
      // relief mesh
      const gl = this.gl;
      const NX = 224, NY = 280;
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
    const start = performance.now();
    let keepGoing = false;
    try {
      keepGoing = this.draw(now);
    } catch (e) {
      this.teardown(String(e));
      return;
    }
    this.govern(performance.now() - start, now);
    if (keepGoing) this.loop();
  };

  private govern(cpu: number, now: number) {
    this.frameTimes.push(now);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    if (this.frameTimes.length < 90 || now - this.t0 < 3000) return;
    const span = (this.frameTimes[89] - this.frameTimes[0]) / 89;
    // judge against the display: a 30 Hz panel is not "slow"
    if (span > 26 && cpu > 4 && this.k < this.kBase * 3 * this.dpr) {
      this.kBase += 1;
      this.resize();
      this.frameTimes.length = 0;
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

  private draw(now: number): boolean {
    const gl = this.gl;
    const time = this.still ? 4 : (now - this.t0) / 1000;
    gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.blueTex) return true;

    let animating = false;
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
        } else animating = true;
      }
      const r = this.slotRect(s, now);
      if (s.from) animating = true;
      if (r.bottom < -40 || r.top > vh + 40 || r.width < 4) continue;
      const cr = this.cellRect(r);
      gl.enable(gl.SCISSOR_TEST);
      const sx = Math.max(0, cr.x), sy = Math.max(0, cr.y);
      const sw = Math.min(this.W, cr.x + cr.w) - sx, sh = Math.min(this.H, cr.y + cr.h) - sy;
      if (sw <= 0 || sh <= 0) continue;
      gl.scissor(sx, sy, sw, sh);
      gl.viewport(cr.x, cr.y, cr.w, cr.h);

      const inside = this.pointerIn && this.px >= r.left && this.px <= r.right && this.py >= r.top && this.py <= r.bottom;
      const pn: [number, number] = inside ? [((this.px - r.left) / r.width) * 2 - 1, 1 - ((this.py - r.top) / r.height) * 2] : [9, 9];
      if (inside) {
        loupe = [this.px / this.cssCell, this.H - this.py / this.cssCell, 64 / this.cssCell];
        loupeEl = s.el;
      }

      let ok = false;
      if (s.kind === 'bust') ok = this.drawBust(s, cr, pn, time, now);
      else ok = this.drawSpecimen(s, cr, pn, time, now);
      if (ok) {
        anyDrawn = true;
        animating = true;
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
      if (this.ripples.length) animating = true;
    }

    if (anyDrawn && !document.documentElement.classList.contains('gl-live')) document.documentElement.classList.add('gl-live');
    return animating || this.slots.some((s) => !s.drawn);
  }

  private common(p: Prog, time: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.blueTex);
    gl.uniform1i(this.loc(p, 'uBlue'), 0);
    const c = (k: keyof typeof PAL) => PAL[k].map((v) => v / 255) as [number, number, number];
    gl.uniform3fv(this.loc(p, 'uInk'), c('ink'));
    gl.uniform3fv(this.loc(p, 'uLime'), c('lime'));
    gl.uniform3fv(this.loc(p, 'uCream'), c('cream'));
    gl.uniform3fv(this.loc(p, 'uLimeHot'), c('limeHot'));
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
    draw(s.spec, s.prev && m < 1 ? 1 : 1);
    return true;
  }

  private trackProgress(el: HTMLElement): number {
    const track = el.closest<HTMLElement>('[data-track]');
    return track ? trackProgress(track) : 0;
  }

  private drawBust(s: Slot, cr: { x: number; y: number; w: number; h: number }, pn: [number, number], time: number, now: number): boolean {
    const gl = this.gl;
    const p = this.progs.get('bust');
    if (!this.ready(p) || !this.bustVao || !this.toneTex || !this.geoTex) return false;
    const prog = p!;

    const prog01 = this.trackProgress(s.el);
    const rest = smooth(0.24, 0.56, prog01);
    const full = smooth(0.34, 0.6, prog01);
    const levels = 3 + 6 * smooth(0.58, 0.8, prog01);
    const reveal = smooth(0.78, 0.97, prog01);

    // pointer is the key light; the camera orbits a little. Idle: slow autonomous sweep.
    const idle = performance.now() - this.pointerAt > 3000 || pn[0] > 5;
    const tl = idle
      ? [0.55 * Math.sin(time * 0.31), 0.3 + 0.25 * Math.sin(time * 0.23 + 1.3), 0.62]
      : [pn[0] * 0.62, pn[1] * 0.66, 0.5];
    const restLight = [0.05, 0.25, 1.4];
    const tgt = tl.map((v, i) => v + (restLight[i] - v) * rest);
    const kL = idle ? 0.03 : 0.16;
    for (let i = 0; i < 3; i++) this.light[i] += (tgt[i] - this.light[i]) * kL;
    const oy = (pn[0] < 5 ? pn[0] * 0.17 : 0.06 * Math.sin(time * 0.2)) * (1 - rest);
    const ox = (pn[0] < 5 ? -pn[1] * 0.1 : 0.03 * Math.sin(time * 0.17)) * (1 - rest);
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
    gl.bindTexture(gl.TEXTURE_2D, this.toneTex);
    gl.uniform1i(this.loc(prog, 'uTone'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.geoTex);
    gl.uniform1i(this.loc(prog, 'uGeo'), 2);
    gl.uniformMatrix3fv(this.loc(prog, 'uRot'), false, rot);
    gl.uniform1f(this.loc(prog, 'uDepth'), 0.4);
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
    gl.uniform1f(this.loc(prog, 'uLevels'), levels);
    gl.uniform1f(this.loc(prog, 'uReveal'), reveal);
    const since = (now - this.click.t0) / 1000;
    gl.uniform2f(this.loc(prog, 'uClick'), this.click.depth, since < 3 ? since : -1);
    gl.uniform2f(this.loc(prog, 'uCellOrigin'), cr.x, cr.y);
    gl.bindVertexArray(this.bustVao);
    gl.drawElements(gl.TRIANGLES, this.bustCount, gl.UNSIGNED_INT, 0);
    gl.disable(gl.DEPTH_TEST);

    // live key-light readout (<= 10 Hz)
    if (now - this.lastReadout > 120) {
      this.lastReadout = now;
      const ro = document.querySelector<HTMLElement>('[data-light-readout]');
      if (ro) {
        const [lx, ly, lz] = key;
        const az = Math.round((Math.atan2(lx, lz) * 180) / Math.PI) || 0;
        const el = Math.round((Math.atan2(ly, Math.hypot(lx, lz)) * 180) / Math.PI) || 0;
        ro.textContent = rest > 0.98 ? 'at rest · developing' : `${idle ? 'idle sweep' : 'you'} · az ${az}° · el ${el}°`;
      }
    }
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
    this.canvas.remove();
    window.__albruhStage = null;
  }
}
