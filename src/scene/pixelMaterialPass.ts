/**
 * 1999 VHS 录像带 540p 清晰像素风场景材质通道（Pixel-Retro Material Pass）
 * --------------------------------------------------------------------------
 * 递归遍历挂载进 1F–7F 楼道或暗室录像带桌的所有网格（建筑墙皮/地砖、58 套 GLB 家具、
 * 陈默 5 指双臂与守则夹板、女鬼林素秋、暗室 VCR/CRT/VHS），切换为轻量化粗像素材质并保护文本防断笔画：
 *   1. **文本防断笔画保护**：若贴图带 `userData.__preserveTextReadability === true`，或网格/材质/
 *      父节点（向上 2 层）名称命中门牌/夹板/公告/磁带/屏幕/电表盘等文本关键词（如 `clipboard_left`），
 *      则保留 `minFilter = LinearMipmapLinearFilter`、`generateMipmaps = true`、`anisotropy = 4`、
 *      仅 `magFilter = NearestFilter`，确保中远距汉字清晰不跳像素断笔画！
 *   2. **墙地与普通家具粗像素化**：`map`/`emissiveMap`/`alphaMap` 切为 `NearestFilter` +
 *      禁用 Mipmap + `anisotropy = 1`。
 *   3. **显存与 Shader 轻量化**：剥离高开销 PBR `normalMap`/`bumpMap`/`aoMap`/`metalnessMap`/`roughnessMap`，
 *      非透明/非发光/非镜面材质粗糙度下限拉至 `>= 0.78`。
 *   4. 通过 `material.userData.__pixelRetroApplied` 保证幂等、零重复编译与上传。
 *
 * 铁律：严禁触碰任何几何顶点、骨骼、蒙皮或陈默 5 根手指结构！
 */

import * as THREE from 'three';

export const PIXEL_RETRO_MIN_ROUGHNESS = 0.78;
export const PIXEL_RETRO_TEXT_ANISOTROPY = 4;

const GLOSS_EXEMPT_NAME_RE =
  /glass|mirror|lens|window|chrome|reflect|bulb|lamp|led|glow|emissive|screen|water|puddle/i;

/**
 * 命中以下任意名称（网格自身、向上最多 2 层父节点、材质名或贴图名）的文本表面将启用
 * LinearMipmapLinearFilter + mipmaps + anisotropy 4，防止中文字贴图缩小时跳像素断笔画。
 */
const READABLE_TEXT_NAME_RE =
  /clipboard|plaque|bulletin|notice|sign|label|sleeve|tape|paper|screen|crt|text|meter_face|dial/i;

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

function isReadableTextObjectChain(obj: THREE.Object3D | null | undefined): boolean {
  let cursor: THREE.Object3D | null | undefined = obj;
  // Inspect node itself + up to 2 ancestor levels (e.g. clipboard_left -> paper_group -> mesh)
  for (let depth = 0; depth <= 2 && cursor; depth++) {
    if (cursor.name && READABLE_TEXT_NAME_RE.test(cursor.name)) {
      return true;
    }
    cursor = cursor.parent;
  }
  return false;
}

function isReadableTextTexture(tex: THREE.Texture, ownerPreservesText: boolean): boolean {
  if (ownerPreservesText) return true;
  if (tex.userData && tex.userData.__preserveTextReadability === true) return true;
  if (tex.name && READABLE_TEXT_NAME_RE.test(tex.name)) return true;
  return false;
}

function applyCrispTextTextureFilter(tex: THREE.Texture): void {
  if (tex.userData && tex.userData.__pixelRetroFiltered === 'text') return;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(tex.anisotropy || 1, PIXEL_RETRO_TEXT_ANISOTROPY);
  tex.needsUpdate = true;
  if (!tex.userData) {
    tex.userData = {};
  }
  tex.userData.__pixelRetroFiltered = 'text';
}

function applyRetroTextureFilter(
  tex: THREE.Texture | null | undefined,
  ownerPreservesText: boolean
): void {
  if (!tex) return;
  if (isReadableTextTexture(tex, ownerPreservesText)) {
    applyCrispTextTextureFilter(tex);
    return;
  }
  // Never downgrade a texture already protected for crisp text legibility
  if (tex.userData && tex.userData.__pixelRetroFiltered === 'text') return;
  if (tex.userData && tex.userData.__pixelRetroFiltered === 'nearest') return;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  if (!tex.userData) {
    tex.userData = {};
  }
  tex.userData.__pixelRetroFiltered = 'nearest';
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
 * 将单个材质转为轻量化粗像素材质（文本类材质/贴图自动保留 mipmap 抗断笔画）。
 * 幂等：已标记 `__pixelRetroApplied` 的材质直接跳过（除非需从普通近邻升级为文本防断笔画保护）。
 */
export function applyPixelRetroMaterial(
  mat: THREE.Material | null | undefined,
  ownerObj?: THREE.Object3D | null
): boolean {
  if (!isSupportedRetroMaterial(mat)) return false;

  const ownerPreservesText =
    isReadableTextObjectChain(ownerObj) ||
    Boolean(mat.name && READABLE_TEXT_NAME_RE.test(mat.name));

  const appliedMode = mat.userData?.__pixelRetroApplied;
  if (appliedMode === true || appliedMode === 'text') return false;
  if (appliedMode === 'nearest' && !ownerPreservesText) return false;

  // Apply nearest-neighbor or crisp mipmapped text filtering on kept maps
  applyRetroTextureFilter(mat.map, ownerPreservesText);
  if ('emissiveMap' in mat) {
    applyRetroTextureFilter(mat.emissiveMap, ownerPreservesText);
  }
  if ('alphaMap' in mat) {
    applyRetroTextureFilter(mat.alphaMap, ownerPreservesText);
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
  mat.userData.__pixelRetroApplied = ownerPreservesText ? 'text' : 'nearest';
  return true;
}

/**
 * 将 `root` 子树中所有 Mesh（含 SkinnedMesh / InstancedMesh）的材质切换为轻量化粗像素材质，
 * 同时对门牌、告示板、左手守则夹板（`clipboard_left`）、磁带/盒套与带 `__preserveTextReadability`
 * 标记的贴图保留 mipmap 缩小过滤防止断笔画。
 * 幂等：已处理的材质不会重复上传。
 * @returns 本次新处理的材质数量
 */
export function applyPixelRetroMaterials(root: THREE.Object3D): number {
  let processed = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const matOrList = obj.material;
    if (Array.isArray(matOrList)) {
      for (let i = 0; i < matOrList.length; i++) {
        if (applyPixelRetroMaterial(matOrList[i], obj)) {
          processed += 1;
        }
      }
    } else if (applyPixelRetroMaterial(matOrList, obj)) {
      processed += 1;
    }
  });
  return processed;
}
