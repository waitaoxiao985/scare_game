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
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
}

/**
 * Crops the clean peeling-plaster region (bottom ~47% of `wall_plaster_*.jpg`, excluding the
 * upper Blender UV-bake margin bleed and middle tan brick/molding band) into a seamless
 * 512x512 2D-tileable CanvasTexture.
 * - Vertical continuity: bottom half is mirrored vertically (with tangent-space G inverted for
 *   normal maps) so top/bottom and center join with zero seam.
 * - Horizontal continuity: toroidal half-shift + 128px cosine cross-fade so left/right edges
 *   are true neighboring source pixels with zero visible vertical seam.
 */
function bakeSeamlessPlasterTile(
  srcTex: THREE.Texture,
  colorSpace: THREE.ColorSpace,
  maxAnisotropy: number,
  isNormalMap: boolean
): THREE.Texture {
  const img = srcTex.image as HTMLImageElement | HTMLCanvasElement | undefined;
  if (typeof document === 'undefined' || !img || !img.width || !img.height) {
    tune(srcTex, colorSpace, maxAnisotropy);
    return srcTex;
  }

  const size = 512;
  const half = size >> 1;
  const srcW = img.width;
  const srcH = img.height;
  // Clean peeling plaster lives in the lower 47% (below the tan brick/molding strip)
  const cropY = Math.round(srcH * 0.53);
  const cropH = Math.max(16, srcH - cropY);

  // Step 1: Build vertically seamless 512x512 tile (top normal, bottom vertically mirrored)
  const vCanvas = document.createElement('canvas');
  vCanvas.width = size;
  vCanvas.height = size;
  const vCtx = vCanvas.getContext('2d');
  if (!vCtx) {
    tune(srcTex, colorSpace, maxAnisotropy);
    return srcTex;
  }
  vCtx.drawImage(img, 0, cropY, srcW, cropH, 0, 0, size, half);
  vCtx.save();
  vCtx.translate(0, size);
  vCtx.scale(1, -1);
  vCtx.drawImage(img, 0, cropY, srcW, cropH, 0, 0, size, half);
  vCtx.restore();

  if (isNormalMap) {
    const imgData = vCtx.getImageData(0, half, size, half);
    const data = imgData.data;
    for (let i = 1; i < data.length; i += 4) {
      data[i] = 255 - data[i];
    }
    vCtx.putImageData(imgData, 0, half);
  }

  // Step 2: Toroidal horizontal half-shift + 128px cosine cross-fade across center seam
  const outCanvas = document.createElement('canvas');
  outCanvas.width = size;
  outCanvas.height = size;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    const fallbackTex = new THREE.CanvasTexture(vCanvas);
    tune(fallbackTex, colorSpace, maxAnisotropy);
    srcTex.dispose();
    return fallbackTex;
  }
  outCtx.drawImage(vCanvas, half, 0, half, size, 0, 0, half, size);
  outCtx.drawImage(vCanvas, 0, 0, half, size, half, 0, half, size);

  const blendHalf = 64;
  const xStart = half - blendHalf;
  const blendW = blendHalf * 2;
  const baseData = outCtx.getImageData(xStart, 0, blendW, size);
  const patchData = vCtx.getImageData(xStart, 0, blendW, size);
  const bd = baseData.data;
  const pd = patchData.data;
  const weights = new Float32Array(blendW);
  for (let x = 0; x < blendW; x++) {
    const t = (x - blendHalf) / blendHalf; // [-1..1]
    weights[x] = 0.5 * (1 + Math.cos(Math.PI * t));
  }
  for (let y = 0; y < size; y++) {
    const rowOff = y * blendW * 4;
    for (let x = 0; x < blendW; x++) {
      const w = weights[x];
      const inv = 1 - w;
      const idx = rowOff + x * 4;
      bd[idx] = Math.round(bd[idx] * inv + pd[idx] * w);
      bd[idx + 1] = Math.round(bd[idx + 1] * inv + pd[idx + 1] * w);
      bd[idx + 2] = Math.round(bd[idx + 2] * inv + pd[idx + 2] * w);
    }
  }
  outCtx.putImageData(baseData, xStart, 0);

  const baked = new THREE.CanvasTexture(outCanvas);
  tune(baked, colorSpace, maxAnisotropy);
  srcTex.dispose();
  return baked;
}

function tuneShellMaterial(
  mat: THREE.MeshStandardMaterial,
  maxAnisotropy: number,
  collectedTextures: THREE.Texture[]
): void {
  // Keep base albedo tint pure white so InstancedMesh per-room/burnt instance colors multiply cleanly
  mat.color.setHex(0xffffff);
  mat.metalness = 0.01;
  mat.roughness = 0.96;
  mat.envMapIntensity = 0.45;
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
    const [rawAlbedo, rawNormal, rawRoughness] = await Promise.all([
      loader.loadAsync(albedoUrl),
      loader.loadAsync(normalUrl),
      loader.loadAsync(roughnessUrl),
    ]);
    const albedo = bakeSeamlessPlasterTile(rawAlbedo, THREE.SRGBColorSpace, maxAnisotropy, false);
    const normal = bakeSeamlessPlasterTile(rawNormal, THREE.NoColorSpace, maxAnisotropy, true);
    const roughness = bakeSeamlessPlasterTile(rawRoughness, THREE.NoColorSpace, maxAnisotropy, false);
    return { albedo, normal, roughness };
  } catch (err) {
    console.warn('[wallPlaster] photo wall maps unavailable, keeping procedural textures', err);
    return null;
  }
}

/**
 * Clones the photographic peeling-plaster PBR maps for ceiling planes with full 2D RepeatWrapping
 * on both S and T axes so walls retain ClampToEdgeWrapping on V while ceilings tile seamlessly.
 */
export function createCeilingPlasterMaps(
  wallMaps: WallPlasterMaps,
  maxAnisotropy: number
): WallPlasterMaps {
  const cloneTiled = (src: THREE.Texture, colorSpace: THREE.ColorSpace): THREE.Texture => {
    const cloned = src.clone();
    cloned.colorSpace = colorSpace;
    cloned.wrapS = THREE.RepeatWrapping;
    cloned.wrapT = THREE.RepeatWrapping;
    cloned.repeat.set(1, 1);
    cloned.anisotropy = maxAnisotropy;
    cloned.needsUpdate = true;
    return cloned;
  };
  return {
    albedo: cloneTiled(wallMaps.albedo, THREE.SRGBColorSpace),
    normal: cloneTiled(wallMaps.normal, THREE.NoColorSpace),
    roughness: cloneTiled(wallMaps.roughness, THREE.NoColorSpace),
  };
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
    const { createConfiguredGltfLoader } = await import('./gltfLoaderFactory');
    const loader = await createConfiguredGltfLoader();
    if (!loader) return null;
    const gltf = await loader.loadAsync(url);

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
