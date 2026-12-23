/**
 * Entry point for pages. It stays tiny and never imports three.js itself: the
 * 3D code is fetched only when the device can run it, the page has finished
 * loading and the stage is close to the screen. Until then (or for good, on
 * devices without WebGL) the poster image rendered from the same scene shows.
 */
import type { Stage } from './core/stage';
import type { Quality, SceneModule, StageMode } from './core/types';

export interface BootOptions<A> {
  /** Must be a literal dynamic import: () => import('@/three/automotive/scene') */
  scene: () => Promise<SceneModule<A>>;
  mode?: StageMode;
  interactive?: boolean;
  surface?: HTMLElement;
  track?: HTMLElement;
  /** How far before the viewport loading starts. */
  margin?: string;
}

declare global {
  interface Window {
    /** Only filled when the URL has ?stage=..., for tests. */
    __stages?: Stage<unknown>[];
  }
}

const forced = (): string | null => new URLSearchParams(window.location.search).get('stage');

const saveData = (): boolean =>
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

let cached: Quality | null | undefined;

/** A free first guess for the layout of a page. Only pickQuality() really asks the graphics card. */
export const may3d = (): boolean =>
  cached !== undefined ? Boolean(cached) : forced() !== 'off' && !saveData() && 'WebGL2RenderingContext' in window;

/**
 * Picks a quality tier, or null when the poster should stay. `?stage=off|low|medium|high` overrides it.
 * Waking the graphics card takes a few ms on a calm page, but up to half a second while it still loads.
 */
export function pickQuality(): Quality | null {
  if (cached !== undefined) return cached;
  cached = detect();
  return cached;
}

function detect(): Quality | null {
  const wanted = forced();
  if (wanted === 'off') return null;
  if (wanted === 'low' || wanted === 'medium' || wanted === 'high') return wanted;
  if (saveData()) return null;
  const nav = navigator as Navigator & { deviceMemory?: number };

  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  // Every Mac reports "Apple GPU"; only those with Apple's own chip know this texture format.
  const oldMac = /apple/i.test(gpu) && !gl.getExtension('WEBGL_compressed_texture_astc');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(gpu)) return null;

  const phone = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 620;
  const memory = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  // Safari reports few cores on every iPhone, so go by the system there: iOS 17 needs an A12 chip or newer.
  if (phone && /apple/i.test(gpu)) return /OS (9|1[0-6])_/.test(nav.userAgent) ? 'low' : 'medium';
  if (phone) return memory <= 3 || cores <= 4 || /powervr (?!d)|mali-(t|g3|g5\d\b)|adreno.{0,6}(5\d\d|61\d)/i.test(gpu) ? 'low' : 'medium';
  if (memory <= 4 || cores <= 4 || oldMac) return 'medium';
  // Firefox hides the exact model: "HD 3200" and "R9 200" stand for almost every AMD chip there.
  return /intel|radeon\(tm\) (graphics|vega)|vega \d|radeon (hd 3200|r9 200)|mali|adreno/i.test(gpu) ? 'medium' : 'high';
}

const pageLoaded = (): Promise<void> =>
  new Promise((resolve) => {
    if (document.readyState === 'complete') resolve();
    else window.addEventListener('load', () => resolve(), { once: true });
  });

/** The still image is on the screen. Asking the graphics card earlier would delay it. */
const painted = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

const idle = (): Promise<void> =>
  new Promise((resolve) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 600 });
    else setTimeout(resolve, 120);
  });

/** Resolves when the element comes within `margin` of the screen. */
export const near = (el: HTMLElement, margin: string): Promise<void> =>
  new Promise((resolve) => {
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        resolve();
      },
      { rootMargin: margin },
    );
    io.observe(el);
  });

/** The page has loaded and the browser has nothing more urgent to do. */
export const pageReady = async (): Promise<void> => {
  await pageLoaded();
  await idle();
};

/** The still image stays: there is nothing to turn, so the stage is an ordinary picture. */
const keepPoster = (el: HTMLElement): null => {
  el.classList.remove('is-loading', 'is-live');
  el.classList.add('is-poster');
  ['tabindex', 'role', 'aria-label'].forEach((name) => el.removeAttribute(name));
  return null;
};

/** Resolves with the scene's controls, or null when the poster stays. */
export async function bootStage<A>(el: HTMLElement, options: BootOptions<A>): Promise<Stage<A> | null> {
  await painted();
  if (!may3d()) return keepPoster(el);
  try {
    await Promise.all([pageLoaded(), near(el, options.margin ?? '300px')]);
    await idle();
    const quality = pickQuality();
    if (!quality) return keepPoster(el);
    el.classList.add('is-loading');
    const [{ createStage }, module] = await Promise.all([import('./core/stage'), options.scene()]);
    const stage = await createStage(el, module, {
      quality,
      mode: options.mode ?? 'hero',
      interactive: options.interactive ?? false,
      surface: options.surface,
      track: options.track,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    el.classList.remove('is-loading');
    if (forced()) (window.__stages ??= []).push(stage as Stage<unknown>);
    return stage;
  } catch (error) {
    console.warn('[3D] Showing the still image instead.', error);
    return keepPoster(el);
  }
}
