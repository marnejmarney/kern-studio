import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { CarMaterials } from './materials';

/** Layer of the parts that show in the floor, and of the underbody that hides the rest of the car from it. */
export const MIRROR_LAYER = 1;
const IN_FLOOR = /^(Paint|Plastic|Rim|Disc|Caliper|LampFront|LampRear)$/;
/** The same on the small card of the homepage. */
const IN_FLOOR_SMALL = /^(Paint|Plastic|Rim|LampFront)$/;

export interface Car {
  /** Turns on the spot; everything of the car hangs below it. */
  root: Group;
  /** All that rests on the springs. */
  body: Object3D;
  /** Spin around the axle. */
  wheels: Group[];
  /** Front wheels and their calipers, for steering. */
  steer: Group[];
  hubs: Vector3[];
  radius: number;
  /** Middle of the lit parts, left (+x) and right. */
  headlamps: Vector3[];
  tail: Vector3;
  box: Box3;
  /** Meshes by material name. */
  parts: Map<string, Mesh[]>;
  /** The four corners: tyre, and everything inside it. */
  corners: { hub: Vector3; tyre: Mesh[]; meshes: Mesh[] }[];
}

const baseName = (material: Material): string => material.name.replace(/\.\d+$/, '');

/** Puts the car of a loaded file on its wheels and gives every part its material. */
export function buildCar(model: Object3D, materials: CarMaterials, small = false): Car {
  // The compressed files carry their limits in other units than three.js expects: measure again,
  // or parts vanish as soon as their middle leaves the picture.
  model.traverse((o) => {
    const { geometry } = o as Mesh;
    geometry?.computeBoundingBox();
    geometry?.computeBoundingSphere();
  });
  const root = new Group();
  root.add(model);
  root.updateMatrixWorld(true);

  // Wheels: pivots in the middle of each wheel, whatever the origin of the file is.
  const wheels: Group[] = [];
  const steer: Group[] = [];
  const hubs: Vector3[] = [];
  const knuckles: Group[] = [];
  let radius = 0.36;
  for (const corner of ['FL', 'FR', 'RL', 'RR']) {
    const wheel = model.getObjectByName(`Wheel_${corner}`);
    if (!wheel) continue;
    const bounds = new Box3().setFromObject(wheel);
    const hub = bounds.getCenter(new Vector3());
    radius = (bounds.max.y - bounds.min.y) / 2;
    const knuckle = new Group();
    knuckle.position.copy(hub);
    const spin = new Group();
    knuckle.add(spin);
    root.add(knuckle);
    knuckle.updateMatrixWorld(true);
    spin.attach(wheel);
    const caliper = model.getObjectByName(`Caliper_${corner}`);
    if (caliper) knuckle.attach(caliper);
    wheels.push(spin);
    knuckles.push(knuckle);
    hubs.push(hub);
    if (corner[0] === 'F') steer.push(knuckle);
  }

  const parts = new Map<string, Mesh[]>();
  const unknown = new Set<string>();
  const old = new Set<Material>();
  const collect: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) collect.push(o as Mesh);
  });
  for (const mesh of collect) {
    const own = mesh.material as Material;
    let name = baseName(own);
    if (!materials.known.includes(name)) {
      unknown.add(name);
      name = 'Plastic';
    }
    const ao = Boolean(mesh.geometry.getAttribute('color'));
    let hub: Vector3 | undefined;
    if (name === 'Disc') {
      const middle = new Box3().setFromObject(mesh).getCenter(new Vector3());
      hub = hubs.reduce((best, h) => (h.distanceTo(middle) < best.distanceTo(middle) ? h : best), hubs[0] ?? middle);
    }
    mesh.material = materials.get(name, ao, hub);
    old.add(own);
    if ((small ? IN_FLOOR_SMALL : IN_FLOOR).test(name)) mesh.layers.enable(MIRROR_LAYER);
    if (small && name === 'Metal') mesh.removeFromParent(); // screws and hubs
    if (name === 'Paint') mesh.renderOrder = -1; // first, so that nothing is drawn in vain underneath the body
    if (!parts.has(name)) parts.set(name, []);
    parts.get(name)!.push(mesh);
  }
  old.forEach((m) => m.dispose());
  if (unknown.size) console.warn(`[vanta] unknown materials: ${[...unknown].join(', ')}`);

  const corners = knuckles.map((knuckle, i) => {
    const all: Mesh[] = [];
    knuckle.traverse((o) => {
      if ((o as Mesh).isMesh) all.push(o as Mesh);
    });
    const rubber = (mesh: Mesh) => (mesh.material as Material).name === 'Rubber';
    return { hub: hubs[i], tyre: all.filter(rubber), meshes: all.filter((m) => !rubber(m)) };
  });

  const middleOf = (name: string, side: number): Vector3 | null => {
    const sum = new Vector3();
    let n = 0;
    const v = new Vector3();
    for (const mesh of parts.get(name) ?? []) {
      const p = mesh.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i += Math.max(1, Math.floor(p.count / 400))) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        if (side === 0 || Math.sign(v.x) === side) {
          sum.add(v);
          n += 1;
        }
      }
    }
    return n ? sum.divideScalar(n) : null;
  };
  const headlamps = [middleOf('LampFront', 1) ?? new Vector3(0.68, 0.62, 2.05), middleOf('LampFront', -1) ?? new Vector3(-0.68, 0.62, 2.05)];
  const tail = middleOf('LampRear', 0) ?? new Vector3(0, 0.8, -2.2);
  return { root, body: model, wheels, steer, hubs, radius, headlamps, tail, box: new Box3().setFromObject(root), parts, corners };
}

