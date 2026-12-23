import { BufferGeometry, Float32BufferAttribute, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, PerspectiveCamera, Plane, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget, type Scene, type WebGLRenderer } from 'three';
import { FILM, NOISE, SKY } from './glsl';
import { SEE_THROUGH, premultiplied, type Uniforms } from './surfaces';

/** Only objects on this layer appear in the mirror image. */
export const MIRROR_LAYER = 1;
export const WATER = -0.02;

/** The picture of the house upside down, for the pool and the polished floors (they lie in one plane). */
export class Mirror {
  readonly target: WebGLRenderTarget;
  private readonly camera = new PerspectiveCamera();
  private readonly flip = new Matrix4().makeScale(1, -1, 1);
  private readonly across = new Matrix4().makeTranslation(0, 2 * WATER, 0).multiply(new Matrix4().makeScale(1, -1, 1));
  private readonly plane = new Plane();
  private readonly clip = new Vector4();
  private readonly q = new Vector4();
  private readonly up = new Vector3(0, 1, 0);

  constructor(private readonly height: number) {
    this.target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
    this.camera.layers.set(MIRROR_LAYER);
  }

  resize(width: number, height: number): void {
    const h = Math.round(Math.min(this.height, height));
    this.target.setSize(Math.max(2, Math.round((h * width) / height)), h);
  }

  /**
   * The mirrored view is flipped vertically once more, so that it needs no
   * change of winding. A point on the water therefore finds its reflection at
   * its own place on the screen, counted from the top.
   */
  render(renderer: WebGLRenderer, scene: Scene, eye: PerspectiveCamera): void {
    const c = this.camera;
    c.matrixWorld.multiplyMatrices(this.across, eye.matrixWorld).multiply(this.flip);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.projectionMatrix.copy(eye.projectionMatrix);
    const e = c.projectionMatrix.elements;
    e[9] = -e[9];
    // near plane = water surface: nothing below it is drawn (Lengyel)
    this.plane.set(this.up, -WATER - 0.004).applyMatrix4(c.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    this.q.set((Math.sign(this.clip.x) + e[8]) / e[0], (Math.sign(this.clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    e[2] = this.clip.x;
    e[6] = this.clip.y;
    e[10] = this.clip.z + 1;
    e[14] = this.clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, c);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target.dispose();
  }
}

/** The surface of the pool, running over its outer edge. */
export function pool(uniforms: Uniforms): Mesh {
  const geometry = new BufferGeometry();
  const [x0, x1, z0, z1] = [-7.03, 5.03, 5.27, 9.0];
  geometry.setAttribute('position', new Float32BufferAttribute([x0, WATER, z1, x1, WATER, z1, x1, WATER, z0, x0, WATER, z0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new ShaderMaterial({
    name: 'Water',
    ...premultiplied,
    uniforms,
    vertexShader: 'varying vec3 vW; void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
${NOISE}
${FILM}
${SKY}
${SEE_THROUGH}
uniform sampler2D tMirror, tRipple;
uniform vec2 uRes; uniform float uTime, uMirrorOn; uniform vec3 uSunDir, uNoonDir, uLowDir, uSun, uNoon, uLow, uSky, uIn, uUp;
varying vec3 vW;
/* weak devices have no mirror image: the front of the house as a few flat pieces */
vec3 front(vec3 p, vec3 r) {
  float back = min(r.z, -0.02);
  vec3 a = p + r * ((3.8 - p.z) / back), b = p + r * ((0.1 - p.z) / back);
  vec3 room = vec3(0.42, 0.36, 0.29), stone = vec3(0.52, 0.47, 0.40), c = skyAt(r);
  if (r.z < -0.02 && a.y < 6.45 && b.x > -13.0 && a.x < 11.5) {
    if (a.y > 3.0 && a.x > -5.1) c = a.y > 3.46 && a.y < 6.1 ? film(room * (uSky * 0.12 + uUp * 0.62)) : film(stone * (uSun * 0.5 + uNoon * 0.25 + uLow * 0.62 + uSky * 0.5));
    /* the living room, the window of the wing and the shaded side of the chimney */
    else if (b.x > -3.0 || (abs(b.x + 10.85) < 1.13 && b.y < 2.7)) c = film(room * (uSky * 0.09 + uIn * 0.62));
    else if (b.y < 3.7) c = film(stone * (uSun * 0.26 + uNoon * 0.2 + uLow * 0.45 + uSky * 0.34 + uIn * 0.08) * (abs(b.x + 5.4) < 0.9 ? 0.3 : 1.0));
  }
  return c;
}
void main() {
  vec3 toEye = cameraPosition - vW;
  float d = length(toEye);
  vec3 v = toEye / d;
  vec2 q = vW.xz;
  vec2 n = texture2D(tRipple, q * 0.23 + uTime * vec2(0.010, 0.006)).rg + texture2D(tRipple, q.yx * 0.41 - uTime * vec2(0.013, -0.008)).rg - 1.0;
  n += (texture2D(tRipple, q * 1.35 + uTime * vec2(-0.03, 0.022)).rg - 0.5) * 0.35;
  /* the outer edge pulls the water smooth */
  float calm = 0.55 + 0.45 * (1.0 - smoothstep(8.4, 9.0, vW.z));
  n *= calm;
  vec3 normal = normalize(vec3(n.x * 0.05, 1.0, n.y * 0.05));
  float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(normal, v), 0.0, 1.0), 5.0);
  vec3 r = reflect(-v, normal); r.y = abs(r.y);
  vec3 image;
  if (uMirrorOn > 0.0) {
    vec2 uv = gl_FragCoord.xy / uRes; uv.y = 1.0 - uv.y;
    uv += n * vec2(0.012, 0.045) * clamp(6.0 / d, 0.25, 1.2);
    image = textureLod(tMirror, uv, 0.0).rgb;
  } else image = front(vW, r);
  vec3 glint = film((uSun * pow(max(dot(r, uSunDir), 0.0), 900.0) + uNoon * pow(max(dot(r, uNoonDir), 0.0), 700.0) + uLow * pow(max(dot(r, uLowDir), 0.0), 500.0)) * 3.0);
  float cover = 0.03;
  seeThrough(image * F + glint * F, F + (1.0 - F) * cover);
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 2;
  mesh.name = 'Water';
  return mesh;
}
