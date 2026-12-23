import {
  ACESFilmicToneMapping,
  CanvasTexture,
  Color,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  MultiplyBlending,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  type Material,
  type Object3D,
} from 'three';
import { Film } from '@/three/core/film';
import { loadModel } from '@/three/core/load';
import { CameraRig } from '@/three/core/rig';
import { studioEnvironment } from '@/three/core/studio';
import type { SceneContext, SceneInstance } from '@/three/core/types';
import { disposeDeep } from '@/three/core/util';

/**
 * Neutral photo studio for judging a car model (lab only). Materials are set
 * by name, see "Car model contract" in scripts/3d-lab/README.md.
 *   --view front34,side,rear34,front,rear,top,wheel,lamp,tail,cabin
 *   --api paint:silver    black | graphite | silver | red | white
 *   --api lights:false
 */
type Api = { view(name: string, seconds?: number): void; paint(name: string): void; lights(on: boolean): void };

const PAINTS: Record<string, [number, number, number]> = {
  black: [0x050506, 0.35, 0.4],
  graphite: [0x2b2d31, 0.7, 0.38],
  silver: [0x9da1a6, 0.85, 0.32],
  red: [0x6d0a0c, 0.4, 0.4],
  white: [0xd9dad8, 0.05, 0.45],
};

