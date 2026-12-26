/* The backdrop: a relief Earth (height map marched per cell, like the portrait), its Moon, stars, and the
   arcs and orbits drawn around it. It sits behind the page and moves from section to section.
   A section opts in with data-earth="<pose>". */

export type Pose = {
  x: number; y: number;      // centre, as a fraction of the viewport
  r: number;                 // radius, as a fraction of viewport height
  lon: number; lat: number;  // the point facing the viewer
  spin: number;              // degrees of longitude per second
  sun: [number, number, number]; // light direction, view space
  follow: number;            // how much the pointer steers the sun
  cap: number;               // brightest tone allowed; 0.3 where text sits on the globe (keeps it above 4.5:1)
  veil: [number, number, number]; // x from, x to, strength: darkens the text side
  lights: number; clouds: number; draft: number; pin: number; arcs: number; orbits: number;
  moon: number;              // 0..1 presence
  hurt: number;              // 1 = shows the damage from the research demo
  real: number;              // 1 = lit by where the sun actually is right now
  at?: [number, number, number]; // sit on the section's [data-earth-at] element instead: offset from its centre
                                 // (fractions of its width and height) and radius (fraction of its height)
};

const base: Pose = {
  x: 0.7, y: 0.5, r: 0.46, lon: -100, lat: 18, spin: 0, sun: [-0.6, 0.45, 0.6], follow: 0.5, cap: 1, veil: [0, 0.01, 0],
  lights: 1, clouds: 0.8, draft: 0, pin: 0, arcs: 0, orbits: 0, moon: 0, hurt: 0, real: 0,
};
const P = (o: Partial<Pose>): Pose => ({ ...base, ...o });

