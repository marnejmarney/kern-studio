/**
 * Live 3D in the four portfolio cards on the homepage. Like boot.ts this file
 * stays tiny: three.js and the scenes are fetched only when the section comes
 * close, and never on devices where the rendered still images are the better choice.
 */
import { near, pageReady, pickQuality } from './boot';
import type { SceneModule } from './core/types';

const scenes = import.meta.glob<SceneModule<unknown>>('./*/scene.ts');

/** Finds the cards by their data-scene="<folder in src/three>". */
export async function bootGallery(
  root: HTMLElement,
  find = (name: string): (() => Promise<SceneModule<unknown>>) | undefined => scenes[`./${name}/scene.ts`],
): Promise<void> {
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (lessMotion.matches) return;
  const cards = [...root.querySelectorAll<HTMLElement>('[data-scene]')].flatMap((el) => {
    const scene = find(el.dataset.scene!);
    return scene ? [{ el, scene }] : [];
  });
  if (!cards.length) return;

  await pageReady();
  await near(root, '120% 0px');
  const quality = pickQuality();
  if (!quality || quality === 'low') return;
  const phone = window.matchMedia('(pointer: coarse)').matches;
  try {
    const { createGallery } = await import('./core/gallery');
    // The cards are small, so the medium tier looks the same as high and loads less.
    const { dispose } = createGallery(root, cards, {
      quality: 'medium',
      moving: quality === 'high' ? 2 : 1,
      alive: phone ? 2 : 4,
      // Drawn finer than an ordinary screen: in a small picture thin bright lines would break into dots.
      minDpr: phone ? 1 : 1.5,
      maxDpr: 1.75,
    });
    lessMotion.addEventListener('change', () => lessMotion.matches && dispose());
  } catch (error) {
    console.warn('[3D] The cards keep their still images.', error);
  }
}
