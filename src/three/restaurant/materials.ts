/**
 * Materials of the dining room. Diffuse light is baked (static lamps in one
 * map, the candles in a second one that flickers); reflections are computed:
 * a cube map of the lit room corrected for the shape of the room, the open
 * undersides of the lamps as exact mirror images, and a real mirror image for
 * the floor or the bar top.
 */
import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  FrontSide,
  Matrix4,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
  type IUniform,
  type Side,
  type Texture,
} from 'three';

/** Inner size of the room (three.js axes) and its lamps; must agree with scripts/models/restaurant_room.py. */
export const ROOM = { x: 4.5, y: 3.6, z: 7 };

export interface Shared extends Record<string, IUniform> {
  tEnv: IUniform<Texture | null>;
  /** Point the reflections were captured from, and the number of mip levels. */
  uEnv: IUniform<Vector4>;
  /** Brightness of the three candle groups. */
  uFlicker: IUniform<Vector3>;
  /** Light follows the choice of table: x, z, radius, strength. */
  uSpot: IUniform<Vector4>;
  /** Focus distance, blur at infinity, exposure (low quality only), time. */
  uLens: IUniform<Vector4>;
  tMirror: IUniform<Texture | null>;
  uMirror: IUniform<Matrix4>;
  /** How much of the mirror image the floor and the bar top show, size of the image in pixels. */
  uMirrorMix: IUniform<Vector4>;
}

export const createShared = (): Shared => ({
  tEnv: { value: null },
  uEnv: { value: new Vector4(0, 1.4, 0, 0) },
  uFlicker: { value: new Vector3(1, 1, 1) },
  uSpot: { value: new Vector4(0, 0, 1, 0) },
  uLens: { value: new Vector4(3, 0, 1, 0) },
  tMirror: { value: null },
  uMirror: { value: new Matrix4() },
  uMirrorMix: { value: new Vector4(0, 0, 1, 1) },
});

/** Filmic curve (AgX with a little more contrast and colour). Returns display values. */
export const GRADE = /* glsl */ `
vec3 grade(vec3 c) {
  c = mat3(0.842479, 0.042328, 0.042376, 0.078434, 0.878469, 0.078434, 0.079224, 0.079166, 0.879143) * max(c, vec3(0.0));
  c = clamp((log2(max(c, vec3(1e-10))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + 0.4298 * a + 0.1191 * c - 0.00232;
  c = pow(max(c, vec3(0.0)), vec3(1.26));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * 1.16;
  return clamp(mat3(1.196879, -0.052897, -0.052972, -0.098021, 1.151903, -0.098043, -0.099030, -0.098961, 1.151074) * c, 0.0, 1.0);
}`;

const VERTEX = /* glsl */ `
attribute vec2 uv1;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vLm;
varying vec3 vL;
#ifdef FINISH
attribute vec4 color;
varying vec2 vFinish;
#endif
#ifdef USE_INSTANCING
attribute vec4 aTile;
attribute vec4 aLamp;
varying vec4 vLamp;
varying vec4 vTile;
#endif
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  n = mat3(instanceMatrix) * n;
  vLamp = aLamp;
  vTile = aTile;
  #endif
  p = modelMatrix * p;
  vP = p.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vUv = (vec2(uv.x, 1.0 - uv.y) - 0.5) * 16.0;
  #ifdef USE_INSTANCING
  vLm = aTile.xy + uv1 * aTile.zw;
  vL = normalize(vec3(aLamp.x, aLamp.y + 0.07, aLamp.z) - vP);
  #else
  vLm = uv1;
  // Main direction of the light: every lamp of the plan, weighted by distance.
  vec3 sum = vec3(0.0, 0.02, 0.0);
  for (int i = 0; i < 9; i++) {
    vec3 d = LAMPS[i].xyz - vP;
    sum += d / pow(dot(d, d), 1.5);
  }
  vL = normalize(sum);
  #endif
  #ifdef FINISH
  vFinish = color.xy;
  #endif
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const HEAD = /* glsl */ `
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vLm;
varying vec3 vL;
uniform samplerCube tEnv;
uniform vec4 uEnv;
uniform vec3 uFlicker;
uniform vec4 uSpot;
uniform vec4 uLens;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 WARM = vec3(1.0, 0.725, 0.46);
const vec3 FLAME = vec3(1.588, 0.889, 0.365);
float sq(float x) { return x * x; }

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

/** The room dims a little around the table that is being chosen. */
float attention(vec3 p) {
  float d = length(p.xz - uSpot.xy);
  return mix(1.0, mix(1.12, 0.42, smoothstep(uSpot.z * 0.75, uSpot.z * 1.9, d)), uSpot.w);
}

/** Room reflection, corrected for the walls being near. */
vec3 room(vec3 p, vec3 r, float rough) {
  vec3 a = (BOX - p) / r, b = (vec3(-BOX.x, 0.0, -BOX.z) - p) / r;
  vec3 m = max(a, b);
  vec3 hit = p + r * min(min(m.x, m.y), m.z);
  return textureLod(tEnv, hit - uEnv.xyz, sqrt(rough) * uEnv.w).rgb;
}

/** Mirror image of a lamp hanging above: lamp = x, height of the rim, z, radius. */
vec3 lampImage(vec3 p, vec3 r, vec4 lamp, float rough) {
  if (r.y < 0.02) return vec3(0.0);
  float t = (lamp.y - p.y) / r.y;
  if (t < 0.0) return vec3(0.0);
  float d = length(p.xz + r.xz * t - lamp.xz);
  float soft = lamp.w * 0.05 + t * rough * 0.75;
  float k = sq(lamp.w / (lamp.w + soft * 0.8));
  float inside = 1.0 - smoothstep(lamp.w - soft, lamp.w + soft, d);
  float bulb = 1.0 - smoothstep(lamp.w * 0.27 - soft, lamp.w * 0.27 + soft, d);
  float core = sq(lamp.w * 0.27 / (lamp.w * 0.27 + soft));
  return WARM * (inside * 3.2 * k + bulb * 34.0 * core);
}