export const carViewer =
  (url: string) =>
  async ({ renderer, quality }: SceneContext): Promise<SceneInstance<Api>> => {
    const { scene: car } = await loadModel(url);
    const scene = new Scene();
    scene.background = new Color(0x4a4d52);
    scene.add(car);
    scene.environment = studioEnvironment(
      renderer,
      [
        { pos: [0, 5, 0], size: [3.4, 9], power: 7, feather: 0.3 },
        { pos: [8, 3.2, 0], size: [13, 2.2], power: 3.6, feather: 0.5, look: [0, 0.9, 0] },
        { pos: [-8, 3.2, 0], size: [13, 2.2], power: 3.6, feather: 0.5, look: [0, 0.9, 0] },
        { pos: [3.2, 2.6, 9], size: [6, 1.5], power: 4.2, feather: 0.5, look: [0, 0.8, 0] },
        { pos: [-3, 2.8, -9], size: [6, 1.6], power: 4.2, feather: 0.5, look: [0, 0.8, 0] },
      ],
      { ground: 0x17181a, horizon: 0x5a5d62, sky: 0x1a1b1e, size: 512, position: [0, 0.8, 0] },
    );

    const paint = new MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.03 });
    const lampFront = new MeshStandardMaterial({ color: 0x111111, emissive: 0xeaf2ff });
    const lampRear = new MeshStandardMaterial({ color: 0x140202, emissive: 0xff1408 });
    const byName: Record<string, Material> = {
      Paint: paint,
      Glass: new MeshPhysicalMaterial({ color: 0x06080a, roughness: 0.02, transparent: true, opacity: 0.72, depthWrite: false }),
      LampLens: new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.12, depthWrite: false }),
      Trim: new MeshStandardMaterial({ color: 0x060606, roughness: 0.28 }),
      Plastic: new MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.62 }),
      Carbon: new MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.08 }),
      Chrome: new MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.12 }),
      Metal: new MeshStandardMaterial({ color: 0x77797c, metalness: 1, roughness: 0.38 }),
      Rim: new MeshStandardMaterial({ color: 0x3a3c40, metalness: 1, roughness: 0.3 }),
      Rubber: new MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.82 }),
      Disc: new MeshStandardMaterial({ color: 0x8c8e92, metalness: 1, roughness: 0.42 }),
      Caliper: new MeshPhysicalMaterial({ color: 0xb08a4a, roughness: 0.4, clearcoat: 0.6 }),
      Interior: new MeshStandardMaterial({ color: 0x141414, roughness: 0.75 }),
      InteriorAccent: new MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.6 }),
      Mirror: new MeshStandardMaterial({ color: 0xdfe3e6, metalness: 1, roughness: 0.02 }),
      LampFront: lampFront,
      LampRear: lampRear,
      Dark: new MeshBasicMaterial({ color: 0x020202 }),
    };
    const unknown = new Set<string>();
    car.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const own = mesh.material as Material;
      const set = byName[own.name.replace(/\.\d+$/, '')];
      if (set) mesh.material = set;
      else unknown.add(own.name);
      if (mesh.geometry.getAttribute('color')) (mesh.material as MeshStandardMaterial).vertexColors = true;
    });
    if (unknown.size) console.warn(`car viewer: materials outside the contract keep their own look: ${[...unknown].join(', ')}`);

    const floor = new Mesh(new PlaneGeometry(40, 40), new MeshStandardMaterial({ color: 0x55585d, roughness: 0.5 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    // Soft contact shadow.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 256, 256);
    g.filter = 'blur(14px)';
    g.fillStyle = 'rgba(0,0,0,0.92)';
    g.beginPath();
    g.roundRect(48, 34, 160, 188, 34);
    g.fill();
    const shadow = new Mesh(
      new PlaneGeometry(2.9, 5.6),
      new MeshBasicMaterial({ map: new CanvasTexture(c), blending: MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.004;
    scene.add(shadow);

    const camera = new PerspectiveCamera(28, 1, 0.05, 80);
    const rig = new CameraRig(
      camera,
      {
        front34: { pos: [3.9, 1.15, 5.9], look: [0, 0.55, 0.1], fov: 28 },
        side: { pos: [9.2, 0.95, 0], look: [0, 0.6, 0], fov: 28 },
        rear34: { pos: [3.9, 1.35, -5.9], look: [0, 0.6, -0.1], fov: 28 },
        front: { pos: [0, 0.75, 8], look: [0, 0.6, 0], fov: 22 },
        rear: { pos: [0, 0.85, -8], look: [0, 0.6, 0], fov: 22 },
        top: { pos: [0.01, 9, 0], look: [0, 0, 0], fov: 32 },
        high: { pos: [4.6, 3.4, 5], look: [0, 0.4, 0], fov: 28 },
        wheel: { pos: [3.1, 0.62, 2.5], look: [0.8, 0.36, 1.32], fov: 24 },
        lamp: { pos: [1.9, 0.95, 4.1], look: [0.6, 0.6, 1.9], fov: 24 },
        tail: { pos: [1.8, 1.05, -4.1], look: [0.45, 0.72, -2], fov: 24 },
        cabin: { pos: [2.9, 1.65, 1.6], look: [0, 0.95, -0.2], fov: 26 },
      },
      'front34',
    );
    rig.parallax = [0, 0];
    const film = quality === 'low' ? null : new Film(renderer, { threshold: 1.4, bloom: 0.3, vignette: 0.25, grain: 0.012 });
    const api: Api = {
      view: (name, seconds) => rig.go(name, seconds),
      paint(name) {
        const [color, metal, rough] = PAINTS[name] ?? PAINTS.black;
        paint.color.set(color);
        paint.metalness = metal;
        paint.roughness = rough;
      },
      lights(on) {
        lampFront.emissiveIntensity = on ? 6 : 0;
        lampRear.emissiveIntensity = on ? 3.5 : 0.04;
      },
    };
    api.paint('black');
    api.lights(true);
    return {
      scene,
      camera,
      setup(r) {
        r.toneMapping = ACESFilmicToneMapping;
        r.toneMappingExposure = 1;
      },
      resize(w, h, dpr) {
        rig.resize(w, h);
        film?.resize(w, h, dpr);
      },
      update(dt, time, input) {
        rig.yaw = input.dragX;
        rig.pitch = input.dragY;
        rig.update(dt, time, input);
      },
      render: film ? () => film.render(scene, camera) : undefined,
      target: film?.output,
      dispose() {
        film?.dispose();
        disposeDeep(scene);
      },
      api,
    };
  };
