/**
 * Places in the NOIR dining room, in metres: x across (4.5 = windows), y up,
 * z along the room (7 = entrance, -7 = bar). Shared by the scene and the page,
 * so no three.js in here.
 */
export type SeatId = 'window' | 'bar' | 'niche' | 'middle' | 'two';
export const SEAT_IDS: SeatId[] = ['window', 'bar', 'niche', 'middle', 'two'];

export type V3 = [number, number, number];

export interface Pose {
  pos: V3;
  look: V3;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Lens shift in picture heights; keeps upright lines upright. */
  shift?: [number, number];
  /** Distance of the sharpest point. */
  focus: number;
  /** Blur of the far distance in pixels of a 900 px high picture. */
  blur?: number;
  /** Upright screens: 1 = the view moves up when the text needs more room than usual, 0 = it stays. */
  lift?: number;
  /** 1 = framed like the poster: cut off at the same edges and moved aside by the same amount. */
  cut?: number;
  /** Values for upright screens. */
  portrait?: Partial<Omit<Pose, 'portrait'>>;
}

export interface Seat extends Pose {
  /** Middle of the table (or the place at the bar): x, z, and the radius that is lit when it is chosen. */
  spot: [number, number, number];
  /** Corner of the walking route the seat is reached from. */
  gate: string;
  /** Degrees the visitor turns to look at this table from the entrance. */
  glance?: number;
}

export const SEATS: Record<SeatId, Seat> = {
  window: {
    pos: [2.34, 1.2, 1.99], look: [4.5, 1.07, 1.86], fov: 50, shift: [0.24, 0.12], focus: 1.05, blur: 6,
    portrait: { pos: [2.2, 1.22, 1.98], look: [4.5, 0.95, 1.8], fov: 66, shift: [0, 0.2], focus: 1.1 },
    spot: [3.3, 1.95, 1.15], gate: 'b', glance: 16,
  },
  bar: {
    pos: [0.03, 1.34, -4.28], look: [0.02, 1.28, -7], fov: 46, shift: [0.2, 0.03], focus: 1.3, blur: 4,
    portrait: { pos: [0.03, 1.36, -4.2], look: [0.05, 1.16, -7], fov: 62, shift: [0, 0.2] },
    spot: [0.03, -4.7, 1.6], gate: 'f',
  },
  niche: {
    pos: [-4.26, 1.2, -0.65], look: [0, 0.98, -0.95], fov: 50, shift: [0.22, 0.1], focus: 1.4, blur: 6,
    portrait: { pos: [-4.28, 1.22, -0.62], look: [0, 0.78, -0.57], fov: 66, shift: [0, 0.2] },
    spot: [-3.39, -0.65, 1.15], gate: 'w2', glance: -14,
  },
  middle: {
    pos: [0.36, 1.22, 0.42], look: [-1.05, 0.98, -2.2], fov: 48, shift: [0.24, 0.07], focus: 1.6, blur: 6,
    portrait: { pos: [0.36, 1.24, 0.46], look: [-0.95, 0.95, -2.2], fov: 66, shift: [0, 0.2] },
    spot: [-0.3, -0.55, 1.5], gate: 'c',
  },
  two: {
    pos: [-0.54, 1.2, 3.68], look: [2.4, 0.96, 4.06], fov: 50, shift: [0.2, 0.1], focus: 1.2, blur: 6,
    portrait: { pos: [-0.6, 1.22, 3.7], look: [2.4, 0.86, 3.98], fov: 66, shift: [0, 0.2] },
    spot: [0.42, 3.95, 1.15], gate: 'a2',
  },
};

/** Corners of the aisles and the ways between them. d and f keep 1.2 m from the blossoms at [1.42, -3.05]. */
export const ROUTE: { nodes: Record<string, [number, number]>; ways: [string, string][] } = {
  nodes: {
    a: [1.75, 4.9],
    a2: [-0.95, 5.35],
    b: [2.08, 2.5],
    c: [1.75, -0.4],
    d: [0.72, -1.95],
    f: [0.05, -2.85],
    g: [-1.95, -3.1],
    w2: [-1.98, -0.65],
    w1: [-1.98, 2.7],
  },
  ways: [['a', 'a2'], ['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'f'], ['f', 'g'], ['g', 'w2'], ['w2', 'w1'], ['w1', 'a2']],
};