/** Wide screens. */
export const POSES: Record<string, Pose> = {
  hero: P({ x: 0.745, y: 0.48, r: 0.42, at: [0.11, -0.05, 0.45], lon: -96, lat: 14, spin: 1.4, follow: 1, cap: 0.78, moon: 1, veil: [0.38, 0.62, 0.7] }),
  about: P({ x: 0.86, y: 0.62, r: 0.78, lon: -112, lat: 30, sun: [-0.72, 0.5, 0.42], follow: 0.35, cap: 0.86, clouds: 0.35, pin: 1, veil: [0.4, 0.74, 0.85] }),
  story: P({ x: 1.02, y: 0.7, r: 0.9, lon: -128, lat: 26, sun: [-0.7, 0.55, 0.3], follow: 0.3, cap: 0.3, clouds: 0.5 }),
  experience: P({ x: 1.03, y: 0.52, r: 0.66, lon: -84, lat: 30, sun: [0.75, 0.42, -0.42], follow: 0.3, cap: 0.8, clouds: 0.25, veil: [0.76, 0.96, 0.62] }),
  work: P({ x: 0.745, y: 0.37, r: 0.33, at: [0, 0, 0.56], lon: -40, lat: 22, spin: 2, sun: [-0.4, 0.5, 0.75], follow: 0.3, cap: 0.36, clouds: 0, lights: 0, draft: 1 }),
  research: P({ x: 0.74, y: 0.66, r: 0.62, lon: 20, lat: 12, spin: 1.5, sun: [-0.5, 0.6, 0.6], cap: 0.3, clouds: 0.4, hurt: 1, veil: [0.4, 0.56, 0.7] }),
  projects: P({ x: 0.79, y: 0.38, r: 0.2, lon: 78, lat: 18, spin: 3, sun: [-0.65, 0.4, 0.5], cap: 0.72, orbits: 1, veil: [0.3, 0.6, 0.5] }),
  cards: P({ x: 0.5, y: 1.25, r: 0.95, lon: 60, lat: 34, spin: 1, sun: [-0.4, 0.8, 0.2], follow: 0.3, cap: 0.3, clouds: 0.4 }),
  photography: P({ x: 0.2, y: 0.4, r: 0.4, lon: 138, lat: 8, spin: 1, sun: [0.62, 0.42, -0.62], follow: 0.45, cap: 0.7, clouds: 0.5, moon: 1 }),
  contact: P({ x: 0.745, y: 0.5, r: 0.4, at: [0, -0.02, 0.42], lon: -88, lat: 26, spin: 0, follow: 0, cap: 0.95, clouds: 0.45, pin: 1, arcs: 1, real: 1, veil: [0.36, 0.56, 0.7] }),
  page: P({ x: 0.9, y: 1.02, r: 0.72, lon: -110, lat: 32, spin: 0.8, sun: [-0.6, 0.6, 0.35], follow: 0.35, cap: 0.3, clouds: 0.5 }),
  lost: P({ x: 0.72, y: 0.42, r: 0.09, lon: -60, lat: 10, spin: 6, cap: 0.9, moon: 1 }),
};
/** Narrow screens: text runs edge to edge, so the globe stays quiet or keeps to its own space. */
export const POSES_NARROW: Record<string, Partial<Pose>> = {
  hero: { at: [0.05, -0.09, 0.45], cap: 0.72, veil: [0, 0.01, 0] },
  about: { x: 0.6, y: 0.68, r: 0.23, lon: -104, cap: 0.86, veil: [0, 0.01, 0] },
  story: { x: 1.0, y: 0.7, r: 0.5, cap: 0.3 },
  experience: { x: 1.05, y: 0.55, r: 0.46, cap: 0.3, veil: [0, 0.01, 0] },
  work: { x: 0.5, y: 0.5, r: 0.34, cap: 0.3 },
  research: { x: 0.8, y: 0.62, r: 0.42, cap: 0.3, veil: [0, 0.01, 0] },
  projects: { x: 0.82, y: 0.24, r: 0.13, cap: 0.4, veil: [0, 0.01, 0] },
  cards: { x: 0.9, y: 1.0, r: 0.5, cap: 0.3 },
  photography: { x: 0.2, y: 0.4, r: 0.26, cap: 0.3 },
  contact: { at: [0, -0.02, 0.4], cap: 0.95, veil: [0, 0.01, 0] },
  page: { x: 0.95, y: 0.95, r: 0.42, cap: 0.3 },
  lost: { x: 0.74, y: 0.24, r: 0.05 },
};

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as (keyof Pose)[]) {
    if (k === 'at') continue; // already turned into x, y, r
    const p = a[k], q = b[k];
    if (Array.isArray(p) && Array.isArray(q)) out[k] = p.map((v, i) => v + ((q as number[])[i] - v) * t);
    else if (k === 'lon') {
      const d = ((((q as number) - (p as number)) % 360) + 540) % 360 - 180; // the short way round
      out[k] = (p as number) + d * t;
    } else out[k] = (p as number) + ((q as number) - (p as number)) * t;
  }
  return out as unknown as Pose;
}

const RAD = Math.PI / 180;
export type V3 = [number, number, number];
/** Object space: +z is lon 0, +y north. */
export const onGlobe = (lon: number, lat: number): V3 => [
  Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD),
];
export const HOME = onGlobe(-118.24, 34.05); // Los Angeles

/** Object -> view rotation (column-major) that brings lon/lat to the viewer, with the axis tipped by `roll`. */
export function globeMatrix(lon: number, lat: number, roll: number): Float32Array {
  const a = lon * RAD, f = lat * RAD, ca = Math.cos(a), sa = Math.sin(a), cf = Math.cos(f), sf = Math.sin(f), cr = Math.cos(roll), sr = Math.sin(roll);
  const rows = [
    [ca, 0, -sa],
    [-sa * sf, cf, -ca * sf],
    [sa * cf, sf, ca * cf],
  ];
  const r0 = rows[0].map((v, i) => cr * v - sr * rows[1][i]);
  const r1 = rows[0].map((v, i) => sr * v + cr * rows[1][i]);
  return new Float32Array([r0[0], r1[0], rows[2][0], r0[1], r1[1], rows[2][1], r0[2], r1[2], rows[2][2]]);
}
export const apply = (m: Float32Array, v: V3): V3 => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

