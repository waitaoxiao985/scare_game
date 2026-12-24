import * as THREE from 'three';
import {
  CELL_SIZE,
  DOOR_HEIGHT,
  DOOR_WIDTH,
  type CompiledBreakerSpec,
  type CompiledDoorSpec,
  type CompiledFloorData,
  type CompiledKeySpec,
  type CompiledRoomInfo,
  type CompiledSignSpec,
  type CompiledWardrobeSpec,
} from '../utils/buildingLayouts';
import {
  createDirectionalSignTexture,
  createDynamicPlaqueTexture,
  createExitLightboxTexture,
  createFloorStencilTexture,
  type CorridorTextureSet,
} from './corridorTextures';
import { mergeStaticSubtreeMeshes } from './propBatchUtils';
import {
  cloneInstanceStandardMaterial,
  extractPivotGroup,
  getFurnitureTemplate,
  isSharedPropGeometry,
  isSharedPropMaterial,
  type PropModelTemplates,
} from './propModelsLoader';
import {
  getFloorFurniturePlacements,
  type FloorFurniturePlacement,
} from '../utils/floorFurnitureLayout';
import type { ReactivePropMount } from './propProgressionRig';

function markNoShadowCast(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = false;
      child.userData.noShadowCast = true;
    }
  });
}

function getMeshMaterialName(mesh: THREE.Mesh): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return mat?.name ?? '';
}

/**
 * Helper that safely disposes all unique instance-owned geometries and materials inside a THREE.Group.
 * Shared GLB template geometries and materials are skipped and released centrally by `PropModelTemplates.dispose()`.
 */
export function disposeObjectTree(root: THREE.Object3D, extraTextures: THREE.Texture[] = []): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !isSharedPropGeometry(mesh.geometry)) {
      geos.add(mesh.geometry);
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => {
          if (m && !isSharedPropMaterial(m)) mats.add(m);
        });
      } else if (!isSharedPropMaterial(mesh.material)) {
        mats.add(mesh.material);
      }
    }
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  extraTextures.forEach((t) => t.dispose());
}

export interface InteractiveDoorRig {
  spec: CompiledDoorSpec;
  group: THREE.Group;
  leafPivot: THREE.Group;
  padlockGroup: THREE.Group | null;
  dispose: () => void;
}

function hashDoorKey(key: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function resolveDoorDecalTextures(
  floorNumber: number,
  isDoor404: boolean,
  seedKey: string,
  textures: CorridorTextureSet
): { coupletTex: THREE.Texture; fuTex: THREE.Texture } {
  if (isDoor404) {
    return {
      coupletTex: textures.decals.chunlianBlood,
      fuTex: textures.decals.fuBlood,
    };
  }
  if (floorNumber === 5) {
    return {
      coupletTex: textures.decals.chunlianMourning,
      fuTex: textures.decals.fuMourning,
    };
  }
  const h = hashDoorKey(`${floorNumber}:${seedKey}`);
  if (floorNumber <= 2) {
    return {
      coupletTex: textures.coupletMap,
      fuTex: h % 3 === 0 ? textures.decals.fuInverted : textures.decals.fuNormal,
    };
  }
  return {
    coupletTex: textures.decals.chunlianFaded,
    fuTex: h % 2 === 0 ? textures.decals.fuInverted : textures.decals.fuNormal,
  };
}

/**
 * Builds an illuminated enamel room-number plaque mounted directly on the corridor-facing
 * upper-center of a door leaf (`leafPivot`), so the number swings cleanly with the door.
 */
function createDoorLeafPlaqueMesh(
  plaqueText: string,
  maxAnisotropy: number,
  is404: boolean,
  leafW: number,
  usingGlb: boolean,
  isIronOr404: boolean,
  ownedTextures: THREE.Texture[]
): THREE.Mesh {
  const plaqueTex =
    typeof document !== 'undefined'
      ? createDynamicPlaqueTexture(plaqueText, maxAnisotropy, is404)
      : null;
  if (plaqueTex) ownedTextures.push(plaqueTex);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    emissive: is404 ? 0xff7060 : 0xdcebd8,
    emissiveMap: plaqueTex,
    emissiveIntensity: is404 ? 0.78 : 0.46,
    roughness: 0.42,
    metalness: 0.22,
  });
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.02), plaqueMat);
  const surfaceZ = usingGlb ? 0.031 : isIronOr404 ? 0.064 : 0.046;
  // On GLB wooden doors, y=2.17 sits flush over the template's blank top plate so zero blue stub peeks out.
  const plaqueY = usingGlb && !isIronOr404 ? 2.17 : 2.08;
  plaque.position.set(
    usingGlb ? (DOOR_WIDTH - 0.14) / 2 : leafW / 2,
    plaqueY,
    surfaceZ + 0.01
  );
  if (usingGlb) {
    // Counteract `leafPivot.scale.x` so enamel plaque text keeps its exact natural aspect ratio
    plaque.scale.x = (DOOR_WIDTH - 0.14) / leafW;
  }
  plaque.receiveShadow = true;
  markNoShadowCast(plaque);
  return plaque;
}

/**
 * Attaches corridor-side couplets, door-leaf enamel room plaque, Fu decal, and locked brass
 * padlock chain onto an interactive door rig (shared by both GLB and procedural fallback paths).
 */
function attachDoorCoupletsAndPadlock(
  spec: CompiledDoorSpec,
  textures: CorridorTextureSet,
  maxAnisotropy: number,
  ownedTextures: THREE.Texture[],
  group: THREE.Group,
  leafPivot: THREE.Group,
  leafW: number,
  floorNumber = 1,
  usingGlb = false
): THREE.Group | null {
  const isResidentialDoor = !spec.isIron && /\d{3}/.test(spec.plaqueCode);

  // Mount every interactive door's enamel room plaque directly on the corridor-facing door leaf
  if (spec.plaqueCode.trim().length > 0) {
    const is404 = Boolean(spec.isDoor404) || spec.plaqueCode.includes('404');
    const plaque = createDoorLeafPlaqueMesh(
      spec.plaqueCode,
      maxAnisotropy,
      is404,
      leafW,
      usingGlb,
      Boolean(spec.isIron || spec.isDoor404),
      ownedTextures
    );
    leafPivot.add(plaque);
  }

  // Room 404 & residential doors: corridor-side Spring Festival / mourning couplets + center Fu decal
  if (spec.isDoor404 || isResidentialDoor) {
    const { coupletTex, fuTex } = resolveDoorDecalTextures(
      floorNumber,
      Boolean(spec.isDoor404),
      spec.id,
      textures
    );

    const coupletMat = new THREE.MeshStandardMaterial({
      map: coupletTex,
      transparent: true,
      alphaTest: 0.3,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const coupletGeo = new THREE.PlaneGeometry(0.22, 1.28);
    const leftC = new THREE.Mesh(coupletGeo, coupletMat);
    leftC.position.set(-DOOR_WIDTH / 2 - 0.16, 1.46, 0.13);
    leftC.receiveShadow = true;
    const rightC = new THREE.Mesh(coupletGeo, coupletMat);
    rightC.position.set(DOOR_WIDTH / 2 + 0.16, 1.46, 0.13);
    rightC.receiveShadow = true;
    markNoShadowCast(leftC);
    markNoShadowCast(rightC);
    group.add(leftC, rightC);

    const fuMat = new THREE.MeshStandardMaterial({
      map: fuTex,
      transparent: true,
      alphaTest: 0.3,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const fuMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), fuMat);
    const fuX = usingGlb ? (DOOR_WIDTH - 0.14) / 2 : leafW / 2;
    const fuY = 1.66;
    const fuZ = usingGlb ? 0.031 : spec.isIron || spec.isDoor404 ? 0.064 : 0.046;
    fuMesh.position.set(fuX, fuY, fuZ);
    fuMesh.receiveShadow = true;
    markNoShadowCast(fuMesh);
    leafPivot.add(fuMesh);
  }

  // Heavy iron chain & brass padlock shown while locked
  let padlockGroup: THREE.Group | null = null;
  if (spec.lockedByKeyId) {
    padlockGroup = new THREE.Group();
    const chainMat = new THREE.MeshStandardMaterial({ color: 0x3b3d3a, roughness: 0.52, metalness: 0.8 });
    const lockMat = new THREE.MeshStandardMaterial({
      color: 0xb98c38,
      emissive: 0x2a1b05,
      emissiveIntensity: 0.45,
      roughness: 0.36,
      metalness: 0.85,
    });
    const hasp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.04), chainMat);
    hasp.position.set(leafW - 0.08, 1.18, 0.055);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.11, 0.045), lockMat);
    body.position.set(leafW - 0.06, 1.09, 0.078);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 6, 12, Math.PI), chainMat);
    shackle.position.set(leafW - 0.06, 1.145, 0.078);
    padlockGroup.add(hasp, body, shackle);
    markNoShadowCast(padlockGroup);
    mergeStaticSubtreeMeshes(padlockGroup);
    leafPivot.add(padlockGroup);
  }

  return padlockGroup;
}

/**
 * Builds a composite 1999 interactive hinged room/iron/404 door with frame jambs,
 * threshold, brass handle, peephole/bars, and removable padlock chain when locked.
 * Uses high-detail GLB door templates when provided, falling back to procedural geometry.
 */
