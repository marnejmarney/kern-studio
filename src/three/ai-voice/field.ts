import {
  CircleGeometry,
  Color,
  DataTexture,
  DataUtils,
  Float32BufferAttribute,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import { rng, smoothstep } from '../core/util';
import { BANDS, BASE, RATE, REACH, ROWS, VOICE } from './glsl';

/** What was heard around the phone during the last second and a half. */
export class VoiceMap {
  readonly texture: DataTexture;
  readonly head: IUniform<number> = { value: 0 };
  private readonly data = new Uint16Array(BANDS * ROWS * 4);
  private readonly line = new Float32Array(BANDS * 4);
  private next = 0;

  constructor() {
    const t = new DataTexture(this.data, BANDS, ROWS, RGBAFormat, HalfFloatType);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter; // the small versions are the blurred ones for reflections
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    this.texture = t;
  }

  /** Writes every moment up to `time`; `hear` fills one line of BANDS x (assistant, caller, bell, -). */
  advance(time: number, hear: (at: number, line: Float32Array) => void): void {
    const now = time * RATE;
    let row = Math.max(this.next, Math.floor(now) - ROWS + 1);
    if (row <= now) this.texture.needsUpdate = true;
    for (; row <= now; row++) {
      hear(row / RATE, this.line);
      const start = (((row % ROWS) + ROWS) % ROWS) * BANDS * 4;
      for (let i = 0; i < this.line.length; i++) this.data[start + i] = DataUtils.toHalfFloat(this.line[i]);
      this.next = row + 1;
    }
    this.head.value = ((((now % ROWS) + ROWS) % ROWS) + 0.5) / ROWS;
  }

  /** Start over from a moment in the past, so that the picture begins with sound already on its way. */
  rewind(time: number): void {
    this.next = Math.floor(time * RATE);
  }
}

/** Water-like ripples from the pointer, taps and the handset touching down. */
export class Ripples {
  readonly texture: DataTexture;
  static readonly SIZE = (REACH + 0.14) * 2;
  private readonly n = 88;
  private h = new Float32Array(this.n * this.n);
  private v = new Float32Array(this.n * this.n);
  private readonly data = new Uint16Array(this.n * this.n);
  private rest = 0;
  private energy = 0;

  constructor() {
    const t = new DataTexture(this.data, this.n, this.n, RedFormat, HalfFloatType);
    t.minFilter = t.magFilter = LinearFilter;
    t.needsUpdate = true;
    this.texture = t;
  }

  /** Push the surface at a place on the table; `amount` in metres per second. */
  poke(x: number, z: number, amount: number, radius = 0.03): void {
    const { n } = this;
    const cell = Ripples.SIZE / n;
    const cx = (x / Ripples.SIZE + 0.5) * n - 0.5;
    const cy = (z / Ripples.SIZE + 0.5) * n - 0.5;
    const reach = Math.ceil((radius * 2.6) / cell);
    for (let j = Math.max(1, Math.floor(cy - reach)); j <= Math.min(n - 2, cy + reach); j++) {
      for (let i = Math.max(1, Math.floor(cx - reach)); i <= Math.min(n - 2, cx + reach); i++) {
        const d = Math.hypot(i - cx, j - cy) * cell;
        this.v[j * n + i] += amount * Math.exp(-(d * d) / (2 * radius * radius));
      }
    }
    this.energy = 1;
  }

  update(dt: number): void {
    if (this.energy < 1e-4) return;
    this.rest = Math.min(this.rest + dt, 0.05);
    const step = 1 / 90;
    const { n, h, v } = this;
    const cell = Ripples.SIZE / n;
    const k = (0.42 / cell) ** 2;
    let moved = 0;
    for (; this.rest >= step; this.rest -= step) {
      const calm = Math.exp(-2.1 * step);
      for (let j = 1; j < n - 1; j++) {
        for (let i = 1; i < n - 1; i++) {
          const c = j * n + i;
          v[c] = (v[c] + (h[c - 1] + h[c + 1] + h[c - n] + h[c + n] - 4 * h[c]) * k * step) * calm;
        }
      }
      moved = 0;
      for (let c = 0; c < h.length; c++) {
        h[c] = (h[c] + v[c] * step) * 0.996;
        moved = Math.max(moved, Math.abs(h[c]));
      }
      // Nothing comes back from the edge of the table.
      for (let i = 0; i < n; i++) h[i] = h[(n - 1) * n + i] = h[i * n] = h[i * n + n - 1] = 0;
      this.energy = moved * 60 + 1e-5;
    }
    for (let c = 0; c < h.length; c++) this.data[c] = DataUtils.toHalfFloat(h[c]);
    this.texture.needsUpdate = true;
  }
}

/** Point on the outline that runs around the phone at a constant distance. */
function around(distance: number, s: number): [number, number] {
  const r = BASE.r + distance;
  const quarter = (Math.PI / 2) * r;
  const sides = [2 * BASE.x, quarter, 2 * BASE.z, quarter, 2 * BASE.x, quarter, 2 * BASE.z, quarter];
  let i = 0;
  while (s > sides[i] && i < 7) s -= sides[i++];
  const corner = (cx: number, cz: number, from: number): [number, number] => [cx + Math.cos(from + s / r) * r, cz + Math.sin(from + s / r) * r + BASE.cz];
  // Starts at the back left and walks along the back, the right side, the front and the left side.
  switch (i) {
    case 0: return [-BASE.x + s, -BASE.z - r + BASE.cz];
    case 1: return corner(BASE.x, -BASE.z, -Math.PI / 2);
    case 2: return [BASE.x + r, -BASE.z + s + BASE.cz];
    case 3: return corner(BASE.x, BASE.z, 0);
    case 4: return [BASE.x - s, BASE.z + r + BASE.cz];
    case 5: return corner(-BASE.x, BASE.z, Math.PI / 2);
    case 6: return [-BASE.x - r, BASE.z - s + BASE.cz];
    default: return corner(-BASE.x, -BASE.z, Math.PI);
  }
}

/** Rows of pins that follow the footprint of the phone, nearest to the camera first. */
function layout(spacing: number, camera: Vector2, reach: number): Float32Array {
  const pins: [number, number, number, number][] = [];
  const random = rng(4);
  for (let k = 0, d = 0.0095; d < reach; k++, d += spacing) {
    const length = 4 * (BASE.x + BASE.z) + 2 * Math.PI * (BASE.r + d);
    const count = Math.round(length / (spacing * 1.03));
    const shift = (k * 0.618034) % 1;
    for (let i = 0; i < count; i++) {
      let [x, z] = around(d, ((i + shift) / count) * length);
      // Far away a strict pattern would flicker, so it loosens a little there.
      const loose = 0.4 * spacing * smoothstep(0.12, 0.4, -(x * camera.x + z * camera.y));
      x += (random() - 0.5) * loose;
      z += (random() - 0.5) * loose;
      const turn = Math.atan2(z - BASE.cz, x) / (Math.PI * 2);
      pins.push([x, z, d, turn < 0 ? turn + 1 : turn]);
    }
  }
  pins.sort((a, b) => b[0] * camera.x + b[1] * camera.y - (a[0] * camera.x + a[1] * camera.y));
  return new Float32Array(pins.flat());
}

const PIN_VERT = /* glsl */ `
attribute vec4 aPin; // x, z, distance from the phone, direction 0..1
${VOICE}
uniform sampler2D tRipples;
uniform float uTime, uRadius, uPixel, uCalm;
uniform vec3 uPointer; // x, z, strength
uniform vec2 uAhead; // direction the camera looks in, on the table
uniform vec3 uGold, uCool, uBell, uMetal;
varying vec3 vLit; varying vec3 vGlow; varying float vSide; varying float vDown; varying float vCap; varying float vFade;

float gauss(float x) { return exp(-x * x); } // pow() of a negative number is not a number on Apple devices

float rise(vec3 v, vec2 p, float d) {
  float calm = sin(d * 42.0 - uTime * 1.15) * 0.55 + sin(p.x * 23.0 + p.y * 9.0 + uTime * 0.62) * sin(p.y * 19.0 - uTime * 0.48) * 0.6;
  float h = 0.0085 + calm * 0.0026 * uCalm;
  h += v.x * 0.052 + v.y * 0.036 + v.z * 0.018;
  h += texture2D(tRipples, p * ${(1 / Ripples.SIZE).toFixed(5)} + 0.5).r;
  vec2 q = p - uPointer.xy;
  h += uPointer.z * exp(-dot(q, q) * 520.0);
  return max(h, 0.0012);
}

void main() {
  vec2 p = aPin.xy;
  float d = aPin.z;
  vec3 v = heard(d, aPin.w, 0.0);
  float h = rise(v, p, d);
  // The slope of the relief away from the phone
  vec2 from = normalize(p - vec2(clamp(p.x, ${-BASE.x}, ${BASE.x}), clamp(p.y, ${(BASE.cz - BASE.z).toFixed(4)}, ${(BASE.cz + BASE.z).toFixed(4)})));
  float slope = (rise(heard(d + 0.008, aPin.w, 0.0), p + from * 0.008, d + 0.008) - h) / 0.008;
  vec3 normal = normalize(vec3(-slope * from.x, 0.9, -slope * from.y));

  vec3 top = vec3(p.x, h, p.y);
  vec3 toEye = cameraPosition - top;
  float far = length(toEye);
  toEye /= far;
  vec2 facing = normalize(toEye.xz);
  vec2 side = vec2(facing.y, -facing.x);
  // Never thinner than a pixel; thinner pins get darker instead, so that nothing flickers.
  float least = uPixel * far * 0.62;
  float r = max(uRadius, least);
  float cover = uRadius / r;

  vec3 at = top;
  vCap = step(1.5, position.y);
  vSide = position.x;
  vDown = 0.0;
  at.xz += side * position.x * r + facing * position.z * r;
  if (position.y < 0.5) { at.y = 0.0; vDown = h; }

  // A long soft light far behind the phone, seen in the polished tips
  vec3 mirror = reflect(-toEye, normal);
  float across = dot(mirror.xz, vec2(-uAhead.y, uAhead.x));
  float along = dot(mirror.xz, uAhead);
  float up = atan(mirror.y, along);
  float strip = gauss((up - 0.42) / 0.17) * gauss(across / 0.3);
  float sky = 0.5 + 0.5 * normal.y;
  // The phone stands in that light
  vec2 rel = vec2(dot(p, vec2(-uAhead.y, uAhead.x)), dot(p, uAhead));
  float shade = 1.0 - 0.82 * (1.0 - smoothstep(0.05, 0.12, abs(rel.x))) * (1.0 - smoothstep(-0.06, 0.02, rel.y)) * smoothstep(-0.34, -0.06, rel.y);
  float open = smoothstep(-0.012, 0.05, d);
  vFade = 1.0 - smoothstep(${(REACH * 0.5).toFixed(3)}, ${(REACH * 0.98).toFixed(3)}, d);
  vLit = uMetal * (0.012 * sky + strip * shade * 0.4) * mix(0.3, 1.0, open) * cover;
  // Quiet sound is a deep ember, loud sound almost white
  vec2 loud = pow(clamp(v.xy, 0.0, 1.0), vec2(1.45));
  vGlow = (mix(uGold * vec3(1.0, 0.8, 0.6), uGold, loud.x) * loud.x * 2.6 + uCool * loud.y * 2.0 + uBell * v.z * v.z) * cover;

  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;

const PIN_FRAG = /* glsl */ `
uniform vec3 uBlack;
varying vec3 vLit; varying vec3 vGlow; varying float vSide; varying float vDown; varying float vCap; varying float vFade;
void main() {
  float round = sqrt(max(0.0, 1.0 - vSide * vSide));
  float edge = smoothstep(0.3, 0.95, abs(vSide));
  vec3 shaft = vLit * (0.1 + 0.3 * edge) * exp(-vDown * 60.0);
  shaft += vGlow * ((0.3 + 0.7 * round) * exp(-vDown * 210.0) + (0.05 + 0.09 * edge) * exp(-vDown * 45.0));
  vec3 c = mix(shaft, vLit + vGlow, vCap);
  gl_FragColor = vec4(uBlack + c * vFade, 1.0);
  #ifdef DIRECT
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}`;

const FLOOR_VERT = /* glsl */ `
varying vec3 vP;
void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;

const FLOOR_FRAG = /* glsl */ `
${VOICE}
uniform vec3 uBlack, uGold, uCool, uMetal;
uniform vec2 uAhead;
uniform float uLift;
varying vec3 vP;
float gauss(float x) { return exp(-x * x); } // pow() of a negative number is not a number on Apple devices
void main() {
  vec2 p = vP.xz;
  float d = away(p);
  float turn = atan(p.y - ${BASE.cz}, p.x) * 0.15915494;
  vec3 v = heard(d, turn, 1.5);
  float fade = 1.0 - smoothstep(${(REACH * 0.35).toFixed(3)}, ${(REACH * 0.9).toFixed(3)}, d);
  float contact = smoothstep(-0.004, 0.03, d);
  vec3 toEye = normalize(cameraPosition - vP);
  float up = atan(toEye.y, dot(-toEye.xz, uAhead));
  vec3 c = uMetal * 0.018 * gauss((up - 0.36) / 0.2);
  c += (uGold * v.x * 0.055 + uCool * v.y * 0.04);
  gl_FragColor = vec4(uBlack * mix(0.25, 1.0, contact) + c * fade * mix(0.1, 1.0, contact), 1.0);
  #ifdef DIRECT
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}`;

export interface FieldOptions {
  /** Distance between pins in metres. */
  spacing: number;
  radius: number;
  reach?: number;
  /** Where the camera usually stands, as a direction on the table. */
  camera: Vector2;
  /** true when the scene is drawn straight to the canvas. */
  direct: boolean;
  black: Color;
}

export class Field {
  readonly pins: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly floor: Mesh<CircleGeometry, ShaderMaterial>;
  readonly uniforms: Record<string, IUniform>;
  readonly count: number;

  constructor(voice: VoiceMap, ripples: Ripples, options: FieldOptions) {
    this.uniforms = {
      tVoice: { value: voice.texture },
      uHead: voice.head,
      tRipples: { value: ripples.texture },
      uTime: { value: 0 },
      uCalm: { value: 1 },
      uRadius: { value: options.radius },
      uPixel: { value: 0.001 },
      uPointer: { value: new Vector3(0, 0, 0) },
      uAhead: { value: options.camera.clone().negate().normalize() },
      uLift: { value: 1 },
      uGold: { value: new Color('#ffc684').multiplyScalar(0.9) },
      uCool: { value: new Color('#e4eaf6').multiplyScalar(0.8) },
      uBell: { value: new Color('#fff0d8').multiplyScalar(0.5) },
      uMetal: { value: new Color('#f1dfd0') },
      uBlack: { value: options.black },
    };

    const geometry = new InstancedBufferGeometry();
    // The shaft is a strip that faces the camera, the tip a small flat disc.
    const corners = 6;
    const position = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0];
    for (let i = 0; i < corners; i++) {
      const a = (i / corners) * Math.PI * 2;
      position.push(Math.cos(a), 2, Math.sin(a));
    }
    const index = [0, 1, 2, 0, 2, 3];
    for (let i = 1; i < corners - 1; i++) index.push(4, 4 + i, 5 + i);
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    const pins = layout(options.spacing, options.camera, options.reach ?? REACH * 0.99);
    geometry.setAttribute('aPin', new InstancedBufferAttribute(pins, 4));
    this.count = geometry.instanceCount = pins.length / 4;

    const defines: Record<string, string> = options.direct ? { DIRECT: '' } : {};
    this.pins = new Mesh(geometry, new ShaderMaterial({ vertexShader: PIN_VERT, fragmentShader: PIN_FRAG, uniforms: this.uniforms, defines, side: 2, toneMapped: options.direct }));
    this.pins.frustumCulled = false;
    this.floor = new Mesh(
      new CircleGeometry(REACH + 0.1, 48),
      new ShaderMaterial({ vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG, uniforms: this.uniforms, defines, toneMapped: options.direct }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.renderOrder = 2; // behind everything else, so draw it last
  }

  dispose(): void {
    [this.pins, this.floor].forEach((mesh) => {
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
  }
}