/** Where the sun is overhead right now (good to about a degree, which is less than one cell of terminator). */
export function subsolar(date = new Date()): V3 {
  const d = date.getTime() / 86400000 - 10957.5; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  const gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  return onGlobe((((ra - gmst) % 360) + 540) % 360 - 180, dec);
}

/** Points for the arcs out of Los Angeles (kind 0) and the project orbits (kind 1). Layout: x y z t | kind index. */
const CITIES: [number, number][] = [[-74, 40.7], [-0.1, 51.5], [31.2, 30], [139.7, 35.7], [-46.6, -23.5], [151.2, -33.9], [-99.1, 19.4], [77.6, 13], [-157.9, 21.3], [18.4, -33.9]];
export const ORBITS = 6;
export function pathPoints(): Float32Array {
  const out: number[] = [];
  CITIES.forEach(([lon, lat], c) => {
    const b = onGlobe(lon, lat);
    const ang = Math.acos(Math.min(1, HOME[0] * b[0] + HOME[1] * b[1] + HOME[2] * b[2]));
    const n = Math.round(60 + ang * 110);
    for (let i = 0; i <= n; i++) {
      const t = i / n, s0 = Math.sin((1 - t) * ang) / Math.sin(ang), s1 = Math.sin(t * ang) / Math.sin(ang);
      const h = 1.012 + Math.sin(Math.PI * t) * ang * 0.16;
      out.push((HOME[0] * s0 + b[0] * s1) * h, (HOME[1] * s0 + b[1] * s1) * h, (HOME[2] * s0 + b[2] * s1) * h, t, 0, c);
    }
  });
  for (let o = 0; o < ORBITS; o++) {
    for (let i = 0; i < 260; i++) out.push(0, 0, 0, i / 260, 1, o);
    out.push(0, 0, 0, 0, 2, o); // the satellite itself
  }
  return new Float32Array(out);
}

