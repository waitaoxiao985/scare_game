import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { CorridorTextureSet } from './corridorTextures';
import {
  computeGhostPoseAnimation,
  type ExtendedGhostBehaviorMode,
} from './ghostPresentation';
import {
  createGhostPhysicsState,
  GHOST_PHYSICS_BONE_NAMES,
  resetGhostPhysicsState,
  SECONDARY_HAIR_BONES,
  SECONDARY_ROBE_BONES,
  stepGhostPhysics,
  type GhostPhysicsStepInput,
} from './ghostPhysicsEngine';
import { mergeStaticSubtreeMeshes } from './propBatchUtils';
import {
  cloneInstanceStandardMaterial,
  extractPivotGroup,
  type PropModelTemplates,
} from './propModelsLoader';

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

function createMeterSparkGroup(): THREE.Group {
  const sparkGroup = new THREE.Group();
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0x9ce2ff });
  const sparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.09);
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Mesh(sparkGeo, sparkMat);
    const angle = (i / 8) * Math.PI * 2;
    s.position.set(
      Math.cos(angle) * 0.14,
      Math.sin(angle) * 0.14,
      0.06 + (i % 3) * 0.04
    );
    s.rotation.set(angle * 0.5, angle, angle * 0.7);
    markNoShadowCast(s);
    sparkGroup.add(s);
  }
  mergeStaticSubtreeMeshes(sparkGroup);
  sparkGroup.visible = false;
  return sparkGroup;
}

export interface MeterBoxRig {
  group: THREE.Group;
  doorPivot: THREE.Group;
  discs: THREE.Mesh[];
  ledMat: THREE.MeshStandardMaterial;
  sparkGroup: THREE.Group;
  /** +1 for procedural right-hinged door, -1 for GLB left-hinged door so opening always swings outward (+Z). */
  doorOpenSign?: 1 | -1;
}

export interface Door404Rig {
  group: THREE.Group;
  innerDoorPivot: THREE.Group;
  ghostHandGroup: THREE.Group;
}

export interface CorridorLampRig {
  group: THREE.Group;
  bulbMat: THREE.MeshStandardMaterial;
}

export interface RedShoesRig {
  group: THREE.Group;
  baseZ: number;
}

export interface ApparitionRig {
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
}

export interface GhostPhysicsRuntimeContext {
  worldX: number;
  worldZ: number;
  worldYaw: number;
  playerX: number;
  playerZ: number;
  playerEyeY: number;
  reducedMotion?: boolean;
}

export interface PaleGhostRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  hemStrips: THREE.Mesh[];
  materials: THREE.MeshStandardMaterial[];
  setOpacity: (alpha: number) => void;
  animate: (
    elapsed: number,
    peekAmount: number,
    leanSign: 1 | -1,
    gazeIntensity: number,
    beamHitIntensity?: number,
    beamSnapPulse?: number,
    mode?: ExtendedGhostBehaviorMode,
    physicsContext?: GhostPhysicsRuntimeContext
  ) => void;
  /** Present only after `upgradePaleGhostWithGlb` successfully swaps in the baked hero asset. */
  glb?: PaleGhostGlbHandle;
}

export interface BatteryPickupRig {
  group: THREE.Group;
  glintMat: THREE.MeshBasicMaterial;
  glintRing: THREE.Mesh;
  brassMat: THREE.MeshStandardMaterial;
  hitboxMesh: THREE.Mesh;
}

/**
 * Composite 10-part 1999 Centralized Electric Meter Box mounted flush on the corridor wall.
 * Includes steel cabinet, hinged door with hazard plaque, conduit pipes, 4 analog glass-domed
 * meters with spinning aluminum discs, red indicator LED, and hidden electric spark cluster.
 * Uses high-detail GLB template when provided, falling back to procedural geometry.
 */
export function createMeterBoxGroup(
  textures: CorridorTextureSet,
  templates?: PropModelTemplates | null
): MeterBoxRig {
  const group = new THREE.Group();

  if (templates?.meterBox) {
    const modelRoot = templates.meterBox.clone(true);
    const doorPivot = extractPivotGroup(modelRoot, 'MeterDoorPivot', group);
    const ledNode = modelRoot.getObjectByName('MeterLed');
    const ledMat = ledNode ? cloneInstanceStandardMaterial(ledNode) : null;

    const discs: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const discNode = modelRoot.getObjectByName(`MeterDisc_${i}`);
      if (discNode instanceof THREE.Mesh) {
        markNoShadowCast(discNode);
        discs.push(discNode);
      } else if (discNode) {
        let firstMesh: THREE.Mesh | null = null;
        discNode.traverse((child) => {
          if (!firstMesh && child instanceof THREE.Mesh) firstMesh = child;
        });
        if (firstMesh) {
          markNoShadowCast(discNode);
          discs.push(firstMesh);
        }
      }
    }

    if (doorPivot && ledNode && ledMat && discs.length === 4) {
      group.add(modelRoot);
      markNoShadowCast(ledNode);

      const configureMeterShadows = (root: THREE.Object3D) => {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const matName = getMeshMaterialName(obj);
          const isGlass =
            matName.toLowerCase().includes('glass') || obj.name.toLowerCase().includes('glass');
          if (isGlass) {
            obj.renderOrder = 3;
            markNoShadowCast(obj);
            return;
          }
          obj.receiveShadow = true;
          if (obj.userData.noShadowCast) return;
          if (matName === 'Mat_CabinetSteel') {
            obj.castShadow = true;
          } else {
            markNoShadowCast(obj);
          }
        });
      };
      configureMeterShadows(modelRoot);
      configureMeterShadows(doorPivot);

      const sparkGroup = createMeterSparkGroup();
      group.add(sparkGroup);

      return { group, doorPivot, discs, ledMat, sparkGroup, doorOpenSign: -1 };
    }
  }

  const cabinetMat = new THREE.MeshStandardMaterial({
    color: 0x203a2b,
    roughness: 0.72,
    metalness: 0.35,
  });
  const rustTrimMat = new THREE.MeshStandardMaterial({
    color: 0x4b2a1d,
    roughness: 0.86,
    metalness: 0.25,
  });
  const conduitMat = new THREE.MeshStandardMaterial({
    color: 0x3b443e,
    roughness: 0.42,
    metalness: 0.78,
  });
  const innerBackMat = new THREE.MeshStandardMaterial({
    color: 0x101412,
    roughness: 0.9,
    metalness: 0.15,
  });
  const meterBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e1c,
    roughness: 0.55,
    metalness: 0.4,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xc8cdc5,
    roughness: 0.22,
    metalness: 0.88,
  });
  const glassDomeMat = new THREE.MeshStandardMaterial({
    color: 0xdce4da,
    roughness: 0.12,
    metalness: 0.08,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.hazardSignMap,
    roughness: 0.65,
    metalness: 0.2,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff2b20,
    emissive: 0xd9241b,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // 1. Cabinet shell (top, bottom, left, right, back) so opening door reveals interior cavity
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.94, 0.04), innerBackMat);
  back.position.set(0, 0, -0.11);
  back.receiveShadow = true;
  markNoShadowCast(back);
  group.add(back);

  const topPanel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.26), cabinetMat);
  topPanel.position.set(0, 0.47, 0);
  const botPanel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.26), rustTrimMat);
  botPanel.position.set(0, -0.47, 0);
  const leftPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.26), cabinetMat);
  leftPanel.position.set(-0.375, 0, 0);
  const rightPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.26), cabinetMat);
  rightPanel.position.set(0.375, 0, 0);
  [topPanel, botPanel, leftPanel, rightPanel].forEach((p) => {
    p.castShadow = true;
    p.receiveShadow = true;
  });
  group.add(topPanel, botPanel, leftPanel, rightPanel);

  // 2. Top and bottom industrial iron conduit pipes
  const pipeGeoTop = new THREE.CylinderGeometry(0.024, 0.024, 1.15, 12);
  const pipe1 = new THREE.Mesh(pipeGeoTop, conduitMat);
  pipe1.position.set(-0.18, 1.05, -0.02);
  const pipe2 = new THREE.Mesh(pipeGeoTop, conduitMat);
  pipe2.position.set(-0.08, 1.05, -0.02);
  const pipeBot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.1, 12), conduitMat);
  pipeBot.position.set(0, -1.02, -0.02);
  [pipe1, pipe2, pipeBot].forEach((p) => {
    p.receiveShadow = true;
    markNoShadowCast(p);
  });
  group.add(pipe1, pipe2, pipeBot);

  // 3. Four analog glass-domed electric meters + spinning aluminum discs
  const discs: THREE.Mesh[] = [];
  const meterPositions: [number, number][] = [
    [-0.17, 0.2],
    [0.17, 0.2],
    [-0.17, -0.18],
    [0.17, -0.18],
  ];
  const meterCylGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.07, 18);
  const discGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.01, 16);
  const domeGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.06, 18);

  meterPositions.forEach(([mx, my]) => {
    const meterBase = new THREE.Mesh(meterCylGeo, meterBodyMat);
    meterBase.rotation.x = Math.PI / 2;
    meterBase.position.set(mx, my, -0.055);
    markNoShadowCast(meterBase);
    group.add(meterBase);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.set(mx, my - 0.02, -0.005);
    markNoShadowCast(disc);
    group.add(disc);
    discs.push(disc);

    const dome = new THREE.Mesh(domeGeo, glassDomeMat);
    dome.rotation.x = Math.PI / 2;
    dome.position.set(mx, my, 0.005);
    dome.renderOrder = 3;
    markNoShadowCast(dome);
    group.add(dome);
  });

  // 4. Center crimson indicator LED
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.085, 0.04), ledMat);
  led.position.set(0, 0.02, -0.05);
  markNoShadowCast(led);
  group.add(led);

  // 5. Electric arc spark cluster (hidden until meter_arc_jolt trigger — merged into 1 draw call)
  const sparkGroup = createMeterSparkGroup();
  group.add(sparkGroup);

  // 6. Hinged cabinet front door (matches the GLB's left hinge; opening swings away from player)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-0.38, 0, 0.13);

  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.92, 0.03), cabinetMat);
  doorLeaf.position.set(0.39, 0, 0);
  doorLeaf.castShadow = true;
  doorLeaf.receiveShadow = true;
  doorPivot.add(doorLeaf);

  const hazardPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), hazardMat);
  hazardPlate.position.set(0.39, 0.04, 0.017);
  hazardPlate.receiveShadow = true;
  markNoShadowCast(hazardPlate);
  doorPivot.add(hazardPlate);

  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.04), conduitMat);
  latch.position.set(0.72, 0, 0.025);
  markNoShadowCast(latch);
  doorPivot.add(latch);

  group.add(doorPivot);

  // Merge static cabinet shell, conduits, meter housings, and glass domes (skip animated door, sparks, discs)
  mergeStaticSubtreeMeshes(group, {
    skipObjects: new Set<THREE.Object3D>([doorPivot, sparkGroup, led, ...discs]),
  });

  return { group, doorPivot, discs, ledMat, sparkGroup };
}

