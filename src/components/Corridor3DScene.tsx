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
  createDoor404Group,
  createHandheldFlashlightGroup,
  createMeterBoxGroup,
  createPaleGhostGroup,
  createRedShoesGroup,
} from '../scene/corridorModels';
import { createCorridorTextures } from '../scene/corridorTextures';
import { buildFloorDressing, buildDressingColliders, createRainField, type DressingRig, type RainFieldRig } from '../scene/floorDressing';
import { computeThemeFogScale, getFloorTheme, type FloorTheme } from '../scene/floorTheme';
import { createRooftopSky, type RooftopSkyRig } from '../scene/rooftopSky';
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
  computeLowBatteryWarningState,
  findNearestPickup,
  INITIAL_BATTERY_PICKUPS,
} from '../utils/batteryEngine';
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
  ALL_COLLIDERS,
  clampToWalkableFloor,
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
import type { RadarTelemetryPayload } from '../utils/radarMapEngine';
import { setPlayerPose } from '../utils/playerPoseStore';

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

interface Corridor3DSceneProps {
  paused: boolean;
  flashlightOn: boolean;
  /** 当前楼层（1..7），驱动主题染色、装饰组与天台/雨幕 */
  floorNumber?: number;
  openMeterIds: readonly string[];
  checkedMeterIds: readonly string[];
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
  onZoneChange: (zone: FloorZoneId) => void;
  onVoidProximityChange?: (proximity: number) => void;
  onFootstep?: (variant: FootstepVariant) => void;
  onGhostTelemetry?: (payload: GhostTelemetryPayload) => void;
  radarTelemetryRef?: React.MutableRefObject<RadarTelemetryPayload>;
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
 * Full-bleed Three.js expanded 1999 1F residential floor:
 * 26m elongated main spine + 4 staggered multi-corner branches (SW 101-102, East 103 Stairwell,
 * NW 104-105 Laundry Turn, NE 106-107 Water-Meter Turn), darker pitch-black void fog,
 * 4 meter checkpoints, 10 batteries, and a procedural East Asian Onryo 3D female ghost.
 */
export const Corridor3DScene: React.FC<Corridor3DSceneProps> = ({
  paused,
  flashlightOn,
  floorNumber = 1,
  openMeterIds,
  checkedMeterIds,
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
  onZoneChange,
  onVoidProximityChange,
  onFootstep,
  onGhostTelemetry,
  radarTelemetryRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    paused,
    flashlightOn,
    floorNumber,
    openMeterSet: new Set(openMeterIds),
    checkedMeterSet: new Set(checkedMeterIds),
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
    onZoneChange,
    onVoidProximityChange,
    onFootstep,
    onGhostTelemetry,
    radarTelemetryRef,
  });

