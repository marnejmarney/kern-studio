import type { Texture, WebGLRenderer } from 'three';
import type { V3 } from '../core/rig';
import { studioEnvironment } from '../core/studio';
import { clamp, easeInOut, lerp, smoothstep } from '../core/util';
import { PANELS } from './glsl';
import type { Shared } from './materials';

/**
 * The studio: a handful of light panels that exist only in reflections. Their
 * places are given relative to the camera (x to the right, z towards it), so
 * that one good light stays good while the camera walks around the car and the
 * car turns between the lights.
 */
export interface Panel {
  pos: V3;
  /** Point it faces. */
  look?: V3;
  /** Direction of its long side. */
  long?: V3;
  size: [number, number];
  /** Softness of the edges in metres: along, across. */
  soft?: [number, number];
  power: number;
  tint?: V3;
  /** Slow drift in metres: along, across. */
  sway?: [number, number];
  /** Light spilling onto the wall around it: strength, reach along, above and below. */
  glow?: [number, number, number, number];
  /** 1: moves with the camera, 0: fixed to the car's room. */
  follow?: number;
  /** 1: streams past as if the car were driving (needs follow: 0). */
  run?: number;
}

export interface LightState {
  panels: Panel[];
  /** Quiet light of the room. */
  env: number;
  /** Lit floor as the body sees it: radius and radiance. */
  pool: [number, number];
  /** Soft light lying behind the car: it only shows in the lower rear. */
  low?: number;
  /** Glow of the backdrop behind the car. */
  back: number;
  /** How much of the panels shows in the polished floor. */
  gloss: number;
  /** Light of the room on the floor. */
  floor?: number;
}

const FIELDS = 25;
const OFF: Panel = { pos: [0, 5, 0], size: [1, 1], power: 0 };
/** Length of the tunnel the streaming panels run through. */
const TUNNEL = 21;

function pack(state: LightState): Float32Array {
  const out = new Float32Array(PANELS * FIELDS + 7);
  for (let i = 0; i < PANELS; i++) {
    const p = state.panels[i] ?? OFF;
    out.set(
      [
        ...p.pos,
        ...(p.look ?? [0, 0.6, 0]),
        ...(p.long ?? [1, 0, 0]),
        ...p.size,
        ...(p.soft ?? [0.6, 0.2]),
        p.power,
        ...(p.tint ?? [1, 1, 1]),
        ...(p.sway ?? [0.25, 0.12]),
        p.follow ?? 1,
        ...(p.glow ?? [0, 1, 1, 1]),
        p.run ?? 0,
      ],
      i * FIELDS,
    );
  }
  out.set([state.env, state.pool[0], state.pool[1], state.back, state.gloss, state.floor ?? 1, state.low ?? 0], PANELS * FIELDS);
  return out;
}

export class LightRig {
  /** Extra factor per panel and for the room, driven by the opening. */
  readonly gain = new Float32Array(PANELS).fill(1);
  room = 1;
  /** Offset per panel in metres (x, y, z). */
  readonly shift = new Float32Array(PANELS * 3);
  /** Metres driven; moves the streaming panels. */
  travel = 0;
  /** All panels are the same light tube, side by side on one wall (see SHEET in glsl.ts). */
  sheet = false;
  back = 0;
  gloss = 0;
  floor = 1;
  private readonly now: Float32Array;
  private from: Float32Array;
  private to: Float32Array;
  private t = 1;
  private seconds = 1;

  constructor(
    private readonly shared: Shared,
    start: LightState,
  ) {
    this.now = pack(start);
    this.from = this.now.slice();
    this.to = this.now.slice();
  }

  go(state: LightState, seconds: number): void {
    this.from = this.now.slice();
    this.to = pack(state);
    this.seconds = Math.max(0.001, seconds);
    this.t = seconds > 0 ? 0 : 1;
    if (seconds <= 0) this.now.set(this.to);
  }

