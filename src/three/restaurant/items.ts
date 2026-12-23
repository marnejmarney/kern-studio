/**
 * Everything that exists more than once: chairs, cloths, tableware, lamps,
 * candles, bottles. Every model is one instanced mesh per level of detail;
 * what stands beside the picture or too far away to be seen is left out.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type Material,
  type Object3D,
  type PerspectiveCamera,
} from 'three';

/** x, y, z, turn, scale, then depending on the model: tile x, y, size in the light map, extras. */
export type Row = number[];

export interface Layout {
  atlas: [number, number];
  tables: Record<string, number>;
  /** x, height of the rim, z, radius of the opening. */
  lamps: number[][];
  items: Record<string, Row[]>;
  /** Columns, see blossoms() in lights.ts. */
  blossoms: number[][];
  street: Street;
}

/** The picture behind the windows (scripts/models/restaurant_street.py): brightness, viewpoint, range in degrees. */
export interface Street {
  peak: number;
  eye: number[];
  longitude: number[];
  latitude: number[];
  /** Street lamps: longitude, latitude and radius in degrees, strength. */
  lights: number[][];
}

export const BAR_LAMPS = [-1.69, 0, 1.69].map((x) => [x, 1.92, -5.15, 0.11]);

/** Objects on this layer also appear in the mirror image of the floor. */
export const MIRROR_LAYER = 1;

export interface CrowdOptions {
  /** Metres up to which the fine model is drawn. */
  near: number;
  /** Metres beyond which nothing is drawn. */
  far?: number;
  mirror?: boolean;
  order?: number;
}

export interface Place {
  row: Row;
  /** Free values for the shader (light map tile, candle position, ...). */
  tile: [number, number, number, number];
  lamp: number[];
}

const nearest = (lamps: number[][], x: number, z: number): number[] =>
  lamps.reduce((best, l) => (Math.hypot(l[0] - x, l[2] - z) < Math.hypot(best[0] - x, best[2] - z) ? l : best));

export function placesOf(layout: Layout, kind: string): Place[] {
  const [w, h] = layout.atlas;
  const lamps = [...layout.lamps, ...BAR_LAMPS];
  return (layout.items[kind] ?? []).map((row) => ({
    row,
    tile: row.length >= 8 ? [row[5] / w, row[6] / h, row[7] / w, row[7] / h] : [0, 0, 0, 0],
    lamp: nearest(lamps, row[0], row[2]),
  }));
}

/** A copy of a loaded geometry that shares its vertex buffers but can carry its own instance data. */
function share(source: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setIndex(source.index);
  Object.entries(source.attributes).forEach(([name, attribute]) => geometry.setAttribute(name, attribute));
  geometry.boundingSphere = source.boundingSphere;
  geometry.boundingBox = source.boundingBox;
  return geometry;
}

const m = new Matrix4();
const local = new Matrix4();
const q = new Quaternion();
const e = new Euler();

export class Crowd {
  readonly group = new Group();
  private readonly levels: InstancedMesh[] = [];
  /** The coarse model once more, for the mirror image in the floor. */
  private image: InstancedMesh | null = null;
  /** Placement of every copy, per level (each model is packed in its own units). */
  private readonly matrices: Float32Array[];
  private readonly tiles: Float32Array;
  private readonly lamps: Float32Array;
  /** Centre and radius of every place. */
  private readonly bounds: Float32Array;
  private readonly count: number;
  private key = -1;

