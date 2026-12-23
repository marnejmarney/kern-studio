import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderTarget,
  type ColorRepresentation,
  type Material,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { precompile } from './precompile';
import type { V3 } from './rig';

/** A light panel that only exists in reflections and ambient light. */
export interface Softbox {
  pos: V3;
  /** Point the panel faces. Default: the origin. */
  look?: V3;
  size: [number, number];
  color?: ColorRepresentation;
  /** Radiance; 1 is paper white, light panels sit around 5 to 40. */
  power: number;
  /** Softness of the edges, 0 (hard) .. 1. */
  feather?: number;
}

export interface StudioOptions {
  /** Colours of the surroundings from below to above. */
  ground?: ColorRepresentation;
  horizon?: ColorRepresentation;
  sky?: ColorRepresentation;
  /** Face size of the reflection map; mirror-like paint wants 512 or 1024. */
  size?: number;
  /** Point the reflections are captured from. */
  position?: V3;
}

const skyMaterial = (options: StudioOptions = {}) =>
  new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      a: { value: new Color(options.ground ?? 0x050505) },
      b: { value: new Color(options.horizon ?? 0x0b0b0b) },
      c: { value: new Color(options.sky ?? 0x080808) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'varying vec3 vP; uniform vec3 a, b, c; void main(){ float y = vP.y; vec3 k = y < 0.0 ? mix(b, a, pow(-y, 0.5)) : mix(b, c, pow(y, 0.5)); gl_FragColor = vec4(k, 1.0); }',
  });

const panelMaterial = (box: Pick<Softbox, 'color' | 'power' | 'feather'>) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: 2,
    uniforms: {
      tint: { value: new Color(box.color ?? 0xffffff).multiplyScalar(box.power) },
      feather: { value: Math.max(0.001, box.feather ?? 0.25) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'varying vec2 vUv; uniform vec3 tint; uniform float feather; void main(){ vec2 d = min(vUv, 1.0 - vUv) * 2.0; float m = smoothstep(0.0, feather, d.x) * smoothstep(0.0, feather, d.y); gl_FragColor = vec4(tint, m); }',
  });

/** The materials three.js itself uses to blur a reflection map. It makes them on first use and has no public way to ask for them. */
function blurMaterials(renderer: WebGLRenderer): Material[] {
  const found = new Set<Material>();
  try {
    const generator = new PMREMGenerator(renderer) as unknown as {
      _cubeMapGenerator: { render: (target: unknown, lod: number, material: Material) => void };
      _setSize(size: number): void;
      _getSourceTarget(): unknown;
      _allocateTarget(): unknown;
      _applyPMREM(target: unknown): void;
    };
    generator._cubeMapGenerator.render = (_target, _lod, material) => void found.add(material);
    generator._setSize(256);
    generator._getSourceTarget();
    generator._applyPMREM(generator._allocateTarget());
  } catch {
    // Another version of three.js: the page waits for the compiler a moment longer, nothing else changes.
  }
  return [...found];
}

const warmed = new WeakMap<WebGLRenderer, Promise<Material[]>>();

/**
 * Await this before studioEnvironment() or captureEnvironment(): it prepares
 * their shaders in the background, otherwise the first map stops the page for a
 * quarter of a second. Kept for all maps made with this renderer.
 */
export async function warmStudio(renderer: WebGLRenderer): Promise<void> {
  let ready = warmed.get(renderer);
  if (!ready) {
    const materials = [skyMaterial(), panelMaterial({ power: 1 }), ...blurMaterials(renderer)];
    const target = new WebGLRenderTarget(1, 1);
    ready = precompile(renderer, materials, new PlaneGeometry(1, 1), target).then(() => materials);
    warmed.set(renderer, ready);
  }
  await ready;
}

/**
 * Builds a reflection and ambient-light map from a few light panels, so that no
 * HDR photo has to be downloaded. Use the result as scene.environment.
 */
export function studioEnvironment(renderer: WebGLRenderer, boxes: Softbox[], options: StudioOptions = {}): Texture {
  const scene = new Scene();
  scene.add(new Mesh(new SphereGeometry(60, 48, 32), skyMaterial(options)));
  boxes.forEach((box) => {
    const panel = new Mesh(new PlaneGeometry(box.size[0], box.size[1]), panelMaterial(box));
    panel.position.set(...box.pos);
    panel.lookAt(new Vector3(...(box.look ?? [0, 0, 0])));
    scene.add(panel);
  });

  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, 0.1, 200, {
    size: options.size ?? 256,
    position: new Vector3(...(options.position ?? [0, 0, 0])),
  });
  generator.dispose();
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    (mesh.material as ShaderMaterial).dispose();
  });
  return target.texture;
}

/** Captures an existing scene as its own reflection map, e.g. a lit interior. */
export function captureEnvironment(renderer: WebGLRenderer, scene: Scene, position: V3, size = 256, near = 0.1, far = 60): Texture {
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, near, far, { size, position: new Vector3(...position) });
  generator.dispose();
  return target.texture;
}