/** Mirror image of the two upright lights beside the door, behind the visitor: a thin line on everything that shines. */
vec3 slotImage(vec3 p, vec3 r, float rough) {
  float t = (BOX.z - p.z) / max(r.z, 0.04);
  vec2 h = p.xy + r.xy * t;
  float x = min(abs(h.x - 1.55), abs(h.x + 1.55));
  float soft = 0.012 + t * rough * 0.55 + min(fwidth(h.x), 3.0) * 0.75;
  float high = 0.02 + t * rough * 0.55 + min(fwidth(h.y), 2.0) * 0.5;
  float line = (1.0 - smoothstep(max(0.035 - soft, 0.0), 0.035 + soft, x)) * 0.05 / (0.05 + soft);
  return vec3(1.0, 0.66, 0.38) * 9.0 * line * smoothstep(0.45 - high, 0.45 + high, h.y) * (1.0 - smoothstep(2.55 - high, 2.55 + high, h.y)) * step(0.04, r.z);
}

/** Highlight of a glowing bulb on a rough surface (GGX, bulb of a few centimetres). */
float glint(vec3 n, vec3 v, vec3 p, vec4 lamp, float rough) {
  vec3 l = vec3(lamp.x, lamp.y + 0.06, lamp.z) - p;
  float d = length(l);
  l /= d;
  float down = smoothstep(0.30, 0.52, l.y); // the shade ends the light cone
  float a = sq(rough);
  float wide = min(1.0, a + 0.06 / d);
  vec3 h = normalize(l + v);
  float nh = max(dot(n, h), 0.0), nl = max(dot(n, l), 0.0);
  float q = nh * nh * (sq(wide) - 1.0) + 1.0;
  return down * nl * sq(a / wide) * sq(wide) / (3.14159 * q * q) / (d * d);
}

/** Tilts a normal by the slope of a texture laid out along st. */
vec3 bump(vec3 n, vec2 st, vec2 slope) {
  vec3 px = dFdx(vP), py = dFdy(vP);
  vec2 sx = dFdx(st), sy = dFdy(st);
  float side = sx.x * sy.y - sx.y * sy.x < 0.0 ? -1.0 : 1.0;
  vec3 t = (px * sy.y - py * sx.y) * side, b = (py * sx.x - px * sy.x) * side;
  return normalize(n - (t * slope.x + b * slope.y) * inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20)));
}

float fresnel(float nv, float f0) { return f0 + (1.0 - f0) * pow(max(1.0 - nv, 0.0), 5.0); }

#ifdef LIT
uniform sampler2D tLight;
uniform sampler2D tCandle;
uniform vec2 uPeak;
vec3 baked(vec2 uv) {
  vec3 a = texture2D(tLight, uv).rgb, c = texture2D(tCandle, uv).rgb;
  a *= a * a * uPeak.x;
  #ifdef CALM
  // Compressed colour gets blotchy in the dark, where it is lamp light anyway.
  float l = dot(a, LUMA);
  a = mix(l * vec3(1.26, 0.96, 0.66), a, smoothstep(0.08, 0.9, l));
  #endif
  return a * attention(vP) + FLAME * dot(c * c * c, uFlicker) * uPeak.y;
}
#endif

#ifdef DIRECT
#ifndef UNDER
#define UNDER 0.035
#endif
${GRADE}
#endif
/** Writes the pixel. The alpha channel tells the lens how far out of focus it is. */
void put(vec3 c, float cover) {
  c = min(max(c, vec3(0.0)), vec3(18.0));
  #ifdef DIRECT
  #ifdef CLEAR
  // Laid over a finished picture: how much brighter it gets depends on the light that is there.
  float most = max(max(c.r, c.g), max(c.b, 1e-5));
  gl_FragColor = vec4((grade(vec3((most + UNDER) * uLens.z)) - grade(vec3(UNDER * uLens.z))) * pow(c / most, vec3(0.6)), cover);
  #else
  // The reflections of the room are recorded in linear light (uLens.y above zero).
  gl_FragColor = vec4(uLens.y > 0.0 ? c : grade(c * uLens.z), cover);
  #endif
  #else
  // In the mirror image (uLens.y below zero) the height above the floor is kept instead.
  // Around the focus everything is sharp: a laid table is deeper than a point.
  float blur = uLens.y < 0.0 ? clamp(vP.y * 0.25, 0.0, 1.0) : clamp((abs(1.0 - uLens.x * gl_FragCoord.w) - 0.14) * 1.16 * uLens.y, 0.0, 1.0);
  #ifdef CLEAR
  gl_FragColor = vec4(c, cover);
  #else
  gl_FragColor = vec4(c, blur);
  #endif
  #endif
}`;

/** Surfaces with baked light: fill in colour, normal and reflection. */
const LIT_MAIN = /* glsl */ `
struct Surface { vec3 color; vec3 n; float rough; float f0; float shine; vec3 extra; };
/*SURFACE*/
void main() {
  vec3 n = normalize(vN);
  #ifdef TWO_SIDED
  if (!gl_FrontFacing) n = -n;
  #endif
  vec3 v = normalize(cameraPosition - vP);
  vec3 light = baked(vLm);
  Surface s = Surface(vec3(0.1), n, 0.7, 0.04, 0.0, vec3(0.0));
  surface(s, v, light);
  // Fine relief answers to the main direction of the baked light.
  float l0 = 0.35 + 0.65 * max(dot(n, vL), 0.0), l1 = 0.35 + 0.65 * max(dot(s.n, vL), 0.0);
  vec3 c = s.color * light * clamp(l1 / l0, 0.35, 1.9) + s.extra;
  #ifdef SHINY
  float nv = max(dot(s.n, v), 0.0);
  float occlusion = smoothstep(0.0, 0.10, dot(light, LUMA));
  c += room(vP, reflect(-v, s.n), s.rough) * fresnel(nv, s.f0) * (1.0 - s.rough * 0.75) * s.shine * occlusion;
  #endif
  put(c, 1.0);
}`;

/** Light behind the bottles: a strip along every shelf shines up a sheet of amber glass. */
const BACKLIGHT = /* glsl */ `
vec3 backlight(vec3 p) {
  float up = mod(p.y - 0.95, 0.46);
  float side = abs(mod(p.x + 1.3, 2.6) - 1.3) / 0.95;
  float k = (0.13 + 0.62 * exp(-5.0 * up)) * (1.0 - 0.42 * side * side);
  return vec3(1.0, 0.475, 0.130) * k * mix(vec3(1.0, 0.86, 0.70), vec3(1.0), smoothstep(0.08, 0.45, k));
}
`;

/** Nearest lamps of the arcade, for highlights on the bench. */
const ARCADE = /* glsl */ `
vec4 arcadeLamp(float k) { return vec4(-3.40, 1.62, 4.55 - 2.6 * k, 0.153); }`;

const SURFACES = {
  plaster: /* glsl */ `