export const EARTH_FS = /* glsl */ `
uniform sampler2DArray uEarth; // height, lights, clouds
uniform sampler2D uMoonTex;
uniform vec2 uView;         // canvas size, cells
uniform vec3 uGlobe;        // centre x, y, radius (cells)
uniform mat3 uRotE;         // object -> view
uniform vec3 uSun;          // view space, normalised
uniform float uCap;
uniform vec3 uVeil;
uniform vec4 uLook;         // lights, clouds, draft, damage
uniform vec4 uMoon;         // centre x, y, radius (cells), z
uniform vec3 uPin;          // view-space position, strength in uPinA
uniform float uPinA;
uniform vec2 uDrift;        // star parallax, cells
uniform float uLod;         // mip level at which one texel is about one cell
const float PI = 3.14159265;
const float RELIEF = 0.055;

float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 ll(vec3 o) { return vec2(atan(o.x, o.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(o.y, -1.0, 1.0)) / PI); }
float layer(vec2 uv, float k) { return textureLod(uEarth, vec3(uv.x, clamp(uv.y, 0.003, 0.997), k), uLod).r; }

void star(vec2 cell, float grid, float speed, float keep, inout float tone, inout float cover) {
  vec2 q = cell + uDrift * speed;
  vec2 id = floor(q / grid);
  float h = hash21(id + grid);
  if (h > keep) return;
  vec2 at = floor((vec2(hash21(id + 3.1), hash21(id + 7.7)) * 0.8 + 0.1) * grid);
  vec2 d = abs(floor(q - id * grid) - at);
  float tw = 0.65 + 0.35 * sin(uTime * (0.6 + h * 22.0) + h * 400.0);
  bool big = h < keep * 0.12;
  if (d.x + d.y < 0.5 || (big && d.x + d.y < 1.5)) { tone = max(tone, (big ? 0.9 : 0.68) * tw); cover = 1.0; }
}

void main() {
  vec2 cell = gl_FragCoord.xy;
  vec2 sp = cell / uView;
  float veil = 1.0 - uVeil.z * (1.0 - smoothstep(uVeil.x, uVeil.y, sp.x));
  vec2 p = (cell - uGlobe.xy) / uGlobe.z;
  float r2 = dot(p, p), r = sqrt(r2);
  float tone = 0.0, cover = 0.0;

  // what glows (stars, moonlight, air) skips the cap and the veil: it may thin out, but never print darker than the ground
  float emit = 0.0;
  star(cell, 38.0, 0.35, 0.4, tone, cover);
  star(cell, 47.0, 0.6, 0.22, tone, cover);
  star(cell, 61.0, 0.9, 0.42, tone, cover);
  if (cover > 0.0) { if (tone < 0.5) cover = 0.0; else { tone = 0.5 + (tone - 0.5) * uCap; emit = 1.0; } }

  // the Moon, in front of or behind the globe
  bool moonHit = false;
  if (uMoon.z > 0.5) {
    vec2 m = (cell - uMoon.xy) / uMoon.z;
    float mr = dot(m, m);
    if (mr < 1.0) {
      vec3 n = vec3(m, sqrt(1.0 - mr));
      vec2 muv = ll(n);
      float a = textureLod(uMoonTex, muv, 0.0).r;
      float d = max(dot(n, uSun), 0.0);
      tone = (0.06 + pow(d, 0.7) * (0.3 + 0.95 * a)) * mix(uCap, 1.0, 0.5);
      cover = 1.0; emit = 1.0; moonHit = true;
    }
  }
  bool globeOver = !moonHit || uMoon.w < 0.0;

  float outer = 1.0 + RELIEF;
  bool hit = false;
  if (globeOver && r < outer) {
    // march the height field from the outer shell down to sea level
    float z0 = sqrt(outer * outer - r2);
    float z1 = r2 < 1.0 ? sqrt(1.0 - r2) : -z0 * 0.4;
    vec3 v = vec3(p, z0);
    float h = 0.0;
    vec2 uv = vec2(0.0);
    const int N = 20;
    float dz = (z0 - z1) / float(N);
    for (int i = 0; i <= N; i++) {
      v.z = z0 - dz * float(i);
      float len = length(v);
      uv = ll((v / len) * uRotE);
      h = layer(uv, 0.0);
      if (len <= 1.0 + RELIEF * h + 0.0006) { hit = true; break; }
    }
    if (hit) {
      // home in on the surface between the last two samples, so ridges and the limb stay crisp
      float lo = 0.0, hi = 1.0;
      vec3 far = v;
      for (int i = 0; i < 4; i++) {
        float mid = 0.5 * (lo + hi);
        vec3 w = far; w.z += dz * mid;
        float wl = length(w); vec2 wuv = ll((w / wl) * uRotE); float wh = layer(wuv, 0.0);
        if (wl <= 1.0 + RELIEF * wh) { v = w; uv = wuv; h = wh; lo = mid; } else hi = mid;
      }
      vec3 N0 = normalize(v);
      vec3 o = N0 * uRotE;
      vec3 east = normalize(vec3(o.z, 0.0, -o.x) + 1e-5), north = cross(o, east);
      float e = max(1.0 / 2048.0, 0.16 / uGlobe.z);
      float cl = max(sqrt(1.0 - o.y * o.y), 0.12);
      float hx = layer(uv + vec2(e / cl, 0.0), 0.0) - layer(uv - vec2(e / cl, 0.0), 0.0);
      float hy = layer(uv - vec2(0.0, e * 2.0), 0.0) - layer(uv + vec2(0.0, e * 2.0), 0.0);
      float land = smoothstep(0.05, 0.13, h);
      vec3 no = normalize(o - (east * hx + north * hy) * (0.0105 / e));
      vec3 n = normalize(uRotE * no);
      float geo = dot(N0, uSun);
      float day = smoothstep(-0.1, 0.22, geo);
      float d = max(dot(n, uSun), 0.0);
      d = mix(max(geo, 0.0), d, land);
      // when the sun is low, mountains throw shadows across the plains
      if (land > 0.1 && geo > 0.0 && geo < 0.75) {
        float sh = 0.0, jit = blue(cell + vec2(13.0, 47.0));
        for (int i = 0; i < 6; i++) {
          vec3 s = v + uSun * (0.006 + 0.011 * (float(i) + jit));
          float sl = length(s);
          sh = max(sh, clamp((1.0 + RELIEF * layer(ll((s / sl) * uRotE), 0.0) - sl) * 160.0, 0.0, 1.0));
        }
        d *= 1.0 - 0.6 * sh * (1.0 - smoothstep(0.5, 0.75, geo));
      }
      // clouds drift over the ground and shade it
      float cl0 = 0.0;
      if (uLook.y > 0.01) {
        vec2 cu = uv + vec2(uTime * 0.0006, 0.0);
        cl0 = smoothstep(0.18, 0.85, layer(cu, 2.0)) * uLook.y;
        d *= 1.0 - 0.45 * smoothstep(0.2, 0.9, layer(cu + vec2(0.006, 0.004), 2.0)) * uLook.y;
      }
      float ground = mix(0.2, 0.52 + 0.5 * smoothstep(0.3, 0.9, h), land);
      float t = 0.035 + ground * pow(d, 0.8) * 1.12;
      vec3 H = normalize(uSun + vec3(0.0, 0.0, 1.0));
      t += (1.0 - land) * pow(max(dot(N0, H), 0.0), 110.0) * 0.26 * day * (1.0 - smoothstep(0.1, 0.5, layer(uv, 2.0)));
      t = mix(t, 0.08 + 0.94 * pow(max(geo, 0.0), 0.75), cl0 * 0.85);
      // night side: city lights
      float li = layer(uv, 1.0);
      t += (1.0 - day) * (li * 1.25 + land * 0.05) * uLook.x * (1.0 - cl0 * 0.7);
      // draft: the same relief as a line drawing
      if (uLook.z > 0.001) {
        vec2 g = uv * vec2(24.0, 12.0);
        vec2 w2 = vec2(24.0 / (6.2832 * cl), 12.0 / 3.1416) / uGlobe.z / max(N0.z, 0.18);
        vec2 gl = 1.0 - smoothstep(w2 * 0.35, w2 * 1.0, abs(fract(g + 0.5) - 0.5));
        float line = max(gl.x * step(0.13, cl), gl.y) * 0.55;
        float band = h * 9.0;
        float bw = clamp(length(vec2(hx, hy)) * 9.0 * 0.5 / (e * 2.0) / uGlobe.z / 3.14, 0.03, 0.5);
        line = max(line, (1.0 - smoothstep(bw * 0.4, bw, abs(fract(band) - 0.5))) * land);
        t = mix(t, 0.1 + line * 0.95 + land * 0.12, uLook.z);
      }
      // damage: blocks of the surface flip to noise, stuck to the ground as it turns
      if (uLook.w > 0.0) {
        vec2 b = floor(uv * vec2(220.0, 110.0));
        if (hash21(b * 0.37 + 1.7) < uLook.w) t = hash21(b + 9.1) < 0.5 ? 0.02 : 1.0;
      }
      // air: brighter towards the lit limb
      float fres = pow(1.0 - max(N0.z, 0.0), 3.0);
      t += fres * (0.1 + 0.75 * smoothstep(-0.35, 0.7, geo)) * (1.0 - uLook.z * 0.7);
      tone = t; cover = 1.0; emit = 0.0;
    }
  }
  if (globeOver && !hit && r < 1.6) {
    vec3 lim = vec3(p / r, 0.0);
    float s = smoothstep(-0.55, 0.9, dot(lim, normalize(uSun + vec3(0.0, 0.0, 0.001))));
    float back = 1.0 + max(-uSun.z, 0.0) * 1.2;
    float glow = exp(-max(r - 1.0, 0.0) * 15.0) * s * 0.75 * back * (1.0 - uLook.z * 0.8);
    if (emit < 0.5 || moonHit) {
      float g = glow * veil * smoothstep(0.0, 0.5, uCap);
      if (!moonHit && g > 0.015) { cover = 0.15 + 0.7 * g; tone = 0.34 + 0.3 * glow * uCap; emit = 1.0; }
    }
  }

  // the Los Angeles pin: a needle standing on the surface with a ring at its foot
  if (uPinA > 0.01 && uPin.z > 0.02) {
    vec2 a = uPin.xy * (1.0 + RELIEF * 0.4), b = uPin.xy * 1.0 + vec2(0.0, 30.0 / uGlobe.z);
    vec2 pa = p - a, ba = b - a;
    float k = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float dl = length(pa - ba * k) * uGlobe.z;
    vec2 foot = (p - a) * uGlobe.z; foot.y *= 1.7;
    float pulse = fract(uTime * 0.45);
    float ring = abs(length(foot) - (3.0 + pulse * 15.0));
    float head = length((p - b) * uGlobe.z);
    if (dl < 0.75 || head < 2.6 || (ring < 0.8 && blue(cell) < 1.0 - pulse)) {
      if (blue(cell + 9.0) < uPinA) { fragColor = vec4(head < 2.6 ? uCream : uLimeHot, 1.0); return; }
    }
  }

  tone = clamp(tone, 0.0, 1.0) * mix(uCap * veil, 1.0, emit);
  vec4 c = ramp(tone, cover, cell);
  if (c.a <= 0.0) discard;
  fragColor = c;
}`;

