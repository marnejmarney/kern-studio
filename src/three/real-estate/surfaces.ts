import { CustomBlending, DoubleSide, FrontSide, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, type IUniform } from 'three';
import { FILM, HAZE, LIGHT, NOISE, SKY } from './glsl';

export type Uniforms = Record<string, IUniform>;

const VERTEX = /* glsl */ `
${SKY}
${HAZE}
varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec4 vFog;
#ifdef USE_COLOR_ALPHA
varying vec4 vC;
#endif
#ifdef POOL
varying float vDeep;
#endif
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vL = uv;
  #ifdef USE_COLOR_ALPHA
  vC = color;
  #endif
  #ifdef POOL
  /* water lifts what lies below it, more so at a flat angle */
  float deep = max(-0.02 - w.y, 0.0);
  vec3 toEye = normalize(cameraPosition - w.xyz);
  vDeep = deep;
  w.y += deep * mix(0.68, 0.25, clamp(toEye.y, 0.0, 1.0)) * step(0.02, deep) * step(w.z, 8.76);
  #endif
  vFog = vec4(mistColor(w.xyz), max(hazeOf(w.xyz), mistOf(w.xyz)));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const HEAD = /* glsl */ `
${NOISE}
${FILM}
${SKY}
${LIGHT}
uniform sampler2D tStone, tWood, tFine, tMirror;
#ifdef GRAVEL
uniform sampler2D tGravel;
#endif
#ifdef WET
uniform sampler2D tRipple;
#endif
uniform vec4 uLamps;
uniform vec3 uGroundTone;
uniform vec2 uRes;
uniform float uTime, uMirrorOn;
varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec4 vFog;
#ifdef USE_COLOR_ALPHA
varying vec4 vC;
#endif
#ifdef POOL
varying float vDeep;
#endif

