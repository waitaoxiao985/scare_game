import * as THREE from 'three';

/**
 * Photographic 1990s peeling plaster ("墙皮") architectural shell & seamless fallback maps
 * built from the 3d66 JJI54556563472 sculpted wall FBX.
 *
 * - Primary architectural walls (all 7 floors): real 3D double-sided sculpted wall panels
 *   (`WallPanelA` heavy peeling + `WallPanelB` weathered plaster) loaded from
 *   `./models/wall_plaster_shell.glb` and rendered via InstancedMesh (2 draw calls total).
 * - Narrow doorway jambs, lintels, parapets & Node test fallback: clean seam-free cropped
 *   PBR tile maps (`wall_plaster_*.jpg`).
 */
const albedoUrl = new URL('../assets/textures/wall_plaster_albedo.jpg', import.meta.url).href;
const normalUrl = new URL('../assets/textures/wall_plaster_normal.jpg', import.meta.url).href;
const roughnessUrl = new URL('../assets/textures/wall_plaster_roughness.jpg', import.meta.url).href;

export interface WallPlasterMaps {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
}

export interface WallShellPanelTemplate {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export interface WallPlasterShellTemplate {
  panelA: WallShellPanelTemplate;
  panelB: WallShellPanelTemplate;
  textures: readonly THREE.Texture[];
  dispose: () => void;
}

function tune(tex: THREE.Texture, colorSpace: THREE.ColorSpace, maxAnisotropy: number): void {
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1, 1);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
}

function tuneShellMaterial(
  mat: THREE.MeshStandardMaterial,
  maxAnisotropy: number,
  collectedTextures: THREE.Texture[]
): void {
  // Keep base albedo tint pure white so InstancedMesh per-room/burnt instance colors multiply cleanly
  mat.color.setHex(0xffffff);
  mat.metalness = 0.04;
  mat.roughness = 0.96;
  mat.envMapIntensity = 1.12;
  mat.side = THREE.FrontSide;
  mat.normalScale.set(0.82, 0.82);

  const maps = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap];
  for (const t of maps) {
    if (t) {
      t.anisotropy = maxAnisotropy;
      t.needsUpdate = true;
      if (!collectedTextures.includes(t)) {
        collectedTextures.push(t);
      }
    }
  }
  mat.needsUpdate = true;
}

/**
 * Loads the three clean seam-free fallback maps in parallel. Resolves to null on any failure
 * so the caller can silently fall back to the procedural canvas wall textures.
 */
export async function loadWallPlasterMaps(maxAnisotropy: number): Promise<WallPlasterMaps | null> {
  try {
    const loader = new THREE.TextureLoader();
    const [albedo, normal, roughness] = await Promise.all([
      loader.loadAsync(albedoUrl),
      loader.loadAsync(normalUrl),
      loader.loadAsync(roughnessUrl),
    ]);
    tune(albedo, THREE.SRGBColorSpace, maxAnisotropy);
    tune(normal, THREE.NoColorSpace, maxAnisotropy);
    tune(roughness, THREE.NoColorSpace, maxAnisotropy);
    return { albedo, normal, roughness };
  } catch (err) {
    console.warn('[wallPlaster] photo wall maps unavailable, keeping procedural textures', err);
    return null;
  }
}

/**
 * Loads the dual-variant sculpted 3D peeling-plaster wall shell GLB (`./models/wall_plaster_shell.glb`).
 * Uses a relative URL so dev, GitHub Pages sub-paths, and Electron `app://` all resolve cleanly.
 */
export async function loadWallPlasterShell(
  maxAnisotropy: number,
  url = './models/wall_plaster_shell.glb'
): Promise<WallPlasterShellTemplate | null> {
  if (typeof window === 'undefined') return null;
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);

    let panelA: WallShellPanelTemplate | null = null;
    let panelB: WallShellPanelTemplate | null = null;
    const foundMeshes: THREE.Mesh[] = [];
    const textures: THREE.Texture[] = [];

    gltf.scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      foundMeshes.push(mesh);
      const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!(rawMat instanceof THREE.MeshStandardMaterial)) return;
      tuneShellMaterial(rawMat, maxAnisotropy, textures);
      mesh.geometry.computeBoundingSphere();

      const entry: WallShellPanelTemplate = {
        geometry: mesh.geometry,
        material: rawMat,
      };
      if (mesh.name.includes('WallPanelA')) {
        panelA = entry;
      } else if (mesh.name.includes('WallPanelB')) {
        panelB = entry;
      }
    });

    if (!panelA && foundMeshes[0]?.material instanceof THREE.MeshStandardMaterial) {
      panelA = { geometry: foundMeshes[0].geometry, material: foundMeshes[0].material };
    }
    if (!panelB) {
      const second = foundMeshes[1] ?? foundMeshes[0];
      if (second?.material instanceof THREE.MeshStandardMaterial) {
        panelB = { geometry: second.geometry, material: second.material };
      }
    }

    if (!panelA || !panelB) return null;

    const resolvedA = panelA;
    const resolvedB = panelB;
    return {
      panelA: resolvedA,
      panelB: resolvedB,
      textures,
      dispose: () => {
        resolvedA.geometry.dispose();
        if (resolvedB.geometry !== resolvedA.geometry) resolvedB.geometry.dispose();
        resolvedA.material.dispose();
        if (resolvedB.material !== resolvedA.material) resolvedB.material.dispose();
        for (const t of textures) t.dispose();
      },
    };
  } catch (err) {
    console.warn('[wallPlaster] 3D wall shell GLB unavailable, using boxed walls:', err);
    return null;
  }
}