  constructor(
    nodes: (Object3D | undefined)[],
    material: Material,
    places: Place[],
    private readonly options: CrowdOptions,
    /** Height of every copy from row[5] (metres), for candles burned down differently. */
    stretch = false,
  ) {
    this.count = places.length;
    const models = nodes.filter((n): n is Mesh => Boolean(n));
    models.forEach((model) => model.updateMatrixWorld());
    this.matrices = models.map(() => new Float32Array(this.count * 16));
    this.tiles = new Float32Array(this.count * 4);
    this.lamps = new Float32Array(this.count * 4);
    this.bounds = new Float32Array(this.count * 4);
    const first = models[0];
    first.geometry.computeBoundingSphere();
    const ball = first.geometry.boundingSphere!.clone().applyMatrix4(first.matrixWorld);
    places.forEach(({ row, tile, lamp }, i) => {
      const [x, y, z, turn, scale] = row;
      m.compose(new Vector3(x, y, z), q.setFromEuler(e.set(0, turn, 0)), new Vector3(scale, stretch ? row[5] / 0.045 : scale, scale));
      const c = ball.center.clone().applyMatrix4(m);
      this.bounds.set([c.x, c.y, c.z, ball.radius * scale], i * 4);
      models.forEach((model, level) => local.multiplyMatrices(m, model.matrixWorld).toArray(this.matrices[level], i * 16));
      this.tiles.set(tile, i * 4);
      this.lamps.set(lamp, i * 4);
    });
    const copies = (model: Mesh): InstancedMesh => {
      const geometry = share(model.geometry);
      geometry.setAttribute('aTile', new InstancedBufferAttribute(new Float32Array(this.count * 4), 4));
      geometry.setAttribute('aLamp', new InstancedBufferAttribute(new Float32Array(this.count * 4), 4));
      const mesh = new InstancedMesh(geometry, material, this.count);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.renderOrder = options.order ?? 0;
      this.group.add(mesh);
      return mesh;
    };
    this.levels.push(...models.map(copies));
    if (!options.mirror) return;
    if (models.length > 1) {
      this.image = copies(models[models.length - 1]);
      this.image.layers.set(MIRROR_LAYER);
    } else this.levels[0].layers.enable(MIRROR_LAYER);
  }

  /**
   * Chooses what is drawn. `sides` are the left and right limits of the view
   * (two planes: nx, nz, d); things above or below stay, the floor mirrors them.
   */
  choose(eye: Vector3, sides: Float32Array, quality: number): void {
    const { bounds, options, levels, count } = this;
    const coarse = levels.length - 1;
    const near = options.near * quality;
    const far = (options.far ?? 99) * quality;
    let key = 17;
    const lists: number[][] = levels.map(() => []);
    for (let i = 0; i < count; i++) {
      const x = bounds[i * 4], y = bounds[i * 4 + 1], z = bounds[i * 4 + 2], r = bounds[i * 4 + 3];
      if (x * sides[0] + z * sides[1] + sides[2] < -r || x * sides[3] + z * sides[4] + sides[5] < -r) continue;
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z) - r;
      if (d > far) continue;
      const level = d > near ? coarse : 0;
      lists[level].push(i);
      key = (Math.imul(key, 31) + i * 2 + level) | 0;
    }
    if (key === this.key) return;
    this.key = key;
    levels.forEach((mesh, level) => this.fill(mesh, level, lists[level]));
    if (this.image) this.fill(this.image, coarse, lists.flat());
  }

  /** Copies the chosen places to the front of the buffers. */
  private fill(mesh: InstancedMesh, level: number, list: number[]): void {
    const tile = mesh.geometry.getAttribute('aTile') as InstancedBufferAttribute;
    const lamp = mesh.geometry.getAttribute('aLamp') as InstancedBufferAttribute;
    list.forEach((i, k) => {
      (mesh.instanceMatrix.array as Float32Array).set(this.matrices[level].subarray(i * 16, i * 16 + 16), k * 16);
      (tile.array as Float32Array).set(this.tiles.subarray(i * 4, i * 4 + 4), k * 4);
      (lamp.array as Float32Array).set(this.lamps.subarray(i * 4, i * 4 + 4), k * 4);
    });
    mesh.count = list.length;
    mesh.visible = list.length > 0;
    for (const [attribute, size] of [[mesh.instanceMatrix, 16], [tile, 4], [lamp, 4]] as const) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, list.length * size);
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    this.levels.forEach((mesh) => mesh.dispose());
    this.image?.dispose();
  }
}

/** Left and right limits of the view on the floor plan, a little wider than the picture. */
export function viewSides(camera: PerspectiveCamera, out: Float32Array): Float32Array {
  const p = camera.projectionMatrix.elements;
  const w = camera.matrixWorld.elements;
  // Side planes in view space: x * p0 + z * (p8 +- 1) = 0.
  [1, -1].forEach((s, i) => {
    const vx = p[0] * s, vz = p[8] * s - 1;
    const nx = w[0] * vx + w[8] * vz, nz = w[2] * vx + w[10] * vz;
    const l = Math.hypot(nx, nz);
    out[i * 3] = nx / l;
    out[i * 3 + 1] = nz / l;
    out[i * 3 + 2] = -(nx * w[12] + nz * w[14]) / l + 0.15;
  });
  return out;
}

