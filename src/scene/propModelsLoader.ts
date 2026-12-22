import * as THREE from 'three';
import type { FurnitureKind } from '../utils/floorFurnitureLayout';

export interface PropModelTemplates {
  doorWood: THREE.Group | null;
  doorIron: THREE.Group | null;
  wardrobeWood: THREE.Group | null;
  lockerIron: THREE.Group | null;
  meterBox: THREE.Group | null;
  lamp: THREE.Group | null;
  breaker: THREE.Group | null;
  furnLuohanBed: THREE.Group | null;
  furnConsoleTable: THREE.Group | null;
  furnDesk: THREE.Group | null;
  furnShelfCabinet: THREE.Group | null;
  furnArmchair: THREE.Group | null;
  furnTeaTable: THREE.Group | null;
  furnStool: THREE.Group | null;
  furnScreen: THREE.Group | null;
  furnRug: THREE.Group | null;
  furnLantern: THREE.Group | null;
  washroomSink: THREE.Group | null;
  transformer: THREE.Group | null;
  mailbox: THREE.Group | null;
  dutyDeskSet: THREE.Group | null;
  furnTofuStove: THREE.Group | null;
  furnStoneMill: THREE.Group | null;
  furnTvCabinet: THREE.Group | null;
  furnBathPool: THREE.Group | null;
  furnSewingMachine: THREE.Group | null;
  furnBookshelfRadio: THREE.Group | null;
  furnCorridorClutter: THREE.Group | null;
  furn301Bed: THREE.Group | null;
  furn301Curtain: THREE.Group | null;
  furn303Sofa: THREE.Group | null;
  furn303Fan: THREE.Group | null;
  furnElecCabinet: THREE.Group | null;
  furnCoalHeap: THREE.Group | null;
  furnFloor3Clutter: THREE.Group | null;
  furnCourtyardRailing: THREE.Group | null;
  furn401Brazier: THREE.Group | null;
  furn401InnerAltar: THREE.Group | null;
  furn402CoalCrate: THREE.Group | null;
  furn403EmergencyLamp: THREE.Group | null;
  furn405PaperEffigy: THREE.Group | null;
  furn405PaperCraftTable: THREE.Group | null;
  furn405WhiteLantern: THREE.Group | null;
  furnFloor4CorridorAltar: THREE.Group | null;
  furn501MourningAltar: THREE.Group | null;
  furn501FuneralWreath: THREE.Group | null;
  furn505OperaTrunk: THREE.Group | null;
  furn505CostumeRack: THREE.Group | null;
  furn5fFirePump: THREE.Group | null;
  furn603BurntStove: THREE.Group | null;
  furn6fWaterManifold: THREE.Group | null;
  furn404BurntShrine: THREE.Group | null;
  furn404CharredBed: THREE.Group | null;
  furn7fWaterTankPump: THREE.Group | null;
  furn7fDryingRack: THREE.Group | null;
  furn7fMasterConsole: THREE.Group | null;
  furn7fRoofAcUnit: THREE.Group | null;
  furn7fRoofAntennaJunk: THREE.Group | null;
  /** Deduplicated textures across all loaded GLB prop & furniture templates for VRAM pre-upload. */
  textures: readonly THREE.Texture[];
  /** Number of GLB prop & furniture templates successfully loaded (0..PROP_MODEL_TOTAL_COUNT). */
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
  furnLuohanBed: 'furn_luohan_bed.glb',
  furnConsoleTable: 'furn_console_table.glb',
  furnDesk: 'furn_desk.glb',
  furnShelfCabinet: 'furn_shelf_cabinet.glb',
  furnArmchair: 'furn_armchair.glb',
  furnTeaTable: 'furn_tea_table.glb',
  furnStool: 'furn_stool.glb',
  furnScreen: 'furn_screen.glb',
  furnRug: 'furn_rug.glb',
  furnLantern: 'furn_lantern.glb',
  washroomSink: 'prop_washroom_sink_90s.glb',
  transformer: 'prop_transformer_90s.glb',
  mailbox: 'prop_mailbox_90s.glb',
  dutyDeskSet: 'prop_duty_desk_set_90s.glb',
  furnTofuStove: 'prop_tofu_stove_90s.glb',
  furnStoneMill: 'prop_stone_mill_90s.glb',
  furnTvCabinet: 'prop_tv_cabinet_90s.glb',
  furnBathPool: 'prop_bath_pool_90s.glb',
  furnSewingMachine: 'prop_sewing_machine_90s.glb',
  furnBookshelfRadio: 'prop_bookshelf_radio_90s.glb',
  furnCorridorClutter: 'prop_corridor_clutter_90s.glb',
  furn301Bed: 'prop_301_bed_90s.glb',
  furn301Curtain: 'prop_301_curtain_90s.glb',
  furn303Sofa: 'prop_303_sofa_90s.glb',
  furn303Fan: 'prop_303_fan_90s.glb',
  furnElecCabinet: 'prop_elec_cabinet_90s.glb',
  furnCoalHeap: 'prop_coal_heap_90s.glb',
  furnFloor3Clutter: 'prop_floor3_clutter_90s.glb',
  furnCourtyardRailing: 'prop_courtyard_railing_90s.glb',
  furn401Brazier: 'prop_401_brazier_90s.glb',
  furn401InnerAltar: 'prop_401_inner_altar_90s.glb',
  furn402CoalCrate: 'prop_402_coal_crate_90s.glb',
  furn403EmergencyLamp: 'prop_403_emergency_lamp_90s.glb',
  furn405PaperEffigy: 'prop_405_paper_effigy_90s.glb',
  furn405PaperCraftTable: 'prop_405_paper_craft_table_90s.glb',
  furn405WhiteLantern: 'prop_405_white_lantern_90s.glb',
  furnFloor4CorridorAltar: 'prop_floor4_corridor_altar_90s.glb',
  furn501MourningAltar: 'prop_501_mourning_altar_90s.glb',
  furn501FuneralWreath: 'prop_501_funeral_wreath_90s.glb',
  furn505OperaTrunk: 'prop_505_opera_trunk_90s.glb',
  furn505CostumeRack: 'prop_505_costume_rack_90s.glb',
  furn5fFirePump: 'prop_5f_fire_pump_90s.glb',
  furn603BurntStove: 'prop_603_burnt_stove_90s.glb',
  furn6fWaterManifold: 'prop_6f_water_manifold_90s.glb',
  furn404BurntShrine: 'prop_404_burnt_shrine_90s.glb',
  furn404CharredBed: 'prop_404_charred_bed_90s.glb',
  furn7fWaterTankPump: 'prop_7f_water_tank_pump_90s.glb',
  furn7fDryingRack: 'prop_7f_drying_rack_90s.glb',
  furn7fMasterConsole: 'prop_7f_master_console_90s.glb',
  furn7fRoofAcUnit: 'prop_7f_roof_ac_unit_90s.glb',
  furn7fRoofAntennaJunk: 'prop_7f_roof_antenna_junk_90s.glb',
} as const;

