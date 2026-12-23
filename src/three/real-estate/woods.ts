import { DoubleSide, BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OrthographicCamera, Scene, ShaderMaterial, Vector4, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { precompile } from '../core/precompile';
import { nextFrame, rng } from '../core/util';
import { terrain } from './garden';
import { FILM, HAZE, NOISE, SKY } from './glsl';
import { spray } from './plants';
import type { Uniforms } from './surfaces';

/**
 * The wood on the slope: upright pictures of six kinds of trees, painted once
 * at the start. They do not hold colours but light (r morning sun, g evening
 * sun, b sky), so that the wood goes through the day like everything else.
 */
interface Kind {
  /** Crown: height of its middle, half width, half height, all for a tree 10 m high. */
  crown: [number, number, number];
  /** Number, smallest and largest size of the leafy balls it is made of, and how flat they are. */
  balls: [number, number, number, number];
  /** Thickness of the trunk and height where it begins to branch. */
  trunk: [number, number];
  /** Width and height of the picture. */
  frame: [number, number];
  /** Height in the wood in metres, from and to. */
  high: [number, number];
  /** Share of the wood. */
  often: number;
  /** Darker and bluer (-1) or lighter (1) than the others. */
  tone: number;
}

const KINDS: Kind[] = [
  { crown: [6.3, 3.5, 3.0], balls: [22, 1.15, 1.75, 0.82], trunk: [0.24, 2.6], frame: [10.6, 10.8], high: [11, 16], often: 0.26, tone: 0 }, // broad, like an oak
  { crown: [5.9, 2.35, 3.8], balls: [21, 0.95, 1.4, 0.95], trunk: [0.17, 1.9], frame: [7.6, 10.9], high: [12, 18], often: 0.24, tone: 0.5 }, // tall and oval, like a lime
  { crown: [6.4, 2.7, 3.2], balls: [15, 0.8, 1.45, 0.75], trunk: [0.13, 2.4], frame: [8.6, 10.8], high: [10, 15], often: 0.22, tone: 0.8 }, // open and uneven, like an ash
  { crown: [5.4, 1.05, 4.4], balls: [17, 0.65, 0.95, 1.2], trunk: [0.14, 0.9], frame: [4.4, 11], high: [15, 21], often: 0.07, tone: 0.3 }, // slim, like a poplar
  { crown: [8.0, 2.4, 1.45], balls: [12, 0.75, 1.2, 0.62], trunk: [0.15, 5.6], frame: [7.6, 10.6], high: [13, 18], often: 0.21, tone: -1 }, // a pine: bare stem, flat top
  { crown: [1.7, 3.2, 1.5], balls: [15, 0.8, 1.35, 0.85], trunk: [0.05, 0.3], frame: [9.8, 4.1], high: [2.4, 4.4], often: 0, tone: 0.1 }, // scrub at the edge
];
const BUSH = 5;
const COLS = 3;

/** Balls close to the surface of the crown, larger ones towards its middle. */
function heap({ crown: [cy, w, h], balls: [n, small, large] }: Kind, seed: number): Vector4[] {
  const random = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.39996 + random() * 0.9;
    const r = Math.sqrt(1 - y * y);
    const out = 0.5 + random() * 0.32;
    const size = small + (large - small) * random();
    return new Vector4(Math.cos(a) * r * w * out, cy + (y * 0.92 + (random() - 0.5) * 0.22) * h * 0.72, Math.sin(a) * r * w * out, size);
  });
}

