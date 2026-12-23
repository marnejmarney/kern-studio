import type { Material, Mesh, Object3D, Texture } from 'three';

export const clamp = (x: number, min = 0, max = 1): number => Math.min(max, Math.max(min, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => t * t * (3 - 2 * t);
export const smoothstep = (a: number, b: number, x: number): number => smooth(clamp((x - a) / (b - a)));
export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);

/** Frame-rate independent easing towards a target. */
export const damp = (from: number, to: number, lambda: number, dt: number): number =>
  lerp(from, to, 1 - Math.exp(-lambda * dt));

/** Small deterministic random generator, so that every visit looks the same. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** All textures used below an object, each once. */
export function texturesOf(root: Object3D): Texture[] {
  const found = new Set<Texture>();
  const collect = (value: unknown) => {
    const texture = value as Texture | null;
    if (texture?.isTexture && !texture.isRenderTargetTexture && texture.image) found.add(texture);
  };
  root.traverse((object) => {
    const { material } = object as Mesh;
    (Array.isArray(material) ? material : [material]).forEach((m?: Material) => {
      if (!m) return;
      Object.values(m).forEach(collect);
      const { uniforms } = m as Material & { uniforms?: Record<string, { value: unknown }> };
      if (uniforms) Object.values(uniforms).forEach((u) => collect(u?.value));
    });
  });
  return [...found];
}

/** Free geometries, materials and textures below an object. */
export function disposeDeep(root: Object3D): void {
  root.traverse((object) => {
    const mesh = object as Mesh;
    mesh.geometry?.dispose();
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as (Material | undefined)[];
    materials.forEach((material) => {
      if (!material) return;
      Object.values(material).forEach((value) => {
        if (value && (value as Texture).isTexture) (value as Texture).dispose();
      });
      material.dispose();
    });
  });
}
