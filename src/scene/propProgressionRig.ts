import * as THREE from 'three';
import type { FloorFurniturePlacement } from '../utils/floorFurnitureLayout';
import {
  computeFloorProgressionStage,
  createEmptyReactivePropEvalOutput,
  createReactivePropState,
  getReactivePropCategory,
  stepReactiveProp,
  type FloorProgressInput,
  type PropProgressionStage,
  type ReactivePropCategory,
  type ReactivePropState,
} from '../utils/propProgressionEngine';

export interface ReactivePropMount {
  placement: FloorFurniturePlacement;
  root: THREE.Object3D;
}

export interface PropProgressionUpdateResult {
  stage: PropProgressionStage;
  mutatedCount: number;
  trackedCount: number;
  silentMutatedCategory: ReactivePropCategory | null;
  silentMutatedX: number;
  silentMutatedZ: number;
}

export interface FloorPropProgressionRig {
  readonly trackedCount: number;
  update(
    input: FloorProgressInput,
    elapsedSec: number,
    dt: number,
    playerX: number,
    playerZ: number,
    cameraYaw: number
  ): PropProgressionUpdateResult;
  dispose: () => void;
}

interface DarkenMaterialTarget {
  mat: THREE.MeshStandardMaterial;
  baseR: number;
  baseG: number;
  baseB: number;
}

interface ReactivePropRigEntry {
  root: THREE.Object3D;
  state: ReactivePropState;
  category: ReactivePropCategory;
  primaryMats: THREE.MeshStandardMaterial[];
  secondaryMats: THREE.MeshStandardMaterial[];
  darkenTargets: DarkenMaterialTarget[];
  fanTarget: THREE.Object3D | null;
  fanSpinAccum: number;
  lastDarkenFactor: number;
}

const FAN_ROTOR_NAME_RE = /blade|rotor|fan_spin/i;
const TV_PRIMARY_NAME_RE = /screen|crt|monitor|panel/i;
const TV_SECONDARY_NAME_RE = /led|indicator|pilot|standby/i;
const RADIO_PRIMARY_NAME_RE = /radiofront|dial|indicator|led|panel|screen/i;
const CLASSIC_LANTERN_SHADE_RE = /da14bb4e-3b83-4739-964a-12e0ba81eb63|paper|shade|lantern/i;

function isPrimaryEmissiveMatch(category: ReactivePropCategory, mat: THREE.MeshStandardMaterial): boolean {
  const name = mat.name || '';
  switch (category) {
    case 'brazier':
      return name === 'MAT_401_Ash' || /ash/i.test(name);
    case 'inner_altar':
      return name === 'MAT_401_PortraitFace' || /portraitface|portrait/i.test(name);
    case 'emergency_lamp':
      return name === 'MAT_403_RedAlarmLED' || /redalarm|alarmled|red.*led/i.test(name);
    case 'white_lantern':
      return name === 'MAT_405_WhiteLanternPaper' || /whitelantern|lanternpaper/i.test(name);
    case 'classic_lantern':
      return (
        mat.userData?.sharedPropMaterial === false ||
        CLASSIC_LANTERN_SHADE_RE.test(name) ||
        mat.emissiveIntensity > 0.1
      );
    case 'corridor_altar':
      return name === 'MAT_4F_CorrAsh' || /ash/i.test(name);
    case 'tv_cabinet':
      return name === 'M_TV_CRTScreen' || TV_PRIMARY_NAME_RE.test(name);
    case 'bookshelf_radio':
      return name === 'M_Book_RadioFront' || RADIO_PRIMARY_NAME_RE.test(name);
    case 'mourning_altar':
      return name === 'MAT_501_CandleFlame' || /candleflame/i.test(name);
    case 'burnt_stove':
      return name === 'MAT_603_BurntEmber' || /burntember|ember/i.test(name);
    case 'burnt_shrine':
      return name === 'MAT_404_RadioDial' || /radiodial/i.test(name);
    case 'master_console':
      return name === 'MAT_7F_ConsoleAlarm' || /consolealarm/i.test(name);
    default:
      return false;
  }
}