/* how much of a pixel a line of half width w at distance d covers */
float line(float d, float w, float px) { return max(0.0, min(d + 0.5 * px, w) - max(d - 0.5 * px, -w)) / px; }
/* slabs in rows: id of the slab, position in it in metres */
vec4 bond(vec2 p, vec2 size, float shift) {
  float row = floor(p.y / size.y);
  float x = p.x / size.x + hash1(row * 7.31 + 2.0) * shift;
  float col = floor(x);
  return vec4(col, row, (x - col) * size.x, p.y - row * size.y);
}
float seam(vec4 b, vec2 size, float w, float px) {
  vec2 d = min(b.zw, size - b.zw);
  return max(line(d.x, w, px), line(d.y, w, px));
}
vec3 around(vec3 r) { return mix(uGroundTone, air(vec3(r.x, max(r.y, 0.0), r.z)), smoothstep(-0.25, 0.2, r.y)); }
`;

const BODY: Record<string, string> = {
  Travertine: /* glsl */ `
    vec2 size = floorLike ? vec2(1.6, 0.6) : vec2(1.6, 0.54);
    vec4 b = bond(p, size, 0.7);
    vec2 r = hash22(b.xy + 3.0);
    vec4 t = textureGrad(tStone, (b.zw + r * vec2(13.1, 7.3)) / 1.6, dFdx(p) / 1.6, dFdy(p) / 1.6);
    float j = seam(b, size, 0.0035, px);
    albedo = mix(vec3(0.43, 0.345, 0.252), vec3(0.70, 0.625, 0.515), t.b) * (0.93 + 0.13 * r.y);
    albedo = mix(albedo, albedo * vec3(0.82, 0.74, 0.64), (1.0 - t.a) * 0.55);
    albedo *= 1.0 - 0.62 * j;
    bump = (t.rg - 0.5) * 1.5; cavity = 1.0 - 0.45 * (1.0 - smoothstep(0.2, 0.62, t.a)) - 0.5 * j; rough = 0.7;`,
  Paving: /* glsl */ `
    vec2 size = vec2(1.2, 0.8);
    vec4 b = floorLike ? bond(p + vec2(0.6, 0.0), size, 0.5) : vec4(floor(p / 1.2), mod(p, 1.2));
    if (!floorLike) size = vec2(1.2);
    vec2 r = hash22(b.xy + 11.0);
    vec4 t = textureGrad(tStone, (b.zw + r * vec2(9.7, 5.1)) / 2.1, dFdx(p) / 2.1, dFdy(p) / 2.1);
    float j = floorLike ? seam(b, size, 0.003, px) : 0.0;
    albedo = mix(vec3(0.43, 0.375, 0.305), vec3(0.62, 0.56, 0.475), t.b) * (0.94 + 0.11 * r.y);
    albedo *= 1.0 - 0.6 * j;
    bump = (t.rg - 0.5) * 0.35; cavity = 1.0 - 0.4 * j; rough = 0.35; f0 = 0.035;
    #ifdef MIRROR
    mirror = floorLike && abs(vW.y) < 0.012 ? 1.0 : 0.0;
    #endif`,
  Concrete: /* glsl */ `
    vec4 t = texture2D(tFine, p / 1.9);
    vec4 t2 = texture2D(tFine, p / 5.3 + 0.31);
    float j = 0.0;
    albedo = vec3(0.575, 0.56, 0.528) * (0.86 + 0.16 * t.b + 0.14 * t2.b);
    if (!floorLike) {
      if (vW.x > 18.5 && a.x > 0.7) { /* board-marked */
        float id = floor(p.y / 0.12);
        float d = abs(fract(p.y / 0.12) - 0.5) * 0.12;
        vec4 g = textureGrad(tWood, vec2(p.y / 0.6 + hash1(id), p.x / 2.4 + hash1(id + 7.0)), dFdx(p.yx) / vec2(0.6, 2.4), dFdy(p.yx) / vec2(0.6, 2.4));
        albedo *= (0.86 + 0.2 * hash1(id + 3.0)) * (0.8 + 0.3 * g.b) * (1.0 - 0.45 * line(0.06 - d, 0.003, px));
        bump = (g.gr - 0.5) * 0.7;
      } else {
        float x = mod(p.x + 3.0, 2.6); j = line(min(x, 2.6 - x), 0.004, px);
      }
    }
    albedo *= 1.0 - 0.45 * j;
    bump += (t.rg - 0.5) * 0.5; cavity = 1.0 - 0.3 * (1.0 - smoothstep(0.2, 0.45, t.a)); rough = 0.75;`,
  Timber: /* glsl */ `
    float w = 0.118;
    float id = floor(vW.x / w);
    float x = vW.x - id * w;
    float along = -vW.z + hash1(id + 5.0) * 3.4;
    float piece = floor(along / 3.4);
    float e = along - piece * 3.4;
    vec2 r = hash22(vec2(id, piece));
    vec4 t = textureGrad(tWood, vec2(x / 0.6 + r.x, along / 2.4 + r.y), dFdx(vW.xz) / vec2(0.6, 2.4), dFdy(vW.xz) / vec2(0.6, 2.4));
    vec2 fw = vec2(max(length(vec2(dFdx(vW.x), dFdy(vW.x))), 1e-4), max(length(vec2(dFdx(vW.z), dFdy(vW.z))), 1e-4));
    float j = max(line(min(x, w - x), 0.0035, fw.x), line(min(e, 3.4 - e), 0.0015, fw.y) * 0.7);
    albedo = mix(vec3(0.225, 0.112, 0.048), vec3(0.52, 0.315, 0.155), t.b * 0.72 + r.y * 0.28) * (0.86 + 0.24 * r.x);
    albedo *= 1.0 - 0.85 * j;
    bump = (t.rg - 0.5) * 0.4; rough = 0.45; f0 = 0.04; cavity = 1.0 - 0.6 * j;`,
  Slats: /* glsl */ `
    float w = 0.062, gap = 0.009;
    float id = floor(p.x / w);
    float x = p.x - id * w;
    vec2 r = hash22(vec2(id, 4.0));
    vec4 t = textureGrad(tWood, vec2(x / 0.6 + r.x, p.y / 2.4 + r.y), dFdx(p) / vec2(0.6, 2.4), dFdy(p) / vec2(0.6, 2.4));
    float d = min(x, w - x);
    float j = line(d, gap, px);
    albedo = mix(vec3(0.20, 0.10, 0.044), vec3(0.47, 0.285, 0.14), t.b * 0.7 + r.y * 0.3) * (0.85 + 0.25 * r.x);
    albedo *= 1.0 - 0.93 * j;
    float round_ = clamp((x / w - 0.5) * 2.0, -1.0, 1.0) * clamp(0.02 / px, 0.0, 1.0);
    bump = vec2(round_ * round_ * round_ * 0.7, 0.0) + (t.rg - 0.5) * 0.4; rough = 0.5; cavity = 1.0 - 0.7 * j;`,
  Bronze: /* glsl */ `
    albedo = vec3(0.034, 0.028, 0.023); rough = 0.38; f0 = 0.22; tint = vec3(1.0, 0.86, 0.72);`,
  PoolStone: /* glsl */ `
    vec4 b = vec4(floor(p / 0.6), mod(p, 0.6));
    vec2 r = hash22(b.xy);
    vec4 t = textureGrad(tStone, (b.zw + r * 5.0) / 1.6, dFdx(p) / 1.6, dFdy(p) / 1.6);
    albedo = mix(vec3(0.155, 0.205, 0.185), vec3(0.30, 0.37, 0.335), t.b) * (0.85 + 0.3 * r.y) * (1.0 - 0.4 * seam(b, vec2(0.6), 0.003, px));
    rough = 0.3; f0 = 0.05;`,
  WetStone: /* glsl */ `
    vec4 b = vec4(floor(p / vec2(1.2, 0.6)), mod(p, vec2(1.2, 0.6)));
    vec4 t = textureGrad(tStone, (b.zw + hash22(b.xy) * 5.0) / 1.6, dFdx(p) / 1.6, dFdy(p) / 1.6);
    albedo = mix(vec3(0.040, 0.050, 0.047), vec3(0.105, 0.125, 0.115), t.b) * (1.0 - 0.4 * line(min(b.z, 1.2 - b.z), 0.003, px));
    /* a thin film of water runs down the face */
    vec2 w = texture2D(tRipple, vec2(p.x * 1.1, p.y * 0.3 + uTime * 0.16)).rg + texture2D(tRipple, vec2(p.x * 2.7 + 0.4, p.y * 0.7 + uTime * 0.27)).rg - 1.0;
    bump = w * (floorLike ? 0.05 : 0.17); rough = 0.06; f0 = 0.05;`,
  Gravel: /* glsl */ `
    vec4 t = texture2D(tGravel, p / 0.72);
    float wide = texture2D(tFine, p / 6.1).b * 0.6 + texture2D(tFine, p / 2.3 + 0.4).b * 0.4;
    albedo = mix(vec3(0.33, 0.29, 0.235), vec3(0.71, 0.655, 0.565), t.b) * (0.74 + 0.42 * wide) * (0.62 + 0.45 * t.a);
    bump = (t.rg - 0.5) * 1.5; cavity = 0.6 + 0.5 * t.a; rough = 0.95; f0 = 0.0;`,
  Curtain: /* glsl */ `
    float weave = noise(vec2(p.x * 260.0, p.y * 260.0));
    albedo = vec3(0.80, 0.765, 0.70) * (0.94 + 0.08 * weave); rough = 1.0; f0 = 0.0;
    /* lit from behind; folds seen from the side are denser */
    float open_ = abs(dot(n0, normalize(cameraPosition - vW)));
    glowing = vec3(0.115, 0.108, 0.098) * (0.5 + 0.75 * open_ * open_) * (vW.y > 3.2 ? uUp / max(uLamps.y, 0.05) * uLamps.y * 1.5 : uIn * 0.32);`,
  Plain: /* glsl */ `
    float kind = vC.a;
    albedo = vC.rgb;
    if (kind > 0.6 && kind < 0.9) { rough = 0.18; f0 = 0.045; }
    else if (kind > 0.4 && kind < 0.6) {
      vec2 q = floorLike || a.x > 0.7 ? p.yx : p;
      vec4 t = texture2D(tWood, vec2(q.y / 0.6, q.x / 2.4));
      albedo *= 0.66 + 0.66 * t.b; bump = (t.gr - 0.5) * 0.3; rough = 0.4; f0 = 0.04;
      if (floorLike && kind > 0.4 && vW.y > 3.3 && vW.y < 3.5) { /* oak floor upstairs */
        float w = 0.2; float id = floor(p.x / w); float x = p.x - id * w;
        albedo *= (0.88 + 0.24 * hash1(id)) * (1.0 - 0.6 * line(min(x, w - x), 0.002, px));
      }
    } else if (kind > 0.15 && kind < 0.35) {
      vec2 q = p * 420.0;
      albedo *= 0.86 + 0.24 * noise(q) + 0.05 * noise(p * 60.0);
      rough = 0.95; f0 = 0.0; velvet = 0.35;
    } else {
      vec4 t = texture2D(tFine, p / 1.4); albedo *= 0.94 + 0.1 * t.b; rough = 0.85; f0 = 0.02;
    }`,
  Hedge: /* glsl */ `
    float n = noise(p * 26.0) * 0.6 + noise(p * 61.0) * 0.4;
    albedo = mix(vec3(0.02, 0.032, 0.012), vec3(0.085, 0.125, 0.045), n); rough = 0.9; f0 = 0.0; cavity = 0.4 + 0.6 * n;`,
  Boulder: /* glsl */ `
    vec4 t = texture2D(tFine, p / 0.8); vec4 t2 = texture2D(tFine, p / 2.7 + 0.4);
    albedo = mix(vec3(0.20, 0.185, 0.16), vec3(0.45, 0.42, 0.375), t.b * 0.55 + t2.b * 0.45);
    albedo = mix(albedo, vec3(0.16, 0.18, 0.09), smoothstep(0.62, 0.8, t2.b) * smoothstep(0.2, 0.8, n0.y) * 0.6);
    bump = (t.rg - 0.5) * 2.0; cavity = 0.75 + 0.35 * (t.a - 0.3); rough = 0.85;`,
};

