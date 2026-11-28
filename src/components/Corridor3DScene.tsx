import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ambientAudio } from '../audio/ambientAudio';
import {
  createBatteryPickupGroup,
  createCorridorLampGroup,
  createDoor404Group,
  createMeterBoxGroup,
  createPaleGhostGroup,
  createRedShoesGroup,
} from '../scene/corridorModels';
import { createCorridorTextures } from '../scene/corridorTextures';
import {
  createBulletinBoardGroup,
  createClutterCratesGroup,
  createFoyerIronGateGroup,
  createMailboxBankGroup,
  createResidentDoorGroup,
  createStairwellAssemblyGroup,
  createVintageBicycleGroup,
  createWestVoidExtensionGroup,
} from '../scene/floorProps';
import {
  BATTERY_CONFIG,
  canCollectPickup,
  computeFlashlightOutput,
  findNearestPickup,
  INITIAL_BATTERY_PICKUPS,
} from '../utils/batteryEngine';
import {
  ALL_COLLIDERS,
  computeDynamicVoidFogDensity,
  computeRelativeMoveDelta,
  computeVoidProximity,
  detectFloorZone,
  findNearestMeterBox,
  FLOOR_HEIGHT,
  FLOOR_METER_BOXES,
  FLOOR_SLABS,
  FLOOR_WALLS,
  METER_INTERACT_RADIUS,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  resolveCircleWallCollision,
  VOID_FOG_CONFIG,
  WALL_THICKNESS,
  type FloorZoneId,
  type VoidFogConfig,
} from '../utils/floorLayout';
import {
  advanceStepCadence,
  FOOTSTEP_CADENCE_RAD,
  type FootstepVariant,
} from '../utils/footstepEngine';
import {
  createForcedAheadGhostState,
  createInitialGhostState,
  stepGhostBehavior,
  type GhostBehaviorMode,
  type GhostRuntimeState,
} from '../utils/ghostEngine';
import { evaluateHorrorEnvelope, type HorrorTriggerEvent } from '../utils/horrorTriggers';

export interface ActiveHorrorTriggerState {
  event: HorrorTriggerEvent;
  startedAt: number;
}

export interface GhostTelemetryPayload {
  mode: GhostBehaviorMode;
  gazeIntensity: number;
  distance: number;
  isStationary: boolean;
  encounterCount: number;
  justManifested: boolean;
  justFlickerStepped: boolean;
}

interface Corridor3DSceneProps {
  paused: boolean;
  flashlightOn: boolean;
  openMeterIds: readonly string[];
  checkedMeterIds: readonly string[];
  stompTimestamp: number;
  activeTrigger: ActiveHorrorTriggerState | null;
  heartbeatTension: number;
  lastHeartbeatAt: number;
  hallucinationCssFilter: string | null;
  batteryPercent: number;
  collectedPickupIds: readonly string[];
  voidFogConfig?: VoidFogConfig;
  forceGhostTick?: number;
  onNearbyPickupChange: (pickupId: string | null) => void;
  onHoveredPickupChange?: (pickupId: string | null) => void;
  onCollectPickup?: (pickupId: string) => void;
  onNearbyMeterChange: (meterId: string | null) => void;
  onZoneChange: (zone: FloorZoneId) => void;
  onVoidProximityChange?: (proximity: number) => void;
  onFootstep?: (variant: FootstepVariant) => void;
  onGhostTelemetry?: (payload: GhostTelemetryPayload) => void;
}

// Module-scope reusable scratch objects (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _targetLook = new THREE.Vector3();
const _flashTarget = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _amberColor = new THREE.Color(0xdc9a42);
const _westAmberColor = new THREE.Color(0xc98f42);
const _moonlightColor = new THREE.Color(0x5d93a8);
const _crimsonColor = new THREE.Color(0xd92018);
const _arcColor = new THREE.Color(0x9ce2ff);
const _checkedLedColor = new THREE.Color(0x4fd47a);
const _uncheckedLedColor = new THREE.Color(0xd9241b);
const _lampColorScratch = new THREE.Color();
const _flashNormalColor = new THREE.Color(0xffe6b6);
const _flashDyingColor = new THREE.Color(0xff8438);
const _flashColorScratch = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function scaleWallBoxUVs(geo: THREE.BoxGeometry, length: number, thickness: number): void {
  const uv = geo.attributes.uv;
  const repeatMain = Math.max(0.25, length / 2.2);
  const repeatCap = Math.max(0.1, thickness / 2.2);
  for (let i = 0; i < 8; i++) {
    uv.setX(i, uv.getX(i) * repeatCap);
  }
  for (let i = 16; i < 24; i++) {
    uv.setX(i, uv.getX(i) * repeatMain);
  }
  uv.needsUpdate = true;
}

function scaleFloorPlaneUVs(geo: THREE.PlaneGeometry, width: number, depth: number): void {
  const uv = geo.attributes.uv;
  const rx = Math.max(0.5, width / 1.45);
  const ry = Math.max(0.5, depth / 1.45);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  }
  uv.needsUpdate = true;
}

/**
 * Full-bleed Three.js expanded 1999 1F residential floor:
 * 26m elongated main spine + 4 staggered multi-corner branches (SW 101-102, East 103 Stairwell,
 * NW 104-105 Laundry Turn, NE 106-107 Water-Meter Turn), darker pitch-black void fog,
 * 4 meter checkpoints, 10 batteries, and a procedural East Asian Onryo 3D female ghost.
 */