uniform sampler2D tPattern;
void surface(inout Surface s, vec3 v, vec3 light) {
  vec4 t = texture2D(tPattern, vUv * 0.42), u = texture2D(tPattern, vUv.yx * 1.9 + 0.3);
  s.n = bump(s.n, vUv, (t.xy - 0.5) * 0.75 + (u.xy - 0.5) * 0.5);
  s.color = vec3(0.105, 0.088, 0.073) * (0.56 + 0.66 * t.z + 0.22 * u.z);
}`,
  painted: /* glsl */ `
uniform vec3 uColor;
void surface(inout Surface s, vec3 v, vec3 light) {
  s.color = uColor;
  s.rough = 0.42;
  s.shine = 0.8;
}`,
  matte: /* glsl */ `
uniform vec3 uColor;
void surface(inout Surface s, vec3 v, vec3 light) { s.color = uColor; }`,
  oak: /* glsl */ `
uniform sampler2D tPattern;
uniform vec3 uColor;
void surface(inout Surface s, vec3 v, vec3 light) {
  vec4 t = texture2D(tPattern, vUv.yx * vec2(0.8, 1.6));
  s.color = uColor * (0.35 + 1.30 * t.z);
  s.rough = 0.36 + 0.3 * (t.w - 0.5);
  s.shine = 0.9;
}`,
  leather: /* glsl */ `
uniform sampler2D tPattern;
${ARCADE}
void surface(inout Surface s, vec3 v, vec3 light) {
  vec4 t = texture2D(tPattern, vUv * 7.0);
  float worn = texture2D(tPattern, vUv * 0.55).z;
  vec3 soft = s.n;
  s.n = bump(s.n, vUv, (t.xy - 0.5) * 0.55);
  s.color = vec3(0.180, 0.081, 0.036) * (0.50 + 0.62 * t.z + 0.42 * worn);
  s.rough = 0.36 + 0.34 * (t.w - 0.5) + 0.16 * (worn - 0.5);
  s.shine = 0.8;
  float k = clamp((4.55 - vP.z) / 2.6, 0.0, 3.0);
  vec3 m = normalize(mix(soft, s.n, 0.6));
  float g = glint(m, v, vP, arcadeLamp(floor(k)), s.rough) + glint(m, v, vP, arcadeLamp(ceil(k) == floor(k) ? 9.0 : ceil(k)), s.rough);
  s.extra = WARM * g * 0.62 * smoothstep(0.01, 0.12, dot(light, LUMA)) * attention(vP);
}`,
  curtain: /* glsl */ `
uniform sampler2D tPattern;
void surface(inout Surface s, vec3 v, vec3 light) {
  vec4 t = texture2D(tPattern, vUv * vec2(9.0, 9.0));
  s.n = bump(s.n, vUv, (t.xy - 0.5) * 0.5);
  s.color = vec3(0.33, 0.285, 0.235) * (0.62 + 0.76 * t.z);
}`,
  linen: /* glsl */ `
uniform sampler2D tPattern;
void surface(inout Surface s, vec3 v, vec3 light) {
  vec2 st = vUv * 19.0;
  vec4 t = texture2D(tPattern, st);
  s.n = bump(s.n, vUv, (t.xy - 0.5) * 0.8);
  float far = smoothstep(0.35, 1.4, length(fwidth(st)) * 40.0);
  s.color = vec3(0.77, 0.715, 0.63) * mix(0.55 + 0.90 * t.z, 1.0, far);
  // Thin cloth: light comes through where it hangs, most of all in folds that turn away.
  float hang = 1.0 - smoothstep(0.35, 0.85, abs(vN.y));
  s.color *= 1.0 + 0.42 * hang + 0.12 * pow(max(1.0 - abs(dot(s.n, v)), 0.0), 3.0);
  #ifdef PRESSED
  // Ironed and folded in the cupboard: faint creases, one side catches the light.
  vec2 fold = vec2(vUv.x + 0.004 * sin(vUv.y * 21.0), abs(vUv.y) - 0.305 + 0.004 * sin(vUv.x * 17.0));
  vec2 wide = max(vec2(0.0045), fwidth(fold) * 1.3);
  vec2 line = exp(-abs(fold) / wide) * 0.0045 / wide;
  s.color *= 1.0 + (1.0 - hang) * dot(line * (smoothstep(-0.3, 0.3, fold / wide) * 0.22 - 0.13), vec2(1.0, 0.8));
  s.color *= 1.0 + (1.0 - hang) * 0.035 * sin(vUv.x * 9.0 + 2.0 * sin(vUv.y * 5.0)) * sin(vUv.y * 11.0 + 1.0);
  #endif
}`,
  marble: /* glsl */ `
