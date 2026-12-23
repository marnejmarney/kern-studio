/** Things that glow or let light in: candle flames, the street, window panes, blossoms under the spotlight. */
import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
  Vector4,
  ZeroFactor,
  type IUniform,
  type Texture,
} from 'three';
import { BAR_LAMPS, type Street } from './items';
import { build, type Kit } from './materials';

const PLAIN = /* glsl */ `
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vP = p.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

/** Adds light to the picture and keeps strong highlights in focus. */
const ADDITIVE = {
  transparent: true,
  depthWrite: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  blendSrcAlpha: ZeroFactor,
  blendDstAlpha: OneMinusSrcAlphaFactor,
} as const;

/**
 * The street in the blue hour: a blurred panorama on a half sphere around the room, so that it moves against
 * the window bars. Its lamps and two cars are drawn on top as discs, the way a lens shows lights out of focus:
 * from the picture alone their edges would show its pixels.
 */
export function street(kit: Kit, texture: IUniform<Texture | null>, { peak, eye, longitude, latitude, lights }: Street, time: IUniform<number>): Mesh {
  const rad = (v: number) => (v * Math.PI) / 180;
  const at = new Vector3(eye[0], eye[2], -eye[1]);
  const lamps = lights
    .map(([lon, lat, r, gain], i) => `c += LAMP * disc(a - vec2(${rad(lon).toFixed(4)}, ${rad(lat).toFixed(4)}), ${rad(r).toFixed(4)}) * ${gain.toFixed(2)}${i === 1 ? ' * vSlow' : ''};`)
    .join('\n  ');
  const mesh = new Mesh(
    new SphereGeometry(30, 32, 12, Math.PI / 2, Math.PI),
    build(
      kit,
      /* glsl */ `
uniform sampler2D tCity;
uniform float uPeak;
uniform vec3 uEye;
uniform vec4 uRange;
varying vec4 vCome;
varying vec4 vGo;
varying vec2 vCar;
varying float vSlow;
#define LAMP vec3(2.40, 0.95, 0.21) // far deeper than it looks: the film takes colour out of bright lights
/** An even disc, a little brighter towards its edge. */
float disc(vec2 p, float r) {
  float d = length(p) / r;
  return (0.80 + 0.20 * smoothstep(0.50, 0.92, d)) * (1.0 - smoothstep(0.92, 1.05, d));
}
/** One of a pair of car lights, with its streak on the wet stones. */
vec3 beam(vec2 p, vec3 tint) {
  const float R = 0.0158;
  return tint * (disc(p, R) + 0.16 * exp(-sq(p.x / (R * 1.1))) * (1.0 - smoothstep(-0.030, -0.012, p.y)) * exp(min(p.y, 0.0) * 13.0));
}
void main() {
  vec3 d = normalize(vP - uEye);
  vec2 a = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0)));
  vec3 c = texture2D(tCity, clamp(vec2((a.x - uRange.x) / (uRange.y - uRange.x), (uRange.w - a.y) / (uRange.w - uRange.z)), 0.002, 0.998)).rgb;
  c = c * c * c * uPeak;
  ${lamps}
  if (abs(a.y + 0.10) < 0.13) {
    vec3 white = vec3(1.90, 1.22, 0.62), red = vec3(0.70, 0.045, 0.02);
    vec3 one = mix(red, white, step(0.0, vCar.x)) * smoothstep(0.04, 0.42, abs(vCar.x));
    vec3 two = mix(red, white, step(0.0, vCar.y)) * smoothstep(0.04, 0.42, abs(vCar.y));
    c += beam(a - vCome.xy, one) + beam(a - vCome.zw, one) + beam(a - vGo.xy, two) + beam(a - vGo.zw, two);
  }
  // The mirror image of the floor must not find a street below it.
  if (uLens.y < 0.0) c *= smoothstep(0.0, 0.5, vP.y);
  put(c * 0.55 * mix(1.0, 0.85, uSpot.w), 1.0);
}`,
      { tCity: texture, uPeak: { value: peak }, uTime: time, uEye: { value: at }, uRange: { value: new Vector4(...longitude.map(rad), ...latitude.map(rad)) } },
      {},
      DoubleSide,
      /* glsl */ `
