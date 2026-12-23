import {
  BackSide,
  DataTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { rng } from '../core/util';
import { MIRROR_LAYER } from './car';
import { FINISH, STUDIO } from './glsl';
import type { Shared, Uniforms } from './materials';

/** Linear colour of the empty studio. */
export const VOID = new Vector3(0.0062, 0.0056, 0.0051);

/** Tileable cloudy noise for the concrete, made here instead of downloaded. */
function cloudTexture(size = 256): DataTexture {
  const data = new Float32Array(size * size);
  const random = rng(7);
  let total = 0;
  for (let cells = 4, amp = 1; cells <= 128; cells *= 2, amp *= 0.56) {
    const grid = Float32Array.from({ length: cells * cells }, () => random());
    const step = cells / size;
    for (let y = 0; y < size; y++) {
      const gy = y * step;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const wy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = x * step;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const wx = fx * fx * (3 - 2 * fx);
        const at = (i: number, j: number) => grid[(j % cells) * cells + (i % cells)];
        const top = at(x0, y0) * (1 - wx) + at(x0 + 1, y0) * wx;
        const low = at(x0, y0 + 1) * (1 - wx) + at(x0 + 1, y0 + 1) * wx;
        data[y * size + x] += amp * (top * (1 - wy) + low * wy);
      }
    }
    total += amp;
  }
  const bytes = new Uint8Array(size * size);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.max(0, Math.min(255, ((data[i] / total - 0.5) * 2.1 + 0.5) * 255));
  const texture = new DataTexture(bytes, size, size, RedFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vWorld;
${STUDIO}
uniform sampler2D uMirror;
uniform sampler2D uCloud;
uniform vec4 uView;   // drawing size in pixels, height of the view at 1 m, mirror height in pixels
uniform vec3 uVoid;
uniform vec2 uReach;  // where the floor starts and ends fading into the dark
uniform vec3 uLampL;
uniform vec3 uLampR;
uniform vec4 uBeam;   // colour, strength of the headlamps on the floor
uniform vec4 uTail;   // z of the tail lamps, height, strength
uniform vec2 uGloss;  // share of the light panels in the reflection, light of the room on the floor
uniform vec2 uRoll;   // metres the floor has moved under the car
uniform vec4 uScan;
uniform vec3 uInk;
uniform vec4 uGlow;

/** How far the reflected ray travels before it meets the car, taken as a box. */
float reachOf(vec3 p, vec3 r) {
  vec3 o = (uToCar * vec4(p, 1.0)).xyz;
  vec3 d = mat3(uToCar) * r;
  vec3 inv = 1.0 / (d + vec3(1e-5));
  vec3 a = (vec3(-0.93, 0.1, -2.2) - o) * inv;
  vec3 b = (vec3(0.93, 1.25, 2.25) - o) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  float near = max(max(lo.x, lo.y), lo.z);
  float far = min(min(hi.x, hi.y), hi.z);
  return near < far ? max(near, 0.0) : max(near, 0.6);
}

float beam(vec3 lamp, vec3 p, float aim) {
  vec3 d = p - lamp;
  float ahead = max(d.z, 0.05);
  float side = d.x / ahead - aim;
  float down = lamp.y / ahead;
  float shape = exp(-side * side * 9.0) * smoothstep(0.03, 0.1, down) * (1.0 - smoothstep(0.25, 1.1, down)) * step(0.0, d.z);
  return shape * lamp.y / pow(dot(d, d) + 0.6, 1.1);
}

void main() {
  vec3 p = vWorld;
  float away = length(p.xz);
  float fade = 1.0 - smoothstep(uReach.x, uReach.y, away);
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  float nv = max(V.y, 0.02);

  vec2 g = p.xz + uRoll;
  float big = texture(uCloud, g * 0.117).r;
  float mid = texture(uCloud, g.yx * 0.53 + 0.31).r;
  float fine = texture(uCloud, g * 3.7).r;
  float rough = 0.07 + 0.11 * big + 0.05 * mid;
  vec3 N = normalize(vec3((mid - 0.5) * 0.012, 1.0, (big - 0.5) * 0.012));
  vec3 R = reflect(-V, N);

  vec3 car = (uToCar * vec4(p, 1.0)).xyz;
  vec3 k = contactAt(car);
  float open = (1.0 - 0.97 * k.r) * (1.0 - 0.86 * k.g) * (1.0 - 0.72 * k.b);

  // Light lying on the concrete.
  float albedo = 0.036 * (0.78 + 0.3 * big + 0.14 * mid) * (0.9 + 0.2 * fine);
  vec3 light = 0.2 * panelsDiffuse(p, vec3(0.0, 1.0, 0.0)) + envAt(vec3(0.0, 1.0, 0.0), 1.0);
  light *= open * uGloss.y;
  if (uBeam.a > 0.0) light += uBeam.rgb * uBeam.a * (beam(uLampL, car, 0.05) + beam(uLampR, car, -0.05));
  if (uTail.z > 0.0) {
    // The light bar spreads over the ground behind the car.
    vec2 d = vec2(max(abs(car.x) - 0.6, 0.0) * 0.9, (car.z - uTail.x + 0.55) * 1.1);
    light += vec3(1.0, 0.02, 0.012) * uTail.z * exp(-dot(d, d) * 1.5) * open;
  }
  vec3 color = albedo * light;

  // Light panels and the car itself in the polished surface.
  float f = min(schlick(0.045, nv), 0.42) * (0.88 + 0.24 * big);
  vec3 wall = wallAt(normalize(p - vec3(0.0, 0.6, 0.0) + R * 24.0), uVoid, uGlow);
  vec3 studio = (uGloss.x * panelsOne(p, R, rough * 1.5) + 0.35 * envAt(R, 0.4)) * open * uGloss.y + wall;
  #ifdef MIRROR
    float reach = reachOf(p, R);
    // Reflections on a rough floor smear along the line of sight, hardly sideways.
    float angle = rough * 1.25 * reach / (dist + reach) / uView.z;
    vec2 radius = vec2(angle * (nv * 1.4 + 0.06) * uView.y / uView.x, angle);
    vec2 uv = gl_FragCoord.xy / uView.xy;
    uv.x = 1.0 - uv.x;
    float turn = hash12(gl_FragCoord.xy) * 6.2831;
    float lod = log2(max(radius.y * uView.w * 1.5 / sqrt(float(TAPS)), 1.0));
    vec4 seen = vec4(0.0);
    float weight = 0.0;
    for (int i = 0; i < TAPS; i++) {
      float t = (float(i) + 0.5) / float(TAPS);
      float a = turn + float(i) * 2.399963;
      vec2 o = vec2(cos(a), sin(a)) * sqrt(t);
      float w = 1.0 - 0.6 * t;
      seen += textureLod(uMirror, uv + o * radius, lod) * w;
      weight += w;
    }
    seen /= weight;
    seen.rgb *= min(uGloss.y * 4.0, 1.0);
    color += f * (seen.rgb + studio * (1.0 - clamp(seen.a, 0.0, 1.0)));
  #else
    color += f * studio;
  #endif
  if (uScan.y > 0.0) {
    // The scan plane draws a line on the ground and the plan of the car behind it.
    float d = car.z - uScan.x;
    float w = fwidth(d) * 0.8;
    float line = exp(-d * d / (0.0002 + w * w)) * (1.0 - smoothstep(1.1, 1.5, abs(car.x)));
    color += uInk * uScan.y * (line * 0.8 * uScan.z + 0.05 * exp(-abs(d) * 3.0) * (1.0 - smoothstep(0.6, 2.4, abs(car.x))));
  }
  color = mix(wallAt(normalize(p - vec3(0.0, 0.6, 0.0)), uVoid, uGlow), color + uVoid * 0.35, fade);
  gl_FragColor = vec4(color, 1.0);
  ${FINISH}
}`;

const BACKDROP = /* glsl */ `
varying vec3 vWorld;
${STUDIO}
uniform vec3 uVoid;
uniform vec4 uGlow; // direction to the middle of the glow (x, z), strength
void main() {
  gl_FragColor = vec4(wallAt(normalize(vWorld - vec3(0.0, 0.6, 0.0)), uVoid, uGlow), 1.0);
  ${FINISH}
}`;

export class Floor {
  readonly floor: Mesh;
  readonly backdrop: Mesh;
  readonly uniforms: Uniforms;
  readonly glow = { value: new Vector4(0, -1, 1, 0) };
  private readonly mirror: WebGLRenderTarget | null;
  private readonly eye = new PerspectiveCamera();
  private readonly flipY = new Matrix4().makeScale(1, -1, 1);
  private readonly flipX = new Matrix4().makeScale(-1, 1, 1);
  private readonly cloud: Texture;

  constructor(
    shared: Shared,
    taps: number,
    private readonly scale: number,
  ) {
    this.cloud = cloudTexture();
    this.mirror = taps
      ? new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true })
      : null;
    this.uniforms = {
      ...(shared as unknown as Uniforms),
      uMirror: { value: this.mirror?.texture ?? null },
      uCloud: { value: this.cloud },
      uView: { value: new Vector4(1, 1, 1, 1) },
      uVoid: { value: VOID },
      uReach: { value: new Vector2(1.7, 7.6) },
      uGlow: this.glow,
      uLampL: { value: new Vector3(0.7, 0.6, 2) },
      uLampR: { value: new Vector3(-0.7, 0.6, 2) },
      uBeam: { value: new Vector4(0.9, 0.95, 1, 0) },
      uTail: { value: new Vector4(-2.2, 0.8, 0, 0) },
      uGloss: { value: new Vector2(0.2, 1) },
      uRoll: { value: new Vector2() },
    };
    this.floor = new Mesh(
      new PlaneGeometry(26, 26).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        name: 'Floor',
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: this.uniforms,
        defines: this.mirror ? { MIRROR: '', TAPS: String(taps) } : {},
      }),
    );
    this.floor.renderOrder = 5; // after the car, so that hidden pixels cost nothing
    this.backdrop = new Mesh(
      new SphereGeometry(28, 32, 16),
      new ShaderMaterial({ name: 'Backdrop', vertexShader: VERTEX, fragmentShader: BACKDROP, uniforms: { ...(shared as unknown as Uniforms), uVoid: { value: VOID }, uGlow: this.glow }, side: BackSide, depthWrite: false }),
    );
    this.backdrop.renderOrder = 6;
    this.eye.matrixAutoUpdate = false;
    this.eye.matrixWorldAutoUpdate = false;
    this.eye.layers.set(MIRROR_LAYER);
  }

  resize(width: number, height: number, dpr: number): void {
    const w = Math.max(2, Math.round(width * dpr));
    const h = Math.max(2, Math.round(height * dpr));
    const mw = Math.max(2, Math.round(w * this.scale));
    const mh = Math.max(2, Math.round(h * this.scale));
    this.mirror?.setSize(mw, mh);
    this.uniforms.uView.value.set(w, h, 1, mh);
  }

  /** Draws the car as the floor sees it: same picture, camera below the ground. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    const e = camera.projectionMatrix.elements;
    this.uniforms.uView.value.z = 2 / e[5];
    if (!this.mirror) return;
    const { eye } = this;
    camera.updateMatrixWorld();
    eye.matrixWorld.multiplyMatrices(this.flipY, camera.matrixWorld).multiply(this.flipX);
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrix.elements[8] *= -1;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(this.mirror);
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
  }

  dispose(): void {
    this.mirror?.dispose();
    this.cloud.dispose();
    [this.floor, this.backdrop].forEach((m) => {
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    });
  }
}