${BACKLIGHT}
uniform sampler2D tPattern;
uniform sampler2D tMirror;
uniform mat4 uMirror;
uniform vec4 uMirrorMix;
void surface(inout Surface s, vec3 v, vec3 light) {
  vec4 t = texture2D(tPattern, vP.xz * 0.46 + vP.y * vec2(0.21, 0.37));
  s.color = mix(vec3(0.014, 0.0155, 0.015) * (0.6 + 0.9 * t.w), vec3(0.36, 0.31, 0.235), t.z * 0.85);
  s.rough = 0.075 + 0.05 * t.w;
  s.f0 = 0.05;
  s.shine = 1.0;
  vec3 r = reflect(-v, s.n);
  float f = fresnel(max(dot(s.n, v), 0.0), 0.05);
  if (vP.z < -5.75) { // behind the bar: only the lit wall is seen in the stone
    s.shine = 0.12;
    vec3 h = vP + r * (-7.0 - vP.z) / min(r.z, -0.02);
    s.extra = backlight(h) * f * 0.26 * step(r.z, -0.02) * step(0.95, h.y) * (1.0 - smoothstep(0.90, 0.97, abs(mod(h.x + 1.3, 2.6) - 1.3)));
  }
  #ifdef MIRROR
  float on = uMirrorMix.y * step(0.9, s.n.y) * step(1.05, vP.y);
  if (on > 0.001) {
    vec4 q = uMirror * vec4(vP, 1.0);
    vec3 m = textureLod(tMirror, q.xy / q.w, 0.0).rgb * 0.6 + textureLod(tMirror, q.xy / q.w, 1.6).rgb * 0.4;
    s.extra = m * f * on;
    s.shine *= 1.0 - on;
  }
  #endif
  for (int i = -1; i <= 1; i++) s.extra += lampImage(vP, r, vec4(1.69 * float(i), 1.92, -5.15, 0.11), 0.05) * f * s.shine;
}`,
  seat: /* glsl */ `
varying vec2 vFinish;
uniform sampler2D tPattern;
void surface(inout Surface s, vec3 v, vec3 light) {
  float nv = max(dot(s.n, v), 0.0);
  if (vFinish.x < 0.25) { // velvet: darkest straight on, light catches in the pile at the edges
    float pile = texture2D(tPattern, vUv * 1.3).z;
    float rim = pow(max(1.0 - nv, 0.0), 2.5);
    s.color = vec3(0.030, 0.0365, 0.0355) * (0.62 + 0.75 * pile) * (0.75 + 2.6 * rim);
    s.shine = 0.0;
  } else if (vFinish.x < 0.75) {
    s.color = vec3(0.055, 0.031, 0.019);
    s.rough = 0.34;
    s.shine = 1.0;
  } else {
    s.color = vec3(0.10, 0.07, 0.03);
    s.f0 = 0.7;
    s.rough = 0.22;
    s.shine = 1.0;
    s.extra = vec3(0.42, 0.29, 0.13) * light * 0.55;
  }
}`,
  // Dark glaze with a bronze rim; vUv.y is the distance from the middle.
  porcelain: /* glsl */ `
varying vec4 vLamp;
void surface(inout Surface s, vec3 v, vec3 light) {
  float rim = smoothstep(0.1385, 0.1400, vUv.y) * step(vUv.y, 0.147);
  float rings = sin(vUv.y * 1150.0) * exp(-length(fwidth(vUv)) * 900.0);
  s.color = mix(vec3(0.0125, 0.0118, 0.0115) * (1.0 + 0.35 * rings), vec3(0.15, 0.092, 0.045), rim);
  s.rough = mix(0.11, 0.24, rim);
  s.f0 = mix(0.045, 0.45, rim);
  s.shine = 0.55;
  float nv = max(dot(s.n, v), 0.0);
  vec3 r = reflect(-v, s.n);
  s.extra = (min(lampImage(vP, r, vLamp, 0.10), vec3(9.0)) + slotImage(vP, r, 0.05)) * fresnel(nv, s.f0) * attention(vP);
}`,
  ceramic: /* glsl */ `
uniform vec3 uColor;
void surface(inout Surface s, vec3 v, vec3 light) {
  s.color = uColor;
  s.rough = 0.34;
  s.shine = 1.0;
  s.extra = WARM * glint(s.n, v, vP, vec4(1.17, 3.4, -2.5, 0.05), 0.36) * 1.6;
}`,
  card: /* glsl */ `
uniform sampler2D tPattern;
void surface(inout Surface s, vec3 v, vec3 light) {
  float ink = texture2D(tPattern, vec2(vUv.x, 1.0 - vUv.y)).r;
  s.color = mix(vec3(0.022, 0.021, 0.020), vec3(0.78, 0.70, 0.56), ink);
}`,
  // Herringbone: every board gets its own tone, grain and a hint of tilt, so nothing repeats.
  floor: /* glsl */ `