/** Trunk and branches as flat strips that face the painter. */
function limbs({ trunk: [thick, fork], crown: [cy] }: Kind, balls: Vector4[], seed: number): BufferGeometry {
  const random = rng(seed + 1);
  const position: number[] = [];
  const strip = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w0: number, w1: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [nx, ny] = [(y1 - y0) / l, (x0 - x1) / l];
    const [a, b, c, d] = [[x0 - nx * w0, y0 - ny * w0, z0], [x0 + nx * w0, y0 + ny * w0, z0], [x1 + nx * w1, y1 + ny * w1, z1], [x1 - nx * w1, y1 - ny * w1, z1]];
    position.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  const lean = (random() - 0.5) * 0.35;
  strip(0, -0.3, 0, lean, fork, 0, thick * 1.25, thick);
  strip(lean, fork, 0, lean * 1.6, cy + 0.6, 0, thick, thick * 0.35);
  balls.forEach((b) => {
    const from = Math.min(fork + random() * Math.max(0.2, b.y - fork) * 0.7, b.y - 0.2);
    const k = (from - fork) / Math.max(0.1, cy + 0.6 - fork);
    const x = lean * (1 + 0.6 * k);
    const mid = [x + (b.x - x) * 0.55, from + (b.y - from) * 0.4, b.z * 0.55];
    strip(x, from, 0, mid[0], mid[1], mid[2], thick * 0.42, thick * 0.26);
    strip(mid[0], mid[1], mid[2], b.x, b.y, b.z, thick * 0.26, thick * 0.12);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  return geometry;
}

export interface Portraits {
  target: WebGLRenderTarget;
  /** Paints everything again, for a graphics context that was lost. */
  repaint(): void;
  dispose(): void;
}

export async function portraits(renderer: WebGLRenderer, uniforms: Uniforms, cell: [number, number], sprays: number, leaf: number): Promise<Portraits> {
  const [w, h] = cell;
  const rows = Math.ceil(KINDS.length / COLS);
  const target = new WebGLRenderTarget(w * COLS, h * rows, { samples: 4, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, colorSpace: NoColorSpace });
  const own = {
    ...uniforms,
    uBalls: { value: [] as Vector4[] },
    uCount: { value: 1 },
    uCrown: { value: new Vector4() },
  };
  const leaves = spray(9, 0.22, leaf, leaf * 0.66, 3);
  leaves.instanceCount = sprays;
  const crown = new ShaderMaterial({
    name: 'WoodLeaves',
    side: DoubleSide,
    toneMapped: false,
    uniforms: own,
    vertexShader: /* glsl */ `
${NOISE}
uniform vec4 uBalls[24]; uniform int uCount; uniform vec4 uCrown; uniform vec3 uSunDir, uLowDir;
varying vec3 vN; varying vec3 vLight;
void main() {
  int k = gl_InstanceID;
  vec4 b = uBalls[k % uCount];
  float id = float(k);
  vec3 r = vec3(hash1(id * 1.37 + 0.5), hash1(id * 2.91 + 7.1), hash1(id * 7.13 + 13.7));
  vec2 s = vec2(hash1(id * 3.77 + 31.0), hash1(id * 5.19 + 3.3)) * 6.2832;
  float up = r.x * 2.0 - 1.0, a = r.y * 6.2832, flat_ = sqrt(1.0 - up * up);
  vec3 d = vec3(flat_ * cos(a), up, flat_ * sin(a));
  vec3 at = b.xyz + d * b.w * vec3(1.0, uCrown.w, 1.0) * mix(0.62, 1.06, sqrt(r.z));
  mat2 A = mat2(cos(s.x), sin(s.x), -sin(s.x), cos(s.x)), B = mat2(cos(s.y * 0.2), sin(s.y * 0.2), -sin(s.y * 0.2), cos(s.y * 0.2));
  vec3 p = position, n = normal;
  p.yz = B * p.yz; n.yz = B * n.yz; p.xz = A * p.xz; n.xz = A * n.xz;
  vN = n;
  /* a ball is bright where it faces the light, and so is the crown as a whole */
  vec3 q = (at - vec3(0.0, uCrown.x, 0.0)) / uCrown.yzy;
  vec3 m = normalize(d + q * 0.6);
  vLight = vec3(
    smoothstep(-0.55, 0.65, dot(m, uSunDir)) * (0.25 + 0.75 * smoothstep(-0.9, 0.5, dot(q, uSunDir))),
    smoothstep(-0.55, 0.65, dot(m, uLowDir)) * (0.12 + 0.88 * smoothstep(-0.7, 0.6, dot(q, uLowDir))),
    (0.28 + 0.72 * smoothstep(-0.9, 0.8, m.y)) * (0.4 + 0.6 * smoothstep(-1.0, 0.8, q.y)) * (0.45 + 0.55 * smoothstep(0.62, 1.0, sqrt(r.z) * 1.06)));
  gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSunDir, uLowDir;
varying vec3 vN; varying vec3 vLight;
void main() {
  vec3 n = normalize(vN); if (n.y < 0.0) n = -n;
  gl_FragColor = vec4(vLight.x * (0.42 + 0.78 * abs(dot(n, uSunDir))), vLight.y * (0.42 + 0.78 * abs(dot(n, uLowDir))), vLight.z * (0.72 + 0.32 * n.y), 1.0);
}`,
  });
  const bark = new ShaderMaterial({
    name: 'WoodLimbs',
    side: DoubleSide,
    toneMapped: false,
    vertexShader: 'varying float vY; void main() { vY = position.y; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vY; void main() { float s = 1.0 - smoothstep(0.0, 6.0, vY); gl_FragColor = vec4(0.18 + 0.3 * s, 0.2 + 0.3 * s, 0.3 + 0.2 * s, 1.0); }',
  });
  const models = KINDS.map((kind, i) => {
    const balls = heap(kind, 40 + i * 9);
    return { kind, balls, limbs: limbs(kind, balls, 60 + i * 7) };
  });
  const foliage = new Mesh(leaves, crown);
  const wood = new Mesh(models[0].limbs, bark);
  foliage.frustumCulled = wood.frustumCulled = false;
  const scene = new Scene();
  scene.add(foliage, wood);
  own.uBalls.value = Array.from({ length: 24 }, () => new Vector4());

  const paint = (i: number) => {
    const { kind, balls } = models[i];
    const [fw, fh] = kind.frame;
    const camera = new OrthographicCamera(-fw / 2, fw / 2, fh - 0.2, -0.2, 1, 60);
    camera.position.set(0, 0, 30);
    camera.updateMatrixWorld();
    balls.forEach((b, k) => own.uBalls.value[k].copy(b));
    own.uCount.value = balls.length;
    own.uCrown.value.set(kind.crown[0], kind.crown[1], kind.crown[2], kind.balls[3]);
    wood.geometry = models[i].limbs;
    const before = renderer.getRenderTarget();
    const color = renderer.getClearColor(uniforms.uHill.value.clone());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0, 0);
    target.viewport.set((i % COLS) * w, Math.floor(i / COLS) * h, w, h);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(color, alpha);
  };
  await precompile(renderer, [crown, bark], leaves, target);
  for (let i = 0; i < KINDS.length; i++) {
    paint(i);
    await nextFrame();
  }
  return {
    target,
    repaint: () => KINDS.forEach((_, i) => paint(i)),
    dispose() {
      target.dispose();
      leaves.dispose();
      models.forEach((m) => m.limbs.dispose());
      crown.dispose();
      bark.dispose();
    },
  };
}

/** One tree: place in Blender coordinates, kind, height, mirrored, tone. */
type Place = [x: number, y: number, kind: number, high: number, flip: number, tone: number];

/** A belt of trees behind the house and groups down the western slope; neighbours are never of one kind. */
export function grove(count: number): Place[] {
  const random = rng(77);
  const out: Place[] = [];
  // nothing south-west of the terrace: there the valley lies open to the evening
  const groups = [
    [-27, 13, 6], [-37, 9, 5], [-46, 22, 9], [-33, 27, 7], [34, 7, 5], [40, -6, 6],
  ];
  const pick = () => {
    let r = random() * KINDS.reduce((n, k) => n + k.often, 0);
    return Math.max(0, KINDS.findIndex((k) => (r -= k.often) < 0));
  };
  for (let tries = 0; out.length < count && tries < count * 40; tries++) {
    let x: number;
    let y: number;
    if (random() < 0.3) {
      const [gx, gy, r] = groups[Math.floor(random() * groups.length)];
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random()) * r;
      [x, y] = [gx + Math.cos(a) * d, gy + Math.sin(a) * d];
    } else {
      x = -62 + random() * 128;
      y = 21 + 5 * Math.sin(x * 0.11 + 1) + random() ** 1.5 * 34;
    }
    const near = out.filter((p) => (p[0] - x) ** 2 + (p[1] - y) ** 2 < 64);
    if (near.some((p) => (p[0] - x) ** 2 + (p[1] - y) ** 2 < 8)) continue;
    let kind = pick();
    for (let k = 0; k < 4 && near.some((p) => p[2] === kind); k++) kind = pick();
    const [lo, hi] = KINDS[kind].high;
    out.push([x, y, kind, lo + random() * (hi - lo), random() < 0.5 ? -1 : 1, random()]);
    // scrub at the edge hides the feet of the trunks
    if (random() < 0.8) out.push([x + (random() - 0.5) * 5, y - 0.5 - random() * 3, BUSH, 2.4 + random() * 2, random() < 0.5 ? -1 : 1, random()]);
  }
  // closes the wood where the pool would mirror a gap in it
  out.push([-32.5, 12.6, 2, 12.5, 1, 0.3], [-34.8, 11.4, BUSH, 4.6, 1, 0.5], [-31, 11.6, BUSH, 4.2, -1, 0.35]);
  return out;
}

