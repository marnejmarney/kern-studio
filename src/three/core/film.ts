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
  type WebGLRenderer,
} from 'three';
import { precompile } from './precompile';

/**
 * One cheap "film" pass shared by all scenes: the scene is drawn in HDR with
 * MSAA, bright areas bloom through a small blur pyramid, then tone mapping,
 * vignette and a little grain (which also hides banding in dark gradients).
 * Tone mapping and exposure come from the renderer, as without this pass.
 * On `low` quality skip it and call renderer.render() directly.
 */
export interface FilmOptions {
  /** Bloom strength, 0..1. */
  bloom?: number;
  /** Scene-linear luminance where bloom starts. */
  threshold?: number;
  /** Number of blur levels; more is wider. */
  levels?: number;
  /** Darkening of the corners, 0..1. */
  vignette?: number;
  /** Grain amount in display units; 0.02 is subtle. */
  grain?: number;
  saturation?: number;
  /** MSAA samples of the HDR target. */
  samples?: number;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
vec3 pick(vec2 uv) {
  vec3 c = min(max(vec3(0.0), texture2D(tMap, uv).rgb), vec3(64.0)); // the zero first: it also catches a broken pixel (NaN)
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    float knee = uThreshold * 0.5;
    float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    c *= max(soft, l - uThreshold) / max(l, 1e-4);
    c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.08; // tame fireflies
  }
  return c;
}
void main() {
  vec3 c = pick(vUv) * 4.0;
  c += pick(vUv + uTexel * vec2(-1.0, -1.0));
  c += pick(vUv + uTexel * vec2( 1.0, -1.0));
  c += pick(vUv + uTexel * vec2(-1.0,  1.0));
  c += pick(vUv + uTexel * vec2( 1.0,  1.0));
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap; uniform sampler2D tBase; uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, 0.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(1.0, 0.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(0.0, -1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel * vec2(-0.5, -0.5)).rgb * 2.0;
  c += texture2D(tMap, vUv + uTexel * vec2(0.5, -0.5)).rgb * 2.0;
  c += texture2D(tMap, vUv + uTexel * vec2(-0.5, 0.5)).rgb * 2.0;
  c += texture2D(tMap, vUv + uTexel * vec2(0.5, 0.5)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tBase, vUv).rgb, 1.0);
}`;

const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform float uBloom; uniform float uVignette; uniform float uGrain; uniform float uSaturation; uniform float uSeed;
uniform vec2 uAspect;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 c = max(vec3(0.0), texture2D(tScene, vUv).rgb) + texture2D(tBloom, vUv).rgb * uBloom;
  float d = length((vUv - 0.5) * uAspect);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, d);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float l = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor.rgb = mix(vec3(l), gl_FragColor.rgb, uSaturation);
  float n = hash(gl_FragCoord.xy + uSeed) + hash(gl_FragCoord.xy + uSeed + 17.0) - 1.0;
  gl_FragColor.rgb += n * uGrain * (1.0 - l * 0.55);
}`;

export class Film {
  readonly options: Required<FilmOptions>;
  private readonly target: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[] = [];
  private readonly ups: WebGLRenderTarget[] = [];
  private readonly down: ShaderMaterial;
  private readonly up: ShaderMaterial;
  private readonly final: ShaderMaterial;
  private readonly quad: Mesh;
  private readonly quadScene = new Scene();
  private readonly quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private frame = 0;
  private warm = false;

  constructor(
    private readonly renderer: WebGLRenderer,
    options: FilmOptions = {},
  ) {
    this.options = {
      bloom: 0.35,
      threshold: 1,
      levels: 5,
      vignette: 0.35,
      grain: 0.022,
      saturation: 1,
      samples: 4,
      ...options,
    };
    const rt = { type: HalfFloatType, depthBuffer: false } as const;
    this.target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: this.options.samples, resolveDepthBuffer: false });
    for (let i = 0; i < this.options.levels; i++) {
      this.mips.push(new WebGLRenderTarget(4, 4, rt));
      if (i < this.options.levels - 1) this.ups.push(new WebGLRenderTarget(4, 4, rt));
    }
    const pass = (fragmentShader: string, uniforms: Record<string, unknown>, toneMapped = false) =>
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
        depthTest: false,
        depthWrite: false,
        toneMapped,
      });
    this.down = pass(DOWN, { tMap: null, uTexel: new Vector2(), uThreshold: 0 });
    this.up = pass(UP, { tMap: null, tBase: null, uTexel: new Vector2() });
    this.final = pass(
      FINAL,
      { tScene: this.target.texture, tBloom: null, uBloom: 0, uVignette: 0, uGrain: 0, uSaturation: 1, uSeed: 0, uAspect: new Vector2(1, 1) },
      true,
    );
    // One triangle that covers the screen.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(geometry, this.final);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** The HDR target, e.g. for renderer.compileAsync(scene, camera). */
  get output(): WebGLRenderTarget {
    return this.target;
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.warm) {
      // By the time the scene itself is ready these are too, and the first frame does not wait for them.
      this.warm = true;
      void precompile(this.renderer, [this.down, this.up], this.quad.geometry, this.target);
      void precompile(this.renderer, [this.final], this.quad.geometry);
    }
    let w = Math.max(2, Math.round(width * dpr));
    let h = Math.max(2, Math.round(height * dpr));
    this.target.setSize(w, h);
    const long = Math.max(w, h);
    this.final.uniforms.uAspect.value.set((w / long) * 1.42, (h / long) * 1.42);
    this.mips.forEach((mip, i) => {
      w = Math.max(2, Math.round(w / 2));
      h = Math.max(2, Math.round(h / 2));
      mip.setSize(w, h);
      this.ups[i]?.setSize(w, h);
    });
  }

  render(scene: Scene, camera: Camera): void {
    const { renderer, options } = this;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);

    if (options.bloom > 0) {
      let source = this.target;
      this.mips.forEach((mip, i) => {
        this.down.uniforms.tMap.value = source.texture;
        this.down.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
        this.down.uniforms.uThreshold.value = i === 0 ? options.threshold : 0;
        this.draw(this.down, mip);
        source = mip;
      });
      for (let i = this.mips.length - 2; i >= 0; i--) {
        this.up.uniforms.tMap.value = source.texture;
        this.up.uniforms.tBase.value = this.mips[i].texture;
        this.up.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
        this.draw(this.up, this.ups[i]);
        source = this.ups[i];
      }
      this.final.uniforms.tBloom.value = source.texture;
    }

    const u = this.final.uniforms;
    u.uBloom.value = options.bloom / this.mips.length;
    u.uVignette.value = options.vignette;
    u.uGrain.value = options.grain;
    u.uSaturation.value = options.saturation;
    u.uSeed.value = (this.frame++ % 64) * 7.13;
    this.draw(this.final, null);
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  dispose(): void {
    [this.target, ...this.mips, ...this.ups].forEach((t) => t.dispose());
    [this.down, this.up, this.final].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