type PropModelKey = keyof typeof PROP_MODEL_FILES;

export const PROP_MODEL_TOTAL_COUNT = Object.keys(PROP_MODEL_FILES).length;

const FURNITURE_KIND_TO_TEMPLATE_KEY: Readonly<Record<FurnitureKind, PropModelKey>> = {
  furn_luohan_bed: 'furnLuohanBed',
  furn_console_table: 'furnConsoleTable',
  furn_desk: 'furnDesk',
  furn_shelf_cabinet: 'furnShelfCabinet',
  furn_armchair: 'furnArmchair',
  furn_tea_table: 'furnTeaTable',
  furn_stool: 'furnStool',
  furn_screen: 'furnScreen',
  furn_rug: 'furnRug',
  furn_lantern: 'furnLantern',
  furn_tofu_stove: 'furnTofuStove',
  furn_stone_mill: 'furnStoneMill',
  furn_tv_cabinet: 'furnTvCabinet',
  furn_bath_pool: 'furnBathPool',
  furn_sewing_machine: 'furnSewingMachine',
  furn_bookshelf_radio: 'furnBookshelfRadio',
  furn_corridor_clutter: 'furnCorridorClutter',
  furn_301_bed: 'furn301Bed',
  furn_301_curtain: 'furn301Curtain',
  furn_303_sofa: 'furn303Sofa',
  furn_303_fan: 'furn303Fan',
  furn_elec_cabinet: 'furnElecCabinet',
  furn_coal_heap: 'furnCoalHeap',
  furn_floor3_clutter: 'furnFloor3Clutter',
  furn_courtyard_railing: 'furnCourtyardRailing',
  furn_401_brazier: 'furn401Brazier',
  furn_401_inner_altar: 'furn401InnerAltar',
  furn_402_coal_crate: 'furn402CoalCrate',
  furn_403_emergency_lamp: 'furn403EmergencyLamp',
  furn_405_paper_effigy: 'furn405PaperEffigy',
  furn_405_paper_craft_table: 'furn405PaperCraftTable',
  furn_405_white_lantern: 'furn405WhiteLantern',
  furn_floor4_corridor_altar: 'furnFloor4CorridorAltar',
  furn_501_mourning_altar: 'furn501MourningAltar',
  furn_501_funeral_wreath: 'furn501FuneralWreath',
  furn_505_opera_trunk: 'furn505OperaTrunk',
  furn_505_costume_rack: 'furn505CostumeRack',
  furn_5f_fire_pump: 'furn5fFirePump',
  furn_603_burnt_stove: 'furn603BurntStove',
  furn_6f_water_manifold: 'furn6fWaterManifold',
  furn_404_burnt_shrine: 'furn404BurntShrine',
  furn_404_charred_bed: 'furn404CharredBed',
  furn_7f_water_tank_pump: 'furn7fWaterTankPump',
  furn_7f_drying_rack: 'furn7fDryingRack',
  furn_7f_master_console: 'furn7fMasterConsole',
  furn_7f_roof_ac_unit: 'furn7fRoofAcUnit',
  furn_7f_roof_antenna_junk: 'furn7fRoofAntennaJunk',
};