uniform float uTime;
uniform vec3 uEye;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying vec4 vCome;
varying vec4 vGo;
varying vec2 vCar;
varying float vSlow;
vec2 seen(vec3 at) {
  vec3 l = at - uEye;
  return vec2(atan(l.z, l.x), asin(l.y / length(l)));
}
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vP = p.xyz;
  vN = vec3(0.0);
  vUv = uv;
  // One car in each direction, slowly, with long pauses: white lights while it comes, red ones when it leaves.
  float one = mod(uTime * 3.4 + 104.0, 190.0) - 90.0, two = 90.0 - mod(uTime * 2.9 + 20.0, 230.0);
  vCome = vec4(seen(vec3(40.0, 0.30, one)), seen(vec3(41.5, 0.30, one)));
  vGo = vec4(seen(vec3(36.0, 0.30, two)), seen(vec3(37.5, 0.30, two)));
  vCar = vec2(-one, two) / sqrt(vec2(one * one, two * two) + 1444.0);
  vSlow = 0.80 + 0.20 * sin(uTime * 0.45);
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    ),
  );
  mesh.position.copy(at);
  mesh.name = 'street';
  return mesh;
}

/** Air under the lamps: the little that dust scatters out of every light cone, solved for a bulb in clear air. */
export function haze(kit: Kit, time: IUniform<number>): Mesh {
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(1, 1);
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.getAttribute('position'));
  const lamps = [...kit.lamps, ...BAR_LAMPS];
  geometry.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(lamps.flat()), 4));
  geometry.instanceCount = lamps.length;
  const material = build(
    kit,
    /* glsl */ `
uniform float uTime;
varying vec2 vAt;
varying float vSize;
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
void main() {
  float y = max(vAt.y + vSize * 0.40, 0.0), open_ = (vAt.y + vSize * 0.02) * 2.05 + vSize;
  float chord = sqrt(max(open_ * open_ - vAt.x * vAt.x, 0.0)), h = length(vec2(vAt.x, y)) + 0.02;
  float air = 2.0 * atan(chord / h) / h * step(0.0, vAt.y) * exp(-y * 2.0) * (1.0 - smoothstep(0.45, 0.80, y));
  vec2 q = vAt * 3.2 + vP.xz * 2.0;
  air *= 0.72 + 0.56 * soft(q + vec2(uTime * 0.05, -uTime * 0.03)) * soft(q * 2.3 - uTime * 0.04);
  put(vec3(1.0, 0.60, 0.30) * air * 0.0030 * attention(vP), 0.0);
}`,
    { uTime: time },
    { CLEAR: 1 },
    DoubleSide,
    /* glsl */ `
attribute vec4 aAt;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vAt;
varying float vSize;
void main() {
  vec3 to = cameraPosition - aAt.xyz;
  vec2 side = normalize(vec2(to.z, -to.x));
  // x across the cone, y downwards from the rim
  vAt = vec2(position.x * 2.3, (0.5 - position.y) * 0.84);
  vSize = aAt.w;
  vP = aAt.xyz + vec3(side.x * vAt.x, -vAt.y, side.y * vAt.x);
  vN = vec3(0.0, 0.0, 1.0);
  vUv = vec2(0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
  );
  Object.assign(material, ADDITIVE);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  mesh.name = 'haze';
  return mesh;
}

/** Window panes: at night they show the room itself, faintly, and from a table as far out of focus as the street behind them. */
export function panes(kit: Kit): Mesh {
  const position: number[] = [];
  const index: number[] = [];
  [4.55, 1.95, -0.65, -3.25].forEach((z, i) => {
    position.push(4.72, 0.38, z + 0.85, 4.72, 0.38, z - 0.85, 4.72, 3.14, z - 0.85, 4.72, 3.14, z + 0.85);
    const k = i * 4;
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.map((_, i) => (i % 3 === 0 ? -1 : 0))), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  geometry.setIndex(index);
  const lamps = kit.lamps.map((l) => `c += image(to, vec4(${l.map((v) => v.toFixed(3)).join(', ')}));`).join('\n  ');
  const material = build(
    kit,
    /* glsl */ `
/** Mirror image of a pendant: the lit opening seen from below, a flat ellipse that the lens spreads to a glow. */
vec3 image(vec3 to, vec4 lamp) {
  vec3 l = vec3(9.44 - lamp.x, lamp.yz) - cameraPosition;
  float r = lamp.w / length(l), soft = mix(0.0022, 0.0125, uSpot.w);
  l = normalize(l);
  float flat_ = r * max(l.y, 0.0);
  vec2 size = sqrt(vec2(r * r, flat_ * flat_) + soft * soft);
  return vec3(3.6, 1.9, 0.75) * r * flat_ / (size.x * size.y) * (1.0 - smoothstep(0.15, 1.20, length(vec2(to.z * l.x - to.x * l.z, to.y - l.y) / size)));
}
void main() {
  vec3 to = normalize(vP - cameraPosition), c = vec3(0.0);
  ${lamps}
  c = (c + room(vP, vec3(-to.x, to.yz), 0.26)) * fresnel(to.x, 0.085) * 0.9;
  put(c * attention(vP), clamp(dot(c, LUMA) * 2.0, 0.0, 0.6) * (1.0 - uSpot.w));
}`,
    {},
    { CLEAR: 1 },
    DoubleSide,
    PLAIN,
  );
  Object.assign(material, ADDITIVE);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'panes';
  mesh.renderOrder = 3;
  return mesh;
}

/** Candle flames that always face the visitor. rows: x, y of the wick, z, group. */
export function flames(kit: Kit, rows: number[][], time: IUniform<number>): Mesh {
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(1, 1);
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setAttribute('uv', plane.getAttribute('uv'));
  geometry.setAttribute('aFlame', new InstancedBufferAttribute(new Float32Array(rows.flat()), 4));
  geometry.instanceCount = rows.length;
  const material = build(
    kit,
    /* glsl */ `
varying vec2 vAt;
varying float vLevel;
varying float vSway;
void main() {
  vec2 p = vAt;
  p.x -= vSway * p.y * p.y * 9.0;
  float y = p.y / (0.027 * (0.82 + 0.18 * vLevel));
  float half_ = 0.0052 * sqrt(clamp(y * 3.4, 0.0, 1.0)) * pow(clamp(1.0 - y, 0.0, 1.0), 0.62);
  float x = abs(p.x) / max(half_, 0.0002);
  float body = (1.0 - smoothstep(0.55, 1.12, x)) * step(0.0, y) * step(y, 1.0);
  float hot = 1.0 - smoothstep(0.0, 0.9, x);
  vec3 c = mix(vec3(1.0, 0.44, 0.10), vec3(1.0, 0.80, 0.46), hot) * body * mix(3.0, 12.0, smoothstep(0.10, 0.48, y));
  c += vec3(0.05, 0.16, 0.6) * body * (1.0 - smoothstep(0.0, 0.20, y)) * 0.8;
  vec2 g = (vAt - vec2(0.0, 0.011)) / vec2(0.017, 0.024);
  c += vec3(1.0, 0.50, 0.18) * exp(-dot(g, g) * 1.9) * 0.22;
  put(c * vLevel * mix(1.0, attention(vP), 0.6), clamp(body, 0.0, 0.95));
}`,
    { uTime: time },
    { CLEAR: 1, UNDER: '0.60' },
    DoubleSide,
    /* glsl */ `
attribute vec4 aFlame;
uniform vec3 uFlicker;
uniform float uTime;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying vec2 vAt;
varying float vLevel;
varying float vSway;
void main() {
  vec3 to = cameraPosition - aFlame.xyz;
  vec2 side = normalize(vec2(to.z, -to.x));
  vAt = vec2(position.x * 0.060, position.y * 0.072 + 0.018);
  vP = aFlame.xyz + vec3(side.x * vAt.x, vAt.y, side.y * vAt.x);
  vN = vec3(0.0, 1.0, 0.0);
  vUv = uv;
  vLevel = dot(uFlicker, vec3(aFlame.w == 0.0, aFlame.w == 1.0, aFlame.w == 2.0));
  float phase = aFlame.x * 7.1 + aFlame.z * 3.7;
  vSway = (sin(uTime * 2.3 + phase) * 0.6 + sin(uTime * 5.7 + phase * 1.7) * 0.4) * 0.55;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
  );
  Object.assign(material, ADDITIVE);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.name = 'flames';
  return mesh;
}