export function createInteractiveDoorGroup(
  spec: CompiledDoorSpec,
  textures: CorridorTextureSet,
  maxAnisotropy: number,
  templates?: PropModelTemplates | null,
  floorNumber = 1
): InteractiveDoorRig {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);
  group.rotation.y = spec.rotY;
  const ownedTextures: THREE.Texture[] = [];

  const leafW = DOOR_WIDTH - 0.22;
  const glbTemplate =
    spec.isIron || spec.isDoor404 ? templates?.doorIron ?? null : templates?.doorWood ?? null;

  if (glbTemplate) {
    const modelRoot = glbTemplate.clone(true);
    const leafPivot = extractPivotGroup(modelRoot, 'DoorLeafPivot', group);
    if (leafPivot) {
      leafPivot.position.x = -leafW / 2;
      leafPivot.scale.x = leafW / (DOOR_WIDTH - 0.14);
      group.add(modelRoot);

      // Keep shadow casting limited to primary frame & leaf panels; fine hardware never casts shadows
      const configureDoorShadows = (root: THREE.Object3D) => {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.receiveShadow = true;
          const matName = getMeshMaterialName(obj);
          const isPrimaryPanel =
            matName === 'MAT_DoorWoodPaint' || matName === 'MAT_DoorIronPaint' || matName === '';
          if (isPrimaryPanel) {
            obj.castShadow = true;
          } else {
            markNoShadowCast(obj);
          }
        });
      };
      configureDoorShadows(modelRoot);
      configureDoorShadows(leafPivot);

      const padlockGroup = attachDoorCoupletsAndPadlock(
        spec,
        textures,
        maxAnisotropy,
        ownedTextures,
        group,
        leafPivot,
        leafW,
        floorNumber,
        true
      );

      return {
        spec,
        group,
        leafPivot,
        padlockGroup,
        dispose: () => disposeObjectTree(group, ownedTextures),
      };
    }
  }

  const frameMat = new THREE.MeshStandardMaterial({
    color: spec.isDoor404 ? 0x2c1614 : spec.isIron ? 0x1c3125 : 0x3b2619,
    roughness: 0.72,
    metalness: spec.isIron ? 0.55 : 0.12,
  });

  // Left jamb, right jamb, top transom bar, floor threshold
  const jambGeo = new THREE.BoxGeometry(0.11, DOOR_HEIGHT, 0.24);
  const leftJamb = new THREE.Mesh(jambGeo, frameMat);
  leftJamb.position.set(-DOOR_WIDTH / 2 + 0.055, DOOR_HEIGHT / 2, 0);
  const rightJamb = new THREE.Mesh(jambGeo, frameMat);
  rightJamb.position.set(DOOR_WIDTH / 2 - 0.055, DOOR_HEIGHT / 2, 0);

  const topFrame = new THREE.Mesh(new THREE.BoxGeometry(DOOR_WIDTH, 0.1, 0.25), frameMat);
  topFrame.position.set(0, DOOR_HEIGHT - 0.05, 0);

  const threshold = new THREE.Mesh(
    new THREE.BoxGeometry(DOOR_WIDTH, 0.035, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x3f433d, roughness: 0.85, metalness: 0.2 })
  );
  threshold.position.set(0, 0.0175, 0);
  markNoShadowCast(threshold);

  leftJamb.castShadow = true;
  rightJamb.castShadow = true;
  topFrame.castShadow = true;
  leftJamb.receiveShadow = true;
  rightJamb.receiveShadow = true;
  topFrame.receiveShadow = true;
  threshold.receiveShadow = true;

  group.add(leftJamb, rightJamb, topFrame, threshold);

  // Hinged leaf pivot anchored at left jamb inside edge (-leafW/2) so it swings inward (-Z)
  const leafH = DOOR_HEIGHT - 0.09;
  const leafPivot = new THREE.Group();
  leafPivot.position.set(-leafW / 2, 0, -0.02);
  group.add(leafPivot);

  const leafMat = new THREE.MeshStandardMaterial({
    color: spec.isDoor404 ? 0x252d28 : spec.isIron ? 0x1e3c2d : 0x563522,
    roughness: spec.isIron ? 0.62 : 0.78,
    metalness: spec.isIron ? 0.52 : 0.08,
  });
  const leafBody = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.065), leafMat);
  leafBody.position.set(leafW / 2, leafH / 2 + 0.02, 0);
  leafBody.castShadow = true;
  leafBody.receiveShadow = true;
  leafPivot.add(leafBody);

  // Inset recessed moldings / iron bars
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.isIron ? 0x15281e : 0x3e2517,
    roughness: 0.68,
    metalness: spec.isIron ? 0.65 : 0.1,
  });
  const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.22, 0.78, 0.082), trimMat);
  upperPanel.position.set(leafW / 2, 1.62, 0);
  upperPanel.receiveShadow = true;
  markNoShadowCast(upperPanel);
  const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.22, 0.72, 0.082), trimMat);
  lowerPanel.position.set(leafW / 2, 0.64, 0);
  lowerPanel.receiveShadow = true;
  markNoShadowCast(lowerPanel);
  leafPivot.add(upperPanel, lowerPanel);

  if (spec.isIron) {
    // 1999 green iron security grille bars across upper viewport
    const barMat = new THREE.MeshStandardMaterial({ color: 0x2d3a33, roughness: 0.45, metalness: 0.78 });
    for (let i = -2; i <= 2; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 6), barMat);
      bar.position.set(leafW / 2 + i * 0.13, 1.62, 0.048);
      markNoShadowCast(bar);
      leafPivot.add(bar);
    }
  } else {
    // Brass peephole on residential wooden door
    const peephole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.09, 10),
      new THREE.MeshStandardMaterial({ color: 0xb7964d, roughness: 0.34, metalness: 0.8 })
    );
    peephole.rotation.x = Math.PI / 2;
    peephole.position.set(leafW / 2, 1.56, 0);
    markNoShadowCast(peephole);
    leafPivot.add(peephole);
  }

  // Brass door handles on both faces
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9a554,
    roughness: 0.32,
    metalness: 0.84,
  });
  const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.09), brassMat);
  handlePlate.position.set(leafW - 0.12, 1.05, 0);
  const knobFront = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), brassMat);
  knobFront.rotation.z = Math.PI / 2;
  knobFront.position.set(leafW - 0.17, 1.05, 0.068);
  const knobBack = knobFront.clone();
  knobBack.position.z = -0.068;
  markNoShadowCast(handlePlate);
  markNoShadowCast(knobFront);
  markNoShadowCast(knobBack);
  leafPivot.add(handlePlate, knobFront, knobBack);

  const padlockGroup = attachDoorCoupletsAndPadlock(
    spec,
    textures,
    maxAnisotropy,
    ownedTextures,
    group,
    leafPivot,
    leafW,
    floorNumber,
    false
  );

  // Batch static frame & door leaf sub-parts into minimal draw calls
  mergeStaticSubtreeMeshes(group, { skipObjects: new Set([leafPivot]) });
  mergeStaticSubtreeMeshes(leafPivot, {
    skipObjects: padlockGroup ? new Set([padlockGroup]) : undefined,
  });

  return {
    spec,
    group,
    leafPivot,
    padlockGroup,
    dispose: () => disposeObjectTree(group, ownedTextures),
  };
}

export interface WardrobeRig {
  spec: CompiledWardrobeSpec;
  group: THREE.Group;
  leftLeaf: THREE.Group;
  rightLeaf: THREE.Group;
  dispose: () => void;
}

/**
 * Builds an enterable 1999 vintage Chinese tall wooden louvered wardrobe or corridor iron locker
 * (bottom-center pivot). Interior cavity is hollow so the camera can safely hide inside and peek
 * through the front slats. Uses GLB templates when provided, falling back to procedural geometry.
 */
