import * as THREE from 'three';

export interface PropModelTemplates {
  doorWood: THREE.Group | null;
  doorIron: THREE.Group | null;
  wardrobeWood: THREE.Group | null;
  lockerIron: THREE.Group | null;
  meterBox: THREE.Group | null;
  lamp: THREE.Group | null;
  breaker: THREE.Group | null;
  /** Deduplicated textures across all loaded GLB prop templates for VRAM pre-upload. */
  textures: readonly THREE.Texture[];
  /** Number of GLB prop templates successfully loaded (0..7). */
  loadedCount: number;
  /** Disposes all shared geometries, materials, and textures owned by the templates. */
  dispose: () => void;
}

const PROP_MODEL_FILES = {
  doorWood: 'prop_door_wood.glb',
  doorIron: 'prop_door_iron.glb',
  wardrobeWood: 'prop_wardrobe_wood.glb',
  lockerIron: 'prop_locker_iron.glb',
  meterBox: 'prop_meterbox_90s.glb',
  lamp: 'prop_lamp_90s.glb',
  breaker: 'prop_breaker_90s.glb',
} as const;

type PropModelKey = keyof typeof PROP_MODEL_FILES;

export const PROP_MODEL_TOTAL_COUNT = Object.keys(PROP_MODEL_FILES).length;

/**
 * Returns true if the geometry belongs to a shared GLB prop template and must NOT
 * be disposed by individual prop instance teardown or floor swaps.
 */
export function isSharedPropGeometry(geometry: THREE.BufferGeometry | null | undefined): boolean {
  return Boolean(geometry?.userData?.sharedPropGeometry);
}

/**
 * Returns true if the material belongs to a shared GLB prop template and must NOT
 * be disposed by individual prop instance teardown or floor swaps.
 */
export function isSharedPropMaterial(material: THREE.Material | null | undefined): boolean {
  return Boolean(material?.userData?.sharedPropMaterial);
}

/**
 * Clones a MeshStandardMaterial found on a GLB node (or its descendants) so an instance
 * can animate color/emissive independently while leaving shared textures untouched.
 * Marks the clone as instance-owned (`sharedPropMaterial = false`) so instance disposal cleans it up.
 */
export function cloneInstanceStandardMaterial(
  root: THREE.Object3D
): THREE.MeshStandardMaterial | null {
  let cloned: THREE.MeshStandardMaterial | null = null;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      const nextMats = obj.material.map((m) => {
        if (m instanceof THREE.MeshStandardMaterial) {
          if (!cloned) {
            cloned = m.clone();
            cloned.userData = { ...cloned.userData, sharedPropMaterial: false };
          }
          return cloned;
        }
        return m;
      });
      obj.material = nextMats;
    } else if (obj.material instanceof THREE.MeshStandardMaterial) {
      if (!cloned) {
        cloned = obj.material.clone();
        cloned.userData = { ...cloned.userData, sharedPropMaterial: false };
      }
      obj.material = cloned;
    }
  });
  return cloned;
}

/**
 * Extracts a named pivot node from a cloned GLB subtree and guarantees it is a THREE.Group
 * mounted directly under `targetParent` with the exact local transform of the source node.
 */
export function extractPivotGroup(
  modelRoot: THREE.Object3D,
  pivotName: string,
  targetParent: THREE.Group
): THREE.Group | null {
  const found = modelRoot.getObjectByName(pivotName);
  if (!found) return null;

  if (found instanceof THREE.Group && found.parent === modelRoot) {
    modelRoot.remove(found);
    targetParent.add(found);
    return found;
  }

  const pivotGroup = new THREE.Group();
  pivotGroup.name = found.name;
  pivotGroup.position.copy(found.position);
  pivotGroup.quaternion.copy(found.quaternion);
  pivotGroup.scale.copy(found.scale);

  if (found instanceof THREE.Mesh) {
    // Source pivot itself carries a mesh: attach it inside the new pivot group at identity offset
    found.parent?.remove(found);
    found.position.set(0, 0, 0);
    found.quaternion.identity();
    found.scale.set(1, 1, 1);
    pivotGroup.add(found);
  } else {
    const children = [...found.children];
    for (const child of children) {
      pivotGroup.add(child);
    }
    found.parent?.remove(found);
  }

  targetParent.add(pivotGroup);
  return pivotGroup;
}

