import type { Pose, V3, View } from '../core/rig';
import { clamp } from '../core/util';
import { HOLD, STOPS, STOP_HOURS } from './stops';

/** One point of the walk around the house. `at` is the scroll progress; metres, y up, garden towards +z. */
interface Step extends Required<Pose> {
  at: number;
  hour: number;
  /** The same moment on a tall screen. */
  tall?: Partial<Pose>;
}

const step = (at: number, hour: number, pos: V3, look: V3, fov: number, shift: [number, number], tall?: Partial<Pose>): Step => ({ at, hour, pos, look, fov, shift, tall });

const [, ARRIVAL, TERRACE, POOL, LIVING, DUSK] = STOPS;
const [H0, H1, H2, H3, H4, H5] = STOP_HOURS;

/** Hero, then five places. At a stop two points stand close together, so that the camera almost rests there. */
export const WALK: Step[] = [
  step(0, H0, [19.5, 2.3, 22.5], [0.2, 2.3, 4.6], 33, [0.36, -0.06], { pos: [18.3, 4.6, 33.2], look: [2.1, 1.7, 4.6], fov: 49, shift: [0, -0.2] }),
  step(0.015, H0 + 0.02, [19.45, 2.28, 22.45], [0.2, 2.3, 4.6], 33, [0.355, -0.06], { pos: [18.3, 4.57, 33.1], look: [2.1, 1.7, 4.6], fov: 49, shift: [0, -0.2] }),
  step(ARRIVAL - HOLD, H1 - 0.15, [20.2, -1.5, 19.7], [8.1, -1.0, 8.2], 46, [0.1, -0.13], { fov: 58, shift: [0, 0.02] }),
  step(ARRIVAL + HOLD, H1 + 0.15, [19.4, -1.5, 19.2], [8.0, -0.95, 8.0], 46, [0.1, -0.13], { fov: 58, shift: [0, 0.02] }),
  // up the steps
  step(0.24, 10.4, [9.0, 0.35, 13.2], [2.6, 1.1, 3.2], 50, [0, 0]),
  step(TERRACE - HOLD, H2 - 0.5, [10.4, 1.6, 5.9], [-5.5, 1.55, 2.2], 46, [0.12, -0.03], { fov: 60, shift: [0, 0.05] }),
  step(TERRACE + HOLD, H2 + 0.5, [9.7, 1.6, 6.0], [-6.0, 1.5, 2.2], 46, [0.12, -0.03], { fov: 60, shift: [0, 0.05] }),
  step(0.415, 16.9, [3.0, 1.3, 13.0], [0.5, 1.9, 2.0], 50, [0, 0.02]),
  step(POOL - HOLD, H3 - 0.1, [-6.2, 1.55, 14.3], [2.6, 1.95, 2.0], 52, [0.1, -0.03], { fov: 64, shift: [0, 0.02] }),
  step(POOL + HOLD, H3 + 0.1, [-5.4, 1.55, 14.5], [2.8, 1.95, 2.0], 52, [0.1, -0.03], { fov: 64, shift: [0, 0.02] }),
  // through the open door
  step(0.6, 19.95, [5.6, 1.5, 4.6], [3.4, 1.45, -4.0], 54, [0, 0]),
  step(LIVING - HOLD, H4 - 0.05, [8.75, 1.45, -5.1], [-1.0, 1.25, -0.1], 56, [0, 0], { fov: 68, shift: [0, 0] }),
  step(LIVING + HOLD, H4 + 0.05, [8.9, 1.45, -5.2], [-1.0, 1.25, 0.9], 56, [0, 0], { fov: 68, shift: [0, 0] }),
  step(0.8, 20.7, [6.4, 1.5, 0.4], [-4.0, 1.4, 3.0], 52, [0, 0]),
  step(DUSK - HOLD, H5 - 0.02, [11.4, 1.6, 16.2], [-5.6, 1.9, 1.6], 44, [0, 0], { pos: [11.5, 1.6, 17.5], look: [-0.5, 1.9, 3], fov: 56, shift: [0, -0.04] }),
  step(1, H5 + 0.02, [11.6, 1.65, 17.0], [-5.6, 1.9, 1.8], 44, [0, 0], { pos: [11.6, 1.6, 17.8], look: [-0.5, 1.9, 3], fov: 56, shift: [0, -0.04] }),
];

/** Monotone cubic through one number of all steps: smooth, without overshooting at the places where it lingers. */
function curve(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const m = ys.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const [a, b] = [d[i - 1], d[i]];
    if (a * b <= 0) return 0;
    const [h0, h1] = [xs[i] - xs[i - 1], xs[i + 1] - xs[i]];
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / a + w1 / b);
  });
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i += 1;
    const h = xs[i + 1] - xs[i];
    const t = clamp((x - xs[i]) / h);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

const xs = WALK.map((s) => s.at);
const read = (get: (s: Step) => number) => curve(xs, WALK.map(get));
const pose = (of: (s: Step) => Required<Pose>) => {
  const [px, py, pz] = [0, 1, 2].map((i) => read((s) => of(s).pos[i]));
  const [lx, ly, lz] = [0, 1, 2].map((i) => read((s) => of(s).look[i]));
  const fov = read((s) => of(s).fov);
  const [sx, sy] = [0, 1].map((i) => read((s) => of(s).shift[i]));
  return (p: number, out: Required<Pose>) => {
    out.pos = [px(p), py(p), pz(p)];
    out.look = [lx(p), ly(p), lz(p)];
    out.fov = fov(p);
    out.shift = [sx(p), sy(p)];
  };
};
const wide = pose((s) => s);
const tall = pose((s) => ({ pos: s.tall?.pos ?? s.pos, look: s.tall?.look ?? s.look, fov: s.tall?.fov ?? s.fov * 1.22, shift: s.tall?.shift ?? [0, s.shift[1]] }));
// right at a stop it is exactly the hour that its caption names
const hours = [...WALK.map((s) => [s.at, s.hour]), ...STOPS.map((at, i) => [at, STOP_HOURS[i]]).slice(1)].sort((a, b) => a[0] - b[0]);
const hour = curve(hours.map((h) => h[0]), hours.map((h) => h[1]));

/** Camera and hour at a scroll progress of 0..1. */
export function walk(progress: number, view: View): number {
  const p = clamp(progress);
  wide(p, view as Required<Pose>);
  tall(p, (view.portrait ??= {}) as Required<Pose>);
  return hour(p);
}

/** Turns the view direction instead of the position: looking around, for places inside and close to walls. */
export function lookAround(view: View, yaw: number, pitch: number): void {
  const turn = (p: Partial<Pose>) => {
    const [pos, look] = [p.pos!, p.look!];
    const [x, z] = [look[0] - pos[0], look[2] - pos[2]];
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const d = Math.hypot(x, z);
    p.look = [pos[0] + x * c + z * s, look[1] + d * Math.tan(pitch), pos[2] + z * c - x * s];
  };
  turn(view);
  if (view.portrait) turn(view.portrait);
}

export const nearestStop = (p: number): number => STOPS.reduce((best, s, i) => (Math.abs(s - p) < Math.abs(STOPS[best] - p) ? i : best), 0);
