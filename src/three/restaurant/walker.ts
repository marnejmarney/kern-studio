/**
 * The visitor: stands at the entrance, follows the scroll into the room, walks
 * along the aisles to a chair and sits down. On top of that a little breathing,
 * pointer parallax and, at the table, looking around.
 */
import { CatmullRomCurve3, Vector3, type PerspectiveCamera } from 'three';
import type { StageInput } from '../core/types';
import { clamp, damp, lerp, smooth, smoothstep } from '../core/util';
import { ROUTE, type Pose, type V3 } from './seats';

interface State {
  pos: Vector3;
  dir: Vector3;
  fov: number;
  sx: number;
  sy: number;
  focus: number;
  blur: number;
}

const blank = (): State => ({ pos: new Vector3(), dir: new Vector3(0, 0, -1), fov: 40, sx: 0, sy: 0, focus: 3, blur: 10 });
const EYE = 1.5;
/** Shape (width : height) of the wide and of the upright poster. */
const POSTER = { wide: 2, upright: 0.75 };
const right = new Vector3();
const aim = new Vector3();
const via = new Vector3();

/** Turns one direction into another without shortcuts through zero. */
function turn(a: Vector3, b: Vector3, t: number, out: Vector3): Vector3 {
  const yaw = (v: Vector3) => Math.atan2(v.x, -v.z);
  const pitch = (v: Vector3) => Math.asin(clamp(v.y, -1, 1));
  let d = yaw(b) - yaw(a);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  const y = yaw(a) + d * t;
  const p = lerp(pitch(a), pitch(b), t);
  return out.set(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
}

/** Shortest way between two corners of the aisles. */
function route(from: string, to: string): string[] {
  const open: string[][] = [[from]];
  const length = (path: string[]) => path.slice(1).reduce((sum, n, i) => sum + Math.hypot(ROUTE.nodes[n][0] - ROUTE.nodes[path[i]][0], ROUTE.nodes[n][1] - ROUTE.nodes[path[i]][1]), 0);
  let best: string[] | null = null;
  while (open.length) {
    const path = open.pop()!;
    const last = path[path.length - 1];
    if (last === to) {
      if (!best || length(path) < length(best)) best = path;
      continue;
    }
    ROUTE.ways.forEach(([a, b]) => {
      const next = a === last ? b : b === last ? a : null;
      if (next && !path.includes(next)) open.push([...path, next]);
    });
  }
  return best ?? [from];
}

const closest = (x: number, z: number): string =>
  Object.keys(ROUTE.nodes).reduce((best, n) => (Math.hypot(ROUTE.nodes[n][0] - x, ROUTE.nodes[n][1] - z) < Math.hypot(ROUTE.nodes[best][0] - x, ROUTE.nodes[best][1] - z) ? n : best));

export class Walker {
  /** 0 standing .. 1 sitting: how much the guest may look around. */
  seated = 0;
  readonly now = blank();
  /** Picture brightness; dips while the place changes without a walk. */
  fade = 1;
  /** Turn of the head towards a table that is being looked at, in degrees (landscape only). */
  glance = 0;
  /** Picture heights the view moves up on upright screens, so that the table stays above the text. */
  raise = 0;

  private readonly from = blank();
  private readonly to = blank();
  private curve: CatmullRomCurve3 | null = null;
  private target: Pose;
  private gate: string | null = null;
  private interest: [number, number, number] | null = null;
  private t = 1;
  private seconds = 1;
  private jump = false;
  private sitting = false;
  private upright = false;
  /** How much wider the window is than the poster (1 = not wider): that much of its height is cut off. */
  private excess = 1;
  /** Picture heights the first picture moves to the left, see resize(). */
  private aside = 0;
  private width = 1;
  private height = 1;
  private px = 0;
  private py = 0;
  private yaw = 0;
  private pitch = 0;
  private side = 0;
  /** Where the visitor turned to, and the input it was read from. */
  private turnX = 0;
  private turnY = 0;
  private lastX = 0;
  private lastY = 0;
  private lastTrack = 0;
  private byHand = false;

  constructor(
    readonly camera: PerspectiveCamera,
    start: Pose,
    private readonly drift: number,
  ) {
    this.target = start;
    this.resolve(start, this.now);
  }

  resize(width: number, height: number, upright: boolean): void {
    this.width = width;
    this.height = height;
    this.upright = upright;
    this.camera.aspect = width / height;
    this.excess = Math.max(1, width / height / (upright ? POSTER.upright : POSTER.wide));
    // In windows squarer than 1.6 : 1 the last word of the headline would stand on the laid table.
    // The poster moves by the same amount: object-position in ConceptRestaurant.astro.
    this.aside = upright ? 0 : clamp(0.48 - (0.3 * window.innerWidth) / height, 0, 0.18);
    if (this.t >= 1) this.resolve(this.target, this.now);
  }

  get moving(): boolean {
    return this.t < 1;
  }

  /** The pose to hold when no walk is under way (it may change every frame). */
  follow(pose: Pose): void {
    this.target = pose;
  }

  /** Walk to a pose; `gate` is the corner of the aisles next to it. */
  go(pose: Pose, options: { gate?: string; seconds?: number; sit?: boolean; interest?: [number, number, number]; still?: boolean } = {}): void {
    const { gate, seconds, sit = false, interest, still } = options;
    this.target = pose;
    this.sitting = sit;
    this.interest = interest ?? null;
    if (seconds === 0 && !still) {
      this.resolve(pose, this.now);
      this.t = 1;
      this.seated = sit ? 1 : 0;
      this.gate = gate ?? null;
      this.yaw = this.pitch = this.turnX = this.turnY = 0;
      return;
    }
    this.copy(this.now, this.from);
    this.resolve(pose, this.to);
    this.t = 0;
    this.jump = Boolean(still);
    if (still) {
      this.seconds = 0.6;
      this.gate = gate ?? null;
      return;
    }
    const start = this.gate ?? closest(this.from.pos.x, this.from.pos.z);
    const end = gate ?? closest(this.to.pos.x, this.to.pos.z);
    const nodes = route(start, end).map((n) => new Vector3(ROUTE.nodes[n][0], EYE, ROUTE.nodes[n][1]));
    // Leave out corners that would send the visitor backwards.
    const total = this.from.pos.distanceTo(this.to.pos);
    const points = [this.from.pos.clone(), ...nodes.filter((n) => total > 1.2 && n.distanceTo(this.from.pos) > 0.5 && n.distanceTo(this.to.pos) > 0.35), this.to.pos.clone()];
    if (nodes.length === 1 && total < 3.4 && nodes[0].distanceTo(this.from.pos) + nodes[0].distanceTo(this.to.pos) > total * 1.45) points.splice(1, points.length - 2);
    this.curve = new CatmullRomCurve3(points, false, 'centripetal');
    this.curve.arcLengthDivisions = 120;
    this.seconds = seconds ?? clamp(1.5 + this.curve.getLength() * 0.30, 1.8, 4.6);
    this.gate = gate ?? null;
  }

  /** Arrow keys: turn the head step by step, positive = to the right. */
  turn(steps: number): void {
    if (this.t < 1) return;
    const end = lerp(0.56, 0.84, this.seated); // further than the hand can pull, so that a key always answers
    this.byHand = false;
    this.turnX = clamp(this.turnX - steps * 0.06, -end, end);
  }

  update(dt: number, time: number, input: StageInput): void {
    const { now, from, to } = this;
    this.fade = 1;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      if (this.jump) {
        this.fade = Math.abs(this.t * 2 - 1);
        if (this.t >= 0.5) this.resolve(this.target, now);
      } else {
        this.resolve(this.target, to);
        const k = smooth(this.t) * 0.55 + (this.t < 0.5 ? 4 * this.t ** 3 : 1 - (-2 * this.t + 2) ** 3 / 2) * 0.45;
        this.curve!.points[this.curve!.points.length - 1].copy(to.pos);
        this.curve!.getPointAt(k, now.pos);
        // Eyes: first towards the destination, then the view from the chair.
        if (this.interest) via.set(this.interest[0], this.interest[1], this.interest[2]).sub(now.pos).normalize();
        else via.copy(to.dir);
        turn(from.dir, via, smoothstep(0, 0.45, k), aim);
        turn(aim, to.dir, smoothstep(0.5, 1, k), now.dir);
        const s = smoothstep(0.1, 0.95, k);
        now.fov = lerp(from.fov, to.fov, s);
        now.sx = lerp(from.sx, to.sx, s);
        now.sy = lerp(from.sy, to.sy, s);
        now.focus = lerp(from.focus, to.focus, smoothstep(0.45, 1, k));
        now.blur = lerp(from.blur, to.blur, s);
      }
    } else {
      this.resolve(this.target, now);
    }

    // Looking around: a drag takes the picture along.
    this.seated = damp(this.seated, this.sitting && this.t > 0.8 ? 1 : 0, 3, dt || 1);
    const mx = input.dragX - this.lastX, my = input.dragY - this.lastY;
    this.lastX = input.dragX;
    this.lastY = input.dragY;
    if (input.dragging) this.byHand = true;
    else if (Math.abs(mx) + Math.abs(my) < 1e-4) this.byHand = false;
    const walked = Math.abs(input.track - this.lastTrack);
    this.lastTrack = input.track;
    if (this.t < 1) this.turnX = this.turnY = 0;
    else {
      const calm = this.sitting ? 1 : Math.exp(-9 * walked); // back to the composed picture on the way in
      this.turnX *= calm;
      this.turnY *= calm;
      if (this.byHand) {
        const wide = 2 * Math.atan(Math.tan((now.fov * Math.PI) / 360) * this.camera.aspect);
        const reach = Math.max(Math.abs(this.turnX), lerp(0.36, 0.78, this.seated)), nod = lerp(0.08, 0.22, this.seated);
        this.turnX = clamp(this.turnX + mx * wide * 0.45, -reach, reach);
        this.turnY = clamp(this.turnY + my * 0.35, -nod, nod);
      }
    }
    this.yaw = damp(this.yaw, this.turnX - input.px * 0.1 * this.seated, 7, dt || 1);
    this.pitch = damp(this.pitch, this.turnY + input.py * 0.035 * this.seated, 7, dt || 1);
    this.px = damp(this.px, input.px, 4, dt || 1);
    this.py = damp(this.py, input.py, 4, dt || 1);

    const { camera } = this;
    const steady = lerp(1, 0.45, this.seated);
    const dx = this.px * lerp(0.11, 0.035, this.seated) + Math.sin(time * 0.29) * this.drift * steady;
    const dy = this.py * lerp(0.05, 0.015, this.seated) + Math.sin(time * 0.41 + 1.3) * this.drift * 0.55 * steady;
    const dz = Math.sin(time * 0.23 + 2.1) * this.drift * 1.4 * steady;
    via.copy(now.dir);
    this.side = damp(this.side, this.t < 1 || this.upright ? 0 : (this.glance * Math.PI) / 180, 2.6, dt || 1);
    if (this.yaw || this.pitch || this.side) {
      const y = Math.atan2(via.x, -via.z) - this.yaw + this.side;
      const p = Math.asin(clamp(via.y, -1, 1)) + this.pitch;
      via.set(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
    }
    right.set(-via.z, 0, via.x).normalize();
    aim.copy(now.pos).addScaledVector(via, Math.max(2.2, now.focus));
    camera.up.set(0, 1, 0);
    camera.position.copy(now.pos).addScaledVector(right, dx).addScaledVector(via, dz);
    camera.position.y += dy;
    camera.lookAt(aim);
    camera.fov = now.fov;
    if (now.sx || now.sy) camera.setViewOffset(this.width, this.height, -now.sx * this.height, now.sy * this.height, this.width, this.height);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  private resolve(pose: Pose, out: State): void {
    const p: Pose = this.upright ? { ...pose, ...pose.portrait } : pose;
    // Everything but the angle counts in picture heights, so it grows with what is cut off.
    const cut = lerp(1, this.excess, p.cut ?? 0);
    out.pos.fromArray(p.pos);
    out.dir.fromArray(p.look).sub(out.pos).normalize();
    out.fov = (Math.atan(Math.tan((p.fov * Math.PI) / 360) / cut) * 360) / Math.PI;
    out.sx = (p.shift?.[0] ?? 0) * cut - this.aside * (p.cut ?? 0);
    out.sy = ((p.shift?.[1] ?? 0) + (this.upright ? (p.lift ?? 1) * this.raise : 0)) * cut;
    out.focus = p.focus;
    out.blur = (p.blur ?? 10) * cut;
  }

  private copy(a: State, b: State): void {
    b.pos.copy(a.pos);
    b.dir.copy(a.dir);
    Object.assign(b, { fov: a.fov, sx: a.sx, sy: a.sy, focus: a.focus, blur: a.blur });
  }
}

/** Pose between two others, for the walk that follows the scroll. */
export function between(a: Pose, b: Pose, t: number): Pose {
  const mix = (x: V3, y: V3): V3 => [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)];
  const mixed = (x: Pose, y: Pose): Omit<Pose, 'portrait'> => ({
    pos: mix(x.pos, y.pos),
    look: mix(x.look, y.look),
    fov: lerp(x.fov, y.fov, t),
    shift: [lerp(x.shift?.[0] ?? 0, y.shift?.[0] ?? 0, t), lerp(x.shift?.[1] ?? 0, y.shift?.[1] ?? 0, t)],
    focus: lerp(x.focus, y.focus, t),
    blur: lerp(x.blur ?? 10, y.blur ?? 10, t),
    lift: lerp(x.lift ?? 1, y.lift ?? 1, t),
    cut: lerp(x.cut ?? 0, y.cut ?? 0, t),
  });
  return { ...mixed(a, b), portrait: mixed({ ...a, ...a.portrait }, { ...b, ...b.portrait }) };
}