function collectMaterialTextures(
  mat: THREE.Material,
  maxAnisotropy: number,
  textureSet: Set<THREE.Texture>
): void {
  const m = mat as unknown as Record<string, unknown>;
  const mapKeys = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'emissiveMap',
    'aoMap',
    'alphaMap',
    'bumpMap',
  ];
  for (const key of mapKeys) {
    const tex = m[key];
    if (tex instanceof THREE.Texture) {
      tex.anisotropy = maxAnisotropy;
      tex.needsUpdate = true;
      textureSet.add(tex);
    }
  }
}

function prepareTemplateScene(
  root: THREE.Group,
  key: PropModelKey,
  maxAnisotropy: number,
  sharedGeometries: Set<THREE.BufferGeometry>,
  sharedMaterials: Set<THREE.Material>,
  textureSet: Set<THREE.Texture>
): THREE.Group {
  const forceDoubleSide = key === 'wardrobeWood' || key === 'lockerIron';

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) {
      obj.geometry.userData = { ...obj.geometry.userData, sharedPropGeometry: true };
      obj.geometry.computeBoundingSphere();
      sharedGeometries.add(obj.geometry);
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.userData = { ...mat.userData, sharedPropMaterial: true };
      sharedMaterials.add(mat);
      collectMaterialTextures(mat, maxAnisotropy, textureSet);

      if (mat instanceof THREE.MeshStandardMaterial) {
        if (forceDoubleSide) {
          mat.side = THREE.DoubleSide;
        }
        const isGlass =
          mat.transparent ||
          mat.name.toLowerCase().includes('glass') ||
          obj.name.toLowerCase().includes('glass');
        if (isGlass && mat.opacity < 0.75) {
          mat.depthWrite = false;
        }
        mat.needsUpdate = true;
      }
    }
  });

  return root;
}

/**
 * Loads all 7 1990s high-detail GLB architectural props in parallel.
 * Returns null in non-browser (Node/tsx) environments. Individual missing/failed GLBs
 * resolve to null so each prop constructor cleanly falls back to its procedural mesh.
 */
export async function loadPropModelTemplates(
  maxAnisotropy: number,
  baseUrl = './models/'
): Promise<PropModelTemplates | null> {
  if (typeof window === 'undefined') return null;

  let GLTFLoaderCtor: typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader;
  try {
    const mod = await import('three/addons/loaders/GLTFLoader.js');
    GLTFLoaderCtor = mod.GLTFLoader;
  } catch (err) {
    console.warn('[propModels] GLTFLoader unavailable, using procedural props:', err);
    return null;
  }

  const sharedGeometries = new Set<THREE.BufferGeometry>();
  const sharedMaterials = new Set<THREE.Material>();
  const textureSet = new Set<THREE.Texture>();

  const keys = Object.keys(PROP_MODEL_FILES) as PropModelKey[];
  const loadedEntries = await Promise.all(
    keys.map(async (key): Promise<[PropModelKey, THREE.Group | null]> => {
      const url = `${baseUrl}${PROP_MODEL_FILES[key]}`;
      try {
        const loader = new GLTFLoaderCtor();
        const gltf = await loader.loadAsync(url);
        const prepared = prepareTemplateScene(
          gltf.scene,
          key,
          maxAnisotropy,
          sharedGeometries,
          sharedMaterials,
          textureSet
        );
        return [key, prepared];
      } catch (err) {
        console.warn(`[propModels] ${PROP_MODEL_FILES[key]} unavailable, falling back to procedural:`, err);
        return [key, null];
      }
    })
  );

  const byKey = Object.fromEntries(loadedEntries) as Record<PropModelKey, THREE.Group | null>;
  const loadedCount = keys.reduce((acc, k) => acc + (byKey[k] ? 1 : 0), 0);
  const textures = Array.from(textureSet);

  return {
    doorWood: byKey.doorWood,
    doorIron: byKey.doorIron,
    wardrobeWood: byKey.wardrobeWood,
    lockerIron: byKey.lockerIron,
    meterBox: byKey.meterBox,
    lamp: byKey.lamp,
    breaker: byKey.breaker,
    textures,
    loadedCount,
    dispose: () => {
      sharedGeometries.forEach((g) => g.dispose());
      sharedMaterials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