function isSecondaryEmissiveMatch(category: ReactivePropCategory, mat: THREE.MeshStandardMaterial): boolean {
  const name = mat.name || '';
  switch (category) {
    case 'emergency_lamp':
      return name === 'MAT_403_WarmBulb' || /warmbulb|bulb/i.test(name);
    case 'tv_cabinet':
      return name === 'M_TV_StandbyLED' || TV_SECONDARY_NAME_RE.test(name);
    case 'mourning_altar':
      return name === 'MAT_501_IncenseAsh' || /incenseash/i.test(name);
    case 'master_console':
      return name === 'MAT_7F_ConsoleAmber' || /consoleamber/i.test(name);
    default:
      return false;
  }
}

function categoryUsesColorDarken(category: ReactivePropCategory): boolean {
  return (
    category === 'inner_altar' ||
    category === 'craft_table' ||
    category === 'coal_crate' ||
    category === 'corridor_altar' ||
    category === 'folding_screen' ||
    category === 'tv_cabinet' ||
    category === 'bookshelf_radio' ||
    category === 'paper_effigy' ||
    category === 'curtain' ||
    category === 'mourning_altar' ||
    category === 'funeral_wreath' ||
    category === 'costume_rack' ||
    category === 'burnt_stove' ||
    category === 'burnt_shrine' ||
    category === 'drying_rack' ||
    category === 'master_console'
  );
}

/**
 * Ensures a mesh's material slot points to an instance-owned MeshStandardMaterial
 * (`sharedPropMaterial: false`). Already instance-owned materials (such as 1F parlor
 * lantern's pre-cloned `lanternGlowMat`) are reused in place without detaching references.
 * Shared GLB template materials are NEVER mutated.
 */
function ensureInstanceMaterial(
  mesh: THREE.Mesh,
  slotIndex: number | null,
  mat: THREE.MeshStandardMaterial,
  cloneCache: Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>,
  ownedClones: THREE.MeshStandardMaterial[]
): THREE.MeshStandardMaterial {
  if (mat.userData?.sharedPropMaterial === false) {
    return mat;
  }
  let cloned = cloneCache.get(mat);
  if (!cloned) {
    cloned = mat.clone();
    cloned.userData = { ...cloned.userData, sharedPropMaterial: false };
    cloneCache.set(mat, cloned);
    ownedClones.push(cloned);
  }
  if (slotIndex === null) {
    mesh.material = cloned;
  } else if (Array.isArray(mesh.material)) {
    mesh.material[slotIndex] = cloned;
  }
  return cloned;
}

function bindEntryMaterials(
  root: THREE.Object3D,
  category: ReactivePropCategory,
  ownedClones: THREE.MeshStandardMaterial[]
): {
  primaryMats: THREE.MeshStandardMaterial[];
  secondaryMats: THREE.MeshStandardMaterial[];
  darkenTargets: DarkenMaterialTarget[];
  fanTarget: THREE.Object3D | null;
} {
  const cloneCache = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  const primarySet = new Set<THREE.MeshStandardMaterial>();
  const secondarySet = new Set<THREE.MeshStandardMaterial>();
  const darkenSet = new Set<THREE.MeshStandardMaterial>();
  const darkenTargets: DarkenMaterialTarget[] = [];
  const wantsDarken = categoryUsesColorDarken(category);
  let fanTarget: THREE.Object3D | null = null;

  root.traverse((obj) => {
    if (category === 'ceiling_fan' && obj !== root && !fanTarget && FAN_ROTOR_NAME_RE.test(obj.name || '')) {
      fanTarget = obj;
    }
    if (!(obj instanceof THREE.Mesh)) return;

    const visitMat = (mat: THREE.Material, slotIndex: number | null) => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;
      const matchPrimary = isPrimaryEmissiveMatch(category, mat);
      const matchSecondary = !matchPrimary && isSecondaryEmissiveMatch(category, mat);
      const needsClone = matchPrimary || matchSecondary || wantsDarken;
      if (!needsClone) return;

      const instanceMat = ensureInstanceMaterial(obj, slotIndex, mat, cloneCache, ownedClones);
      if (matchPrimary) {
        primarySet.add(instanceMat);
      } else if (matchSecondary) {
        secondarySet.add(instanceMat);
      }
      if (wantsDarken && !darkenSet.has(instanceMat)) {
        darkenSet.add(instanceMat);
        darkenTargets.push({
          mat: instanceMat,
          baseR: instanceMat.color.r,
          baseG: instanceMat.color.g,
          baseB: instanceMat.color.b,
        });
      }
    };

    if (Array.isArray(obj.material)) {
      // Clone material array once before mutating any slot so we never touch a shared array.
      let clonedArray: THREE.Material[] | null = null;
      for (let idx = 0; idx < obj.material.length; idx++) {
        const m = obj.material[idx];
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const matchPrimary = isPrimaryEmissiveMatch(category, m);
        const matchSecondary = !matchPrimary && isSecondaryEmissiveMatch(category, m);
        if (!matchPrimary && !matchSecondary && !wantsDarken) continue;
        if (!clonedArray) {
          clonedArray = obj.material.slice();
          obj.material = clonedArray;
        }
        visitMat(m, idx);
      }
    } else if (obj.material) {
      visitMat(obj.material, null);
    }
  });

  if (category === 'ceiling_fan' && !fanTarget) {
    fanTarget = root;
  }

  return {
    primaryMats: Array.from(primarySet),
    secondaryMats: Array.from(secondarySet),
    darkenTargets,
    fanTarget,
  };
}