export function createWardrobeGroup(
  spec: CompiledWardrobeSpec,
  textures: CorridorTextureSet,
  templates?: PropModelTemplates | null
): WardrobeRig {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);
  group.rotation.y = spec.rotY;

  const isIronLocker =
    spec.roomKey === '' ||
    spec.id.includes('corridor') ||
    spec.label.includes('铁柜') ||
    spec.label.includes('铁皮') ||
    spec.label.includes('走廊');
  const glbTemplate = isIronLocker
    ? templates?.lockerIron ?? templates?.wardrobeWood ?? null
    : templates?.wardrobeWood ?? null;

  if (glbTemplate) {
    const modelRoot = glbTemplate.clone(true);
    const leftLeaf = extractPivotGroup(modelRoot, 'LeftDoorPivot', group);
    const rightLeaf = extractPivotGroup(modelRoot, 'RightDoorPivot', group);
    if (leftLeaf && rightLeaf) {
      group.add(modelRoot);

      const configureWardrobeShadows = (root: THREE.Object3D) => {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.receiveShadow = true;
          const matName = getMeshMaterialName(obj);
          const isPrimaryShell =
            matName === 'M_Wood_Walnut' || matName === 'M_Iron_PaintGreen' || matName === '';
          if (isPrimaryShell) {
            obj.castShadow = true;
          } else {
            markNoShadowCast(obj);
          }
        });
      };
      configureWardrobeShadows(modelRoot);
      configureWardrobeShadows(leftLeaf);
      configureWardrobeShadows(rightLeaf);

      return {
        spec,
        group,
        leftLeaf,
        rightLeaf,
        dispose: () => disposeObjectTree(group),
      };
    }
  }

  const w = 1.04;
  const h = 2.08;
  const d = 0.68;

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.roomWoodMap,
    color: 0x6b452c,
    roughness: 0.78,
    metalness: 0.05,
  });
  const darkInsideMat = new THREE.MeshStandardMaterial({
    color: 0x120d0a,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x3b2314,
    roughness: 0.72,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29e52,
    roughness: 0.34,
    metalness: 0.82,
  });

  // Back wall, Left side, Right side, Top cornice, Base plinth (open front + hollow interior)
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), darkInsideMat);
  backPanel.position.set(0, h / 2, -d / 2 + 0.025);
  backPanel.receiveShadow = true;
  markNoShadowCast(backPanel);
  const leftSide = new THREE.Mesh(new THREE.BoxGeometry(0.055, h, d), woodMat);
  leftSide.position.set(-w / 2 + 0.0275, h / 2, 0);
  leftSide.castShadow = true;
  leftSide.receiveShadow = true;
  const rightSide = new THREE.Mesh(new THREE.BoxGeometry(0.055, h, d), woodMat);
  rightSide.position.set(w / 2 - 0.0275, h / 2, 0);
  rightSide.castShadow = true;
  rightSide.receiveShadow = true;
  const topCrown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.08, d + 0.06), trimMat);
  topCrown.position.set(0, h + 0.02, 0.01);
  topCrown.castShadow = true;
  topCrown.receiveShadow = true;
  const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.1, d + 0.02), trimMat);
  basePlinth.position.set(0, 0.05, 0);
  basePlinth.receiveShadow = true;
  markNoShadowCast(basePlinth);
  group.add(backPanel, leftSide, rightSide, topCrown, basePlinth);

  // Two hinged front louvered doors
  const leafW = (w - 0.12) / 2;
  const leafH = h - 0.14;
  const makeLeaf = (isLeft: boolean) => {
    const pivot = new THREE.Group();
    pivot.position.set(isLeft ? -w / 2 + 0.05 : w / 2 - 0.05, 0.1, d / 2 - 0.02);
    const dir = isLeft ? 1 : -1;

    const stileOuter = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.035), woodMat);
    stileOuter.position.set(dir * 0.032, leafH / 2, 0);
    stileOuter.castShadow = true;
    stileOuter.receiveShadow = true;
    const stileInner = new THREE.Mesh(new THREE.BoxGeometry(0.065, leafH, 0.035), woodMat);
    stileInner.position.set(dir * (leafW - 0.032), leafH / 2, 0);
    stileInner.castShadow = true;
    stileInner.receiveShadow = true;
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.12, 0.035), woodMat);
    railTop.position.set(dir * (leafW / 2), leafH - 0.06, 0);
    railTop.castShadow = true;
    railTop.receiveShadow = true;
    const railBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.34, 0.035), woodMat);
    railBot.position.set(dir * (leafW / 2), 0.17, 0);
    railBot.castShadow = true;
    railBot.receiveShadow = true;
    pivot.add(stileOuter, stileInner, railTop, railBot);

    // Horizontal wooden slats (louver gaps visible from inside & outside — batched, skip shadow cast)
    for (let s = 0; s < 10; s++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.12, 0.075, 0.024), trimMat);
      slat.position.set(dir * (leafW / 2), 0.42 + s * 0.135, 0);
      slat.rotation.x = 0.24;
      slat.receiveShadow = true;
      markNoShadowCast(slat);
      pivot.add(slat);
    }

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.04), brassMat);
    handle.position.set(dir * (leafW - 0.055), 0.96, 0.028);
    markNoShadowCast(handle);
    pivot.add(handle);

    mergeStaticSubtreeMeshes(pivot);
    group.add(pivot);
    return pivot;
  };

  const leftLeaf = makeLeaf(true);
  const rightLeaf = makeLeaf(false);

  mergeStaticSubtreeMeshes(group, { skipObjects: new Set([leftLeaf, rightLeaf]) });

  return {
    spec,
    group,
    leftLeaf,
    rightLeaf,
    dispose: () => disposeObjectTree(group),
  };
}

export interface CircuitBreakerRig {
  spec: CompiledBreakerSpec;
  group: THREE.Group;
  leverPivot: THREE.Group;
  statusLightMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Builds a wall-mounted 1999 industrial knife-switch circuit breaker box with throwable red lever & status lamp.
 * Uses high-detail GLB template when provided, falling back to procedural geometry.
 */
export function createCircuitBreakerGroup(
  spec: CompiledBreakerSpec,
  templates?: PropModelTemplates | null
): CircuitBreakerRig {
  const group = new THREE.Group();
  group.position.set(spec.x, spec.y, spec.z);
  group.rotation.y = spec.rotY;

  if (templates?.breaker) {
    const modelRoot = templates.breaker.clone(true);
    const leverPivot = extractPivotGroup(modelRoot, 'BreakerLeverPivot', group);
    const ledNode = modelRoot.getObjectByName('BreakerStatusLed');
    const statusLightMat = ledNode ? cloneInstanceStandardMaterial(ledNode) : null;
    if (leverPivot && ledNode && statusLightMat) {
      group.add(modelRoot);

      // Down (+0.85) = power OFF; Up (-0.78) = power ON
      leverPivot.rotation.x = 0.85;
      markNoShadowCast(leverPivot);
      markNoShadowCast(ledNode);

      statusLightMat.color.setHex(0xff3b2f);
      statusLightMat.emissive.setHex(0xff281b);
      statusLightMat.emissiveIntensity = 1.8;
      statusLightMat.needsUpdate = true;

      // Only the main breaker housing casts shadow; conduits, warning plates, copper & porcelain do not
      let assignedMainShadow = false;
      modelRoot.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.receiveShadow = true;
        if (obj.userData.noShadowCast) return;
        const matName = getMeshMaterialName(obj).toLowerCase();
        const isFineDetail =
          /led|glass|warn|sign|label|copper|brass|porcelain|ceramic|pipe|conduit|handle|bakelite|rivet|bolt/.test(
            matName
          );
        if (!isFineDetail && !assignedMainShadow) {
          obj.castShadow = true;
          assignedMainShadow = true;
        } else {
          markNoShadowCast(obj);
        }
      });

      return {
        spec,
        group,
        leverPivot,
        statusLightMat,
        dispose: () => disposeObjectTree(group),
      };
    }
  }

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x26342c,
    roughness: 0.56,
    metalness: 0.65,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x4b2f20,
    roughness: 0.82,
    metalness: 0.35,
  });

  // Main enclosure box
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.2), steelMat);
  housing.castShadow = true;
  housing.receiveShadow = true;
  group.add(housing);

  // Conduit pipes top & bottom
  const pipeGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.9, 8);
  const topPipe = new THREE.Mesh(pipeGeo, rustMat);
  topPipe.position.set(-0.14, 0.78, -0.02);
  markNoShadowCast(topPipe);
  const botPipe = new THREE.Mesh(pipeGeo, rustMat);
  botPipe.position.set(0.14, -0.78, -0.02);
  markNoShadowCast(botPipe);
  group.add(topPipe, botPipe);

  // Yellow-black warning stripe plate
  const warnPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.1, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xc99c2e, roughness: 0.65, metalness: 0.15 })
  );
  warnPlate.position.set(0, 0.25, 0.105);
  markNoShadowCast(warnPlate);
  group.add(warnPlate);

  // Porcelain switch base & throwable knife-switch lever pivot
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, -0.04, 0.11);
  leverPivot.rotation.x = 0.85; // Down = power OFF; Up (-0.75) = power ON
  group.add(leverPivot);

  const armMat = new THREE.MeshStandardMaterial({ color: 0x8c9692, roughness: 0.38, metalness: 0.85 });
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.024), armMat);
  armL.position.set(-0.08, 0.11, 0.05);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.024), armMat);
  armR.position.set(0.08, 0.11, 0.05);
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.26, 10),
    new THREE.MeshStandardMaterial({
      color: 0xb8241c,
      emissive: 0x3b0a07,
      emissiveIntensity: 0.45,
      roughness: 0.42,
      metalness: 0.15,
    })
  );
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0, 0.21, 0.07);
  leverPivot.add(armL, armR, handle);
  markNoShadowCast(leverPivot);
  mergeStaticSubtreeMeshes(leverPivot);

  // Pilot status bulb (crimson red when OFF, emerald green when ON)
  const statusLightMat = new THREE.MeshStandardMaterial({
    color: 0xff3b2f,
    emissive: 0xff281b,
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.1,
  });
  const pilotBulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), statusLightMat);
  pilotBulb.position.set(0.18, 0.25, 0.12);
  markNoShadowCast(pilotBulb);
  group.add(pilotBulb);

  mergeStaticSubtreeMeshes(group, { skipObjects: new Set([leverPivot, pilotBulb]) });

  return {
    spec,
    group,
    leverPivot,
    statusLightMat,
    dispose: () => disposeObjectTree(group),
  };
}

export interface KeyPickupRig {
  spec: CompiledKeySpec;
  group: THREE.Group;
  keyGroup: THREE.Group;
  glowRing: THREE.Mesh;
  dispose: () => void;
}

/**
 * Builds a collectible 1999 vintage brass/iron key resting on a weathered wooden stool with a subtle amber glint ring.
 */
