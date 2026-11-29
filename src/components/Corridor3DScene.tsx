import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ambientAudio } from '../audio/ambientAudio';
import {
  createBatteryPickupGroup,
  createCorridorLampGroup,
  createHandheldFlashlightGroup,
  createMeterBoxGroup,
  createPaleGhostGroup,
  createStoryNotePickupGroup,
} from '../scene/corridorModels';
import { getStoryNoteForFloor, type ResidentDoorAnchor } from '../data/storyClues';
import { type ActiveTabooType, type TabooPhase } from '../utils/ruleEngine';
import { createCorridorTextures } from '../scene/corridorTextures';
import { createRainField, type RainFieldRig } from '../scene/floorDressing';
import { computeThemeFogScale, getFloorTheme, type FloorTheme } from '../scene/floorTheme';
import { createRooftopSky, type RooftopSkyRig } from '../scene/rooftopSky';
import {
  createCircuitBreakerGroup,
  createDiegeticSignGroup,
  createInteractiveDoorGroup,
  createKeyPickupGroup,
  createRoomFurnitureGroup,
  createWardrobeGroup,
  disposeObjectTree,
  type CircuitBreakerRig,
  type DiegeticSignRig,
  type InteractiveDoorRig,
  type KeyPickupRig,
  type WardrobeRig,
} from '../scene/interiorProps';
import {
  BATTERY_CONFIG,
  canCollectPickup,
  computeFlashlightOutput,
  computeLowBatteryWarningState,
  findNearestPickup,
  type BatteryPickupSpec,
} from '../utils/batteryEngine';
import {
  buildActiveFloorColliders,
  clampToCompiledFloor,
  compileFloorLayout,
  detectFloorLocationName,
  findNearbyBreaker,
  findNearestDoor,
  findNearestKey,
  findNearestResidentDoorOnFloor,
  findNearestWardrobe,
  type CompiledFloorData,
} from '../utils/buildingLayouts';
import {
  createCorridorDustPointCloud,
  createInitialFlashlightState,
  DUST_PARTICLE_COUNT,
  stepFlashlightKinematics,
  type FlashlightKinematicState,
} from '../utils/flashlightDustEngine';
import {
  ANALOG_HORROR_FILM_SHADER,
  computeHorrorPostParams,
  createVolumetricBeamMaterial,
} from '../utils/postProcessEngine';
import {
  applyCameraLookStep,
  createPointerLockFilterState,
  sanitizePointerDragMove,
  sanitizePointerLockMove,
} from '../utils/cameraLookEngine';
import {
  computeDynamicVoidFogDensity,
  computeRelativeMoveDelta,
  findNearestMeterBox,
  FLOOR_HEIGHT,
  METER_INTERACT_RADIUS,
  PLAYER_RADIUS,
  resolveCircleWallCollision,
  VOID_FOG_CONFIG,
  WALL_THICKNESS,
  type MeterBoxSpec,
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
  beamHitIntensity: number;
  distance: number;
  isStationary: boolean;
  encounterCount: number;
  justManifested: boolean;
  justFlickerStepped: boolean;
  justLitSnap: boolean;
}

export interface PlayerTelemetryPayload {
  pitch: number;
  isStationary: boolean;
  isSprinting: boolean;
  stamina: number;
}

export interface LocationTelemetryPayload {
  label: string;
  roomKey: string | null;
  isAtStairwell: boolean;
}

interface Corridor3DSceneProps {
  paused: boolean;
  flashlightOn: boolean;
  /** Active building floor (1..7), compiled dynamically with unique winding topology & enterable rooms */
  floorNumber?: number;
  openMeterIds: readonly string[];
  checkedMeterIds: readonly string[];
  openDoorIds: readonly string[];
  unlockedDoorIds: readonly string[];
  collectedKeyIds: readonly string[];
  powerRestored: boolean;
  hidingWardrobeId: string | null;
  collectedNoteIds?: readonly string[];
  activeTaboo?: { type: ActiveTabooType; phase: TabooPhase } | null;
  stompTimestamp: number;
  activeTrigger: ActiveHorrorTriggerState | null;
  heartbeatTension: number;
  cardiacOverloadRatio?: number;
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
  onNearbyNoteChange?: (noteId: string | null) => void;
  onNearbyDoorChange?: (unitSuffix: ResidentDoorAnchor['unitSuffix'] | null) => void;
  onNearbyInteractiveDoorChange?: (doorId: string | null) => void;
  onNearbyKeyChange?: (keyId: string | null) => void;
  onNearbyBreakerChange?: (near: boolean) => void;
  onNearbyWardrobeChange?: (wardrobeId: string | null) => void;
  onLocationChange?: (loc: LocationTelemetryPayload) => void;
  onPlayerTelemetry?: (payload: PlayerTelemetryPayload) => void;
  onFootstep?: (variant: FootstepVariant) => void;
  onGhostTelemetry?: (payload: GhostTelemetryPayload) => void;
}

// Module-scope reusable scratch objects (zero GC in render loop)
const _targetLook = new THREE.Vector3();
const _flashTarget = new THREE.Vector3();
const _flashDirScratch = new THREE.Vector3();
const _beamDirScratch = new THREE.Vector3();
const _lensWorldPos = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camBack = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _amberColor = new THREE.Color(0xdc9a42);
const _moonlightColor = new THREE.Color(0x5d93a8);
const _crimsonColor = new THREE.Color(0xd92018);
const _arcColor = new THREE.Color(0x9ce2ff);
const _checkedLedColor = new THREE.Color(0x4fd47a);
const _uncheckedLedColor = new THREE.Color(0xd9241b);
const _lampColorScratch = new THREE.Color();
const _flashNormalColor = new THREE.Color(0xffe6b6);
const _flashDyingColor = new THREE.Color(0xff8438);
const _flashColorScratch = new THREE.Color();
const _themeLampColor = new THREE.Color();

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
 * Normalizes angular difference into [-PI, PI] for smooth wardrobe peek clamping.
 */
function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Full-bleed Three.js multi-floor 1999 residential building (7 completely distinct 35.2m × 35.2m
 * winding topologies with 3–5 curated enterable rooms per floor, hinged/locked doors, throwable
 * circuit breakers, collectible keys, slatted hiding wardrobes, diegetic 3D signage, dynamic
 * 4-PointLight lamp pooling, and a procedural East Asian Onryo ghost).
 */