/**
 * What the bottle shapes hold: label area (from, to in metres above the foot),
 * recipes of the shader (0 red wine in green glass, 1 brown glass, 2 whisky,
 * 3 cognac, 4 clear spirit, 5 green glass) and how full they are.
 */
const DRINKS: Record<string, { label?: [number, number]; recipes: number[]; full: [number, number] }> = {
  bordeaux: { label: [0.055, 0.15], recipes: [0, 0, 5], full: [0.78, 0.83] },
  burgundy: { label: [0.045, 0.125], recipes: [0, 5, 0], full: [0.76, 0.81] },
  sparkling: { label: [0.05, 0.12], recipes: [0, 5], full: [0.77, 0.82] },
  whisky: { label: [0.03, 0.13], recipes: [2, 3, 2], full: [0.24, 0.68] },
  gin: { label: [0.035, 0.115], recipes: [4, 5, 4], full: [0.28, 0.62] },
  liqueur: { label: [0.05, 0.13], recipes: [2, 4, 1, 3], full: [0.3, 0.74] },
  decanter: { recipes: [3, 2], full: [0.2, 0.5] },
  amaro: { label: [0.03, 0.105], recipes: [1, 3, 1], full: [0.35, 0.7] },
};

const chance = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** All bottles behind the bar in one mesh; `level` 0 is the fine one. */
export function bottles(layout: Layout, find: (name: string) => Object3D | undefined, material: Material, level: 0 | 1): Mesh {
  const position: number[] = [], normal: number[] = [], look: number[] = [], spot: number[] = [], style: number[] = [], index: number[] = [];
  const v = new Vector3(), n = new Vector3(), place = new Matrix4();
  Object.entries(DRINKS).forEach(([name, { label, recipes, full }]) => {
    const model = (find(`bottle-${name}@${level}`) ?? find(`bottle-${name}`)) as Mesh | undefined;
    if (!model) return;
    model.updateMatrixWorld();
    const { geometry, matrixWorld } = model;
    const P = geometry.getAttribute('position'), N = geometry.getAttribute('normal'), T = geometry.getAttribute('uv');
    const used = new Map<number, number>();
    const order: number[] = [];
    const tri: number[] = [];
    for (let i = 0; i < geometry.index!.count; i++) {
      const k = geometry.index!.getX(i);
      if (!used.has(k)) {
        used.set(k, order.length);
        order.push(k);
      }
      tri.push(used.get(k)!);
    }
    let tall = 0;
    order.forEach((k) => (tall = Math.max(tall, v.fromBufferAttribute(P, k).applyMatrix4(matrixWorld).y)));
    (layout.items[`bottle-${name}`] ?? []).forEach((row) => {
      const [x, y, z, turn, scale, tint, fill] = row;
      const [a, b, c, seed] = [1, 2, 3, 4].map((i) => chance(x + i, y * i));
      const drink = tall * (full[0] + (full[1] - full[0]) * Math.min(1, Math.max(0, (fill - 0.35) / 0.6)));
      const [from, to] = label ?? [0, 0];
      const area = to - from;
      const about = [recipes[tint % recipes.length], drink, from + area * (0.02 + 0.2 * a), to - area * (0.04 + 0.28 * b)];
      const half = label && seed > 0.06 ? 0.125 + 0.1 * c : 0;
      place.compose(new Vector3(x, y, z), q.setFromEuler(e.set(0, turn, 0)), new Vector3(scale, scale, scale));
      const base = position.length / 3;
      order.forEach((k) => {
        v.fromBufferAttribute(P, k).applyMatrix4(matrixWorld);
        const height = v.y;
        v.applyMatrix4(place);
        n.fromBufferAttribute(N, k).transformDirection(place);
        position.push(v.x, v.y, v.z);
        normal.push(n.x, n.y, n.z);
        look.push(...about);
        spot.push((T.getX(k) - 0.5) * 16, height, tall);
        style.push(half, seed);
      });
      tri.forEach((t) => index.push(base + t));
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('aLook', new BufferAttribute(new Float32Array(look), 4));
  geometry.setAttribute('aSpot', new BufferAttribute(new Float32Array(spot), 3));
  geometry.setAttribute('aStyle', new BufferAttribute(new Float32Array(style), 2));
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  const mesh = new Mesh(geometry, material);
  mesh.name = `bottles@${level}`;
  return mesh;
}