/**
 * Composite 1999 Door 404 Entrance with solid flanking concrete jambs, outer iron security bars,
 * hinged inner door leaf, brass peephole, faded red couplets, enamel 404 plaque, and hidden ghost hand.
 */
export function createDoor404Group(textures: CorridorTextureSet): Door404Rig {
  const group = new THREE.Group();

  const jambMat = new THREE.MeshStandardMaterial({
    color: 0x2c342e,
    roughness: 0.88,
    metalness: 0.1,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x28352c,
    roughness: 0.62,
    metalness: 0.65,
  });
  const innerDoorMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c20,
    roughness: 0.8,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29b45,
    roughness: 0.28,
    metalness: 0.88,
  });
  const plaqueMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.doorPlaqueMap,
    roughness: 0.35,
    metalness: 0.25,
  });
  const coupletMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.coupletMap,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Solid recessed doorframe jambs (bottom-center pivot y=0)
  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.24), jambMat);
  leftJamb.position.set(-0.66, 1.14, 0);
  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.24), jambMat);
  rightJamb.position.set(0.66, 1.14, 0);
  const topHeader = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 0.26), jambMat);
  topHeader.position.set(0, 2.28, 0);
  group.add(leftJamb, rightJamb, topHeader);

  // Dark room void behind door
  const voidMat = new THREE.MeshBasicMaterial({ color: 0x020302 });
  const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 2.2), voidMat);
  voidPlane.position.set(0, 1.1, -0.14);
  group.add(voidPlane);

  // Hinged inner door + iron grille (pivots on right edge so left crack opens)
  const innerDoorPivot = new THREE.Group();
  innerDoorPivot.position.set(0.58, 0, -0.02);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.18, 0.06), innerDoorMat);
  doorPanel.position.set(-0.58, 1.09, 0);
  innerDoorPivot.add(doorPanel);

  // Vertical iron security bars
  const barGeo = new THREE.CylinderGeometry(0.014, 0.014, 2.08, 8);
  for (let i = 0; i < 5; i++) {
    const bar = new THREE.Mesh(barGeo, ironMat);
    bar.position.set(-0.98 + i * 0.2, 1.09, 0.045);
    innerDoorPivot.add(bar);
  }
  const midCrossBar = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.34, 0.04), ironMat);
  midCrossBar.position.set(-0.58, 1.02, 0.042);
  innerDoorPivot.add(midCrossBar);

  // Brass peephole & handle
  const peephole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 12), brassMat);
  peephole.rotation.x = Math.PI / 2;
  peephole.position.set(-0.58, 1.56, 0.04);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.06), brassMat);
  handle.position.set(-1.04, 1.0, 0.06);
  innerDoorPivot.add(peephole, handle);

  // Slightly ajar at rest to create quiet dread
  innerDoorPivot.rotation.y = 0.06;
  group.add(innerDoorPivot);

  // Enamel 404 plaque above doorframe
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.17, 0.02), plaqueMat);
  plaque.position.set(0, 2.44, 0.12);
  group.add(plaque);

  // Flanking faded Spring Festival couplets
  const coupletGeo = new THREE.PlaneGeometry(0.16, 1.15);
  const leftCouplet = new THREE.Mesh(coupletGeo, coupletMat);
  leftCouplet.position.set(-0.84, 1.38, 0.13);
  const rightCouplet = new THREE.Mesh(coupletGeo, coupletMat);
  rightCouplet.position.set(0.84, 1.38, 0.13);
  group.add(leftCouplet, rightCouplet);

  // Composite pale ghost hand clutching left jamb (hidden until door_404_hands trigger)
  const ghostHandGroup = new THREE.Group();
  const paleSkinMat = new THREE.MeshStandardMaterial({
    color: 0xd0dad1,
    emissive: 0x324436,
    emissiveIntensity: 0.78,
    roughness: 0.68,
    metalness: 0.02,
  });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.03), paleSkinMat);
  ghostHandGroup.add(palm);

  const fingerGeo = new THREE.CapsuleGeometry(0.011, 0.075, 4, 8);
  for (let f = 0; f < 4; f++) {
    const finger = new THREE.Mesh(fingerGeo, paleSkinMat);
    finger.rotation.z = Math.PI / 2 + (f - 1.5) * 0.12;
    finger.position.set(-0.065, 0.042 - f * 0.027, 0.015);
    ghostHandGroup.add(finger);
  }
  const thumb = new THREE.Mesh(fingerGeo, paleSkinMat);
  thumb.rotation.z = Math.PI / 3;
  thumb.position.set(-0.04, -0.055, 0.02);
  ghostHandGroup.add(thumb);

  ghostHandGroup.scale.setScalar(1.55);
  ghostHandGroup.position.set(-0.56, 1.24, 0.14);
  ghostHandGroup.visible = false;
  group.add(ghostHandGroup);

  return { group, innerDoorPivot, ghostHandGroup };
}

/**
 * Composite pair of traditional crimson embroidered cloth shoes seated flush at y=0
 * with soft radial contact shadows underneath.
 */
export function createRedShoesGroup(textures: CorridorTextureSet): RedShoesRig {
  const group = new THREE.Group();

  const satinMat = new THREE.MeshStandardMaterial({
    color: 0x8f1816,
    roughness: 0.42,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xded6be,
    roughness: 0.88,
    metalness: 0.02,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd9ae52,
    roughness: 0.35,
    metalness: 0.75,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const buildSingleShoe = (offsetX: number, yaw: number) => {
    const shoe = new THREE.Group();
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.018, 0.25), soleMat);
    sole.position.set(0, 0.009, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.052, 0.23), satinMat);
    upper.position.set(0, 0.042, -0.005);
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), satinMat);
    toeCap.scale.set(1, 0.62, 1.25);
    toeCap.position.set(0, 0.036, 0.105);
    const embroidery = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.055), goldTrimMat);
    embroidery.position.set(0, 0.068, 0.075);

    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.012, 0);

    shoe.add(shadow, sole, upper, toeCap, embroidery);
    shoe.position.set(offsetX, 0, 0);
    shoe.rotation.y = yaw;
    return shoe;
  };

  group.add(buildSingleShoe(-0.085, 0.14), buildSingleShoe(0.095, -0.08));
  return { group, baseZ: -4.65 };
}

/**
 * Composite 5-part overhead 1999 enamel corridor bulb assembly using LatheGeometry shade.
 * Uses high-detail GLB enamel lamp template when provided, falling back to procedural geometry.
 */
export function createCorridorLampGroup(templates?: PropModelTemplates | null): CorridorLampRig {
  const group = new THREE.Group();

  if (templates?.lamp) {
    const modelRoot = templates.lamp.clone(true);
    const bulbNode = modelRoot.getObjectByName('LampBulb');
    const bulbMat = bulbNode ? cloneInstanceStandardMaterial(bulbNode) : null;
    if (bulbNode && bulbMat) {
      // Restrained warm tungsten filament emissive — prevents bloom white-blob blowout
      bulbMat.color.setHex(0xf2c982);
      bulbMat.emissive.setHex(0xd98a32);
      bulbMat.emissiveIntensity = 0.85;
      bulbMat.roughness = 0.28;
      group.add(modelRoot);
      markNoShadowCast(group);
      return { group, bulbMat };
    }
  }

  const enamelMat = new THREE.MeshStandardMaterial({
    color: 0x1b3426,
    roughness: 0.35,
    metalness: 0.55,
    side: THREE.DoubleSide,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1b,
    roughness: 0.85,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xf2c982,
    emissive: 0xd98a32,
    emissiveIntensity: 0.85,
    roughness: 0.28,
  });

  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.03, 14), cordMat);
  canopy.position.set(0, 0, 0);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 8), cordMat);
  cord.position.set(0, -0.17, 0);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.06, 12), cordMat);
  socket.position.set(0, -0.35, 0);

  // Vintage conical enamel reflector shade via LatheGeometry
  const shadePts = [
    new THREE.Vector2(0.028, 0),
    new THREE.Vector2(0.09, -0.035),
    new THREE.Vector2(0.19, -0.095),
    new THREE.Vector2(0.21, -0.105),
  ];
  const shade = new THREE.Mesh(new THREE.LatheGeometry(shadePts, 18), enamelMat);
  shade.position.set(0, -0.34, 0);

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 12), bulbMat);
  bulb.position.set(0, -0.43, 0);

  group.add(canopy, cord, socket, shade, bulb);
  markNoShadowCast(group);
  mergeStaticSubtreeMeshes(group);
  return { group, bulbMat };
}

/**
 * Composite tall shadowy Peking-opera apparition silhouette (robe, shoulders, veiled head, pale sleeves)
 * that suddenly manifests down the corridor during horror triggers.
 */
export function createHorrorApparitionGroup(): ApparitionRig {
  const group = new THREE.Group();

  const robeMat = new THREE.MeshStandardMaterial({
    color: 0x260809,
    emissive: 0x3b0709,
    emissiveIntensity: 0.45,
    roughness: 0.92,
    transparent: true,
    opacity: 0.9,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xc8cfc4,
    emissive: 0x242823,
    emissiveIntensity: 0.55,
    roughness: 0.78,
    transparent: true,
    opacity: 0.92,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x050202 });

  // Lower opera gown silhouette (tapered cylinder)
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 1.32, 14), robeMat);
  skirt.position.set(0, 0.66, 0);
  // Shoulders & draped sleeves
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.2), robeMat);
  torso.position.set(0, 1.44, 0);
  const leftSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.68, 10), robeMat);
  leftSleeve.position.set(-0.27, 1.24, 0.04);
  leftSleeve.rotation.z = 0.14;
  const rightSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.68, 10), robeMat);
  rightSleeve.position.set(0.27, 1.24, 0.04);
  rightSleeve.rotation.z = -0.14;

  // Pale opera-painted face & hollow eyes
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), faceMat);
  head.scale.set(0.88, 1.15, 0.9);
  head.position.set(0, 1.79, 0.02);

  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.046, 1.81, 0.13);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.046, 1.81, 0.13);

  group.add(skirt, torso, leftSleeve, rightSleeve, head, leftEye, rightEye);
  group.visible = false;

  return { group, materials: [robeMat, faceMat] };
}

/**
 * Composite 14-part East Asian Onryo / Chinese folklore female ghost ("苍白寿衣 · 湿冷长发扭头怨灵女鬼"):
 * - Contoured damp off-white burial shroud gown (LatheGeometry + soiled linen CanvasTexture)
 * - 7 tattered drooping hem cloth strips + crossed traditional shroud lapel collar + waist sash
 * - Hunched gaunt shoulders + elongated pale arms + crooked corpse-pale fingers
 * - Unnaturally snapped/tilted broken neck (48°–62°) with involuntary twitch animation
 * - Sculpted corpse-pale face (hollow sockets, dark tear tracks, parted slack mouth, glaring sclera)
 * - 14 glossy wet-black curved stringy hair strands (TubeGeometry) draping over shoulders & veiling half the face
 * Grounded at y = 0, facing +Z by default.
 */
