import { ACESFilmicToneMapping, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three';
import { Film } from '@/three/core/film';
import { applyLightmap, loadModel, loadTexture } from '@/three/core/load';
import { CameraRig } from '@/three/core/rig';
import { captureEnvironment } from '@/three/core/studio';
import type { SceneContext, SceneInstance } from '@/three/core/types';
import { disposeDeep } from '@/three/core/util';
import roomUrl from './room.glb?url';
import lightUrl from './light.webp?url';

export async function create({ renderer, quality }: SceneContext): Promise<SceneInstance<{ view(name: string, s?: number): void }>> {
  const [model, light] = await Promise.all([loadModel(roomUrl), loadTexture(lightUrl)]);
  const scene = new Scene();
  scene.add(model.scene);
  model.scene.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (m) applyLightmap(m, light, 0.301);
  });
  scene.environment = captureEnvironment(renderer, scene, [0, 1.2, 0.6]);
  const camera = new PerspectiveCamera(42, 1, 0.1, 40);
  const rig = new CameraRig(camera, {
    hero: { pos: [2.2, 1.6, 3.4], look: [0, 1.0, -0.6], fov: 42 },
    close: { pos: [1.2, 1.2, 1.2], look: [0.2, 0.9, -0.6], fov: 30, shift: [0.25, 0] },
  }, 'hero');
  const film = quality === 'low' ? null : new Film(renderer, { threshold: 1.2 });
  return {
    scene,
    camera,
    setup(r) {
      r.toneMapping = ACESFilmicToneMapping;
      r.toneMappingExposure = 3;
    },
    resize(w, h, dpr) {
      rig.resize(w, h);
      film?.resize(w, h, dpr);
    },
    update(dt, time, input) {
      rig.yaw = input.dragX;
      rig.update(dt, time, input);
    },
    render: film ? () => film.render(scene, camera) : undefined,
    target: film?.output,
    dispose() {
      film?.dispose();
      disposeDeep(scene);
    },
    api: { view: (name, s) => rig.go(name, s) },
  };
}
