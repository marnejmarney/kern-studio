import { BufferGeometry, CanvasTexture, Float32BufferAttribute, LinearFilter, Mesh, NoColorSpace, type ShaderMaterial } from 'three';
import { clamp } from '../core/util';

const soft = (x: number, k: number) => k * Math.log1p(Math.exp(clamp(x / k, -40, 40)));
const step3 = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Height of the garden at Blender coordinates (y runs into the slope). Same formula as in real-estate.py. */
export function terrain(x: number, y: number): number {
  let front = -3.25 - 0.075 * soft(5.5 - x, 1.5) - 0.17 * soft(-19.5 - y, 2) - 0.0016 * soft(-24 - y, 2) ** 2;
  front += 0.1 * Math.sin(x * 0.31 + 0.7) * Math.sin(y * 0.27) * step3(8, 2, x);
  const back = 0.05 + 0.26 * soft(y - 11, 2) + 0.02 * x * step3(9, 20, y);
  return front + (back - front) * step3(-10.5, 11, y);
}

/** Places covered by the house, the steps and the forecourt: x0, x1, y0, y1. */
const FOOT = [
  [-12.95, 6.6, -8.95, 9],
  [6.3, 10.6, -16.4, 9],
  [10.6, 19.15, -9.2, 9],
  [6.25, 28.9, -23.35, -9],
  [10.6, 28.9, -23.35, -2.4],
  [1.6, 5.8, 8, 12.3],
];

function lines(lo: number, hi: number, near: [number, number], fine: number, edges: number[]): number[] {
  const out = [...edges];
  for (let v = lo; v <= hi; ) {
    if (!edges.some((e) => Math.abs(e - v) < fine * 0.45)) out.push(v);
    const away = Math.max(near[0] - v, v - near[1], 0);
    v += fine + away * 0.16;
  }
  return out.sort((a, b) => a - b);
}

export function groundMesh(material: ShaderMaterial, fine: number): Mesh {
  const xs = lines(-75, 75, [-20, 12], fine, FOOT.flatMap((f) => [f[0], f[1]]));
  const ys = lines(-85, 70, [-24, 13], fine, FOOT.flatMap((f) => [f[2], f[3]]));
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  xs.forEach((x) =>
    ys.forEach((y) => {
      const e = 0.2;
      const nx = (terrain(x - e, y) - terrain(x + e, y)) / (2 * e);
      const ny = (terrain(x, y - e) - terrain(x, y + e)) / (2 * e);
      const l = Math.hypot(nx, ny, 1);
      position.push(x, terrain(x, y), -y);
      normal.push(nx / l, 1 / l, -ny / l);
    }),
  );
  const n = ys.length;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      const my = (ys[j] + ys[j + 1]) / 2;
      if (FOOT.some((f) => mx > f[0] && mx < f[1] && my > f[2] && my < f[3])) continue;
      const a = i * n + j;
      index.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Ground';
  mesh.frustumCulled = false;
  return mesh;
}

/** Where the soil of the planting beds shows, drawn from above. */
export function bedMask(beds: number[][][], area: number[]): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineJoin = 'round';
  g.lineWidth = 5;
  // The beds are drawn beside the picture and only their shadow falls into it: a soft edge in every browser (Safari has no filter here).
  const aside = size * 2;
  g.shadowColor = '#fff';
  g.shadowBlur = 5;
  g.shadowOffsetX = aside;
  beds.forEach((bed) => {
    g.beginPath();
    bed.forEach(([x, y]) => g.lineTo(((x - area[0]) / (area[1] - area[0])) * size - aside, (1 - (y - area[2]) / (area[3] - area[2])) * size));
    g.closePath();
    g.fill();
    g.stroke();
  });
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}