export function createPaleGhostGroup(textures: CorridorTextureSet): PaleGhostRig {
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // Shared shader uniforms for organic damp burial shroud & wet-hair cold-draft ripples
  const clothUniforms = {
    uClothTime: { value: 0 },
    uClothShiver: { value: 0 },
  };
  const hairUniforms = {
    uHairTime: { value: 0 },
    uHairShiver: { value: 0 },
  };

  const shroudMat = new THREE.MeshStandardMaterial({
    color: 0xe6eee8,
    map: textures.ghostShroudMap,
    emissive: 0x455850,
    emissiveMap: textures.ghostShroudMap,
    emissiveIntensity: 0.66,
    roughness: 0.78,
    metalness: 0.04,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
  });
  shroudMat.customProgramCacheKey = () => 'onryo_shroud_cloth_v1';
  shroudMat.onBeforeCompile = (shader) => {
    shader.uniforms.uClothTime = clothUniforms.uClothTime;
    shader.uniforms.uClothShiver = clothUniforms.uClothShiver;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uClothTime;
        uniform float uClothShiver;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float hemWeight = smoothstep(1.36, 0.05, position.y);
        float coldWave = sin(position.y * 5.8 - uClothTime * 2.5 + position.x * 7.2) * 0.014;
        float shiverWave = sin(position.y * 19.0 + uClothTime * 28.0 + position.z * 14.0) * 0.009 * uClothShiver;
        transformed.x += (coldWave + shiverWave) * hemWeight;
        transformed.z += (cos(position.y * 4.9 - uClothTime * 2.1 + position.z * 6.0) * 0.012 + shiverWave * 0.75) * hemWeight;`
      );
  };

  const sashMat = new THREE.MeshStandardMaterial({
    color: 0x323935,
    emissive: 0x0f1513,
    emissiveIntensity: 0.24,
    roughness: 0.88,
    metalness: 0.04,
    transparent: true,
    opacity: 0.96,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe2ede5,
    emissive: 0x485c54,
    emissiveIntensity: 0.72,
    roughness: 0.52,
    metalness: 0.04,
    transparent: true,
    opacity: 0.96,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xedf6ef,
    map: textures.ghostFaceMap,
    emissive: 0x6c867a,
    emissiveMap: textures.ghostFaceMap,
    emissiveIntensity: 1.02,
    roughness: 0.44,
    metalness: 0.04,
    transparent: true,
    opacity: 0.98,
  });

  // Wet clinging hair using MeshPhysicalMaterial clearcoat for cold damp sheen + vertex tip shiver
  const wetHairMat = new THREE.MeshPhysicalMaterial({
    color: 0x060708,
    emissive: 0x020405,
    emissiveIntensity: 0.08,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.75,
    clearcoatRoughness: 0.28,
    transparent: true,
    opacity: 0.98,
  });
  wetHairMat.customProgramCacheKey = () => 'onryo_wet_hair_v1';
  wetHairMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHairTime = hairUniforms.uHairTime;
    shader.uniforms.uHairShiver = hairUniforms.uHairShiver;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uHairTime;
        uniform float uHairShiver;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float tipWeight = smoothstep(0.08, -0.78, position.y);
        float hairDrift = sin(position.y * 7.2 - uHairTime * 2.9 + position.x * 11.0) * 0.011;
        float hairShiver = sin(position.y * 24.0 + uHairTime * 32.0) * 0.0095 * uHairShiver;
        transformed.x += (hairDrift + hairShiver) * tipWeight;
        transformed.z += (cos(position.y * 6.4 - uHairTime * 2.3) * 0.009) * tipWeight;`
      );
  };

  const eyeSocketMat = new THREE.MeshStandardMaterial({
    color: 0x040506,
    roughness: 0.92,
    transparent: true,
    opacity: 0.98,
  });
  // Cold wet-eye clearcoat glint
  const scleraMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0faf3,
    emissive: 0xa4c4b6,
    emissiveIntensity: 1.25,
    roughness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.98,
  });

  const materials: THREE.MeshStandardMaterial[] = [
    shroudMat,
    sashMat,
    skinMat,
    faceMat,
    wetHairMat,
    eyeSocketMat,
    scleraMat,
  ];

  // 1. Subtle floor shadow aura beneath hovering tattered shroud
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const groundShadow = new THREE.Mesh(new THREE.CircleGeometry(0.46, 18), shadowMat);
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.set(0, 0.015, 0);
  markNoShadowCast(groundShadow);
  bodyPivot.add(groundShadow);

  // 2. Sculpted clinging damp burial shroud gown via high-segment LatheGeometry (ankle to collar)
  const shroudPts = [
    new THREE.Vector2(0.35, 0.04),
    new THREE.Vector2(0.31, 0.24),
    new THREE.Vector2(0.24, 0.56),
    new THREE.Vector2(0.19, 0.86),
    new THREE.Vector2(0.145, 1.08), // gaunt waist
    new THREE.Vector2(0.175, 1.28), // hollow ribcage
    new THREE.Vector2(0.19, 1.43), // hunched narrow chest
    new THREE.Vector2(0.142, 1.51), // clavicle taper
    new THREE.Vector2(0.068, 1.555), // burial collar neckline
  ];
  const shroudGeo = new THREE.LatheGeometry(shroudPts, 28);
  // Subtle organic vertical cloth pleats & scalloped tattered bottom hem directly in geometry
  const posAttr = shroudGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const ang = Math.atan2(vz, vx);
    const lowerFactor = Math.max(0, Math.min(1, (1.05 - vy) / 1.0));
    const pleat = 1 + Math.sin(ang * 7 + vy * 2.5) * 0.055 * lowerFactor;
    const raggedHemY = vy < 0.14 ? Math.sin(ang * 9) * 0.032 + Math.cos(ang * 5) * 0.02 : 0;
    posAttr.setXYZ(i, vx * pleat, Math.max(0.015, vy + raggedHemY), vz * pleat);
  }
  shroudGeo.computeVertexNormals();
  const shroudGown = new THREE.Mesh(shroudGeo, shroudMat);
  shroudGown.scale.set(1.06, 1.0, 0.78);
  shroudGown.castShadow = true;
  shroudGown.receiveShadow = true;
  bodyPivot.add(shroudGown);

  // 3. Soft layered inner dark-stained tattered skirt veil (replaces rigid geometric cones)
  const hemMat = new THREE.MeshStandardMaterial({
    color: 0x626b64,
    map: textures.ghostShroudMap,
    emissive: 0x1a231f,
    emissiveIntensity: 0.34,
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  materials.push(hemMat);
  const hemStrips: THREE.Mesh[] = [];
  const veilPts = [
    new THREE.Vector2(0.36, 0.02),
    new THREE.Vector2(0.32, 0.18),
    new THREE.Vector2(0.26, 0.36),
  ];
  const veilGeo = new THREE.LatheGeometry(veilPts, 24);
  const vPos = veilGeo.attributes.position;
  for (let i = 0; i < vPos.count; i++) {
    const vx = vPos.getX(i);
    const vy = vPos.getY(i);
    const vz = vPos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const tatter = vy < 0.12 ? Math.sin(ang * 11) * 0.042 : 0;
    vPos.setXYZ(i, vx * (1 + Math.cos(ang * 6) * 0.06), Math.max(0.01, vy + tatter), vz);
  }
  veilGeo.computeVertexNormals();
  const tatteredVeil = new THREE.Mesh(veilGeo, hemMat);
  tatteredVeil.scale.set(1.05, 1.0, 0.78);
  markNoShadowCast(tatteredVeil);
  bodyPivot.add(tatteredVeil);
  hemStrips.push(tatteredVeil);

  // 4. Seamless Draped Burial Shoulder Yoke (tapered flush into gaunt ribcage) + Crossed V-Lapel & Sash
  const mantlePts = [
    new THREE.Vector2(0.152, 1.15),
    new THREE.Vector2(0.184, 1.29),
    new THREE.Vector2(0.226, 1.425),
    new THREE.Vector2(0.156, 1.51),
    new THREE.Vector2(0.072, 1.558),
  ];
  const mantleGeo = new THREE.LatheGeometry(mantlePts, 24);
  const mantle = new THREE.Mesh(mantleGeo, shroudMat);
  // Elliptical shoulder-to-chest wrap smoothly hiding upper arm & clavicle joints
  mantle.scale.set(1.12, 1.0, 0.68);
  mantle.castShadow = true;
  mantle.receiveShadow = true;
  bodyPivot.add(mantle);

  const lapelGeo = new THREE.BoxGeometry(0.042, 0.31, 0.026);
  const lapelLeft = new THREE.Mesh(lapelGeo, sashMat);
  lapelLeft.position.set(-0.048, 1.405, 0.132);
  lapelLeft.rotation.z = 0.36;
  const lapelRight = new THREE.Mesh(lapelGeo, sashMat);
  lapelRight.position.set(0.048, 1.405, 0.138);
  lapelRight.rotation.z = -0.36;
  const waistSash = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 8, 22), sashMat);
  waistSash.rotation.x = Math.PI / 2;
  waistSash.scale.set(1.06, 0.78, 1);
  waistSash.position.set(0, 1.08, 0);
  const sashTail = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.44, 0.018), sashMat);
  sashTail.position.set(0.04, 0.86, 0.136);
  sashTail.rotation.z = -0.08;
  [lapelLeft, lapelRight, waistSash, sashTail].forEach(markNoShadowCast);
  bodyPivot.add(lapelLeft, lapelRight, waistSash, sashTail);

  // 5. Seamless Continuous Tapered Funerary Sleeves + Gaunt Corpse-Pale Forearms & Crooked Fingers
  const buildGhostArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.215, 1.43, 0.015);

    // Continuous curved funerary sleeve (LatheGeometry with smooth shoulder cap & wide drooping cuff — zero elbow seam)
    const sleevePts = [
      new THREE.Vector2(0.088, -0.58), // wide draped cuff opening
      new THREE.Vector2(0.074, -0.44),
      new THREE.Vector2(0.062, -0.28),
      new THREE.Vector2(0.058, -0.14),
      new THREE.Vector2(0.064, -0.02),
      new THREE.Vector2(0.046, 0.04), // smoothly tucked inside draped shoulder mantle
      new THREE.Vector2(0.001, 0.055),
    ];
    const sleeve = new THREE.Mesh(new THREE.LatheGeometry(sleevePts, 16), shroudMat);
    sleeve.position.set(side * 0.012, 0, 0.015);
    sleeve.rotation.z = side * 0.06;
    sleeve.rotation.x = -0.12;
    sleeve.castShadow = true;
    arm.add(sleeve);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.22, 10), skinMat);
    forearm.position.set(side * 0.032, -0.61, 0.095);
    forearm.rotation.x = -0.24;
    markNoShadowCast(forearm);
    arm.add(forearm);

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.085, 0.022), skinMat);
    palm.position.set(side * 0.032, -0.73, 0.125);
    palm.rotation.x = -0.16;
    markNoShadowCast(palm);
    arm.add(palm);

    const fingerGeo = new THREE.CapsuleGeometry(0.0072, 0.072, 4, 6);
    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(fingerGeo, skinMat);
      finger.position.set(
        side * 0.032 + (f - 1.5) * 0.014,
        -0.805 - (f === 1 || f === 2 ? 0.012 : 0),
        0.138 + (f % 2) * 0.006
      );
      finger.rotation.x = -0.26 - f * 0.05;
      markNoShadowCast(finger);
      arm.add(finger);
    }
    const thumb = new THREE.Mesh(fingerGeo, skinMat);
    thumb.scale.set(1, 0.78, 1);
    thumb.position.set(side * 0.006, -0.75, 0.148);
    thumb.rotation.set(-0.35, 0, side * -0.45);
    markNoShadowCast(thumb);
    arm.add(thumb);

    // Batch forearm + palm + 5 fingers into 1 skin mesh (sleeve stays 1 shroud mesh)
    mergeStaticSubtreeMeshes(arm);
    return arm;
  };

  const leftArm = buildGhostArm(-1);
  const rightArm = buildGhostArm(1);
  bodyPivot.add(leftArm, rightArm);

  // 6. Gaunt corpse-pale neck + Contorted Broken-Neck Head Pivot
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.06, 0.17, 12), skinMat);
  neck.position.set(0, 1.56, 0.022);
  neck.rotation.x = 0.15;
  neck.castShadow = true;
  bodyPivot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.61, 0.038);
  bodyPivot.add(headPivot);

  // Sculpted gaunt elongated skull with 3D facial anatomy relief (rotated -PI/2 so u=0.5 face detail faces +Z)
  const skullGeo = new THREE.SphereGeometry(0.118, 28, 22);
  const sPos = skullGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    let vx = sPos.getX(i);
    let vy = sPos.getY(i);
    let vz = sPos.getZ(i);
    // Because skull.rotation.y = -PI/2, local +X faces +Z (front), local -Z is right (+X)
    if (vx > 0.015) {
      const fx = -vz / 0.118;
      const fy = vy / 0.118;
      const absFx = Math.abs(fx);
      let forwardDelta = 0;

      // Deeply sunken orbital hollows around both eyes
      const eyeDistSq = (absFx - 0.34) * (absFx - 0.34) + (fy - 0.13) * (fy - 0.13) * 1.45;
      forwardDelta -= Math.exp(-eyeDistSq * 22.0) * 0.013;

      // Subtle brow ridge overhang above sockets
      const browDistSq = Math.max(0, absFx - 0.28) * Math.max(0, absFx - 0.28) * 3.0 + (fy - 0.30) * (fy - 0.30) * 18.0;
      forwardDelta += Math.exp(-browDistSq * 2.4) * 0.0065;

      // Sharp protruding gaunt zygomatic cheekbones
      const cheekBoneSq = (absFx - 0.44) * (absFx - 0.44) * 8.5 + (fy + 0.04) * (fy + 0.04) * 16.0;
      forwardDelta += Math.exp(-cheekBoneSq * 2.2) * 0.0095;

      // Hollowed gaunt sunken cheeks below cheekbones
      const cheekHollowSq = (absFx - 0.38) * (absFx - 0.38) * 9.0 + (fy + 0.32) * (fy + 0.32) * 10.0;
      forwardDelta -= Math.exp(-cheekHollowSq * 2.0) * 0.012;

      // Narrow sculpted nasal bridge & tip
      const noseSq = fx * fx * 42.0 + (fy + 0.02) * (fy + 0.02) * 11.0;
      forwardDelta += Math.exp(-noseSq * 2.0) * 0.013;

      // Recessed slack parted mouth hollow
      const mouthSq = fx * fx * 18.0 + (fy + 0.48) * (fy + 0.48) * 24.0;
      forwardDelta -= Math.exp(-mouthSq * 2.2) * 0.0085;

      vx += forwardDelta;

      // Tapered narrow gaunt lower jaw & chin
      if (fy < -0.25) {
        const jawT = Math.min(1, (-0.25 - fy) / 0.65);
        vz *= 1 - jawT * 0.14;
        vy -= jawT * 0.006;
      }
    }
    sPos.setXYZ(i, vx, vy, vz);
  }
  skullGeo.computeVertexNormals();
  const skull = new THREE.Mesh(skullGeo, faceMat);
  skull.scale.set(0.84, 1.16, 0.94);
  skull.position.set(0, 0.11, 0.01);
  skull.rotation.y = -Math.PI / 2;
  skull.castShadow = true;
  headPivot.add(skull);

  // 3D recessed eye sockets, sunken upper orbital shadow ridges & wide unblinking clearcoat sclera + pinpoint pupils
  const socketGeo = new THREE.SphereGeometry(0.023, 10, 8);
  const scleraGeo = new THREE.SphereGeometry(0.013, 10, 8);
  const pupilGeo = new THREE.SphereGeometry(0.0055, 8, 8);
  const browLidGeo = new THREE.BoxGeometry(0.036, 0.007, 0.014);
  [-0.038, 0.038].forEach((ex) => {
    const sock = new THREE.Mesh(socketGeo, eyeSocketMat);
    sock.scale.set(1.18, 0.88, 0.56);
    sock.position.set(ex, 0.125, 0.105);
    const browShadow = new THREE.Mesh(browLidGeo, eyeSocketMat);
    browShadow.position.set(ex, 0.144, 0.108);
    browShadow.rotation.z = ex < 0 ? 0.14 : -0.14;
    const sclera = new THREE.Mesh(scleraGeo, scleraMat);
    sclera.scale.set(1.1, 0.78, 0.6);
    sclera.position.set(ex, 0.125, 0.113);
    const pupil = new THREE.Mesh(pupilGeo, eyeSocketMat);
    pupil.position.set(ex, 0.125, 0.121);
    [sock, browShadow, sclera, pupil].forEach(markNoShadowCast);
    headPivot.add(sock, browShadow, sclera, pupil);
  });

  // Sculpted 3D dark parted slack mouth hollow
  const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.023, 10, 8), eyeSocketMat);
  mouthCavity.scale.set(1.08, 0.74, 0.48);
  mouthCavity.position.set(0, 0.044, 0.103);
  markNoShadowCast(mouthCavity);
  headPivot.add(mouthCavity);

  // 7. Glossy wet-black clearcoat hair crown + gravity-draping curved TubeGeometry hair curtains
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.126, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    wetHairMat
  );
  hairCrown.scale.set(0.88, 1.12, 0.98);
  hairCrown.position.set(0, 0.128, 0.0);
  hairCrown.castShadow = true;
  headPivot.add(hairCrown);

  // Gravity-aligned pivot centered on skull so long wet hair ALWAYS hangs straight downward over shoulders & face
  const gravityHairPivot = new THREE.Group();
  gravityHairPivot.position.set(0, 0.115, 0.01);
  headPivot.add(gravityHairPivot);

  const strandDefs: { pts: [number, number, number][]; radius: number }[] = [
    // Foreground clumped wet strands veiling the left side of the face (leaving right glaring eye eerie & exposed)
    {
      pts: [
        [-0.02, 0.115, 0.05],
        [-0.042, 0.03, 0.112],
        [-0.048, -0.1, 0.118],
        [-0.056, -0.32, 0.102],
        [-0.062, -0.54, 0.088],
      ],
      radius: 0.0155,
    },
    {
      pts: [
        [-0.052, 0.1, 0.04],
        [-0.084, -0.01, 0.098],
        [-0.096, -0.18, 0.094],
        [-0.106, -0.44, 0.078],
        [-0.114, -0.68, 0.064],
      ],
      radius: 0.0175,
    },
    {
      pts: [
        [0.008, 0.12, 0.055],
        [-0.012, 0.045, 0.114],
        [-0.02, -0.07, 0.114],
        [-0.026, -0.24, 0.104],
      ],
      radius: 0.0115,
    },
    // Right-side cheek framing strand (parted slightly past the staring right eye)
    {
      pts: [
        [0.056, 0.1, 0.04],
        [0.088, -0.005, 0.096],
        [0.098, -0.17, 0.092],
        [0.106, -0.42, 0.076],
        [0.112, -0.64, 0.06],
      ],
      radius: 0.0165,
    },
    {
      pts: [
        [0.076, 0.075, 0.015],
        [0.112, -0.07, 0.048],
        [0.126, -0.32, 0.038],
        [0.132, -0.62, 0.02],
      ],
      radius: 0.0185,
    },
    {
      pts: [
        [-0.08, 0.075, 0.01],
        [-0.118, -0.08, 0.042],
        [-0.132, -0.34, 0.032],
        [-0.138, -0.64, 0.015],
      ],
      radius: 0.0195,
    },
    // Dense cascading wet-black hair sheet hanging straight down back & shoulders
    ...[-0.092, -0.056, -0.018, 0.02, 0.056, 0.092].map((bx, idx) => ({
      pts: [
        [bx * 0.72, 0.095, -0.05] as [number, number, number],
        [bx * 1.05, -0.07, -0.115] as [number, number, number],
        [bx * 1.18, -0.34, -0.124 - (idx % 2) * 0.012] as [number, number, number],
        [bx * 1.24, -0.64, -0.11] as [number, number, number],
        [bx * 1.28, -0.88 - (idx % 3) * 0.07, -0.098] as [number, number, number],
      ],
      radius: 0.023,
    })),
    // Two wispy uneven shoulder drapes hanging down over front clavicles
    {
      pts: [
        [-0.086, 0.05, -0.025],
        [-0.134, -0.16, 0.015],
        [-0.146, -0.45, 0.032],
        [-0.15, -0.74, 0.025],
      ],
      radius: 0.0185,
    },
    {
      pts: [
        [0.086, 0.05, -0.025],
        [0.134, -0.16, 0.015],
        [0.146, -0.45, 0.032],
        [0.15, -0.74, 0.025],
      ],
      radius: 0.0185,
    },
    // Chaotic wet face-clinging wisps & uneven tangled foreground tendrils (zero extra draw calls after merge)
    {
      pts: [
        [-0.032, 0.125, 0.048],
        [-0.064, 0.045, 0.114],
        [-0.072, -0.09, 0.118],
        [-0.062, -0.27, 0.11],
        [-0.082, -0.48, 0.092],
      ],
      radius: 0.0095,
    },
    {
      pts: [
        [0.022, 0.122, 0.052],
        [0.004, 0.055, 0.118],
        [-0.006, -0.05, 0.119],
        [-0.018, -0.19, 0.112],
      ],
      radius: 0.0075,
    },
    {
      pts: [
        [0.044, 0.118, 0.048],
        [0.074, 0.025, 0.108],
        [0.082, -0.12, 0.106],
        [0.072, -0.34, 0.094],
        [0.088, -0.58, 0.076],
      ],
      radius: 0.0105,
    },
    {
      pts: [
        [-0.068, 0.088, 0.026],
        [-0.104, -0.06, 0.084],
        [-0.124, -0.28, 0.074],
        [-0.138, -0.56, 0.058],
        [-0.128, -0.84, 0.042],
      ],
      radius: 0.0125,
    },
    {
      pts: [
        [0.068, 0.086, 0.026],
        [0.108, -0.05, 0.082],
        [0.122, -0.26, 0.07],
        [0.136, -0.52, 0.055],
        [0.144, -0.78, 0.04],
      ],
      radius: 0.0115,
    },
    {
      pts: [
        [-0.012, 0.105, -0.042],
        [-0.036, -0.12, -0.128],
        [-0.024, -0.42, -0.142],
        [-0.048, -0.76, -0.128],
        [-0.034, -1.04, -0.112],
      ],
      radius: 0.016,
    },
  ];

  for (const def of strandDefs) {
    const curve = new THREE.CatmullRomCurve3(
      def.pts.map(([px, py, pz]) => new THREE.Vector3(px, py, pz))
    );
    const tubeGeo = new THREE.TubeGeometry(curve, 12, def.radius, 6, false);
    const strand = new THREE.Mesh(tubeGeo, wetHairMat);
    markNoShadowCast(strand);
    gravityHairPivot.add(strand);
  }

  // Merge all 14 wet-hair TubeGeometry strands into 1 draw call (preserves local-space vertex shader ripple!)
  mergeStaticSubtreeMeshes(gravityHairPivot);
  // Merge static facial cavities/sclerae on headPivot while preserving gravityHairPivot
  mergeStaticSubtreeMeshes(headPivot, { skipObjects: new Set<THREE.Object3D>([gravityHairPivot]) });
  // Merge static body parts (shroudGown+mantle, lapels+sash) while preserving animated children
  mergeStaticSubtreeMeshes(bodyPivot, {
    skipObjects: new Set<THREE.Object3D>([tatteredVeil, leftArm, rightArm, headPivot, groundShadow]),
  });

  // Default unnatural broken-neck tilt + counter-rotated gravity hair
  headPivot.rotation.set(0.14, 0, 0.72);
  gravityHairPivot.rotation.set(-0.11, 0, -0.69);
  group.visible = false;

  const setOpacity = (alpha: number) => {
    const clamped = Math.max(0, Math.min(1, alpha));
    for (let i = 0; i < materials.length; i++) {
      materials[i].opacity = clamped;
    }
    shadowMat.opacity = clamped * 0.62;
  };

  const animate = (
    elapsed: number,
    peekAmount: number,
    leanSign: 1 | -1,
    gazeIntensity: number,
    beamHitIntensity = 0,
    beamSnapPulse = 0,
    mode?: ExtendedGhostBehaviorMode
  ) => {
    const pose = computeGhostPoseAnimation({
      elapsed,
      peekAmount,
      leanSign,
      gazeIntensity,
      beamHitIntensity,
      beamSnapPulse,
      mode,
    });

    // Drive cloth & wet-hair vertex shaders (ambient damp sway + sharp shiver when illuminated or pursuing)
    clothUniforms.uClothTime.value = elapsed;
    clothUniforms.uClothShiver.value = pose.shiver;
    hairUniforms.uHairTime.value = elapsed;
    hairUniforms.uHairShiver.value = pose.shiver;

    bodyPivot.position.y = pose.bodyY;
    bodyPivot.rotation.z = pose.bodyRotZ;
    bodyPivot.rotation.x = pose.bodyRotX;

    headPivot.rotation.z = pose.headRotZ;
    headPivot.rotation.x = pose.headRotX;
    headPivot.rotation.y = pose.headRotY;

    // Counter-rotate long wet hair so gravity pulls all 14 strands straight downward with subtle shiver
    gravityHairPivot.rotation.z = pose.hairRotZ;
    gravityHairPivot.rotation.x = pose.hairRotX;

    leftArm.rotation.x = pose.leftArmRotX;
    rightArm.rotation.x = pose.rightArmRotX;
    tatteredVeil.rotation.y = pose.veilRotY;
  };

  return {
    group,
    bodyPivot,
    headPivot,
    leftArm,
    rightArm,
    hemStrips,
    materials,
    setOpacity,
    animate,
  };
}