uniform sampler2D tPattern;
uniform sampler2D tMirror;
uniform mat4 uMirror;
uniform vec4 uMirrorMix;
void surface(inout Surface s, vec3 v, vec3 light) {
  const float WIDE = 0.092, LONG = 6.0;
  vec2 q = vec2(vP.x + vP.z, vP.z - vP.x) * 0.70711 / WIDE;
  vec2 dx = dFdx(q), dy = dFdy(q);
  vec2 cell = floor(q);
  float d = mod(cell.x - cell.y, 2.0 * LONG);
  vec2 along; // along the board (0..LONG), across it (0..1)
  vec2 id;
  bool level = d < LONG;
  if (level) { id = vec2(cell.x - d, cell.y); along = q - id; }
  else { float up = 2.0 * LONG - 1.0 - d; id = vec2(cell.x + 500.0, cell.y - up); along = vec2(q.y - id.y, q.x - cell.x); dx = dx.yx; dy = dy.yx; }
  float r1 = hash(id), r2 = hash(id + 91.7), r3 = hash(id.yx + 17.3);
  vec2 scale = vec2(WIDE * 0.85, WIDE * 1.7);
  vec4 t = textureGrad(tPattern, along * scale + vec2(r1, r2) * 7.0, dx * scale, dy * scale);
  float footprint = max(length(dx), length(dy));
  vec2 edge = vec2(min(along.x, LONG - along.x), min(along.y, 1.0 - along.y));
  float gap = min(edge.x, edge.y);
  float joint = (1.0 - smoothstep(0.0, max(0.022, footprint * 1.2), gap)) * min(1.0, 0.030 / max(footprint, 0.001));
  float tone = (0.62 + 0.62 * r1 * r1 + 0.18 * r2) * (0.42 + 1.16 * t.z);
  s.color = mix(vec3(0.150, 0.088, 0.050), vec3(0.118, 0.077, 0.050), r2) * tone * (1.0 - 0.75 * joint);
  vec2 tilt = (vec2(r2, r3) - 0.5) * 0.011;
  float fine = exp(-footprint * 6.0);
  vec2 relief = (t.xy - 0.5) * 0.05 * fine;
  if (!level) relief = relief.yx;
  tilt += (relief.x * vec2(0.70711, 0.70711) + relief.y * vec2(-0.70711, 0.70711));
  s.n = normalize(vec3(tilt.x, 1.0, tilt.y));
  s.rough = 0.27 + 0.18 * (t.w - 0.5) + 0.10 * (r3 - 0.5);
  float nv = max(dot(s.n, v), 0.02);
  float gloss = fresnel(nv, 0.04) * (1.0 - joint * 0.8) * (0.72 + 0.40 * (r1 - 0.5));
  s.shine = 0.0;
  vec3 r = reflect(-v, s.n);
  r.y = abs(r.y);
  vec3 image = room(vP, r, s.rough * 0.8) * smoothstep(0.0, 0.12, dot(light, LUMA));
  #ifdef MIRROR
  if (uMirrorMix.x > 0.001) {
    vec4 h = uMirror * vec4(vP, 1.0);
    vec2 at = h.xy / h.w + tilt * vec2(0.9, 2.2);
    float px = uMirrorMix.w / max(h.w, 0.4); // pixels of one metre at this distance
    float height = textureLod(tMirror, at, 3.0).a * 4.0;
    float spread = height * s.rough * s.rough * 1.35 * px / nv * 0.35 + 0.5;
    float lod = clamp(log2(spread), 0.0, 5.0);
    // Reflections on satin wood stretch towards the viewer.
    float reach = min(spread * 1.5 / uMirrorMix.w, 0.11);
    vec3 m = textureLod(tMirror, at, lod).rgb * 0.30;
    m += (textureLod(tMirror, at + vec2(0.0, reach), lod).rgb + textureLod(tMirror, at - vec2(0.0, reach), lod).rgb) * 0.22;
    m += (textureLod(tMirror, at + vec2(0.0, reach * 2.1), lod).rgb + textureLod(tMirror, at - vec2(0.0, reach * 2.1), lod).rgb) * 0.13;
    image = mix(image, m, uMirrorMix.x);
  }
  #endif
  s.extra = image * gloss * (1.0 - s.rough * 0.9);
  // Long highlights of the lamps on satin wood. Where the baked light is weaker than a lamp
  // alone would make it, a table or a chair stands in between.
  float lum = dot(light, LUMA), wet = 0.0;
  for (int i = 0; i < 9; i++) {
    vec3 l = LAMPS[i].xyz - vP;
    float d2 = dot(l, l);
    l *= inversesqrt(d2);
    float cone = smoothstep(0.34, 0.60, l.y);
    if (cone <= 0.0) continue;
    vec3 half_ = normalize(l + v);
    float a = s.rough * s.rough * 1.15, nh = dot(s.n, half_);
    float q = nh * nh * (a * a - 1.0) + 1.0;
    float direct = l.y * cone * 3.0 / d2;
    float open_ = clamp(lum / (direct + 0.02) * 1.15 - 0.15, 0.0, 1.0);
    wet += a * a / (3.14159 * q * q) * fresnel(max(dot(half_, v), 0.0), 0.04) * direct * open_ / (nv + 0.25);
  }
  s.extra += WARM * min(wet, 6.0) * 0.62 * (1.0 - joint * 0.7) * attention(vP);
}`,
} as const;

export type SurfaceName = keyof typeof SURFACES;

/** Lamps above the tables as shader constants: x, bulb height, z. */
const lampList = (lamps: number[][]) =>
  `const vec4 LAMPS[9] = vec4[9](${lamps
    .slice(0, 9)
    .map((l) => `vec4(${[l[0], l[1] + 0.07, l[2], l[3]].map((v) => v.toFixed(3)).join(', ')})`)
    .join(', ')});`;

export interface Kit {
  shared: Shared;
  lamps: number[][];
  /** low quality: no film pass behind it, so the material grades its own colours. */
  direct: boolean;
  mirror: boolean;
}

const BOX = `const vec3 BOX = vec3(${ROOM.x.toFixed(2)}, ${ROOM.y.toFixed(2)}, ${ROOM.z.toFixed(2)});\n`;

export function build(kit: Kit, fragment: string, uniforms: Record<string, IUniform>, defines: Record<string, unknown>, side: Side, vertex = VERTEX): ShaderMaterial {
  const all: Record<string, unknown> = { ...defines };
  if (kit.direct) all.DIRECT = 1;
  if (kit.mirror) all.MIRROR = 1;
  return new ShaderMaterial({
    vertexShader: vertex.replace('void main', `${lampList(kit.lamps)}\nvoid main`),
    fragmentShader: `${BOX}${lampList(kit.lamps)}\n${HEAD}${fragment}`,
    uniforms: { ...kit.shared, ...uniforms },
    defines: all,
    side,
    toneMapped: false,
  });
}

export interface LightMaps {
  tLight: IUniform<Texture | null>;
  tCandle: IUniform<Texture | null>;
  uPeak: IUniform<Vector2>;
}

export interface LitOptions {
  pattern?: Texture;
  color?: [number, number, number];
  doubleSided?: boolean;
  /** Tablecloths show the folds of the cupboard. */
  pressed?: boolean;
}

const CALM: SurfaceName[] = ['linen', 'seat', 'porcelain', 'card', 'curtain'];
const SHINY: SurfaceName[] = ['painted', 'oak', 'leather', 'marble', 'seat', 'porcelain', 'ceramic'];

/** A surface that receives baked light. */
export function lit(kit: Kit, name: SurfaceName, maps: LightMaps, options: LitOptions = {}): ShaderMaterial {
  const defines: Record<string, unknown> = { LIT: 1 };
  if (SHINY.includes(name)) defines.SHINY = 1;
  if (name === 'seat') defines.FINISH = 1;
  if (CALM.includes(name)) defines.CALM = 1;
  if (options.doubleSided) defines.TWO_SIDED = 1;
  if (options.pressed) defines.PRESSED = 1;
  const material = build(
    kit,
    LIT_MAIN.replace('/*SURFACE*/', SURFACES[name]),
    { ...maps, tPattern: { value: options.pattern ?? null }, uColor: { value: new Vector3(...(options.color ?? [0.1, 0.1, 0.1])) } },
    defines,
    options.doubleSided ? DoubleSide : FrontSide,
  );
  material.name = name;
  return material;
}

/** Brass, silver, steel: nothing but reflections. `table` adds the cloth below and the lamp above. */
export function metal(kit: Kit, color: [number, number, number], rough: number, table = false): ShaderMaterial {
  const material = build(
    kit,
    /* glsl */ `