export const Corridor3DScene: React.FC<Corridor3DSceneProps> = ({
  paused,
  flashlightOn,
  openMeterIds,
  checkedMeterIds,
  stompTimestamp,
  activeTrigger,
  heartbeatTension,
  lastHeartbeatAt,
  hallucinationCssFilter,
  batteryPercent,
  collectedPickupIds,
  voidFogConfig = VOID_FOG_CONFIG,
  forceGhostTick = 0,
  onNearbyPickupChange,
  onHoveredPickupChange,
  onCollectPickup,
  onNearbyMeterChange,
  onZoneChange,
  onVoidProximityChange,
  onFootstep,
  onGhostTelemetry,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    paused,
    flashlightOn,
    openMeterSet: new Set(openMeterIds),
    checkedMeterSet: new Set(checkedMeterIds),
    stompTimestamp,
    activeTrigger,
    heartbeatTension,
    lastHeartbeatAt,
    batteryPercent,
    collectedSet: new Set(collectedPickupIds),
    voidFogConfig,
    forceGhostTick,
    onNearbyPickupChange,
    onHoveredPickupChange,
    onCollectPickup,
    onNearbyMeterChange,
    onZoneChange,
    onVoidProximityChange,
    onFootstep,
    onGhostTelemetry,
  });

  useEffect(() => {
    propsRef.current = {
      paused,
      flashlightOn,
      openMeterSet: new Set(openMeterIds),
      checkedMeterSet: new Set(checkedMeterIds),
      stompTimestamp,
      activeTrigger,
      heartbeatTension,
      lastHeartbeatAt,
      batteryPercent,
      collectedSet: new Set(collectedPickupIds),
      voidFogConfig,
      forceGhostTick,
      onNearbyPickupChange,
      onHoveredPickupChange,
      onCollectPickup,
      onNearbyMeterChange,
      onZoneChange,
      onVoidProximityChange,
      onFootstep,
      onGhostTelemetry,
    };
  }, [
    paused,
    flashlightOn,
    openMeterIds,
    checkedMeterIds,
    stompTimestamp,
    activeTrigger,
    heartbeatTension,
    lastHeartbeatAt,
    batteryPercent,
    collectedPickupIds,
    voidFogConfig,
    forceGhostTick,
    onNearbyPickupChange,
    onHoveredPickupChange,
    onCollectPickup,
    onNearbyMeterChange,
    onZoneChange,
    onVoidProximityChange,
    onFootstep,
    onGhostTelemetry,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Scene, Pitch-Black Endless-Void FogExp2 & Darker Nocturnal Reflections
    const initialFog = propsRef.current.voidFogConfig;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialFog.colorHex);
    scene.fog = new THREE.FogExp2(initialFog.colorHex, initialFog.baseDensity);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.09;
    pmremGenerator.dispose();

    const baseFov = 60;
    const camera = new THREE.PerspectiveCamera(
      baseFov,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      46
    );
    camera.position.set(PLAYER_SPAWN.x, 1.56, PLAYER_SPAWN.z);

    const textures = createCorridorTextures(renderer.capabilities.getMaxAnisotropy());

    // ================= EXPANDED 26M MULTI-CORNER ARCHITECTURE =================
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xd0d4cc,
      map: textures.terrazzoMap,
      bumpMap: textures.terrazzoBump,
      bumpScale: 0.015,
      roughness: 0.76,
      metalness: 0.08,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x222620,
      roughness: 0.94,
      metalness: 0.04,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xd8dcd2,
      map: textures.wallMap,
      bumpMap: textures.wallBump,
      bumpScale: 0.02,
      roughness: 0.82,
      metalness: 0.06,
    });

    for (const slab of FLOOR_SLABS) {
      const fGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
      scaleFloorPlaneUVs(fGeo, slab.width, slab.depth);
      const floorMesh = new THREE.Mesh(fGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(slab.centerX, 0, slab.centerZ);
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);

      const cMesh = new THREE.Mesh(new THREE.PlaneGeometry(slab.width, slab.depth), ceilMat);
      cMesh.rotation.x = Math.PI / 2;
      cMesh.position.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
      scene.add(cMesh);
    }

    for (const seg of FLOOR_WALLS) {
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      const thick = seg.thickness ?? WALL_THICKNESS;
      const wGeo = new THREE.BoxGeometry(len + thick, FLOOR_HEIGHT, thick);
      scaleWallBoxUVs(wGeo, len + thick, thick);
      const wallMesh = new THREE.Mesh(wGeo, wallMat);
      wallMesh.position.set((seg.x1 + seg.x2) / 2, FLOOR_HEIGHT / 2, (seg.z1 + seg.z2) / 2);
      wallMesh.rotation.y = -Math.atan2(dz, dx);
      wallMesh.receiveShadow = true;
      scene.add(wallMesh);
    }

    // Concrete transverse ceiling beams across the elongated spine & all four staggered wings
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1d211b, roughness: 0.92 });
    const addBeam = (x: number, z: number, width: number, depth: number) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, depth), beamMat);
      beam.position.set(x, FLOOR_HEIGHT - 0.11, z);
      scene.add(beam);
    };
    // Foyer & Elongated Main Spine beams
    [4.4, 2.2, -0.9, -4.5, -8.5, -12.2, -15.6, -18.2].forEach((bz) => {
      addBeam(0, bz, bz >= 2.2 ? 5.4 : 4.6, 0.28);
    });
    // SW Wing + North L-Turn beams
    addBeam(-4.2, -1.0, 0.26, 3.6);
    addBeam(-6.6, -1.0, 0.26, 3.6);
    addBeam(-8.0, -3.2, 3.0, 0.26);
    // East Stairwell Wing beams
    addBeam(4.2, -1.0, 0.26, 3.8);
    addBeam(6.2, -1.0, 0.28, 3.8);
    // NW Wing + North L-Turn beams
    addBeam(-4.6, -10.5, 0.26, 3.4);
    addBeam(-7.0, -10.5, 0.26, 3.4);
    addBeam(-8.4, -13.0, 3.2, 0.26);
    // NE Wing + South L-Turn beams
    addBeam(4.6, -13.9, 0.26, 3.4);
    addBeam(7.0, -13.9, 0.26, 3.4);
    addBeam(8.4, -11.4, 3.2, 0.26);

    // ================= COMPOSITE 1999 RESIDENTIAL HERO PROPS =================
    // 1. Door 404 + Red Shoes at far north end of elongated main corridor (z = -19.28)
    const door404 = createDoor404Group(textures);
    door404.group.position.set(0, 0, -19.28);
    scene.add(door404.group);

    const redShoes = createRedShoesGroup(textures);
    redShoes.baseZ = -18.42;
    redShoes.group.position.set(-0.26, 0, redShoes.baseZ);
    scene.add(redShoes.group);

    // 2. Seven multi-unit residential iron security doors across all 4 staggered branches
    const doorPlacements: { unit: '101' | '102' | '103' | '104' | '105' | '106' | '107'; x: number; z: number; rotY: number }[] = [
      { unit: '101', x: -4.4, z: -2.7, rotY: 0 },
      { unit: '102', x: -8.0, z: -5.9, rotY: 0 },
      { unit: '103', x: 4.2, z: -2.8, rotY: 0 },
      { unit: '104', x: -4.6, z: -12.1, rotY: 0 },
      { unit: '105', x: -8.4, z: -16.1, rotY: 0 },
      { unit: '106', x: 8.4, z: -8.5, rotY: Math.PI },
      { unit: '107', x: 5.0, z: -15.5, rotY: 0 },
    ];
    for (const dp of doorPlacements) {
      const doorMesh = createResidentDoorGroup(dp.unit, textures);
      doorMesh.position.set(dp.x, 0, dp.z);
      doorMesh.rotation.y = dp.rotY;
      scene.add(doorMesh);
    }

    // 3. South Foyer details: green mailbox bank, bulletin board, locked iron gate
    const mailboxBank = createMailboxBankGroup(textures);
    mailboxBank.position.set(-2.6, 0, 3.45);
    mailboxBank.rotation.y = Math.PI / 2;
    scene.add(mailboxBank);

    const bulletinBoard = createBulletinBoardGroup(textures);
    bulletinBoard.position.set(2.58, 1.56, 3.45);
    bulletinBoard.rotation.y = -Math.PI / 2;
    scene.add(bulletinBoard);

    const foyerGate = createFoyerIronGateGroup();
    foyerGate.position.set(0, 0, 6.48);
    scene.add(foyerGate);

    // 4. Hallway clutter piles matched 1:1 with OBSTACLE_COLLIDERS across all wings
    const swCrates = createClutterCratesGroup(textures, false);
    swCrates.position.set(-5.5, 0, 0.34);
    scene.add(swCrates);

    const swBike = createVintageBicycleGroup(textures);
    swBike.position.set(-8.0, 0, 0.44);
    scene.add(swBike);

    const eastBoxes = createClutterCratesGroup(textures, true);
    eastBoxes.position.set(7.6, 0, 0.5);
    scene.add(eastBoxes);

    const nwCrates = createClutterCratesGroup(textures, false);
    nwCrates.position.set(-5.7, 0, -9.24);
    scene.add(nwCrates);

    const neBike = createVintageBicycleGroup(textures);
    neBike.position.set(4.2, 0, -15.22);
    neBike.rotation.y = Math.PI;
    scene.add(neBike);

    const neCrates = createClutterCratesGroup(textures, true);
    neCrates.position.set(9.35, 0, -9.05);
    scene.add(neCrates);

    // 5. Four Seamless Endless Darkness Void Extensions (zero dead-end clipping)
    const stairwell = createStairwellAssemblyGroup(textures);
    stairwell.position.set(7.7, 0, -2.0);
    scene.add(stairwell);

    const swVoidExt = createWestVoidExtensionGroup(textures, 3.6);
    swVoidExt.position.set(-9.5, 0, -1.0);
    scene.add(swVoidExt);

    const nwVoidExt = createWestVoidExtensionGroup(textures, 3.4);
    nwVoidExt.position.set(-10.0, 0, -10.5);
    scene.add(nwVoidExt);

    const neVoidExt = createWestVoidExtensionGroup(textures, 3.4);
    neVoidExt.position.set(10.0, 0, -13.9);
    neVoidExt.rotation.y = Math.PI;
    scene.add(neVoidExt);

    // 6. Four Distributed 1999 Electric Meter Boxes
    const meterRigs = FLOOR_METER_BOXES.map((spec) => {
      const rig = createMeterBoxGroup(textures);
      rig.group.position.set(spec.x, spec.y, spec.z);
      rig.group.rotation.y = spec.rotY;
      scene.add(rig.group);
      return { spec, rig, doorAngle: 0 };
    });

    // 7. Ten Overhead Corridor Lamps (visual bulbs along entire 26m floor)
    const lampSpecs = [
      { id: 'foyer', x: 0, z: 4.4 },
      { id: 'mainSouth', x: 0, z: -0.6 },
      { id: 'mainMid', x: 0, z: -6.4 },
      { id: 'mainMidNorth', x: 0, z: -12.6 },
      { id: 'mainNorth', x: 0, z: -17.6 },
      { id: 'swWing', x: -6.2, z: -1.0 },
      { id: 'eastStair', x: 7.4, z: -1.4 },
      { id: 'nwWing', x: -6.4, z: -10.5 },
      { id: 'neWing', x: 6.4, z: -13.9 },
      { id: 'neTurn', x: 8.4, z: -10.4 },
    ];
    const lamps = lampSpecs.map((spec) => {
      const rig = createCorridorLampGroup();
      rig.group.position.set(spec.x, FLOOR_HEIGHT, spec.z);
      rig.bulbMat.emissiveIntensity = 1.65;
      scene.add(rig.group);
      return { ...spec, rig };
    });

    // 8. Composite 14-Part East Asian Onryo 3D Pale-Shroud Wet-Hair Female Ghost
    const paleGhost = createPaleGhostGroup(textures);
    scene.add(paleGhost.group);

    // 9. Ten Reachable & Raycast-Interactable 1999 Vintage D-Cell Battery Pickups
    const batteryPickups = INITIAL_BATTERY_PICKUPS.map((spec) => {
      const rig = createBatteryPickupGroup(textures, spec.id);
      rig.group.position.set(spec.x, 0, spec.z);
      scene.add(rig.group);
      return { spec, rig, hoverScale: 1 };
    });
    const batteryHitboxes = batteryPickups.map((item) => item.rig.hitboxMesh);

    // ================= INSTANCED FLOATING DUST MOTES (96 particles across all 6 zones) =================
    const dustCount = 96;
    const dustGeo = new THREE.BoxGeometry(0.009, 0.009, 0.009);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xd0c8a8,
      transparent: true,
      opacity: 0.34,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    dustMesh.frustumCulled = false;
    const dustSeeds = Array.from({ length: dustCount }, (_, i) => {
      const zoneIdx = i % 6;
      const t1 = ((i * 37) % 100) / 100;
      const t2 = ((i * 71) % 100) / 100;
      let x = 0;
      let z = 0;
      if (zoneIdx === 0) {
        x = (t1 - 0.5) * 4.6;
        z = 2.4 + t2 * 3.8;
      } else if (zoneIdx === 1) {
        x = (t1 - 0.5) * 3.8;
        z = -18.5 + t2 * 20.0;
      } else if (zoneIdx === 2) {
        x = -9.0 + t1 * 6.4;
        z = -5.4 + t2 * 5.8;
      } else if (zoneIdx === 3) {
        x = 2.6 + t1 * 6.2;
        z = -3.4 + t2 * 3.8;
      } else if (zoneIdx === 4) {
        x = -9.4 + t1 * 6.6;
        z = -15.6 + t2 * 6.4;
      } else {
        x = 2.8 + t1 * 6.6;
        z = -15.2 + t2 * 6.4;
      }
      return {
        x,
        y: 0.35 + (((i * 53) % 100) / 100) * 2.45,
        z,
        phase: i * 0.65,
        speed: 0.14 + (i % 5) * 0.05,
      };
    });
    scene.add(dustMesh);

    // ================= DARKER NOCTURNAL HORROR LIGHTING RIG (<= 5 PointLights) =================
    const hemiLight = new THREE.HemisphereLight(0x283e36, 0x050706, 0.09);
    scene.add(hemiLight);

    const dirKey = new THREE.DirectionalLight(0xc29862, 0.07);
    dirKey.position.set(1.8, 4.8, 3.0);
    dirKey.target.position.set(-0.5, 0.8, -6.2);
    scene.add(dirKey, dirKey.target);
    if (!isSoftwareGl) {
      dirKey.castShadow = true;
      dirKey.shadow.mapSize.set(1024, 1024);
      dirKey.shadow.camera.left = -10;
      dirKey.shadow.camera.right = 10;
      dirKey.shadow.camera.top = 10;
      dirKey.shadow.camera.bottom = -10;
      dirKey.shadow.camera.near = 0.5;
      dirKey.shadow.camera.far = 22;
      dirKey.shadow.bias = -0.0005;
      dirKey.shadow.normalBias = 0.02;
    }

    // 4 dim zone PointLights (1 follows player's deep north sector) + 1 arc light = 5 total
    const foyerLight = new THREE.PointLight(0xdc9a42, 1.85, 8.8, 1.9);
    foyerLight.position.set(0, FLOOR_HEIGHT - 0.52, 3.85);
    scene.add(foyerLight);

    const activeSpineLight = new THREE.PointLight(0xdc9a42, 1.85, 9.5, 1.9);
    activeSpineLight.position.set(0, FLOOR_HEIGHT - 0.52, -6.4);
    scene.add(activeSpineLight);

    const branchLight = new THREE.PointLight(0xc98f42, 1.65, 9.2, 1.9);
    branchLight.position.set(-6.2, FLOOR_HEIGHT - 0.52, -1.0);
    scene.add(branchLight);

    const eastStairLight = new THREE.PointLight(0x5d93a8, 1.9, 9.6, 1.85);
    eastStairLight.position.set(7.4, FLOOR_HEIGHT - 0.65, -1.7);
    scene.add(eastStairLight);

    const arcLight = new THREE.PointLight(0x88d8ff, 0, 6.2, 1.9);
    arcLight.position.set(FLOOR_METER_BOXES[0].x + 0.35, 1.54, FLOOR_METER_BOXES[0].z);
    scene.add(arcLight);

    // Focused high-contrast handheld iron-shell flashlight SpotLight
    const flashlight = new THREE.SpotLight(0xffe9be, 22.0, 22.0, Math.PI / 4.8, 0.58, 1.38);
    flashlight.position.copy(camera.position);
    flashlight.target.position.set(0, 1.4, -2.5);
    scene.add(flashlight, flashlight.target);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ================= FREE-LOOK INPUT, WALL-SLIDING & GHOST STATE =================
    const keys = new Set<string>();
    let spawnX: number = PLAYER_SPAWN.x;
    let spawnZ: number = PLAYER_SPAWN.z;
    let spawnYaw: number = PLAYER_SPAWN.yaw;
    let forceGhostOnStart = false;
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const posParam = urlParams.get('pos');
      if (posParam) {
        const parts = posParam.split(',').map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          const safe = resolveCircleWallCollision(parts[0], parts[1], 0, 0, PLAYER_RADIUS, ALL_COLLIDERS);
          spawnX = safe.x;
          spawnZ = safe.z;
          if (parts.length >= 3 && Number.isFinite(parts[2])) {
            spawnYaw = parts[2];
          }
        }
      }
      if (urlParams.get('ghost') === '1') {
        forceGhostOnStart = true;
      }
    }

    const camState = {
      x: spawnX,
      z: spawnZ,
      yaw: spawnYaw,
      targetYaw: spawnYaw,
      pitch: PLAYER_SPAWN.pitch as number,
      targetPitch: PLAYER_SPAWN.pitch as number,
      walkPhase: 0,
      stepPhase: FOOTSTEP_CADENCE_RAD * 0.65,
    };

    let ghostState: GhostRuntimeState = forceGhostOnStart
      ? createForcedAheadGhostState(camState.x, camState.z, camState.yaw)
      : createInitialGhostState(6.2);
    let lastForceGhostTick = propsRef.current.forceGhostTick;
    let lastGhostTelemetryPush = 0;

    let isDragging = false;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastDragX = 0;
    let lastDragY = 0;
    let lastRaycastMs = 0;
    let hoveredBatteryId: string | null = null;
    let lastFootstepVariant: FootstepVariant | null = null;
    let lastReportedPickupId: string | null = null;
    let lastReportedMeterId: string | null = null;
    let lastReportedZone: FloorZoneId = detectFloorZone(camState.x, camState.z);
    let lastReportedVoidProx = -1;
    let lastTelemetryPush = 0;

    const raycastBatteryAt = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.near = 0.08;
      _raycaster.far = BATTERY_CONFIG.raycastInteractDistance + 0.6;
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(batteryHitboxes, false);
      for (let i = 0; i < hits.length; i++) {
        const hitId = String(hits[i].object.userData.batteryPickupId ?? '');
        if (!hitId) continue;
        const valid = canCollectPickup(
          hitId,
          camState.x,
          camState.z,
          INITIAL_BATTERY_PICKUPS,
          propsRef.current.collectedSet,
          BATTERY_CONFIG.raycastInteractDistance
        );
        if (valid) return valid.id;
      }
      return null;
    };

    const setHoveredBattery = (nextId: string | null) => {
      if (nextId === hoveredBatteryId) return;
      hoveredBatteryId = nextId;
      propsRef.current.onHoveredPickupChange?.(nextId);
      if (!isDragging) {
        renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';
      }
    };

    propsRef.current.onZoneChange(lastReportedZone);
    document.body.dataset.playerX = camState.x.toFixed(2);
    document.body.dataset.playerZ = camState.z.toFixed(2);
    document.body.dataset.playerYaw = camState.yaw.toFixed(2);
    document.body.dataset.ghostMode = ghostState.mode;
    document.body.dataset.ghostGaze = '0.00';

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.paused || e.button !== 0) return;
      isDragging = true;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.paused) return;
      if (document.pointerLockElement === renderer.domElement) {
        camState.targetYaw -= e.movementX * 0.0026;
        camState.targetPitch = THREE.MathUtils.clamp(
          camState.targetPitch - e.movementY * 0.0022,
          -0.38,
          0.34
        );
        return;
      }
      if (isDragging) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        camState.targetYaw -= dx * 0.0046;
        camState.targetPitch = THREE.MathUtils.clamp(
          camState.targetPitch - dy * 0.0036,
          -0.38,
          0.34
        );
        return;
      }

      const nowMs = performance.now();
      if (nowMs - lastRaycastMs >= 50) {
        lastRaycastMs = nowMs;
        setHoveredBattery(raycastBatteryAt(e.clientX, e.clientY));
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      const moveDistSq =
        (e.clientX - pointerDownX) * (e.clientX - pointerDownX) +
        (e.clientY - pointerDownY) * (e.clientY - pointerDownY);
      if (moveDistSq < 36 && !propsRef.current.paused) {
        const clickedId = raycastBatteryAt(e.clientX, e.clientY);
        if (clickedId) {
          propsRef.current.onCollectPickup?.(clickedId);
          setHoveredBattery(null);
        }
      }
      renderer.domElement.style.cursor = hoveredBatteryId ? 'pointer' : 'grab';
    };
    const onDoubleClick = () => {
      if (propsRef.current.paused) return;
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      } else {
        renderer.domElement.requestPointerLock?.();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
        e.preventDefault();
      }
      keys.add(key);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    const clearInputs = () => {
      keys.clear();
      isDragging = false;
      renderer.domElement.style.cursor = 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // ================= RENDER LOOP (GPU rAF / Software-WebGL afterDraw) =================
    let disposed = false;
    let frameId = 0;
    let lastNow = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastNow) / 1000;
      const dt = Math.min(Math.max(rawDt, 0.001), isSoftwareGl ? 0.18 : 0.05);
      lastNow = now;

      const {
        paused: isPaused,
        flashlightOn: isFlashOn,
        openMeterSet,
        checkedMeterSet,
        stompTimestamp: stompTs,
        activeTrigger: triggerState,
        heartbeatTension: hbTension,
        lastHeartbeatAt: hbLastAt,
        batteryPercent: chargePercent,
        collectedSet,
        voidFogConfig: fogConfig,
        forceGhostTick: currForceGhostTick,
        onNearbyPickupChange: reportNearbyPickup,
        onNearbyMeterChange: reportNearbyMeter,
        onZoneChange: reportZone,
        onVoidProximityChange: reportVoidProximity,
        onFootstep: reportFootstep,
        onGhostTelemetry: reportGhostTelemetry,
      } = propsRef.current;

      if (!isPaused) {
        elapsed += dt;

        // 1. Free-look keyboard turning
        const turnInput =
          (keys.has('arrowleft') || keys.has('q') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
        if (turnInput !== 0) {
          camState.targetYaw += turnInput * 2.05 * dt;
        }
        const lookAlpha = 1 - Math.exp(-14 * dt);
        camState.yaw = THREE.MathUtils.lerp(camState.yaw, camState.targetYaw, lookAlpha);
        camState.pitch = THREE.MathUtils.lerp(camState.pitch, camState.targetPitch, lookAlpha);

        // 2. Relative-to-yaw WASD movement + 2D Circle-vs-AABB wall sliding collision
        const forwardInput =
          (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
          (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
        const strafeInput = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
        const moveSpeed = 2.55;
        let isStationary = true;
        if (forwardInput !== 0 || strafeInput !== 0) {
          const { dx, dz } = computeRelativeMoveDelta(
            forwardInput,
            strafeInput,
            camState.yaw,
            moveSpeed,
            dt
          );
          const prevX = camState.x;
          const prevZ = camState.z;
          const resolved = resolveCircleWallCollision(
            camState.x,
            camState.z,
            dx,
            dz,
            PLAYER_RADIUS,
            ALL_COLLIDERS
          );
          camState.x = resolved.x;
          camState.z = resolved.z;

          const movedDist = Math.hypot(camState.x - prevX, camState.z - prevZ);
          if (movedDist > 0.0005) {
            isStationary = false;
            const deltaWalk = movedDist * 3.4;
            camState.walkPhase += deltaWalk;
            const cadence = advanceStepCadence(camState.stepPhase, deltaWalk);
            camState.stepPhase = cadence.nextPhase;
            if (cadence.didStep) {
              lastFootstepVariant = ambientAudio.playRandomizedFootstep(
                lastFootstepVariant,
                lastReportedZone
              );
              reportFootstep?.(lastFootstepVariant);
            }
          }
        }

        // Zone detection & coordinate telemetry
        const currentZone = detectFloorZone(camState.x, camState.z);
        if (currentZone !== lastReportedZone) {
          lastReportedZone = currentZone;
          reportZone(currentZone);
        }

        // 3. Evaluate active sudden horror trigger envelope
        let triggerIntensity = 0;
        let triggerTrauma = 0;
        let triggerStrobe = 0;
        const triggerId = triggerState?.event.id ?? null;

        if (triggerState) {
          const progress = (Date.now() - triggerState.startedAt) / triggerState.event.durationMs;
          const env = evaluateHorrorEnvelope(progress, triggerState.event.peakTrauma);
          triggerIntensity = env.intensity;
          triggerTrauma = env.trauma;
          triggerStrobe = env.strobe;
        }

        // 4. Advance 3D Pale-Shroud Female Ghost AI (corner-peek / flicker-approach / direct gaze)
        if (currForceGhostTick !== lastForceGhostTick) {
          lastForceGhostTick = currForceGhostTick;
          ghostState = createForcedAheadGhostState(camState.x, camState.z, camState.yaw);
        }
        const ghostStep = stepGhostBehavior(ghostState, {
          playerX: camState.x,
          playerZ: camState.z,
          playerYaw: camState.yaw,
          playerPitch: camState.pitch,
          flashlightOn: isFlashOn,
          batteryPercent: chargePercent,
          corridorElapsedSec: elapsed,
          dt,
        });
        ghostState = ghostStep.state;

        const ghostVisible = ghostState.mode !== 'hidden' && ghostState.opacity > 0.03;
        paleGhost.group.visible = ghostVisible;
        if (ghostVisible) {
          paleGhost.group.position.set(ghostState.x, 0, ghostState.z);
          paleGhost.group.rotation.y = ghostState.yaw;
          paleGhost.setOpacity(ghostState.opacity);
          paleGhost.animate(elapsed, ghostState.peekAmount, ghostState.leanSign, ghostStep.gazeIntensity);
        }

        if (
          ghostStep.justManifested ||
          ghostStep.justFlickerStepped ||
          now - lastGhostTelemetryPush >= 120
        ) {
          lastGhostTelemetryPush = now;
          document.body.dataset.ghostMode = ghostState.mode;
          document.body.dataset.ghostGaze = ghostStep.gazeIntensity.toFixed(2);
          document.body.dataset.ghostDist = Number.isFinite(ghostStep.distanceToPlayer)
            ? ghostStep.distanceToPlayer.toFixed(2)
            : '99';
          reportGhostTelemetry?.({
            mode: ghostState.mode,
            gazeIntensity: ghostStep.gazeIntensity,
            distance: ghostStep.distanceToPlayer,
            isStationary,
            encounterCount: ghostState.encounterCount,
            justManifested: ghostStep.justManifested,
            justFlickerStepped: ghostStep.justFlickerStepped,
          });
        }

        if (now - lastTelemetryPush > 180) {
          lastTelemetryPush = now;
          document.body.dataset.playerX = camState.x.toFixed(2);
          document.body.dataset.playerZ = camState.z.toFixed(2);
          document.body.dataset.playerYaw = camState.yaw.toFixed(2);
        }

        // 5. Apply free-look camera pose + walk bob + horror/gaze tremor & FOV compression
        const gazeShake = prefersReducedMotion ? 0 : ghostStep.gazeIntensity * 0.012;
        const shakeAmp = prefersReducedMotion ? 0 : triggerTrauma * triggerTrauma;
        const shakeYaw = shakeAmp * Math.sin(elapsed * 54) * 0.065 + Math.sin(elapsed * 47) * gazeShake;
        const shakePitch = shakeAmp * Math.cos(elapsed * 61) * 0.048 + Math.cos(elapsed * 53) * gazeShake;
        const shakeRoll = shakeAmp * Math.sin(elapsed * 43) * 0.055;
        const bobY = prefersReducedMotion ? 0 : Math.sin(camState.walkPhase) * 0.024;

        const effYaw = camState.yaw + shakeYaw;
        const effPitch = camState.pitch + shakePitch;
        const cosPitch = Math.cos(effPitch);
        const dirX = -Math.sin(effYaw) * cosPitch;
        const dirY = Math.sin(effPitch);
        const dirZ = -Math.cos(effYaw) * cosPitch;

        camera.position.set(camState.x, 1.56 + bobY, camState.z);
        _targetLook.set(camState.x + dirX * 5.0, 1.56 + dirY * 5.0, camState.z + dirZ * 5.0);
        camera.lookAt(_targetLook);
        camera.rotation.z += shakeRoll;

        const dtSinceBeat = hbLastAt > 0 ? Math.max(0, (Date.now() - hbLastAt) / 1000) : 99;
        const beatPulse = dtSinceBeat < 0.45 ? Math.exp(-dtSinceBeat * 11) : 0;

        const dreadFovNarrow = prefersReducedMotion
          ? 0
          : -hbTension * 4.2 - beatPulse * hbTension * 1.4 - ghostStep.gazeIntensity * 3.0;
        const targetFov =
          baseFov +
          dreadFovNarrow +
          (triggerState && !prefersReducedMotion ? triggerIntensity * triggerState.event.fovKick : 0);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
          camera.updateProjectionMatrix();
        }

        const voidProximity = computeVoidProximity(camState.x, camState.z, fogConfig.fadeRangeMeters);
        if (Math.abs(voidProximity - lastReportedVoidProx) >= 0.04) {
          lastReportedVoidProx = voidProximity;
          reportVoidProximity?.(voidProximity);
        }

        if (scene.fog instanceof THREE.FogExp2) {
          const targetFogDensity = computeDynamicVoidFogDensity(
            fogConfig,
            voidProximity,
            hbTension,
            beatPulse
          );
          scene.fog.density = THREE.MathUtils.lerp(
            scene.fog.density,
            targetFogDensity,
            1 - Math.exp(-6 * dt)
          );
          if (now - lastTelemetryPush < 50) {
            document.body.dataset.voidProximity = voidProximity.toFixed(2);
            document.body.dataset.fogDensity = scene.fog.density.toFixed(3);
          }
        }

        // 6. Hand-held flashlight tracking + low-battery sputter + ghost flicker dip
        const rightX = Math.cos(effYaw);
        const rightZ = -Math.sin(effYaw);
        flashlight.position.set(
          camState.x + rightX * 0.16 + dirX * 0.08,
          1.42 + bobY * 0.6,
          camState.z + rightZ * 0.16 + dirZ * 0.08
        );
        _flashTarget.lerp(_targetLook, 1 - Math.exp(-14 * dt));
        flashlight.target.position.copy(_flashTarget);
        const ghostFlashFlicker =
          ghostStep.justFlickerStepped || (ghostStep.gazeIntensity > 0.65 && Math.sin(elapsed * 41) > 0.88)
            ? 0.62
            : 1;
        const flashFlicker =
          ((triggerId === 'opera_whisper_flicker' || triggerId === 'door_404_hands') && triggerStrobe > 0.35
            ? 0.36
            : 1) * ghostFlashFlicker;
        const flashOutput = computeFlashlightOutput(chargePercent, isFlashOn, elapsed);
        const voidLightFalloff = 1 - voidProximity * 0.22;
        flashlight.intensity = flashOutput.effectiveOn
          ? 22.0 * flashOutput.intensityMultiplier * flashFlicker * voidLightFalloff
          : 0;
        _flashColorScratch
          .copy(_flashNormalColor)
          .lerp(_flashDyingColor, flashOutput.warmthShift);
        flashlight.color.copy(_flashColorScratch);
        flashlight.distance = flashOutput.effectiveOn
          ? 22.0 * flashOutput.rangeMultiplier * (1 - voidProximity * 0.2)
          : 0.1;
        flashlight.angle = 0.60 * (prefersReducedMotion ? 1 : flashOutput.coneMultiplier);
        flashlight.penumbra = 0.58 + (prefersReducedMotion ? 0 : flashOutput.flickerDip * 0.22);

        // 7. Battery pickups visibility, hover/nearby damped highlight & proximity check
        for (let b = 0; b < batteryPickups.length; b++) {
          const item = batteryPickups[b];
          const isCollected = collectedSet.has(item.spec.id);
          item.rig.group.visible = !isCollected;
          item.rig.hitboxMesh.visible = !isCollected;
          if (!isCollected) {
            const isHighlighted =
              hoveredBatteryId === item.spec.id || lastReportedPickupId === item.spec.id;
            const targetRingScale = isHighlighted ? 1.24 : 1.0;
            item.hoverScale = THREE.MathUtils.damp(item.hoverScale, targetRingScale, 10, dt);
            item.rig.glintRing.scale.setScalar(item.hoverScale);
            item.rig.glintMat.opacity = isHighlighted
              ? 0.72 + Math.sin(elapsed * 5.2 + b) * 0.14
              : 0.28 + Math.sin(elapsed * 3.2 + b * 1.4) * 0.14;
            item.rig.brassMat.emissiveIntensity = isHighlighted ? 2.1 : 0.78;
          }
        }
        if (hoveredBatteryId && collectedSet.has(hoveredBatteryId)) {
          setHoveredBattery(null);
        }
        const nearestBat = findNearestPickup(
          camState.x,
          camState.z,
          INITIAL_BATTERY_PICKUPS,
          collectedSet,
          BATTERY_CONFIG.pickupRadius
        );
        const nearestBatId = nearestBat ? nearestBat.pickup.id : null;
        if (nearestBatId !== lastReportedPickupId) {
          lastReportedPickupId = nearestBatId;
          reportNearbyPickup(nearestBatId);
        }

        // 8. Four Electric Meter Boxes: proximity check, hinged doors, spinning discs & nearest arc flash
        const nearestMeter = findNearestMeterBox(
          camState.x,
          camState.z,
          FLOOR_METER_BOXES,
          METER_INTERACT_RADIUS
        );
        const nearestMeterId = nearestMeter ? nearestMeter.meter.id : null;
        if (nearestMeterId !== lastReportedMeterId) {
          lastReportedMeterId = nearestMeterId;
          reportNearbyMeter(nearestMeterId);
        }

        let closestMeterIdx = 0;
        let closestMeterDist = Infinity;
        for (let m = 0; m < meterRigs.length; m++) {
          const sp = meterRigs[m].spec;
          const d = Math.hypot(sp.x - camState.x, sp.z - camState.z);
          if (d < closestMeterDist) {
            closestMeterDist = d;
            closestMeterIdx = m;
          }
        }

        const showArcSparks = triggerId === 'meter_arc_jolt' && triggerIntensity > 0.08;
        for (let m = 0; m < meterRigs.length; m++) {
          const entry = meterRigs[m];
          const isOpen = openMeterSet.has(entry.spec.id);
          const isChecked = checkedMeterSet.has(entry.spec.id);
          const targetAngle = isOpen ? 1.86 : 0;
          entry.doorAngle = THREE.MathUtils.lerp(entry.doorAngle, targetAngle, 1 - Math.exp(-8 * dt));
          entry.rig.doorPivot.rotation.y = entry.doorAngle;

          const isArcingHere = showArcSparks && m === closestMeterIdx;
          const spinSpeed = isArcingHere ? 28 * dt : 1.35 * dt;
          for (let dIdx = 0; dIdx < entry.rig.discs.length; dIdx++) {
            entry.rig.discs[dIdx].rotation.y +=
              spinSpeed * (dIdx === 2 && isArcingHere ? -2.2 : 1);
          }

          entry.rig.ledMat.color.copy(isChecked ? _checkedLedColor : _uncheckedLedColor);
          entry.rig.ledMat.emissive.copy(isChecked ? _checkedLedColor : _uncheckedLedColor);
          entry.rig.ledMat.emissiveIntensity =
            (isChecked ? 1.4 : 2.1) + Math.sin(elapsed * 4.2 + m) * 0.55 + (isArcingHere ? triggerIntensity * 4.5 : 0);

          entry.rig.sparkGroup.visible = isArcingHere;
          if (isArcingHere) {
            entry.rig.sparkGroup.rotation.z = elapsed * 24;
          }
        }

        if (showArcSparks) {
          const arcSpec = meterRigs[closestMeterIdx].spec;
          arcLight.position.set(arcSpec.interactX, 1.54, arcSpec.interactZ);
          arcLight.intensity = 8.2 * (0.45 + triggerStrobe * 1.4);
          arcLight.distance = 6.2;
          arcLight.color.copy(_arcColor);
        } else if (ghostState.mode !== 'hidden' && ghostState.opacity > 0.15) {
          // Reuse arcLight as an eerie cold pale rim-light directly in front of the manifested Onryo (0 extra PointLights)
          const toPlayerX = camState.x - ghostState.x;
          const toPlayerZ = camState.z - ghostState.z;
          const toLen = Math.hypot(toPlayerX, toPlayerZ) || 1;
          arcLight.position.set(
            ghostState.x + (toPlayerX / toLen) * 0.72,
            1.48,
            ghostState.z + (toPlayerZ / toLen) * 0.72
          );
          arcLight.intensity = 2.15 * ghostState.opacity;
          arcLight.distance = 3.8;
          arcLight.color.setHex(0x9ac6b8);
        } else {
          arcLight.intensity = 0;
        }

        // 9. Darker Zone Lighting Rig (smoothly repositions spine/branch PointLights near player's sector)
        const targetSpineZ = camState.z < -13.5 ? -17.2 : camState.z < -7.5 ? -12.4 : -4.4;
        activeSpineLight.position.z = THREE.MathUtils.lerp(
          activeSpineLight.position.z,
          targetSpineZ,
          1 - Math.exp(-3.5 * dt)
        );
        const targetBranchX =
          currentZone === 'ne_meter_wing'
            ? 7.0
            : currentZone === 'nw_laundry_wing'
              ? -6.8
              : -6.2;
        const targetBranchZ =
          currentZone === 'ne_meter_wing'
            ? -13.0
            : currentZone === 'nw_laundry_wing'
              ? -11.4
              : -1.6;
        branchLight.position.x = THREE.MathUtils.lerp(branchLight.position.x, targetBranchX, 1 - Math.exp(-3.5 * dt));
        branchLight.position.z = THREE.MathUtils.lerp(branchLight.position.z, targetBranchZ, 1 - Math.exp(-3.5 * dt));

        const timeSinceStomp = (Date.now() - stompTs) / 1000;
        const stompBoost =
          timeSinceStomp >= 0 && timeSinceStomp < 2.4 ? Math.max(0, 1 - timeSinceStomp / 2.4) : 0;
        const subtleHumFlicker = 0.92 + Math.sin(elapsed * 19) * 0.04 + Math.sin(elapsed * 3.1) * 0.04;

        if (triggerId === 'red_light_surge' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.45));
          foyerLight.color.copy(_lampColorScratch);
          activeSpineLight.color.copy(_lampColorScratch);
          branchLight.color.copy(_lampColorScratch);
          eastStairLight.color.copy(_lampColorScratch);
          const surge = 0.52 + triggerStrobe * 0.95;
          foyerLight.intensity = 4.2 * surge;
          activeSpineLight.intensity = 5.4 * surge;
          branchLight.intensity = 4.6 * surge;
          eastStairLight.intensity = 3.8 * surge;
          for (const l of lamps) l.rig.bulbMat.emissive.copy(_lampColorScratch);
        } else if (triggerId === 'door_404_hands' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.15));
          activeSpineLight.color.copy(_lampColorScratch);
          activeSpineLight.intensity = 5.2 * (0.4 + triggerStrobe * 0.95);
          foyerLight.intensity = 0.85;
          branchLight.intensity = 1.05;
          eastStairLight.color.copy(_moonlightColor);
          eastStairLight.intensity = 1.6;
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(l.id === 'mainNorth' ? _lampColorScratch : _amberColor);
          }
        } else if (triggerId === 'opera_whisper_flicker' && triggerIntensity > 0.02) {
          const cutOut = triggerStrobe > 0.25 ? 1.45 : 0.06;
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, 0.65);
          foyerLight.color.copy(_lampColorScratch);
          activeSpineLight.color.copy(_lampColorScratch);
          branchLight.color.copy(_lampColorScratch);
          eastStairLight.color.copy(_moonlightColor).lerp(_crimsonColor, 0.45);
          foyerLight.intensity = 2.0 * cutOut;
          activeSpineLight.intensity = 2.8 * cutOut;
          branchLight.intensity = 2.2 * cutOut;
          eastStairLight.intensity = 2.4 * cutOut;
          for (const l of lamps) l.rig.bulbMat.emissive.copy(_lampColorScratch);
        } else {
          foyerLight.color.copy(_amberColor);
          activeSpineLight.color.copy(_amberColor);
          branchLight.color.copy(_westAmberColor);
          eastStairLight.color.copy(_moonlightColor);
          foyerLight.intensity = (1.85 + stompBoost * 2.2) * subtleHumFlicker;
          activeSpineLight.intensity = (1.85 + stompBoost * 2.5) * subtleHumFlicker;
          branchLight.intensity = (1.65 + stompBoost * 2.1) * subtleHumFlicker;
          eastStairLight.intensity = (1.9 + stompBoost * 1.3) * subtleHumFlicker;
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(l.id === 'eastStair' ? _moonlightColor : _amberColor);
          }
        }

        // 10. Door 404 ghost hand & red shoes horror choreography
        const isDoorScare = triggerId === 'door_404_hands' && triggerIntensity > 0.05;
        const targetDoor404Yaw = isDoorScare ? 0.34 + triggerStrobe * 0.08 : 0.06;
        door404.innerDoorPivot.rotation.y = THREE.MathUtils.lerp(
          door404.innerDoorPivot.rotation.y,
          targetDoor404Yaw,
          1 - Math.exp(-16 * dt)
        );
        door404.ghostHandGroup.visible = isDoorScare;
        if (isDoorScare) {
          door404.ghostHandGroup.position.x = -0.56 - triggerIntensity * 0.04;
          door404.ghostHandGroup.rotation.z = Math.sin(elapsed * 32) * 0.08;
        }

        const shoeForward = triggerIntensity > 0.1 ? triggerIntensity * 0.45 : 0;
        redShoes.group.position.z = THREE.MathUtils.lerp(
          redShoes.group.position.z,
          redShoes.baseZ + shoeForward,
          1 - Math.exp(-10 * dt)
        );
        redShoes.group.rotation.y = THREE.MathUtils.lerp(
          redShoes.group.rotation.y,
          triggerIntensity > 0.1 ? 0.25 : 0,
          1 - Math.exp(-8 * dt)
        );

        // 11. Update InstancedMesh floating dust motes (cull within 0.65m of lens)
        for (let i = 0; i < dustCount; i++) {
          const d = dustSeeds[i];
          const py = ((d.y + elapsed * d.speed * 0.16) % 2.65) + 0.22;
          const px = d.x + Math.sin(elapsed * 0.6 + d.phase) * 0.09;
          const distToCamSq =
            (px - camState.x) * (px - camState.x) +
            (py - 1.56) * (py - 1.56) +
            (d.z - camState.z) * (d.z - camState.z);
          _dummy.position.set(px, py, d.z);
          _dummy.scale.setScalar(distToCamSq < 0.42 ? 0 : 1);
          _dummy.updateMatrix();
          dustMesh.setMatrixAt(i, _dummy.matrix);
        }
        dustMesh.instanceMatrix.needsUpdate = true;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      delete document.body.dataset.playerX;
      delete document.body.dataset.playerZ;
      delete document.body.dataset.playerYaw;
      delete document.body.dataset.ghostMode;
      delete document.body.dataset.ghostGaze;
      delete document.body.dataset.ghostDist;

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      textures.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (contextLost) {
    return (
      <div
        className="fixed inset-0 z-10 flex items-center justify-center bg-[#010201] text-xs tracking-widest text-[#9aa894]"
        data-testid="corridor-3d-fallback"
      >
        3D 楼层渲染上下文暂不可用，请刷新重试。
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-10 h-screen w-screen overflow-hidden bg-[#010201] transition-[filter] duration-150"
      style={{ filter: hallucinationCssFilter ?? 'none' }}
      data-testid="corridor-3d-canvas"
    />
  );
};
