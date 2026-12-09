/* Procedural specimens: generic shapes only (primitives, graphs, fields, lattices).
   No vehicles, vessels, aircraft, maps, sites, devices or interface replicas.
   Each defines  vec2 map(vec3 p)  -> (distance, material)
   and optionally vec3 surf(vec3 p, vec3 n, float mat, float tone) -> (tone, lime flag, cover).
   Materials: 0 = body, 1 = lime accent, 2 = faint shell. */

const LIB = /* glsl */ `
uniform vec2 uOrigin;   // slot origin, canvas cells
uniform vec2 uRes;      // slot size, cells
uniform vec2 uPointer;  // slot NDC, or (9,9) when absent
uniform vec2 uOrbit;    // yaw, pitch (radians)
uniform float uProgress;
uniform float uMorph;   // 0..1 dissolve between outgoing and incoming
uniform float uSide;    // 0 outgoing, 1 incoming
uniform float uCamDist;
vec2 gUv;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
float sdSphere(vec3 p, float r) { return length(p) - r; }
float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdRBox(vec3 p, vec3 b, float r) { return sdBox(p, b - r) - r; }
float sdTorus(vec3 p, vec2 t) { vec2 q = vec2(length(p.xz) - t.x, p.y); return length(q) - t.y; }
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdCyl(vec3 p, float r, float h) { vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdOcta(vec3 p, float s) { p = abs(p); return (p.x + p.y + p.z - s) * 0.57735027; }
float sdBoxFrame(vec3 p, vec3 b, float e) {
  p = abs(p) - b; vec3 q = abs(p + e) - e;
  return min(min(length(max(vec3(p.x, q.y, q.z), 0.0)) + min(max(p.x, max(q.y, q.z)), 0.0),
                 length(max(vec3(q.x, p.y, q.z), 0.0)) + min(max(q.x, max(p.y, q.z)), 0.0)),
                 length(max(vec3(q.x, q.y, p.z), 0.0)) + min(max(q.x, max(q.y, p.z)), 0.0));
}
vec2 U(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
`;

const COMMON_MAIN = /* glsl */ `
vec3 calcNormal(vec3 p) {
  const vec2 k = vec2(1, -1);
  float e = 0.0015;
  return normalize(k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x + k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x);
}
float ao(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 1; i <= 4; i++) { float h = 0.04 * float(i); o += (h - map(p + n * h).x) * s; s *= 0.6; }
  return clamp(1.0 - 2.4 * o, 0.0, 1.0);
}
float softShadow(vec3 ro, vec3 rd) {
  float res = 1.0, t = 0.03;
  for (int i = 0; i < 28; i++) {
    vec2 hm = map(ro + rd * t);
    float h = hm.x;
    if (hm.y < 1.5) res = min(res, 7.0 * h / t);  // loose grain and faint shells cast no shadow
    t += clamp(h, 0.025, 0.3);
    if (res < 0.02 || t > 6.0) break;
  }
  return clamp(res, 0.0, 1.0);
}
void main() {
  vec2 cell = gl_FragCoord.xy;
  float m = blue(cell + vec2(43.0, 11.0));
  if (uSide < 0.5 ? (m < uMorph) : (m >= uMorph)) discard;
  vec2 uv = (cell - uOrigin) / uRes * 2.0 - 1.0;
  gUv = uv;
  uv.x *= uRes.x / uRes.y;
  float yaw = uOrbit.x, pitch = uOrbit.y;
  vec3 ro = vec3(0.0, 0.0, uCamDist);
  ro.yz *= rot(-pitch); ro.xz *= rot(yaw);
  vec3 ta = vec3(0.0, CAM_TARGET_Y, 0.0);
  vec3 ww = normalize(ta - ro), uu = normalize(cross(ww, vec3(0, 1, 0))), vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 2.4 * ww);
  float t = 0.0; vec2 h = vec2(1e9, 0.0);
  bool hit = false;
  for (int i = 0; i < 96; i++) {
    vec3 p = ro + rd * t;
    h = map(p);
    if (h.x < 0.0015 * t) { hit = true; break; }
    t += h.x * MARCH_RELAX;
    if (t > 14.0) break;
  }
  if (!hit) discard;
  vec3 p = ro + rd * t;
  vec3 n = calcNormal(p);
  vec2 ptr = uPointer.x > 5.0 ? vec2(-0.55 + 0.25 * sin(uTime * 0.21), 0.55 + 0.15 * cos(uTime * 0.17)) : uPointer;
  vec3 lp = ro + uu * ptr.x * 3.6 + vv * ptr.y * 3.2 + ww * 0.4;
  vec3 L = normalize(lp - p);
  float d = clamp((dot(n, L) + 0.15) / 1.15, 0.0, 1.0);
  d *= d * (3.0 - 2.0 * d);
  // cast shadows and occlusion give the ink somewhere to live; a shoulder keeps lit faces from flooding
  float sh = d > 0.01 ? mix(0.25, 1.0, softShadow(p + n * 0.01, L)) : 0.25;
  float occ = ao(p, n);
  float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0) * 0.16;
  float expo = (0.07 + 0.9 * d * sh) * mix(0.4, 1.0, occ) * 0.82 + rim;
  float over = max(expo - 0.46, 0.0);
  float tone = expo > 0.46 ? 0.46 + 0.28 * (1.0 - exp(-over / 0.28)) : expo;
  // atmospheric depth: farther surfaces sit darker, so overlapping forms separate
  tone *= mix(1.0, 0.72, smoothstep(uCamDist - 1.2, uCamDist + 2.2, t));
  vec3 s = surf(p, n, h.y, tone);
  vec4 c = inks(s.x, s.z, 1.0, cell);
  if (c.a <= 0.0) discard;
  if (s.y > 0.5) c.rgb = s.y > 1.5 ? uLimeHot : uLime;
  fragColor = c;
}`;

