/**
 * Shader code shared by all materials of the villa.
 *
 * Colours leave every shader finished: `film()` turns light into display-linear
 * values, haze and sky are written as they should look on the screen. That way
 * the morning sky can match the paper of the page exactly, and edges between a
 * white sky and dark frames stay smooth.
 */

export const NOISE = /* glsl */ `
float hash1(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
/* repeats after \`per\` cells, for textures that tile */
float noiseT(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(hash2(a), hash2(vec2(b.x, a.y)), f.x), mix(hash2(vec2(a.x, b.y)), hash2(b), f.x), f.y);
}
float fbmT(vec2 p, vec2 per) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noiseT(p, per); p = p * 2.0 + 17.0; per *= 2.0; a *= 0.5; }
  return s / 0.97;
}
`;

export const FILM = /* glsl */ `
/* Soft toe, long shoulder; bright colours lose a little saturation, as on film. */
vec3 film(vec3 x) {
  x = max(x, 0.0);
  x = mat3(0.93, 0.035, 0.035, 0.035, 0.93, 0.035, 0.035, 0.035, 0.93) * x;
  return (x * (x + 0.10)) / (x * (x + 0.52) + 0.085);
}
`;

/** Sky colour in any direction, with hills, river and town. Needs NOISE. */
export const SKY = /* glsl */ `
uniform sampler2D tPano;
uniform vec3 uZenith, uHorizon, uGlow, uHill, uCity;
uniform vec4 uGlowDir; /* direction on the ground, width, fall-off with height */
uniform float uGlowAmount;
uniform vec3 uVeil; /* clearness of the air over the valley, mist on its floor, how much of the glow the mist takes */
vec3 air(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.4));
  float s = dot(normalize(d.xz + 1e-5), uGlowDir.xy) * 0.5 + 0.5;
  float g = pow(max(s, 0.0), uGlowDir.z) * exp(-h * uGlowDir.w);
  return mix(c, uGlow, clamp(g * uGlowAmount, 0.0, 1.0));
}
/* the mean of the sky, without the glow around the sun */
vec3 dome() { return mix(uHorizon, uZenith, 0.35); }
vec2 panoUv(vec3 d) { return vec2(atan(d.x, -d.z) * 0.15915494 + 0.5, (asin(clamp(d.y, -1.0, 1.0)) + 0.24) / 0.5); }
/* r: distance in the haze, g: shade of the woods, b: how thickly settled, a: land */
vec3 landscape(vec3 d, vec3 sky, vec4 p) {
  /* distant hills vanish in the sky right behind them, near ones in the light of the whole sky */
  vec3 mist = mix(dome(), air(vec3(d.x, max(d.y, 0.0), d.z)), mix(uVeil.z, 1.0, p.r));
  float far = 1.0 - (1.0 - pow(p.r, uVeil.x)) * (1.0 - uVeil.y * (1.0 - smoothstep(-0.03, 0.02, d.y)));
  vec3 land = uHill * mix(vec3(0.52, 0.64, 0.56), vec3(1.5, 1.36, 1.0), smoothstep(0.2, 0.95, p.g));
  land = mix(land, mist, far) + uCity * p.b * 0.012;
  /* the river shows the sky above the far bank, darker than it is */
  if (d.y < 0.0) sky = mix(mix(uHill * 0.6, air(vec3(d.x, -d.y, d.z)), 0.45), mist, far);
  return mix(sky, land, p.a);
}
vec3 skyAt(vec3 d) {
  vec2 uv = panoUv(d);
  vec3 c = air(d);
  if (uv.y > 0.995) return c;
  return landscape(d, c, textureLod(tPano, vec2(uv.x, max(uv.y, 0.004)), 0.0));
}
`;

/** Air between the camera and things; `mist` is the morning mist down in the valley. */
export const HAZE = /* glsl */ `
uniform vec3 uHaze; /* density of the air, amount and height of the mist */
float hazeOf(vec3 w) {
  float d = distance(w, cameraPosition);
  return 1.0 - exp(-max(d - 14.0, 0.0) * uHaze.x);
}
float mistOf(vec3 w) {
  /* west of the terrace and down the slope */
  float away = smoothstep(4.0, 34.0, length(vec2(min(w.x + 7.0, 0.0), max(w.z - 13.0, 0.0) * 0.9 + max(-w.z - 4.0, 0.0) * 0.35)));
  float low = 1.0 - smoothstep(uHaze.z - 1.0, uHaze.z + 5.0, w.y);
  return clamp(away * mix(low, 1.0, away * 0.75) * uHaze.y, 0.0, 1.0);
}
vec3 mistColor(vec3 w) { vec3 d = w - cameraPosition; return mix(dome(), air(normalize(vec3(d.x, 0.0, d.z))), uVeil.z); }
`;

export const LIGHT = /* glsl */ `
uniform sampler2D tSun;   /* r morning sun, g evening sun, b sky, a sun at noon */
uniform sampler2D tLamp;  /* r living floor, g upper floor, b garden, a fire and pool */
uniform vec3 uSun, uNoon, uLow, uSky, uIn, uUp, uOut, uFx;
uniform vec3 uSunDir, uNoonDir, uLowDir;
`;