export const Corridor3DScene: React.FC<Corridor3DSceneProps> = ({
  paused,
  flashlightOn,
  floorNumber = 1,
  openMeterIds,
  checkedMeterIds,
  openDoorIds,
  unlockedDoorIds,
  collectedKeyIds,
  powerRestored,
  hidingWardrobeId,
  collectedNoteIds = [],
  activeTaboo = null,
  stompTimestamp,
  activeTrigger,
  heartbeatTension,
  cardiacOverloadRatio = 0,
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
  onNearbyNoteChange,
  onNearbyDoorChange,
  onNearbyInteractiveDoorChange,
  onNearbyKeyChange,
  onNearbyBreakerChange,
  onNearbyWardrobeChange,
  onLocationChange,
  onPlayerTelemetry,
  onFootstep,
  onGhostTelemetry,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    paused,
    flashlightOn,
    floorNumber,
    openMeterSet: new Set(openMeterIds),
    checkedMeterSet: new Set(checkedMeterIds),
    openDoorSet: new Set(openDoorIds),
    unlockedDoorSet: new Set(unlockedDoorIds),
    collectedKeySet: new Set(collectedKeyIds),
    powerRestored,
    hidingWardrobeId,
    collectedNoteSet: new Set(collectedNoteIds),
    activeTaboo,
    stompTimestamp,
    activeTrigger,
    heartbeatTension,
    cardiacOverloadRatio,
    lastHeartbeatAt,
    batteryPercent,
    collectedSet: new Set(collectedPickupIds),
    voidFogConfig,
    forceGhostTick,
    onNearbyPickupChange,
    onHoveredPickupChange,
    onCollectPickup,
    onNearbyMeterChange,
    onNearbyNoteChange,
    onNearbyDoorChange,
    onNearbyInteractiveDoorChange,
    onNearbyKeyChange,
    onNearbyBreakerChange,
    onNearbyWardrobeChange,
    onLocationChange,
    onPlayerTelemetry,
    onFootstep,
    onGhostTelemetry,
  });

  propsRef.current.paused = paused;
  propsRef.current.flashlightOn = flashlightOn;
  propsRef.current.floorNumber = floorNumber;
  propsRef.current.openMeterSet = new Set(openMeterIds);
  propsRef.current.checkedMeterSet = new Set(checkedMeterIds);
  propsRef.current.openDoorSet = new Set(openDoorIds);
  propsRef.current.unlockedDoorSet = new Set(unlockedDoorIds);
  propsRef.current.collectedKeySet = new Set(collectedKeyIds);
  propsRef.current.powerRestored = powerRestored;
  propsRef.current.hidingWardrobeId = hidingWardrobeId;
  propsRef.current.collectedNoteSet = new Set(collectedNoteIds);
  propsRef.current.activeTaboo = activeTaboo;
  propsRef.current.stompTimestamp = stompTimestamp;
  propsRef.current.activeTrigger = activeTrigger;
  propsRef.current.heartbeatTension = heartbeatTension;
  propsRef.current.cardiacOverloadRatio = cardiacOverloadRatio;
  propsRef.current.lastHeartbeatAt = lastHeartbeatAt;
  propsRef.current.batteryPercent = batteryPercent;
  propsRef.current.collectedSet = new Set(collectedPickupIds);
  propsRef.current.voidFogConfig = voidFogConfig;
  propsRef.current.forceGhostTick = forceGhostTick;
  propsRef.current.onNearbyPickupChange = onNearbyPickupChange;
  propsRef.current.onHoveredPickupChange = onHoveredPickupChange;
  propsRef.current.onCollectPickup = onCollectPickup;
  propsRef.current.onNearbyMeterChange = onNearbyMeterChange;
  propsRef.current.onNearbyNoteChange = onNearbyNoteChange;
  propsRef.current.onNearbyDoorChange = onNearbyDoorChange;
  propsRef.current.onNearbyInteractiveDoorChange = onNearbyInteractiveDoorChange;
  propsRef.current.onNearbyKeyChange = onNearbyKeyChange;
  propsRef.current.onNearbyBreakerChange = onNearbyBreakerChange;
  propsRef.current.onNearbyWardrobeChange = onNearbyWardrobeChange;
  propsRef.current.onLocationChange = onLocationChange;
  propsRef.current.onPlayerTelemetry = onPlayerTelemetry;
  propsRef.current.onFootstep = onFootstep;
  propsRef.current.onGhostTelemetry = onGhostTelemetry;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    renderer.shadowMap.enabled = !isSoftwareGl;
    // three r187 removed PCFSoftShadowMap; PCFShadowMap is the soft-filtered default now.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010201);
    scene.fog = new THREE.FogExp2(0x010201, propsRef.current.voidFogConfig.baseDensity);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.24;
    pmrem.dispose();

    const baseFov = 62;
    const camera = new THREE.PerspectiveCamera(
      baseFov,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.08,
      72
    );

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const textures = createCorridorTextures(maxAnisotropy);

    // ================= SHARED FLOOR MATERIALS =================
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.terrazzoMap,
      bumpMap: textures.terrazzoBump,
      bumpScale: 0.015,
      roughnessMap: textures.terrazzoRoughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.25,
    });
    const roomWoodMat = new THREE.MeshStandardMaterial({
      color: 0xd4c8b8,
      map: textures.roomWoodMap,
      roughness: 0.82,
      metalness: 0.04,
    });
    const roomTileMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8d2,
      map: textures.roomTileMap,
      roughness: 0.52,
      metalness: 0.08,
    });
    const roomBurntMat = new THREE.MeshStandardMaterial({
      color: 0xb0a29a,
      map: textures.roomBurntMap,
      roughness: 0.94,
      metalness: 0.02,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x3b4039,
      roughness: 0.94,
      metalness: 0.04,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wallMap,
      bumpMap: textures.wallBump,
      bumpScale: 0.02,
      roughnessMap: textures.wallRoughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.15,
    });
    const roomPlasterMat = new THREE.MeshStandardMaterial({
      color: 0xdfd8c6,
      map: textures.roomPlasterMap,
      bumpMap: textures.wallBump,
      bumpScale: 0.014,
      roughness: 0.9,
      metalness: 0.02,
    });
    const parapetMat = new THREE.MeshStandardMaterial({
      color: 0x8a8f8a,
      map: textures.concreteMap,
      bumpMap: textures.concreteBump,
      bumpScale: 0.02,
      roughness: 0.94,
      metalness: 0.04,
    });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1d211b, roughness: 0.92 });
    const sharedMats = new Set<THREE.Material>([
      floorMat,
      roomWoodMat,
      roomTileMat,
      roomBurntMat,
      ceilMat,
      wallMat,
      roomPlasterMat,
      parapetMat,
      beamMat,
    ]);

    const enablePropShadows = (root: THREE.Object3D) => {
      if (isSoftwareGl) return;
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (mat && mat.transparent && (!mat.depthWrite || mat.opacity < 0.35)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
      });
    };

    // ================= DYNAMIC COMPILED FLOOR STATE =================
    let activeTheme: FloorTheme = getFloorTheme(propsRef.current.floorNumber);
    let activeFloor: CompiledFloorData = compileFloorLayout(propsRef.current.floorNumber);
    let rooftopSky: RooftopSkyRig | null = null;
    let rainField: RainFieldRig | null = null;
    let rainIntensitySmooth = activeTheme.rainIntensity;

    const floorRootGroup = new THREE.Group();
    scene.add(floorRootGroup);

    let doorRigs: (InteractiveDoorRig & { currentAngle: number })[] = [];
    let wardrobeRigs: (WardrobeRig & { openAmount: number })[] = [];
    let breakerRig: (CircuitBreakerRig & { leverAngle: number }) | null = null;
    let keyRigs: KeyPickupRig[] = [];
    let signRigs: DiegeticSignRig[] = [];
    let meterRigs: { spec: MeterBoxSpec; rig: ReturnType<typeof createMeterBoxGroup>; doorAngle: number }[] = [];
    let lampRigs: { id: string; x: number; z: number; isRoom: boolean; isStairwell: boolean; rig: ReturnType<typeof createCorridorLampGroup> }[] = [];
    let batteryPickups: { spec: BatteryPickupSpec; rig: ReturnType<typeof createBatteryPickupGroup>; hoverScale: number }[] = [];
    let batteryHitboxes: THREE.Mesh[] = [];
    let floorDisposers: (() => void)[] = [];

    const storyNoteRig = createStoryNotePickupGroup(textures);
    storyNoteRig.group.visible = false;
    scene.add(storyNoteRig.group);

    const disposeCurrentFloor = () => {
      for (const fn of floorDisposers) fn();
      floorDisposers = [];

      // Dispose all geometries and non-shared materials inside floorRootGroup
      floorRootGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m && !sharedMats.has(m)) m.dispose();
          });
        }
      });
      floorRootGroup.clear();

      doorRigs = [];
      wardrobeRigs = [];
      breakerRig = null;
      keyRigs = [];
      signRigs = [];
      meterRigs = [];
      lampRigs = [];
      batteryPickups = [];
      batteryHitboxes = [];

      if (rooftopSky) {
        scene.remove(rooftopSky.group);
        rooftopSky.dispose();
        rooftopSky = null;
      }
      if (rainField) {
        scene.remove(rainField.points);
        rainField.dispose();
        rainField = null;
      }
    };

    const buildCompiledFloor = (floorData: CompiledFloorData, theme: FloorTheme) => {
      disposeCurrentFloor();

      floorMat.color.setHex(theme.floorTint);
      ceilMat.color.setHex(theme.ceilTint);
      wallMat.color.setHex(theme.wallTint);
      renderer.toneMappingExposure = theme.exposure;
      scene.background = new THREE.Color(theme.fogColor);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(theme.fogColor);
      }

      // 1. Slabs (Floors + Ceilings + Corridor Beams)
      for (const slab of floorData.slabs) {
        const fGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
        scaleFloorPlaneUVs(fGeo, slab.width, slab.depth);
        const slabMat =
          slab.material === 'room_wood'
            ? roomWoodMat
            : slab.material === 'room_tile'
              ? roomTileMat
              : slab.material === 'room_burnt'
                ? roomBurntMat
                : slab.material === 'room_concrete' || slab.material === 'rooftop_deck'
                  ? parapetMat
                  : floorMat;
        const floorMesh = new THREE.Mesh(fGeo, slabMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set(slab.centerX, 0, slab.centerZ);
        floorMesh.receiveShadow = true;
        floorRootGroup.add(floorMesh);

        if (slab.hasCeiling) {
          const cMesh = new THREE.Mesh(new THREE.PlaneGeometry(slab.width, slab.depth), ceilMat);
          cMesh.rotation.x = Math.PI / 2;
          cMesh.position.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
          floorRootGroup.add(cMesh);

          // On openSky rooftop, enclosed pump/machine rooms also get an exterior roof cap
          if (floorData.openSky && slab.isRoom) {
            const roofCap = new THREE.Mesh(
              new THREE.BoxGeometry(slab.width + 0.14, 0.14, slab.depth + 0.14),
              parapetMat
            );
            roofCap.position.set(slab.centerX, FLOOR_HEIGHT + 0.07, slab.centerZ);
            floorRootGroup.add(roofCap);
          } else if (!slab.isRoom && (slab.col + slab.row) % 2 === 0) {
            const beam = new THREE.Mesh(new THREE.BoxGeometry(slab.width, 0.18, 0.22), beamMat);
            beam.position.set(slab.centerX, FLOOR_HEIGHT - 0.09, slab.centerZ);
            floorRootGroup.add(beam);
          }
        }
      }

      // 2. Walls, Doorway Jambs, Lintels & Parapets
      for (const seg of floorData.walls) {
        const dx = seg.x2 - seg.x1;
        const dz = seg.z2 - seg.z1;
        const len = Math.hypot(dx, dz);
        const thick = seg.thickness ?? WALL_THICKNESS;
        const wGeo = new THREE.BoxGeometry(len + thick, seg.height, thick);
        scaleWallBoxUVs(wGeo, len + thick, thick);
        if (seg.isParapet || seg.isLintel) {
          const uv = wGeo.attributes.uv;
          const repX = Math.max(0.4, len / 2.4);
          const repY = Math.max(0.25, seg.height / 1.8);
          for (let i = 0; i < uv.count; i++) {
            uv.setXY(i, uv.getX(i) * repX, uv.getY(i) * repY);
          }
          uv.needsUpdate = true;
        }
        const chosenWallMat =
          seg.wallTheme === 'parapet' || seg.wallTheme === 'concrete'
            ? parapetMat
            : seg.wallTheme === 'burnt'
              ? roomBurntMat
              : seg.wallTheme === 'tile'
                ? roomTileMat
                : seg.wallTheme === 'plaster'
                  ? roomPlasterMat
                  : wallMat;

        const wallMesh = new THREE.Mesh(wGeo, chosenWallMat);
        wallMesh.position.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
        wallMesh.rotation.y = -Math.atan2(dz, dx);
        wallMesh.castShadow = !seg.isParapet && !isSoftwareGl;
        wallMesh.receiveShadow = true;
        floorRootGroup.add(wallMesh);

        if (seg.isParapet) {
          const coping = new THREE.Mesh(
            new THREE.BoxGeometry(len + thick + 0.08, 0.07, thick + 0.08),
            parapetMat
          );
          coping.position.set((seg.x1 + seg.x2) / 2, seg.height + 0.035, (seg.z1 + seg.z2) / 2);
          coping.rotation.y = -Math.atan2(dz, dx);
          floorRootGroup.add(coping);
        }
      }

      // 3. 3F Central Rainwell Courtyard Deep Shaft (dark wet abyss dropping below parapet)
      if (floorData.hasCourtyard && floorData.courtyardCells.length > 0) {
        const avgX = floorData.courtyardCells.reduce((s, c) => s + c.x, 0) / floorData.courtyardCells.length;
        const avgZ = floorData.courtyardCells.reduce((s, c) => s + c.z, 0) / floorData.courtyardCells.length;
        const wellMat = new THREE.MeshStandardMaterial({
          color: 0x050809,
          roughness: 0.96,
          side: THREE.BackSide,
        });
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(9.5, 14, 9.5), wellMat);
        shaft.position.set(avgX, -4.5, avgZ);
        floorRootGroup.add(shaft);
      }

      // 4. Interactive Hinged Room / Iron / 404 Doors
      for (const dSpec of floorData.doors) {
        const rig = createInteractiveDoorGroup(dSpec, textures, maxAnisotropy);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        doorRigs.push({ ...rig, currentAngle: 0 });
        floorDisposers.push(rig.dispose);
      }

      // 5. Enterable Slatted Hiding Wardrobes
      for (const wSpec of floorData.wardrobes) {
        const rig = createWardrobeGroup(wSpec, textures);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        wardrobeRigs.push({ ...rig, openAmount: 0 });
        floorDisposers.push(rig.dispose);
      }

      // 6. 3D Knife-Switch Circuit Breaker Box
      if (floorData.breaker) {
        const rig = createCircuitBreakerGroup(floorData.breaker);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        breakerRig = { ...rig, leverAngle: 0.85 };
        floorDisposers.push(rig.dispose);
      }

      // 7. Collectible Keys on Vintage Stools
      for (const kSpec of floorData.keys) {
        const rig = createKeyPickupGroup(kSpec);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        keyRigs.push(rig);
        floorDisposers.push(rig.dispose);
      }

      // 8. Diegetic 3D Wall Signs (Enamel Plaques, Directional Boards, Floor Stencils, Exit Lightboxes)
      const initialExitLit = !floorData.breaker || propsRef.current.powerRestored;
      for (const sSpec of floorData.signs) {
        const rig = createDiegeticSignGroup(sSpec, maxAnisotropy, initialExitLit);
        floorRootGroup.add(rig.group);
        signRigs.push(rig);
        floorDisposers.push(rig.dispose);
      }

      // 9. Curated 1999 Room Interior Furniture Ensembles
      for (const roomInfo of floorData.rooms) {
        const furn = createRoomFurnitureGroup(roomInfo, textures);
        enablePropShadows(furn.group);
        floorRootGroup.add(furn.group);
        floorDisposers.push(furn.dispose);
      }

      // 10. Per-Floor Electric Meter Boxes
      for (const mSpec of floorData.meters) {
        const rig = createMeterBoxGroup(textures);
        rig.group.position.set(mSpec.x, mSpec.y, mSpec.z);
        rig.group.rotation.y = mSpec.rotY;
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        meterRigs.push({ spec: mSpec, rig, doorAngle: 0 });
      }

      // 11. Overhead Ceiling Lamps (Visual Bulbs — illuminated by 4-PointLight dynamic pool)
      for (const lSpec of floorData.lamps) {
        const rig = createCorridorLampGroup();
        rig.group.position.set(lSpec.x, FLOOR_HEIGHT, lSpec.z);
        rig.bulbMat.emissiveIntensity = 1.6;
        floorRootGroup.add(rig.group);
        lampRigs.push({ ...lSpec, rig });
      }

      // 12. Per-Floor Battery Pickups
      for (const bSpec of floorData.batteries) {
        const rig = createBatteryPickupGroup(textures, bSpec.id);
        rig.group.position.set(bSpec.x, 0, bSpec.z);
        floorRootGroup.add(rig.group);
        batteryPickups.push({ spec: bSpec, rig, hoverScale: 1 });
        batteryHitboxes.push(rig.hitboxMesh);
      }

      // 13. Stairwell Ascent Platform Accent Marker (diegetic painted threshold strip)
      const stairMarker = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 1.9),
        new THREE.MeshStandardMaterial({
          color: floorData.floorNumber >= 7 ? 0x264d36 : 0x243b2c,
          emissive: 0x0f2418,
          emissiveIntensity: 0.45,
          roughness: 0.72,
        })
      );
      stairMarker.rotation.x = -Math.PI / 2;
      stairMarker.position.set(floorData.stairExit.x, 0.012, floorData.stairExit.z);
      floorRootGroup.add(stairMarker);

      // 14. Story Note Placement
      if (floorData.storyNotePos) {
        storyNoteRig.group.position.set(floorData.storyNotePos.x, 0, floorData.storyNotePos.z);
      }

      // 15. Sky & Rain Field (7F Open Rooftop OR 3F Rainwell Courtyard)
      if (floorData.openSky) {
        rooftopSky = createRooftopSky();
        scene.add(rooftopSky.group);
        rainField = createRainField();
        scene.add(rainField.points);
      } else if (floorData.hasCourtyard) {
        rainField = createRainField();
        scene.add(rainField.points);
      }
    };

    buildCompiledFloor(activeFloor, activeTheme);

    // ================= PALE ONRYO FEMALE GHOST + FLOATING DUST =================
    const paleGhost = createPaleGhostGroup(textures);
    scene.add(paleGhost.group);

    const dustCloud = createCorridorDustPointCloud(DUST_PARTICLE_COUNT);
    dustCloud.material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    dustCloud.points.visible = !activeFloor.openSky;
    scene.add(dustCloud.points);

    // ================= DARKER NOCTURNAL LIGHTING RIG (4 POOLED LAMPS + 1 ARC = 5 POINTLIGHTS) =================
    const hemiLight = new THREE.HemisphereLight(
      activeTheme.hemiColor,
      0x070a08,
      activeFloor.openSky ? 0.34 : activeFloor.hasCourtyard ? 0.28 : 0.16
    );
    scene.add(hemiLight);

    const dirKey = new THREE.DirectionalLight(0xc29862, activeFloor.openSky || activeFloor.hasCourtyard ? 0.24 : 0.11);
    dirKey.position.set(2.5, 6.0, 3.0);
    dirKey.castShadow = false;
    scene.add(dirKey);

    const pooledLights: THREE.PointLight[] = [
      new THREE.PointLight(0xdc9a42, 2.5, 11.5, 1.75),
      new THREE.PointLight(0xdc9a42, 2.3, 11.0, 1.75),
      new THREE.PointLight(0xdc9a42, 2.1, 10.5, 1.75),
      new THREE.PointLight(0x5d93a8, 2.1, 10.5, 1.75),
    ];
    pooledLights.forEach((l) => {
      l.position.set(activeFloor.spawn.x, FLOOR_HEIGHT - 0.5, activeFloor.spawn.z);
      scene.add(l);
    });

    const arcLight = new THREE.PointLight(0x88d8ff, 0, 6.2, 1.9);
    scene.add(arcLight);

    const themeLampBase = _themeLampColor.setHex(activeTheme.lampColor);
    let themeLampScale = activeTheme.lampIntensity;
    const themeStairColor = new THREE.Color();
    const applyThemeLightColors = (theme: FloorTheme) => {
      themeLampBase.setHex(theme.lampColor);
      themeLampScale = theme.lampIntensity;
      hemiLight.color.setHex(theme.hemiColor);
      hemiLight.intensity = activeFloor.openSky ? 0.34 : activeFloor.hasCourtyard ? 0.28 : 0.16;
      dirKey.intensity = activeFloor.openSky || activeFloor.hasCourtyard ? 0.24 : 0.11;
      if (theme.openSky) {
        themeStairColor.copy(_moonlightColor);
      } else if (theme.floor >= 5) {
        themeStairColor.copy(_crimsonColor).lerp(_moonlightColor, 0.55);
      } else {
        themeStairColor.copy(_moonlightColor);
      }
    };
    applyThemeLightColors(activeTheme);

    // ================= 1999 HANDHELD FLASHLIGHT + VOLUMETRIC CONES =================
    const handheldFlashlight = createHandheldFlashlightGroup(textures);
    scene.add(handheldFlashlight.group);
    document.body.dataset.flashlightModel = 'visible';

    const flashlight = new THREE.SpotLight(0xffe9be, 29.0, 23.0, Math.PI / 4.3, 0.48, 1.3);
    flashlight.map = textures.flashlightCookieMap;
    flashlight.position.set(activeFloor.spawn.x, 1.56, activeFloor.spawn.z);
    flashlight.target.position.set(activeFloor.spawn.x, 1.4, activeFloor.spawn.z - 2.5);
    if (!isSoftwareGl) {
      flashlight.castShadow = true;
      flashlight.shadow.mapSize.set(1024, 1024);
      flashlight.shadow.camera.near = 0.14;
      flashlight.shadow.camera.far = 23.0;
      flashlight.shadow.bias = -0.0004;
      flashlight.shadow.normalBias = 0.025;
      flashlight.shadow.focus = 1;
    }
    scene.add(flashlight, flashlight.target);

    const flashlightSpill = new THREE.SpotLight(0xffe0aa, 4.8, 13.5, Math.PI / 2.6, 0.92, 1.6);
    flashlightSpill.castShadow = false;
    flashlightSpill.position.copy(flashlight.position);
    flashlightSpill.target.position.copy(flashlight.target.position);
    scene.add(flashlightSpill, flashlightSpill.target);

    const volBeamLen = 9.2;
    const volBeamGeo = new THREE.CylinderGeometry(0.023, 2.05, volBeamLen, 28, 1, true);
    volBeamGeo.rotateX(-Math.PI / 2);
    volBeamGeo.translate(0, 0, volBeamLen / 2);
    const volBeamMat = createVolumetricBeamMaterial();
    const volBeamMesh = new THREE.Mesh(volBeamGeo, volBeamMat);
    volBeamMesh.frustumCulled = false;
    volBeamMesh.renderOrder = 5;
    scene.add(volBeamMesh);

    const volCoreLen = 7.6;
    const volCoreGeo = new THREE.CylinderGeometry(0.014, 0.68, volCoreLen, 22, 1, true);
    volCoreGeo.rotateX(-Math.PI / 2);
    volCoreGeo.translate(0, 0, volCoreLen / 2);
    const volCoreMat = createVolumetricBeamMaterial();
    const volCoreMesh = new THREE.Mesh(volCoreGeo, volCoreMat);
    volCoreMesh.frustumCulled = false;
    volCoreMesh.renderOrder = 5;
    scene.add(volCoreMesh);

    // ================= POST-PROCESSING (HARDWARE GPU ONLY) =================
    const initialW = container.clientWidth || window.innerWidth;
    const initialH = Math.max(1, container.clientHeight || window.innerHeight);
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let filmPass: ShaderPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      composer.setSize(initialW, initialH);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(initialW / 2)), Math.max(1, Math.floor(initialH / 2))),
        0.34,
        0.44,
        0.84
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      filmPass = new ShaderPass(ANALOG_HORROR_FILM_SHADER);
      composer.addPass(filmPass);
      renderer.compile(scene, camera);
    }

    // ================= CAMERA, MOVEMENT, COLLISION & GHOST STATE =================
    const keys = new Set<string>();
    let spawnX = activeFloor.spawn.x;
    let spawnZ = activeFloor.spawn.z;
    let spawnYaw = activeFloor.spawn.yaw;
    let forceGhostOnStart = false;

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const posParam = urlParams.get('pos');
      if (posParam) {
        const parts = posParam.split(',').map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          const clamped = clampToCompiledFloor(activeFloor, parts[0], parts[1]);
          const initColliders = buildActiveFloorColliders(
            activeFloor,
            propsRef.current.openDoorSet,
            propsRef.current.hidingWardrobeId
          );
          const safe = resolveCircleWallCollision(clamped.x, clamped.z, 0, 0, PLAYER_RADIUS, initColliders);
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
      pitch: activeFloor.spawn.pitch,
      targetPitch: activeFloor.spawn.pitch,
      walkPhase: 0,
      stepPhase: FOOTSTEP_CADENCE_RAD * 0.65,
    };
    camera.position.set(camState.x, 1.56, camState.z);

    let flashlightState: FlashlightKinematicState = createInitialFlashlightState(
      camState.yaw,
      camState.pitch,
      propsRef.current.flashlightOn && propsRef.current.batteryPercent > 0
    );

    const initialAllColliders = buildActiveFloorColliders(
      activeFloor,
      propsRef.current.openDoorSet,
      propsRef.current.hidingWardrobeId
    );
    let ghostState: GhostRuntimeState = forceGhostOnStart
      ? createForcedAheadGhostState(
          camState.x,
          camState.z,
          camState.yaw,
          activeFloor.staticWallColliders,
          initialAllColliders
        )
      : createInitialGhostState(7.5);
    let lastForceGhostTick = propsRef.current.forceGhostTick;
    let lastGhostTelemetryPush = 0;
    let ghostSnapCount = 0;
    let ambientAdaptSmooth = 0;
    let lastHidingWardrobeId: string | null = propsRef.current.hidingWardrobeId;
    let savedPreHidePos: { x: number; z: number } | null = null;
    let lastPowerRestoredState = propsRef.current.powerRestored;

    let isDragging = false;
    let activePointerId: number | null = null;
    let pointerLockFilter = createPointerLockFilterState(performance.now());
    let lookSpikesRejected = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastDragX = 0;
    let lastDragY = 0;
    let lastRaycastMs = 0;
    let hoveredBatteryId: string | null = null;
    let lastFootstepVariant: FootstepVariant | null = null;
    let lastReportedPickupId: string | null = null;
    let lastReportedMeterId: string | null = null;
    let lastReportedNoteId: string | null = null;
    let lastReportedDoorSuffix: ResidentDoorAnchor['unitSuffix'] | null = null;
    let lastReportedInteractiveDoorId: string | null = null;
    let lastReportedKeyId: string | null = null;
    let lastReportedNearBreaker = false;
    let lastReportedWardrobeId: string | null = null;
    let lastReportedLocationKey = '';
    let lastTelemetryPush = 0;
    let lastPlayerTelemetryPush = 0;
    let sprintStamina = 100;
    let sprintExhausted = false;
    let wasPausedLastTick = false;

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
          activeFloor.batteries,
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

    const initialLoc = detectFloorLocationName(activeFloor, camState.x, camState.z);
    lastReportedLocationKey = `${initialLoc.label}|${initialLoc.isAtStairwell}`;
    propsRef.current.onLocationChange?.(initialLoc);

    document.body.dataset.playerX = camState.x.toFixed(2);
    document.body.dataset.playerZ = camState.z.toFixed(2);
    document.body.dataset.playerYaw = camState.yaw.toFixed(2);
    document.body.dataset.floorNumber = String(activeFloor.floorNumber);
    document.body.dataset.ghostMode = ghostState.mode;
    document.body.dataset.postPipeline = composer ? 'composer' : 'direct';
    document.body.dataset.dustCount = String(dustCloud.count);

    const isPointerLocked = () => document.pointerLockElement === renderer.domElement;
    const setDefaultCursor = () => {
      renderer.domElement.style.cursor = hoveredBatteryId ? 'pointer' : 'grab';
    };
    const requestLookLock = () => {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof (p as Promise<void>).catch === 'function') {
          (p as Promise<void>).catch(() => undefined);
        }
      } catch {
        // Drag-to-look fallback stays active
      }
    };

    const cancelActiveDrag = () => {
      if (activePointerId !== null) {
        try {
          if (renderer.domElement.hasPointerCapture?.(activePointerId)) {
            renderer.domElement.releasePointerCapture?.(activePointerId);
          }
        } catch {
          // ignore
        }
      }
      isDragging = false;
      activePointerId = null;
      setDefaultCursor();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.paused || e.button !== 0) return;
      if (isPointerLocked()) {
        const clickedId = raycastBatteryAt(window.innerWidth / 2, window.innerHeight / 2);
        if (clickedId) propsRef.current.onCollectPickup?.(clickedId);
        return;
      }
      isDragging = true;
      activePointerId = e.pointerId;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      try {
        renderer.domElement.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.paused) {
        if (isDragging) cancelActiveDrag();
        return;
      }
      if (isPointerLocked()) {
        const filtered = sanitizePointerLockMove(pointerLockFilter, e.movementX, e.movementY, performance.now());
        pointerLockFilter = filtered.state;
        if (filtered.result.rejectedSpike) {
          lookSpikesRejected += 1;
          document.body.dataset.lookSpikesRejected = String(lookSpikesRejected);
          return;
        }
        const nextPose = applyCameraLookStep(
          camState.targetYaw,
          camState.targetPitch,
          filtered.result.deltaYaw,
          filtered.result.deltaPitch
        );
        camState.targetYaw = nextPose.targetYaw;
        camState.targetPitch = nextPose.targetPitch;
        return;
      }
      if (isDragging) {
        const dragRes = sanitizePointerDragMove(
          e.clientX,
          e.clientY,
          lastDragX,
          lastDragY,
          e.buttons,
          e.pointerId,
          activePointerId
        );
        if (dragRes.ignorePointer) return;
        lastDragX = dragRes.nextLastX;
        lastDragY = dragRes.nextLastY;
        if (dragRes.shouldCancelDrag) {
          cancelActiveDrag();
          return;
        }
        if (dragRes.rejectedSpike) {
          lookSpikesRejected += 1;
          document.body.dataset.lookSpikesRejected = String(lookSpikesRejected);
          return;
        }
        const nextPose = applyCameraLookStep(
          camState.targetYaw,
          camState.targetPitch,
          dragRes.deltaYaw,
          dragRes.deltaPitch
        );
        camState.targetYaw = nextPose.targetYaw;
        camState.targetPitch = nextPose.targetPitch;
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
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      const moveDistSq =
        (e.clientX - pointerDownX) * (e.clientX - pointerDownX) +
        (e.clientY - pointerDownY) * (e.clientY - pointerDownY);
      cancelActiveDrag();
      if (moveDistSq < 36 && !propsRef.current.paused && !isPointerLocked()) {
        const clickedId = raycastBatteryAt(e.clientX, e.clientY);
        if (clickedId) {
          propsRef.current.onCollectPickup?.(clickedId);
          setHoveredBattery(null);
        } else {
          requestLookLock();
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      cancelActiveDrag();
    };
    const onDoubleClick = () => {
      if (propsRef.current.paused) return;
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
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
      cancelActiveDrag();
    };
    const onPointerLockChange = () => {
      pointerLockFilter = createPointerLockFilterState(performance.now());
      cancelActiveDrag();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
      bloomPass?.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    };
    window.addEventListener('resize', onResize);

    // ================= RENDER LOOP =================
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
        floorNumber: currentFloor,
        openMeterSet,
        checkedMeterSet,
        openDoorSet,
        unlockedDoorSet,
        collectedKeySet,
        powerRestored: isPowerRestored,
        hidingWardrobeId: activeHideId,
        collectedNoteSet,
        activeTaboo: currTaboo,
        stompTimestamp: stompTs,
        activeTrigger: triggerState,
        heartbeatTension: hbTension,
        cardiacOverloadRatio: overloadRatio,
        lastHeartbeatAt: hbLastAt,
        batteryPercent: chargePercent,
        collectedSet,
        voidFogConfig: fogConfig,
        forceGhostTick: currForceGhostTick,
        onNearbyPickupChange: reportNearbyPickup,
        onNearbyMeterChange: reportNearbyMeter,
        onNearbyNoteChange: reportNearbyNote,
        onNearbyDoorChange: reportNearbyDoor,
        onNearbyInteractiveDoorChange: reportNearbyInteractiveDoor,
        onNearbyKeyChange: reportNearbyKey,
        onNearbyBreakerChange: reportNearbyBreaker,
        onNearbyWardrobeChange: reportNearbyWardrobe,
        onLocationChange: reportLocation,
        onPlayerTelemetry: reportPlayerTelemetry,
        onFootstep: reportFootstep,
        onGhostTelemetry: reportGhostTelemetry,
      } = propsRef.current;

      if (isPaused && !wasPausedLastTick) {
        keys.clear();
        cancelActiveDrag();
      }
      wasPausedLastTick = isPaused;

      if (!isPaused) {
        elapsed += dt;

        // 0. Hot-swap entire floor architecture when ascending floors (1F..7F)
        if (currentFloor !== activeFloor.floorNumber) {
          activeTheme = getFloorTheme(currentFloor);
          activeFloor = compileFloorLayout(currentFloor);
          buildCompiledFloor(activeFloor, activeTheme);
          rainIntensitySmooth = activeTheme.rainIntensity;
          hemiLight.color.setHex(activeTheme.hemiColor);
          applyThemeLightColors(activeTheme);
          dustCloud.points.visible = !activeFloor.openSky;
          camState.x = activeFloor.spawn.x;
          camState.z = activeFloor.spawn.z;
          camState.yaw = activeFloor.spawn.yaw;
          camState.targetYaw = activeFloor.spawn.yaw;
          camState.pitch = activeFloor.spawn.pitch;
          camState.targetPitch = activeFloor.spawn.pitch;
          camState.walkPhase = 0;
          camState.stepPhase = FOOTSTEP_CADENCE_RAD * 0.65;
          savedPreHidePos = null;
          lastHidingWardrobeId = null;
          ghostState = createInitialGhostState(7.0);
          document.body.dataset.floorNumber = String(activeFloor.floorNumber);
        }

        // Update exit lightboxes when circuit breaker power state changes
        if (isPowerRestored !== lastPowerRestoredState) {
          lastPowerRestoredState = isPowerRestored;
          const exitLit = !activeFloor.breaker || isPowerRestored;
          for (const s of signRigs) {
            s.setLit?.(exitLit);
          }
        }

        // Live active colliders (opened doors & active hiding wardrobe removed cleanly)
        const liveColliders = buildActiveFloorColliders(activeFloor, openDoorSet, activeHideId);

        // Handle entering / exiting a slatted hiding wardrobe
        if (activeHideId !== lastHidingWardrobeId) {
          if (activeHideId) {
            const targetW = activeFloor.wardrobes.find((w) => w.id === activeHideId);
            if (targetW) {
              savedPreHidePos = { x: targetW.interactX, z: targetW.interactZ };
              camState.targetYaw = targetW.peekYaw;
              camState.targetPitch = -0.02;
            }
          } else if (savedPreHidePos) {
            const safeOut = resolveCircleWallCollision(
              savedPreHidePos.x,
              savedPreHidePos.z,
              0,
              0,
              PLAYER_RADIUS,
              liveColliders
            );
            camState.x = safeOut.x;
            camState.z = safeOut.z;
            savedPreHidePos = null;
          }
          lastHidingWardrobeId = activeHideId;
        }

        const hidingWardrobe = activeHideId
          ? activeFloor.wardrobes.find((w) => w.id === activeHideId) ?? null
          : null;

        // 1. Free-look keyboard turning & wardrobe peek yaw clamp
        const turnInput =
          (keys.has('arrowleft') || keys.has('q') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
        if (turnInput !== 0) {
          camState.targetYaw += turnInput * 2.05 * dt;
        }
        if (hidingWardrobe) {
          const deltaFromPeek = wrapAngleDelta(camState.targetYaw - hidingWardrobe.peekYaw);
          const clampedDelta = Math.max(-0.42, Math.min(0.42, deltaFromPeek));
          camState.targetYaw = hidingWardrobe.peekYaw + clampedDelta;
          camState.targetPitch = Math.max(-0.28, Math.min(0.22, camState.targetPitch));
        }

        const lookAlpha = 1 - Math.exp(-14 * dt);
        camState.yaw = THREE.MathUtils.lerp(camState.yaw, camState.targetYaw, lookAlpha);
        camState.pitch = THREE.MathUtils.lerp(camState.pitch, camState.targetPitch, lookAlpha);

        // 2. Movement (disabled while concealed inside wardrobe) + Sprint Stamina + Wall Sliding
        let isStationary = true;
        let isSprintingNow = false;
        if (hidingWardrobe) {
          camState.x = THREE.MathUtils.damp(camState.x, hidingWardrobe.insideX, 10, dt);
          camState.z = THREE.MathUtils.damp(camState.z, hidingWardrobe.insideZ, 10, dt);
          sprintStamina = Math.min(100, sprintStamina + 26 * dt);
        } else {
          const forwardInput =
            (keys.has('w') || keys.has('arrowup') ? 1 : 0) -
            (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
          const strafeInput = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
          const wantsMove = forwardInput !== 0 || strafeInput !== 0;
          const holdingShift = keys.has('shift');
          if (sprintExhausted && sprintStamina >= 18) {
            sprintExhausted = false;
          }
          isSprintingNow = wantsMove && holdingShift && !sprintExhausted && sprintStamina > 1;
          if (isSprintingNow) {
            sprintStamina = Math.max(0, sprintStamina - 28 * dt);
            if (sprintStamina <= 0.5) sprintExhausted = true;
          } else {
            sprintStamina = Math.min(100, sprintStamina + (wantsMove ? 14 : 22) * dt);
          }

          const moveSpeed = isSprintingNow ? 4.1 : 2.65;
          if (wantsMove) {
            const { dx, dz } = computeRelativeMoveDelta(forwardInput, strafeInput, camState.yaw, moveSpeed, dt);
            const prevX = camState.x;
            const prevZ = camState.z;
            const resolved = resolveCircleWallCollision(
              camState.x,
              camState.z,
              dx,
              dz,
              PLAYER_RADIUS,
              liveColliders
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
                lastFootstepVariant = ambientAudio.playRandomizedFootstep(lastFootstepVariant, 'main_corridor');
                reportFootstep?.(lastFootstepVariant);
              }
            }
          }
        }

        if (now - lastPlayerTelemetryPush >= 100) {
          lastPlayerTelemetryPush = now;
          reportPlayerTelemetry?.({
            pitch: camState.pitch,
            isStationary,
            isSprinting: isSprintingNow && !isStationary,
            stamina: sprintStamina,
          });
        }

        // Dynamic room / corridor location name & stairwell check
        const loc = detectFloorLocationName(activeFloor, camState.x, camState.z);
        const locKey = `${loc.label}|${loc.isAtStairwell}`;
        if (locKey !== lastReportedLocationKey) {
          lastReportedLocationKey = locKey;
          reportLocation?.(loc);
        }

        // 3. Evaluate sudden horror trigger envelope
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

        // 4. Advance 3D Pale-Shroud Ghost AI using this floor's live walls, doors & anchors
        const isEffectivelyHidden = Boolean(hidingWardrobe) && !(isFlashOn && chargePercent > 0);
        if (currForceGhostTick !== lastForceGhostTick) {
          lastForceGhostTick = currForceGhostTick;
          ghostState = createForcedAheadGhostState(
            camState.x,
            camState.z,
            camState.yaw,
            activeFloor.staticWallColliders,
            liveColliders
          );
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
          wallColliders: activeFloor.staticWallColliders,
          allColliders: liveColliders,
          cornerAnchors: activeFloor.ghostAnchors,
          isPlayerHidden: isEffectivelyHidden,
        });
        ghostState = ghostStep.state;

        const ghostVisible = ghostState.mode !== 'hidden' && ghostState.opacity > 0.03;
        paleGhost.group.visible = ghostVisible;
        if (ghostVisible) {
          paleGhost.group.position.set(ghostState.x, 0, ghostState.z);
          paleGhost.group.rotation.y = ghostState.yaw;
          paleGhost.setOpacity(ghostState.opacity);
          paleGhost.animate(
            elapsed,
            ghostState.peekAmount,
            ghostState.leanSign,
            ghostStep.gazeIntensity,
            ghostStep.beamHitIntensity,
            ghostState.beamSnapPulse
          );
        }

        if (ghostStep.justLitSnap) ghostSnapCount += 1;

        if (
          ghostStep.justManifested ||
          ghostStep.justFlickerStepped ||
          ghostStep.justLitSnap ||
          now - lastGhostTelemetryPush >= 120
        ) {
          lastGhostTelemetryPush = now;
          document.body.dataset.ghostMode = ghostState.mode;
          document.body.dataset.ghostGaze = ghostStep.gazeIntensity.toFixed(2);
          document.body.dataset.ghostSnapCount = String(ghostSnapCount);
          reportGhostTelemetry?.({
            mode: ghostState.mode,
            gazeIntensity: ghostStep.gazeIntensity,
            beamHitIntensity: ghostStep.beamHitIntensity,
            distance: ghostStep.distanceToPlayer,
            isStationary,
            encounterCount: ghostState.encounterCount,
            justManifested: ghostStep.justManifested,
            justFlickerStepped: ghostStep.justFlickerStepped,
            justLitSnap: ghostStep.justLitSnap,
          });
        }

        if (now - lastTelemetryPush > 180) {
          lastTelemetryPush = now;
          document.body.dataset.playerX = camState.x.toFixed(2);
          document.body.dataset.playerZ = camState.z.toFixed(2);
          document.body.dataset.playerYaw = camState.yaw.toFixed(2);
        }

        // 5. Camera Pose + Walk Bob + Tremor + Rooftop Sky / Rain
        const gazeShake = prefersReducedMotion ? 0 : ghostStep.gazeIntensity * 0.012;
        const shakeAmp = prefersReducedMotion ? 0 : triggerTrauma * triggerTrauma;
        const shakeYaw = shakeAmp * Math.sin(elapsed * 54) * 0.065 + Math.sin(elapsed * 47) * gazeShake;
        const shakePitch = shakeAmp * Math.cos(elapsed * 61) * 0.048 + Math.cos(elapsed * 53) * gazeShake;
        const shakeRoll = shakeAmp * Math.sin(elapsed * 43) * 0.055;
        const bobY = prefersReducedMotion || hidingWardrobe ? 0 : Math.sin(camState.walkPhase) * 0.024;
        const eyeY = hidingWardrobe ? 1.44 : 1.56 + bobY;

        const effYaw = camState.yaw + shakeYaw;
        const effPitch = camState.pitch + shakePitch;
        const cosPitch = Math.cos(effPitch);
        const dirX = -Math.sin(effYaw) * cosPitch;
        const dirY = Math.sin(effPitch);
        const dirZ = -Math.cos(effYaw) * cosPitch;

        camera.position.set(camState.x, eyeY, camState.z);
        _targetLook.set(camState.x + dirX * 5.0, eyeY + dirY * 5.0, camState.z + dirZ * 5.0);
        camera.lookAt(_targetLook);
        camera.rotation.z += shakeRoll;

        if (rooftopSky) {
          rooftopSky.update(elapsed, camState.x, camState.z, eyeY);
        }
        if (rainField) {
          const targetRain = activeFloor.openSky ? activeTheme.rainIntensity : 0.65;
          rainIntensitySmooth = THREE.MathUtils.damp(rainIntensitySmooth, targetRain, 2.5, dt);
          rainField.update(elapsed, camState.x, camState.z, rainIntensitySmooth);
        }

        const dtSinceBeat = hbLastAt > 0 ? Math.max(0, (Date.now() - hbLastAt) / 1000) : 99;
        const beatPulse = dtSinceBeat < 0.45 ? Math.exp(-dtSinceBeat * 11) : 0;
        const dreadFovNarrow = prefersReducedMotion
          ? 0
          : -hbTension * 4.2 - beatPulse * hbTension * 1.4 - ghostStep.gazeIntensity * 3.0;
        const targetFov =
          (hidingWardrobe ? 54 : baseFov) +
          dreadFovNarrow +
          (triggerState && !prefersReducedMotion ? triggerIntensity * triggerState.event.fovKick : 0);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
          camera.updateProjectionMatrix();
        }

        if (scene.fog instanceof THREE.FogExp2) {
          const themeFogScale = computeThemeFogScale(activeTheme, rainIntensitySmooth);
          const targetFogDensity =
            computeDynamicVoidFogDensity(fogConfig, 0, hbTension, beatPulse) * themeFogScale * 0.92;
          scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, targetFogDensity, 1 - Math.exp(-6 * dt));
        }

        // 6. Handheld 1999 Flashlight + Volumetric Beam + Dust
        const flashOutput = computeFlashlightOutput(chargePercent, isFlashOn, elapsed);
        const flashKin = stepFlashlightKinematics(flashlightState, {
          targetYaw: effYaw,
          targetPitch: effPitch,
          walkPhase: camState.walkPhase,
          isMoving: !isStationary,
          elapsedSec: elapsed,
          dt,
          effectiveOn: flashOutput.effectiveOn,
          heartbeatTension: hbTension,
          reducedMotion: prefersReducedMotion,
        });
        flashlightState = flashKin.state;

        camera.updateMatrixWorld(true);
        camera.matrixWorld.extractBasis(_camRight, _camUp, _camBack);
        _camForward.copy(_camBack).negate();

        handheldFlashlight.group.visible = !hidingWardrobe;
        const swayRight = (flashKin.originOffsetRight - 0.13) * 0.65;
        const swayUp = (flashKin.originOffsetUp + 0.08) * 0.65;
        const offRelaxDrop = isFlashOn ? 0 : -0.016;
        handheldFlashlight.group.position
          .copy(camera.position)
          .addScaledVector(_camRight, 0.195 + swayRight)
          .addScaledVector(_camUp, -0.092 + swayUp + offRelaxDrop)
          .addScaledVector(_camForward, 0.258);

        _flashDirScratch.set(flashKin.dirX, flashKin.dirY, flashKin.dirZ).normalize();
        _flashTarget.copy(camera.position).addScaledVector(_flashDirScratch, 6.5);
        handheldFlashlight.group.lookAt(_flashTarget);
        handheldFlashlight.group.updateMatrixWorld(true);

        handheldFlashlight.lensAnchor.getWorldPosition(_lensWorldPos);
        _beamDirScratch.subVectors(_flashTarget, _lensWorldPos).normalize();
        flashlight.position.copy(_lensWorldPos).addScaledVector(_beamDirScratch, -0.035);
        flashlight.target.position.copy(_flashTarget);
        flashlightSpill.position.copy(_lensWorldPos);
        flashlightSpill.target.position.copy(_flashTarget);

        const ghostFlashFlicker =
          ghostStep.justFlickerStepped || (ghostStep.gazeIntensity > 0.65 && Math.sin(elapsed * 41) > 0.88)
            ? 0.62
            : 1;
        const flashFlicker =
          ((triggerId === 'opera_whisper_flicker' || triggerId === 'door_404_hands') && triggerStrobe > 0.35
            ? 0.36
            : 1) * ghostFlashFlicker;
        const warmIntensityScale = flashKin.warmupFactor * flashOutput.intensityMultiplier * flashFlicker;

        flashlight.intensity = warmIntensityScale > 0.002 ? 29.0 * warmIntensityScale : 0;
        flashlightSpill.intensity = warmIntensityScale > 0.002 ? 4.8 * warmIntensityScale : 0;
        _flashColorScratch
          .copy(_flashNormalColor)
          .lerp(_flashDyingColor, Math.min(1, flashOutput.warmthShift + (1 - flashKin.warmupFactor) * 0.45));
        flashlight.color.copy(_flashColorScratch);
        flashlightSpill.color.copy(_flashColorScratch);
        handheldFlashlight.updateState(warmIntensityScale, _flashColorScratch, isFlashOn, dt);

        const activeRange = flashKin.warmupFactor > 0.01 ? 23.0 * flashOutput.rangeMultiplier : 0.1;
        flashlight.distance = activeRange;
        flashlightSpill.distance = flashKin.warmupFactor > 0.01 ? 13.5 * flashOutput.rangeMultiplier : 0.1;
        const primaryAngle = 0.68 * (prefersReducedMotion ? 1 : flashOutput.coneMultiplier);
        flashlight.angle = primaryAngle;
        flashlight.penumbra = 0.46 + (prefersReducedMotion ? 0 : flashOutput.flickerDip * 0.24);

        const coneScaleXY = prefersReducedMotion ? 1 : 0.92 + flashOutput.coneMultiplier * 0.08;
        volBeamMesh.position.copy(_lensWorldPos);
        volBeamMesh.lookAt(_flashTarget);
        volBeamMesh.scale.set(coneScaleXY, coneScaleXY, flashOutput.rangeMultiplier);
        volBeamMat.uniforms.uTime.value = elapsed;
        volBeamMat.uniforms.uColor.value.copy(_flashColorScratch);
        volBeamMat.uniforms.uCeilingY.value = activeFloor.openSky ? 99 : FLOOR_HEIGHT;
        volBeamMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          volBeamMat.uniforms.uOpacity.value,
          hidingWardrobe ? 0 : Math.min(0.18, 0.135 * warmIntensityScale),
          12,
          dt
        );
        volBeamMesh.visible = volBeamMat.uniforms.uOpacity.value > 0.003;

        volCoreMesh.position.copy(_lensWorldPos);
        volCoreMesh.lookAt(_flashTarget);
        volCoreMesh.scale.set(coneScaleXY, coneScaleXY, flashOutput.rangeMultiplier);
        volCoreMat.uniforms.uTime.value = elapsed * 1.15;
        volCoreMat.uniforms.uColor.value.copy(_flashColorScratch);
        volCoreMat.uniforms.uCeilingY.value = activeFloor.openSky ? 99 : FLOOR_HEIGHT;
        volCoreMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          volCoreMat.uniforms.uOpacity.value,
          hidingWardrobe ? 0 : Math.min(0.17, 0.125 * warmIntensityScale),
          14,
          dt
        );
        volCoreMesh.visible = volCoreMat.uniforms.uOpacity.value > 0.003;

        const dUniforms = dustCloud.material.uniforms;
        dUniforms.uTime.value = elapsed;
        dUniforms.uPixelRatio.value = renderer.getPixelRatio();
        dUniforms.uFlashPos.value.copy(_lensWorldPos);
        dUniforms.uFlashDir.value.copy(_beamDirScratch);
        dUniforms.uFlashColor.value.copy(_flashColorScratch);
        dUniforms.uFlashIntensity.value = warmIntensityScale;
        dUniforms.uFlashCosOuter.value = Math.cos(primaryAngle * 1.05);
        dUniforms.uFlashCosInner.value = Math.cos(primaryAngle * 0.42);
        dUniforms.uFlashRange.value = Math.min(15.5, activeRange * 0.72);
        dUniforms.uSweepVelocity.value = prefersReducedMotion ? 0 : flashKin.sweepIntensity;
        if (scene.fog instanceof THREE.FogExp2) dUniforms.uFogDensity.value = scene.fog.density;

        // Post-process params
        const lowBatWarn = computeLowBatteryWarningState(chargePercent, isFlashOn, elapsed);
        const postParams = computeHorrorPostParams({
          heartbeatTension: hbTension,
          ghostGazeIntensity: ghostStep.gazeIntensity,
          beamHitIntensity: ghostStep.beamHitIntensity,
          triggerIntensity,
          lowBatterySeverity: lowBatWarn.severity,
          cardiacOverloadRatio: overloadRatio,
        });
        if (bloomPass) {
          bloomPass.strength = THREE.MathUtils.damp(bloomPass.strength, postParams.bloomStrength, 8, dt);
          bloomPass.radius = THREE.MathUtils.damp(bloomPass.radius, postParams.bloomRadius, 8, dt);
          bloomPass.threshold = THREE.MathUtils.damp(bloomPass.threshold, postParams.bloomThreshold, 8, dt);
        }
        if (filmPass) {
          filmPass.uniforms.uTime.value = elapsed;
          filmPass.uniforms.uGrainAmount.value = THREE.MathUtils.damp(
            filmPass.uniforms.uGrainAmount.value,
            postParams.grainAmount,
            8,
            dt
          );
          filmPass.uniforms.uChromaShift.value = THREE.MathUtils.damp(
            filmPass.uniforms.uChromaShift.value,
            prefersReducedMotion ? postParams.chromaShift * 0.35 : postParams.chromaShift,
            10,
            dt
          );
          filmPass.uniforms.uVignetteStrength.value = THREE.MathUtils.damp(
            filmPass.uniforms.uVignetteStrength.value,
            postParams.vignetteStrength,
            8,
            dt
          );
          filmPass.uniforms.uLensWarp.value = THREE.MathUtils.damp(
            filmPass.uniforms.uLensWarp.value,
            prefersReducedMotion ? 0 : postParams.lensWarp,
            8,
            dt
          );
        }

        // 7. Animate Interactive Doors, Wardrobes, Keys, Circuit Breaker & Meters
        for (let i = 0; i < doorRigs.length; i++) {
          const dr = doorRigs[i];
          const isOpen = openDoorSet.has(dr.spec.id);
          const targetAngle = isOpen ? dr.spec.openAngle : 0;
          dr.currentAngle = THREE.MathUtils.damp(dr.currentAngle, targetAngle, 9, dt);
          dr.leafPivot.rotation.y = dr.currentAngle;
          if (dr.padlockGroup) {
            dr.padlockGroup.visible = !unlockedDoorSet.has(dr.spec.id);
          }
        }

        for (let i = 0; i < wardrobeRigs.length; i++) {
          const wr = wardrobeRigs[i];
          const isInside = activeHideId === wr.spec.id;
          // Slightly crack the slats when entering/peeking, otherwise shut flush
          const targetOpen = isInside ? 0.08 : 0;
          wr.openAmount = THREE.MathUtils.damp(wr.openAmount, targetOpen, 8, dt);
          wr.leftLeaf.rotation.y = -wr.openAmount;
          wr.rightLeaf.rotation.y = wr.openAmount;
        }

        if (breakerRig) {
          const targetLever = isPowerRestored ? -0.78 : 0.85;
          breakerRig.leverAngle = THREE.MathUtils.damp(breakerRig.leverAngle, targetLever, 11, dt);
          breakerRig.leverPivot.rotation.x = breakerRig.leverAngle;
          breakerRig.statusLightMat.color.setHex(isPowerRestored ? 0x45e88a : 0xff3b2f);
          breakerRig.statusLightMat.emissive.setHex(isPowerRestored ? 0x2fd67b : 0xff281b);
        }

        for (let i = 0; i < keyRigs.length; i++) {
          const kr = keyRigs[i];
          const collected = collectedKeySet.has(kr.spec.id);
          kr.group.visible = !collected;
          if (!collected) {
            kr.keyGroup.rotation.y = elapsed * 1.15 + i;
            kr.keyGroup.position.y = 0.66 + Math.sin(elapsed * 2.8 + i) * 0.025;
            (kr.glowRing.material as THREE.MeshBasicMaterial).opacity =
              0.36 + Math.sin(elapsed * 4.0 + i) * 0.16;
          }
        }

        // Batteries visibility & proximity
        for (let b = 0; b < batteryPickups.length; b++) {
          const item = batteryPickups[b];
          const isCollected = collectedSet.has(item.spec.id);
          item.rig.group.visible = !isCollected;
          item.rig.hitboxMesh.visible = !isCollected;
          if (!isCollected) {
            const isHighlighted = hoveredBatteryId === item.spec.id || lastReportedPickupId === item.spec.id;
            item.hoverScale = THREE.MathUtils.damp(item.hoverScale, isHighlighted ? 1.24 : 1.0, 10, dt);
            item.rig.glintRing.scale.setScalar(item.hoverScale);
            item.rig.glintMat.opacity = isHighlighted
              ? 0.72 + Math.sin(elapsed * 5.2 + b) * 0.14
              : 0.28 + Math.sin(elapsed * 3.2 + b * 1.4) * 0.14;
            item.rig.brassMat.emissiveIntensity = isHighlighted ? 2.1 : 0.78;
          }
        }
        if (hoveredBatteryId && collectedSet.has(hoveredBatteryId)) setHoveredBattery(null);

        // Proximity detection for all interactive objects on this floor
        const nearestBat = hidingWardrobe
          ? null
          : findNearestPickup(camState.x, camState.z, activeFloor.batteries, collectedSet, BATTERY_CONFIG.pickupRadius);
        const nearestBatId = nearestBat ? nearestBat.pickup.id : null;
        if (nearestBatId !== lastReportedPickupId) {
          lastReportedPickupId = nearestBatId;
          reportNearbyPickup(nearestBatId);
        }

        const nearestMeter = hidingWardrobe
          ? null
          : findNearestMeterBox(camState.x, camState.z, activeFloor.meters, METER_INTERACT_RADIUS);
        const nearestMeterId = nearestMeter ? nearestMeter.meter.id : null;
        if (nearestMeterId !== lastReportedMeterId) {
          lastReportedMeterId = nearestMeterId;
          reportNearbyMeter(nearestMeterId);
        }

        const nearestIntDoor = hidingWardrobe ? null : findNearestDoor(activeFloor, camState.x, camState.z, 2.05);
        const nearestIntDoorId = nearestIntDoor ? nearestIntDoor.id : null;
        if (nearestIntDoorId !== lastReportedInteractiveDoorId) {
          lastReportedInteractiveDoorId = nearestIntDoorId;
          reportNearbyInteractiveDoor?.(nearestIntDoorId);
        }

        const nearestKey = hidingWardrobe
          ? null
          : findNearestKey(activeFloor, camState.x, camState.z, collectedKeySet, 1.95);
        const nearestKeyId = nearestKey ? nearestKey.id : null;
        if (nearestKeyId !== lastReportedKeyId) {
          lastReportedKeyId = nearestKeyId;
          reportNearbyKey?.(nearestKeyId);
        }

        const nearBreaker = !hidingWardrobe && Boolean(findNearbyBreaker(activeFloor, camState.x, camState.z, 2.05));
        if (nearBreaker !== lastReportedNearBreaker) {
          lastReportedNearBreaker = nearBreaker;
          reportNearbyBreaker?.(nearBreaker);
        }

        const nearestW = hidingWardrobe ? null : findNearestWardrobe(activeFloor, camState.x, camState.z, 1.95);
        const nearestWId = nearestW ? nearestW.id : null;
        if (nearestWId !== lastReportedWardrobeId) {
          lastReportedWardrobeId = nearestWId;
          reportNearbyWardrobe?.(nearestWId);
        }

        // Story Note proximity
        const floorNote = getStoryNoteForFloor(activeFloor.floorNumber);
        const notePos = activeFloor.storyNotePos;
        const noteAvailable = Boolean(floorNote && notePos && !collectedNoteSet.has(floorNote.id));
        storyNoteRig.group.visible = noteAvailable;
        let nearestNoteId: string | null = null;
        if (noteAvailable && floorNote && notePos && !hidingWardrobe) {
          const noteDist = Math.hypot(notePos.x - camState.x, notePos.z - camState.z);
          if (noteDist <= 2.15) nearestNoteId = floorNote.id;
          storyNoteRig.glintMat.opacity = nearestNoteId
            ? 0.78 + Math.sin(elapsed * 5.0) * 0.14
            : 0.38 + Math.sin(elapsed * 2.8) * 0.14;
          storyNoteRig.paperMat.emissiveIntensity = nearestNoteId ? 0.95 : 0.48;
        }
        if (nearestNoteId !== lastReportedNoteId) {
          lastReportedNoteId = nearestNoteId;
          reportNearbyNote?.(nearestNoteId);
        }

        // Resident door knocking ([R]) proximity
        const nearestDoorHit = hidingWardrobe
          ? null
          : findNearestResidentDoorOnFloor(activeFloor, camState.x, camState.z, 2.25);
        const nearestDoorSuffix = nearestDoorHit ? nearestDoorHit.anchor.unitSuffix : null;
        if (nearestDoorSuffix !== lastReportedDoorSuffix) {
          lastReportedDoorSuffix = nearestDoorSuffix;
          reportNearbyDoor?.(nearestDoorSuffix);
        }

        // Animate Electric Meter Boxes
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
          entry.doorAngle = THREE.MathUtils.lerp(entry.doorAngle, isOpen ? 1.86 : 0, 1 - Math.exp(-8 * dt));
          entry.rig.doorPivot.rotation.y = entry.doorAngle;

          const isArcingHere = showArcSparks && m === closestMeterIdx;
          const spinSpeed = isArcingHere ? 28 * dt : 1.35 * dt;
          for (let dIdx = 0; dIdx < entry.rig.discs.length; dIdx++) {
            entry.rig.discs[dIdx].rotation.y += spinSpeed * (dIdx === 2 && isArcingHere ? -2.2 : 1);
          }

          entry.rig.ledMat.color.copy(isChecked ? _checkedLedColor : _uncheckedLedColor);
          entry.rig.ledMat.emissive.copy(isChecked ? _checkedLedColor : _uncheckedLedColor);
          entry.rig.ledMat.emissiveIntensity =
            (isChecked ? 1.4 : 2.1) + Math.sin(elapsed * 4.2 + m) * 0.55 + (isArcingHere ? triggerIntensity * 4.5 : 0);
          entry.rig.sparkGroup.visible = isArcingHere;
          if (isArcingHere) entry.rig.sparkGroup.rotation.z = elapsed * 24;
        }

        if (showArcSparks && meterRigs[closestMeterIdx]) {
          const arcSpec = meterRigs[closestMeterIdx].spec;
          arcLight.position.set(arcSpec.interactX, 1.54, arcSpec.interactZ);
          arcLight.intensity = 8.2 * (0.45 + triggerStrobe * 1.4);
          arcLight.distance = 6.2;
          arcLight.color.copy(_arcColor);
        } else if (ghostVisible && ghostState.opacity > 0.15) {
          const toPX = camState.x - ghostState.x;
          const toPZ = camState.z - ghostState.z;
          const len = Math.hypot(toPX, toPZ) || 1;
          arcLight.position.set(ghostState.x + (toPX / len) * 0.72, 1.48, ghostState.z + (toPZ / len) * 0.72);
          arcLight.intensity = 2.15 * ghostState.opacity;
          arcLight.distance = 3.8;
          arcLight.color.setHex(0x9ac6b8);
        } else {
          arcLight.intensity = 0;
        }

        // 8. Dynamic 4-PointLight Lamp Pooling (assign 4 nearest ceiling lamps around player)
        if (lampRigs.length > 0) {
          const sortedLamps = [...lampRigs].sort(
            (a, b) =>
              (a.x - camState.x) * (a.x - camState.x) +
              (a.z - camState.z) * (a.z - camState.z) -
              ((b.x - camState.x) * (b.x - camState.x) + (b.z - camState.z) * (b.z - camState.z))
          );
          for (let i = 0; i < pooledLights.length; i++) {
            const targetLamp = sortedLamps[Math.min(i, sortedLamps.length - 1)];
            pooledLights[i].position.x = THREE.MathUtils.damp(pooledLights[i].position.x, targetLamp.x, 5, dt);
            pooledLights[i].position.y = FLOOR_HEIGHT - 0.48;
            pooledLights[i].position.z = THREE.MathUtils.damp(pooledLights[i].position.z, targetLamp.z, 5, dt);
          }
        }

        const timeSinceStomp = (Date.now() - stompTs) / 1000;
        const stompBoost = timeSinceStomp >= 0 && timeSinceStomp < 2.4 ? Math.max(0, 1 - timeSinceStomp / 2.4) : 0;
        const subtleHumFlicker = 0.92 + Math.sin(elapsed * 19) * 0.04 + Math.sin(elapsed * 3.1) * 0.04;
        // Restoring the floor circuit breaker lifts dim blackout floors noticeably!
        const breakerLift = activeFloor.breaker && isPowerRestored ? 1.45 : 1.0;

        const isTabooRedHold =
          currTaboo?.type === 'red_light_freeze' && (currTaboo.phase === 'grace' || currTaboo.phase === 'enforce');
        const isTabooAwaitStomp =
          currTaboo?.type === 'red_light_freeze' && currTaboo.phase === 'await_stomp';

        if (isTabooRedHold) {
          const redThrob = 0.78 + Math.sin(elapsed * 6.5) * 0.22;
          pooledLights.forEach((pl) => {
            pl.color.copy(_crimsonColor);
            pl.intensity = 4.6 * redThrob;
          });
          for (const l of lampRigs) l.rig.bulbMat.emissive.copy(_crimsonColor);
        } else if (isTabooAwaitStomp) {
          pooledLights.forEach((pl) => {
            pl.color.copy(themeLampBase);
            pl.intensity = 0.08;
          });
          for (const l of lampRigs) l.rig.bulbMat.emissive.setHex(0x160a08);
        } else if (triggerId === 'red_light_surge' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.45));
          const surge = 0.52 + triggerStrobe * 0.95;
          pooledLights.forEach((pl) => {
            pl.color.copy(_lampColorScratch);
            pl.intensity = 4.5 * surge;
          });
          for (const l of lampRigs) l.rig.bulbMat.emissive.copy(_lampColorScratch);
        } else {
          const baseIntensity = (1.95 + stompBoost * 2.2) * subtleHumFlicker * themeLampScale * breakerLift;
          pooledLights.forEach((pl, idx) => {
            pl.color.copy(idx === 3 ? themeStairColor : themeLampBase);
            pl.intensity = baseIntensity;
          });
          for (const l of lampRigs) {
            l.rig.bulbMat.emissive.copy(l.isStairwell ? themeStairColor : themeLampBase);
          }
        }

        // Dark-adaptation ambient lift when flashlight is off (e.g. hiding in wardrobe or conserving battery)
        const wantsDarkAdapt = !isFlashOn || flashOutput.effectiveOn === false;
        ambientAdaptSmooth = THREE.MathUtils.damp(ambientAdaptSmooth, wantsDarkAdapt ? 1 : 0, wantsDarkAdapt ? 1.6 : 9.0, dt);
        if (ambientAdaptSmooth > 0.001 && !isTabooRedHold && !isTabooAwaitStomp) {
          const adaptScale = ambientAdaptSmooth * themeLampScale;
          pooledLights.forEach((pl) => {
            pl.intensity += adaptScale * 2.2;
          });
          hemiLight.intensity = 0.11 + adaptScale * 0.16;
        } else {
          hemiLight.intensity = isTabooRedHold ? 0.16 : 0.11;
        }
      }

      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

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
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      delete document.body.dataset.playerX;
      delete document.body.dataset.playerZ;
      delete document.body.dataset.playerYaw;
      delete document.body.dataset.floorNumber;
      delete document.body.dataset.ghostMode;
      delete document.body.dataset.ghostGaze;
      delete document.body.dataset.ghostSnapCount;
      delete document.body.dataset.postPipeline;
      delete document.body.dataset.dustCount;
      delete document.body.dataset.lookSpikesRejected;
      delete document.body.dataset.flashlightModel;

      disposeCurrentFloor();
      disposeObjectTree(paleGhost.group);
      disposeObjectTree(storyNoteRig.group);
      disposeObjectTree(handheldFlashlight.group);
      volBeamGeo.dispose();
      volBeamMat.dispose();
      volCoreGeo.dispose();
      volCoreMat.dispose();
      dustCloud.points.geometry.dispose();
      dustCloud.material.dispose();
      sharedMats.forEach((m) => m.dispose());
      composer?.dispose();
      bloomPass?.dispose();
      filmPass?.dispose();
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
