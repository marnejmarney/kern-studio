import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  Curve,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from '../core/rig';
import type { Car } from './car';
import { CAR_HEAD, CAR_VERTEX, FINISH } from './glsl';
import type { Shared, Uniforms } from './materials';

/**
 * Diagnostics: a plane of light runs through the car. Behind it the bodywork
 * becomes a drawing of fine lines, and what is hidden under it comes to light.
 */

/**
 * Light that is added up. Without the Film pass every line would be developed on its own and
 * the sum be far too bright, so there it goes to the canvas as it is.
 */
const SUM = `
#ifdef PLAIN
  gl_FragColor.rgb = min(gl_FragColor.rgb, 0.7);
#else
  ${FINISH}
#endif`;

const LINES = /* glsl */ `
${CAR_HEAD}
uniform vec3 uStroke;
uniform vec4 uDraw; // spacing of the contour lines, strength of lines, of outlines, of the surface

float contour(float at, float gap) {
  float x = at / gap;
  float w = max(fwidth(x), 1e-4);
  float d = abs(fract(x - 0.5) - 0.5) / w;
  return (1.0 - smoothstep(0.35, 1.25, d)) * (1.0 - smoothstep(0.16, 0.55, w));
}

void main() {
  float past = vCar.z - uScan.x;
  if (uScan.y <= 0.0 || past < 0.0) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float nv = abs(dot(N, V));
  float edge = max(1.0 - nv, 0.0);
  float lines = uDraw.y * contour(vCar.z, uDraw.x) * (0.35 + 0.65 * edge);
  float outline = uDraw.z * edge * edge * edge;
  float fresh = exp(-past * 4.0);
  float a = lines + outline + uDraw.w * (0.4 + fresh);
  gl_FragColor = vec4(uStroke * a * (0.7 + 2.2 * fresh) * uScan.y, 1.0);
  ${SUM}
}`;

const PLANE = /* glsl */ `
centroid varying vec3 vWorld;
centroid varying vec3 vNormal;
centroid varying vec3 vCar;
centroid varying float vAo;
uniform vec4 uScan;
uniform vec3 uInk;
void main() {
  vec2 p = vec2(vCar.x, vCar.y - 0.74);
  vec2 d = abs(p) - vec2(1.24, 0.74);
  float box = max(d.x, d.y);
  float w = max(fwidth(box), 1e-4);
  float frame = 1.0 - smoothstep(0.5, 1.6, abs(box) / w);
  // Corner marks are brighter than the thin frame between them.
  float corner = 1.0 - smoothstep(0.0, 0.3, length(max(-d, 0.0)));
  float inside = step(box, 0.0) * (0.012 + 0.05 * exp(-p.y * 1.0 - 0.9) );
  gl_FragColor = vec4(uInk * uScan.y * uScan.z * (frame * (0.35 + 1.6 * corner) + inside), 1.0);
  ${SUM}
}`;

/** What carries the drawing; screws and seals (few triangles) would only blur it. */
const DRAWN = /^(Paint|Glass|Trim|Carbon|LampFront|LampRear|Rim|Rubber|Disc|Caliper)$/;

/* The parts under the bodywork, built from simple shapes ------------------- */

const vec = (p: V3) => new Vector3(...p);

function bar(a: V3, b: V3, radius: number, end = radius, sides = 10): BufferGeometry {
  const from = vec(a);
  const along = vec(b).sub(from);
  const g = new CylinderGeometry(end, radius, along.length(), sides, Math.max(1, Math.round(along.length() / 0.1)));
  g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize()));
  const mid = from.addScaledVector(along, 0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

const box = (size: V3, at: V3, tilt: V3 = [0, 0, 0]): BufferGeometry =>
  new BoxGeometry(...size).rotateX(tilt[0]).rotateY(tilt[1]).rotateZ(tilt[2]).translate(...at);

const pipe = (points: V3[], radius: number, steps = 40): BufferGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map(vec), false, 'centripetal'), steps, radius, 8);

class Helix extends Curve<Vector3> {
  constructor(
    private readonly a: Vector3,
    private readonly b: Vector3,
    private readonly r: number,
    private readonly turns: number,
  ) {
    super();
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const angle = t * this.turns * Math.PI * 2;
    return target.lerpVectors(this.a, this.b, t).add(new Vector3(Math.cos(angle) * this.r, 0, Math.sin(angle) * this.r));
  }
}