  update(dt: number, time: number, yaw: number): void {
    const { now, from, to, shared } = this;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      const k = easeInOut(this.t);
      for (let i = 0; i < now.length; i++) now[i] = lerp(from[i], to[i], k);
    }
    const pc = shared.uPc.value;
    const pu = shared.uPu.value;
    const pv = shared.uPv.value;
    const pl = shared.uPl.value;
    const pg = shared.uPg.value;
    const pn = shared.uPn.value;
    const po = shared.uPo.value;
    for (let i = 0; i < PANELS; i++) {
      const o = i * FIELDS;
      const q = i * 4;
      const angle = yaw * now[o + 19];
      const s = Math.sin(angle);
      const c = Math.cos(angle);
      const turn = (x: number, z: number): [number, number] => [x * c + z * s, z * c - x * s];
      // facing direction, long and short axis
      const dx = now[o + 3] - now[o];
      const dy = now[o + 4] - now[o + 1];
      const dz = now[o + 5] - now[o + 2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      const [nx, nz] = turn(dx / dl, dz / dl);
      const ny = dy / dl;
      let [ux, uz] = turn(now[o + 6], now[o + 8]);
      let uy = now[o + 7];
      const along = ux * nx + uy * ny + uz * nz;
      ux -= nx * along;
      uy -= ny * along;
      uz -= nz * along;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul;
      uy /= ul;
      uz /= ul;
      // The short axis points upwards, so that "above" and "below" mean the same on every wall.
      const up = nz * ux - nx * uz < 0 ? -1 : 1;
      const vx = (ny * uz - nz * uy) * up;
      const vy = (nz * ux - nx * uz) * up;
      const vz = (nx * uy - ny * ux) * up;
      const a = Math.sin(time * 0.17 + i * 2.1) * now[o + 17];
      const b = Math.sin(time * 0.23 + i * 1.3) * now[o + 18];

      // Streaming: from far in front to far behind, dimmed where it starts and ends.
      const run = now[o + 24];
      let power = now[o + 13] * this.gain[i];
      let stream = 0;
      if (run > 0.001) {
        const phase = (((i * 0.37 * TUNNEL + this.travel) % TUNNEL) + TUNNEL) % TUNNEL;
        stream = (TUNNEL * 0.36 - phase) * run; // the flanks see mostly what is already behind
        const seen = smoothstep(0, 3.5, phase) * smoothstep(TUNNEL, TUNNEL - 5, phase);
        power *= lerp(1, seen, run);
      }
      const [px, pz] = turn(now[o] + this.shift[i * 3], now[o + 2] + this.shift[i * 3 + 2] + stream);
      pc[q] = px + ux * a + vx * b;
      pc[q + 1] = now[o + 1] + this.shift[i * 3 + 1] + uy * a + vy * b;
      pc[q + 2] = pz + uz * a + vz * b;
      pc[q + 3] = now[o + 12];
      // What the shader would otherwise work out again for every pixel.
      const fx = uy * vz - uz * vy;
      const fy = uz * vx - ux * vz;
      const fz = ux * vy - uy * vx;
      pn[q] = fx;
      pn[q + 1] = fy;
      pn[q + 2] = fz;
      pn[q + 3] = pc[q] * fx + pc[q + 1] * fy + pc[q + 2] * fz;
      po[i * 2] = pc[q] * ux + pc[q + 1] * uy + pc[q + 2] * uz;
      po[i * 2 + 1] = pc[q] * vx + pc[q + 1] * vy + pc[q + 2] * vz;
      pu[q] = ux;
      pu[q + 1] = uy;
      pu[q + 2] = uz;
      pu[q + 3] = now[o + 9] / 2;
      pv[q] = vx;
      pv[q + 1] = vy;
      pv[q + 2] = vz;
      pv[q + 3] = now[o + 10] / 2;
      pl[q] = now[o + 14] * power;
      pl[q + 1] = now[o + 15] * power;
      pl[q + 2] = now[o + 16] * power;
      pl[q + 3] = now[o + 11];
      pg[q] = now[o + 20];
      pg[q + 1] = 1 / now[o + 21] ** 2;
      pg[q + 2] = 1 / now[o + 22] ** 2;
      pg[q + 3] = 1 / now[o + 23] ** 2;
    }
    const same = (list: Float32Array, size: number, k: number) => {
      for (let i = 1; i < PANELS; i++) if (Math.abs(list[i * size + k] - list[k]) > 1e-3) return false;
      return true;
    };
    this.sheet = same(po, 2, 0) && same(pc, 4, 3) && same(pv, 4, 3) && [0, 1, 2, 3].every((k) => [pn, pu, pl, pg].every((list) => same(list, 4, k)));
    const g = PANELS * FIELDS;
    shared.uEnvGain.value = now[g] * this.room;
    shared.uPool.value.set(now[g + 1], now[g + 2] * this.room);
    shared.uLow.value.x = now[g + 6] * this.room;
    this.back = now[g + 3] * clamp(this.room);
    this.gloss = now[g + 4];
    this.floor = now[g + 5];
  }
}

/** The dim rest of the room: soft light from above, darkness below. */
export const roomLight = (renderer: WebGLRenderer): Texture =>
  studioEnvironment(
    renderer,
    [
      { pos: [0, 6, 0], size: [5, 9], power: 1.6, feather: 0.9 },
      // The lower walls: this is what the sides of the body show, a grey that keeps the shape readable.
      { pos: [8, 1.7, 0], size: [15, 3.2], power: 1.25, feather: 0.9, look: [0, 1.2, 0] },
      { pos: [-8, 1.7, 0], size: [15, 3.2], power: 1.25, feather: 0.9, look: [0, 1.2, 0] },
      { pos: [0, 1.7, 9], size: [11, 3], power: 1.1, feather: 0.9, look: [0, 1.2, 0] },
      { pos: [0, 1.7, -9], size: [11, 3], power: 1.1, feather: 0.9, look: [0, 1.2, 0] },
    ],
    { ground: 0x020202, horizon: 0x0a0a0b, sky: 0x08080a, size: 256, position: [0, 0.7, 0] },
  );

/* The panels keep their places in every state, so that one light can turn into the next:
   0 behind the car, 1 left wall, 2 right wall, 3 above, 4 behind the camera, 5 the travelling band. */

