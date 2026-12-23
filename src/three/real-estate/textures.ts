import {
  BufferAttribute,
  BufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  RedFormat,
  RepeatWrapping,
  ClampToEdgeWrapping,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { precompile } from '../core/precompile';
import { nextFrame } from '../core/util';
import { NOISE } from './glsl';

/** Runs full-screen shader passes into textures. */
export class Painter {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mesh: Mesh;

  constructor(private readonly renderer: WebGLRenderer) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new Mesh(geometry);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  material(fragmentShader: string, uniforms: Record<string, unknown> = {}): ShaderMaterial {
    return new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv;\n${fragmentShader}`,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
  }

  /** Compiles side by side in the background; drawing before that would make the page wait. */
  ready(materials: ShaderMaterial[], target: WebGLRenderTarget): Promise<void> {
    return precompile(this.renderer, materials, this.mesh.geometry, target);
  }

  upload(texture: Texture): void {
    this.renderer.initTexture(texture);
  }

  draw(target: WebGLRenderTarget, material: ShaderMaterial): void {
    const before = this.renderer.getRenderTarget();
    this.mesh.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

const tile = (width: number, height: number, anisotropy: number) =>
  new WebGLRenderTarget(width, height, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    anisotropy,
    colorSpace: NoColorSpace,
  });

/** height() gives the surface; rg = normal, b = tone, a = height. */
const relief = (body: string) => /* glsl */ `
uniform vec2 uSize; uniform float uBump;
${NOISE}
${body}
void main() {
  vec2 e = 1.0 / uSize;
  float h = height(vUv);
  vec2 n = vec2(height(vUv - vec2(e.x, 0.0)) - height(vUv + vec2(e.x, 0.0)), height(vUv - vec2(0.0, e.y)) - height(vUv + vec2(0.0, e.y))) * uBump;
  gl_FragColor = vec4(clamp(n * 0.5 + 0.5, 0.0, 1.0), tone(vUv, h), h);
}`;

/* 1.6 x 1.6 m of vein-cut travertine: long pale layers, rows of small open pores */
const STONE = relief(/* glsl */ `
float warp(vec2 u) { return (fbmT(u * vec2(3.0, 4.0), vec2(3.0, 4.0)) - 0.5) * 0.09; }
float layers(vec2 u) { float y = u.y + warp(u); return fbmT(vec2(u.x * 2.0, y * 22.0), vec2(2.0, 22.0)); }
float pores(vec2 u) {
  float y = u.y + warp(u);
  float rows = smoothstep(0.5, 0.72, fbmT(vec2(u.x * 3.0, y * 34.0) + 5.0, vec2(3.0, 34.0)));
  float dots = noiseT(vec2(u.x * 52.0, y * 190.0), vec2(52.0, 190.0)) * 0.65 + noiseT(vec2(u.x * 130.0, y * 330.0), vec2(130.0, 330.0)) * 0.35;
  return smoothstep(0.6, 0.76, dots) * rows;
}
float height(vec2 u) { return clamp(0.72 + (layers(u) - 0.5) * 0.3 + (noiseT(u * 400.0, vec2(400.0)) - 0.5) * 0.05 - pores(u) * 0.6, 0.0, 1.0); }
float tone(vec2 u, float h) {
  float a = layers(u), b = fbmT(u * vec2(2.0, 5.0) + 9.0, vec2(2.0, 5.0));
  return clamp(0.5 + (a - 0.5) * 1.25 + (b - 0.5) * 0.5, 0.0, 1.0);
}`);

/* 0.6 m across, 2.4 m along the grain */
const WOOD = relief(/* glsl */ `
float bend(vec2 u) { return (fbmT(u * vec2(3.0, 2.0), vec2(3.0, 2.0)) - 0.5) * 0.12; }
float rings(vec2 u) { return fbmT(vec2((u.x + bend(u)) * 26.0, u.y * 2.0), vec2(26.0, 2.0)); }
float fibre(vec2 u) { return noiseT(vec2((u.x + bend(u)) * 210.0, u.y * 9.0), vec2(210.0, 9.0)) * 0.6 + noiseT(vec2(u.x * 420.0, u.y * 22.0), vec2(420.0, 22.0)) * 0.4; }
float height(vec2 u) { return clamp(0.5 + (rings(u) - 0.5) * 0.35 - smoothstep(0.62, 0.85, fibre(u)) * 0.45, 0.0, 1.0); }
float tone(vec2 u, float h) { return clamp(0.5 + (rings(u) - 0.5) * 1.5 - smoothstep(0.55, 0.85, fibre(u)) * 0.22, 0.0, 1.0); }`);

/* 1 x 1 m of fine plaster, concrete, cloth: broad clouds in tone, fine grain in height */
const FINE = relief(/* glsl */ `
float clouds(vec2 u) { return fbmT(u * 4.0, vec2(4.0)); }
float height(vec2 u) {
  float pit = smoothstep(0.86, 0.95, noiseT(u * 70.0, vec2(70.0))) * step(0.62, noiseT(u * 17.0 + 3.0, vec2(17.0)));
  return clamp(0.6 + (fbmT(u * 40.0, vec2(40.0)) - 0.5) * 0.5 - pit * 0.5, 0.0, 1.0);
}
float tone(vec2 u, float h) { return clamp(0.5 + (clouds(u) - 0.5) * 1.6 + (h - 0.6) * 0.35, 0.0, 1.0); }`);

/* 0.9 x 0.9 m of lawn seen from above: thousands of short strokes */
const LAWN = relief(/* glsl */ `
vec2 blades(vec2 u) {
  float top = 0.0, shade = 0.3;
  for (int layer = 0; layer < 4; layer++) {
    vec2 per = vec2(34.0 + float(layer) * 9.0);
    vec2 p = u * per; vec2 i = floor(p);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(x, y); vec2 k = mod(c, per) + float(layer) * 71.0;
      vec2 r = hash22(k); float a = hash2(k + 4.7) * 6.2832;
      vec2 d = p - c - r; vec2 dir = vec2(cos(a), sin(a));
      float along = clamp(dot(d, dir), -0.75, 0.75);
      float w = length(d - dir * along);
      float h = (0.25 + 0.7 * hash2(k + 9.1)) * (0.7 + 0.4 * along);
      if (w < 0.13 && h > top) { top = h; shade = 0.25 + 0.75 * hash2(k + 2.2) * (0.6 + 0.4 * h); }
    }
  }
  return vec2(top, shade);
}
float height(vec2 u) { return blades(u).x; }
float tone(vec2 u, float h) { return clamp(blades(u).y * (0.35 + 0.75 * h), 0.0, 1.0); }`);

/* 0.72 x 0.72 m of rolled gravel, 10 to 20 mm */
const GRAVEL = relief(/* glsl */ `
vec2 stones(vec2 u) {
  float top = 0.06, shade = 0.2;
  for (int layer = 0; layer < 3; layer++) {
    vec2 per = vec2(36.0 + float(layer) * 7.0);
    vec2 p = u * per; vec2 i = floor(p);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(x, y); vec2 k = mod(c, per) + float(layer) * 53.0;
      float a = hash2(k + 4.7) * 6.2832;
      vec2 d = p - c - hash22(k);
      d = vec2(d.x * cos(a) + d.y * sin(a), (d.y * cos(a) - d.x * sin(a)) * 1.45);
      float r = 0.36 + 0.34 * hash2(k + 9.1);
      float h = 1.0 - dot(d, d) / (r * r);
      if (h <= 0.0) continue;
      h = sqrt(h) * r * 0.9 + 0.16 * float(layer) + 0.12 * hash2(k + 6.0);
      if (h > top) { top = h; shade = hash2(k + 2.2); }
    }
  }
  return vec2(clamp(top, 0.0, 1.0), shade);
}
float height(vec2 u) { return stones(u).x; }
float tone(vec2 u, float h) { return stones(u).y; }`);

/* 4 x 4 m of quiet water; only the normal is used */
const RIPPLE = relief(/* glsl */ `
float height(vec2 u) {
  float h = 0.0;
  for (int i = 0; i < 26; i++) {
    vec2 r = hash22(vec2(float(i) * 3.7, 1.3));
    float size = 1.5 + 11.0 * r.x * r.x + float(i) * 0.22;
    vec2 k = floor(size * vec2(cos(r.y * 6.2832), sin(r.y * 6.2832)) + 0.5);
    if (dot(k, k) < 0.5) k = vec2(1.0, 2.0);
    h += sin(6.2832 * (dot(k, u) + hash1(float(i) * 1.7 + 0.3))) / (3.0 + dot(k, k) * 0.55);
  }
  return clamp(0.5 + h * 0.16, 0.0, 1.0);
}
float tone(vec2 u, float h) { return h; }`);

export interface Details {
  ripple: Texture;
  stone: Texture;
  wood: Texture;
  fine: Texture;
  lawn: Texture;
  gravel: Texture;
}

export interface Painted {
  textures: Details;
  /** The horizon all around. */
  panorama: Texture;
  /** Once more, for a graphics context that was lost. */
  repaint(): void;
  dispose(): void;
}

export async function paintDetails(painter: Painter, scale: number, anisotropy: number, panorama: number): Promise<Painted> {
  const make = (shader: string, w: number, h: number, bump: number) => {
    const size = new Vector2(Math.round(w * scale), Math.round(h * scale));
    return { target: tile(size.x, size.y, anisotropy), material: painter.material(shader, { uSize: size, uBump: bump * scale }) };
  };
  const jobs = {
    stone: make(STONE, 1024, 1024, 2.2),
    wood: make(WOOD, 512, 1024, 1.6),
    fine: make(FINE, 512, 512, 1.8),
    lawn: make(LAWN, 512, 512, 0.9),
    gravel: make(GRAVEL, 512, 512, 1.1),
    ripple: make(RIPPLE, 256, 256, 9),
  };
  const horizon = {
    target: new WebGLRenderTarget(panorama, 512, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, colorSpace: NoColorSpace }),
    material: painter.material(PANORAMA),
  };
  const all = [...Object.values(jobs), horizon];
  await painter.ready(all.map((job) => job.material), horizon.target);
  for (const { target, material } of all) {
    painter.draw(target, material);
    await nextFrame();
  }
  return {
    textures: Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, job.target.texture])) as unknown as Details,
    panorama: horizon.target.texture,
    repaint: () => all.forEach(({ target, material }) => painter.draw(target, material)),
    dispose: () =>
      all.forEach(({ target, material }) => {
        target.dispose();
        material.dispose();
      }),
  };
}

/** A grey picture, decoded off the main thread. */
export async function loadGrey(url: string): Promise<Texture> {
  const blob = await (await fetch(url)).blob();
  const texture = new Texture(await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  texture.format = RedFormat;
  texture.colorSpace = NoColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

const flat = (size: number) =>
  new WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, colorSpace: NoColorSpace });

export type LightName = 'sunm' | 'sunn' | 'sune' | 'sky' | 'lamps' | 'ground';
const DAYS = ['sunm', 'sune', 'sky', 'sunn'] as const;

/** Collects the baked light layers in three textures, whenever they arrive. */
export class LightMaps {
  readonly sun: WebGLRenderTarget;
  readonly lamp: WebGLRenderTarget;
  readonly ground: WebGLRenderTarget;
  private readonly none = new Texture();
  private readonly held: Partial<Record<LightName, Texture>> = {};
  private readonly channels: ShaderMaterial;
  private readonly quarters: ShaderMaterial;

  constructor(private readonly painter: Painter, size: number, ground: number) {
    this.sun = flat(size);
    this.lamp = flat(size / 2);
    this.ground = flat(ground);
    this.channels = painter.material(
      `uniform sampler2D sunm, sune, sky, sunn; uniform vec4 on;
      void main() { gl_FragColor = vec4(texture2D(sunm, vUv).r, texture2D(sune, vUv).r, texture2D(sky, vUv).r, texture2D(sunn, vUv).r) * on; }`,
      { sunm: this.none, sune: this.none, sky: this.none, sunn: this.none, on: new Vector4() },
    );
    // four pictures in one: lower left, lower right, upper left, upper right (v runs down in glTF)
    this.quarters = painter.material(
      `uniform sampler2D a;
      void main() { vec2 p = vUv * 0.5; gl_FragColor = vec4(texture2D(a, p + vec2(0.0, 0.5)).r, texture2D(a, p + 0.5).r, texture2D(a, p).r, texture2D(a, p + vec2(0.5, 0.0)).r); }`,
      { a: this.none },
    );
  }

  ready(): Promise<void> {
    return this.painter.ready([this.channels, this.quarters], this.sun);
  }

  /** Draws the layers into their textures and lets go of the pictures. */
  async set(parts: Partial<Record<LightName, Texture>>): Promise<void> {
    const drop = (t: Texture) => {
      t.dispose();
      (t.image as ImageBitmap).close();
    };
    for (const [name, target] of [['ground', this.ground], ['lamps', this.lamp]] as const) {
      const picture = parts[name];
      if (!picture) continue;
      this.painter.upload(picture);
      await nextFrame();
      this.quarters.uniforms.a.value = picture;
      this.painter.draw(target, this.quarters);
      drop(picture);
      await nextFrame();
    }
    const days = DAYS.filter((name) => parts[name]);
    if (!days.length) return;
    for (const name of days) {
      this.painter.upload((this.held[name] = parts[name]!));
      await nextFrame();
    }
    const u = this.channels.uniforms;
    DAYS.forEach((name) => (u[name].value = this.held[name] ?? this.none));
    (u.on.value as Vector4).fromArray(DAYS.map((name) => (this.held[name] ? 1 : 0)));
    this.painter.draw(this.sun, this.channels);
    // all four share one texture, so they are kept until the last one is there
    if (DAYS.every((name) => this.held[name])) this.release(drop);
  }

  private release(drop: (t: Texture) => void): void {
    DAYS.forEach((name) => {
      if (this.held[name]) drop(this.held[name]);
      delete this.held[name];
    });
  }

  dispose(): void {
    [this.sun, this.lamp, this.ground, this.channels, this.quarters].forEach((t) => t.dispose());
    this.release((t) => t.dispose());
  }
}

/**
 * The horizon all around: three ranges of hills, the valley floor with fields,
 * the river and the town, and wooded spurs that reach into it.
 * r haze, g shade, b houses and their lights, a land (the river shows the sky).
 * Colours are added later by the hour.
 */
const PANORAMA = /* glsl */ `
${NOISE}
const float PI = 3.14159265;
const float H = 85.0; /* the house stands this high above the river */
float ridge(float x, float n, float seed) { return fbmT(vec2(x * n, seed), vec2(n, 64.0)); }
float crowns(float x, float n) { return noiseT(vec2(x * n, 1.0), vec2(n, 8.0)) * 0.6 + noiseT(vec2(x * floor(n * 2.7), 3.0), vec2(floor(n * 2.7), 8.0)) * 0.4 - 0.5; }
/* parallel streets, so far apart, seen with this blur */
float lane(float x, float apart, float blur) { float d = (abs(fract(x / apart) - 0.5)) * apart; return exp(-d * d / (blur * blur)); }
float gauss(float x) { return exp(-x * x); }
float river(vec2 q) { return abs(q.x + 860.0 + 260.0 * sin(q.y / 620.0 + 0.9) + 90.0 * sin(q.y / 230.0)) - 44.0; }
void main() {
  float phi = (vUv.x - 0.5) * 2.0 * PI;
  float el = vUv.y * 0.5 - 0.24;
  float north = 0.5 + 0.5 * cos(phi);
  float px = 0.5 / 512.0;
  float haze = 1.0, shade = 0.5, land = 0.0, city = 0.0;
  /* low ranges on the horizon; the farthest is hardly more than a breath in the sky, all stand in mist */
  for (int i = 0; i < 3; i++) {
    float f = float(i), n = i == 0 ? 11.0 : 5.0 + f * 3.0;
    float top = i == 0 ? 0.012 + (ridge(vUv.x + 0.37, n, 2.0) - 0.5) * 0.075 : 0.020 - 0.005 * f + (ridge(vUv.x + (i == 1 ? 0.71 : 0.26), n, f * 7.0 + 2.0) - 0.5) * (0.085 - 0.012 * f) + north * f * 0.014;
    top = max(top, 0.007 - 0.003 * f) + crowns(vUv.x, 620.0 + 80.0 * f) * 0.0011 * f;
    float in_ = smoothstep(-px, i == 0 ? 0.024 : 0.0125 - 0.0045 * f, top - el);
    float woods = fbmT(vec2(vUv.x * (260.0 + 40.0 * f), el * 260.0), vec2(260.0 + 40.0 * f, 512.0));
    haze = mix(haze, mix(0.965 - 0.1 * f, 0.955, smoothstep(0.0, 1.0, (top - el) / (top + 0.006))), in_);
    shade = mix(shade, 0.5 + (woods - 0.5) * (0.3 + 0.4 * f), in_);
    land = max(land, in_);
  }
  /* fields, woods, river and houses down in the valley */
  if (el < -0.006) {
    float D = H / tan(-el);
    vec2 q = vec2(sin(phi), -cos(phi)) * D;
    /* most of the river hides behind the trees on its bank */
    float w = river(q), edge = D * D / H * px + D * 0.0008, open = smoothstep(0.42, 0.62, noise(vec2(q.y / 190.0, 5.0)));
    float field = floor(noise(floor(q / vec2(190.0, 130.0) + 0.35 * noise(q / 90.0)) * 7.3) * 5.0) / 5.0;
    float woods = smoothstep(0.5, 0.56, fbmT(q / 260.0 + 40.0, vec2(512.0)) + 0.1 * (1.0 - smoothstep(20.0, 90.0, w)) + 0.1 * (noise(q / 16.0) - 0.5));
    float tone = mix(0.62 + 0.38 * field, 0.12 + 0.35 * noise(q / 11.0), woods);
    float in_ = smoothstep(0.006, 0.012, -el);
    haze = mix(haze, min(1.0 - exp(-D / 3300.0), 0.955), in_);
    shade = mix(shade, tone, in_);
    land = mix(land, max(smoothstep(-edge, edge, w), 1.0 - open), in_);
    /* lamps at night: streets in the settled districts, a road along either bank and one that leaves the town */
    float blur = 6.0 + D * 0.0012 + 0.3 * edge;
    float district = smoothstep(0.46, 0.62, noise(q / 370.0 + 7.0)) * smoothstep(8.0, 60.0, w) * (1.0 - 0.9 * woods);
    vec2 g = mat2(0.86, 0.51, -0.51, 0.86) * q + 40.0 * vec2(noise(q / 310.0 + 3.0), noise(q / 310.0 + 23.0));
    float street = max(lane(g.x, 105.0, blur), lane(g.y, 150.0, blur));
    float bank = gauss((w - 26.0) / (blur + 4.0));
    float away = gauss((q.y * 0.86 + q.x * 0.5 - 420.0 + 130.0 * sin(q.x / 540.0)) / blur);
    city = max(max(district * (0.05 + 0.95 * street), bank * 0.85), away * 0.8);
    city *= smoothstep(420.0, 700.0, D) * (1.0 - smoothstep(2600.0, 6000.0, D)) * step(0.0, w);
  }
  /* wooded spurs, one behind the other, with mist at their feet */
  float D = 5200.0;
  for (int i = 0; i < 4; i++) {
    float f = float(i), n = 6.0 + 2.0 * f;
    float h = (ridge(vUv.x + f * 0.21 + 0.37, n, 31.0 + f * 5.0) - 0.53 + 0.22 * smoothstep(0.55, 0.95, north)) * (640.0 - 60.0 * f) + crowns(vUv.x, 500.0 + 260.0 * f) * 9.0;
    float base = -H / D, top = (h - H) / D;
    float in_ = smoothstep(-px, max(px, 0.0045 - 0.002 * f), top - el) * smoothstep(-px, px, el - base) * smoothstep(5.0, 45.0, h);
    float rise = clamp((el - base) / max(top - base, 1e-4), 0.0, 1.0);
    float woods = fbmT(vec2(vUv.x * (380.0 + 160.0 * f), el * 420.0), vec2(380.0 + 160.0 * f, 512.0));
    /* the mist reaches out over the fields in front, so no foot ends in a line */
    float thick = 0.45 * smoothstep(0.0, 80.0, h), out_ = (el - base) / (0.004 - 0.11 * base);
    haze = max(haze, (1.0 - exp(-D / 3300.0) * (1.0 - thick)) * step(el, base) * exp(-out_ * out_) );
    shade = mix(shade, 0.4, step(el, base) * exp(-out_ * out_) * thick * 1.6);
    haze = mix(haze, 1.0 - exp(-D / 3300.0) * (1.0 - thick * (1.0 - sqrt(rise))), in_);
    shade = mix(shade, 0.36 + (woods - 0.5) * (0.6 + 0.35 * f) + 0.2 * rise, in_);
    land = max(land, in_);
    city *= 1.0 - in_;
    D *= 0.6;
  }
  shade = mix(shade, 0.42, 1.0 - smoothstep(-0.235, -0.19, el)); /* the last row is stretched to the feet */
  gl_FragColor = vec4(clamp(haze, 0.0, 1.0), clamp(shade, 0.0, 1.0), clamp(city, 0.0, 1.0), clamp(land, 0.0, 1.0));
}`;
