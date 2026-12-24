import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

type GLTFLoaderCtor = typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader;
type MeshoptDecoderType = Parameters<GLTFLoader['setMeshoptDecoder']>[0];

let cachedLoaderCtorPromise: Promise<GLTFLoaderCtor | null> | null = null;
let cachedMeshoptPromise: Promise<MeshoptDecoderType | null> | null = null;

async function getGltfLoaderCtor(): Promise<GLTFLoaderCtor | null> {
  if (!cachedLoaderCtorPromise) {
    cachedLoaderCtorPromise = import('three/addons/loaders/GLTFLoader.js')
      .then((mod) => mod.GLTFLoader)
      .catch((err) => {
        console.warn('[gltfLoaderFactory] GLTFLoader unavailable:', err);
        return null;
      });
  }
  return cachedLoaderCtorPromise;
}

async function getMeshoptDecoder(): Promise<MeshoptDecoderType | null> {
  if (!cachedMeshoptPromise) {
    cachedMeshoptPromise = import('three/addons/libs/meshopt_decoder.module.js')
      .then(async (mod) => {
        const decoder = mod?.MeshoptDecoder;
        if (!decoder) return null;
        if (decoder.ready) {
          await decoder.ready;
        }
        return decoder as unknown as MeshoptDecoderType;
      })
      .catch((err) => {
        console.warn('[gltfLoaderFactory] MeshoptDecoder unavailable, uncompressed GLBs only:', err);
        return null;
      });
  }
  return cachedMeshoptPromise;
}

/**
 * Creates a GLTFLoader pre-configured with the shared WASM MeshoptDecoder so all scene
 * loaders (58 props, 3D wall shells, Lin Suqiu ghost, Chen Mo FP rigs) seamlessly decode
 * EXT_meshopt_compression + EXT_texture_webp GLBs with zero per-call decoder re-init.
 */
export async function createConfiguredGltfLoader(): Promise<GLTFLoader | null> {
  const [LoaderCtor, meshoptDecoder] = await Promise.all([
    getGltfLoaderCtor(),
    getMeshoptDecoder(),
  ]);
  if (!LoaderCtor) return null;
  const loader = new LoaderCtor();
  if (meshoptDecoder && typeof loader.setMeshoptDecoder === 'function') {
    loader.setMeshoptDecoder(meshoptDecoder);
  }
  return loader;
}
