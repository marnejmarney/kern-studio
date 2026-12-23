import { NoToneMapping, type WebGLRenderer } from 'three';
import { Governor } from './governor';
import { createRenderer } from './stage';
import type { Quality, SceneInstance, SceneModule, StageInput } from './types';
import { clamp, damp, nextFrame, texturesOf } from './util';

/**
 * Several scenes, one WebGL context. Each frame is drawn in a hidden canvas and
 * copied into the 2D canvas of its card, so a card that is not in front simply
 * keeps its last frame, and a scene can be thrown away without a visible trace.
 */
export interface GalleryCard {
  /** The card's .stage element with the poster; the canvas goes in here. */
  el: HTMLElement;
  scene: () => Promise<SceneModule<unknown>>;
}

export interface GalleryConfig {
  quality: Quality;
  /** Scenes drawn per frame (the ones that take up most of the screen). */
  moving: number;
  /** Scenes kept in memory. */
  alive: number;
  minDpr: number;
  maxDpr: number;
}

interface Slot extends GalleryCard {
  canvas: HTMLCanvasElement | null;
  context: CanvasRenderingContext2D | null;
  instance: SceneInstance | null;
  failed: boolean;
  /** Canvas size the scene was last told about. */
  size: string;
  time: number;
  /** Share of the card that is on screen, 0..1. */
  seen: number;
  /** Distance of the card's centre from the centre of the screen, in screen widths or heights. */
  far: number;
  aimX: number;
  aimY: number;
  input: StageInput;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createGallery(root: HTMLElement, cards: GalleryCard[], config: GalleryConfig): { dispose(): void; renderer: WebGLRenderer } {
  const source = document.createElement('canvas');
  const renderer = createRenderer(source, config.quality);
  const slots: Slot[] = cards.map((card) => ({
    ...card,
    canvas: null,
    context: null,
    instance: null,
    failed: false,
    size: '',
    time: 0,
    seen: 0,
    far: 9,
    aimX: 0,
    aimY: 0,
    input: { px: 0, py: 0, dragX: 0, dragY: 0, dragging: false, scroll: 0, track: 0 },
  }));

  let owner: SceneInstance | null = null;
  let raf = 0;
  let last = 0;
  let running = false;
  let ended = false;
  let loading = false;
  let mouseX = -1;
  let mouseY = -1;

  const governor = new Governor(
    clamp(window.devicePixelRatio || 1, config.minDpr, config.maxDpr),
    0.75,
    () => undefined, // picked up by take()
    () => end(),
  );

  /** Hand the shared renderer over to one scene. */
  const take = (slot: Slot, instance: SceneInstance) => {
    const width = Math.max(1, slot.el.clientWidth);
    const height = Math.max(1, slot.el.clientHeight);
    const { dpr } = governor;
    if (Math.floor(width * dpr) !== source.width || Math.floor(height * dpr) !== source.height) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
    }
    if (owner !== instance) {
      owner = instance;
      renderer.toneMapping = NoToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.shadowMap.enabled = false;
      renderer.shadowMap.autoUpdate = true;
      renderer.setClearColor(0x000000, 1);
      renderer.autoClear = true;
      instance.setup?.(renderer);
    }
    const size = `${width}x${height}@${dpr}`;
    if (slot.size !== size) {
      slot.size = size;
      instance.resize(width, height, dpr);
    }
  };

  const draw = (slot: Slot, dt: number) => {
    const instance = slot.instance!;
    take(slot, instance);
    slot.time += dt;
    slot.input.px = damp(slot.input.px, slot.aimX, 5, dt);
    slot.input.py = damp(slot.input.py, slot.aimY, 5, dt);
    instance.update(dt, slot.time, slot.input);
    renderer.info.reset();
    if (instance.render) instance.render();
    else renderer.render(instance.scene, instance.camera);
    const canvas = slot.canvas!;
    if (canvas.width !== source.width || canvas.height !== source.height) {
      canvas.width = source.width;
      canvas.height = source.height;
    }
    slot.context!.drawImage(source, 0, 0);
  };