const ring = (over: Partial<Record<number, Partial<Panel>>> = {}): Panel[] => {
  const base: Panel[] = [
    { pos: [0.4, 2.2, -7.4], long: [1, 0, 0], size: [10, 0.5], soft: [2.5, 0.26], power: 5.5, tint: [0.93, 0.97, 1.03], sway: [0.8, 0.25], glow: [0.1, 2, 0.5, 1.5] },
    { pos: [-6.5, 2.3, -1.2], long: [0, 0, 1], size: [9.5, 0.34], soft: [1.8, 0.1], power: 12, sway: [0.6, 0.2], glow: [0.18, 2.5, 0.35, 1.25] },
    { pos: [6.5, 2.3, -1.6], long: [0, 0, 1], size: [10, 0.34], soft: [1.8, 0.1], power: 12, sway: [0.6, 0.2], glow: [0.18, 2.5, 0.35, 1.25] },
    { pos: [0, 4.6, 1], long: [1, 0, 0], size: [7, 0.7], soft: [2, 0.4], power: 5, sway: [0.5, 0.35], glow: [0.13, 2.5, 3.4, 1.4] },
    { pos: [0, 2.4, 8], long: [1, 0, 0], size: [9, 0.4], soft: [2.4, 0.2], power: 8, sway: [0.6, 0.2], glow: [0.28, 2.8, 0.5, 1.4] },
    { pos: [0, 2.7, 0], look: [0, 0, 0], long: [1, 0, 0], size: [7, 0.55], soft: [1.4, 0.2], power: 0, follow: 0, sway: [0, 0], glow: [0.05, 1.5, 0.8, 0.8] },
  ];
  return base.map((p, i) => ({ ...p, ...over[i] }));
};

const HERO: LightState = { env: 0.5, pool: [3.2, 0.13], back: 1, gloss: 0.08, panels: ring() };

export const LIGHTS: Record<string, LightState> = {
  hero: HERO,
  // A soft light lies low behind the car, or its fins and exhausts would drown in the dark.
  rear: { ...HERO, low: 0.75 },
  wheel: {
    ...HERO,
    env: 0.7,
    panels: ring({
      2: { pos: [5.2, 2.2, 1], size: [6, 0.7], power: 11 },
      4: { pos: [1.5, 3, 7], size: [6, 1], soft: [2, 0.5], power: 6 },
    }),
  },
  // The scan brings its own light; the studio steps back.
  diagnostics: { env: 0.34, pool: [3.4, 0.05], back: 0.5, gloss: 0.1, floor: 0.3, panels: ring({ 1: { power: 7 }, 2: { power: 8 }, 3: { power: 2.5 }, 4: { power: 4 } }) },
  // A ceiling of light tubes, as in a room where paint is corrected; floor and walls go dark.
  detailing: {
    env: 0.5,
    pool: [3, 0.05],
    back: 0,
    gloss: 0.1,
    floor: 0,
    panels: [-2, -1, 0, 1, 2, 3].map((n) => ({
      pos: [0, 2.6, -2.6 - n * 1.15] as V3,
      look: [0, 0, -2.6 - n * 1.15] as V3,
      long: [1, 0, 0] as V3,
      size: [5.4, 0.1] as [number, number],
      soft: [0.3, 0.035] as [number, number],
      power: 9,
      follow: 0,
      sway: [0, 0.1] as [number, number],
      glow: [0.06, 0.4, 0.3, 0.3] as Panel['glow'],
    })),
  },
  // Lamps of a tunnel stream past; between them a weak wall of light keeps the door readable.
  performance: {
    env: 0.5,
    pool: [5, 0.2],
    back: 0.5,
    gloss: 0.3,
    panels: [
      { pos: [0, 2.2, -7.4], long: [1, 0, 0], size: [10, 0.4], soft: [2.5, 0.26], power: 3, glow: [0.1, 2, 1, 1] },
      { pos: [5.4, 2.1, 0], look: [0, 0.6, 0], long: [0, 0, 1], size: [3, 0.3], soft: [0.9, 0.24], power: 11, follow: 0, run: 1, sway: [0, 0], glow: [0.12, 1.4, 0.4, 1.2] },
      { pos: [5.4, 2.1, 0], look: [0, 0.6, 0], long: [0, 0, 1], size: [3, 0.3], soft: [0.9, 0.24], power: 11, follow: 0, run: 1, sway: [0, 0], glow: [0.12, 1.4, 0.4, 1.2] },
      { pos: [6, 1.7, -3.5], long: [0, 0, 1], size: [11, 0.24], soft: [2.6, 0.2], power: 1.3, sway: [0.5, 0.1], glow: [0.4, 3.4, 0.7, 1.7] },
      { pos: [2.4, 2.1, 6.6], long: [1, 0, 0], size: [7, 0.5], soft: [2, 0.3], power: 8, glow: [0.24, 2.6, 0.6, 1.9] },
      { pos: [0, 3.6, 0], look: [0, 0, 0], long: [1, 0, 0], size: [5, 0.3], soft: [0.8, 0.1], power: 10, follow: 0, run: 1, sway: [0, 0], glow: [0.05, 1, 0.8, 0.8] },
    ],
  },
};