/**
 * Cherry blossoms on the bare branches, lit by the one spotlight of the room.
 * Columns as in layout.json: position in mm (steps from one to the next),
 * direction in hundredths, size in percent.
 */
export function blossoms(kit: Kit, columns: number[][], fine: boolean): Mesh {
  const at = [0, 0, 0];
  const rows = columns[0].map((_, i) => columns.map((column, k) => (k < 3 ? (at[k] += column[i]) : column[i])));
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const petal: [number, number, number][] = fine
      ? [[0, 0, 0], [0.0064, 0.0036, 0.0088], [0.004, 0.0075, 0.016], [-0.004, 0.0075, 0.016], [-0.0064, 0.0036, 0.0088]]
      : [[0, 0, 0], [0.0068, 0.0048, 0.0105], [0, 0.008, 0.0172], [-0.0068, 0.0048, 0.0105]];
    const bent: [number, number][] = fine ? [[0, 0], [-0.3, -0.2], [-0.2, -0.5], [0.2, -0.5], [0.3, -0.2]] : [[0, 0], [-0.3, -0.3], [0, -0.5], [0.3, -0.3]];
    const k = position.length / 3;
    petal.forEach(([x, y, z], j) => {
      position.push(x * c + z * s, y, z * c - x * s);
      const [nx, nz] = bent[j];
      normal.push(nx * c + nz * s, 1, nz * c - nx * s);
    });
    for (let j = 1; j < petal.length - 1; j++) index.push(k, k + j, k + j + 1);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);
  geometry.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(rows.flatMap((r) => [r[0] / 1000, r[1] / 1000, r[2] / 1000, r[6] / 100])), 4));
  geometry.setAttribute('aUp', new InstancedBufferAttribute(new Float32Array(rows.flatMap((r) => [r[3] / 100, r[4] / 100, r[5] / 100])), 3));
  geometry.instanceCount = rows.length;
  const material = build(
    kit,
    /* glsl */ `
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 l = vec3(1.17, 3.57, -2.5) - vP;
  float d2 = dot(l, l);
  l /= sqrt(d2);
  float cone = smoothstep(0.86, 0.97, dot(l, normalize(vec3(-0.25, 2.27, 0.55))));
  float lit = max(dot(n, l), 0.0) * 0.75 + max(dot(-n, l), 0.0) * 0.42 + 0.08;
  vec3 petal = mix(vec3(0.86, 0.70, 0.56), vec3(0.74, 0.30, 0.20), vUv.y * 0.6);
  put(petal * (WARM * lit * cone * 2.7 / d2 + vec3(0.024, 0.015, 0.008)) * attention(vP), 1.0);
}`,
    {},
    {},
    DoubleSide,
    /* glsl */ `
attribute vec4 aAt;
attribute vec3 aUp;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 u = normalize(aUp), s = normalize(cross(abs(u.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), u)), f = cross(u, s);
  float a = aAt.x * 91.0 + aAt.y * 57.0;
  mat3 m = mat3(s * cos(a) + f * sin(a), u, f * cos(a) - s * sin(a));
  vP = aAt.xyz + m * position * aAt.w * 1.08;
  vN = m * normal;
  vUv = vec2(0.0, 1.0 - clamp(length(position.xz) / 0.012, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
  );
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = 'blossoms';
  return mesh;
}