/**
 * Rims and brakes on the far side of the car cannot be seen, and neither can a wheel the scan has cut
 * away; `eye` is the x of the camera in the car's space, `plane` the z of the scan.
 */
export function hideUnseen(car: Car, eye: number, plane: number): void {
  for (const { hub, tyre, meshes } of car.corners) {
    const there = hub.z - car.radius - 0.02 < plane;
    const seen = there && eye * Math.sign(hub.x) > Math.abs(hub.x);
    for (const mesh of tyre) mesh.visible = there;
    for (const mesh of meshes) mesh.visible = seen;
  }
}

export function showAll(car: Car): void {
  for (const { tyre, meshes } of car.corners) for (const mesh of [...tyre, ...meshes]) mesh.visible = true;
}

/** Height of the bodywork above a point of the floor, for close-ups that must not depend on the exact shape. */
export function heightAt(car: Car, x: number, z: number, reach = 0.12): number {
  let top = 0;
  const v = new Vector3();
  for (const mesh of car.parts.get('Paint') ?? []) {
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(v.x - x) < reach && Math.abs(v.z - z) < reach) top = Math.max(top, v.y);
    }
  }
  return top || 0.8;
}

/* Contact shadow ----------------------------------------------------------- */

const HEIGHT_V = /* glsl */ `
varying float vY;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`;
const HEIGHT_F = /* glsl */ `
varying float vY;
void main() { gl_FragColor = vec4(1.0 - smoothstep(0.0, 0.05, vY), 1.0 - smoothstep(0.04, 0.42, vY), 1.0 - smoothstep(0.1, 1.3, vY), 1.0); }`;
const BLUR_V = /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BLUR_F = /* glsl */ `
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uAxis; // uv per metre
void main() {
  vec3 sum = vec3(0.0), total = vec3(0.0);
  for (int i = -18; i <= 18; i++) {
    float f = float(i) / 18.0;
    float x = sign(f) * pow(abs(f), 1.7) * 0.95;
    float gap = 1.7 * pow(max(abs(f), 0.04), 0.7) * 0.95 / 18.0;
    vec3 w = exp(-min(x * x / (2.0 * vec3(0.018, 0.09, 0.3) * vec3(0.018, 0.09, 0.3)), vec3(14.0))) * gap;
    sum += textureLod(tMap, vUv + uAxis * x, log2(max(gap / 0.0156, 1.0))).rgb * w;
    total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`;

/** Looks at the car from below once and turns its height above the floor into three soft shadows. */
export function bakeContact(renderer: WebGLRenderer, car: Object3D): Texture {
  const size: [number, number] = [256, 448];
  const target = () => {
    const t = new WebGLRenderTarget(...size, { type: HalfFloatType, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true });
    return t;
  };
  const a = target();
  const b = target();
  const camera = new OrthographicCamera(-2, 2, 3.5, -3.5, 0, 2);
  camera.position.set(0, -0.05, 0);
  camera.up.set(0, 0, 1);
  camera.lookAt(0, 1, 0);
  const height = new ShaderMaterial({ vertexShader: HEIGHT_V, fragmentShader: HEIGHT_F, side: DoubleSide });
  const scene = new Scene();
  const parent = car.parent;
  scene.add(car);
  scene.overrideMaterial = height;
  const clear = renderer.getClearAlpha();
  const before = renderer.getRenderTarget();
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(a);
  renderer.clear();
  renderer.render(scene, camera);

  const blur = new ShaderMaterial({ vertexShader: BLUR_V, fragmentShader: BLUR_F, uniforms: { tMap: { value: null }, uAxis: { value: new Vector2() } }, depthTest: false });
  const triangle = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new Mesh(triangle, blur);
  quad.frustumCulled = false;
  const pass = (from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) => {
    blur.uniforms.tMap.value = from.texture;
    blur.uniforms.uAxis.value.set(x, y);
    renderer.setRenderTarget(to);
    renderer.render(quad, camera);
  };
  pass(a, b, 1 / 4, 0);
  pass(b, a, 0, 1 / 7);
  renderer.setRenderTarget(before);
  renderer.setClearAlpha(clear);
  if (parent) parent.add(car);
  else car.removeFromParent();
  [height, blur, triangle].forEach((x) => x.dispose());
  b.dispose();
  return a.texture;
}
