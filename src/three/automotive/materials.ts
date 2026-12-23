import { Color, DoubleSide, FrontSide, Matrix4, ShaderMaterial, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three';
import { CAR_HEAD, CAR_VERTEX, FINISH, PANELS } from './glsl';

/** Uniforms every material shares by reference: written once per frame. */
export const sharedUniforms = (env: Texture) => ({
  uPc: { value: new Float32Array(PANELS * 4) },
  uPu: { value: new Float32Array(PANELS * 4) },
  uPv: { value: new Float32Array(PANELS * 4) },
  uPl: { value: new Float32Array(PANELS * 4) },
  uPg: { value: new Float32Array(PANELS * 4) },
  uPn: { value: new Float32Array(PANELS * 4) },
  uPo: { value: new Float32Array(PANELS * 2) },
  uHoop: { value: new Vector4(-20, 0.2, 0, 2.3) },
  uPool: { value: new Vector2(4, 0.05) },
  uLow: { value: new Vector2(0, -2.7) },
  uEnv: { value: env },
  uEnvGain: { value: 1 },
  uToCar: { value: new Matrix4() },
  uContact: { value: null as Texture | null },
  uScan: { value: new Vector4(9, 0, 0, 0) },
  uInk: { value: new Color(0.8, 0.9, 1) },
  uNear: { value: new Vector2(0, 1) },
});
export type Shared = ReturnType<typeof sharedUniforms>;

/* Paint -------------------------------------------------------------------- */

export interface Paint {
  /** Colour of the flake layer seen straight on, and at the edges. */
  face: number;
  edge: number;
  /** Width of the flake highlight and strength of the single flakes. */
  rough: number;
  flakes: number;
  /** Light colours scatter more: share of the lamps and of the soft room light in the flake layer. */
  lamps?: number;
  room?: number;
  /** Clear lacquer: strength and roughness (matt paint has a rough one). */
  coat: number;
  coatRough: number;
}

export const PAINTS = {
  black: { face: 0x121316, edge: 0x020203, rough: 0.46, flakes: 0.5, coat: 1, coatRough: 0.035 },
  graphite: { face: 0x626872, edge: 0x1b1d22, rough: 0.54, flakes: 0.9, lamps: 0.34, room: 1.35, coat: 1, coatRough: 0.035 },
  silver: { face: 0xa2a7ae, edge: 0x3a3d43, rough: 0.58, flakes: 0.9, lamps: 0.25, room: 1.6, coat: 1, coatRough: 0.035 },
  garnet: { face: 0xa00410, edge: 0x120104, rough: 0.54, flakes: 1, lamps: 0.62, room: 0.5, coat: 1, coatRough: 0.035 },
  matt: { face: 0x64666a, edge: 0x2b2c2f, rough: 0.6, flakes: 0.15, lamps: 0.42, room: 1.35, coat: 0.7, coatRough: 0.44 },
} satisfies Record<string, Paint>;
export type PaintName = keyof typeof PAINTS;

const paintVectors = (): Vector4[] => [new Vector4(), new Vector4(), new Vector4()];
export function writePaint(target: Vector4[], paint: Paint): void {
  const face = new Color(paint.face);
  const edge = new Color(paint.edge);
  target[0].set(face.r, face.g, face.b, paint.rough);
  target[1].set(edge.r, edge.g, edge.b, paint.flakes);
  target[2].set(paint.coat, paint.coatRough, paint.lamps ?? 1, paint.room ?? 0.35);
}

/**
 * FINE: flakes and everything else that needs a strong chip. CARE: also knows scratches, dust and
 * water pearls. Only the close-up needs them, and without them the shader is much lighter.
 */
const PAINT = /* glsl */ `
${CAR_HEAD}
uniform vec4 uPaintA[3];
uniform vec4 uPaintB[3];

#ifdef CARE
uniform vec4 uCare; // tired paint before the light has passed, water pearls after it, depth of field, distance in focus

#ifdef FINE
/**
 * Water pearls: one dome per cell of a grid on the paint, met by the view ray, so that they
 * stand up when seen from the side. v points to the eye (y away from the paint).
 * Adds the dome's normal and how much of the pixel it covers; grain is the size of a pixel
 * compared with the drop.
 */
const float DOME = 0.66; // height of a drop compared with its radius
void pearl(vec2 p, vec3 v, float size, float chance, float pixel, float grown, inout vec4 found, inout float grain) {
  // Smaller than a pixel wherever it may lie: nothing to find.
  if (found.w > 0.5 || pixel * max(v.y, 0.25) > 0.49 * size * grown) return;
  vec2 g = p / size;
  vec2 lean = v.xz / max(v.y, 0.18) * DOME * 0.42;
  for (int i = 0; i < 2; i++) {
    vec2 cell = floor(g + lean * float(i));
    vec3 rnd = hash33(vec3(cell, size * 977.0));
    if (fract(rnd.x * 7.31) > chance) continue;
    float r = (0.15 + 0.26 * rnd.z * rnd.z) * grown;
    vec2 to = (g - cell - 0.5 - (rnd.xy - 0.5) * (1.0 - 2.3 * r)) / r;
    vec3 o = vec3(to.x, 0.0, to.y);
    vec3 d = vec3(v.x, v.y / DOME, v.z);
    float a = dot(d, d), b = dot(o, d), oo = dot(o, o);
    float miss = b < 0.0 ? sqrt(max(oo - b * b / a, 0.0)) : sqrt(oo);
    float px = pixel / (size * r) * (b < 0.0 ? max(v.y, 0.25) : 1.0);
    float cover = (1.0 - smoothstep(1.0 - px * 0.6, 1.0 + px * 0.6, miss)) * (1.0 - smoothstep(0.45, 1.2, px));
    if (cover <= found.w) continue;
    vec3 at = o + d * (-b + sqrt(max(b * b - a * (oo - 1.0), 0.0))) / a;
    found = vec4(normalize(vec3(at.x, max(at.y, 0.0) / DOME, at.z)), cover);
    grain = px;
  }
}

/**
 * Swirl marks of many car washes: families of fine arcs. Keeps the strongest arc found so far:
 * the direction across it, how much of the pixel it fills, how deep it is.
 */
void swirl(vec2 p, float size, float gap, float pixel, mat2 turn, inout vec4 found) {
  vec2 g = turn * p / size;
  vec2 cell = floor(g);
  vec2 f = g - cell - 0.5;
  float middle = 6.2832 * hash13(vec3(cell, size * 913.0));
  // The middle lies outside the cell: arcs, never whole rings.
  vec2 to = (f - 0.7 * vec2(cos(middle), sin(middle))) * size;
  float r = length(to);
  float ring = floor(r / gap);
  vec3 b = hash33(vec3(cell * 7.0 + ring, size * 517.0 + ring));
  vec2 dir = to / max(r, 1e-4);
  float width = max(0.85 * pixel, 0.00022);
  float line = 1.0 - smoothstep(0.2, 1.0, abs(r - (ring + 0.3 + 0.4 * b.y) * gap) / width);
  float arc = smoothstep(0.1, 0.9, dot(dir, -vec2(cos(middle + b.x - 0.5), sin(middle + b.x - 0.5))));
  vec2 edge = 1.0 - smoothstep(0.36, 0.5, abs(f));
  float strong = fract(b.x * 13.7 + b.z);
  line *= (0.15 + 0.85 * strong * strong) * arc * edge.x * edge.y * smoothstep(0.2, 0.4, r / size) * (1.0 - smoothstep(0.25, 0.55, pixel / gap));
  if (line > found.z) found = vec4(dir * turn, line, b.z);
}

/** How far a panel is drawn out along its two axes when the reflection wanders by g. */
vec2 smear(int i, vec3 r, vec3 g, float t) {
  float k = dot(r, uPn[i].xyz);
  vec3 way = t * (g - r * (dot(g, uPn[i].xyz) / (abs(k) < 1e-3 ? 1e-3 : k)));
  return vec2(uPl[i].a, uPc[i].w) + abs(vec2(dot(way, uPu[i].xyz), dot(way, uPv[i].xyz)));
}

/** What a groove shows: its walls lean both ways, so it smears the reflection along g and lights up only next to a lamp. */
vec3 groove(vec3 p, vec3 r, vec3 g, float blur) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < PANELS; i++) {
    vec3 q = meet(i, p, r);
    vec2 a = blurredBox(q.xy, vec2(uPu[i].w, uPv[i].w), smear(i, r, g, q.z) + blur * abs(q.z));
    sum += uPl[i].rgb * (a.x * a.y * step(0.0, q.z));
  }
  return sum;
}
#endif
#endif

void main() {
  cut();
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  if (!gl_FrontFacing) N = -N;
  float nv = clamp(dot(N, V), 0.02, 1.0);
  float front = facing(N, nv);
  vec3 R = reflect(-V, N);

  // The hoop of light repaints the car as its reflection passes. Behind the tail (-9) it has done its work.
  float at = 0.0, done = 1.0, band = 0.0;
  if (uHoop.x > -8.9) {
    at = hoopAt(vCar, mat3(uToCar) * R);
    done = smoothstep(-0.25, 0.25, at - uHoop.x);
    band = uHoop.z * (1.0 - smoothstep(0.0, uHoop.y, abs(at - uHoop.x)));
  }
  vec4 p0 = mix(uPaintA[0], uPaintB[0], done);
  vec4 p1 = mix(uPaintA[1], uPaintB[1], done);
  vec4 p2 = mix(uPaintA[2], uPaintB[2], done);
  float blur = 0.0;
  #ifdef FINE
    float pixel = length(fwidth(vCar));
  #endif
  #ifdef CARE
    float haze = uCare.x * (1.0 - done);
    p2.y = mix(p2.y, 0.17, haze);
    #ifdef FINE
      blur = uCare.z * abs(length(cameraPosition - vWorld) - uCare.w);
    #endif
  #endif

  vec3 sharp, wide;
  panels(vWorld, R, 1.6 * p2.y * p2.y + 0.22 * blur, 1.7 * p0.a * p0.a, sharp, wide);
  sharp += band;
  wide += band * 0.5;

  // Flake layer: bright where it faces you, falling off to the edge colour.
  float face = nv * (1.4 - 0.4 * nv);
  vec3 tint = mix(p1.rgb, p0.rgb, face);
  float spark = 1.0;
  #ifdef FINE
    vec3 q = vCar * 800.0;
    float near = (1.0 - smoothstep(0.3, 1.1, pixel * 800.0)) * p1.a;
    if (near > 0.0) {
      vec3 cell = floor(q);
      vec3 rnd = hash33(cell);
      float glint = fract(rnd.x + dot(V, rnd.yzx * 5.0) * 2.0);
      float dot_ = 1.0 - smoothstep(0.2, 0.62, length(fract(q) - 0.5));
      spark = mix(1.0, 0.72 + 9.0 * pow(glint, 14.0) * dot_, near);
    }
  #endif
  vec3 flakeLayer = tint * (wide * spark * p2.z + envAt(R, p0.a) + p2.w * envAt(N, 1.0));

  float f = schlick(0.04, front) * p2.x;
  vec3 coat = envAt(R, p2.y) + sharp + floorSeen(vWorld, R);
  float shade = vAo * (0.4 + 0.6 * vAo);
  // From below, as the floor sees the car, one could look into the hollow body.
  if (cameraPosition.y < 0.0 && !gl_FrontFacing) shade = 0.0;
  vec3 color = flakeLayer * (1.0 - f) + coat * f;

  #ifdef CARE
  // Tired paint: a thin film of dust, and scratches that catch the light around every reflection.
  if (haze > 0.0) {
    vec3 soft = wide + envAt(N, 1.0);
    float film = 0.03;
    #ifdef FINE
      vec2 p = vCar.xz;
      float flat_ = smoothstep(0.25, 0.6, N.y);
      vec4 mark = vec4(1.0, 0.0, 0.0, 0.0);
      swirl(p, 0.19, 0.0031, pixel, mat2(0.93, 0.37, -0.37, 0.93), mark);
      swirl(p + 0.37, 0.15, 0.0026, pixel, mat2(0.6, -0.8, 0.8, 0.6), mark);
      swirl(p - 0.19, 0.11, 0.0022, pixel, mat2(0.29, 0.96, -0.96, 0.29), mark);
      vec3 across = transpose(mat3(uToCar)) * vec3(mark.x, 0.0, mark.y);
      across = normalize(across - N * dot(across, N));
      float lean = mix(0.03, 0.2, mark.w * mark.w);
      vec3 glint = 3.0 * groove(vWorld, R, lean * (dot(V, across) * N + nv * across), 0.01);
      // The travelling light wakes them before it arrives.
      float reach = 0.4 + 7.0 * lean * abs(mark.y);
      glint += uHoop.z * 0.9 / reach * (1.0 - smoothstep(0.0, 2.0 * reach, abs(at - uHoop.x)));
      color += (glint - sharp) * f * mark.z * haze * flat_;
      // Specks of dust, denser in some places than in others.
      vec2 d = p * 430.0 + 0.4 * sin(p.yx * 910.0);
      vec3 rnd = hash33(vec3(floor(d), 3.0));
      float cloud = 0.5 + 0.5 * sin(p.x * 23.0 + 2.0 * sin(p.y * 31.0)) * sin(p.y * 19.0 + 1.7 * sin(p.x * 37.0));
      float speck = (1.0 - smoothstep(0.05, 0.1 + 0.28 * rnd.x * rnd.x, length(fract(d) - 0.5 - (rnd.xy - 0.5) * 0.6))) * step(0.8 - 0.4 * cloud, rnd.z);
      film = 0.02 + flat_ * (0.03 * cloud + 0.3 * speck * (1.0 - smoothstep(0.4, 1.2, pixel * 430.0)));
    #endif
    color += film * haze * soft;
  }

  #ifdef FINE
    float wet = uCare.y * smoothstep(0.4, 1.7, at - uHoop.x);
    if (wet > 0.0 && N.y > 0.3) {
      float seen = pixel + 0.012 * blur;
      mat3 toWorld = transpose(mat3(uToCar));
      vec3 v = vec3(dot(V, toWorld[0]), nv, dot(V, toWorld[2]));
      vec4 drop = vec4(0.0, 1.0, 0.0, 0.0);
      float grain = 0.0;
      float grown = 0.4 + 0.6 * wet;
      pearl(vCar.xz, v, 0.026, 0.55, seen, grown, drop, grain);
      pearl(vCar.xz + 0.37, v, 0.0125, 0.34, seen, grown, drop, grain);
      pearl(vCar.xz - 0.19, v, 0.0062, 0.18, seen, grown, drop, grain);
      float water = drop.w * sat(wet * 2.0) * smoothstep(0.3, 0.5, N.y);
      if (water > 0.0) {
        vec3 D = normalize(toWorld[0] * drop.x + N * drop.y + toWorld[2] * drop.z);
        float dv = clamp(dot(D, V), 0.02, 1.0);
        vec3 r = reflect(-V, D);
        // The light tubes are tiny in a drop, but far brighter than white.
        vec3 shine = panelsIn(vWorld, r, 0.004 + 0.22 * blur + 0.8 * grain) + band + 0.35 * envAt(r, 0.1);
        vec3 above = envAt(vec3(0.0, 1.0, 0.0), 1.0);
        // What enters at the top gathers in a crescent inside the edge that faces you.
        float foot = (1.0 - smoothstep(0.2, 0.75, drop.y)) * smoothstep(0.0, 0.12, drop.y);
        float facing_ = 0.5 + 0.5 * dot(normalize(drop.xz + 1e-5), normalize(v.xz + 1e-5));
        vec3 bead = 6.0 * schlick(0.02, dv) * shine * smoothstep(-0.1, 0.25, r.y)
                  + above * (0.02 + 0.55 * foot * facing_ * facing_)
                  + 0.25 * color;
        color = mix(color, bead, water);
      }
    }
  #endif
  #endif
  color = color * shade * lit() + cutGlow(nv);
  gl_FragColor = vec4(tame(color), 1.0);
  ${FINISH}
}`;

/* Everything else ---------------------------------------------------------- */

export interface Surface {
  color: number;
  metal?: number;
  rough: number;
  /** Clear lacquer on top. */
  coat?: number;
  /** How much of the studio light gets here (the cabin sits behind dark glass). */
  light?: number;
  glow?: number;
}

const SURFACES: Record<string, Surface> = {
  Trim: { color: 0x050505, rough: 0.16 },
  Plastic: { color: 0x0a0a0a, rough: 0.62 },
  Carbon: { color: 0x08080a, rough: 0.4, coat: 1 },
  Chrome: { color: 0xd4d7da, metal: 1, rough: 0.1 },
  Metal: { color: 0x6f7174, metal: 1, rough: 0.36 },
  Rim: { color: 0x54575c, metal: 1, rough: 0.26, coat: 0.5 },
  Rubber: { color: 0x0a0a0a, rough: 0.78 },
  Caliper: { color: 0xb98a3e, metal: 0.6, rough: 0.34, coat: 0.8 },
  Mirror: { color: 0xe4e7ea, metal: 1, rough: 0.02 },
  Interior: { color: 0x3b342e, rough: 0.6, light: 0.5 },
  InteriorAccent: { color: 0x96622f, rough: 0.5, light: 0.6 },
};

/** Parts whose shader does a little more than the others. */
const KIND: Record<string, string> = { Disc: 'DISC', Carbon: 'CARBON', Rim: 'HOTRIM', Rubber: 'TYRE', Interior: 'CABIN', InteriorAccent: 'CABIN' };

const SOLID = /* glsl */ `
${CAR_HEAD}
uniform vec3 uColor;
uniform vec4 uSurface; // metal, roughness, lacquer, light
uniform vec3 uGlow;
uniform vec4 uHeat; // brake disc: inner and outer radius of the track, its glow, the glow on the rim
#ifdef DISC
uniform vec3 uHub;
#endif
void main() {
  cut();
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  if (!gl_FrontFacing) N = -N;
  float nv = facing(N, clamp(dot(N, V), 0.02, 1.0));
  vec3 R = reflect(-V, N);
  vec3 base = uColor;
  float rough = uSurface.y;

  #ifdef CARBON
    vec2 c = (abs(N.y) > 0.6 ? vCar.xz : abs(N.x) > 0.6 ? vCar.zy : vCar.xy) * 260.0;
    float fine = 1.0 - smoothstep(0.5, 1.6, length(fwidth(c)));
    vec2 g = floor(c);
    float over = step(1.5, mod(g.x + g.y, 4.0) + 0.001);
    vec2 w = fract(c) - 0.5;
    float thread = mix(1.0 - 1.6 * w.x * w.x, 1.0 - 1.6 * w.y * w.y, over);
    base *= mix(1.0, mix(0.5, 1.9, over) * thread, fine);
  #endif

  vec3 f0 = mix(vec3(0.04), base, uSurface.x);
  vec3 sharp = vec3(0.0), wide;
  #ifdef DISC
    // Turned metal: every lamp draws a bright fan across the grooves, from the middle outwards.
    vec3 rel = vCar - uHub;
    float d = length(rel.yz);
    vec3 along = transpose(mat3(uToCar)) * vec3(0.0, -rel.z, rel.y) / max(d, 1e-3);
    wide = vec3(0.0);
    for (int i = 0; i < PANELS; i++) {
      vec3 l = uPc[i].xyz - vWorld;
      float d2 = dot(l, l);
      l *= inversesqrt(d2);
      vec3 h = normalize(l + V);
      float across = dot(h, along);
      float area = 4.0 * uPu[i].w * uPv[i].w;
      wide += uPl[i].rgb * (area / (d2 + area) * exp(-across * across * 60.0) * pow(sat(dot(h, N)), 4.0) * sat(8.0 * dot(l, N)));
    }
    float groove = 0.86 + 0.14 * sin(d * 2600.0) * (1.0 - smoothstep(0.4, 1.2, fwidth(d * 2600.0) / 3.14));
    vec3 spec = (3.2 * wide + 0.35 * envAt(R, 0.45)) * groove;
  #else
    #ifdef COAT
      panels(vWorld, R, 0.01, 1.6 * rough * rough, sharp, wide);
    #else
      wide = panelsOne(vWorld, R, 1.6 * rough * rough);
    #endif
    vec3 spec = wide + envAt(R, rough) + floorSeen(vWorld, R);
  #endif

  vec3 color = spec * envBrdf(f0, rough, nv);
  #ifndef METAL
    color += base * (1.0 - uSurface.x) * (panelsDiffuse(vWorld, N) + envAt(N, 1.0));
  #endif
  #ifdef COAT
    float f = schlick(0.04, nv) * uSurface.z;
    color = color * (1.0 - f) + f * (sharp + envAt(R, 0.08));
  #endif
  color *= vAo * uSurface.w;
  #ifdef CABIN
    // The cabin has a light of its own, just enough to sense seats and wheel through the dark glass.
    color += base * uGlow * (0.45 + 0.55 * N.y) * (0.3 + 0.7 * vAo);
  #else
    color += uGlow * vAo;
  #endif
  #ifdef TYRE
    // Hardly any light gets under the tread.
    color *= 0.15 + 0.85 * smoothstep(0.02, 0.24, vCar.y);
  #endif
  color = color * lit() + cutGlow(nv);
  #ifdef HOTRIM
    // The spokes catch the glow of the disc behind them.
    color += uHeat.w * vec3(0.16, 0.022, 0.002) * sat(0.15 - (mat3(uToCar) * N).x * sign(vCar.x)) * vAo;
  #endif
  #ifdef DISC
    // Hottest in the middle of the track the pads run on, dull red at its edges.
    float track = sat((d - uHeat.x) / (uHeat.y - uHeat.x));
    float hot = uHeat.z * pow(4.0 * track * (1.0 - track), 0.7) * (0.86 + 0.14 * groove);
    color += vec3(hot, 0.2 * hot * hot, 0.02 * hot * hot * hot);
  #endif
  color = tame(color);
  gl_FragColor = vec4(color, 1.0);
  ${FINISH}
}`;

/** Dark glass and clear lamp covers: the reflection stays at full strength, only what is behind gets darker. */
const GLASS = /* glsl */ `
${CAR_HEAD}
uniform vec4 uTint; // colour, density
void main() {
  cut();
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  if (!gl_FrontFacing) N = -N;
  float nv = facing(N, clamp(dot(N, V), 0.02, 1.0));
  vec3 R = reflect(-V, N);
  vec3 sharp = panelsOne(vWorld, R, 0.004);
  float at = hoopAt(vCar, mat3(uToCar) * R);
  sharp += uHoop.z * (1.0 - smoothstep(0.0, uHoop.y, abs(at - uHoop.x)));
  float f = schlick(0.05, nv);
  // The longer way through the glass at the edges makes it darker.
  float density = 1.0 - pow(1.0 - uTint.a, 1.0 / (0.35 + 0.65 * nv));
  vec3 color = f * (sharp + envAt(R, 0.05) + floorSeen(vWorld, R)) * (0.3 + 0.7 * vAo) * lit() + uTint.rgb * density;
  gl_FragColor = vec4(color, max(density, f));
  ${FINISH}
}`;

const LAMP = /* glsl */ `
${CAR_HEAD}
uniform vec4 uLamp; // colour, strength
uniform float uWake; // 0 dark .. 1 lit, running from the middle outwards
void main() {
  cut();
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  if (!gl_FrontFacing) N = -N;
  float nv = clamp(dot(N, V), 0.02, 1.0);
  vec3 R = reflect(-V, N);
  float on = smoothstep(0.0, 0.16, uWake * 1.25 - abs(vCar.x));
  vec3 off = 0.05 * (panelsOne(vWorld, R, 0.03) + envAt(R, 0.2)) + uLamp.rgb * 0.004;
  // Hotter in the middle, a little less from the side: a light guide, not a flat sticker.
  vec3 full = uLamp.rgb * uLamp.a * (0.55 + 0.45 * nv);
  gl_FragColor = vec4(off + full * on, 1.0);
  ${FINISH}
}`;

const UNLIT = /* glsl */ `
${CAR_HEAD}
void main() {
  cut();
  gl_FragColor = vec4(vec3(0.0012), 1.0);
  ${FINISH}
}`;

export type Uniforms = Record<string, IUniform>;

/** Makes the materials of the car by name (see "Car model contract" in scripts/3d-lab/README.md). */
export class CarMaterials {
  readonly paintA = { value: paintVectors() };
  readonly paintB = { value: paintVectors() };
  readonly care = { value: new Vector4(0, 0, 0, 0) };
  readonly front = { uLamp: { value: new Vector4(0.86, 0.93, 1, 0) }, uWake: { value: 0 } };
  readonly rear = { uLamp: { value: new Vector4(1, 0.018, 0.012, 0) }, uWake: { value: 0 } };
  readonly caliperGlow = { value: new Color(0, 0, 0) };
  readonly cabinGlow = { value: new Color(0, 0, 0) };
  readonly heat = { value: new Vector4(0.12, 0.19, 0, 0) };
  private readonly made = new Map<string, ShaderMaterial>();
  private readonly black = { value: new Color(0, 0, 0) };

  constructor(
    private readonly shared: Shared,
    private readonly fine: boolean,
  ) {}

  /** `hub` (car space) is needed for brake discs only. */
  get(name: string, ao: boolean, hub?: Vector3): ShaderMaterial {
    const key = `${name}|${ao}|${hub ? hub.toArray().map((v) => v.toFixed(3)).join() : ''}`;
    let material = this.made.get(key);
    if (!material) {
      material = this.make(name, hub);
      material.name = name;
      material.vertexColors = ao;
      this.made.set(key, material);
    }
    return material;
  }

  /** The same paint for the detailing close-up: see CARE above and, for light tubes that hang side by side, SHEET in glsl.ts. */
  cared(paint: ShaderMaterial, tubes: boolean): ShaderMaterial {
    const key = `Paint|${paint.vertexColors}|${tubes ? 'tubes' : 'care'}`;
    let material = this.made.get(key);
    if (!material) {
      material = this.make('Paint');
      material.name = 'Paint';
      material.vertexColors = paint.vertexColors;
      material.defines = { ...material.defines, CARE: '', ...(tubes ? { SHEET: '' } : {}) };
      this.made.set(key, material);
    }
    return material;
  }

  get known(): string[] {
    return ['Paint', 'Glass', 'LampLens', 'LampFront', 'LampRear', 'Disc', 'Dark', ...Object.keys(SURFACES)];
  }

  private make(name: string, hub?: Vector3): ShaderMaterial {
    const shared = this.shared as unknown as Uniforms;
    const build = (fragmentShader: string, uniforms: Uniforms, defines: Record<string, string> = {}, glass = false) =>
      new ShaderMaterial({
        vertexShader: CAR_VERTEX,
        fragmentShader,
        uniforms: { ...shared, ...uniforms },
        defines,
        side: glass ? FrontSide : DoubleSide,
        transparent: glass,
        depthWrite: !glass,
        premultipliedAlpha: glass,
      });
    switch (name) {
      case 'Paint':
        return build(PAINT, { uPaintA: this.paintA, uPaintB: this.paintB, uCare: this.care }, this.fine ? { FINE: '' } : {});
      case 'Glass':
        return build(GLASS, { uTint: { value: new Vector4(0.0012, 0.0013, 0.0015, 0.66) } }, {}, true);
      case 'LampLens':
        return build(GLASS, { uTint: { value: new Vector4(0.002, 0.002, 0.002, 0.06) } }, {}, true);
      case 'LampFront':
        return build(LAMP, this.front as unknown as Uniforms);
      case 'LampRear':
        return build(LAMP, this.rear as unknown as Uniforms);
      case 'Dark':
        return build(UNLIT, {});
      default: {
        const disc = name === 'Disc';
        const s = SURFACES[disc ? 'Metal' : name] ?? SURFACES.Plastic;
        const glow = name === 'Caliper' ? this.caliperGlow : name.startsWith('Interior') ? this.cabinGlow : this.black;
        return build(
          SOLID,
          {
            uColor: { value: new Color(disc ? 0x9b9da1 : s.color) },
            uSurface: { value: new Vector4(s.metal ?? 0, s.rough, s.coat ?? 0, s.light ?? 1) },
            uGlow: glow,
            uHeat: this.heat,
            ...(disc ? { uHub: { value: hub ?? new Vector3() } } : {}),
          },
          // Every pass over the light panels costs: pure metal needs none for matt light, bare surfaces none for lacquer.
          { ...(KIND[name] ? { [KIND[name]]: '' } : {}), ...(s.metal === 1 ? { METAL: '' } : {}), ...(s.coat ? { COAT: '' } : {}) },
        );
      }
    }
  }

  dispose(): void {
    this.made.forEach((m) => m.dispose());
  }
}