export function createKeyPickupGroup(spec: CompiledKeySpec): KeyPickupRig {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);

  // Small 1999 wooden three-legged / square stool so the key rests cleanly at waist/knee eye level
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x523421, roughness: 0.84, metalness: 0.04 });
  const stoolTop = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.045, 0.38), woodMat);
  stoolTop.position.y = 0.56;
  stoolTop.castShadow = true;
  stoolTop.receiveShadow = true;
  group.add(stoolTop);

  const legGeo = new THREE.BoxGeometry(0.04, 0.56, 0.04);
  [
    [-0.14, -0.14],
    [0.14, -0.14],
    [-0.14, 0.14],
    [0.14, 0.14],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(legGeo, woodMat);
    leg.position.set(lx, 0.28, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    group.add(leg);
  });

  // Composite vintage key + red fabric ribbon tag
  const keyGroup = new THREE.Group();
  keyGroup.position.set(0, 0.66, 0);
  group.add(keyGroup);

  const keyMat = new THREE.MeshStandardMaterial({
    color: 0xe3ba57,
    emissive: 0x6b4b12,
    emissiveIntensity: 0.28,
    roughness: 0.28,
    metalness: 0.88,
  });
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.012, 8, 14), keyMat);
  bow.position.set(-0.08, 0, 0);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.16, 8), keyMat);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(0.04, 0, 0);
  const tooth1 = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.036, 0.012), keyMat);
  tooth1.position.set(0.085, -0.02, 0);
  const tooth2 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.028, 0.012), keyMat);
  tooth2.position.set(0.112, -0.016, 0);
  const redTag = new THREE.Mesh(
    new THREE.BoxGeometry(0.085, 0.036, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xb62720, emissive: 0x3b0b09, emissiveIntensity: 0.4, roughness: 0.7 })
  );
  redTag.position.set(-0.145, 0.01, 0);
  redTag.rotation.z = 0.25;
  keyGroup.add(bow, shaft, tooth1, tooth2, redTag);
  markNoShadowCast(keyGroup);
  mergeStaticSubtreeMeshes(keyGroup);

  const glowRing = new THREE.Mesh(
    new THREE.RingGeometry(0.075, 0.09, 18),
    new THREE.MeshBasicMaterial({
      color: 0x9e8248,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.y = 0.59;
  markNoShadowCast(glowRing);
  group.add(glowRing);

  mergeStaticSubtreeMeshes(group, { skipObjects: new Set([keyGroup, glowRing]) });

  return {
    spec,
    group,
    keyGroup,
    glowRing,
    dispose: () => disposeObjectTree(group),
  };
}

export interface DiegeticSignRig {
  spec: CompiledSignSpec;
  group: THREE.Group;
  setLit?: (lit: boolean) => void;
  dispose: () => void;
}

/**
 * Builds a wall-mounted diegetic wayfinding sign (enamel room plaque, painted floor stencil,
 * directional corridor sign, or glowing emerald exit lightbox) for hardcore zero-minimap navigation.
 */
export function createDiegeticSignGroup(
  spec: CompiledSignSpec,
  maxAnisotropy: number,
  initialLit = true
): DiegeticSignRig {
  const group = new THREE.Group();
  group.position.set(spec.x, spec.y, spec.z);
  group.rotation.y = spec.rotY;

  const extraTextures: THREE.Texture[] = [];

  if (spec.kind === 'room_plaque') {
    const is404 = spec.text.includes('404');
    const tex = createDynamicPlaqueTexture(spec.text, maxAnisotropy, is404);
    extraTextures.push(tex);
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.24, 0.026),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: is404 ? 0xff7060 : 0xdcebd8,
        emissiveMap: tex,
        emissiveIntensity: is404 ? 0.78 : 0.46,
        roughness: 0.42,
        metalness: 0.22,
      })
    );
    group.add(plate);
    return { spec, group, dispose: () => disposeObjectTree(group, extraTextures) };
  }

  if (spec.kind === 'exit_lightbox') {
    const litTex = createExitLightboxTexture(spec.text, spec.subtext, true, maxAnisotropy);
    const dimTex = createExitLightboxTexture(spec.text, spec.subtext, false, maxAnisotropy);
    extraTextures.push(litTex, dimTex);

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.04, 0.4, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x222925, roughness: 0.5, metalness: 0.65 })
    );
    const faceMat = new THREE.MeshStandardMaterial({
      map: initialLit ? litTex : dimTex,
      emissive: initialLit ? 0x2fd67b : 0x101c15,
      emissiveMap: initialLit ? litTex : dimTex,
      emissiveIntensity: initialLit ? 1.4 : 0.35,
      roughness: 0.3,
      metalness: 0.05,
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.34), faceMat);
    face.position.z = 0.043;
    group.add(frame, face);

    return {
      spec,
      group,
      setLit: (lit: boolean) => {
        faceMat.map = lit ? litTex : dimTex;
        faceMat.emissiveMap = lit ? litTex : dimTex;
        faceMat.emissive.setHex(lit ? 0x2fd67b : 0x101c15);
        faceMat.emissiveIntensity = lit ? 1.4 : 0.35;
        faceMat.needsUpdate = true;
      },
      dispose: () => disposeObjectTree(group, extraTextures),
    };
  }

  const tex =
    spec.kind === 'floor_stencil'
      ? createFloorStencilTexture(spec.text, spec.subtext, maxAnisotropy)
      : createDirectionalSignTexture(spec.text, spec.subtext, maxAnisotropy);
  extraTextures.push(tex);

  const stencilPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 1.05),
    new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.06,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.94,
      metalness: 0.0,
      emissive: spec.kind === 'floor_stencil' ? 0x6a221c : 0x7c745e,
      emissiveMap: tex,
      emissiveIntensity: 0.14,
    })
  );
  stencilPlane.position.z = 0.008;
  stencilPlane.castShadow = false;
  stencilPlane.receiveShadow = true;
  group.add(stencilPlane);

  return {
    spec,
    group,
    dispose: () => disposeObjectTree(group, extraTextures),
  };
}

/**
 * Builds procedural desktop props (green banker lamp, vintage red thermos, meter ledger)
 * seated cleanly on a flat desktop surface at `desktopTopY` in local space.
 */
function buildDutyDesktopProps(
  steelMat: THREE.MeshStandardMaterial,
  desktopTopY: number
): THREE.Group {
  const propsGroup = new THREE.Group();
  const thermos = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.065, 0.34, 10),
    new THREE.MeshStandardMaterial({ color: 0x8f2920, roughness: 0.44, metalness: 0.35 })
  );
  thermos.position.set(-0.42, desktopTopY + 0.17, -0.06);
  const ledger = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.035, 0.21),
    new THREE.MeshStandardMaterial({ color: 0x243b2a, roughness: 0.86 })
  );
  ledger.position.set(0.04, desktopTopY + 0.0175, 0.04);
  ledger.rotation.y = 0.18;
  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.12, 0.1, 10),
    new THREE.MeshStandardMaterial({
      color: 0x1e5c36,
      emissive: 0x154024,
      emissiveIntensity: 0.65,
      roughness: 0.35,
    })
  );
  lampShade.position.set(0.46, desktopTopY + 0.29, -0.07);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.28, 8), steelMat);
  lampStem.position.set(0.46, desktopTopY + 0.14, -0.07);
  [thermos, ledger, lampShade, lampStem].forEach(markNoShadowCast);
  propsGroup.add(thermos, ledger, lampShade, lampStem);
  return propsGroup;
}

/**
 * Generates atmospheric 1999 composite furniture inside each enterable room based on its archetype.
 * On 1F, mounts curated high-detail antique Chinese GLB furniture when templates are available,
 * gracefully falling back to procedural geometry if any template fails to load.
 */