export interface PaleGhostGlbHandle {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  clipNames: string[];
  playClip: (name: string, fadeSeconds?: number, once?: boolean) => void;
  update: (dt: number) => void;
  setOpacity: (alpha: number) => void;
  resetPhysics?: (x: number, z: number, yaw: number) => void;
  dispose: () => void;
}

const PALE_GHOST_CLIP_BY_MODE: Partial<Record<ExtendedGhostBehaviorMode, string>> = {
  pursuing: 'glide_pursuit',
  wardrobe_stalk: 'wardrobe_sniff',
};

/** Keep the GLB silhouette inside the 0.39 m gameplay collision radius. */
const PALE_GHOST_MAX_VISUAL_RADIUS = 0.4;

/**
 * Swap the procedural onryo for the baked Blender hero asset (`public/models/lin_suqiu.glb`).
 *
 * The procedural rig stays alive underneath as the guaranteed fallback: Node unit tests and any
 * browser where the GLB fails to load keep the exact old silhouette, pivots and animate() contract.
 * The URL is deliberately relative so GitHub Pages sub-paths and Electron's `app://` both resolve.
 */
export async function upgradePaleGhostWithGlb(
  rig: PaleGhostRig,
  url = './models/lin_suqiu.glb'
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (rig.glb) return true;

  let gltf: GLTF;
  try {
    const { createConfiguredGltfLoader } = await import('./gltfLoaderFactory');
    const loader = await createConfiguredGltfLoader();
    if (!loader) return false;
    gltf = await loader.loadAsync(url);
  } catch (error) {
    console.warn('[paleGhost] GLB upgrade skipped, keeping procedural fallback:', error);
    return false;
  }

  const root = gltf.scene;
  // The source GLB is authored at ~0.96 m shoulder width, wider than the ghost's
  // 0.39 m navigation capsule. Squash only the horizontal axes so the robe no
  // longer clips through jambs while preserving the authored body height.
  const bindBounds = new THREE.Box3().setFromObject(root, true);
  const bindSize = bindBounds.getSize(new THREE.Vector3());
  const horizontalWidth = Math.max(bindSize.x, bindSize.z);
  if (horizontalWidth > PALE_GHOST_MAX_VISUAL_RADIUS * 2) {
    const horizontalScale = (PALE_GHOST_MAX_VISUAL_RADIUS * 2) / horizontalWidth;
    root.scale.x *= horizontalScale;
    root.scale.z *= horizontalScale;
  }
  const ghostMaterials: THREE.MeshStandardMaterial[] = [];
  root.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      | THREE.MeshStandardMaterial
      | undefined;
    const name = (material?.name ?? '').toLowerCase();
    const isHair = name.includes('hair');
    // Main torso/robe carries the shadow; hair cards and claws would smear the contact shadow.
    mesh.castShadow = !isHair;
    mesh.receiveShadow = true;
    // Skinned bounds are computed from the bind pose; animated lunges would pop out of frustum.
    mesh.frustumCulled = false;
    if (material) {
      // Pure physical lighting (zero emissive): rely strictly on corridor bulbs, flashlight beam,
      // and close-range crimson/amber point lights so shadows and skin relief read realistically.
      material.emissiveMap = null;
      material.emissive = new THREE.Color(0x000000);
      material.emissiveIntensity = 0;
      if (isHair) {
        material.roughness = 0.28;
      }
      material.transparent = true;
      material.opacity = 1;
      material.depthWrite = true;
      material.needsUpdate = true;
      ghostMaterials.push(material);
    }
  });

  // Hide (never delete) the procedural sub-meshes so the fallback stays one flag away.
  // The unlit contact-shadow disc is the exception: it is what keeps the floating ghost
  // visually pinned to the floor, so it survives the swap. It is the only basic material
  // in the rig, and it is the one carrying a shadow texture.
  rig.group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const isContactShadow =
      material instanceof THREE.MeshBasicMaterial && Boolean(material.map);
    if (isContactShadow) return;
    mesh.visible = false;
  });

  // Collect all skeleton bones and cache each bone's rest parent orientation in model space
  // BEFORE attaching to `rig.bodyPivot` so additive physics rotations map cleanly onto exact
  // character-space axes (+X left, +Y up, +Z forward) with zero per-frame allocations.
  root.updateMatrixWorld(true);
  const boneByName = new Map<string, THREE.Bone>();
  root.traverse((child) => {
    if ((child as THREE.Bone).isBone && !boneByName.has(child.name)) {
      boneByName.set(child.name, child as THREE.Bone);
    }
  });
  const boneCount = boneByName.size;
  const secondaryHairSet = new Set<string>(SECONDARY_HAIR_BONES);
  const secondaryRobeSet = new Set<string>(SECONDARY_ROBE_BONES);

  interface CachedGhostBoneEntry {
    name: string;
    bone: THREE.Bone;
    parentRestQ: THREE.Quaternion;
    parentRestQInv: THREE.Quaternion;
    savedQ: THREE.Quaternion;
    isSecondary: boolean;
    isArmChain: boolean;
    normalWeight: number;
    jumpscareWeight: number;
  }

  const cachedBones: CachedGhostBoneEntry[] = [];
  for (const boneName of GHOST_PHYSICS_BONE_NAMES) {
    // GLTFLoader sanitizes Blender `.L`/`.R` suffixes (`upperarm.L` -> `upperarmL`).
    const bone =
      boneByName.get(boneName) ??
      boneByName.get(THREE.PropertyBinding.sanitizeNodeName(boneName));
    if (!bone || boneName === 'root') continue;
    const parentRestQ = new THREE.Quaternion();
    if (bone.parent) {
      bone.parent.getWorldQuaternion(parentRestQ);
    }
    const parentRestQInv = parentRestQ.clone().invert();
    const isHair = secondaryHairSet.has(boneName);
    const isRobe = secondaryRobeSet.has(boneName);
    const isSecondary = isHair || isRobe;
    const isTipSeg = boneName.endsWith('_2');
    let normalWeight = 0.25;
    let jumpscareWeight = 0.12;
    if (isHair) {
      // Head is already hunched ~35-45° forward in glide_pursuit; keep hair chain cumulative
      // swing under ~80° from vertical so hair streams dramatically backward without flipping
      // above her crown.
      normalWeight = isTipSeg ? 0.32 : 0.38;
      jumpscareWeight = isTipSeg ? 0.35 : 0.42;
    } else if (isRobe) {
      normalWeight = isTipSeg ? 0.5 : 0.55;
      jumpscareWeight = isTipSeg ? 0.45 : 0.5;
    } else if (boneName === 'head' || boneName === 'neck') {
      normalWeight = 0.65;
      jumpscareWeight = 0.22;
    } else if (boneName === 'upperarm.L' || boneName === 'upperarm.R') {
      normalWeight = 0.62;
      jumpscareWeight = 0.08;
    } else if (boneName === 'shoulder.L' || boneName === 'shoulder.R') {
      normalWeight = 0.3;
      jumpscareWeight = 0.08;
    } else if (
      boneName === 'forearm.L' ||
      boneName === 'forearm.R' ||
      boneName === 'hand.L' ||
      boneName === 'hand.R'
    ) {
      normalWeight = 0.65;
      jumpscareWeight = 0.1;
    } else if (boneName === 'thigh.L' || boneName === 'thigh.R') {
      normalWeight = 0.5;
      jumpscareWeight = 0.1;
    }
    const isArmChain =
      boneName === 'upperarm.L' ||
      boneName === 'upperarm.R' ||
      boneName === 'forearm.L' ||
      boneName === 'forearm.R' ||
      boneName === 'hand.L' ||
      boneName === 'hand.R';
    cachedBones.push({
      name: boneName,
      bone,
      parentRestQ,
      parentRestQInv,
      savedQ: bone.quaternion.clone(),
      isSecondary,
      isArmChain,
      normalWeight,
      jumpscareWeight,
    });
  }
  const hipsBone = boneByName.get('hips') ?? null;
  let hasAppliedOffsets = false;
  let savedHipsY = hipsBone ? hipsBone.position.y : 0;

  rig.bodyPivot.add(root);

  const mixer = new THREE.AnimationMixer(root);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const clip of gltf.animations) {
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.setLoop(THREE.LoopRepeat, Infinity);
    actions[clip.name] = action;
  }
  const clipNames = Object.keys(actions);

  let currentClip = '';
  let lastElapsed = Number.NaN;
  let wasHidden = true;
  let smoothedTimeScale = 1;

  const physicsState = createGhostPhysicsState();
  const scratchEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const scratchDeltaQ = new THREE.Quaternion();
  const scratchParentModelQ = new THREE.Quaternion();
  const scratchParentModelQInv = new THREE.Quaternion();
  const scratchParentDeltaQ = new THREE.Quaternion();
  const computeParentModelQuat = (
    parent: THREE.Object3D,
    out: THREE.Quaternion
  ): THREE.Quaternion => {
    out.identity();
    let cur: THREE.Object3D | null = parent;
    while (cur && cur !== root) {
      out.premultiply(cur.quaternion);
      cur = cur.parent;
    }
    return out;
  };
  const physicsInput: GhostPhysicsStepInput = {
    dt: 0,
    elapsed: 0,
    worldX: 0,
    worldZ: 0,
    worldYaw: 0,
    playerX: 0,
    playerZ: 0,
    playerEyeY: 1.56,
    mode: 'corner_peek',
    gazeIntensity: 0,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    leanSign: 1,
    reducedMotion: false,
  };

  const restoreBasePose = () => {
    if (!hasAppliedOffsets) return;
    for (let i = 0; i < cachedBones.length; i++) {
      const entry = cachedBones[i];
      entry.bone.quaternion.copy(entry.savedQ);
    }
    if (hipsBone) {
      hipsBone.position.y = savedHipsY;
    }
    hasAppliedOffsets = false;
  };

  const resetPhysics = (x: number, z: number, yaw: number) => {
    restoreBasePose();
    resetGhostPhysicsState(physicsState, x, z, yaw);
    wasHidden = false;
    smoothedTimeScale = 1;
  };

  mixer.addEventListener('finished', () => {
    // Release the one-shot so the next frame falls back to the behaviour-mode loop.
    currentClip = '';
  });

  const playClip = (name: string, fadeSeconds = 0.32, once = false) => {
    const next = actions[name];
    if (!next) return;
    if (currentClip === name) {
      // A looping clip already playing is a no-op. A one-shot (the choke lunge) only restarts
      // once it has actually finished, otherwise the per-frame scare beat would freeze it on
      // frame 0 forever.
      if (!once) return;
      const duration = next.getClip().duration;
      if (next.time < duration - 0.02) return;
    }
    const prev = currentClip ? actions[currentClip] : null;
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fadeSeconds, false);
    } else {
      next.fadeIn(fadeSeconds);
    }
    currentClip = name;
  };

  const originalAnimate = rig.animate;
  const originalSetOpacity = rig.setOpacity;

  rig.animate = (
    elapsed,
    peekAmount,
    leanSign,
    gazeIntensity,
    beamHitIntensity = 0,
    beamSnapPulse = 0,
    mode,
    physicsContext
  ) => {
    originalAnimate(
      elapsed,
      peekAmount,
      leanSign,
      gazeIntensity,
      beamHitIntensity,
      beamSnapPulse,
      mode
    );
    // Damp the procedural rig's whole-body rigid tilt so it does not double-stack on top of the
    // 35-bone skeletal animations and dynamic secondary physics.
    rig.bodyPivot.position.y *= 0.25;
    rig.bodyPivot.rotation.x *= 0.25;
    rig.bodyPivot.rotation.z *= 0.3;

    const dt = Number.isFinite(lastElapsed) ? Math.min(0.1, Math.max(0, elapsed - lastElapsed)) : 0;
    lastElapsed = elapsed;

    const effectiveMode: ExtendedGhostBehaviorMode = mode ?? 'corner_peek';
    if (effectiveMode === 'hidden') {
      restoreBasePose();
      wasHidden = true;
      return;
    }

    const wx = physicsContext ? physicsContext.worldX : rig.group.position.x;
    const wz = physicsContext ? physicsContext.worldZ : rig.group.position.z;
    const wyaw = physicsContext ? physicsContext.worldYaw : rig.group.rotation.y;
    if (wasHidden) {
      resetPhysics(wx, wz, wyaw);
    }

    physicsInput.dt = dt;
    physicsInput.elapsed = elapsed;
    physicsInput.worldX = wx;
    physicsInput.worldZ = wz;
    physicsInput.worldYaw = wyaw;
    physicsInput.playerX = physicsContext ? physicsContext.playerX : wx + Math.sin(wyaw) * 3;
    physicsInput.playerZ = physicsContext ? physicsContext.playerZ : wz + Math.cos(wyaw) * 3;
    physicsInput.playerEyeY = physicsContext ? physicsContext.playerEyeY : 1.56;
    physicsInput.mode = effectiveMode;
    physicsInput.gazeIntensity = gazeIntensity;
    physicsInput.beamHitIntensity = beamHitIntensity;
    physicsInput.beamSnapPulse = beamSnapPulse;
    physicsInput.leanSign = leanSign;
    physicsInput.reducedMotion = physicsContext ? Boolean(physicsContext.reducedMotion) : false;

    const physOut = stepGhostPhysics(physicsState, physicsInput);

    // The scare beat feeds beamSnapPulse=1 + full gaze for the choke lunge; every other frame
    // maps the behavior mode onto the matching baked action.
    const wantsJumpScare = beamSnapPulse > 0.85 && gazeIntensity > 0.9;
    if (wantsJumpScare) {
      playClip('lunge_jumpscare', 0.08, true);
    } else {
      playClip(PALE_GHOST_CLIP_BY_MODE[effectiveMode] ?? 'idle_peek', 0.32);
    }

    const isJumpscareClip = currentClip === 'lunge_jumpscare';
    const activeAction = currentClip ? actions[currentClip] : null;
    if (activeAction) {
      if (isJumpscareClip) {
        smoothedTimeScale = 1;
        activeAction.setEffectiveTimeScale(1);
      } else {
        const blend = dt > 0 ? 1 - Math.exp(-dt * 8) : 1;
        smoothedTimeScale += (physOut.clipTimeScale - smoothedTimeScale) * blend;
        activeAction.setEffectiveTimeScale(smoothedTimeScale);
      }
    }

    // Restore the pre-additive clip pose BEFORE `mixer.update(dt)`: Three.js PropertyMixer skips
    // writing constant 2-keyframe tracks (like `hair_*`, `robe_*`, `neck`) when their evaluated
    // value did not change, so failing to restore would accumulate offsets infinitely across frames.
    restoreBasePose();

    mixer.update(dt);

    // Snapshot the clean mixer-evaluated pose before applying this frame's additive physics deltas.
    for (let i = 0; i < cachedBones.length; i++) {
      const entry = cachedBones[i];
      entry.savedQ.copy(entry.bone.quaternion);
    }
    if (hipsBone) {
      savedHipsY = hipsBone.position.y;
    }
    hasAppliedOffsets = true;

    const offsets = physOut.boneOffsets;
    for (let i = 0; i < cachedBones.length; i++) {
      const entry = cachedBones[i];
      const off = offsets[entry.name];
      if (!off) continue;
      const w = isJumpscareClip ? entry.jumpscareWeight : entry.normalWeight;
      if (w <= 0) continue;
      let rx = off.rx * w;
      let ry = off.ry * w;
      let rz = off.rz * w;
      if (!isJumpscareClip) {
        // Counter-pitch neck & head upward during hunched pursuit so her face stares straight
        // at the player from beneath her hunched shoulders instead of down at the floor.
        if (effectiveMode === 'pursuing') {
          if (entry.name === 'neck') rx -= 0.18;
          else if (entry.name === 'head') rx -= 0.26;
        }
        // Anatomical A-pose correction & mode-specific arm/elbow/wrist posture in current model
        // space (+Z forward, +Y up; shoulder.L at -X adducts with +rz, shoulder.R at +X with -rz;
        // negative -rx swings downward-hanging limbs forward toward +Z).
        if (entry.name === 'upperarm.L' || entry.name === 'upperarm.R') {
          const isLeft = entry.name === 'upperarm.L';
          const inwardSign = isLeft ? 1 : -1;
          if (effectiveMode === 'pursuing') {
            rz += inwardSign * 0.42;
            rx -= isLeft ? 0.52 : 0.24;
          } else if (effectiveMode === 'wardrobe_stalk') {
            rz += inwardSign * 0.34;
            rx -= isLeft ? 0.36 : 0.24;
          } else {
            rz += inwardSign * 0.44;
            rx -= 0.08;
          }
        } else if (entry.name === 'forearm.L' || entry.name === 'forearm.R') {
          const isLeft = entry.name === 'forearm.L';
          const inwardSign = isLeft ? 1 : -1;
          if (effectiveMode === 'pursuing') {
            // Baked glide_pursuit already bends elbows ~42° forward (and raises .R higher);
            // add asymmetric crook & inward gather so both forearms reach straight at the player.
            rx += isLeft ? -0.1 : 0.14;
            rz += inwardSign * 0.16;
            ry += inwardSign * 0.12;
          } else if (effectiveMode === 'wardrobe_stalk') {
            rx -= isLeft ? 0.28 : 0.06;
            rz += inwardSign * 0.12;
          } else {
            rx -= 0.22;
            rz += inwardSign * 0.06;
          }
        } else if (entry.name === 'hand.L' || entry.name === 'hand.R') {
          if (effectiveMode === 'pursuing') {
            // Slight downward claw angle from the raised forearms so fingers aim at the camera.
            rx += 0.5;
          } else if (effectiveMode === 'wardrobe_stalk') {
            rx += 0.22;
          } else {
            rx += 0.28;
          }
        }
      }
      if (
        Math.abs(rx) < 1e-5 &&
        Math.abs(ry) < 1e-5 &&
        Math.abs(rz) < 1e-5
      ) {
        continue;
      }
      if (entry.isSecondary) {
        // Secondary hair/robe chains hang along model -Y: rotating around model +X by (-rx)
        // swings tips toward -Z (trailing backward behind forward motion), and rotating around
        // model +Z by (+rz) swings tips toward -X (centrifugal outward on left turn).
        scratchEuler.set(-rx, 0, rz, 'XYZ');
      } else {
        scratchEuler.set(rx, ry, rz, 'YXZ');
      }
      scratchDeltaQ.setFromEuler(scratchEuler);
      if (entry.isArmChain && entry.bone.parent) {
        // Conjugate by the parent's CURRENT model-space orientation so hunched torso pitch
        // (~58° in glide_pursuit) does not twist arm adduction/elbow flexion sideways.
        computeParentModelQuat(entry.bone.parent, scratchParentModelQ);
        scratchParentModelQInv.copy(scratchParentModelQ).invert();
        scratchParentDeltaQ
          .copy(scratchParentModelQInv)
          .multiply(scratchDeltaQ)
          .multiply(scratchParentModelQ);
      } else {
        scratchParentDeltaQ
          .copy(entry.parentRestQInv)
          .multiply(scratchDeltaQ)
          .multiply(entry.parentRestQ);
      }
      entry.bone.quaternion.premultiply(scratchParentDeltaQ);
    }

    if (hipsBone && !isJumpscareClip) {
      hipsBone.position.y += physOut.hipsOffsetY * 0.7;
    }
  };

  rig.setOpacity = (alpha: number) => {
    originalSetOpacity(alpha);
    const clamped = Math.max(0, Math.min(1, alpha));
    if (clamped <= 0.001) {
      wasHidden = true;
    }
    for (const material of ghostMaterials) {
      // `transparent` is a shader-program cache key in three.js. Flipping it at runtime forces
      // every one of these eight materials to relink on the frame the ghost first appears —
      // that was the 2-3s freeze. These materials are created transparent and stay transparent
      // forever. `depthWrite` is only GL state, so it is still safe to switch per frame.
      material.opacity = clamped;
      material.depthWrite = clamped > 0.4;
    }
  };

  const handle: PaleGhostGlbHandle = {
    root,
    mixer,
    clipNames,
    playClip,
    update: (dt: number) => {
      restoreBasePose();
      mixer.update(Math.min(0.1, Math.max(0, dt)));
    },
    setOpacity: rig.setOpacity,
    resetPhysics,
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      rig.bodyPivot.remove(root);
      for (const material of ghostMaterials) material.dispose();
    },
  };
  rig.glb = handle;

  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.paleGhostBones = String(boneCount);
    document.body.dataset.paleGhostPhysics = '1';
  }

  playClip(actions.idle_peek ? 'idle_peek' : clipNames[0] ?? '', 0.01);
  return true;
}