const DEFAULT_SURF = /* glsl */ `
vec3 surf(vec3 p, vec3 n, float mat, float tone) {
  if (mat > 1.5) return vec3(tone * 0.9, 0.0, 0.42);
  return vec3(tone, mat > 0.5 ? 1.0 : 0.0, 1.0);
}`;

type Spec = { map: string; surf?: string; cam?: number; targetY?: number; relax?: number };

const SPECS: Record<string, Spec> = {
  /* 01 · nested lidded boxes condense from loose grain; one lifts out with its connector pins */
  W01: {
    cam: 5.4,
    map: /* glsl */ `
vec2 map(vec3 p) {
  float tt = uTime * 0.6;
  vec2 id = clamp(floor(p.xz / 1.2 + 0.5), -1.0, 1.0);
  vec3 q = p; q.xz -= id * 1.2;
  bool centre = id.x == 0.0 && id.y == 0.0;
  float lift = centre ? 0.55 + 0.18 * sin(tt) : 0.0;
  q.y -= lift;
  if (centre) q.xz *= rot(0.35 * sin(tt * 0.5));
  float outer = sdRBox(q, vec3(0.44, 0.3, 0.44), 0.04);
  float shell = max(outer, -sdBox(q - vec3(0, 0.08, 0), vec3(0.37, 0.32, 0.37)));
  float inner = sdRBox(q - vec3(0, -0.05, 0), vec3(0.28, 0.2, 0.28), 0.03);
  float lid = sdRBox(q - vec3(0, 0.36 + (centre ? 0.2 + 0.1 * sin(tt) : 0.0), 0), vec3(0.47, 0.035, 0.47), 0.02);
  vec2 r = vec2(min(min(shell, inner), lid), 0.0);
  if (centre) {
    vec3 pq = q; pq.xz = abs(pq.xz) - 0.22;
    r = U(r, vec2(sdCyl(pq - vec3(0, -0.36, 0), 0.035, 0.07), 1.0));
  }
  // loose grain that condenses as the cycle turns
  float k = 0.5 + 0.5 * sin(uTime * 0.35);
  vec3 g = p; g.y -= 0.2;
  vec3 gi = floor(g / 0.42);
  vec3 gq = mod(g, 0.42) - 0.21 + (vec3(hash3(gi), hash3(gi + 7.0), hash3(gi + 3.0)) - 0.5) * 0.18;
  float gd = length(gq) - 0.03 * (1.0 - k) * step(hash3(gi + 1.0), 0.4);
  gd = max(gd, length(p) - 2.6);
  return U(r, vec2(gd, 2.0));
}`,
  },
  /* 02 · blank spheres ride a ribbon through three ring gates and come out as tagged polyhedra */
  W02: {
    cam: 5.0,
    map: /* glsl */ `
vec2 map(vec3 p) {
  vec2 r = vec2(1e9, 0.0);
  for (int i = 0; i < 3; i++) {
    vec3 g = p - vec3(-1.5 + 1.5 * float(i), 0.0, 0.0);
    g.xy *= rot(1.5708);
    float tor = sdTorus(g, vec2(0.62, 0.05));
    float seam = (i == 2) ? sdBox(g - vec3(0.0, 0.0, 0.62), vec3(0.08, 0.09, 0.09)) : 1e9;
    r = U(r, vec2(tor, 0.0));
    r = U(r, vec2(seam, 1.0));
  }
  r = U(r, vec2(sdBox(p - vec3(0.0, -0.36, 0.0), vec3(2.9, 0.012, 0.14)), 0.0));
  float sp = 0.75;
  float x = p.x - uTime * 0.45;
  float id = floor(x / sp + 0.5);
  float cx = id * sp + uTime * 0.45;
  vec3 q = p - vec3(cx, -0.1, 0.0);
  float stage = smoothstep(-2.0, 2.0, cx);
  q.xy *= rot(uTime + id);
  float sph = sdSphere(q, 0.17);
  float oct = sdOcta(q, 0.27);
  float item = mix(sph, oct, stage);
  item = max(item, abs(p.x) - 2.7);
  float tag = sdBox(q - vec3(0.0, 0.3, 0.0), vec3(0.06, 0.02, 0.02));
  tag = max(tag, abs(p.x) - 2.7);
  r = U(r, vec2(item, 0.0));
  if (cx > 1.6) r = U(r, vec2(tag, 1.0));
  return r;
}`,
  },
  /* 03 · a branching delta of paths from one root under a balance; the chosen branch thickens */
  W03: {
    cam: 5.6,
    targetY: 0.6,
    map: /* glsl */ `
vec2 map(vec3 p) {
  vec3 q = p + vec3(0.0, 0.85, 0.0);
  float s = 1.0;
  float d = sdCapsule(q, vec3(0), vec3(0, 0.75, 0), 0.06);
  float mat = 1.0;
  bool onPath = true;
  float bits = floor(mod(uTime * 0.25, 16.0));
  for (int i = 0; i < 5; i++) {
    q.y -= 0.75;
    bool side = q.x < 0.0;
    q.x = abs(q.x);
    q.xy *= rot(0.55);
    q.xz *= rot(1.5708);
    q *= 1.38; s *= 1.38;
    bool want = mod(floor(bits / pow(2.0, float(i))), 2.0) > 0.5;
    onPath = onPath && (side == want);
    float thick = onPath ? 0.075 : 0.05;
    float bd = sdCapsule(q, vec3(0), vec3(0, 0.75, 0), thick) / s;
    if (bd < d) { d = bd; mat = onPath ? 1.0 : 0.0; }
  }
  vec2 r = vec2(d, mat);
  // balance above
  vec3 b = p - vec3(0.0, 1.75, 0.0);
  float tilt = 0.12 * sin(uTime * 0.5);
  b.xy *= rot(tilt);
  float beam = sdBox(b, vec3(1.25, 0.025, 0.025));
  float post = sdCyl(p - vec3(0.0, 1.45, 0.0), 0.03, 0.3);
  vec3 pl = b - vec3(-1.15, -0.45, 0.0), pr = b - vec3(1.15, -0.45, 0.0);
  float pans = min(sdCyl(pl, 0.3, 0.015), sdCyl(pr, 0.3, 0.015));
  float cords = min(sdCapsule(b, vec3(-1.15, 0, 0), vec3(-1.15, -0.45, 0), 0.008), sdCapsule(b, vec3(1.15, 0, 0), vec3(1.15, -0.45, 0), 0.008));
  r = U(r, vec2(min(min(beam, post), min(pans, cords)), 0.0));
  return r;
}`,
  },
  /* 04 · one seed node grown into a thread network of unequal small solids, under a glass dome */
  W04: {
    cam: 5.2,
    targetY: 0.1,
    map: /* glsl */ `
vec2 map(vec3 p) {
  float grow = smoothstep(0.0, 1.0, clamp(mod(uTime, 30.0) * 0.55, 0.0, 1.0));
  vec2 r = vec2(sdSphere(p - vec3(0, 0.2, 0), 0.2), 1.0);
  vec3 prev = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float a = float(i) * 0.8976 + 0.3;
    float rr = 0.95 + 0.25 * sin(float(i) * 2.1);
    vec3 c = vec3(cos(a) * rr, 0.05 + 0.35 * sin(float(i) * 1.7), sin(a) * rr) * grow;
    vec3 q = p - c;
    float k = mod(float(i), 3.0);
    float solid = k < 0.5 ? sdRBox(q, vec3(0.11), 0.02) : (k < 1.5 ? sdSphere(q, 0.12) : sdOcta(q, 0.17));
    r = U(r, vec2(solid, 0.0));
    r = U(r, vec2(sdCapsule(p, vec3(0, 0.2, 0), c, 0.012), 0.0));
    if (i > 0) r = U(r, vec2(sdCapsule(p, prev, c, 0.008), 0.0));
    float ph = fract(uTime * 0.5 + float(i) * 0.37);
    r = U(r, vec2(sdSphere(p - mix(vec3(0, 0.2, 0), c, ph), 0.03), 1.0));
    prev = c;
  }
  float base = sdCyl(p - vec3(0, -0.72, 0), 1.75, 0.04);
  // an open wire cage instead of a solid dome, so the network stays visible
  vec3 c = p - vec3(0, -0.68, 0);
  float cage = sdTorus(c, vec2(1.72, 0.012));
  for (int k = 0; k < 3; k++) {
    vec3 q = c; q.xz *= rot(float(k) * 1.0472);
    q.xy = q.yx;
    cage = min(cage, max(sdTorus(q, vec2(1.72, 0.01)), -c.y));
  }
  cage = min(cage, sdSphere(c - vec3(0, 1.72, 0), 0.05));
  r = U(r, vec2(base, 0.0));
  r = U(r, vec2(cage, 1.0));
  return r;
}`,
  },
  /* 05 · a winged seed glides over invented contour strata through drifting grain weather */
  W05: {
    cam: 5.4,
    relax: 0.55,
    map: /* glsl */ `
float terrain(vec2 xz) { float h = fbm(xz * 0.7 + 3.0); return floor(h * 9.0) / 9.0 * 0.9 - 0.75; }
vec2 map(vec3 p) {
  float slab = sdBox(p - vec3(0, -0.7, 0), vec3(2.2, 0.55, 1.5));
  float ground = max((p.y - terrain(p.xz)) * 0.5, slab);
  vec2 r = vec2(ground, 0.0);
  float a = uTime * 0.35;
  vec3 c = vec3(cos(a) * 1.25, 0.55 + 0.12 * sin(a * 2.0), sin(a) * 0.9);
  vec3 q = p - c;
  q.xz *= rot(-a - 1.5708);
  q.xy *= rot(0.25 * sin(uTime * 3.0));
  float nut = length(q / vec3(0.11, 0.08, 0.08)) * 0.08 - 0.08;
  vec3 wq = q - vec3(0.32, 0.0, 0.0);
  wq.yz *= rot(uTime * 6.0);
  float wing = sdRBox(wq, vec3(0.3, 0.012, 0.09 + 0.04 * cos(wq.x * 5.0)), 0.01);
  r = U(r, vec2(min(nut, wing), 1.0));
  vec3 g = p + vec3(uTime * 0.25, 0.0, 0.0);
  vec3 gi = floor(g / 0.5);
  vec3 gq = mod(g, 0.5) - 0.25;
  float gd = length(gq) - 0.018 * step(hash3(gi), 0.25);
  gd = max(gd, sdBox(p - vec3(0, 0.6, 0), vec3(2.2, 0.8, 1.5)));
  return U(r, vec2(gd, 2.0));
}`,
    surf: /* glsl */ `
vec3 surf(vec3 p, vec3 n, float mat, float tone) {
  if (mat > 1.5) return vec3(0.8, 0.0, 0.45);
  if (mat > 0.5) return vec3(tone, 0.0, 1.0);
  float band = step(0.9, fract((p.y + 0.75) * 10.0 + 0.05));
  return vec3(tone * 0.85, band > 0.5 && n.y < 0.6 ? 1.0 : 0.0, 1.0);
}`,
  },
  /* 06 · one faceted stone seen two ways: shaded stipple on the left, banded heat tone on the right */
  W06: {
    cam: 4.4,
    map: /* glsl */ `
vec2 map(vec3 p) {
  p.xz *= rot(uTime * 0.25); p.xy *= rot(0.3 + 0.1 * sin(uTime * 0.2));
  const float phi = 1.618034;
  vec3 a = normalize(vec3(0.0, 1.0, phi)), b = normalize(vec3(1.0, phi, 0.0)), c = normalize(vec3(phi, 0.0, 1.0));
  vec3 q = abs(p);
  float d = max(max(dot(q, a), dot(q, b)), dot(q, c));
  vec3 ap = abs(vec3(dot(p, normalize(vec3(0, 1, -phi))), dot(p, normalize(vec3(-1, phi, 0))), dot(p, normalize(vec3(phi, 0, -1)))));
  d = max(d, max(max(ap.x, ap.y), ap.z));
  d -= 0.95;
  float smooth_ = 0.5 + 0.5 * sin(uTime * 0.3);
  float sph = length(p) - 1.05;
  return vec2(mix(d, sph, smooth_ * 0.35), 0.0);
}`,
    surf: /* glsl */ `
vec3 surf(vec3 p, vec3 n, float mat, float tone) {
  if (gUv.x > 0.0) {
    float band = floor(tone * 4.0) / 4.0;
    return vec3(band, band > 0.7 ? 1.0 : 0.0, 1.0);
  }
  return vec3(tone, 0.0, 1.0);
}`,
  },
  /* 07 · apertures on a ring around a still life; the bounding frame shrinks by about sixty percent */
  W07: {
    cam: 5.6,
    map: /* glsl */ `
vec2 map(vec3 p) {
  vec2 r = vec2(sdSphere(p - vec3(-0.25, 0.0, 0.1), 0.3), 0.0);
  r = U(r, vec2(sdRBox(p - vec3(0.3, -0.1, -0.15), vec3(0.22), 0.03), 0.0));
  r = U(r, vec2(sdCyl(p - vec3(0.05, 0.12, 0.35), 0.12, 0.28), 0.0));
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5708 + 0.4;
    vec3 c = vec3(cos(a), 0.25 * sin(float(i) * 2.0), sin(a)) * 1.9;
    vec3 q = p - c;
    q.xz *= rot(-a);
    q.xy *= rot(1.5708);
    float ring = sdTorus(q, vec2(0.2, 0.035));
    float tube = max(abs(sdCyl(q - vec3(0.0, 0.12, 0.0), 0.2, 0.12)) - 0.012, -sdCyl(q, 0.17, 1.0));
    r = U(r, vec2(min(ring, tube), 0.0));
  }
  float k = 0.5 + 0.5 * sin(uTime * 0.4);
  float s = mix(1.45, 0.58, k);
  r = U(r, vec2(sdBoxFrame(p, vec3(s), 0.012), 1.0));
  return r;
}`,
  },
  /* 08 · twenty small machined solids in a 4x5 grid above a slotted rectangular tray */
  W08: {
    cam: 5.6,
    targetY: -0.1,
    map: /* glsl */ `
vec2 map(vec3 p) {
  vec3 t = p - vec3(0.0, -0.55, 0.0);
  float tray = sdRBox(t, vec3(2.05, 0.08, 1.45), 0.03);
  vec3 sq = t; sq.x -= clamp(floor(sq.x / 0.8 + 0.5), -2.0, 2.0) * 0.8;
  sq.z -= clamp(floor(sq.z / 0.72 + 0.5), -1.5, 1.5) * 0.72;
  tray = max(tray, -sdBox(sq - vec3(0, 0.08, 0), vec3(0.26, 0.06, 0.2)));
  vec2 r = vec2(tray, 0.0);
  vec2 cellId = vec2(clamp(floor(p.x / 0.8 + 0.5), -2.0, 2.0), clamp(floor(p.z / 0.72 + 0.5 - 0.5), -2.0, 1.0));
  vec3 q = p; q.x -= cellId.x * 0.8; q.z -= (cellId.y + 0.5) * 0.72;
  float idn = cellId.x + 2.0 + (cellId.y + 2.0) * 5.0;
  float drop = idn == 7.0 ? fract(uTime * 0.22) : 0.0;
  q.y -= 0.35 - drop * 0.75 + 0.03 * sin(uTime + idn);
  float k = mod(idn, 5.0);
  float solid = k < 0.5 ? sdRBox(q, vec3(0.17), 0.02)
             : k < 1.5 ? sdCyl(q, 0.15, 0.15)
             : k < 2.5 ? sdTorus(q, vec2(0.15, 0.055))
             : k < 3.5 ? sdCapsule(q, vec3(-0.12, 0, 0), vec3(0.12, 0, 0), 0.1)
             : max(sdSphere(q + vec3(0, 0.08, 0), 0.2), -q.y - 0.08);
  r = U(r, vec2(solid, idn == 7.0 ? 1.0 : 0.0));
  // dashed path under the moving solid
  vec3 dp = p - vec3(cellId.x * 0.8, 0.0, (cellId.y + 0.5) * 0.72);
  if (idn == 7.0) {
    dp.y = mod(dp.y + 0.05, 0.12) - 0.06;
    r = U(r, vec2(max(sdSphere(dp, 0.012), abs(p.y + 0.1) - 0.38), 1.0));
  }
  return r;
}`,
  },
  /* 09 · a ruled wave tank with ripple rings from several origins and a step-wedge calibration scale */
  W09: {
    cam: 5.4,
    relax: 0.6,
    map: /* glsl */ `
float waves(vec2 xz) {
  float h = 0.0;
  vec2 o1 = vec2(-0.9, -0.3), o2 = vec2(0.8, 0.45), o3 = vec2(0.2, -0.6);
  h += sin(length(xz - o1) * 9.0 - uTime * 2.2) / (1.0 + length(xz - o1) * 3.0);
  h += sin(length(xz - o2) * 8.0 - uTime * 1.8) / (1.0 + length(xz - o2) * 3.0);
  h += sin(length(xz - o3) * 10.0 - uTime * 2.6) / (1.0 + length(xz - o3) * 3.0);
  return h * 0.05;
}
vec2 map(vec3 p) {
  vec3 b = vec3(2.0, 0.45, 1.2);
  float walls = max(sdBox(p, b), -sdBox(p - vec3(0, 0.05, 0), b - vec3(0.04, 0.0, 0.04)));
  float water = max((p.y - 0.3 - waves(p.xz)) * 0.6, sdBox(p, b - vec3(0.04, 0.02, 0.04)));
  vec2 r = U(vec2(walls, 0.0), vec2(water, 0.0));
  vec3 s = p - vec3(0.0, -0.45, -1.45);
  float i = clamp(floor(s.x / 0.42 + 0.5), -4.0, 4.0);
  s.x -= i * 0.42;
  float hh = 0.06 + (i + 4.0) * 0.05;
  r = U(r, vec2(sdBox(s - vec3(0, hh, 0), vec3(0.19, hh, 0.12)), 0.0));
  vec3 pin = p - vec3(-0.9, 0.0, -0.3);
  r = U(r, vec2(min(sdSphere(pin - vec3(0, 0.62, 0), 0.06), sdCyl(pin - vec3(0, 0.45, 0), 0.012, 0.2)), 1.0));
  return r;
}`,
    surf: /* glsl */ `
vec3 surf(vec3 p, vec3 n, float mat, float tone) {
  if (mat > 0.5) return vec3(tone, 1.0, 1.0);
  float rule = step(0.93, fract(p.x * 2.5)) * step(abs(p.y), 0.5) * step(0.9, abs(n.z));
  return vec3(tone, rule, 1.0);
}`,
  },
  /* 10 · a leaf skeleton whose veins are a circuit; one vein pulses out of phase and a ring closes on it */
  W10: {
    cam: 4.6,
    map: /* glsl */ `
vec2 map(vec3 p) {
  p.xz *= rot(0.5); p.yz *= rot(-0.25);
  float c1 = length(p.xz - vec2(0.0, 1.35)) - 1.9;
  float c2 = length(p.xz - vec2(0.0, -1.35)) - 1.9;
  float leaf2d = max(c1, c2);
  float leaf = max(leaf2d, abs(p.y) - 0.025);
  vec2 r = vec2(leaf, 0.0);
  float mid = sdCapsule(p, vec3(-1.6, 0.03, 0.0), vec3(1.7, 0.03, 0.0), 0.035);
  r = U(r, vec2(mid, 0.0));
  float pulseId = mod(floor(uTime * 0.5), 6.0);
  for (int i = 0; i < 6; i++) {
    float x = -1.1 + float(i) * 0.45;
    float side = mod(float(i), 2.0) < 0.5 ? 1.0 : -1.0;
    vec3 a = vec3(x, 0.03, 0.0);
    vec3 b = vec3(x + 0.3, 0.03, side * 0.42);
    vec3 c = vec3(x + 0.3, 0.03, side * 0.62);
    float v = min(sdCapsule(p, a, b, 0.02), sdCapsule(p, b, c, 0.02));
    float pad = sdCyl(p - c - vec3(0, 0.0, 0), 0.06, 0.03);
    bool hot = float(i) == pulseId && fract(uTime * 0.5) < 0.75;
    r = U(r, vec2(min(v, pad), hot ? 1.0 : 0.0));
    if (float(i) == pulseId) {
      float k = fract(uTime * 0.5);
      r = U(r, vec2(sdTorus(p - c, vec2(mix(0.45, 0.09, k), 0.012)), 1.0));
    }
  }
  return r;
}`,
  },
  /* 11 · a film strip unspools into a waveform that becomes a musical staff */
  W11: {
    cam: 6.2,
    relax: 0.7,
    map: /* glsl */ `
vec2 map(vec3 p) {
  vec2 r = vec2(1e9, 0.0);
  // strip
  vec3 s = p - vec3(-1.75, 0.0, 0.0);
  s.yz *= rot(0.35 * sin(s.x * 1.2 + uTime * 0.6));
  float strip = sdBox(s, vec3(0.85, 0.3, 0.012));
  vec3 h = s; h.x = mod(h.x + uTime * 0.3, 0.16) - 0.08; h.y = abs(h.y) - 0.24;
  strip = max(strip, -sdBox(h, vec3(0.035, 0.03, 0.1)));
  vec3 f = s; f.x = mod(f.x + uTime * 0.3, 0.46) - 0.23;
  strip = max(strip, -sdBox(f, vec3(0.19, 0.15, 0.1)) + 0.0) ;
  float frames = max(sdBox(f, vec3(0.19, 0.15, 0.006)), sdBox(s, vec3(0.85, 0.3, 0.02)));
  r = U(r, vec2(min(strip, frames + 0.004), 0.0));
  // waveform
  float x = p.x;
  float env = smoothstep(-0.9, -0.5, x) * (1.0 - smoothstep(0.5, 0.9, x));
  float y = env * 0.3 * sin(x * 11.0 - uTime * 2.0) * (0.6 + 0.4 * sin(x * 3.1 + uTime));
  float wave = length(vec2(p.y - y, p.z)) * 0.45 - 0.022;
  wave = max(wave, abs(x) - 0.92);
  r = U(r, vec2(wave, 0.0));
  // staff
  vec3 st = p - vec3(1.75, 0.0, 0.0);
  float lines = 1e9;
  for (int i = 0; i < 5; i++) lines = min(lines, sdCapsule(st, vec3(-0.85, -0.3 + float(i) * 0.15, 0), vec3(0.85, -0.3 + float(i) * 0.15, 0), 0.008));
  r = U(r, vec2(lines, 0.0));
  for (int i = 0; i < 4; i++) {
    float nx = mod(float(i) * 0.45 - uTime * 0.25, 1.8) - 0.9;
    float ny = -0.3 + floor(hash(vec2(float(i), floor((float(i) * 0.45 - uTime * 0.25) / 1.8))) * 9.0) * 0.075;
    vec3 nq = st - vec3(nx, ny, 0.0);
    nq.xy *= rot(-0.4);
    float head = length(nq / vec3(0.075, 0.052, 0.04)) * 0.045 - 0.045;
    float stem = sdBox(st - vec3(nx + 0.065, ny + 0.17, 0.0), vec3(0.008, 0.17, 0.008));
    r = U(r, vec2(min(head, stem), 1.0));
  }
  return r;
}`,
  },
  /* L1 · voxel columns assemble into a little level; a small character hops across the top */
  L1: {
    cam: 4.8,
    targetY: 0.0,
    map: /* glsl */ `
float colH(vec2 id) {
  float h = floor(fbm(id * 0.33 + 4.0) * 7.0) * 0.16 - 0.2;
  float rise = smoothstep(0.0, 1.0, clamp(mod(uTime, 28.0) * 0.6 - hash(id) * 0.8, 0.0, 1.0));
  return mix(-0.8, h, rise);
}
vec2 map(vec3 p) {
  float sp = 0.34;
  vec2 id = clamp(floor(p.xz / sp + 0.5), -4.0, 4.0);
  vec3 q = p; q.xz -= id * sp;
  float h = colH(id);
  float col = sdRBox(q - vec3(0, (h - 0.8) * 0.5, 0), vec3(sp * 0.46, (h + 0.8) * 0.5, sp * 0.46), 0.015);
  vec2 r = vec2(col * 0.8, 0.0);
  float t = uTime * 0.6;
  vec2 cid = vec2(floor(mod(t, 9.0)) - 4.0, 0.0);
  float hop = fract(t);
  vec2 nid = cid + vec2(1.0, 0.0);
  vec3 cp = vec3(mix(cid.x, nid.x, hop) * sp, mix(colH(cid), colH(nid), hop) + 0.18 + sin(hop * 3.1416) * 0.35, 0.0);
  r = U(r, vec2(sdCapsule(p, cp, cp + vec3(0, 0.14, 0), 0.07), 1.0));
  return r;
}`,
  },
};

export function specimenSource(id: string): string | null {
  const s = SPECS[id];
  if (!s) return null;
  return (
    LIB +
    `#define CAM_TARGET_Y ${(s.targetY ?? 0).toFixed(3)}\n#define MARCH_RELAX ${(s.relax ?? 0.9).toFixed(3)}\n` +
    s.map +
    (s.surf ?? DEFAULT_SURF) +
    COMMON_MAIN
  );
}

export function specimenCamera(id: string): number {
  return SPECS[id]?.cam ?? 6;
}

export const SPECIMEN_IDS = Object.keys(SPECS);