  /** Where the cards are. The camera of each scene leans with its card, like a view through a window. */
  const measure = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    slots.forEach((slot) => {
      const r = slot.el.getBoundingClientRect();
      const w = Math.min(r.right, vw) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      slot.seen = w > 0 && h > 0 ? (w * h) / Math.max(1, r.width * r.height) : 0;
      const offset = (r.left + r.width / 2 - vw / 2) / vw;
      slot.far = Math.hypot(offset, (r.top + r.height / 2 - vh / 2) / vh);
      const over = mouseX >= r.left && mouseX <= r.right && mouseY >= r.top && mouseY <= r.bottom;
      const mx = over ? ((mouseX - r.left) / r.width) * 2 - 1 : 0;
      slot.aimX = clamp(mx * 0.7 - offset * 1.3, -1.2, 1.2);
      slot.aimY = over ? 1 - ((mouseY - r.top) / r.height) * 2 : 0;
    });
  };

  const drop = (slot: Slot) => {
    if (owner === slot.instance) owner = null;
    slot.instance?.dispose();
    slot.instance = null;
  };

  /** Loads the nearest missing scene; one at a time, so that the page stays smooth. */
  const load = async () => {
    if (loading || ended || !running) return;
    const missing = slots.filter((s) => !s.instance && !s.failed).sort((a, b) => a.far - b.far)[0];
    if (!missing) return;
    const alive = slots.filter((s) => s.instance);
    if (alive.length >= config.alive) {
      const furthest = alive.sort((a, b) => b.far - a.far)[0];
      if (missing.seen < 0.15 || furthest.seen > 0 || furthest.far <= missing.far) return;
      drop(furthest);
    }
    loading = true;
    try {
      await prepare(missing);
    } catch (error) {
      console.warn('[3D] A card keeps its still image.', error);
      missing.failed = true;
      drop(missing);
    }
    loading = false;
    await pause(120);
    void load();
  };

  const prepare = async (slot: Slot) => {
    const { el } = slot;
    const module = await slot.scene();
    if (ended) return;
    const instance = await module.create({
      renderer,
      quality: config.quality,
      mode: 'preview',
      reducedMotion: false,
      width: Math.max(1, el.clientWidth),
      height: Math.max(1, el.clientHeight),
      invalidate: () => undefined,
    });
    // Building it (reflection maps) may have changed the renderer: whoever draws next sets it up again.
    owner = null;
    slot.size = '';
    // Textures go to the graphics card one per frame, so that scrolling stays smooth.
    for (const texture of texturesOf(instance.scene)) {
      if (ended) return instance.dispose();
      renderer.initTexture(texture);
      await nextFrame();
    }
    if (ended) return instance.dispose();
    take(slot, instance);
    instance.update(0, slot.time, slot.input);
    renderer.setRenderTarget(instance.target ?? null);
    const compiled = renderer.compileAsync(instance.scene, instance.camera);
    renderer.setRenderTarget(null);
    await compiled.catch(() => undefined);
    if (ended) return instance.dispose();
    slot.instance = instance;
    if (!slot.canvas) {
      slot.canvas = document.createElement('canvas');
      slot.canvas.className = 'stage__canvas';
      slot.canvas.setAttribute('aria-hidden', 'true');
      slot.context = slot.canvas.getContext('2d', { alpha: false });
    }
    draw(slot, 0);
    if (!slot.canvas.isConnected) {
      el.querySelector('.stage__poster')?.after(slot.canvas);
      requestAnimationFrame(() => el.classList.add('is-live'));
    }
  };

  function tick(now: number): void {
    raf = 0;
    if (!running || ended) return;
    if (last && now - last < 11) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const ms = last ? now - last : 16;
    last = now;
    measure();
    const live = slots.filter((s) => s.instance && s.seen > 0.12).sort((a, b) => b.seen - a.seen).slice(0, config.moving);
    live.forEach((slot) => {
      try {
        draw(slot, Math.min(0.05, ms / 1000));
      } catch (error) {
        console.warn('[3D] A card keeps its still image.', error);
        slot.failed = true;
        drop(slot);
        slot.el.classList.remove('is-live');
      }
    });
    if (live.length && !loading) governor.frame(ms);
    if (!loading && slots.some((s) => !s.instance && !s.failed)) void load();
    raf = requestAnimationFrame(tick);
  }

  let near = false;
  const refresh = () => {
    const next = near && document.visibilityState === 'visible' && !ended;
    if (next === running) return;
    running = next;
    if (running) {
      last = 0;
      governor.restart();
      measure();
      raf = requestAnimationFrame(tick);
    } else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const watcher = new IntersectionObserver(
    (entries) => {
      near = entries[entries.length - 1].isIntersecting;
      refresh();
    },
    { rootMargin: '120% 0px' },
  );
  watcher.observe(root);
  document.addEventListener('visibilitychange', refresh);

  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    mouseX = e.clientX;
    mouseY = e.clientY;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });

  /** Stop for good; the cards keep the last frame they showed. */
  function end(): void {
    if (ended) return;
    ended = true;
    refresh();
    running = false;
    if (raf) cancelAnimationFrame(raf);
    watcher.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('pointermove', onPointer);
    slots.forEach(drop);
    renderer.dispose();
  }
  // The graphics card was restarted: the small canvases are empty as well, so show the still images again.
  source.addEventListener('webglcontextlost', () => {
    end();
    slots.forEach((slot) => {
      slot.el.classList.remove('is-live');
      slot.canvas?.remove();
    });
  });

  return { dispose: end, renderer };
}