const MAIN = (body: string) => /* glsl */ `
void main() {
  vec3 n0 = normalize(gl_FrontFacing ? vN : -vN);
  vec3 a = abs(n0);
  bool floorLike = a.y > 0.7;
  vec2 p; vec3 T, B;
  if (floorLike) { p = vec2(vW.x, -vW.z); T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 0.0, -1.0); }
  else if (a.z > a.x) { p = vW.xy; T = vec3(1.0, 0.0, 0.0); B = vec3(0.0, 1.0, 0.0); }
  else { p = vec2(-vW.z, vW.y); T = vec3(0.0, 0.0, -1.0); B = vec3(0.0, 1.0, 0.0); }
  float px = max(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y))));
  px = max(px, 1e-4);
  vec3 albedo = vec3(0.5), glowing = vec3(0.0), tint = vec3(1.0);
  vec2 bump = vec2(0.0);
  float rough = 0.6, f0 = 0.03, cavity = 1.0, mirror = 0.0, velvet = 0.0;
  { ${body}
  }
  vec3 n = normalize(n0 + T * bump.x + B * bump.y);
  vec4 s = texture2D(tSun, vL); s *= s;
  vec4 l = texture2D(tLamp, vL); l *= l;
  float relSun = clamp(max(dot(n, uSunDir), 0.0) / max(dot(n0, uSunDir), 0.12), 0.0, 1.9);
  float relNoon = clamp(max(dot(n, uNoonDir), 0.0) / max(dot(n0, uNoonDir), 0.12), 0.0, 1.9);
  float relLow = clamp(max(dot(n, uLowDir), 0.0) / max(dot(n0, uLowDir), 0.12), 0.0, 1.9);
  vec3 lamps = uIn * l.r + uUp * l.g + uOut * l.b;
  #ifdef POOL
  lamps = vec3(0.0);
  vec3 direct = uSun * s.r + uNoon * s.a + uLow * s.g;
  vec3 light = direct + uSky * s.b;
  if (vDeep > 0.0 && vW.z < 8.76) {
    /* light bent by the ripples */
    vec2 q = vW.xz * 1.15 + vW.y * 0.6; float c = 1.0; vec2 k = q; float time = uTime * 0.42;
    for (int i = 0; i < 4; i++) {
      float ti = time * (1.0 - 3.2 / float(i + 1));
      k = q + vec2(cos(ti - k.x) + sin(ti + k.y), sin(ti - k.y) + cos(ti + k.x));
      c += 1.0 / length(vec2(q.x / (sin(k.x + ti) * 160.0 + 1e-3), q.y / (cos(k.y + ti) * 160.0 + 1e-3)));
    }
    c = clamp(1.17 - pow(max(c * 0.25, 0.0), 1.4), 0.0, 1.0); c = pow(c, 7.0);
    light += direct * c * 1.1;
    vec3 lampsWater = vec3(0.30, 0.86, 0.90) * uLamps.w * l.a * 2.4;
    light += lampsWater * (0.8 + 1.1 * c);
    vec3 v0 = normalize(cameraPosition - vW);
    float path = vDeep * (1.0 + 1.0 / max(v0.y, 0.32)) * 0.62;
    albedo = albedo * exp(-path * vec3(0.62, 0.115, 0.13));
    glowing = vec3(0.012, 0.075, 0.07) * (1.0 - exp(-path * 0.55)) * (uSun * 0.5 + uNoon * 0.8 + uLow * 0.3 + uSky * 0.8 + vec3(0.5) * uLamps.w * (0.3 + l.a));
  } else {
    light += vec3(1.0, 0.62, 0.33) * uLamps.z * l.a * 0.4;
  }
  #else
  vec3 light = uSun * s.r * relSun + uNoon * s.a * relNoon + uLow * s.g * relLow + (uSky * s.b + lamps) * cavity + uFx * l.a * (0.82 + 0.18 * sin(uTime * 7.0) * sin(uTime * 4.3 + 1.0) + 0.1 * sin(uTime * 13.0));
  #endif
  vec3 v = normalize(cameraPosition - vW);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 c = albedo * light;
  if (velvet > 0.0) c += albedo * light * velvet * pow(1.0 - nv, 3.0);
  c = film(c + glowing);
  vec3 r = reflect(-v, n);
  float edge = pow(1.0 - nv, 5.0) * (1.0 - rough) * (1.0 - rough);
  float open = clamp(s.b * 1.25, 0.0, 1.0);
  float F = f0 + (1.0 - f0) * edge;
  vec3 env = around(r) * open;
  #ifdef MIRROR
  if (mirror > 0.0 && uMirrorOn > 0.0) {
    vec2 suv = gl_FragCoord.xy / uRes; suv.y = 1.0 - suv.y;
    vec2 w = bump * 0.05;
    float dry = clamp(uNoon.g * 0.5, 0.0, 1.0); /* in the high sun honed stone looks matt */
    vec3 m = textureLod(tMirror, suv + w + vec2(0.0011, 0.004), 2.0 + 1.3 * dry).rgb + textureLod(tMirror, suv + w * 0.6 - vec2(0.0017, 0.006), 3.0 + 1.0 * dry).rgb;
    env = m * 0.5;
    F = 0.045 + (0.62 - 0.36 * dry) * pow(1.0 - nv, 4.0);
  }
  #endif
  /* highlights of the sun and of the lamps on metal and polished things */
  float shine = pow(max(dot(r, uSunDir), 0.0), mix(160.0, 14.0, rough)) * s.r;
  float shineNoon = pow(max(dot(r, uNoonDir), 0.0), mix(160.0, 14.0, rough)) * s.a;
  float shineLow = pow(max(dot(r, uLowDir), 0.0), mix(160.0, 14.0, rough)) * s.g;
  c = c * (1.0 - F) + (env + film(lamps) * 0.5) * F * tint + film((uSun * shine + uNoon * shineNoon + uLow * shineLow) * F * 2.2) * tint;
  gl_FragColor = vec4(mix(c, vFog.rgb, vFog.a), 1.0);
  #include <colorspace_fragment>
}`;