export function createRoomFurnitureGroup(
  room: CompiledRoomInfo,
  textures: CorridorTextureSet,
  floorNumber = 0,
  templates?: PropModelTemplates | null
): {
  group: THREE.Group;
  lanternGlowMat: THREE.MeshStandardMaterial | null;
  reactiveMounts: ReactivePropMount[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  if (room.cells.length === 0) {
    return { group, lanternGlowMat: null, reactiveMounts: [], dispose: () => {} };
  }

  // Keep GLB furniture clones in a dedicated subtree excluded from mergeStaticSubtreeMeshes
  // so shared GLB BufferGeometries are NEVER merged or disposed on floor teardown.
  const glbGroup = new THREE.Group();
  glbGroup.name = `RoomFurnitureGLB_${room.key}`;
  const proceduralGroup = new THREE.Group();
  proceduralGroup.name = `RoomFurnitureProc_${room.key}`;

  const floorPlacements = getFloorFurniturePlacements(floorNumber, room.key);
  const reactiveMounts: ReactivePropMount[] = [];
  let mountedGlbCount = 0;
  let mountedDeskPlacement: FloorFurniturePlacement | null = null;
  let lanternGlowMat: THREE.MeshStandardMaterial | null = null;

  for (let i = 0; i < floorPlacements.length; i++) {
    const p = floorPlacements[i];
    const tpl = getFurnitureTemplate(templates, p.kind);
    if (!tpl) continue;

    const instance = tpl.clone(true);
    instance.name = `Furn${floorNumber}F_${p.id}`;
    instance.position.set(p.x, p.y, p.z);
    instance.rotation.y = p.rotY;
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      if (!p.castShadow) {
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      } else {
        obj.castShadow = true;
      }
      if (p.kind === 'furn_lantern') {
        const mat = !Array.isArray(obj.material) ? obj.material : null;
        if (mat instanceof THREE.MeshStandardMaterial) {
          // Inner silk/paper shade primitive has a smaller bounding radius (~0.187m vs outer carved wood frame ~0.276m)
          if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          const bb = obj.geometry.boundingBox;
          const spanX = bb ? bb.max.x - bb.min.x : 1;
          const isPaperShade =
            mat.name === 'da14bb4e-3b83-4739-964a-12e0ba81eb63' || spanX < 0.44;
          if (isPaperShade) {
            const paperClone = mat.clone();
            paperClone.userData = { ...paperClone.userData, sharedPropMaterial: false };
            paperClone.emissive.setHex(0xe8832a);
            paperClone.emissiveIntensity = 1.1;
            paperClone.roughness = 0.72;
            obj.material = paperClone;
            lanternGlowMat = paperClone;
          }
        }
      }
    });
    if (p.kind === 'furn_lantern') {
      // Warm amber candle/bulb core tucked cleanly inside the Chinese lantern silk shade
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xffd28a,
        emissive: 0xff9230,
        emissiveIntensity: 1.45,
        roughness: 0.35,
      });
      coreMat.userData = { sharedPropMaterial: false };
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), coreMat);
      coreMesh.position.set(0, 0.22, 0);
      markNoShadowCast(coreMesh);
      instance.add(coreMesh);
      if (!lanternGlowMat) {
        lanternGlowMat = coreMat;
      }
    }
    glbGroup.add(instance);
    reactiveMounts.push({ placement: p, root: instance });
    mountedGlbCount++;
    if (p.kind === 'furn_desk') {
      mountedDeskPlacement = p;
    }
  }

  // Pick a corner anchor cell inside the room for procedural centerpiece furniture
  const anchor = room.cells[room.cells.length - 1];
  const anchor2 = room.cells[0];
  const furnitureAnchor = { x: room.furnitureAnchorX, z: room.furnitureAnchorZ };

  const woodDark = new THREE.MeshStandardMaterial({
    map: textures.roomWoodMap,
    color: 0x5c3a25,
    roughness: 0.8,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x3b4540, roughness: 0.55, metalness: 0.68 });
  const porcelainMat = new THREE.MeshStandardMaterial({ color: 0xc8cec5, roughness: 0.38, metalness: 0.08 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0xd6d2c4, roughness: 0.92, metalness: 0 });
  const redClothMat = new THREE.MeshStandardMaterial({ color: 0x7d1c16, roughness: 0.88, metalness: 0 });

  if (room.archetype === 'duty_office') {
    if (mountedDeskPlacement) {
      if (templates?.dutyDeskSet) {
        const deskSet = templates.dutyDeskSet.clone(true);
        deskSet.name = `EquipGLB_DutyDeskSet_${room.key}`;
        deskSet.position.set(
          mountedDeskPlacement.x,
          mountedDeskPlacement.desktopTopY ?? 0.76,
          mountedDeskPlacement.z
        );
        deskSet.rotation.y = mountedDeskPlacement.rotY;
        deskSet.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.receiveShadow = true;
          obj.castShadow = false;
          obj.userData.noShadowCast = true;
        });
        glbGroup.add(deskSet);
      } else {
        // 1F GLB desk replaces the procedural desk box; perch banker lamp, thermos & ledger on desktop
        const desktopProps = buildDutyDesktopProps(steelMat, mountedDeskPlacement.desktopTopY ?? 0.77);
        desktopProps.position.set(mountedDeskPlacement.x, mountedDeskPlacement.y, mountedDeskPlacement.z);
        desktopProps.rotation.y = mountedDeskPlacement.rotY;
        proceduralGroup.add(desktopProps);
      }
    } else {
      // 1999 Night-Duty Desk + Green Banker Lamp + Stacked Meter Ledgers (procedural fallback / 2F-7F)
      const desk = new THREE.Group();
      desk.position.set(anchor.x, 0, anchor.z);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.055, 0.62), woodDark);
      top.position.y = 0.76;
      const pedL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.74, 0.56), woodDark);
      pedL.position.set(-0.38, 0.37, 0);
      const pedR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.74, 0.56), woodDark);
      pedR.position.set(0.38, 0.37, 0);
      const desktopProps = buildDutyDesktopProps(steelMat, 0.788);
      desk.add(top, pedL, pedR, desktopProps);
      [top, pedL, pedR].forEach((m) => {
        m.castShadow = true;
        m.receiveShadow = true;
      });
      proceduralGroup.add(desk);
    }
  } else if (room.archetype === 'living_room') {
    if (mountedGlbCount > 0) {
      // Curated GLB living room / parlor ensemble replaces the procedural CRT box
    } else {
      // 1999 21-inch CRT TV on wooden cabinet + low tea table (2F-7F & 1F procedural fallback)
      const tvGroup = new THREE.Group();
      tvGroup.position.set(anchor.x, 0, anchor.z);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 0.48), woodDark);
      stand.position.y = 0.31;
      stand.castShadow = true;
      stand.receiveShadow = true;
      const crtBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.46, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x262826, roughness: 0.58, metalness: 0.22 })
      );
      crtBody.position.set(0, 0.85, 0);
      crtBody.castShadow = true;
      crtBody.receiveShadow = true;
      const crtScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.44, 0.34),
        new THREE.MeshStandardMaterial({
          color: 0x3b4844,
          emissive: 0x1e2c2a,
          emissiveIntensity: 0.45,
          roughness: 0.18,
        })
      );
      crtScreen.position.set(0, 0.86, 0.215);
      const antL = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.48, 6), steelMat);
      antL.position.set(-0.08, 1.26, -0.05);
      antL.rotation.z = 0.42;
      const antR = antL.clone();
      antR.position.x = 0.08;
      antR.rotation.z = -0.42;
      [crtScreen, antL, antR].forEach(markNoShadowCast);
      tvGroup.add(stand, crtBody, crtScreen, antL, antR);
      proceduralGroup.add(tvGroup);
    }
  } else if (room.archetype === 'kitchen') {
    if (mountedGlbCount > 0) {
      // Curated GLB kitchen props (e.g. 2F 203 brick tofu stove) replace the procedural stove box
    } else {
      // Concrete tiled stove counter + iron wok + enamel basin
      const stove = new THREE.Group();
      stove.position.set(anchor.x, 0, anchor.z);
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.78, 0.58),
        new THREE.MeshStandardMaterial({ map: textures.roomTileMap, roughness: 0.65 })
      );
      counter.position.y = 0.39;
      counter.castShadow = true;
      counter.receiveShadow = true;
      const wok = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        new THREE.MeshStandardMaterial({ color: 0x191b1a, roughness: 0.48, metalness: 0.72, side: THREE.DoubleSide })
      );
      wok.position.set(-0.22, 0.92, 0);
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.14, 0.11, 12),
        porcelainMat
      );
      basin.position.set(0.26, 0.84, 0.02);
      [wok, basin].forEach(markNoShadowCast);
      stove.add(counter, wok, basin);
      proceduralGroup.add(stove);
    }
  } else if (room.archetype === 'bathroom') {
    if (templates?.washroomSink) {
      const sinkGlb = templates.washroomSink.clone(true);
      sinkGlb.name = `EquipGLB_WashroomSink_${room.key}`;
      sinkGlb.position.set(furnitureAnchor.x, 0, furnitureAnchor.z);
      sinkGlb.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.receiveShadow = true;
        obj.castShadow = true;
      });
      glbGroup.add(sinkGlb);
    } else {
      // Concrete public washroom trough + rusted faucets + vertical standpipes + galvanized mop bucket
      const bath = new THREE.Group();
      bath.position.set(furnitureAnchor.x, 0, furnitureAnchor.z);
      const tub = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.58, 0.66), porcelainMat);
      tub.position.y = 0.29;
      tub.castShadow = true;
      tub.receiveShadow = true;
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(1.04, 0.52),
        new THREE.MeshStandardMaterial({ color: 0x182622, roughness: 0.12, metalness: 0.2 })
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.59;
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.2, 8), steelMat);
      pipe.position.set(-0.48, 1.1, -0.24);
      [water, pipe].forEach(markNoShadowCast);
      bath.add(tub, water, pipe);
      if (floorNumber === 1) {
        // 1990s 筒子楼一层公共水房：三连生锈铁水龙头 + 瓷砖挡水板 + 竖向供水立管 + 铁皮拖把桶
        const splash = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.62, 0.05), porcelainMat);
        splash.position.set(0, 0.88, -0.31);
        splash.receiveShadow = true;
        markNoShadowCast(splash);
        const horizPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.16, 8), steelMat);
        horizPipe.rotation.z = Math.PI / 2;
        horizPipe.position.set(0, 0.96, -0.27);
        markNoShadowCast(horizPipe);
        bath.add(splash, horizPipe);
        for (const fx of [-0.36, 0, 0.36]) {
          const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 6), steelMat);
          spout.rotation.x = Math.PI / 2;
          spout.position.set(fx, 0.94, -0.2);
          const knob = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.018, 0.02), steelMat);
          knob.position.set(fx, 0.99, -0.22);
          [spout, knob].forEach(markNoShadowCast);
          bath.add(spout, knob);
        }
        const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.3, 10), steelMat);
        bucket.position.set(0.46, 0.15, 0.52);
        markNoShadowCast(bucket);
        bath.add(bucket);
      }
      proceduralGroup.add(bath);
    }
  } else if (
    room.archetype === 'electrical' ||
    (room.archetype === 'rooftop_pump' && mountedGlbCount === 0)
  ) {
    if (room.archetype === 'electrical' && templates?.transformer) {
      const transformerGlb = templates.transformer.clone(true);
      transformerGlb.name = `EquipGLB_Transformer_${room.key}`;
      transformerGlb.position.set(furnitureAnchor.x, 0, furnitureAnchor.z);
      transformerGlb.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.receiveShadow = true;
        obj.castShadow = true;
      });
      glbGroup.add(transformerGlb);
    } else {
      // High-voltage transformer cabinet / blue iron water pump drum (kept on 1F alongside GLB workbench)
      const equip = new THREE.Group();
      equip.position.set(furnitureAnchor.x, 0, furnitureAnchor.z);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.42, 0.58), steelMat);
      cab.position.y = 0.71;
      cab.castShadow = true;
      cab.receiveShadow = true;
      const coil = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.72, 12),
        new THREE.MeshStandardMaterial({ color: 0x204736, roughness: 0.52, metalness: 0.62 })
      );
      coil.rotation.z = Math.PI / 2;
      coil.position.set(0, 1.56, 0);
      coil.castShadow = true;
      coil.receiveShadow = true;
      const gauge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12),
        new THREE.MeshStandardMaterial({ color: 0xe8e0c8, emissive: 0x262116, emissiveIntensity: 0.35 })
      );
      gauge.rotation.x = Math.PI / 2;
      gauge.position.set(0, 1.12, 0.3);
      markNoShadowCast(gauge);
      equip.add(cab, coil, gauge);
      proceduralGroup.add(equip);
    }
  } else if (room.archetype === 'mourning_hall' && mountedGlbCount === 0) {
    // 501 Mourning Altar with white cloth, brass censer, two flickering red/white candles & funeral wreath ring
    const altar = new THREE.Group();
    altar.position.set(room.centerX, 0, room.centerZ);
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.86, 0.62), woodDark);
    table.position.y = 0.43;
    table.castShadow = true;
    table.receiveShadow = true;
    const drape = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.78, 0.65), clothMat);
    drape.position.y = 0.48;
    drape.receiveShadow = true;
    markNoShadowCast(drape);
    const tablet = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.42, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.6 })
    );
    tablet.position.set(0, 1.08, -0.14);
    const censer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.08, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: 0x8f7438, roughness: 0.45, metalness: 0.75 })
    );
    censer.position.set(0, 0.94, 0.12);
    [tablet, censer].forEach(markNoShadowCast);
    const candleGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.22, 8);
    const candleMat = new THREE.MeshStandardMaterial({ color: 0xeae5d5, roughness: 0.7 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    [-0.42, 0.42].forEach((cx) => {
      const candle = new THREE.Mesh(candleGeo, candleMat);
      candle.position.set(cx, 0.98, 0.08);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.065, 6), flameMat);
      flame.position.set(cx, 1.12, 0.08);
      markNoShadowCast(candle);
      markNoShadowCast(flame);
      altar.add(candle, flame);
    });
    altar.add(table, drape, tablet, censer);
    proceduralGroup.add(altar);
  } else if (room.archetype === 'bedroom' && mountedGlbCount === 0) {
    // 1999 Iron-frame single bed with faded folded quilt (skipped when curated GLB Luohan bed is mounted)
    const bed = new THREE.Group();
    bed.position.set(furnitureAnchor.x, 0, furnitureAnchor.z);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.36, 1.48), steelMat);
    frame.position.y = 0.24;
    frame.castShadow = true;
    frame.receiveShadow = true;
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.16, 1.42), clothMat);
    mattress.position.y = 0.48;
    mattress.receiveShadow = true;
    markNoShadowCast(mattress);
    const quilt = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.14, 0.62), redClothMat);
    quilt.position.set(0, 0.6, 0.32);
    quilt.receiveShadow = true;
    markNoShadowCast(quilt);
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.92, 0.06), steelMat);
    headboard.position.set(0, 0.46, -0.72);
    headboard.castShadow = true;
    headboard.receiveShadow = true;
    bed.add(frame, mattress, quilt, headboard);
    proceduralGroup.add(bed);
  } else if (room.archetype === 'room_404' && mountedGlbCount === 0) {
    // Iconic Room 404 Interior: Charred table, vintage glowing red-dial radio, pair of red cloth shoes, burnt ledger!
    const shrine = new THREE.Group();
    shrine.position.set(room.centerX, 0, room.centerZ);
    const charredMat = new THREE.MeshStandardMaterial({ color: 0x1e1815, roughness: 0.92 });
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.76, 0.66), charredMat);
    table.position.y = 0.38;
    table.castShadow = true;
    table.receiveShadow = true;
    // Vintage 1999 Opera Radio with glowing red tuning dial
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.2), woodDark);
    radio.position.set(-0.22, 0.88, -0.06);
    const dial = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xd93524 })
    );
    dial.position.set(-0.22, 0.9, 0.045);
    // Burnt red-ink meter clipboard
    const redBoard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.36), redClothMat);
    redBoard.position.set(0.24, 0.78, 0.08);
    redBoard.rotation.y = -0.28;
    // Pair of eerie red cloth shoes placed neatly beside the table on the scorched floor
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0x9c1b16,
      emissive: 0x260504,
      emissiveIntensity: 0.4,
      roughness: 0.75,
    });
    const shoeL = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.065, 0.23), shoeMat);
    shoeL.position.set(-0.14, 0.035, 0.66);
    const shoeR = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.065, 0.23), shoeMat);
    shoeR.position.set(0.02, 0.035, 0.68);
    shoeR.rotation.y = 0.14;
    [radio, dial, redBoard, shoeL, shoeR].forEach(markNoShadowCast);
    shrine.add(table, radio, dial, redBoard, shoeL, shoeR);
    proceduralGroup.add(shrine);
  } else if (mountedGlbCount > 0) {
    // Curated GLB room ensemble replaces procedural storage crates
  } else {
    // Storage: stacked wooden crates & coal briquette bins (2F-7F & 1F procedural fallback)
    const stack = new THREE.Group();
    stack.position.set(anchor2.x, 0, anchor2.z);
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.54, 0.62), woodDark);
    crate1.position.set(0, 0.27, 0);
    crate1.castShadow = true;
    crate1.receiveShadow = true;
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.44, 0.5), woodDark);
    crate2.position.set(0.06, 0.76, -0.04);
    crate2.rotation.y = 0.22;
    crate2.castShadow = true;
    crate2.receiveShadow = true;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.64, 10), steelMat);
    drum.position.set(-0.56, 0.32, 0.14);
    drum.castShadow = true;
    drum.receiveShadow = true;
    stack.add(crate1, crate2, drum);
    proceduralGroup.add(stack);
  }

  if (proceduralGroup.children.length > 0) {
    mergeStaticSubtreeMeshes(proceduralGroup);
    group.add(proceduralGroup);
  }
  if (glbGroup.children.length > 0) {
    group.add(glbGroup);
  }

  // Dispose any unused shared procedural materials allocated above so there is zero leak on 1F GLB rooms
  const usedProceduralMats = new Set<THREE.Material>();
  proceduralGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => usedProceduralMats.add(m));
      } else if (obj.material) {
        usedProceduralMats.add(obj.material);
      }
    }
  });
  for (const mat of [woodDark, steelMat, porcelainMat, clothMat, redClothMat]) {
    if (!usedProceduralMats.has(mat)) {
      mat.dispose();
    }
  }

  return {
    group,
    lanternGlowMat,
    reactiveMounts,
    dispose: () => disposeObjectTree(group),
  };
}

