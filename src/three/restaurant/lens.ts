/**
 * The camera lens: like core/film.ts, plus depth of field. Materials write how
 * far out of focus they are into the alpha channel of the HDR image (0 sharp
 * .. 1 full blur); the blur runs at half resolution and is mixed in at the end.
 */
import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type IUniform,
  type WebGLRenderer,
} from 'three';
import { precompile } from '../core/precompile';
import { GRADE } from './materials';

export interface LensOptions {
  samples: number;
  /** Samples of the blur disc; 0 switches depth of field off. */
  taps: number;
  levels: number;
  bloom: number;
  threshold: number;
  vignette: number;
  grain: number;
  exposure: number;
}

const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const HALF = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel;
void main() {
  vec4 a = texture2D(tMap, vUv + uTexel * vec2(-0.5, -0.5)), b = texture2D(tMap, vUv + uTexel * vec2(0.5, -0.5));
  vec4 c = texture2D(tMap, vUv + uTexel * vec2(-0.5, 0.5)), d = texture2D(tMap, vUv + uTexel * vec2(0.5, 0.5));
  // Blurred pixels count more, so that sharp edges do not smear into the background.
  vec4 w = vec4(a.a, b.a, c.a, d.a) + 0.02;
  float s = dot(w, vec4(1.0));
  gl_FragColor = max(vec4((a.rgb * w.x + b.rgb * w.y + c.rgb * w.z + d.rgb * w.w) / s, max(max(a.a, b.a), max(c.a, d.a))), vec4(0.0));
}`;

const BLUR = (taps: number) => /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uRadius;
void main() {
  vec4 own = texture2D(tMap, vUv);
  vec3 sum = own.rgb;
  float total = 1.0;
  float size = uRadius * max(own.a, 0.10);
  for (int i = 1; i <= ${taps}; i++) {
    float r = sqrt((float(i) - 0.25) / ${taps.toFixed(1)});
    float a = float(i) * 2.399963;
    vec4 s = texture2D(tMap, vUv + vec2(cos(a), sin(a)) * r * size * uTexel);
    float w = clamp(s.a * uRadius - r * size + 1.0, 0.0, 1.0);
    // Bright points keep their light and become discs.
    w *= 1.0 + 0.35 * min(max(s.r, s.g), 6.0);
    sum += s.rgb * w;
    total += w;
  }
  gl_FragColor = vec4(sum / total, own.a);
}`;

const BRIGHT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
vec3 pick(vec2 uv) {
  vec3 c = min(max(texture2D(tMap, uv).rgb, vec3(0.0)), vec3(24.0)); // max() first: it also stops a broken pixel (NaN)
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b)), knee = uThreshold * 0.6;
    float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
    c *= max(soft * soft / (4.0 * knee + 1e-4), l - uThreshold) / max(l, 1e-4);
    c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.05;
  }
  return c;
}
void main() {
  vec3 c = pick(vUv) * 4.0;
  c += pick(vUv + uTexel * vec2(-1.0, -1.0)) + pick(vUv + uTexel * vec2(1.0, -1.0));
  c += pick(vUv + uTexel * vec2(-1.0, 1.0)) + pick(vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform sampler2D tBase; uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 0.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  c += (texture2D(tMap, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.5, -0.5)).rgb) * 2.0;
  c += (texture2D(tMap, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tMap, vUv + uTexel * vec2(0.5, 0.5)).rgb) * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tBase, vUv).rgb, 1.0);
}`;

const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tBlur; uniform sampler2D tBloom;
uniform float uBloom; uniform float uVignette; uniform float uGrain; uniform float uSeed; uniform float uExposure; uniform float uSoft;
uniform vec2 uAspect;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
${GRADE}
void main() {
  vec4 s = max(texture2D(tScene, vUv), vec4(0.0));
  vec3 c = s.rgb;
  #ifdef DOF
  c = mix(c, texture2D(tBlur, vUv).rgb, smoothstep(0.04, 0.22, s.a * uSoft));
  #endif
  c += texture2D(tBloom, vUv).rgb * uBloom * vec3(1.0, 0.93, 0.86);
  float d = length((vUv - 0.5) * uAspect);
  c *= 1.0 - uVignette * smoothstep(0.30, 1.05, d);
  c = grade(c * uExposure);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float n = hash(gl_FragCoord.xy + uSeed) + hash(gl_FragCoord.xy + uSeed + 17.0) - 1.0;
  gl_FragColor = vec4(c + n * uGrain * (1.0 - l * 0.5), 1.0);
}`;

export class Lens {
  readonly options: LensOptions;
  /** Blur of the far distance in pixels of a 900 px high picture. */
  blur = 11;
  private readonly target: WebGLRenderTarget;
  private readonly half: WebGLRenderTarget;
  private readonly soft: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly ups: WebGLRenderTarget[] = [];
  private readonly passes: Record<'half' | 'blur' | 'bright' | 'up' | 'final', ShaderMaterial>;
  private readonly quad: Mesh;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private frame = 0;
  private height = 900;

