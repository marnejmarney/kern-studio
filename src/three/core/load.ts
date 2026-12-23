import {
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const textures = new TextureLoader();

/**
 * Loads a model made by scripts/models/optimize.mjs. Pass a bundled URL:
 *   import carUrl from '@/assets/models/automotive/car.glb?url';
 */
export const loadModel = (url: string): Promise<GLTF> => gltf.loadAsync(url);

export interface TextureOptions {
  /** false for data maps (roughness, normals, masks). */
  color?: boolean;
  repeat?: [number, number];
  anisotropy?: number;
  /** UV layer the texture uses. */
  channel?: number;
}

export async function loadTexture(url: string, options: TextureOptions = {}): Promise<Texture> {
  const texture = await textures.loadAsync(url);
  texture.colorSpace = options.color === false ? NoColorSpace : SRGBColorSpace;
  texture.flipY = false; // same convention as glTF
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = options.anisotropy ?? 4;
  texture.channel = options.channel ?? 0;
  if (options.repeat) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(...options.repeat);
  }
  return texture;
}

/**
 * Light baked in Blender by scripts/models/kern_blender.py. The image stores
 * irradiance / pi divided by `peak`, sRGB encoded, on the second UV layer.
 */
export function applyLightmap(material: MeshStandardMaterial, texture: Texture, peak: number, strength = 1): void {
  texture.colorSpace = SRGBColorSpace;
  texture.channel = 1;
  material.lightMap = texture;
  material.lightMapIntensity = peak * Math.PI * strength;
  material.needsUpdate = true;
}