export const PATH_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 aUv;   // object position, t
layout(location = 1) in vec2 aKind; // 0 arc, 1 orbit, 2 satellite; index
uniform vec2 uView;
uniform vec3 uGlobe;
uniform mat3 uRotE;
uniform float uTime;
uniform vec2 uShow;   // arcs, orbits
out float vA;
out float vHot;
void main() {
  vec3 v; vA = 0.0; vHot = 0.0; gl_PointSize = 1.0;
  if (aKind.x < 0.5) {
    v = uRotE * aUv.xyz;
    float grow = clamp(uShow.x * 1.7 - aKind.y * 0.07, 0.0, 1.0);
    float f = fract(uTime * 0.16 + aKind.y * 0.37);
    float d = f * 1.25 - aUv.w;
    float comet = d > 0.0 ? exp(-d * 11.0) : 0.0;
    vA = aUv.w <= grow ? 0.62 + comet : 0.0;
    vHot = comet > 0.45 ? 1.0 : 0.0;
    if (comet > 0.86) gl_PointSize = 2.0;
  } else {
    float o = aKind.y;
    float rad = 1.32 + o * 0.17;
    float a = aUv.w * 6.28318 + (aKind.x > 1.5 ? uTime * (0.42 - o * 0.045) + o * 2.1 : 0.0);
    float inc = 0.35 + o * 0.42, node = o * 1.05 + 0.4;
    vec3 q = vec3(cos(a) * rad, sin(a) * rad * sin(inc) , sin(a) * rad * cos(inc));
    v = vec3(q.x * cos(node) - q.y * sin(node), q.x * sin(node) + q.y * cos(node), q.z);
    vA = uShow.y * (aKind.x > 1.5 ? 1.0 : (v.z > 0.0 ? 0.5 : 0.22));
    if (aKind.x > 1.5) { gl_PointSize = 4.0; vHot = 1.0; }
  }
  if (v.z < 0.0 && dot(v.xy, v.xy) < 1.0) vA = 0.0;
  vec2 c = uGlobe.xy + v.xy * uGlobe.z;
  gl_Position = vA > 0.0 ? vec4(c / uView * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PATH_FS = /* glsl */ `
in float vA;
in float vHot;
void main() {
  if (blue(gl_FragCoord.xy + vec2(3.0, 19.0)) >= vA) discard;
  fragColor = vec4(vHot > 0.5 ? uCream : uLime, 1.0);
}`;