const GLOW = /* glsl */ `
${FILM}
uniform vec4 uLamps; uniform vec3 uSky, uSun, uNoon;
varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec4 vFog; varying vec4 vC;
void main() {
  float on = vC.g < 0.25 ? uLamps.x : vC.g < 0.75 ? uLamps.y : uLamps.z;
  vec3 v = normalize(cameraPosition - vW);
  float nv = abs(dot(normalize(vN), v));
  /* opal glass: white and matt while it is off */
  vec3 off = film(vec3(0.72, 0.69, 0.64) * (uSky * 0.45 + (uSun + uNoon) * 0.12));
  vec3 lit = vec3(1.0, 0.70, 0.40) * mix(0.6, 1.0, nv) * (0.75 + 5.5 * vC.r * vC.r);
  vec3 c = off * (1.0 - on * 0.6) + lit * on;
  gl_FragColor = vec4(mix(c, vFog.rgb, vFog.a), 1.0);
  #include <colorspace_fragment>
}`;

/** Material for one of the names used in real-estate.py. */
export function surface(name: string, uniforms: Uniforms, mirror: boolean): ShaderMaterial {
  const defines: Record<string, string> = {};
  if (name === 'PoolStone') defines.POOL = '';
  if (name === 'Paving' && mirror) defines.MIRROR = '';
  if (name === 'Gravel') defines.GRAVEL = '';
  if (name === 'WetStone') defines.WET = '';
  const colored = name === 'Plain' || name === 'Glow';
  const material = new ShaderMaterial({
    name,
    vertexShader: VERTEX,
    fragmentShader: name === 'Glow' ? GLOW : HEAD + MAIN(BODY[name] ?? BODY.Plain),
    uniforms,
    defines,
    vertexColors: colored,
    side: name === 'Curtain' ? DoubleSide : FrontSide,
    toneMapped: false,
  });
  return material;
}

