import { Camera, Mesh, Scene, type BufferGeometry, type Material, type WebGLRenderer, type WebGLRenderTarget } from 'three';

/**
 * Compiles materials side by side in the background. Drawing with a material
 * the graphics driver has not seen yet makes the whole page wait for it, one
 * material after another; after this call the first draw is instant.
 *
 * `geometry` is what they will be drawn with, `target` the kind of texture they
 * draw into (null for the screen); both are part of what gets compiled.
 */
export async function precompile(renderer: WebGLRenderer, materials: Material[], geometry: BufferGeometry, target: WebGLRenderTarget | null = null): Promise<void> {
  const scene = new Scene();
  materials.forEach((material) => scene.add(new Mesh(geometry, material)));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  const ready = renderer.compileAsync(scene, new Camera());
  renderer.setRenderTarget(before);
  await ready.catch(() => undefined);
}