/**
 * Composite 10-part procedural 1999 vintage D-cell flashlight battery duo ("虎头牌 R20 1.5V"):
 * labeled steel-jacketed standing cell + LatheGeometry contoured insulator shoulder + brass positive
 * terminal + zinc crimped rim + paired resting second cell + radial contact shadow + polygonOffset
 * amber discovery ring + invisible simplified cylinder hitbox for fast raycast hover/click picking.
 * Pivoted flush at bottom-center (y = 0).
 */
export function createBatteryPickupGroup(
  textures: CorridorTextureSet,
  pickupId?: string
): BatteryPickupRig {
  const group = new THREE.Group();

  const labelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.batteryLabelMap,
    roughness: 0.56,
    metalness: 0.24,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x131614,
    roughness: 0.22,
    metalness: 0.14,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe6be5a,
    emissive: 0x5c420c,
    emissiveIntensity: 0.35,
    roughness: 0.2,
    metalness: 0.9,
  });
  const zincMat = new THREE.MeshStandardMaterial({
    color: 0xc2cac3,
    roughness: 0.26,
    metalness: 0.86,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xa88c52,
    transparent: true,
    opacity: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // 1. Soft radial contact shadow + subtle muted dust glint ring (zero arcade yellow outline)
  const contactShadow = new THREE.Mesh(new THREE.CircleGeometry(0.25, 18), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.02, 0);
  group.add(contactShadow);

  const glintRing = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.104, 20), glintMat);
  glintRing.rotation.x = -Math.PI / 2;
  glintRing.position.set(0, 0.024, 0);
  group.add(glintRing);

  // 2. Standing vintage D-cell battery with LatheGeometry contoured crimped shoulder
  const standingCell = new THREE.Group();
  standingCell.position.set(-0.045, 0, -0.02);

  const bottomRim = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 18), zincMat);
  bottomRim.position.set(0, 0.0075, 0);
  const bodyCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.128, 18), labelMat);
  bodyCyl.position.set(0, 0.078, 0);

  const shoulderPts = [
    new THREE.Vector2(0.046, 0),
    new THREE.Vector2(0.045, 0.008),
    new THREE.Vector2(0.036, 0.014),
    new THREE.Vector2(0.018, 0.016),
  ];
  const topCollar = new THREE.Mesh(new THREE.LatheGeometry(shoulderPts, 18), collarMat);
  topCollar.position.set(0, 0.141, 0);

  const brassCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.018, 14), brassMat);
  brassCap.position.set(0, 0.162, 0);

  standingCell.add(bottomRim, bodyCyl, topCollar, brassCap);
  group.add(standingCell);

  // 3. Paired second battery resting horizontally beside it
  const lyingCell = new THREE.Group();
  const lieRim = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.012, 14), zincMat);
  lieRim.position.set(0, -0.068, 0);
  const lieBody = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.126, 16), labelMat);
  const lieCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.01, 14), collarMat);
  lieCollar.position.set(0, 0.066, 0);
  const lieCap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.016, 12), brassMat);
  lieCap.position.set(0, 0.076, 0);
  lyingCell.add(lieRim, lieBody, lieCollar, lieCap);
  lyingCell.rotation.z = Math.PI / 2;
  lyingCell.rotation.y = 0.42;
  lyingCell.position.set(0.055, 0.044, 0.045);
  group.add(lyingCell);

  // 4. Invisible simplified proxy cylinder hitbox for fast Three.js Raycaster hover & click
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitboxMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.28, 10), hitboxMat);
  hitboxMesh.position.set(0, 0.14, 0);
  hitboxMesh.userData.batteryPickupId = pickupId ?? '';
  group.add(hitboxMesh);

  markNoShadowCast(group);
  mergeStaticSubtreeMeshes(group, { skipObjects: new Set<THREE.Object3D>([glintRing, hitboxMesh]) });

  return { group, glintMat, glintRing, brassMat, hitboxMesh };
}