function structure(car: Car): { frame: BufferGeometry; chassis: BufferGeometry } {
  const zf = car.hubs[0]?.z ?? 1.37;
  const zr = car.hubs[2]?.z ?? -1.37;
  const y = car.radius;
  const track = Math.abs(car.hubs[0]?.x ?? 0.84) - 0.17;
  const frame: BufferGeometry[] = [];
  const chassis: BufferGeometry[] = [];
  const both = (make: (s: number) => BufferGeometry | BufferGeometry[], list: BufferGeometry[]) => {
    for (const s of [1, -1]) list.push(...[make(s)].flat());
  };

  // Engine behind the front axle, gearbox, shaft, differential.
  const ze = zf - 0.3;
  frame.push(
    box([0.34, 0.3, 0.6], [0, 0.42, ze]),
    box([0.3, 0.1, 0.5], [0, 0.22, ze]),
    bar([0, 0.7, ze - 0.26], [0, 0.7, ze + 0.28], 0.07, 0.07, 16),
    bar([0, 0.38, ze + 0.3], [0, 0.38, ze + 0.36], 0.1, 0.1, 24),
    bar([0.16, 0.52, ze + 0.3], [0.16, 0.52, ze + 0.35], 0.055, 0.055, 20),
    bar([-0.16, 0.52, ze + 0.3], [-0.16, 0.52, ze + 0.35], 0.055, 0.055, 20),
    bar([0, 0.36, ze - 0.3], [0, 0.34, ze - 0.88], 0.17, 0.1, 18),
    bar([0, 0.34, ze - 0.88], [0, 0.34, zr + 0.16], 0.034),
    new SphereGeometry(0.13, 18, 12).translate(0, 0.34, zr),
    box([0.88, 0.34, 0.045], [0, 0.44, zf + 0.6]),
    box([0.8, 0.22, 0.28], [0, 0.34, zr + 0.42]),
  );
  both(
    (s) => [
      box([0.17, 0.15, 0.56], [s * 0.2, 0.62, ze], [0, 0, -s * 0.7]),
      ...[-0.2, -0.07, 0.07, 0.2].map((dz) => pipe([[s * 0.05, 0.72, ze + dz], [s * 0.12, 0.79, ze + dz], [s * 0.2, 0.7, ze + dz]], 0.022, 8)),
      bar([s * 0.12, 0.34, zr], [s * track, y, zr], 0.022),
      // seats
      box([0.46, 0.13, 0.48], [s * 0.36, 0.33, -0.32]),
      box([0.46, 0.6, 0.11], [s * 0.36, 0.66, -0.66], [-0.36, 0, 0]),
      box([0.24, 0.16, 0.08], [s * 0.36, 1.0, -0.8], [-0.3, 0, 0]),
      // rails and sills
      box([0.05, 0.09, zf - zr + 1.2], [s * 0.42, 0.25, (zf + zr) / 2]),
      box([0.08, 0.12, zf - zr - 0.9], [s * 0.76, 0.23, (zf + zr) / 2]),
      // exhaust
      pipe([[s * 0.27, 0.52, ze], [s * 0.32, 0.3, ze - 0.35], [s * 0.16, 0.17, 0.2], [s * 0.15, 0.17, -0.7], [s * 0.3, 0.24, zr - 0.2], [s * 0.42, 0.28, zr - 0.46]], 0.032, 60),
      bar([s * 0.2, 0.29, zr - 0.52], [s * 0.62, 0.29, zr - 0.52], 0.1, 0.1, 20),
      bar([s * 0.46, 0.29, zr - 0.6], [s * 0.46, 0.29, zr - 0.82], 0.04, 0.045, 18),
      bar([s * 0.58, 0.29, zr - 0.6], [s * 0.58, 0.29, zr - 0.82], 0.04, 0.045, 18),
    ],
    frame,
  );
  for (const z of [zf + 0.32, 0.42, -0.5, zr + 0.2]) frame.push(bar([-0.76, 0.23, z], [0.76, 0.23, z], 0.024));
  frame.push(new TorusGeometry(0.175, 0.013, 8, 40).rotateX(-0.42).translate(0.36, 0.76, 0.24), bar([0.36, 0.76, 0.24], [0.3, 0.6, 0.62], 0.016));

  // Suspension and brake lines in the accent colour: what the workshop looks at first.
  for (const z of [zf, zr]) {
    chassis.push(bar([-0.4, 0.3, z + 0.13], [0.4, 0.3, z + 0.13], 0.02));
    both(
      (s) => {
        const low = vec([s * (track - 0.12), 0.26, z]);
        const top = vec([s * (track - 0.2), 0.72, z]);
        return [
          bar([s * 0.3, 0.24, z + 0.18], [s * track, y - 0.12, z], 0.016),
          bar([s * 0.3, 0.24, z - 0.18], [s * track, y - 0.12, z], 0.016),
          bar([s * 0.38, 0.5, z + 0.13], [s * (track - 0.02), y + 0.13, z], 0.013),
          bar([s * 0.38, 0.5, z - 0.13], [s * (track - 0.02), y + 0.13, z], 0.013),
          bar([s * track, y - 0.13, z], [s * (track - 0.02), y + 0.14, z], 0.028),
          bar(low.toArray() as V3, top.toArray() as V3, 0.02),
          new TubeGeometry(new Helix(low.clone().lerp(top, 0.32), top, 0.052, 6), 120, 0.0075, 6),
          pipe([[s * 0.2, 0.3, 0.5], [s * 0.34, 0.3, (z + 0.5) / 2], [s * 0.4, 0.34, z - Math.sign(z) * 0.2], [s * track, y + 0.08, z - 0.06]], 0.006, 40),
        ];
      },
      chassis,
    );
  }
  const join = (list: BufferGeometry[]) => {
    const merged = mergeGeometries(list)!;
    list.forEach((g) => g.dispose());
    return merged;
  };
  return { frame: join(frame), chassis: join(chassis) };
}

