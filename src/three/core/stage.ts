import { NoToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer } from 'three';
import { Governor } from './governor';
import { PointerInput } from './input';
import type { Quality, SceneInstance, SceneModule, StageInput, StageMode } from './types';
import { nextFrame, texturesOf } from './util';

/** Highest canvas resolution per tier; the governor may go lower. */
export const MAX_DPR: Record<Quality, number> = { high: 1.75, medium: 1.5, low: 1.25 };
const MIN_DPR: Record<Quality, number> = { high: 0.8, medium: 0.75, low: 0.75 };
/** Most pixels a canvas starts with: a big 4K window does not need all of its own. */
const MAX_AREA: Record<Quality, number> = { high: 6.4e6, medium: 4.2e6, low: 2.2e6 };

/**
 * Resolution to start with. Strong graphics on an ordinary screen draw a little
 * finer than the screen, so that thin bright lines (trims, highlights) do not break into dots.
 */
const startDpr = (quality: Quality, width: number, height: number): number => {
  const screen = window.devicePixelRatio || 1;
  const finer = quality === 'high' ? Math.min(1.35, Math.sqrt(3.2e6 / (width * height))) : 1;
  return Math.min(Math.max(screen, finer), MAX_DPR[quality], Math.sqrt(MAX_AREA[quality] / (width * height)));
};

export interface StageConfig {
  quality: Quality;
  mode: StageMode;
  interactive: boolean;
  reducedMotion: boolean;
  /** Element that receives drags; defaults to the stage. */
  surface?: HTMLElement;
  /** Tall element around a pinned stage; feeds input.track. */
  track?: HTMLElement;
  /** No frame loop; frames are stepped by hand (3D lab, posters). */
  manual?: boolean;
}

export interface Stage<A> {
  api: A;
  instance: SceneInstance<A>;
  renderer: WebGLRenderer;
  canvas: HTMLCanvasElement;
  invalidate(): void;
  /** Manual mode: advance and draw one frame. */
  step(dt: number, time: number, input?: Partial<StageInput>): void;
  dispose(): void;
}