/**
 * Resolves the shared GLB template Group for a 1F antique furniture kind,
 * or returns null when unavailable (allowing clean procedural fallback).
 */
export function getFurnitureTemplate(
  templates: PropModelTemplates | null | undefined,
  kind: FurnitureKind
): THREE.Group | null {
  if (!templates) return null;
  const key = FURNITURE_KIND_TO_TEMPLATE_KEY[kind];
  return templates[key] ?? null;
}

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
  const forceDoubleSide =
    key === 'wardrobeWood' ||
    key === 'lockerIron' ||
    key === 'furnScreen' ||
    key === 'furnLantern' ||
    key === 'furn301Curtain' ||
    key === 'furn405PaperEffigy' ||
    key === 'furn405WhiteLantern' ||
    key === 'furn501FuneralWreath' ||
    key === 'furn505CostumeRack' ||
    key === 'furn7fDryingRack';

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
 * Loads all 11 1990s high-detail GLB architectural/equipment props and 10 1F antique Chinese furniture GLBs in parallel.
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

  // Optional MeshoptDecoder support for EXT_meshopt_compression GLBs (graceful fallback if unavailable)
  let meshoptDecoder: unknown = null;
  try {
    const meshoptMod = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    if (meshoptMod?.MeshoptDecoder) {
      if (meshoptMod.MeshoptDecoder.ready) {
        await meshoptMod.MeshoptDecoder.ready;
      }
      meshoptDecoder = meshoptMod.MeshoptDecoder;
    }
  } catch (err) {
    console.warn('[propModels] MeshoptDecoder unavailable, loading uncompressed GLBs only:', err);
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
        if (meshoptDecoder && typeof loader.setMeshoptDecoder === 'function') {
          loader.setMeshoptDecoder(meshoptDecoder as Parameters<typeof loader.setMeshoptDecoder>[0]);
        }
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
    furnLuohanBed: byKey.furnLuohanBed,
    furnConsoleTable: byKey.furnConsoleTable,
    furnDesk: byKey.furnDesk,
    furnShelfCabinet: byKey.furnShelfCabinet,
    furnArmchair: byKey.furnArmchair,
    furnTeaTable: byKey.furnTeaTable,
    furnStool: byKey.furnStool,
    furnScreen: byKey.furnScreen,
    furnRug: byKey.furnRug,
    furnLantern: byKey.furnLantern,
    washroomSink: byKey.washroomSink,
    transformer: byKey.transformer,
    mailbox: byKey.mailbox,
    dutyDeskSet: byKey.dutyDeskSet,
    furnTofuStove: byKey.furnTofuStove,
    furnStoneMill: byKey.furnStoneMill,
    furnTvCabinet: byKey.furnTvCabinet,
    furnBathPool: byKey.furnBathPool,
    furnSewingMachine: byKey.furnSewingMachine,
    furnBookshelfRadio: byKey.furnBookshelfRadio,
    furnCorridorClutter: byKey.furnCorridorClutter,
    furn301Bed: byKey.furn301Bed,
    furn301Curtain: byKey.furn301Curtain,
    furn303Sofa: byKey.furn303Sofa,
    furn303Fan: byKey.furn303Fan,
    furnElecCabinet: byKey.furnElecCabinet,
    furnCoalHeap: byKey.furnCoalHeap,
    furnFloor3Clutter: byKey.furnFloor3Clutter,
    furnCourtyardRailing: byKey.furnCourtyardRailing,
    furn401Brazier: byKey.furn401Brazier,
    furn401InnerAltar: byKey.furn401InnerAltar,
    furn402CoalCrate: byKey.furn402CoalCrate,
    furn403EmergencyLamp: byKey.furn403EmergencyLamp,
    furn405PaperEffigy: byKey.furn405PaperEffigy,
    furn405PaperCraftTable: byKey.furn405PaperCraftTable,
    furn405WhiteLantern: byKey.furn405WhiteLantern,
    furnFloor4CorridorAltar: byKey.furnFloor4CorridorAltar,
    furn501MourningAltar: byKey.furn501MourningAltar,
    furn501FuneralWreath: byKey.furn501FuneralWreath,
    furn505OperaTrunk: byKey.furn505OperaTrunk,
    furn505CostumeRack: byKey.furn505CostumeRack,
    furn5fFirePump: byKey.furn5fFirePump,
    furn603BurntStove: byKey.furn603BurntStove,
    furn6fWaterManifold: byKey.furn6fWaterManifold,
    furn404BurntShrine: byKey.furn404BurntShrine,
    furn404CharredBed: byKey.furn404CharredBed,
    furn7fWaterTankPump: byKey.furn7fWaterTankPump,
    furn7fDryingRack: byKey.furn7fDryingRack,
    furn7fMasterConsole: byKey.furn7fMasterConsole,
    furn7fRoofAcUnit: byKey.furn7fRoofAcUnit,
    furn7fRoofAntennaJunk: byKey.furn7fRoofAntennaJunk,
    textures,
    loadedCount,
    dispose: () => {
      sharedGeometries.forEach((g) => g.dispose());
      sharedMaterials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
