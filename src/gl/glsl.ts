/* Shared GLSL. Every program renders straight into the cell-resolution canvas and dithers per cell. */

export const PRELUDE = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uBlue;      // 128x128 void-and-cluster ranks
uniform vec3 uInk;
uniform vec3 uLime;
uniform vec3 uCream;
uniform vec3 uLimeHot;
uniform float uTime;
out vec4 fragColor;

float blue(vec2 c) {
  ivec2 i = ivec2(mod(floor(c), 128.0));
  return (texelFetch(uBlue, i, 0).r * 255.0 + 0.5) / 256.0;
}
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float bayer(vec2 c) { return fract(bayer8(c) + 0.5 / 64.0); }

// Three inks inside the body: ink (shadow), lime (mid), cream (high). Outside the body: transparent.
vec4 inks(float tone, float cover, float ordered, vec2 cell) {
  float th = ordered > 0.5 ? bayer(cell) : blue(cell);
  float th2 = blue(cell + vec2(61.0, 37.0));
  if (cover <= 0.15 + 0.7 * th2) return vec4(0.0);
  float q = clamp(floor(clamp(tone, 0.0, 1.0) * 2.0 + th), 0.0, 2.0);
  vec3 c = q < 0.5 ? uInk : (q < 1.5 ? uLime : uCream);
  return vec4(c, 1.0);
}
// More quantisation levels (the "bit depth climb" of the pull-back): ink -> lime -> cream ramp.
vec4 inksN(float tone, float cover, float levels, vec2 cell) {
  float th = blue(cell);
  float th2 = blue(cell + vec2(61.0, 37.0));
  if (cover <= 0.15 + 0.7 * th2) return vec4(0.0);
  float n = max(levels - 1.0, 2.0);
  float q = clamp(floor(clamp(tone, 0.0, 1.0) * n + th), 0.0, n) / n;
  vec3 c = q < 0.5 ? mix(uInk, uLime, q * 2.0) : mix(uLime, uCream, q * 2.0 - 1.0);
  return vec4(c, 1.0);
}
`;

/* ---------------------------------------------------------------------------------------------
   Bust: a depth-displaced relief mesh. The pointer is the key light; the camera orbits a little.
   --------------------------------------------------------------------------------------------- */
export const BUST_VS = /* glsl */ `#version 300 es
precision highp float;
in vec2 aUv;
uniform sampler2D uGeo;
uniform mat3 uRot;
uniform float uDepth;
uniform float uFlatten;
uniform float uAspect;   // texture width / height
uniform float uPivot;
out vec2 vUv;
out vec3 vPos;
void main() {
  vUv = aUv;
  float d = texture(uGeo, aUv).r;
  vec3 p = vec3((aUv.x - 0.5) * uAspect, 0.5 - aUv.y, d * uDepth * (1.0 - uFlatten));
  vec3 pv = vec3(0.0, 0.0, uPivot);
  p = uRot * (p - pv) + pv;
  vPos = p;
  float w = 1.0 - p.z * 0.32;
  gl_Position = vec4(p.x / (0.5 * uAspect), p.y / 0.5, -p.z * 0.5, w);
}`;

export const BUST_FS = /* glsl */ `
uniform sampler2D uTone;
uniform sampler2D uGeo;
uniform mat3 uRot;
uniform vec3 uLight;      // object space
uniform float uFlatten;
uniform float uFull;      // 0 = silhouette, 1 = full frame (background shown)
uniform float uLevels;    // 3 = three inks, more = pull-back
uniform float uReveal;    // cells drop out to show the colour photograph underneath
uniform vec2 uClick;      // x = depth at click, y = seconds since click (negative = none)
uniform vec2 uCellOrigin;
in vec2 vUv;
in vec3 vPos;
void main() {
  vec2 cell = gl_FragCoord.xy;
  if (uReveal > 0.0 && blue(cell + vec2(17.0, 91.0)) < uReveal) discard;
  vec4 t = texture(uTone, vUv);
  vec4 g = texture(uGeo, vUv);
  float matte = t.g;
  vec3 n = vec3(g.g * 2.0 - 1.0, -(g.b * 2.0 - 1.0), 0.0);
  n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
  n = normalize(mix(n, vec3(0.0, 0.0, 1.0), uFlatten));
  n = normalize(uRot * n);
  vec3 L = uLight - vPos;
  float dist = length(L);
  L /= dist;
  // raking key light at constant distance: direction changes, exposure does not, so the face never floods
  float diff = clamp((dot(n, L) + 0.18) / 1.18, 0.0, 1.0);
  diff *= diff * (3.0 - 2.0 * diff);
  float att = 1.0;
  float key = diff;
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, H), 0.0), 28.0) * 0.12 * att;
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.5) * 0.18;
  float lit = mix(0.14 + 1.0 * key, 0.95, uFull * 0.65);
  float expo = t.r * lit * 1.18 + (spec + rim) * (1.0 - uFull);
  // filmic shoulder: linear to 0.5, then rolls off towards 0.8 so highlights keep separation
  float over = max(expo - 0.5, 0.0);
  float tone = expo > 0.5 ? 0.5 + 0.3 * (1.0 - exp(-over / 0.3)) : expo;
  // fine detail rides on top at every exposure (eyes, brows, beard survive the key light)
  tone += (t.b - 0.5) * 0.6 * (0.45 + tone) * (1.0 - uFull * 0.5);
  float body = smoothstep(0.02, 0.6, matte);
  // dissolve the sides near the frame edge so nothing is cut straight
  float edge = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
  float cover = mix(matte * edge, 1.0, uFull);
  // background (only visible in full frame) sits a little darker than the subject
  tone = mix(tone * mix(0.78, 1.0, body), tone, 1.0 - uFull);

  vec4 c = uLevels > 3.5 ? inksN(tone, cover, uLevels, cell) : inks(tone, cover, 0.0, cell);
  if (c.a <= 0.0) discard;

  // click: two lime contours of equal depth sweep outwards across the face
  if (uClick.y >= 0.0 && uClick.y < 2.2 && matte > 0.5) {
    float s = uClick.y * 0.38;
    float dd = g.r;
    float fade = 1.0 - smoothstep(1.2, 2.2, uClick.y);
    float w = 0.012;
    float hit = max(1.0 - smoothstep(0.0, w, abs(dd - (uClick.x + s))), 1.0 - smoothstep(0.0, w, abs(dd - (uClick.x - s))));
    if (hit * fade > blue(cell + vec2(5.0, 3.0))) c = vec4(uLimeHot, 1.0);
  }
  fragColor = c;
}`;

/* Clicks anywhere: dithered lime rings. Drawn last, over everything. */
export const FULL_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const RIPPLE_FS = /* glsl */ `
uniform vec4 uRipples[6];   // x, y (cells, GL space), age seconds, strength
uniform float uCell;        // css px per cell
uniform vec3 uLoupe;        // x, y (cells), radius cells (0 = hidden)
void main() {
  vec2 cell = gl_FragCoord.xy;
  float a = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 r = uRipples[i];
    if (r.w <= 0.0) continue;
    float rad = (r.z * 520.0 + r.z * r.z * -90.0) / uCell;
    float d = abs(length(cell - r.xy) - rad);
    float ring = 1.0 - smoothstep(0.0, 2.2 + r.z * 3.0, d);
    float inner = 1.0 - smoothstep(0.0, 1.2, abs(length(cell - r.xy) - rad * 0.62));
    float fade = (1.0 - smoothstep(0.0, 1.1, r.z)) * r.w;
    a = max(a, max(ring, inner * 0.55) * fade);
  }
  if (uLoupe.z > 0.0) {
    float d = abs(length(cell - uLoupe.xy) - uLoupe.z);
    a = max(a, (1.0 - smoothstep(0.0, 0.9, d)) * 0.7);
  }
  if (a <= blue(cell + vec2(29.0, 71.0))) discard;
  fragColor = vec4(uLime, 1.0);
}`;