/** The wood itself: one upright picture per tree, turned towards the visitor. */
export function woods(target: WebGLRenderTarget, uniforms: Uniforms, places: Place[]): Mesh {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const at: number[] = [];
  const look: number[] = [];
  places.forEach(([x, y, k, high, flip, tone]) => {
    const { frame, crown, trunk, tone: shade } = KINDS[k];
    const scale = high / (k === BUSH ? 3.6 : 10);
    // everything below the crown is bark; that is what the last number marks
    at.push(x, terrain(x, y) - 0.25 * scale, -y, frame[1] * scale);
    look.push(frame[0] * scale * flip, k, Math.min(1, Math.max(-1, shade * 0.6 + (tone - 0.5) * 0.9)), k === BUSH ? -1 : Math.max(trunk[1], crown[0] - crown[2]) / frame[1]);
  });
  geometry.setAttribute('iAt', new InstancedBufferAttribute(new Float32Array(at), 4));
  geometry.setAttribute('iLook', new InstancedBufferAttribute(new Float32Array(look), 4));
  geometry.instanceCount = at.length / 4;
  const material = new ShaderMaterial({
    name: 'Woods',
    side: DoubleSide,
    alphaToCoverage: true,
    toneMapped: false,
    uniforms: { ...uniforms, tTrees: { value: target.texture }, uAtlas: { value: [COLS, Math.ceil(KINDS.length / COLS), target.width, target.height] } },
    vertexShader: /* glsl */ `
${SKY}
${HAZE}
uniform float uTime, uWind; uniform vec4 uAtlas, uLamps;
attribute vec4 iAt; attribute vec4 iLook;
varying vec2 vUv; varying vec4 vFog; varying vec3 vTone; varying float vUp; varying float vWarm;
void main() {
  vec3 to = cameraPosition - iAt.xyz;
  vec2 f = normalize(to.xz);
  vec3 side = vec3(f.y, 0.0, -f.x);
  float t = position.y;
  vec3 w = iAt.xyz + side * position.x * abs(iLook.x) + vec3(0.0, t * iAt.w, 0.0);
  w += side * sin(uTime * 0.6 + iAt.x * 0.3) * 0.05 * t * t * uWind;
  vec2 cell = vec2(mod(iLook.y, uAtlas.x), floor(iLook.y / uAtlas.x + 0.01));
  vUv = (cell + clamp(vec2(position.x * sign(iLook.x) + 0.5, t), 0.004, 0.996)) / uAtlas.xy;
  vUp = smoothstep(iLook.w - 0.03, iLook.w + 0.07, t);
  vTone = iLook.z < 0.0 ? mix(vec3(0.070, 0.098, 0.037), vec3(0.038, 0.058, 0.034), -iLook.z) : mix(vec3(0.070, 0.098, 0.037), vec3(0.122, 0.142, 0.050), iLook.z);
  vTone *= 0.88 + 0.26 * fract(iAt.x * 7.31);
  /* the lamps of the house reach the side of the tree that faces it */
  vec2 home = vec2(3.0, -3.0) - iAt.xz;
  float gone = max(length(home) - 11.0, 0.0);
  vec2 q = normalize(home);
  float turned = dot(f, q) * 0.6 + position.x * 2.0 * dot(side.xz, q);
  vWarm = (uLamps.x + uLamps.y) * smoothstep(-0.5, 0.9, turned) * exp(-gone / 15.0) * exp(-max(w.y - 4.0, 0.0) / 7.0);
  vFog = vec4(mistColor(w), max(hazeOf(w), mistOf(w)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
${FILM}
uniform sampler2D tTrees; uniform vec3 uSun, uNoon, uLow, uSky; uniform vec4 uAtlas;
varying vec2 vUv; varying vec4 vFog; varying vec3 vTone; varying float vUp; varying float vWarm;
void main() {
  vec4 t = texture2D(tTrees, vUv, -0.6);
  vec3 l = t.rgb / max(t.a, 0.04);
  vec3 tone = mix(vec3(0.095, 0.082, 0.062), vTone, vUp);
  /* leaves let some of the sun through */
  vec3 c = film(tone * (uSun * l.r * vec3(1.45, 1.4, 1.1) + uNoon * l.b * l.b * 1.05 + uLow * l.g * 1.5 + uSky * l.b * 1.05 + vec3(1.0, 0.62, 0.33) * vWarm * (0.2 + 0.8 * l.b) * 0.16));
  /* keep the crowns full when they get small */
  float px = max(fwidth(vUv.x) * uAtlas.z, 1.0);
  float a = clamp(t.a * (1.0 + 0.35 * log2(px)) * 1.25 - 0.06, 0.0, 1.0);
  if (a < 0.05) discard;
  gl_FragColor = vec4(mix(c, vFog.rgb, vFog.a), a);
  #include <colorspace_fragment>
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Woods';
  mesh.frustumCulled = false;
  return mesh;
}