/**
 * Creates a zero-allocation runtime rig that drives stage-based atmospheric deterioration
 * and out-of-view silent prop mutations for all reactive furniture mounts on the active floor.
 * Never adds dynamic PointLight / SpotLight instances and never mutates shared GLB materials.
 */
export function createFloorPropProgressionRig(
  mounts: readonly ReactivePropMount[]
): FloorPropProgressionRig {
  const ownedClones: THREE.MeshStandardMaterial[] = [];
  const entries: ReactivePropRigEntry[] = [];

  for (let i = 0; i < mounts.length; i++) {
    const mount = mounts[i];
    const category = getReactivePropCategory(mount.placement.kind);
    if (category === null) continue;
    const state = createReactivePropState(mount.placement);
    if (!state) continue;

    const bound = bindEntryMaterials(mount.root, category, ownedClones);
    entries.push({
      root: mount.root,
      state,
      category,
      primaryMats: bound.primaryMats,
      secondaryMats: bound.secondaryMats,
      darkenTargets: bound.darkenTargets,
      fanTarget: bound.fanTarget,
      fanSpinAccum: 0,
      lastDarkenFactor: 1,
    });
  }

  // Pre-allocated scratch buffers so 60Hz update() allocates zero heap objects.
  const evalOut = createEmptyReactivePropEvalOutput();
  const summary: PropProgressionUpdateResult = {
    stage: 0,
    mutatedCount: 0,
    trackedCount: entries.length,
    silentMutatedCategory: null,
    silentMutatedX: 0,
    silentMutatedZ: 0,
  };

  let hasCachedStage = false;
  let cachedStage: PropProgressionStage = 0;
  let lastCheckedMeters = -1;
  let lastTotalMeters = -1;
  let lastCollectedKeys = -1;
  let lastTotalKeys = -1;
  let lastPulledBreakers = -1;
  let lastTotalBreakers = -1;
  let lastPowerRestored = false;
  let lastFloorNumber = -1;

  const update = (
    input: FloorProgressInput,
    elapsedSec: number,
    dt: number,
    playerX: number,
    playerZ: number,
    cameraYaw: number
  ): PropProgressionUpdateResult => {
    if (
      !hasCachedStage ||
      input.checkedMeters !== lastCheckedMeters ||
      input.totalMeters !== lastTotalMeters ||
      input.collectedKeys !== lastCollectedKeys ||
      input.totalKeys !== lastTotalKeys ||
      input.pulledBreakers !== lastPulledBreakers ||
      input.totalBreakers !== lastTotalBreakers ||
      input.powerRestored !== lastPowerRestored ||
      input.floorNumber !== lastFloorNumber
    ) {
      hasCachedStage = true;
      lastCheckedMeters = input.checkedMeters;
      lastTotalMeters = input.totalMeters;
      lastCollectedKeys = input.collectedKeys;
      lastTotalKeys = input.totalKeys;
      lastPulledBreakers = input.pulledBreakers;
      lastTotalBreakers = input.totalBreakers;
      lastPowerRestored = input.powerRestored;
      lastFloorNumber = input.floorNumber;
      cachedStage = computeFloorProgressionStage(input).stage;
    }

    const targetStage = cachedStage;
    let mutatedCount = 0;
    let nearestMutatedDistSq = Number.POSITIVE_INFINITY;
    let nearestMutatedCategory: ReactivePropCategory | null = null;
    let nearestMutatedX = 0;
    let nearestMutatedZ = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      stepReactiveProp(
        entry.state,
        targetStage,
        elapsedSec,
        playerX,
        playerZ,
        cameraYaw,
        evalOut
      );

      if (evalOut.didSilentMutate) {
        const mdx = entry.state.baseX - playerX;
        const mdz = entry.state.baseZ - playerZ;
        const distSq = mdx * mdx + mdz * mdz;
        if (distSq < nearestMutatedDistSq) {
          nearestMutatedDistSq = distSq;
          nearestMutatedCategory = entry.category;
          nearestMutatedX = entry.state.baseX;
          nearestMutatedZ = entry.state.baseZ;
        }
      }

      if (entry.state.appliedStage > 0) {
        mutatedCount++;
      }

      entry.root.position.y = entry.state.baseY + evalOut.posYOffset;
      entry.root.rotation.x = evalOut.rotX;
      entry.root.rotation.z = evalOut.rotZ;

      if (entry.category === 'ceiling_fan') {
        entry.fanSpinAccum += evalOut.fanSpinRadPerSec * dt;
        if (entry.fanTarget && entry.fanTarget !== entry.root) {
          entry.root.rotation.y = evalOut.rotY;
          entry.fanTarget.rotation.y = entry.fanSpinAccum;
        } else {
          entry.root.rotation.y = evalOut.rotY + entry.fanSpinAccum;
        }
      } else {
        entry.root.rotation.y = evalOut.rotY;
      }

      if (entry.primaryMats.length > 0 && evalOut.primaryEmissiveHex !== null) {
        for (let m = 0; m < entry.primaryMats.length; m++) {
          const mat = entry.primaryMats[m];
          mat.emissive.setHex(evalOut.primaryEmissiveHex);
          mat.emissiveIntensity = evalOut.primaryEmissiveIntensity;
        }
      }

      if (entry.secondaryMats.length > 0 && evalOut.secondaryEmissiveHex !== null) {
        for (let m = 0; m < entry.secondaryMats.length; m++) {
          const mat = entry.secondaryMats[m];
          mat.emissive.setHex(evalOut.secondaryEmissiveHex);
          mat.emissiveIntensity = evalOut.secondaryEmissiveIntensity;
        }
      }

      if (
        entry.darkenTargets.length > 0 &&
        Math.abs(evalOut.colorDarkenFactor - entry.lastDarkenFactor) > 0.0005
      ) {
        const factor = evalOut.colorDarkenFactor;
        entry.lastDarkenFactor = factor;
        for (let d = 0; d < entry.darkenTargets.length; d++) {
          const target = entry.darkenTargets[d];
          target.mat.color.setRGB(
            target.baseR * factor,
            target.baseG * factor,
            target.baseB * factor
          );
        }
      }
    }

    summary.stage = targetStage;
    summary.mutatedCount = mutatedCount;
    summary.trackedCount = entries.length;
    summary.silentMutatedCategory = nearestMutatedCategory;
    summary.silentMutatedX = nearestMutatedX;
    summary.silentMutatedZ = nearestMutatedZ;
    return summary;
  };

  const dispose = () => {
    for (let i = 0; i < ownedClones.length; i++) {
      ownedClones[i].dispose();
    }
    ownedClones.length = 0;
    entries.length = 0;
  };

  return {
    get trackedCount() {
      return entries.length;
    },
    update,
    dispose,
  };
}