export function createRenderer(canvas: HTMLCanvasElement, quality: Quality, keep = false): WebGLRenderer {
  const renderer = new WebGLRenderer({
    canvas,
    // medium and high draw through the Film pass, which has its own MSAA target
    antialias: quality === 'low',
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: keep,
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // the check makes the page wait for the compiler
  return renderer;
}

/** Runs one scene in one canvas inside `el`. */
export async function createStage<A>(el: HTMLElement, module: SceneModule<A>, config: StageConfig): Promise<Stage<A>> {
  const { quality, reducedMotion } = config;
  const canvas = document.createElement('canvas');
  canvas.className = 'stage__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = createRenderer(canvas, quality, config.manual);

  let width = Math.max(1, el.clientWidth);
  let height = Math.max(1, el.clientHeight);
  const maxDpr = config.manual ? window.devicePixelRatio : startDpr(quality, width, height);

  let raf = 0;
  let drawing = false; // inside a frame; it decides itself whether another one follows
  let awake = 0; // frames are needed until this timestamp (reduced motion)
  let ready = false; // nothing is drawn before the shaders are compiled
  let visible = true;
  let still = false;
  let last = 0;
  let time = 0;
  let disposed = false;
  let instance: SceneInstance<A>;

  const invalidate = () => {
    awake = performance.now() + (still ? 5000 : 1400);
    if (ready && !raf && !drawing && !disposed && visible && !config.manual) {
      last = 0;
      raf = requestAnimationFrame(tick);
    }
  };

  instance = await module.create({ renderer, quality, mode: config.mode, reducedMotion, width, height, invalidate });
  const pointer = new PointerInput(el, config.surface ?? el, config.interactive, invalidate, (x, y) => {
    instance.tap?.(x, y);
    invalidate();
  });

  const applySize = () => {
    renderer.setPixelRatio(governor.dpr);
    renderer.setSize(width, height, false);
    instance.resize(width, height, governor.dpr);
  };
  /** Hold the frame and redraw only when the page scrolls or something is used. */
  const hold = () => {
    if (still || reducedMotion) return;
    still = true;
    el.classList.add('is-still');
    window.addEventListener('scroll', invalidate, { passive: true });
    invalidate();
  };
  const governor = new Governor(maxDpr, MIN_DPR[quality], applySize, hold);
  const draw = () => {
    renderer.info.reset();
    if (instance.render) instance.render();
    else renderer.render(instance.scene, instance.camera);
  };

  instance.setup?.(renderer);
  applySize();

  function tick(now: number): void {
    raf = 0;
    if (disposed || !visible) return;
    // 120 to 240 Hz screens: every other frame is plenty and halves the power draw.
    if (last && now - last < 11) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const ms = last ? now - last : 16;
    last = now;
    if (!reducedMotion && !still) governor.frame(ms); // may resize and so clear the canvas: always before drawing
    drawing = true;
    try {
      // Where frames take long, a camera flight still has to arrive in time: several small steps per picture.
      for (let left = Math.min(still ? 0.25 : 0.05, ms / 1000); left > 0; left -= 0.05) {
        const dt = Math.min(0.05, left);
        if (!reducedMotion) time += dt;
        instance.update(dt, time, pointer.update(dt, config.track));
      }
      draw();
    } finally {
      drawing = false;
    }
    const loop = reducedMotion || still ? now < awake || pointer.active : true;
    if (loop) raf = requestAnimationFrame(tick);
  }

  const start = () => {
    if (!ready || raf || disposed || config.manual) return;
    last = 0;
    governor.restart();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const resizer = new ResizeObserver(() => {
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    if (w === width && h === height) return;
    width = w;
    height = h;
    if (!config.manual) governor.limit(startDpr(quality, w, h));
    applySize();
    if (config.manual || !ready) return;
    instance.update(0, time, pointer.state);
    draw();
  });
  resizer.observe(el);

  // Switched on in the system settings while the page is open.
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onLessMotion = () => lessMotion.matches && hold();

  let onScreen = true;
  const refresh = () => {
    const next = onScreen && document.visibilityState === 'visible';
    if (next === visible) return;
    visible = next;
    if (visible) start();
    else stop();
  };
  const watcher = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    refresh();
  });
  if (!config.manual) {
    watcher.observe(el);
    document.addEventListener('visibilitychange', refresh);
    lessMotion.addEventListener('change', onLessMotion);
    if (reducedMotion) window.addEventListener('scroll', invalidate, { passive: true });
  }

  /** Uncover the canvas once it holds a picture. */
  const show = () =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!disposed && !renderer.getContext().isContextLost()) el.classList.add('is-live');
      }),
    );

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    stop();
    el.classList.remove('is-live');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    instance.setup?.(renderer);
    applySize();
    if (!ready) return;
    awake = performance.now() + 4000;
    start();
    show();
  });

  // Send the textures to the graphics card one per frame and compile the shaders in the
  // background, so that the page stays smooth; then draw once and only then show the canvas.
  if (!config.manual) {
    for (const texture of texturesOf(instance.scene)) {
      renderer.initTexture(texture);
      await nextFrame();
    }
  }
  instance.update(0, time, pointer.state);
  renderer.setRenderTarget(instance.target ?? null);
  await renderer.compileAsync(instance.scene, instance.camera).catch(() => undefined);
  renderer.setRenderTarget(null);
  draw();
  el.querySelector('.stage__canvas')?.remove();
  const poster = el.querySelector('.stage__poster');
  if (poster) poster.after(canvas);
  else el.prepend(canvas);
  show();
  if (reducedMotion) awake = performance.now() + 400;
  ready = true;
  start();

  return {
    api: instance.api,
    instance,
    renderer,
    canvas,
    invalidate,
    step(dt, t, input) {
      Object.assign(pointer.state, input);
      time = t;
      instance.update(dt, t, pointer.state);
      draw();
    },
    dispose() {
      disposed = true;
      stop();
      resizer.disconnect();
      watcher.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      lessMotion.removeEventListener('change', onLessMotion);
      window.removeEventListener('scroll', invalidate);
      pointer.dispose();
      instance.dispose();
      renderer.dispose();
      canvas.remove();
      el.classList.remove('is-live');
    },
  };
}