  useEffect(() => {
    propsRef.current = {
      paused,
      flashlightOn,
      floorNumber,
      openMeterSet: new Set(openMeterIds),
      checkedMeterSet: new Set(checkedMeterIds),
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
      onZoneChange,
      onVoidProximityChange,
      onFootstep,
      onGhostTelemetry,
      radarTelemetryRef,
    };
  }, [
    paused,
    flashlightOn,
    floorNumber,
    openMeterIds,
    checkedMeterIds,
    stompTimestamp,
    activeTrigger,
    heartbeatTension,
    cardiacOverloadRatio,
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
    radarTelemetryRef,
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
    // three r187 removed PCFSoftShadowMap; PCFShadowMap is the soft-filtered default now.
    renderer.shadowMap.type = THREE.PCFShadowMap;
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

    // ================= 楼层主题（Floor Theme） =================
    // 1F 常规 → 3F 断电 → 5F 白事 → 7F 天台：同一套碰撞/墙体数据，
    // 仅通过染色、灯光、雾与程序化装饰组区分楼层。
    let activeTheme: FloorTheme = getFloorTheme(propsRef.current.floorNumber);
    let dressingRig: DressingRig | null = null;
    let rooftopSky: RooftopSkyRig | null = null;
    let rainField: RainFieldRig | null = null;
    let rainIntensitySmooth = activeTheme.rainIntensity;

    // 主题雾色 / 背景（7F 深夜蓝，其余楼层保持接近纯黑的虚空）
    scene.background = new THREE.Color(activeTheme.fogColor);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.setHex(activeTheme.fogColor);
    }
    renderer.toneMappingExposure = activeTheme.exposure;

    // ================= EXPANDED 26M MULTI-CORNER ARCHITECTURE =================
    // Wet PBR roughness maps: glossy wet puddles on dry terrazzo + glossy green enamel dado vs matte plaster
    const floorMat = new THREE.MeshStandardMaterial({
      color: activeTheme.floorTint,
      map: textures.terrazzoMap,
      bumpMap: textures.terrazzoBump,
      bumpScale: 0.015,
      roughnessMap: textures.terrazzoRoughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.35,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: activeTheme.ceilTint,
      roughness: 0.94,
      metalness: 0.04,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: activeTheme.wallTint,
      map: textures.wallMap,
      bumpMap: textures.wallBump,
      bumpScale: 0.02,
      roughnessMap: textures.wallRoughnessMap,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 1.15,
    });
    // 天台女儿墙：裸露混凝土（程序化混凝土贴图），不复用走廊的墨绿墙裙
    const parapetMat = new THREE.MeshStandardMaterial({
      color: 0x8a8f8a,
      map: textures.concreteMap,
      bumpMap: textures.concreteBump,
      bumpScale: 0.02,
      roughness: 0.95,
      metalness: 0.04,
    });

    const enablePropShadows = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (mat && mat.transparent && (!mat.depthWrite || mat.opacity < 0.35)) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
      });
    };

    // ================= 楼层外壳（可随楼层热重建） =================
    // 1F–6F 是 3.2m 高墙 + 天花板；7F 天台换成 1.05m 女儿墙 + 无天花板。
    // 碰撞体始终来自 floorLayout，外壳只是视觉表现，因此重建不影响玩法。
    // 装饰家具（煤炉/水缸/香案/水箱/天线）额外生成 AABB，避免玩家穿模走过。
    const shellGroup = new THREE.Group();
    scene.add(shellGroup);

    let activeColliders = ALL_COLLIDERS;
    const rebuildColliders = (theme: FloorTheme) => {
      activeColliders = [...ALL_COLLIDERS, ...buildDressingColliders(theme.dressing)];
    };
    rebuildColliders(activeTheme);

    const disposeGroup = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mat = Array.isArray(obj.material) ? obj.material : [obj.material];
          mat.forEach((m) => {
            if (!m) return;
            // 共享的楼层材质（floorMat/ceilMat/wallMat）由外层统一释放
            if (m === floorMat || m === ceilMat || m === wallMat || m === parapetMat) return;
            m.dispose();
          });
        }
      });
      root.clear();
    };

    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1d211b, roughness: 0.92 });
    const beamGroup = new THREE.Group();
    scene.add(beamGroup);

    const buildShell = (theme: FloorTheme) => {
      disposeGroup(shellGroup);
      floorMat.color.setHex(theme.floorTint);
      ceilMat.color.setHex(theme.ceilTint);
      wallMat.color.setHex(theme.wallTint);

      for (const slab of FLOOR_SLABS) {
        const fGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
        scaleFloorPlaneUVs(fGeo, slab.width, slab.depth);
        const floorMesh = new THREE.Mesh(fGeo, floorMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set(slab.centerX, 0, slab.centerZ);
        floorMesh.receiveShadow = true;
        shellGroup.add(floorMesh);

        // 7F 天台：掀掉天花板，露出夜空穹顶
        if (!theme.openSky) {
          const cMesh = new THREE.Mesh(new THREE.PlaneGeometry(slab.width, slab.depth), ceilMat);
          cMesh.rotation.x = Math.PI / 2;
          cMesh.position.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
          shellGroup.add(cMesh);
        }
      }

      for (const seg of FLOOR_WALLS) {
        const dx = seg.x2 - seg.x1;
        const dz = seg.z2 - seg.z1;
        const len = Math.hypot(dx, dz);
        const thick = seg.thickness ?? WALL_THICKNESS;
        const wallHeight = theme.openSky ? 1.05 : FLOOR_HEIGHT;
        const wGeo = new THREE.BoxGeometry(len + thick, wallHeight, thick);
        scaleWallBoxUVs(wGeo, len + thick, thick);
        if (theme.openSky) {
          // 女儿墙用混凝土贴图，按实际尺寸铺贴，避免拉伸
          const uv = wGeo.attributes.uv;
          const rep = Math.max(0.4, len / 2.6);
          for (let i = 0; i < uv.count; i++) {
            uv.setXY(i, uv.getX(i) * rep, uv.getY(i) * Math.max(0.4, wallHeight / 1.4));
          }
          uv.needsUpdate = true;
        }
        const wallMesh = new THREE.Mesh(wGeo, theme.openSky ? parapetMat : wallMat);
        // 天台女儿墙顶部需要一条压顶线脚，避免看起来像被截断的墙
        wallMesh.position.set((seg.x1 + seg.x2) / 2, wallHeight / 2, (seg.z1 + seg.z2) / 2);
        wallMesh.rotation.y = -Math.atan2(dz, dx);
        wallMesh.castShadow = !theme.openSky;
        wallMesh.receiveShadow = true;
        shellGroup.add(wallMesh);

        if (theme.openSky) {
          const coping = new THREE.Mesh(
            new THREE.BoxGeometry(len + thick + 0.08, 0.07, thick + 0.08),
            parapetMat
          );
          coping.position.set((seg.x1 + seg.x2) / 2, wallHeight + 0.035, (seg.z1 + seg.z2) / 2);
          coping.rotation.y = -Math.atan2(dz, dx);
          shellGroup.add(coping);
        }
      }
    };

    buildShell(activeTheme);

    // Concrete transverse ceiling beams across the elongated spine & all four staggered wings
    const buildBeams = (theme: FloorTheme) => {
      // 重建前释放旧横梁几何（beamMat 为共享材质，不在此处释放）
      beamGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      beamGroup.clear();
      // 7F 天台没有天花板，横梁一并取消
      if (theme.openSky) return;
      const addBeam = (x: number, z: number, width: number, depth: number) => {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, depth), beamMat);
        beam.position.set(x, FLOOR_HEIGHT - 0.11, z);
        beamGroup.add(beam);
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
    };
    buildBeams(activeTheme);

    // ================= COMPOSITE 1999 RESIDENTIAL HERO PROPS =================
    // 1. Door 404 + Red Shoes at far north end of elongated main corridor (z = -19.28)
    const door404 = createDoor404Group(textures);
    door404.group.position.set(0, 0, -19.28);
    enablePropShadows(door404.group);
    scene.add(door404.group);

    const redShoes = createRedShoesGroup(textures);
    redShoes.baseZ = -18.42;
    redShoes.group.position.set(-0.26, 0, redShoes.baseZ);
    enablePropShadows(redShoes.group);
    scene.add(redShoes.group);

    // 2. Seven multi-unit residential iron security doors across all 4 staggered branches
    const residentDoorGroup = new THREE.Group();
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
      enablePropShadows(doorMesh);
      residentDoorGroup.add(doorMesh);
    }
    scene.add(residentDoorGroup);

    // 3. South Foyer details: green mailbox bank, bulletin board, locked iron gate
    // 7F 天台没有单元门厅，统一挂在 foyerPropGroup 下以便按楼层隐藏。
    const foyerPropGroup = new THREE.Group();
    scene.add(foyerPropGroup);

    const mailboxBank = createMailboxBankGroup(textures);
    mailboxBank.position.set(-2.6, 0, 3.45);
    mailboxBank.rotation.y = Math.PI / 2;
    enablePropShadows(mailboxBank);
    foyerPropGroup.add(mailboxBank);

    const bulletinBoard = createBulletinBoardGroup(textures);
    bulletinBoard.position.set(2.58, 1.56, 3.45);
    bulletinBoard.rotation.y = -Math.PI / 2;
    enablePropShadows(bulletinBoard);
    foyerPropGroup.add(bulletinBoard);

    const foyerGate = createFoyerIronGateGroup();
    foyerGate.position.set(0, 0, 6.48);
    enablePropShadows(foyerGate);
    foyerPropGroup.add(foyerGate);

    // 4. Hallway clutter piles matched 1:1 with OBSTACLE_COLLIDERS across all wings
    const swCrates = createClutterCratesGroup(textures, false);
    swCrates.position.set(-5.5, 0, 0.34);
    enablePropShadows(swCrates);
    scene.add(swCrates);

    const swBike = createVintageBicycleGroup(textures);
    swBike.position.set(-8.0, 0, 0.44);
    enablePropShadows(swBike);
    scene.add(swBike);

    const eastBoxes = createClutterCratesGroup(textures, true);
    eastBoxes.position.set(7.6, 0, 0.5);
    enablePropShadows(eastBoxes);
    scene.add(eastBoxes);

    const nwCrates = createClutterCratesGroup(textures, false);
    nwCrates.position.set(-5.7, 0, -9.24);
    enablePropShadows(nwCrates);
    scene.add(nwCrates);

    const neBike = createVintageBicycleGroup(textures);
    neBike.position.set(4.2, 0, -15.22);
    neBike.rotation.y = Math.PI;
    enablePropShadows(neBike);
    scene.add(neBike);

    const neCrates = createClutterCratesGroup(textures, true);
    neCrates.position.set(9.35, 0, -9.05);
    enablePropShadows(neCrates);
    scene.add(neCrates);

    // 5. Four Seamless Endless Darkness Void Extensions (zero dead-end clipping)
    const stairwell = createStairwellAssemblyGroup(textures);
    stairwell.position.set(7.7, 0, -2.0);
    enablePropShadows(stairwell);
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
      enablePropShadows(rig.group);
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

    // ================= 楼层主题装饰组 / 天台夜空 / 雨幕 =================
    // 纯装饰层：不参与碰撞、不改动电表与电池交互点，只负责让每一层「长得不一样」。
    // 升楼时热重建，避免整层几何重新挂载导致的卡顿与状态丢失。
    const dressingGroup = new THREE.Group();
    scene.add(dressingGroup);

    const buildDressing = (theme: FloorTheme) => {
      if (dressingRig) {
        // 装饰组挂在 dressingGroup 下，必须先摘掉再释放，否则会留下用已释放缓冲区的空组
        dressingGroup.remove(dressingRig.group);
        dressingRig.dispose();
        dressingRig = null;
      }
      dressingRig = buildFloorDressing(theme.dressing, textures);
      dressingGroup.add(dressingRig.group);
    };

    const buildSky = (theme: FloorTheme) => {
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
      if (theme.openSky) {
        rooftopSky = createRooftopSky();
        scene.add(rooftopSky.group);
        rainField = createRainField();
        scene.add(rainField.points);
      }
    };

    buildDressing(activeTheme);
    buildSky(activeTheme);

    // 天台楼梯间出屋面小屋：7F 的 404 铁门必须有实体依托，否则会悬在 1.05m 女儿墙之上。
    // 只在 openSky 楼层构建，1F–6F 完全不参与。
    let stairPenthouse: THREE.Group | null = null;
    const buildStairPenthouse = (theme: FloorTheme) => {
      if (stairPenthouse) {
        scene.remove(stairPenthouse);
        disposeGroup(stairPenthouse);
        stairPenthouse = null;
      }
      if (!theme.openSky) return;

      const group = new THREE.Group();
      const shellMat = parapetMat.clone();
      shellMat.color.setHex(0x7d827e);

      // 主廊北端：宽 4.6m、进深 2.2m、高 3.2m 的楼梯间小屋
      const W = 4.6;
      const D = 2.2;
      const H = 3.2;
      const cz = -19.4 + D / 2;

      const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.2), shellMat);
      back.position.set(0, H / 2, -19.4 - 0.1 + 0.02);
      group.add(back);

      [-W / 2 + 0.1, W / 2 - 0.1].forEach((sx) => {
        const side = new THREE.Mesh(new THREE.BoxGeometry(0.2, H, D), shellMat);
        side.position.set(sx, H / 2, cz);
        group.add(side);
      });

      const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.16, D + 0.3), shellMat);
      roof.position.set(0, H + 0.08, cz);
      group.add(roof);

      // 正面留出门洞（404 铁门宽约 1.46m），用两段墙夹住
      const doorW = 1.6;
      const sideSpan = (W - doorW) / 2;
      [-1, 1].forEach((sign) => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(sideSpan, H, 0.2), shellMat);
        pier.position.set(sign * (doorW / 2 + sideSpan / 2), H / 2, cz + D / 2 - 0.1);
        group.add(pier);
      });
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW, H - 2.6, 0.2), shellMat);
      lintel.position.set(0, 2.6 + (H - 2.6) / 2, cz + D / 2 - 0.1);
      group.add(lintel);

      // 屋顶铁栏杆 + 一根落水管，避免纯方盒子
      const railMat = new THREE.MeshStandardMaterial({
        color: 0x3a4440,
        roughness: 0.6,
        metalness: 0.62,
      });
      for (let i = 0; i < 9; i++) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6), railMat);
        post.position.set(-W / 2 + 0.2 + i * ((W - 0.4) / 8), H + 0.41, cz - D / 2 + 0.16);
        group.add(post);
      }
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.035, 0.035), railMat);
      topRail.position.set(0, H + 0.66, cz - D / 2 + 0.16);
      group.add(topRail);

      const downpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, H, 8), railMat);
      downpipe.position.set(W / 2 - 0.06, H / 2, cz + D / 2 + 0.06);
      group.add(downpipe);

      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      scene.add(group);
      stairPenthouse = group;
    };

    buildStairPenthouse(activeTheme);

    // 天台没有住户门与门厅，但保留 404 铁门作为「楼梯间出口」，红绣花鞋留在门口。
    residentDoorGroup.visible = !activeTheme.openSky;
    foyerPropGroup.visible = !activeTheme.openSky;
    for (const l of lamps) {
      l.rig.group.visible = !activeTheme.openSky;
    }
    // ================= 1999 ANALOG GPU FLOATING DUST POINT CLOUD (420 motes across 6 zones) =================
    const dustCloud = createCorridorDustPointCloud(DUST_PARTICLE_COUNT);
    dustCloud.material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    // 天台用雨幕取代走廊浮尘：否则近处浮尘在夜空背景上会变成一团团白斑
    dustCloud.points.visible = !activeTheme.openSky;
    scene.add(dustCloud.points);

    // ================= DARKER NOCTURNAL HORROR LIGHTING RIG (<= 5 PointLights) =================
    const hemiLight = new THREE.HemisphereLight(activeTheme.hemiColor, 0x050706, 0.09);
    scene.add(hemiLight);

    const dirKey = new THREE.DirectionalLight(0xc29862, 0.07);
    dirKey.position.set(1.8, 4.8, 3.0);
    dirKey.target.position.set(-0.5, 0.8, -6.2);
    dirKey.castShadow = false;
    scene.add(dirKey, dirKey.target);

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

    // 楼层主题灯光基线：染色 + 亮度倍率（3F 断电层整体压到 34%）
    const themeLampBase = _themeLampColor.setHex(activeTheme.lampColor);
    let themeLampScale = activeTheme.lampIntensity;
    const themeStairColor = new THREE.Color();
    const applyThemeLightColors = (theme: FloorTheme) => {
      themeLampBase.setHex(theme.lampColor);
      themeLampScale = theme.lampIntensity;
      if (theme.openSky) {
        themeStairColor.copy(_moonlightColor);
      } else if (theme.floor >= 5) {
        themeStairColor.copy(_crimsonColor).lerp(_moonlightColor, 0.55);
      } else {
        themeStairColor.copy(_moonlightColor);
      }
    };
    applyThemeLightColors(activeTheme);
    foyerLight.color.copy(themeLampBase);
    activeSpineLight.color.copy(themeLampBase);
    branchLight.color.copy(themeLampBase);
    eastStairLight.color.copy(themeStairColor);

    // Single real-time shadow caster: 1999 iron-shell tungsten flashlight with concentric reflector cookie
    const handheldFlashlight = createHandheldFlashlightGroup(textures);
    scene.add(handheldFlashlight.group);
    document.body.dataset.flashlightModel = 'visible';

    const flashlight = new THREE.SpotLight(0xffe9be, 28.0, 22.5, Math.PI / 4.35, 0.48, 1.32);
    flashlight.map = textures.flashlightCookieMap;
    flashlight.position.copy(camera.position);
    flashlight.target.position.set(0, 1.4, -2.5);
    if (!isSoftwareGl) {
      flashlight.castShadow = true;
      flashlight.shadow.mapSize.set(1024, 1024);
      flashlight.shadow.camera.near = 0.14;
      flashlight.shadow.camera.far = 22.5;
      flashlight.shadow.bias = -0.0004;
      flashlight.shadow.normalBias = 0.025;
      flashlight.shadow.focus = 1;
    }
    scene.add(flashlight, flashlight.target);

    // Wide soft peripheral bezel spill light (non-shadow-casting, adds realistic close-range bounce)
    const flashlightSpill = new THREE.SpotLight(0xffe0aa, 4.6, 13.5, Math.PI / 2.65, 0.92, 1.65);
    flashlightSpill.castShadow = false;
    flashlightSpill.position.copy(camera.position);
    flashlightSpill.target.position.set(0, 1.4, -2.5);
    scene.add(flashlightSpill, flashlightSpill.target);

    // Dual-shell coaxial volumetric flashlight shafts sized to match the 3D flashlight lens radius (0.023m)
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

    // Hardware-GPU 1999 analog-film post-processing pipeline (half-res Bloom -> OutputPass -> Film/Chroma)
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
          // Safety net: clamp into the nearest walkable slab first so a bad debug
          // coordinate can never strand the player outside the map. Inset by the player
          // radius so the wall-collision solver cannot then push the body through a wall.
          const clamped = clampToWalkableFloor(parts[0], parts[1]);
          const safe = resolveCircleWallCollision(clamped.x, clamped.z, 0, 0, PLAYER_RADIUS, activeColliders);
          const reClamped = clampToWalkableFloor(safe.x, safe.z);
          spawnX = reClamped.x;
          spawnZ = reClamped.z;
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

    let flashlightState: FlashlightKinematicState = createInitialFlashlightState(
      camState.yaw,
      camState.pitch,
      propsRef.current.flashlightOn && propsRef.current.batteryPercent > 0
    );

    let ghostState: GhostRuntimeState = forceGhostOnStart
      ? createForcedAheadGhostState(camState.x, camState.z, camState.yaw)
      : createInitialGhostState(6.2);
    let lastForceGhostTick = propsRef.current.forceGhostTick;
    let lastGhostTelemetryPush = 0;
    let ghostSnapCount = 0;
    // 0 = flashlight fully lit, 1 = fully dark. Drives ambient "dark adaptation" so
    // switching the flashlight off fades into a dim amber corridor instead of pure black.
    let ambientAdaptSmooth = 0;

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
    document.body.dataset.ghostBeamHit = '0.00';
    document.body.dataset.ghostSnapCount = '0';
    document.body.dataset.postPipeline = composer ? 'composer' : 'direct';
    document.body.dataset.postChroma = '0.00090';
    document.body.dataset.dustCount = String(dustCloud.count);
    document.body.dataset.flashSweepSpeed = '0.00';
    document.body.dataset.flashWarmup = flashlightState.warmupFactor.toFixed(2);
    document.body.dataset.lookSpikesRejected = '0';

    const isPointerLocked = () => document.pointerLockElement === renderer.domElement;

    const setDefaultCursor = () => {
      renderer.domElement.style.cursor = hoveredBatteryId ? 'pointer' : 'grab';
    };
    const requestLookLock = () => {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof (p as Promise<void>).catch === 'function') {
          // Rejected (e.g. fired too soon after Esc) — drag-to-look remains the fallback.
          (p as Promise<void>).catch(() => undefined);
        }
      } catch {
        // Pointer lock unavailable — drag-to-look fallback stays active.
      }
    };

    const cancelActiveDrag = () => {
      if (activePointerId !== null) {
        try {
          if (renderer.domElement.hasPointerCapture?.(activePointerId)) {
            renderer.domElement.releasePointerCapture?.(activePointerId);
          }
        } catch {
          // Ignore release errors if the pointer was already released.
        }
      }
      isDragging = false;
      activePointerId = null;
      setDefaultCursor();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.paused || e.button !== 0) return;
      if (isPointerLocked()) {
        // While locked the cursor is hidden at screen centre, so pick up whatever the
        // crosshair is pointing at instead of the (meaningless) click coordinates.
        const clickedId = raycastBatteryAt(window.innerWidth / 2, window.innerHeight / 2);
        if (clickedId) propsRef.current.onCollectPickup?.(clickedId);
        return;
      }
      // Track press for two interpretations: a tiny stationary release = click (lock),
      // a moved release = drag-to-look. We deliberately do NOT lock here, otherwise the
      // drag gesture would be swallowed by pointer lock.
      isDragging = true;
      activePointerId = e.pointerId;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      try {
        renderer.domElement.setPointerCapture?.(e.pointerId);
      } catch {
        // Pointer capture may fail for synthetic events; window listeners still guard it.
      }
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.paused) {
        if (isDragging) cancelActiveDrag();
        return;
      }
      if (isPointerLocked()) {
        // Reject Chromium's OS-cursor recentre warps that would otherwise flip the camera.
        const filtered = sanitizePointerLockMove(
          pointerLockFilter,
          e.movementX,
          e.movementY,
          performance.now()
        );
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
          // Stationary click on empty space: lock the pointer for mouselook.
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
      // Explicit release gesture when pointer is already locked; from an unlocked state
      // a double-click is harmless (the first click may have just requested the lock).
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
      // Reset the warp filter on every lock transition so Chromium's initial centre-warp
      // events are discarded, and drop any drag state that the lock just invalidated.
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
      if (composer) {
        composer.setSize(w, h);
      }
      if (bloomPass) {
        bloomPass.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      }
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
        floorNumber: currentFloor,
        openMeterSet,
        checkedMeterSet,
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
        onZoneChange: reportZone,
        onVoidProximityChange: reportVoidProximity,
        onFootstep: reportFootstep,
        onGhostTelemetry: reportGhostTelemetry,
      } = propsRef.current;

      if (!isPaused) {
        elapsed += dt;

        // 0. 楼层主题热切换：升楼时重建外壳 / 横梁 / 装饰 / 天空与雨幕
        if (currentFloor !== activeTheme.floor) {
          activeTheme = getFloorTheme(currentFloor);
          buildShell(activeTheme);
          buildBeams(activeTheme);
          buildDressing(activeTheme);
          buildSky(activeTheme);
          buildStairPenthouse(activeTheme);
          rebuildColliders(activeTheme);
          rainIntensitySmooth = activeTheme.rainIntensity;
          floorMat.color.setHex(activeTheme.floorTint);
          ceilMat.color.setHex(activeTheme.ceilTint);
          wallMat.color.setHex(activeTheme.wallTint);
          hemiLight.color.setHex(activeTheme.hemiColor);
          renderer.toneMappingExposure = activeTheme.exposure;
          scene.background = new THREE.Color(activeTheme.fogColor);
          if (scene.fog instanceof THREE.FogExp2) {
            scene.fog.color.setHex(activeTheme.fogColor);
          }
          applyThemeLightColors(activeTheme);
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(themeLampBase);
          }
          // 天台没有住户门：7F 隐藏七户防盗门与 404 铁门，只留水箱、天线与晾衣绳
          residentDoorGroup.visible = !activeTheme.openSky;
          foyerPropGroup.visible = !activeTheme.openSky;
          for (const l of lamps) {
            l.rig.group.visible = !activeTheme.openSky;
          }
          dustCloud.points.visible = !activeTheme.openSky;
          // 登上新楼层：把玩家送回本层入口（面向走廊），避免原地换层的割裂感，
          // 也避免新楼层的家具正好压在玩家脚下。
          camState.x = PLAYER_SPAWN.x;
          camState.z = PLAYER_SPAWN.z;
          camState.yaw = PLAYER_SPAWN.yaw;
          camState.targetYaw = PLAYER_SPAWN.yaw;
          camState.pitch = PLAYER_SPAWN.pitch as number;
          camState.targetPitch = PLAYER_SPAWN.pitch as number;
          camState.walkPhase = 0;
          camState.stepPhase = FOOTSTEP_CADENCE_RAD * 0.65;
          const unstack = resolveCircleWallCollision(
            camState.x,
            camState.z,
            0,
            0,
            PLAYER_RADIUS,
            activeColliders
          );
          camState.x = unstack.x;
          camState.z = unstack.z;
        }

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
            activeColliders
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

        // Live player/ghost telemetry for the 1999 CRT fog-of-war radar minimap
        const radarRef = propsRef.current.radarTelemetryRef;
        if (radarRef) {
          const r = radarRef.current;
          r.playerX = camState.x;
          r.playerZ = camState.z;
          r.playerYaw = camState.yaw;
          r.flashlightOn = isFlashOn;
          r.batteryPercent = chargePercent;
          r.ghostVisible = ghostVisible;
          r.ghostX = ghostState.x;
          r.ghostZ = ghostState.z;
          r.ghostOpacity = ghostState.opacity;
          r.ghostGaze = ghostStep.gazeIntensity;
        }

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

        if (ghostStep.justLitSnap) {
          ghostSnapCount += 1;
        }

        if (
          ghostStep.justManifested ||
          ghostStep.justFlickerStepped ||
          ghostStep.justLitSnap ||
          now - lastGhostTelemetryPush >= 120
        ) {
          lastGhostTelemetryPush = now;
          document.body.dataset.ghostMode = ghostState.mode;
          document.body.dataset.ghostGaze = ghostStep.gazeIntensity.toFixed(2);
          document.body.dataset.ghostBeamHit = ghostStep.beamHitIntensity.toFixed(2);
          document.body.dataset.ghostSnapCount = String(ghostSnapCount);
          document.body.dataset.ghostDist = Number.isFinite(ghostStep.distanceToPlayer)
            ? ghostStep.distanceToPlayer.toFixed(2)
            : '99';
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

        // HUD 小地图位姿广播（rAF 直读，不触发 React 重渲染）
        setPlayerPose(camState.x, camState.z, camState.yaw, !isStationary);

        // 楼层装饰 / 天台夜空 / 雨幕
        dressingRig?.update(elapsed, dt);
        if (rooftopSky) {
          rooftopSky.update(elapsed, camState.x, camState.z, 1.56);
          const pr = renderer.getPixelRatio();
          rooftopSky.group.children.forEach((child) => {
            if (child instanceof THREE.Points && child.material instanceof THREE.ShaderMaterial) {
              child.material.uniforms.uPixelRatio.value = pr;
            }
          });
        }
        if (rainField) {
          rainIntensitySmooth = THREE.MathUtils.damp(
            rainIntensitySmooth,
            activeTheme.rainIntensity,
            2.5,
            dt
          );
          rainField.update(elapsed, camState.x, camState.z, rainIntensitySmooth);
        }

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
          const themeFogScale = computeThemeFogScale(activeTheme, rainIntensitySmooth);
          const targetFogDensity =
            computeDynamicVoidFogDensity(fogConfig, voidProximity, hbTension, beatPulse) * themeFogScale;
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

        // 6. Realistic 1999 iron-shell 3D handheld flashlight (right side) + lens-emitted beam & dust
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

        // Position the 3D iron-shell flashlight in the lower-right foreground using camera basis vectors
        // so it tracks look yaw/pitch + wrist inertia and stays safely inside PLAYER_RADIUS (0.38m).
        camera.updateMatrixWorld(true);
        camera.matrixWorld.extractBasis(_camRight, _camUp, _camBack);
        _camForward.copy(_camBack).negate();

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

        // Emit SpotLight, peripheral spill, volumetric beam cones & dust illumination directly from the front lens!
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
        const voidLightFalloff = 1 - voidProximity * 0.22;
        const warmIntensityScale =
          flashKin.warmupFactor * flashOutput.intensityMultiplier * flashFlicker * voidLightFalloff;

        flashlight.intensity = warmIntensityScale > 0.002 ? 29.0 * warmIntensityScale : 0;
        flashlightSpill.intensity = warmIntensityScale > 0.002 ? 4.8 * warmIntensityScale : 0;
        _flashColorScratch
          .copy(_flashNormalColor)
          .lerp(_flashDyingColor, Math.min(1, flashOutput.warmthShift + (1 - flashKin.warmupFactor) * 0.45));
        flashlight.color.copy(_flashColorScratch);
        flashlightSpill.color.copy(_flashColorScratch);

        handheldFlashlight.updateState(warmIntensityScale, _flashColorScratch, isFlashOn, dt);

        const activeRange =
          flashKin.warmupFactor > 0.01
            ? 22.5 * flashOutput.rangeMultiplier * (1 - voidProximity * 0.18)
            : 0.1;
        flashlight.distance = activeRange;
        flashlightSpill.distance = flashKin.warmupFactor > 0.01 ? 13.5 * flashOutput.rangeMultiplier : 0.1;
        const primaryAngle = 0.68 * (prefersReducedMotion ? 1 : flashOutput.coneMultiplier);
        flashlight.angle = primaryAngle;
        flashlight.penumbra = 0.46 + (prefersReducedMotion ? 0 : flashOutput.flickerDip * 0.24);

        // Dual-shell coaxial volumetric beam cones attached directly to the 3D flashlight lens mouth
        const coneScaleXY = prefersReducedMotion ? 1 : 0.92 + flashOutput.coneMultiplier * 0.08;

        volBeamMesh.position.copy(_lensWorldPos);
        volBeamMesh.lookAt(_flashTarget);
        volBeamMesh.scale.set(coneScaleXY, coneScaleXY, flashOutput.rangeMultiplier);
        volBeamMat.uniforms.uTime.value = elapsed;
        volBeamMat.uniforms.uColor.value.copy(_flashColorScratch);
        volBeamMat.uniforms.uCeilingY.value = activeTheme.openSky ? 99 : FLOOR_HEIGHT;
        const targetBeamOpacity = Math.min(0.18, 0.135 * warmIntensityScale);
        volBeamMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          volBeamMat.uniforms.uOpacity.value,
          targetBeamOpacity,
          12,
          dt
        );
        volBeamMesh.visible = volBeamMat.uniforms.uOpacity.value > 0.003;

        volCoreMesh.position.copy(_lensWorldPos);
        volCoreMesh.lookAt(_flashTarget);
        volCoreMesh.scale.set(coneScaleXY, coneScaleXY, flashOutput.rangeMultiplier);
        volCoreMat.uniforms.uTime.value = elapsed * 1.15;
        volCoreMat.uniforms.uColor.value.copy(_flashColorScratch);
        volCoreMat.uniforms.uCeilingY.value = activeTheme.openSky ? 99 : FLOOR_HEIGHT;
        const targetCoreOpacity = Math.min(0.17, 0.125 * warmIntensityScale);
        volCoreMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          volCoreMat.uniforms.uOpacity.value,
          targetCoreOpacity,
          14,
          dt
        );
        volCoreMesh.visible = volCoreMat.uniforms.uOpacity.value > 0.003;

        // Update GPU floating dust point-cloud uniforms (emitted from the exact 3D flashlight lens)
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
        if (scene.fog instanceof THREE.FogExp2) {
          dUniforms.uFogDensity.value = scene.fog.density;
        }

        // Sync 1999 analog-film post-processing uniforms (damped to prevent snapping)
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
          const targetChroma = prefersReducedMotion ? postParams.chromaShift * 0.35 : postParams.chromaShift;
          filmPass.uniforms.uChromaShift.value = THREE.MathUtils.damp(
            filmPass.uniforms.uChromaShift.value,
            targetChroma,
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
        if (now - lastTelemetryPush < 50) {
          document.body.dataset.postChroma = postParams.chromaShift.toFixed(5);
          document.body.dataset.flashSweepSpeed = flashKin.sweepIntensity.toFixed(2);
          document.body.dataset.flashWarmup = flashKin.warmupFactor.toFixed(2);
        }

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
          foyerLight.color.copy(themeLampBase);
          activeSpineLight.color.copy(themeLampBase);
          branchLight.color.copy(themeLampBase);
          eastStairLight.color.copy(themeStairColor);
          foyerLight.intensity = (1.85 + stompBoost * 2.2) * subtleHumFlicker * themeLampScale;
          activeSpineLight.intensity = (1.85 + stompBoost * 2.5) * subtleHumFlicker * themeLampScale;
          branchLight.intensity = (1.65 + stompBoost * 2.1) * subtleHumFlicker * themeLampScale;
          eastStairLight.intensity = (1.9 + stompBoost * 1.3) * subtleHumFlicker * themeLampScale;
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(l.id === 'eastStair' ? themeStairColor : themeLampBase);
          }
        }

        // Dark-adaptation ambient lift: when the handheld flashlight goes dark, the eye
        // gradually resolves the corridor's dim sound-activated lamps instead of the
        // screen dropping to pure black. Ramps in over ~1.2s, decays quickly on relight.
        const wantsDarkAdapt = !isFlashOn || flashOutput.effectiveOn === false;
        const darkAdaptTarget = wantsDarkAdapt ? 1 : 0;
        ambientAdaptSmooth = THREE.MathUtils.damp(
          ambientAdaptSmooth,
          darkAdaptTarget,
          wantsDarkAdapt ? 1.6 : 9.0,
          dt
        );
        if (ambientAdaptSmooth > 0.001 && !(triggerId && triggerIntensity > 0.02)) {
          const lift = ambientAdaptSmooth;
          // Scale the compensation by the floor's lamp intensity so deliberately dark floors
          // (e.g. 3F blackout at 0.34) stay oppressive instead of being lifted to full brightness.
          const adaptScale = lift * themeLampScale;
          foyerLight.intensity += adaptScale * 2.4;
          activeSpineLight.intensity += adaptScale * 3.1;
          branchLight.intensity += adaptScale * 2.5;
          eastStairLight.intensity += adaptScale * 1.6;
          // Gentle night-vision floor so silhouettes stay readable at minimum.
          hemiLight.intensity = 0.09 + adaptScale * 0.16;
        } else {
          hemiLight.intensity = 0.09;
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

        // Red shoes are only possessed during the 404 door-hands anomaly — never by
        // unrelated scares (previously any horror trigger slid & rotated them).
        const shoeScare = isDoorScare ? triggerIntensity : 0;
        const shoeForward = shoeScare > 0.1 ? shoeScare * 0.45 : 0;
        redShoes.group.position.z = THREE.MathUtils.lerp(
          redShoes.group.position.z,
          redShoes.baseZ + shoeForward,
          1 - Math.exp(-10 * dt)
        );
        redShoes.group.rotation.y = THREE.MathUtils.lerp(
          redShoes.group.rotation.y,
          shoeScare > 0.1 ? 0.25 : 0,
          1 - Math.exp(-8 * dt)
        );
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
      // Software-WebGL fallback schedules ticks via setTimeout (afterDraw), hardware
      // path uses rAF — cancel whichever id space is live without relying on the other.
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
        isDragging = false;
      }
      delete document.body.dataset.playerX;
      delete document.body.dataset.playerZ;
      delete document.body.dataset.playerYaw;
      delete document.body.dataset.ghostMode;
      delete document.body.dataset.ghostGaze;
      delete document.body.dataset.ghostBeamHit;
      delete document.body.dataset.ghostSnapCount;
      delete document.body.dataset.ghostDist;
      delete document.body.dataset.postChroma;
      delete document.body.dataset.postPipeline;
      delete document.body.dataset.dustCount;
      delete document.body.dataset.flashSweepSpeed;
      delete document.body.dataset.flashWarmup;
      delete document.body.dataset.lookSpikesRejected;
      delete document.body.dataset.flashlightModel;

      dressingRig?.dispose();
      rooftopSky?.dispose();
      rainField?.dispose();
      if (stairPenthouse) disposeGroup(stairPenthouse);
      beamMat.dispose();
      floorMat.dispose();
      ceilMat.dispose();
      wallMat.dispose();
      parapetMat.dispose();

      scene.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh ||
          obj instanceof THREE.InstancedMesh ||
          obj instanceof THREE.Points
        ) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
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
