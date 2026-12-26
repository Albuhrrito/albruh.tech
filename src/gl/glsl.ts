/* Shared GLSL. Every program renders straight into the cell-resolution canvas and dithers per cell. */

export const PRELUDE = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2D uBlue;      // 128x128 void-and-cluster ranks
uniform vec3 uRamp[6];
uniform vec3 uLime;
uniform vec3 uCream;
uniform vec3 uLimeHot;
uniform float uTime;
out vec4 fragColor;

float blue(vec2 c) {
  ivec2 i = ivec2(mod(floor(c), 128.0));
  return (texelFetch(uBlue, i, 0).r * 255.0 + 0.5) / 256.0;
}

// Six inks, dark to light, dithered between neighbours. Outside the body: transparent.
vec4 ramp(float tone, float cover, vec2 cell) {
  if (cover <= 0.15 + 0.7 * blue(cell + vec2(61.0, 37.0))) return vec4(0.0);
  float q = clamp(floor(clamp(tone, 0.0, 1.0) * 5.0 + blue(cell)), 0.0, 5.0);
  return vec4(uRamp[int(q)], 1.0);
}
// Specimens are lit for a brighter middle: 0.5 lands just under the accent ink.
vec4 inks(float tone, float cover, vec2 cell) {
  return ramp(tone < 0.5 ? tone * 1.44 : 0.72 + (tone - 0.5) * 0.56, cover, cell);
}
`;

/* ---------------------------------------------------------------------------------------------
   Bust: a depth-displaced relief mesh. The pointer is the key light; the camera orbits a little.
   --------------------------------------------------------------------------------------------- */
export const BUST_VS = /* glsl */ `#version 300 es
precision highp float;
in vec2 aUv;
uniform sampler2D uGeo;   // depth, 16-bit float
uniform mat3 uRot;
uniform float uDepth;
uniform float uFlatten;
uniform float uAspect;   // texture width / height
uniform float uPivot;
uniform vec2 uFit;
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
  gl_Position = vec4(p.x / (0.5 * uAspect) * uFit.x, p.y / 0.5 * uFit.y, -p.z * 0.5, w);
}`;

export const BUST_FS = /* glsl */ `
uniform sampler2DArray uMaps; // albedo, matte, fine detail, normal x, normal y
uniform sampler2D uGeo;   // depth
uniform sampler2D uPhoto; // the colour photograph, same crop
uniform mat3 uRot;
uniform vec3 uLight;      // object space
uniform float uAspect;
uniform float uDepth;
uniform float uFlatten;
uniform float uFull;      // 0 = silhouette, 1 = full frame (background shown)
uniform float uReveal;    // cells turn from ink into the colour photograph
uniform vec2 uClick;      // x = depth at click, y = seconds since click (negative = none)
in vec2 vUv;
in vec3 vPos;

float map(float k) { return texture(uMaps, vec3(vUv, k)).r; }

// march the depth map towards the light: nose, brow, chin and collar throw real shadows. The first step is
// jittered per cell, so what would be bands across a cheek becomes grain.
float castShadow(vec3 L, float d0, float jit) {
  if (L.z <= 0.02) return 0.0;
  float s = 1.0;
  vec2 dir = vec2(L.x / uAspect, -L.y);
  for (int i = 0; i < 16; i++) {
    float t = 0.012 + 0.0135 * (float(i) + jit);
    float over = textureLod(uGeo, vUv + dir * t, 0.0).r * uDepth - (d0 * uDepth + L.z * t * 0.6 + 0.004);
    s = min(s, 1.0 - clamp(over * 26.0 / (1.0 + t * 6.0), 0.0, 1.0));
  }
  return s;
}

void main() {
  vec2 cell = gl_FragCoord.xy;
  if (uReveal > 0.0 && blue(cell + vec2(17.0, 91.0)) < uReveal) { fragColor = vec4(texture(uPhoto, vUv).rgb, 1.0); return; }
  float albedo = map(0.0), matte = map(1.0), detail = map(2.0), depth = texture(uGeo, vUv).r;
  vec3 n = vec3(map(3.0) * 2.0 - 1.0, 1.0 - map(4.0) * 2.0, 0.0);
  n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
  n = normalize(mix(n, vec3(0.0, 0.0, 1.0), uFlatten));
  n = normalize(uRot * n);
  vec3 L = normalize(uLight - vPos);
  // raking key light at constant distance: direction changes, exposure does not, so the face never floods
  float diff = clamp((dot(n, L) + 0.18) / 1.18, 0.0, 1.0);
  diff *= diff * (3.0 - 2.0 * diff);
  float shade = mix(0.5, 1.0, mix(castShadow(L, depth, blue(cell + vec2(83.0, 11.0))), 1.0, uFlatten));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, H), 0.0), 28.0) * 0.14 * shade;
  // earthshine: the planet behind lights the outline
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.2) * 0.34;
  float lit = mix(0.22 + 1.0 * diff * shade, 0.95, uFull * 0.65);
  float expo = albedo * lit * 1.42 + (spec + rim) * (1.0 - uFull);
  float over = max(expo - 0.62, 0.0);
  float tone = expo > 0.62 ? 0.62 + 0.36 * (1.0 - exp(-over / 0.36)) : expo;
  // fine detail rides on top at every exposure (eyes, brows, beard survive the key light)
  tone += (detail - 0.5) * 0.75 * (0.4 + tone) * (1.0 - uFull * 0.4);
  // dissolve the sides near the frame edge so nothing is cut straight
  float edge = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
  float cover = mix(matte * edge, 1.0, uFull);
  // the background, visible only in the full frame, sits a little darker than the subject
  tone *= mix(1.0, mix(0.7, 1.0, smoothstep(0.02, 0.6, matte)), uFull);

  vec4 c = ramp(tone, cover, cell);
  if (c.a <= 0.0) discard;

  // click: two contours of equal depth sweep outwards across the face
  if (uClick.y >= 0.0 && uClick.y < 2.2 && matte > 0.5) {
    float s = uClick.y * 0.38;
    float fade = 1.0 - smoothstep(1.2, 2.2, uClick.y);
    float w = 0.012;
    float hit = max(1.0 - smoothstep(0.0, w, abs(depth - (uClick.x + s))), 1.0 - smoothstep(0.0, w, abs(depth - (uClick.x - s))));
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
