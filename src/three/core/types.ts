import type { PerspectiveCamera, Scene, WebGLRenderTarget, WebGLRenderer } from 'three';

/**
 * high    desktop with a real graphics card
 * medium  integrated graphics and modern phones
 * low     older phones; no post-processing, simplest lighting
 */
export type Quality = 'high' | 'medium' | 'low';

/** hero: the full experience on a concept page. preview: a card on the homepage. */
export type StageMode = 'hero' | 'preview';

export interface StageInput {
  /** Eased pointer position over the stage, -1..1 (x to the right, y up). */
  px: number;
  py: number;
  /** Accumulated drag in radians, with inertia. */
  dragX: number;
  dragY: number;
  dragging: boolean;
  /** 0 while the stage sits at the top of the viewport, 1 once it has scrolled out above. */
  scroll: number;
  /** 0..1 progress through the tall track element of a pinned stage (0 without a track). */
  track: number;
}

export interface SceneContext {
  renderer: WebGLRenderer;
  quality: Quality;
  mode: StageMode;
  reducedMotion: boolean;
  width: number;
  height: number;
  /** Ask for new frames after a change made from outside the loop. */
  invalidate(): void;
}

export interface SceneInstance<A = unknown> {
  scene: Scene;
  camera: PerspectiveCamera;
  /**
   * Renderer state this scene depends on: tone mapping, exposure, clear colour,
   * shadow settings. Called before the first frame and again whenever the scene
   * takes over a renderer that it shares with other scenes (homepage cards).
   */
  setup?(renderer: WebGLRenderer): void;
  resize(width: number, height: number, dpr: number): void;
  /** dt in seconds (clamped); time in seconds since the scene started. */
  update(dt: number, time: number, input: StageInput): void;
  /** Draw the frame. Defaults to renderer.render(scene, camera). */
  render?(): void;
  /**
   * The HDR target render() draws the scene into (film.output). Shaders are
   * compiled for it in the background before the first frame; without it they
   * would compile a second time, and the page would stutter.
   */
  target?: WebGLRenderTarget;
  /** Click or tap without a drag, in normalised device coordinates. */
  tap?(x: number, y: number): void;
  dispose(): void;
  /** Page-facing controls (camera views, paint colours, day and night, ...). */
  api: A;
}

/** Every scene lives in src/three/<name>/scene.ts and exports `create`. */
export interface SceneModule<A = unknown> {
  create(ctx: SceneContext): Promise<SceneInstance<A>>;
}