uniform vec3 uColor;
uniform float uRough;
#ifdef TABLE
varying vec4 vLamp;
varying vec4 vTile;
#endif
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
  #ifdef TABLE
  // Handles only a few pixels wide: one calm tone instead of dotted highlights.
  float thin = smoothstep(0.0014, 0.0036, max(length(dFdx(vP)), length(dFdy(vP))));
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), thin * 0.8));
  #endif
  n = normalize(n + v * max(0.0, 0.06 - dot(n, v))); // at the outline the normal may already point away
  vec3 r = reflect(-v, n);
  vec3 c = room(vP, r, uRough);
  #ifdef TABLE
  // Cutlery lies in white linen: whatever looks sideways or down sees the lit cloth,
  // and the fine scratches of daily polishing catch the lamp.
  float near = (1.0 - smoothstep(0.25, 1.05, length(vP.xz - vLamp.xz))) * vTile.x;
  c = mix(c, WARM * vec3(1.0, 0.97, 0.94) * 0.95 * near, (1.0 - smoothstep(-0.05, 0.42, r.y)) * 0.92 * vTile.x);
  c += min(lampImage(vP, r, vLamp, uRough * 0.55), vec3(16.0));
  c += WARM * (glint(n, v, vP, vLamp, 0.34) * 0.45 + glint(n, v, vP, vLamp, 0.70) * mix(0.10, 1.25, thin) + 0.03);
  #endif
  c += slotImage(vP, r, uRough * 0.35);
  float nv = max(dot(n, v), 0.0);
  put(c * mix(uColor, vec3(1.0), pow(max(1.0 - nv, 0.0), 5.0) * 0.7) * attention(vP), 1.0);
}`,
    { uColor: { value: new Vector3(...color) }, uRough: { value: rough } },
    table ? { TABLE: 1 } : {},
    FrontSide,
  );
  material.name = 'metal';
  return material;
}

/** Things that give light themselves. */
export function glow(kit: Kit, kind: 'bulb' | 'strip' | 'counter' | 'slot' | 'backlight' | 'shade', pattern?: Texture): ShaderMaterial {
  const code = {
    // In the mirror image of the floor the lamps are dim: their highlight is computed there.
    bulb: /* glsl */ `
  float nv = max(dot(normalize(vN), normalize(cameraPosition - vP)), 0.0);
  put(WARM * mix(5.0, 15.0, nv) * attention(vec3(vLamp.x, 0.0, vLamp.z)) * (uLens.y < 0.0 ? 0.12 : 1.0), 1.0);`,
    strip: /* glsl */ `put(vec3(1.0, 0.64, 0.35) * 7.0, 1.0);`,
    counter: /* glsl */ `put(vec3(1.0, 0.64, 0.35) * 2.4, 1.0);`,
    slot: /* glsl */ `put(vec3(1.0, 0.66, 0.38) * 5.0, 1.0);`,
    backlight: /* glsl */ `
  float cloud = texture2D(tPattern, vP.xy * vec2(0.33, 0.45)).z + 0.5 * texture2D(tPattern, vP.yx * 1.1).z;
  put(backlight(vP) * (0.62 + 0.52 * cloud), 1.0);`,
    // Spun brass, brushed around the axis, lit by the bulb in its middle.
    shade: /* glsl */ `
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
  vec3 l = vec3(vLamp.x, vLamp.y + vLamp.w * 0.38, vLamp.z) - vP;
  float d = length(l) / vLamp.w;
  l = normalize(l);
  float lit = max(dot(n, l), 0.0) / (0.25 + d * d);
  float line = 0.93 + 0.14 * hash(vec2(floor((vP.y - vLamp.y) * 900.0), 3.0));
  float shine = pow(max(dot(reflect(-l, n), v), 0.0), 9.0);
  put(WARM * vec3(0.92, 0.70, 0.40) * (lit * 2.5 + shine * 3.2 + 0.05) * line * attention(vec3(vLamp.x, 0.0, vLamp.z)) * (uLens.y < 0.0 ? 0.35 : 1.0), 1.0);`,
  }[kind];
  const head = kind === 'bulb' || kind === 'shade' ? 'varying vec4 vLamp;\n' : kind === 'backlight' ? `uniform sampler2D tPattern;\n${BACKLIGHT}` : '';
  const material = build(kit, `${head}void main() {${code}}`, pattern ? { tPattern: { value: pattern } } : {}, {}, FrontSide);
  material.name = kind;
  return material;
}

/** Which of the three candle groups flickers here; the group number is interpolated, hence the margins. */
const GROUP = /* glsl */ `
float flameOf(float group) { return dot(uFlicker, vec3(group < 0.5, group > 0.5 && group < 1.5, group > 1.5)); }
`;

/** Wine and water glasses, tumblers around the candles. `rim` is the length of the profile from the foot to the rim. */
export function glass(kit: Kit, rim: number, candle = false): ShaderMaterial {
  const material = build(
    kit,
    /* glsl */ `