/** Lawn, planting beds and the slope: one planar light map from above. */
export function ground(uniforms: Uniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'Ground',
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
${HEAD}
uniform sampler2D tGround, tLawn, tBeds;
uniform vec4 uArea, uGroundGain;
void main() {
  vec2 p = vec2(vW.x, -vW.z);
  vec2 q = (p - uArea.xy) / uArea.zw;
  vec4 g = texture2D(tGround, vec2(q.x, 1.0 - q.y)); g *= g * uGroundGain;
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  float d = distance(cameraPosition, vW);
  vec4 t = texture2D(tLawn, p / 0.9);
  vec4 t2 = texture2D(tLawn, vec2(p.y, -p.x) / 2.3 + 0.37);
  float wide = texture2D(tFine, p / 11.0).b * 0.6 + texture2D(tFine, p / 3.7 + 0.2).b * 0.4;
  float blade = mix(t.b, t2.b, 0.35);
  vec3 lawn = mix(vec3(0.030, 0.050, 0.015), vec3(0.165, 0.215, 0.075), blade) * (0.62 + 0.85 * wide);
  lawn = mix(lawn, lawn * vec3(1.35, 1.16, 0.8), smoothstep(0.55, 0.75, wide) * 0.5);
  float soil = texture2D(tBeds, vec2(q.x, 1.0 - q.y)).r;
  soil = smoothstep(0.35, 0.65, soil + (t.b - 0.5) * 0.35);
  vec4 f = texture2D(tFine, p / 0.7);
  vec3 earth = mix(vec3(0.045, 0.034, 0.024), vec3(0.15, 0.115, 0.08), f.b * f.a * 1.5);
  vec3 albedo = mix(lawn, earth, soil);
  /* blades stand up: they catch more of a low sun than the flat ground does */
  float up = mix(1.75, 1.1, soil) * (0.72 + 0.5 * t.a);
  /* at noon the house throws its shade up the slope, where nobody sees it */
  vec3 light = (uSun * g.r + uLow * g.g * 1.3) * up + uNoon * smoothstep(0.25, 0.7, g.b) * 0.62 * (0.7 + 0.45 * t.a) + uSky * g.b * (0.8 + 0.3 * t.a) + vec3(1.0, 0.62, 0.33) * g.a * (uLamps.z * 0.65 + uLamps.x * 0.35);
  float thin = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  vec3 c = film(albedo * light * (1.0 + thin * 0.7));
  float mist = clamp(vFog.a, 0.0, 1.0);
  gl_FragColor = vec4(mix(c, vFog.rgb, mist), 1.0);
  #include <colorspace_fragment>
}`,
    uniforms,
    toneMapped: false,
  });
}

/** Colour is already multiplied by its opacity: reflections add, tint covers. See `SEE_THROUGH`. */
export const premultiplied = {
  transparent: true,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
  toneMapped: false,
} as const;

/** Last lines of such a shader. Drawn straight to the page the colour gets its screen curve here, and that belongs to the colour itself, not to its share. */
export const SEE_THROUGH = /* glsl */ `
void seeThrough(vec3 color, float a) {
  gl_FragColor = vec4(color / max(a, 1e-3), a);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
}
`;