  constructor(
    private readonly renderer: WebGLRenderer,
    options: Partial<LensOptions> = {},
  ) {
    this.options = { samples: 4, taps: 20, levels: 5, bloom: 0.5, threshold: 1.6, vignette: 0.34, grain: 0.02, exposure: 1, ...options };
    const { samples, taps, levels } = this.options;
    const rt = { type: HalfFloatType, depthBuffer: false } as const;
    this.target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples, resolveDepthBuffer: false });
    this.half = new WebGLRenderTarget(4, 4, rt);
    this.soft = new WebGLRenderTarget(4, 4, rt);
    for (let i = 0; i < levels; i++) {
      this.mips.push(new WebGLRenderTarget(4, 4, rt));
      if (i < levels - 1) this.ups.push(new WebGLRenderTarget(4, 4, rt));
    }
    const pass = (fragmentShader: string, uniforms: Record<string, unknown>, defines: Record<string, unknown> = {}) =>
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms: Object.fromEntries(Object.entries({ uTexel: new Vector2(), ...uniforms }).map(([key, value]): [string, IUniform] => [key, { value }])),
        defines,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
    this.passes = {
      half: pass(HALF, { tMap: null }),
      blur: pass(BLUR(Math.max(1, taps)), { tMap: null, uRadius: 4 }),
      bright: pass(BRIGHT, { tMap: null, uThreshold: 0 }),
      up: pass(UP, { tMap: null, tBase: null }),
      final: pass(
        FINAL,
        { tScene: null, tBlur: null, tBloom: null, uBloom: 0, uVignette: 0, uGrain: 0, uSeed: 0, uExposure: 1, uSoft: 1, uAspect: new Vector2(1, 1) },
        taps ? { DOF: 1 } : {},
      ),
    };
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(geometry, this.passes.final);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get output(): WebGLRenderTarget {
    return this.target;
  }

  /** Compiles all passes in the background; nobody has to wait for it, but the first frame is quicker. */
  warm(): void {
    const { half, blur, bright, up, final } = this.passes;
    void precompile(this.renderer, this.options.taps ? [half, blur, bright, up] : [half, bright, up], this.quad.geometry, this.half);
    void precompile(this.renderer, [final], this.quad.geometry);
  }

  resize(width: number, height: number, dpr: number): void {
    let w = Math.max(2, Math.round(width * dpr));
    let h = Math.max(2, Math.round(height * dpr));
    this.height = h;
    this.target.setSize(w, h);
    const long = Math.max(w, h);
    this.passes.final.uniforms.uAspect.value.set((w / long) * 1.42, (h / long) * 1.42);
    w = Math.max(2, Math.round(w / 2));
    h = Math.max(2, Math.round(h / 2));
    this.half.setSize(w, h);
    this.soft.setSize(w, h);
    this.mips.forEach((mip, i) => {
      w = Math.max(2, Math.round(w / 2));
      h = Math.max(2, Math.round(h / 2));
      mip.setSize(w, h);
      this.ups[i]?.setSize(w, h);
    });
  }

  render(scene: Scene, camera: Camera): void {
    const { renderer, options, passes } = this;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);

    this.draw(passes.half, this.target, this.half);
    if (options.taps) {
      // Pixels of the half-size image.
      passes.blur.uniforms.uRadius.value = (this.blur * this.height) / 900 / 2 / 2;
      this.draw(passes.blur, this.half, this.soft);
      passes.final.uniforms.tBlur.value = this.soft.texture;
      passes.final.uniforms.uSoft.value = (this.blur * this.height) / 900 / 6;
    }
    let source = this.half;
    this.mips.forEach((mip, i) => {
      passes.bright.uniforms.uThreshold.value = i === 0 ? options.threshold / options.exposure : 0;
      this.draw(passes.bright, source, mip);
      source = mip;
    });
    for (let i = this.mips.length - 2; i >= 0; i--) {
      passes.up.uniforms.tBase.value = this.mips[i].texture;
      this.draw(passes.up, source, this.ups[i]);
      source = this.ups[i];
    }

    const u = passes.final.uniforms;
    u.tScene.value = this.target.texture;
    u.tBloom.value = source.texture;
    u.uBloom.value = options.bloom / this.mips.length;
    u.uVignette.value = options.vignette;
    u.uGrain.value = options.grain;
    u.uExposure.value = options.exposure;
    u.uSeed.value = (this.frame++ % 64) * 7.13;
    this.draw(passes.final, null, null);
  }

  private draw(material: ShaderMaterial, source: WebGLRenderTarget | null, target: WebGLRenderTarget | null): void {
    if (source) {
      material.uniforms.tMap.value = source.texture;
      material.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
    }
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    [this.target, this.half, this.soft, ...this.mips, ...this.ups].forEach((t) => t.dispose());
    Object.values(this.passes).forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