export interface HandheldFlashlightRig {
  group: THREE.Group;
  lensAnchor: THREE.Object3D;
  switchSlide: THREE.Group;
  updateState: (intensityScale: number, beamColor: THREE.Color, isSwitchOn: boolean, dt: number) => void;
}

/**
 * Composite 11-part procedural 1999 Chinese vintage iron-shell tungsten flashlight ("铁壳手电筒").
 * Oriented along local +Z (tailcap at -Z, front glass lens & lensAnchor at +Z) so calling
 * group.lookAt(target) aims the physical bezel and emitted beam cleanly down the corridor.
 */
export function createHandheldFlashlightGroup(textures: CorridorTextureSet): HandheldFlashlightRig {
  const group = new THREE.Group();
  // Scaled to ~0.165m total length so the entire viewmodel stays strictly inside PLAYER_RADIUS (0.38m)
  // and sits crisply on the right side without overlapping HUD buttons or clipping into corridor walls.
  group.scale.setScalar(0.72);

  // Distinct PBR materials (roughness/metalness spread >= 0.25 across adjacent parts)
  const chromeBarrelMat = new THREE.MeshStandardMaterial({
    color: 0xc2cbc6,
    map: textures.flashlightBarrelMap,
    bumpMap: textures.flashlightBarrelBump,
    bumpScale: 0.0028,
    metalness: 0.8,
    roughness: 0.36,
    envMapIntensity: 1.9,
    emissive: new THREE.Color(0x121816),
    emissiveIntensity: 0.26,
  });

  const brushedHeadMat = new THREE.MeshStandardMaterial({
    color: 0xc8d0cb,
    bumpMap: textures.flashlightBarrelBump,
    bumpScale: 0.001,
    metalness: 0.84,
    roughness: 0.34,
    envMapIntensity: 1.85,
    emissive: new THREE.Color(0x161b18),
    emissiveIntensity: 0.22,
  });

  const bezelRimMat = new THREE.MeshStandardMaterial({
    color: 0xd2bc8e,
    metalness: 0.86,
    roughness: 0.26,
    envMapIntensity: 2.0,
    emissive: new THREE.Color(0xffd28a),
    emissiveIntensity: 0.48,
  });

  const gunmetalCapMat = new THREE.MeshStandardMaterial({
    color: 0x353b3a,
    metalness: 0.68,
    roughness: 0.56,
    envMapIntensity: 1.4,
    emissive: new THREE.Color(0x0a0d0c),
    emissiveIntensity: 0.2,
  });

  const matteBakeliteMat = new THREE.MeshStandardMaterial({
    color: 0x181b1a,
    metalness: 0.08,
    roughness: 0.86,
    envMapIntensity: 0.8,
  });

  const redSwitchMat = new THREE.MeshStandardMaterial({
    color: 0xa4281e,
    metalness: 0.12,
    roughness: 0.52,
    emissive: new THREE.Color(0x3a0c08),
    emissiveIntensity: 0.42,
  });

  const brassAccentMat = new THREE.MeshStandardMaterial({
    color: 0xdcb55c,
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 2.1,
  });

  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xf4f0e4,
    metalness: 0.95,
    roughness: 0.1,
    side: THREE.DoubleSide,
    emissive: new THREE.Color(0xffdd9c),
    emissiveIntensity: 1.15,
  });

  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    roughness: 0.12,
    metalness: 0.05,
    emissive: new THREE.Color(0xffefc4),
    emissiveIntensity: 3.4,
  });

  const glassLensMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e2,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    emissive: new THREE.Color(0xffe4ad),
    emissiveIntensity: 0.85,
  });

  const lensGlowMat = new THREE.MeshBasicMaterial({
    map: textures.flashlightCookieMap,
    color: 0xffe9be,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // 1. Screw-on knurled tailcap (LatheGeometry rotated to +Z)
  const tailProfile = [
    new THREE.Vector2(0.0, -0.115),
    new THREE.Vector2(0.0175, -0.115),
    new THREE.Vector2(0.0205, -0.11),
    new THREE.Vector2(0.0208, -0.092),
    new THREE.Vector2(0.0196, -0.088),
  ];
  const tailCapGeo = new THREE.LatheGeometry(tailProfile, 24);
  tailCapGeo.rotateX(Math.PI / 2);
  const tailCapMesh = new THREE.Mesh(tailCapGeo, gunmetalCapMat);
  group.add(tailCapMesh);

  // 2. Chrome rear hanging lanyard wire loop
  const lanyardRing = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0016, 8, 18), brushedHeadMat);
  lanyardRing.position.set(0, -0.007, -0.117);
  lanyardRing.rotation.x = Math.PI / 2.2;
  group.add(lanyardRing);

  // 3. Ribbed 1999 iron-shell cylindrical barrel (slender & authentic)
  const barrelGeo = new THREE.CylinderGeometry(0.0196, 0.0196, 0.138, 28, 1, false);
  barrelGeo.rotateX(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrelGeo, chromeBarrelMat);
  barrelMesh.position.set(0, 0, -0.019);
  group.add(barrelMesh);

  // 4. Four stamped grip reinforcement rings along the barrel
  [-0.082, -0.052, -0.022, 0.022].forEach((rz) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0201, 0.0014, 8, 24), gunmetalCapMat);
    ring.position.set(0, 0, rz);
    group.add(ring);
  });

  // 5. Matte dark bakelite grip collar separating barrel from stepped lamp head
  const collarGeo = new THREE.CylinderGeometry(0.0212, 0.0206, 0.022, 24);
  collarGeo.rotateX(Math.PI / 2);
  const collarMesh = new THREE.Mesh(collarGeo, matteBakeliteMat);
  collarMesh.position.set(0, 0, 0.042);
  group.add(collarMesh);

  // 6. Stamped thumb-switch housing saddle angled toward player's eye (top-left of right-hand grip)
  const switchMount = new THREE.Group();
  switchMount.rotation.z = 0.56;
  const switchSaddle = new THREE.Mesh(new THREE.BoxGeometry(0.0115, 0.005, 0.042), gunmetalCapMat);
  switchSaddle.position.set(0, 0.0208, 0.006);
  switchMount.add(switchSaddle);

  // 7. Animated sliding crimson-bakelite thumb switch + brass contact ribs
  const switchSlide = new THREE.Group();
  const sliderBody = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.0062, 0.0165), redSwitchMat);
  sliderBody.position.set(0, 0.0246, 0);
  const sliderRidge1 = new THREE.Mesh(new THREE.BoxGeometry(0.0088, 0.0018, 0.0022), brassAccentMat);
  sliderRidge1.position.set(0, 0.0281, -0.0032);
  const sliderRidge2 = new THREE.Mesh(new THREE.BoxGeometry(0.0088, 0.0018, 0.0022), brassAccentMat);
  sliderRidge2.position.set(0, 0.0281, 0.0032);
  switchSlide.add(sliderBody, sliderRidge1, sliderRidge2);
  switchSlide.position.set(0, 0, 0.012);
  switchMount.add(switchSlide);
  group.add(switchMount);

  // 8. Classic 1999 stepped conical flared lamp head (crisp chamfers, NOT bulbous)
  const headProfile = [
    new THREE.Vector2(0.0208, 0.053),
    new THREE.Vector2(0.0222, 0.058),
    new THREE.Vector2(0.0285, 0.082),
    new THREE.Vector2(0.0322, 0.096),
    new THREE.Vector2(0.0332, 0.098),
    new THREE.Vector2(0.0332, 0.114),
    new THREE.Vector2(0.0305, 0.116),
    new THREE.Vector2(0.0286, 0.111),
  ];
  const headGeo = new THREE.LatheGeometry(headProfile, 30);
  headGeo.rotateX(Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, brushedHeadMat);
  group.add(headMesh);

  // 9. Machined step collar + front knurled retaining bezel lip ring
  const headStepRing = new THREE.Mesh(new THREE.TorusGeometry(0.0328, 0.0015, 8, 28), gunmetalCapMat);
  headStepRing.position.set(0, 0, 0.097);
  const bezelLip = new THREE.Mesh(new THREE.TorusGeometry(0.0315, 0.0022, 10, 28), bezelRimMat);
  bezelLip.position.set(0, 0, 0.1145);
  group.add(headStepRing, bezelLip);

  // 10. Inner mirror parabolic reflector dish
  const reflectorProfile = [
    new THREE.Vector2(0.0065, 0.073),
    new THREE.Vector2(0.015, 0.081),
    new THREE.Vector2(0.0235, 0.095),
    new THREE.Vector2(0.0292, 0.111),
  ];
  const reflectorGeo = new THREE.LatheGeometry(reflectorProfile, 26);
  reflectorGeo.rotateX(Math.PI / 2);
  const reflectorMesh = new THREE.Mesh(reflectorGeo, reflectorMat);
  group.add(reflectorMesh);

  // 11. Glowing tungsten incandescent bulb, front glass lens & additive nozzle halo
  const bulbBase = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.01, 12), brassAccentMat);
  bulbBase.rotation.x = Math.PI / 2;
  bulbBase.position.set(0, 0, 0.075);
  const bulbGlass = new THREE.Mesh(new THREE.SphereGeometry(0.0082, 14, 12), bulbMat);
  bulbGlass.position.set(0, 0, 0.085);
  group.add(bulbBase, bulbGlass);

  const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.0295, 26), glassLensMat);
  frontLens.position.set(0, 0, 0.1128);
  group.add(frontLens);

  const lensGlowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.036, 24), lensGlowMat);
  lensGlowDisc.position.set(0, 0, 0.1165);
  lensGlowDisc.renderOrder = 6;
  group.add(lensGlowDisc);

  // Exact world-space beam emission anchor centered at the front glass lens
  const lensAnchor = new THREE.Object3D();
  lensAnchor.position.set(0, 0, 0.115);
  group.add(lensAnchor);

  // Never cast or receive shadows so the flashlight SpotLight at lensAnchor cannot self-shadow the bezel
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.userData.noShadowCast = true;
    }
  });

  // Merge static flashlight body parts & thumb slider ridges to minimize every-frame viewmodel draw calls
  mergeStaticSubtreeMeshes(switchSlide);
  mergeStaticSubtreeMeshes(group, {
    skipObjects: new Set<THREE.Object3D>([switchMount, lensAnchor, lensGlowDisc]),
  });

  const updateState = (
    intensityScale: number,
    beamColor: THREE.Color,
    isSwitchOn: boolean,
    dt: number
  ) => {
    const clamped = Math.max(0, Math.min(1.25, intensityScale));
    // Slide physical thumb switch forward when switched on, back when off
    const targetSwitchZ = isSwitchOn ? 0.0135 : -0.0015;
    switchSlide.position.z = THREE.MathUtils.damp(switchSlide.position.z, targetSwitchZ, 18, dt);

    bulbMat.emissive.copy(beamColor);
    bulbMat.emissiveIntensity = clamped > 0.005 ? 0.4 + clamped * 3.6 : 0;

    reflectorMat.emissive.copy(beamColor);
    reflectorMat.emissiveIntensity = clamped > 0.005 ? clamped * 1.25 : 0;

    glassLensMat.emissive.copy(beamColor);
    glassLensMat.emissiveIntensity = clamped > 0.005 ? clamped * 0.95 : 0;
    glassLensMat.opacity = 0.18 + clamped * 0.24;

    bezelRimMat.emissive.copy(beamColor);
    bezelRimMat.emissiveIntensity = 0.06 + clamped * 0.42;

    lensGlowMat.color.copy(beamColor);
    lensGlowMat.opacity = Math.min(0.72, clamped * 0.58);
    lensGlowDisc.visible = lensGlowMat.opacity > 0.008;
  };

  return { group, lensAnchor, switchSlide, updateState };
}