/**
 * Authentic 1990s Chinese 筒子楼 1F foyer dressing:
 * - Foyer 12-slot galvanized steel mailbox bank & yellowed notice board (`prop_mailbox_90s.glb`)
 * (Wall-mounted fake resident doors across all floors are built by `createWallMountedFakeDoors`.)
 * Shared GLB templates stay inside a dedicated `glbGroup` excluded from `mergeStaticSubtreeMeshes`.
 */
export function createFloor1TenementProps(
  _floorData: CompiledFloorData,
  textures: CorridorTextureSet,
  templates?: PropModelTemplates | null
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'Floor1TenementProps';
  const glbGroup = new THREE.Group();
  glbGroup.name = 'Floor1TenementGLB';
  const batchGroup = new THREE.Group();

  const frameSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2c3430,
    roughness: 0.62,
    metalness: 0.58,
  });
  const mailboxMat = new THREE.MeshStandardMaterial({
    color: 0x455249,
    roughness: 0.58,
    metalness: 0.52,
  });
  const slotDarkMat = new THREE.MeshStandardMaterial({
    color: 0x101412,
    roughness: 0.9,
  });
  const stampRedMat = new THREE.MeshStandardMaterial({
    color: 0xc22b23,
    roughness: 0.86,
  });
  const noticePaperMat = new THREE.MeshStandardMaterial({
    color: 0xc9be99,
    roughness: 0.92,
  });
  const crateWoodMat = new THREE.MeshStandardMaterial({
    map: textures.roomWoodMap,
    color: 0x5c422c,
    roughness: 0.88,
  });

  // 1. Foyer East-Wall 12-Slot Steel Mailbox Bank + Yellowed Community Notice Board
  if (templates?.mailbox) {
    const mbGlb = templates.mailbox.clone(true);
    mbGlb.name = 'TenementGLB_MailboxBank';
    mbGlb.position.set(1.44, 0, 6.4);
    mbGlb.rotation.y = -Math.PI / 2; // Flush on East wall of spawn foyer (5,7), facing West (Z=0 back against wall)
    mbGlb.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      obj.castShadow = false;
      obj.userData.noShadowCast = true;
    });
    glbGroup.add(mbGlb);
  } else {
    const mb = new THREE.Group();
    mb.position.set(1.44, 0, 6.4);
    mb.rotation.y = -Math.PI / 2; // Flush on East wall of spawn foyer (5,7), facing West
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.82, 0.2), mailboxMat);
    cabinet.position.set(0, 1.38, 0.1);
    cabinet.receiveShadow = true;
    markNoShadowCast(cabinet);
    mb.add(cabinet);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const sx = -0.42 + col * 0.28;
        const sy = 1.62 - row * 0.24;
        const doorFace = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.02), frameSteelMat);
        doorFace.position.set(sx, sy, 0.205);
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 0.015), slotDarkMat);
        slit.position.set(sx, sy + 0.055, 0.215);
        markNoShadowCast(doorFace);
        markNoShadowCast(slit);
        mb.add(doorFace, slit);
      }
    }
    // Yellowed 1999 demolition notice sheet above mailbox bank
    const noticeFrame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.03), crateWoodMat);
    noticeFrame.position.set(0, 2.18, 0.02);
    const noticeSheet = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.46, 0.01), noticePaperMat);
    noticeSheet.position.set(0, 2.18, 0.04);
    const stamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.008), stampRedMat);
    stamp.position.set(0.26, 2.04, 0.048);
    [noticeFrame, noticeSheet, stamp].forEach(markNoShadowCast);
    mb.add(noticeFrame, noticeSheet, stamp);
    batchGroup.add(mb);
  }

  if (batchGroup.children.length > 0) {
    mergeStaticSubtreeMeshes(batchGroup);
    group.add(batchGroup);
  }
  if (glbGroup.children.length > 0) {
    group.add(glbGroup);
  }

  // Dispose any unused fallback procedural materials when GLBs are loaded
  const usedMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => usedMats.add(m));
      } else if (obj.material) {
        usedMats.add(obj.material);
      }
    }
  });
  for (const mat of [
    frameSteelMat,
    mailboxMat,
    slotDarkMat,
    stampRedMat,
    noticePaperMat,
    crateWoodMat,
  ]) {
    if (!usedMats.has(mat)) {
      mat.dispose();
    }
  }

  return {
    group,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

export interface Floor2CorridorCullItem {
  group: THREE.Group;
  cx: number;
  cz: number;
  radius: number;
}

/**
 * Mounts 2F corridor clutter GLB clusters (`roomKey === ''` in `FLOOR_2_FURNITURE_PLACEMENTS`).
 * Shared GLB templates stay unmerged so `disposeObjectTree` preserves shared geometries/materials.
 */
export function createFloor2TenementProps(
  templates?: PropModelTemplates | null
): {
  group: THREE.Group;
  items: Floor2CorridorCullItem[];
  reactiveMounts: ReactivePropMount[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'Floor2TenementProps';
  const items: Floor2CorridorCullItem[] = [];
  const reactiveMounts: ReactivePropMount[] = [];
  const corridorPlacements = getFloorFurniturePlacements(2, '');

  for (let i = 0; i < corridorPlacements.length; i++) {
    const p = corridorPlacements[i];
    const tpl = getFurnitureTemplate(templates, p.kind);
    if (!tpl) continue;
    const instance = tpl.clone(true);
    instance.name = `Furn2F_Corridor_${p.id}`;
    instance.position.set(p.x, p.y, p.z);
    instance.rotation.y = p.rotY;
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      if (!p.castShadow) {
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      } else {
        obj.castShadow = true;
      }
    });
    group.add(instance);
    reactiveMounts.push({ placement: p, root: instance });
    const radius = p.footprint
      ? Math.hypot(p.footprint.halfW, p.footprint.halfD)
      : 1.0;
    items.push({ group: instance, cx: p.x, cz: p.z, radius });
  }

  return {
    group,
    items,
    reactiveMounts,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

/**
 * Mounts 3F courtyard parapet railings and corridor clutter GLBs (`roomKey === ''` in
 * `FLOOR_3_FURNITURE_PLACEMENTS`).
 * Courtyard railings are excluded from `items` (distance-cull targets) so the 9.6m courtyard
 * perimeter always renders completely across the void, while corridor clutter clusters join
 * standard 24m distance culling.
 * Shared GLB templates stay unmerged so `disposeObjectTree` preserves shared geometries/materials.
 */
export function createFloor3TenementProps(
  templates?: PropModelTemplates | null
): {
  group: THREE.Group;
  items: Floor2CorridorCullItem[];
  mountedCount: number;
  reactiveMounts: ReactivePropMount[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'Floor3TenementProps';
  const items: Floor2CorridorCullItem[] = [];
  const reactiveMounts: ReactivePropMount[] = [];
  let mountedCount = 0;
  const exteriorPlacements = getFloorFurniturePlacements(3, '');

  for (let i = 0; i < exteriorPlacements.length; i++) {
    const p = exteriorPlacements[i];
    const tpl = getFurnitureTemplate(templates, p.kind);
    if (!tpl) continue;
    const instance = tpl.clone(true);
    instance.name = `Furn3F_Exterior_${p.id}`;
    instance.position.set(p.x, p.y, p.z);
    instance.rotation.y = p.rotY;
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      if (!p.castShadow) {
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      } else {
        obj.castShadow = true;
      }
    });
    group.add(instance);
    reactiveMounts.push({ placement: p, root: instance });
    mountedCount++;

    // Keep courtyard parapet railings always visible across the 9.6m courtyard void;
    // only distance-cull corridor clutter clusters.
    if (p.kind !== 'furn_courtyard_railing') {
      const radius = p.footprint
        ? Math.hypot(p.footprint.halfW, p.footprint.halfD)
        : 1.0;
      items.push({ group: instance, cx: p.x, cz: p.z, radius });
    }
  }

  return {
    group,
    items,
    mountedCount,
    reactiveMounts,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

/**
 * Mounts 4F corridor-mounted 1990s ritual/clutter GLBs (`roomKey === ''` in
 * `FLOOR_4_FURNITURE_PLACEMENTS`) with standard 24m distance culling.
 * Shared GLB templates stay unmerged so `disposeObjectTree` preserves shared geometries/materials.
 */
export function createFloor4TenementProps(
  templates?: PropModelTemplates | null
): {
  group: THREE.Group;
  items: Floor2CorridorCullItem[];
  mountedCount: number;
  reactiveMounts: ReactivePropMount[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'Floor4TenementProps';
  const items: Floor2CorridorCullItem[] = [];
  const reactiveMounts: ReactivePropMount[] = [];
  let mountedCount = 0;
  const corridorPlacements = getFloorFurniturePlacements(4, '');

  for (let i = 0; i < corridorPlacements.length; i++) {
    const p = corridorPlacements[i];
    const tpl = getFurnitureTemplate(templates, p.kind);
    if (!tpl) continue;
    const instance = tpl.clone(true);
    instance.name = `Furn4F_Corridor_${p.id}`;
    instance.position.set(p.x, p.y, p.z);
    instance.rotation.y = p.rotY;
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      if (!p.castShadow) {
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      } else {
        obj.castShadow = true;
      }
    });
    group.add(instance);
    reactiveMounts.push({ placement: p, root: instance });
    mountedCount++;
    const radius = p.footprint
      ? Math.hypot(p.footprint.halfW, p.footprint.halfD)
      : 1.0;
    items.push({ group: instance, cx: p.x, cz: p.z, radius });
  }

  return {
    group,
    items,
    mountedCount,
    reactiveMounts,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

/**
 * Floor-agnostic variant of `createFloor4TenementProps` that mounts corridor-mounted (`roomKey === ''`)
 * curated GLBs for 5F / 6F / 7F with the same standard 24m distance culling.
 */
export function createFloorCorridorTenementProps(
  floorNumber: 5 | 6 | 7,
  templates?: PropModelTemplates | null
): {
  group: THREE.Group;
  items: Floor2CorridorCullItem[];
  mountedCount: number;
  reactiveMounts: ReactivePropMount[];
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = `Floor${floorNumber}TenementProps`;
  const items: Floor2CorridorCullItem[] = [];
  const reactiveMounts: ReactivePropMount[] = [];
  let mountedCount = 0;
  const corridorPlacements = getFloorFurniturePlacements(floorNumber, '');

  for (let i = 0; i < corridorPlacements.length; i++) {
    const p = corridorPlacements[i];
    const tpl = getFurnitureTemplate(templates, p.kind);
    if (!tpl) continue;
    const instance = tpl.clone(true);
    instance.name = `Furn${floorNumber}F_Corridor_${p.id}`;
    instance.position.set(p.x, p.y, p.z);
    instance.rotation.y = p.rotY;
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.receiveShadow = true;
      if (!p.castShadow) {
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      } else {
        obj.castShadow = true;
      }
    });
    group.add(instance);
    reactiveMounts.push({ placement: p, root: instance });
    mountedCount++;
    const radius = p.footprint
      ? Math.hypot(p.footprint.halfW, p.footprint.halfD)
      : 1.0;
    items.push({ group: instance, cx: p.x, cz: p.z, radius });
  }

  return {
    group,
    items,
    mountedCount,
    reactiveMounts,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

export interface WallMountedFakeDoorRig {
  unitSuffix: string;
  group: THREE.Group;
  leafPivot: THREE.Group;
  baseLeafZ: number;
  baseLeafRotY: number;
}

/**
 * Floor-agnostic builder for non-enterable ("fake") resident doors mounted on solid corridor walls
 * (`residentDoors` entries carrying a `wall` cardinal direction).
 *
 * Intentionally reuses the exact same 1990s reddish-brown wooden residential door (`prop_door_wood.glb`)
 * and side-mounted illuminated enamel room plaque (`103 室`, `104 室`, …) as real enterable doors,
 * with zero red X seals — visually indistinguishable until the player tries [E] or knocks with [R].
 */
export function createWallMountedFakeDoors(
  floorData: CompiledFloorData,
  maxAnisotropy: number,
  templates?: PropModelTemplates | null,
  textures?: CorridorTextureSet
): {
  group: THREE.Group;
  rigs: Map<string, WallMountedFakeDoorRig>;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = `WallMountedFakeDoors_${floorData.floorNumber}F`;
  const rigs = new Map<string, WallMountedFakeDoorRig>();
  const ownedTextures: THREE.Texture[] = [];

  const wallAnchors = floorData.residentDoors.filter((anchor) => {
    if (!anchor.wall) return false;
    // Never duplicate over an already-interactive real door at the same location
    return !floorData.doors.some((d) => Math.hypot(d.x - anchor.x, d.z - anchor.z) < 1.35);
  });

  if (wallAnchors.length === 0) {
    return { group, rigs, dispose: () => {} };
  }

  const halfCell = CELL_SIZE * 0.5;
  const leafW = DOOR_WIDTH - 0.22;
  // Wall inner surface lies at `halfCell - 0.12`. Placing the door root at `halfCell - 0.145`
  // keeps `DoorLeafPivot` (z = -0.02) proud of the solid plaster wall with zero Z-fighting while
  // letting the outer wooden frame jambs sit cleanly against the corridor wall.
  const inset = halfCell - 0.145;

  const fallbackFrameMat = new THREE.MeshStandardMaterial({
    color: 0x3b2619,
    roughness: 0.72,
    metalness: 0.12,
  });
  const fallbackLeafMat = new THREE.MeshStandardMaterial({
    color: 0x563522,
    roughness: 0.78,
    metalness: 0.08,
  });
  const fallbackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x3e2517,
    roughness: 0.68,
    metalness: 0.1,
  });
  const fallbackBrassMat = new THREE.MeshStandardMaterial({
    color: 0xc9a554,
    roughness: 0.32,
    metalness: 0.84,
  });

  for (const anchor of wallAnchors) {
    let dx = anchor.x;
    let dz = anchor.z;
    let rotY = 0;
    if (anchor.wall === 'N') {
      dz -= inset;
      rotY = 0;
    } else if (anchor.wall === 'S') {
      dz += inset;
      rotY = Math.PI;
    } else if (anchor.wall === 'W') {
      dx -= inset;
      rotY = Math.PI / 2;
    } else {
      dx += inset;
      rotY = -Math.PI / 2;
    }

    const doorGroup = new THREE.Group();
    doorGroup.name = `FakeWoodDoor_${floorData.floorNumber}${anchor.unitSuffix}`;
    doorGroup.position.set(dx, 0, dz);
    doorGroup.rotation.y = rotY;

    let leafPivot: THREE.Group;

    if (templates?.doorWood) {
      const modelRoot = templates.doorWood.clone(true);
      const extractedPivot = extractPivotGroup(modelRoot, 'DoorLeafPivot', doorGroup);
      if (extractedPivot) {
        extractedPivot.position.x = -leafW / 2;
        extractedPivot.scale.x = leafW / (DOOR_WIDTH - 0.14);
        extractedPivot.rotation.y = 0;
        leafPivot = extractedPivot;
      } else {
        leafPivot = new THREE.Group();
        doorGroup.add(leafPivot);
      }
      doorGroup.add(modelRoot);
      doorGroup.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.receiveShadow = true;
        obj.castShadow = false;
        obj.userData.noShadowCast = true;
      });
    } else {
      // Procedural reddish-brown wooden residential door fallback (matching createInteractiveDoorGroup)
      const jambGeo = new THREE.BoxGeometry(0.11, DOOR_HEIGHT, 0.18);
      const leftJamb = new THREE.Mesh(jambGeo, fallbackFrameMat);
      leftJamb.position.set(-DOOR_WIDTH / 2 + 0.055, DOOR_HEIGHT / 2, 0.02);
      const rightJamb = new THREE.Mesh(jambGeo, fallbackFrameMat);
      rightJamb.position.set(DOOR_WIDTH / 2 - 0.055, DOOR_HEIGHT / 2, 0.02);
      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(DOOR_WIDTH, 0.1, 0.19), fallbackFrameMat);
      topFrame.position.set(0, DOOR_HEIGHT - 0.05, 0.02);
      [leftJamb, rightJamb, topFrame].forEach((m) => {
        m.receiveShadow = true;
        markNoShadowCast(m);
      });
      doorGroup.add(leftJamb, rightJamb, topFrame);

      const leafH = DOOR_HEIGHT - 0.09;
      leafPivot = new THREE.Group();
      leafPivot.position.set(-leafW / 2, 0, 0.02);
      doorGroup.add(leafPivot);

      const leafBody = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.055), fallbackLeafMat);
      leafBody.position.set(leafW / 2, leafH / 2 + 0.02, 0);
      leafBody.receiveShadow = true;
      const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.22, 0.78, 0.072), fallbackTrimMat);
      upperPanel.position.set(leafW / 2, 1.62, 0);
      const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.22, 0.72, 0.072), fallbackTrimMat);
      lowerPanel.position.set(leafW / 2, 0.64, 0);
      const peephole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 10), fallbackBrassMat);
      peephole.rotation.x = Math.PI / 2;
      peephole.position.set(leafW / 2, 1.56, 0.01);
      const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.045), fallbackBrassMat);
      handlePlate.position.set(leafW - 0.12, 1.05, 0.02);
      const knobFront = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), fallbackBrassMat);
      knobFront.rotation.z = Math.PI / 2;
      knobFront.position.set(leafW - 0.17, 1.05, 0.068);
      [leafBody, upperPanel, lowerPanel, peephole, handlePlate, knobFront].forEach(markNoShadowCast);
      leafPivot.add(leafBody, upperPanel, lowerPanel, peephole, handlePlate, knobFront);
    }

    // Door-leaf mounted illuminated enamel room plaque (`103 室`..`106 室`) matching real enterable doors
    const plaqueText =
      anchor.unitSuffix === '404'
        ? '404 室'
        : `${floorData.floorNumber}${anchor.unitSuffix} 室`;
    const is404 = anchor.unitSuffix === '404';
    const usingGlb = Boolean(templates?.doorWood);
    const plaque = createDoorLeafPlaqueMesh(
      plaqueText,
      maxAnisotropy,
      is404,
      leafW,
      usingGlb,
      false,
      ownedTextures
    );
    leafPivot.add(plaque);

    if (textures) {
      const { coupletTex, fuTex } = resolveDoorDecalTextures(
        floorData.floorNumber,
        is404,
        `fake-${anchor.unitSuffix}`,
        textures
      );
      const fuMat = new THREE.MeshStandardMaterial({
        map: fuTex,
        transparent: true,
        alphaTest: 0.3,
        roughness: 0.9,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      const fuMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), fuMat);
      fuMesh.position.set(
        usingGlb ? (DOOR_WIDTH - 0.14) / 2 : leafW / 2,
        1.66,
        usingGlb ? 0.031 : 0.046
      );
      fuMesh.receiveShadow = true;
      markNoShadowCast(fuMesh);
      leafPivot.add(fuMesh);

      if (
        is404 ||
        floorData.floorNumber === 5 ||
        hashDoorKey(`${floorData.floorNumber}:${anchor.unitSuffix}`) % 2 === 0
      ) {
        const coupletMat = new THREE.MeshStandardMaterial({
          map: coupletTex,
          transparent: true,
          alphaTest: 0.3,
          roughness: 0.9,
          metalness: 0,
          side: THREE.DoubleSide,
        });
        const coupletGeo = new THREE.PlaneGeometry(0.22, 1.28);
        const leftC = new THREE.Mesh(coupletGeo, coupletMat);
        leftC.position.set(-DOOR_WIDTH / 2 - 0.16, 1.46, -0.008);
        leftC.receiveShadow = true;
        const rightC = new THREE.Mesh(coupletGeo, coupletMat);
        rightC.position.set(DOOR_WIDTH / 2 + 0.16, 1.46, -0.008);
        rightC.receiveShadow = true;
        markNoShadowCast(leftC);
        markNoShadowCast(rightC);
        doorGroup.add(leftC, rightC);
      }
    }

    group.add(doorGroup);
    rigs.set(anchor.unitSuffix, {
      unitSuffix: anchor.unitSuffix,
      group: doorGroup,
      leafPivot,
      baseLeafZ: leafPivot.position.z,
      baseLeafRotY: leafPivot.rotation.y,
    });
  }

  // Dispose unused fallback procedural materials when GLBs are loaded
  const usedMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => usedMats.add(m));
      } else if (obj.material) {
        usedMats.add(obj.material);
      }
    }
  });
  for (const mat of [fallbackFrameMat, fallbackLeafMat, fallbackTrimMat, fallbackBrassMat]) {
    if (!usedMats.has(mat)) mat.dispose();
  }

  return {
    group,
    rigs,
    dispose: () => {
      disposeObjectTree(group);
      for (const tex of ownedTextures) tex.dispose();
    },
  };
}