export class Scan {
  readonly group = new Group();
  /** The drawings, with the z of their foremost point. */
  private readonly drawn: { mesh: Mesh; nose: number }[] = [];
  private readonly materials: ShaderMaterial[] = [];
  private readonly own: BufferGeometry[] = [];

  constructor(
    private readonly shared: Shared,
    car: Car,
    low: boolean,
  ) {
    const uniforms = shared as unknown as Uniforms;
    const defines: Record<string, string> = low ? { PLAIN: '' } : {};
    const lines = (stroke: number, draw: V3 | [number, number, number, number]) => {
      const c = new Color(stroke);
      const material = new ShaderMaterial({
        name: 'Lines',
        vertexShader: CAR_VERTEX,
        fragmentShader: LINES,
        defines,
        uniforms: { ...uniforms, uStroke: { value: c }, uDraw: { value: draw } },
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      });
      this.materials.push(material);
      return material;
    };
    const body = lines(0xc9dcff, [0.09, 0.16, 0.34, 0.004]);
    const inner = lines(0xdfe9ff, [0.045, 0.1, 0.42, 0.012]);
    const accent = lines(0xffb84d, [0.03, 0.12, 0.75, 0.05]);

    car.parts.forEach((meshes, name) => {
      if (!DRAWN.test(name)) return;
      const material = /^(Disc|Caliper)$/.test(name) ? accent : name === 'Rim' ? inner : body;
      meshes.forEach((mesh) => {
        if ((mesh.geometry.index?.count ?? 9e9) < 900) return;
        const copy = new Mesh(mesh.geometry, material);
        copy.renderOrder = 10;
        mesh.updateMatrix();
        mesh.matrix.decompose(copy.position, copy.quaternion, copy.scale);
        mesh.parent?.add(copy); // beside the part, not below it: it stays when the part itself is hidden
        this.drawn.push({ mesh: copy, nose: new Box3().setFromObject(mesh).max.z });
      });
    });
    const { frame, chassis } = structure(car);
    const sheet = new PlaneGeometry(2.7, 1.7).translate(0, 0.74, 0);
    this.own.push(frame, chassis, sheet);
    const plane = new ShaderMaterial({
      name: 'ScanPlane',
      vertexShader: CAR_VERTEX,
      fragmentShader: PLANE,
      defines,
      uniforms,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.materials.push(plane);
    this.plane = new Mesh(sheet, plane);
    [new Mesh(frame, inner), new Mesh(chassis, accent), this.plane].forEach((mesh) => {
      mesh.renderOrder = 11;
      this.group.add(mesh);
    });
    this.show(0, 9);
  }

  private readonly plane: Mesh;

  /** `pane` is how much of the glass pane itself shows; the drawing stays without it. */
  show(strength: number, z: number, pane = 1): void {
    const on = strength > 0.001;
    this.shared.uScan.value.set(z, on ? strength : 0, pane, 0);
    this.plane.position.z = z;
    this.group.visible = on;
    for (const { mesh, nose } of this.drawn) mesh.visible = on && nose > z;
  }

  dispose(): void {
    this.materials.forEach((m) => m.dispose());
    this.own.forEach((g) => g.dispose());
  }
}