export interface StoryNotePickupRig {
  group: THREE.Group;
  glintMat: THREE.MeshBasicMaterial;
  paperMat: THREE.MeshStandardMaterial;
}

/**
 * Composite 4-part 1999 Lao Zhou handwritten ledger note sitting flush on the terrazzo floor:
 * - Slightly curled aged yellow paper sheet with dark red-ink horizontal text stripes
 * - Folded corner crease flap
 * - Weathered brass pencil/clip weighting down the paper
 * - Subtle warm amber floor discovery ring so players spot it in flashlight sweep
 */
export function createStoryNotePickupGroup(textures: CorridorTextureSet): StoryNotePickupRig {
  const group = new THREE.Group();

  // Soft grounded contact shadow
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.28, 18), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.013;
  group.add(shadow);

  // Subtle amber floor discovery ring
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xe6be63,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glintRing = new THREE.Mesh(new THREE.RingGeometry(0.21, 0.25, 24), glintMat);
  glintRing.rotation.x = -Math.PI / 2;
  glintRing.position.y = 0.017;
  group.add(glintRing);

  // Yellowed ledger paper sheet
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xe2d4a8,
    emissive: 0x3b2d12,
    emissiveIntensity: 0.45,
    roughness: 0.88,
    metalness: 0.04,
  });
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.008, 0.31), paperMat);
  sheet.position.set(0, 0.022, 0);
  sheet.rotation.y = 0.24;
  group.add(sheet);

  // Red-ink handwritten warning stripe & red seal corner on top of page
  const inkMat = new THREE.MeshStandardMaterial({
    color: 0x9e251e,
    emissive: 0x5c110d,
    emissiveIntensity: 0.5,
    roughness: 0.78,
    metalness: 0.04,
  });
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.16 - i * 0.02, 0.003, 0.014), inkMat);
    line.position.set(-0.01, 0.028, -0.07 + i * 0.055);
    line.rotation.y = 0.24;
    group.add(line);
  }

  // Vintage hexagonal wooden pencil resting diagonally on the note
  const pencilMat = new THREE.MeshStandardMaterial({
    color: 0xb8362a,
    roughness: 0.52,
    metalness: 0.12,
  });
  const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6), pencilMat);
  pencil.rotation.z = Math.PI / 2;
  pencil.rotation.y = -0.35;
  pencil.position.set(0.05, 0.033, 0.04);
  group.add(pencil);

  markNoShadowCast(group);
  mergeStaticSubtreeMeshes(group, { skipObjects: new Set<THREE.Object3D>([glintRing]) });

  return { group, glintMat, paperMat };
}


