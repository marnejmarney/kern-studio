/**
 * Surface textures drawn by the graphics card while the scene loads: linen
 * weave, leather grain, plaster, oak and marble. All of them tile, and nothing
 * has to be downloaded. Red and green hold the slope of the surface, blue its
 * brightness and alpha its roughness (each 0.5 = neutral).
 */
import {
  BufferAttribute,
  BufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { precompile } from '../core/precompile';

const NOISE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uTexel;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 37.7)); }
float noise(vec2 p, vec2 period) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, period), b = mod(i + 1.0, period);
  return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(vec2 uv, vec2 period, int octaves) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { if (i >= octaves) break; s += a * noise(uv * period, period); period *= 2.0; a *= 0.5; }
  return s;
}
// Distance to the nearest and second nearest of scattered points.
vec2 cells(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p);
  vec2 d = vec2(8.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    vec2 q = c + hash2(mod(i + c, period)) * 0.9 - f;
    float l = dot(q, q);
    d = l < d.x ? vec2(l, d.x) : vec2(d.x, min(d.y, l));
  }
  return sqrt(d);
}`;

/** Every pattern is a height field plus tone and roughness. */
const PATTERNS = {
  // 48 x 48 threads; the thread on top alternates.
  linen: /* glsl */ `
    vec3 pattern(vec2 uv) {
      float n = 48.0;
      vec2 wobble = vec2(noise(uv * vec2(9.0, 48.0), vec2(9.0, 48.0)), noise(uv * vec2(48.0, 9.0), vec2(48.0, 9.0))) - 0.5;
      vec2 p = uv * n + wobble.yx * 0.42;
      vec2 cell = floor(p), f = fract(p) - 0.5;
      vec2 thick = 0.80 + 0.42 * vec2(hash(vec2(mod(cell.x, n), 3.0)), hash(vec2(mod(cell.y, n), 7.0)));
      float over = mod(cell.x + cell.y, 2.0) < 1.0 ? 1.0 : -1.0;
      vec2 bow = f * 2.0 / thick; // round threads
      bow = sqrt(max(vec2(0.0), 1.0 - bow * bow));
      float warp = bow.x * (0.62 + 0.38 * over * cos(f.y * 3.14159));
      float weft = bow.y * (0.62 - 0.38 * over * cos(f.x * 3.14159));
      float h = max(warp, weft);
      float tone = 0.40 + 0.16 * h + 0.10 * (thick.x + thick.y - 2.0) + 0.05 * (noise(uv * 160.0, vec2(160.0)) - 0.5);
      return vec3(h * 0.0105, tone, 0.5);
    }`,
  leather: /* glsl */ `
    vec3 pattern(vec2 uv) {
      vec2 warp = vec2(noise(uv * 14.0, vec2(14.0)), noise(uv.yx * 14.0 + 5.0, vec2(14.0))) * 0.9;
      vec2 c = cells(uv * 46.0 + warp, 46.0);
      float crease = smoothstep(0.02, 0.34, c.y - c.x);
      float soft = fbm(uv, vec2(5.0), 4);
      return vec3(crease * 0.0042 + soft * 0.012, 0.36 + 0.10 * crease + 0.24 * (soft - 0.5) + 0.08, 0.5 + 0.30 * (soft - 0.45) + 0.08 * (1.0 - crease));
    }`,
  plaster: /* glsl */ `
    vec3 pattern(vec2 uv) {
      vec2 w = vec2(fbm(uv + 0.31, vec2(3.0), 4), fbm(uv + 0.73, vec2(3.0), 4)) * 0.22;
      float a = fbm(uv + w, vec2(4.0, 3.0), 5), b = fbm(uv * 1.0 + w.yx, vec2(9.0, 7.0), 4);
      float trowel = noise(uv * vec2(6.0, 40.0) + w * 14.0, vec2(6.0, 40.0));
      float h = a * 0.030 + b * 0.012 + trowel * 0.0035;
      return vec3(h, 0.5 + 0.85 * (a - 0.47) + 0.30 * (b - 0.47) + 0.05 * (trowel - 0.5), 0.5 + 0.5 * (b - 0.47));
    }`,
  // Grain runs along u.
  oak: /* glsl */ `
    vec3 pattern(vec2 uv) {
      float bend = fbm(uv, vec2(2.0, 3.0), 3);
      float rings = noise(vec2(uv.x * 2.0, uv.y * 15.0 + bend * 6.0), vec2(2.0, 15.0));
      float fibre = noise(uv * vec2(10.0, 170.0), vec2(10.0, 170.0));
      float streak = noise(uv * vec2(3.0, 60.0) + 9.0, vec2(3.0, 60.0));
      float pore = noise(uv * vec2(34.0, 210.0) + bend, vec2(34.0, 210.0));
      pore = smoothstep(0.70, 0.86, pore) * smoothstep(0.35, 0.62, rings);
      float tone = 0.50 + 0.34 * (rings - 0.5) + 0.20 * (streak - 0.5) + 0.12 * (fibre - 0.5) - 0.22 * pore;
      return vec3(-pore * 0.0022 + fibre * 0.0010 + streak * 0.0008, tone, 0.5 + 0.22 * pore + 0.10 * (streak - 0.5));
    }`,
  // Black stone with thin, broken veins. Blue is the vein here.
  marble: /* glsl */ `
    float vein(vec2 uv, vec2 period, float width, float seed) {
      vec2 w = vec2(fbm(uv + seed, vec2(3.0), 5), fbm(uv + seed + 0.41, vec2(3.0), 5)) - 0.47;
      float n = fbm(uv + w * 0.62 + seed * 1.7, period, 4) - 0.47;
      return (1.0 - smoothstep(0.0, width, abs(n))) * smoothstep(0.34, 0.62, noise(uv * 6.0 + seed * 11.0, vec2(6.0)));
    }
    vec3 pattern(vec2 uv) {
      float v = vein(uv, vec2(2.0, 3.0), 0.012, 0.13) + 0.55 * vein(uv, vec2(5.0, 4.0), 0.007, 0.57) + 0.25 * vein(uv, vec2(9.0, 8.0), 0.010, 0.83);
      float cloud = fbm(uv, vec2(5.0), 5);
      return vec3(0.0, clamp(v, 0.0, 1.0), cloud);
    }`,
} as const;

export type PatternName = keyof typeof PATTERNS;

const SIZE: Record<PatternName, number> = { linen: 512, leather: 512, plaster: 512, oak: 1024, marble: 1024 };

export class Patterns {
  readonly targets = {} as Record<PatternName, WebGLRenderTarget>;
  private readonly materials = {} as Record<PatternName, ShaderMaterial>;
  private readonly names: PatternName[];
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new Mesh(new BufferGeometry());

  constructor(names: PatternName[], scale = 1) {
    this.names = names;
    names.forEach((name) => {
      const size = SIZE[name] * scale;
      this.targets[name] = new WebGLRenderTarget(size, size, {
        depthBuffer: false,
        type: UnsignedByteType,
        colorSpace: NoColorSpace,
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        wrapS: RepeatWrapping,
        wrapT: RepeatWrapping,
        anisotropy: 4,
      });
      this.materials[name] = new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { uTexel: { value: [1 / size, 1 / size] } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `${NOISE}${PATTERNS[name]}
          void main() {
            vec3 p = pattern(vUv);
            float x = pattern(vUv + vec2(uTexel.x, 0.0)).x, y = pattern(vUv + vec2(0.0, uTexel.y)).x;
            vec2 slope = vec2(p.x - x, p.x - y) / uTexel * 0.25;
            gl_FragColor = vec4(clamp(slope + 0.5, 0.0, 1.0), clamp(p.yz, 0.0, 1.0));
          }`,
      });
    });
    this.quad.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get(name: PatternName): Texture {
    return this.targets[name].texture;
  }

  /** Gets the shaders ready in the background; without it the first draw() holds up the page. */
  compile(renderer: WebGLRenderer): Promise<void> {
    return precompile(renderer, Object.values(this.materials), this.quad.geometry, this.targets[this.names[0]]);
  }

  /** Draws all patterns. Called again if the browser takes the graphics context away. */
  draw(renderer: WebGLRenderer): void {
    const before = renderer.getRenderTarget();
    this.names.forEach((name) => {
      this.quad.material = this.materials[name];
      renderer.setRenderTarget(this.targets[name]);
      renderer.render(this.scene, this.camera);
    });
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    Object.values(this.targets).forEach((target) => target.dispose());
    Object.values(this.materials).forEach((material) => material.dispose());
    this.quad.geometry.dispose();
  }
}