varying vec4 vLamp;
varying vec4 vTile;
uniform float uRim;
${GROUP}
/** A tall light far away draws a narrow line on everything round. */
float tall(vec3 n, vec3 v, vec2 l, float wide) {
  vec2 side = normalize(vec2(v.z, -v.x)), across = normalize(n.xz + 1e-5);
  float at = dot(normalize(normalize(v.xz) + l), side), w = wide + fwidth(dot(across, side)) * 0.6;
  return exp(-sq((dot(across, side) - at) / w)) * wide / w * (1.0 - smoothstep(0.25, 0.8, abs(n.y)));
}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
  bool back = dot(n, v) < 0.0; // inside of the far wall
  if (back) n = -n;
  vec3 r = reflect(-v, n);
  float nv = max(dot(n, v), 0.0);
  float edge = pow(max(1.0 - nv, 0.0), 3.0);
  float f = fresnel(nv, 0.045);
  float on = attention(vP);
  vec3 c = (room(vP, r, 0.012) * 1.15 + min(lampImage(vP, r, vLamp, 0.015), vec3(34.0)) * 0.85) * f * on;
  c += slotImage(vP, r, 0.004) * (0.045 + 0.4 * edge) * on;
  if (!back) {
    // The windows on one side, the lit niches on the other.
    c += vec3(0.62, 0.80, 1.0) * 0.30 * tall(n, v, normalize(vec2(4.5, vP.z - 1.3) - vP.xz), 0.05) * on;
    c += WARM * 0.22 * tall(n, v, normalize(vec2(-4.6, vP.z + 0.6) - vP.xz), 0.04) * on;
  }
  // What is behind the glass, bent at the rim: the bright bar and the cloth end up in there.
  vec3 bent = normalize(-v - n * (0.30 + 1.0 * edge));
  vec3 through = room(vP, bent, 0.04);
  float near = 1.0 - smoothstep(0.15, 0.95, length(vP.xz - vLamp.xz));
  through = mix(through, WARM * 0.62 * near * on, (1.0 - smoothstep(-0.45, 0.30, bent.y)) * 0.85);
  // The polished rim collects light from the whole glass.
  float thick = max(0.0011, fwidth(vUv.y) * 0.9);
  float rim = smoothstep(uRim - thick - 0.0008, uRim - thick + 0.0004, vUv.y) * 0.0011 / thick;
  float facing = abs(dot(normalize(vN.xz + 1e-5), normalize(vP.xz - vLamp.xz + 1e-4)));
  c += WARM * rim * (0.12 + near * (0.30 + 1.5 * sq(sq(facing)))) * on;
  float cover = clamp(0.012 + edge * 0.86, 0.0, 0.92) * (1.0 - 0.7 * smoothstep(0.55, 0.95, abs(n.y)));
  #ifdef CANDLE
  // Smoked tumbler with the flame inside: the glass glows around the wick and darkens at the rim.
  float flame = flameOf(vTile.y);
  float up = vP.y - vTile.x;
  through = through * 0.30 + FLAME * flame * (0.05 + 0.55 * exp(-sq((up - 0.012) * 44.0)) + 0.16 * (1.0 - smoothstep(-0.03, 0.02, up)));
  cover = clamp(0.10 + edge * 0.72, 0.0, 0.92) * (1.0 - 0.7 * smoothstep(0.55, 0.95, abs(n.y)));
  #else
  // The candle on the same table draws a small line on every glass.
  vec3 l = normalize(vec3(vTile.x, vTile.y, vTile.z) - vP);
  c += FLAME * pow(max(dot(r, l), 0.0), 900.0) * 9.0 * vTile.w;
  #endif
  put(c + through * cover, cover);
}`,
    { uRim: { value: rim } },
    { CLEAR: 1, ...(candle ? { CANDLE: 1, UNDER: '0.75' } : { UNDER: '0.26' }) },
    DoubleSide,
  );
  Object.assign(material, {
    name: 'glass',
    transparent: true,
    forceSinglePass: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
  return material;
}

/** Candle wax: glows from inside where the flame stands. */
export function wax(kit: Kit): ShaderMaterial {
  const material = build(
    kit,
    /* glsl */ `
varying vec4 vTile;
${GROUP}
void main() {
  float down = vTile.x - vP.y;
  vec3 c = vec3(0.95, 0.72, 0.46) * 0.22 * attention(vP);
  c += FLAME * vec3(1.0, 0.80, 0.50) * flameOf(vTile.y) * 1.15 * exp(-max(down, 0.0) * 62.0);
  put(c, 1.0);
}`,
    {},
    {},
    FrontSide,
  );
  material.name = 'wax';
  return material;
}

/**
 * Bottles in front of the lit wall. Opaque, but shaded as filled glass: the
 * light behind them shines through the drink, thick walls darken the outline,
 * labels are lit from the room. Attributes come from bottles() in items.ts.
 */
export function bottleGlass(kit: Kit): ShaderMaterial {
  const vertex = /* glsl */ `
