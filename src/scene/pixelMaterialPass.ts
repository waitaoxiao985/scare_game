/**
 * 1999 VHS 录像带《恶魔轮盘》粗像素场景材质通道（Pixel-Retro Material Pass）
 * --------------------------------------------------------------------------
 * 递归遍历挂载进 1F–7F 楼道或暗室录像带桌的所有网格（建筑墙皮/地砖、58 套 GLB 家具、
 * 陈默 5 指双臂与双腿、女鬼林素秋、暗室 VCR/CRT/VHS），统一切换为轻量化粗像素材质：
 *   1. 保留 `map`、`emissiveMap`、`alphaMap` 并切为 `NearestFilter` + 禁用 Mipmap + `anisotropy = 1`
 *   2. 剥离高开销 PBR 法线/凹凸/环境光/金属度/粗糙度贴图（`normalMap = null`, `bumpMap = null`,
 *      `aoMap = null`, `metalnessMap = null`, `roughnessMap = null`），省显存带宽并去掉光滑现代感
 *   3. 非透明/非发光/非镜面材质粗糙度下限拉至 `>= 0.78`，呈现硬朗粗粝的复古哑光面片质感
 *   4. 通过 `material.userData.__pixelRetroApplied = true` 保证幂等、零重复编译与上传
 *
 * 铁律：严禁触碰任何几何顶点、骨骼、蒙皮或陈默 5 根手指结构！
 */

import * as THREE from 'three';

export const PIXEL_RETRO_MIN_ROUGHNESS = 0.78;

const GLOSS_EXEMPT_NAME_RE =
  /glass|mirror|lens|window|chrome|reflect|bulb|lamp|led|glow|emissive|screen|water|puddle/i;

type PixelTextureTargetMaterial =
  | THREE.MeshStandardMaterial
  | THREE.MeshPhysicalMaterial
  | THREE.MeshBasicMaterial
  | THREE.MeshLambertMaterial;

function isSupportedRetroMaterial(
  mat: THREE.Material | null | undefined
): mat is PixelTextureTargetMaterial {
  if (!mat) return false;
  return (
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshPhysicalMaterial ||
    mat instanceof THREE.MeshBasicMaterial ||
    mat instanceof THREE.MeshLambertMaterial
  );
}

function applyNearestTextureFilter(tex: THREE.Texture | null | undefined): void {
  if (!tex) return;
  if (tex.userData && tex.userData.__pixelRetroFiltered === true) return;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  if (!tex.userData) {
    tex.userData = {};
  }
  tex.userData.__pixelRetroFiltered = true;
}

function shouldPreserveLowRoughness(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial
): boolean {
  if (mat.transparent || mat.opacity < 0.98) return true;
  if (mat instanceof THREE.MeshPhysicalMaterial && mat.transmission > 0.05) return true;
  if (mat.name && GLOSS_EXEMPT_NAME_RE.test(mat.name)) return true;
  if (
    mat.emissiveIntensity > 0.5 &&
    mat.emissive &&
    mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.25
  ) {
    return true;
  }
  if (mat.metalness >= 0.85 && mat.roughness <= 0.2) return true;
  return false;
}

/**
 * 将单个材质转为《恶魔轮盘》级轻量化粗像素材质（供单材质或全场景遍历复用）。
 * 幂等：已标记 `__pixelRetroApplied` 的材质直接跳过。
 */
export function applyPixelRetroMaterial(mat: THREE.Material | null | undefined): boolean {
  if (!isSupportedRetroMaterial(mat)) return false;
  if (mat.userData && mat.userData.__pixelRetroApplied === true) return false;

  // Keep diffuse/emissive/alpha maps with crisp nearest-neighbor filtering (no mip blur)
  applyNearestTextureFilter(mat.map);
  if ('emissiveMap' in mat) {
    applyNearestTextureFilter(mat.emissiveMap);
  }
  if ('alphaMap' in mat) {
    applyNearestTextureFilter(mat.alphaMap);
  }

  // Strip heavy PBR auxiliary maps (normal/bump/ao/metalness/roughness) to cut VRAM & shader cost
  let strippedAuxiliaryMap = false;
  if ('normalMap' in mat && mat.normalMap) {
    mat.normalMap = null;
    strippedAuxiliaryMap = true;
  }
  if ('bumpMap' in mat && mat.bumpMap) {
    mat.bumpMap = null;
    strippedAuxiliaryMap = true;
  }
  if ('aoMap' in mat && mat.aoMap) {
    mat.aoMap = null;
    strippedAuxiliaryMap = true;
  }
  if ('metalnessMap' in mat && mat.metalnessMap) {
    mat.metalnessMap = null;
    strippedAuxiliaryMap = true;
  }
  if ('roughnessMap' in mat && mat.roughnessMap) {
    mat.roughnessMap = null;
    strippedAuxiliaryMap = true;
  }

  if (mat instanceof THREE.MeshStandardMaterial) {
    const exempt = shouldPreserveLowRoughness(mat);
    if (!exempt) {
      if (mat.roughness < PIXEL_RETRO_MIN_ROUGHNESS) {
        mat.roughness = PIXEL_RETRO_MIN_ROUGHNESS;
      }
      if (mat.metalness > 0.35) {
        mat.metalness = 0.35;
      }
    }
  }

  if (strippedAuxiliaryMap) {
    mat.needsUpdate = true;
  }

  if (!mat.userData) {
    mat.userData = {};
  }
  mat.userData.__pixelRetroApplied = true;
  return true;
}

/**
 * 将 `root` 子树中所有 Mesh（含 SkinnedMesh / InstancedMesh）的材质切换为轻量化粗像素材质。
 * 幂等：已标记 `__pixelRetroApplied` 的材质不会重复处理。
 * @returns 本次新处理的材质数量
 */
export function applyPixelRetroMaterials(root: THREE.Object3D): number {
  let processed = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const matOrList = obj.material;
    if (Array.isArray(matOrList)) {
      for (let i = 0; i < matOrList.length; i++) {
        if (applyPixelRetroMaterial(matOrList[i])) {
          processed += 1;
        }
      }
    } else if (applyPixelRetroMaterial(matOrList)) {
      processed += 1;
    }
  });
  return processed;
}
