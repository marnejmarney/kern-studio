import { PerspectiveCamera, Spherical, Vector3 } from 'three';
import type { StageInput } from './types';
import { clamp, damp, easeInOut, lerp, smoothstep } from './util';

export type V3 = [number, number, number];

export interface Pose {
  pos: V3;
  look: V3;
  /** Vertical field of view in degrees. */
  fov?: number;
  /** Lens shift as a fraction of the frame height: [0.3, 0] moves the subject to the right. */
  shift?: [number, number];
}

export interface View extends Pose {
  /** Overrides for tall screens (phones). Blended in between aspect 1.25 and 0.75. */
  portrait?: Partial<Pose>;
}

interface Resolved {
  pos: Vector3;
  look: Vector3;
  fov: number;
  sx: number;
  sy: number;
}

const blank = (): Resolved => ({ pos: new Vector3(), look: new Vector3(), fov: 35, sx: 0, sy: 0 });

/**
 * Camera with named views. Moves between them with an eased flight, or follows
 * the scroll through a list of views, and adds orbit, pointer parallax and a
 * slow handheld drift on top.
 */
export class CameraRig {
  /** Camera shift in metres at full pointer deflection. */
  parallax: [number, number] = [0.2, 0.1];
  /** Amplitude of the idle drift in metres. */
  drift: [number, number] = [0, 0];
  /** Extra orbit around the look target, in radians. */
  yaw = 0;
  pitch = 0;
  /** Fly on an arc around the target instead of a straight line. */
  arc = false;
  view: string;

  private readonly from = blank();
  private readonly to = blank();
  private readonly now = blank();
  private readonly a = blank();
  private readonly b = blank();
  private t = 1;
  private seconds = 1;
  private portrait = 0;
  private width = 1;
  private height = 1;
  private scrubbing = false;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly s1 = new Spherical();
  private readonly s2 = new Spherical();
  private px = 0;
  private py = 0;

  constructor(
    readonly camera: PerspectiveCamera,
    readonly views: Record<string, View>,
    start: string,
  ) {
    this.view = start;
    this.resolve(views[start], this.to);
    this.copy(this.to, this.from);
    this.copy(this.to, this.now);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.portrait = 1 - smoothstep(0.75, 1.25, width / height);
    this.resolve(this.views[this.view], this.to);
    if (this.t >= 1 && !this.scrubbing) this.copy(this.to, this.now);
  }

  get moving(): boolean {
    return this.t < 1;
  }

  /** Fly to a named view. */
  go(name: string, seconds = 1.8): void {
    if (!this.views[name]) return;
    this.view = name;
    this.scrubbing = false;
    this.copy(this.now, this.from);
    this.resolve(this.views[name], this.to);
    this.t = seconds > 0 ? 0 : 1;
    this.seconds = Math.max(0.001, seconds);
    if (seconds <= 0) this.copy(this.to, this.now);
  }

  /** Place the camera between views by scroll progress 0..1. Call every frame before update(). */
  scrub(names: string[], progress: number, ease: (t: number) => number = (t) => t): void {
    const x = clamp(progress) * (names.length - 1);
    const i = Math.min(names.length - 2, Math.floor(x));
    this.resolve(this.views[names[i]], this.a);
    this.resolve(this.views[names[i + 1]], this.b);
    this.mix(this.a, this.b, ease(x - i), this.now);
    this.view = names[Math.round(x)];
    this.scrubbing = true;
    this.t = 1;
  }

  update(dt: number, time: number, input?: StageInput): void {
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      this.mix(this.from, this.to, easeInOut(this.t), this.now);
    }
    this.px = damp(this.px, input?.px ?? 0, 4, dt);
    this.py = damp(this.py, input?.py ?? 0, 4, dt);

    const { camera, now } = this;
    camera.up.set(0, 1, 0);
    camera.position.copy(now.pos);
    if (this.yaw || this.pitch) {
      this.s1.setFromVector3(this.right.copy(now.pos).sub(now.look));
      this.s1.theta += this.yaw;
      this.s1.phi = clamp(this.s1.phi + this.pitch, 0.05, Math.PI - 0.05);
      camera.position.setFromSpherical(this.s1).add(now.look);
    }
    camera.lookAt(now.look);
    camera.updateMatrix();
    this.right.setFromMatrixColumn(camera.matrix, 0);
    this.up.setFromMatrixColumn(camera.matrix, 1);
    const dx = this.px * this.parallax[0] + Math.sin(time * 0.23) * this.drift[0];
    const dy = this.py * this.parallax[1] + Math.sin(time * 0.31 + 1.3) * this.drift[1];
    camera.position.addScaledVector(this.right, dx).addScaledVector(this.up, dy);
    camera.lookAt(now.look);

    camera.fov = now.fov;
    if (now.sx || now.sy) {
      camera.setViewOffset(this.width, this.height, -now.sx * this.height, now.sy * this.height, this.width, this.height);
    } else if (camera.view?.enabled) {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  private resolve(view: View, out: Resolved): void {
    const p = view.portrait ?? {};
    const k = this.portrait;
    const mix3 = (a: V3, b: V3 | undefined, target: Vector3) =>
      target.set(lerp(a[0], b?.[0] ?? a[0], k), lerp(a[1], b?.[1] ?? a[1], k), lerp(a[2], b?.[2] ?? a[2], k));
    mix3(view.pos, p.pos, out.pos);
    mix3(view.look, p.look, out.look);
    const fov = view.fov ?? 35;
    out.fov = lerp(fov, p.fov ?? fov, k);
    const shift = view.shift ?? [0, 0];
    out.sx = lerp(shift[0], p.shift?.[0] ?? 0, k);
    out.sy = lerp(shift[1], p.shift?.[1] ?? 0, k);
  }

  private mix(a: Resolved, b: Resolved, t: number, out: Resolved): void {
    out.look.lerpVectors(a.look, b.look, t);
    if (this.arc) {
      this.s1.setFromVector3(this.right.copy(a.pos).sub(a.look));
      this.s2.setFromVector3(this.up.copy(b.pos).sub(b.look));
      let d = this.s2.theta - this.s1.theta;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      this.s1.theta += d * t;
      this.s1.phi = lerp(this.s1.phi, this.s2.phi, t);
      this.s1.radius = lerp(this.s1.radius, this.s2.radius, t);
      out.pos.setFromSpherical(this.s1).add(out.look);
    } else {
      out.pos.lerpVectors(a.pos, b.pos, t);
    }
    out.fov = lerp(a.fov, b.fov, t);
    out.sx = lerp(a.sx, b.sx, t);
    out.sy = lerp(a.sy, b.sy, t);
  }

  private copy(a: Resolved, b: Resolved): void {
    b.pos.copy(a.pos);
    b.look.copy(a.look);
    b.fov = a.fov;
    b.sx = a.sx;
    b.sy = a.sy;
  }
}