attribute vec4 aLook; // recipe, height of the drink, label from, label to (metres above the foot)
attribute vec3 aSpot; // around (0..1, 0.5 in front), height above the foot, height of the bottle
attribute vec2 aStyle; // half width of the label (0 = none), random number
varying vec3 vP;
varying vec3 vN;
varying vec4 vLook;
varying vec3 vSpot;
varying vec2 vStyle;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vP = p.xyz;
  vN = normal;
  vLook = aLook;
  vSpot = aSpot;
  vStyle = aStyle;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
  const material = build(
    kit,
    /* glsl */ `
varying vec4 vLook;
varying vec3 vSpot;
varying vec2 vStyle;
${BACKLIGHT}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP), r = reflect(-v, n);
  float nv = max(dot(n, v), 0.0);
  // Position across the bottle, -1 at the left outline, 1 at the right one.
  float across = dot(n.xz, normalize(vec2(v.z, -v.x))), mid = sqrt(max(1.0 - across * across, 0.0));
  float k = floor(vLook.x + 0.5), seed = vStyle.y;
  // Colour that is left of white light after the glass and after one bottle full of drink.
  vec3 wall = k < 0.5 ? vec3(0.13, 0.17, 0.09) : k < 1.5 ? vec3(0.34, 0.19, 0.07) : k < 3.5 ? vec3(0.90, 0.89, 0.86) : k < 4.5 ? vec3(0.93, 0.93, 0.91) : vec3(0.075, 0.20, 0.13);
  vec3 drink = k < 0.5 ? vec3(0.10, 0.020, 0.014) : k < 1.5 ? vec3(0.42, 0.26, 0.11) : k < 2.5 ? vec3(0.74, 0.58, 0.24) : k < 3.5 ? vec3(0.42, 0.27, 0.10) : k < 4.5 ? vec3(0.92, 0.91, 0.88) : vec3(0.58, 0.66, 0.42);
  float liquid = 1.0 - smoothstep(vLook.y - 0.0012, vLook.y + 0.0012, vSpot.y);
  // The filled bottle is a lens: it shows the light behind it upright but squeezed.
  vec3 behind = backlight(vP + vec3(across * 0.05, 0.0, 0.0));
  vec3 through = behind * pow(wall, vec3(0.55 / max(mid, 0.22))) * mix(vec3(1.0), pow(drink, vec3(0.25 + 0.95 * mid)), liquid);
  // Towards the outline the light is bent away: dark, soft edges, sharper on the empty part.
  through *= mix(0.05, 1.0, smoothstep(mix(0.08, 0.12, liquid), mix(0.52, 0.93, liquid), mid));
  // Thick glass just inside the outline, a thin bright line.
  through += behind * wall * 0.34 * exp(-sq((abs(across) - 0.86) * 21.0)) * (0.35 + 0.65 * liquid);
  // Shoulder and foot send it up or down into the dark.
  through *= 1.0 - 0.72 * smoothstep(0.18, 0.75, abs(n.y));
  // Surface of the drink, and the heavy foot.
  through = mix(through, behind * drink * 0.9, (1.0 - smoothstep(0.0008, 0.0030, abs(vSpot.y - vLook.y + 0.0016))) * 0.55 * mid);
  through *= 0.38 + 0.62 * smoothstep(0.0006, 0.0030, abs(vSpot.y - vLook.y - 0.0016));
  through *= mix(0.25, 1.0, smoothstep(0.004, 0.018, vSpot.y));
  vec3 c = through;
  // Paper label: its size, colour and print differ from bottle to bottle.
  float turn = abs(vSpot.x - 0.5);
  float label = step(0.001, vStyle.x) * (1.0 - smoothstep(vStyle.x - 0.006, vStyle.x, turn)) * smoothstep(vLook.z, vLook.z + 0.0012, vSpot.y) * (1.0 - smoothstep(vLook.w - 0.0012, vLook.w, vSpot.y));
  float kind = fract(seed * 7.0);
  vec3 paper = kind < 0.38 ? vec3(0.66, 0.57, 0.43) : kind < 0.62 ? vec3(0.050, 0.043, 0.038) : kind < 0.80 ? vec3(0.30, 0.20, 0.10) : vec3(0.13, 0.042, 0.030);
  vec3 ink = kind < 0.38 ? vec3(0.06, 0.045, 0.035) : vec3(0.60, 0.43, 0.20);
  float h = (vSpot.y - vLook.z) / max(vLook.w - vLook.z, 0.001), w = turn / max(vStyle.x, 0.01);
  float wide = 0.30 + 0.45 * fract(seed * 13.0), at = 0.50 + 0.24 * fract(seed * 29.0);
  float print = (1.0 - smoothstep(0.055, 0.075, abs(h - at))) * step(w, wide);
  print = max(print, (1.0 - smoothstep(0.012, 0.022, abs(h - at + 0.20))) * step(w, wide * 0.72));
  print = max(print, (1.0 - smoothstep(0.012, 0.022, abs(h - at + 0.28))) * step(w, wide * 0.55));
  print = max(print, (1.0 - smoothstep(0.02, 0.03, abs(max(abs(h - 0.5) * 2.0, w) - 0.90))) * step(0.5, fract(seed * 17.0)) * 0.7);
  paper = mix(paper, ink, clamp(print, 0.0, 1.0) * exp(-length(fwidth(vec2(h, w))) * 3.0));
  c = mix(c, paper * WARM * (0.055 + 0.15 * mid) + behind * paper * 0.10, label);
  // Foil, cork or stopper.
  float cap = smoothstep(vSpot.z - 0.050, vSpot.z - 0.049, vSpot.y);
  vec3 foil = seed < 0.35 ? vec3(0.060, 0.016, 0.010) : seed < 0.62 ? vec3(0.018, 0.017, 0.016) : seed < 0.85 ? vec3(0.30, 0.19, 0.075) : vec3(0.16, 0.10, 0.055);
  c = mix(c, foil * (0.10 + 0.30 * mid) + room(vP, r, 0.30) * foil * 1.5, cap);
  // Sharp reflections on the glass: the room, the bar lamps, the lights by the door.
  float f = fresnel(nv, 0.045) * (1.0 - 0.85 * label);
  c += room(vP, r, 0.03) * f;
  for (int i = -1; i <= 1; i++) c += min(lampImage(vP, r, vec4(1.69 * float(i), 1.92, -5.15, 0.11), 0.02), vec3(14.0)) * f;
  // Two tall windows of light left and right of the visitor draw one narrow line each on round glass.
  vec2 side = normalize(vec2(v.z, -v.x));
  for (int i = 0; i < 2; i++) {
    vec2 l = normalize(vec2(i == 0 ? -3.1 : 2.5, -3.9) - vP.xz);
    float at_ = dot(normalize(normalize(v.xz) + l), side);
    float w_ = 0.045 + fwidth(across) * 0.7;
    c += WARM * (i == 0 ? 0.34 : 0.15) * exp(-sq((across - at_) / w_)) * (0.055 / w_) * (1.0 - smoothstep(0.1, 0.5, abs(n.y))) * mix(1.0, 0.10, label) * mix(1.0, 0.35, cap);
  }
  put(c, 1.0);
}`,
    {},
    {},
    FrontSide,
    vertex,
  );
  material.name = 'bottle';
  return material;
}
