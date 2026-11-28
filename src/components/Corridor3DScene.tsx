import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ambientAudio } from '../audio/ambientAudio';
import {
  createBatteryPickupGroup,
  createCorridorLampGroup,
  createDoor404Group,
  createHorrorApparitionGroup,
  createMeterBoxGroup,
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
  computeRelativeMoveDelta,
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
  WALL_THICKNESS,
  type FloorZoneId,
} from '../utils/floorLayout';
import {
  advanceStepCadence,
  FOOTSTEP_CADENCE_RAD,
  type FootstepVariant,
} from '../utils/footstepEngine';
import { evaluateHorrorEnvelope, type HorrorTriggerEvent } from '../utils/horrorTriggers';

export interface ActiveHorrorTriggerState {
  event: HorrorTriggerEvent;
  startedAt: number;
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
  onNearbyPickupChange: (pickupId: string | null) => void;
  onHoveredPickupChange?: (pickupId: string | null) => void;
  onCollectPickup?: (pickupId: string) => void;
  onNearbyMeterChange: (meterId: string | null) => void;
  onZoneChange: (zone: FloorZoneId) => void;
  onFootstep?: (variant: FootstepVariant) => void;
}

// Module-scope reusable scratch objects (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _targetLook = new THREE.Vector3();
const _flashTarget = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _amberColor = new THREE.Color(0xe8a848);
const _westAmberColor = new THREE.Color(0xd9a14d);
const _moonlightColor = new THREE.Color(0x6ea6b8);
const _crimsonColor = new THREE.Color(0xd92018);
const _arcColor = new THREE.Color(0x9ce2ff);
const _checkedLedColor = new THREE.Color(0x4fd47a);
const _uncheckedLedColor = new THREE.Color(0xd9241b);
const _lampColorScratch = new THREE.Color();
const _flashNormalColor = new THREE.Color(0xffe7b8);
const _flashDyingColor = new THREE.Color(0xff8b3d);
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

/**
 * Scales UVs on a BoxGeometry's front/back faces so wall wainscot stays aligned
 * at uniform texel density across segments of any length without cloning textures.
 */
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
 * Full-bleed Three.js expanded 1999 1F residential floor for 'playing' phase:
 * South Entry Foyer + Widened Main Corridor (Door 404) + West Residential Wing (101/102)
 * + East Stairwell Wing (103 & concrete stair turn), with free-look yaw/pitch rotation,
 * 2D circle-vs-AABB sliding wall collision, 3 meter boxes, 6 batteries, and zone-aware horror.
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
  onNearbyPickupChange,
  onHoveredPickupChange,
  onCollectPickup,
  onNearbyMeterChange,
  onZoneChange,
  onFootstep,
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
    onNearbyPickupChange,
    onHoveredPickupChange,
    onCollectPickup,
    onNearbyMeterChange,
    onZoneChange,
    onFootstep,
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
      onNearbyPickupChange,
      onHoveredPickupChange,
      onCollectPickup,
      onNearbyMeterChange,
      onZoneChange,
      onFootstep,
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
    onNearbyPickupChange,
    onHoveredPickupChange,
    onCollectPickup,
    onNearbyMeterChange,
    onZoneChange,
    onFootstep,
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
    renderer.toneMappingExposure = 0.94;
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

    // Scene, Fog & Moody Nocturnal Environment Reflections
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040605);
    scene.fog = new THREE.FogExp2(0x040605, 0.095);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.24;
    pmremGenerator.dispose();

    const baseFov = 60;
    const camera = new THREE.PerspectiveCamera(
      baseFov,
      (container.clientWidth || window.innerWidth) /
        Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      42
    );
    camera.position.set(PLAYER_SPAWN.x, 1.56, PLAYER_SPAWN.z);

    const textures = createCorridorTextures(renderer.capabilities.getMaxAnisotropy());

    // ================= EXPANDED 1F ARCHITECTURE (SINGLE-SOURCE FLOOR SLABS & WALLS) =================
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.terrazzoMap,
      bumpMap: textures.terrazzoBump,
      bumpScale: 0.015,
      roughness: 0.72,
      metalness: 0.08,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x35382f,
      roughness: 0.92,
      metalness: 0.04,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wallMap,
      bumpMap: textures.wallBump,
      bumpScale: 0.02,
      roughness: 0.78,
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

    // Concrete transverse ceiling beams across all 4 zones for 1999 architectural rhythm
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x292e27, roughness: 0.9 });
    const addBeam = (x: number, z: number, width: number, depth: number) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, depth), beamMat);
      beam.position.set(x, FLOOR_HEIGHT - 0.11, z);
      scene.add(beam);
    };
    // Foyer & Main Corridor beams (spanning X)
    addBeam(0, 4.4, 5.4, 0.28);
    addBeam(0, 2.2, 5.4, 0.3);
    addBeam(0, -0.9, 4.6, 0.26);
    addBeam(0, -3.5, 4.6, 0.26);
    addBeam(0, -5.8, 4.6, 0.26);
    // West Wing beams (spanning Z)
    addBeam(-4.2, -1.0, 0.26, 3.6);
    addBeam(-7.0, -1.0, 0.26, 3.6);
    // East Wing beams (spanning Z)
    addBeam(4.2, -1.0, 0.26, 3.8);
    addBeam(6.2, -1.0, 0.28, 3.8);

    // ================= COMPOSITE 1999 RESIDENTIAL HERO PROPS =================
    // 1. Iconic Door 404 + Red Shoes at north dead-end of widened main corridor
    const door404 = createDoor404Group(textures);
    door404.group.position.set(0, 0, -6.68);
    scene.add(door404.group);

    const redShoes = createRedShoesGroup(textures);
    redShoes.baseZ = -5.82;
    redShoes.group.position.set(-0.26, 0, redShoes.baseZ);
    scene.add(redShoes.group);

    // 2. Multi-unit residential iron security doors (101, 102 in West Wing; 103 in East Wing)
    const door101 = createResidentDoorGroup('101', textures);
    door101.position.set(-4.6, 0, -2.7);
    scene.add(door101);

    const door102 = createResidentDoorGroup('102', textures);
    door102.position.set(-8.0, 0, -2.7);
    scene.add(door102);

    const door103 = createResidentDoorGroup('103', textures);
    door103.position.set(4.2, 0, -2.8);
    scene.add(door103);

    // 3. South Foyer details: 1999 green mailbox bank, property bulletin board, locked iron entrance gate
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

    // 4. Hallway clutter piles (grounded at y=0, matched to OBSTACLE_COLLIDERS)
    const westCrates = createClutterCratesGroup(textures, false);
    westCrates.position.set(-5.6, 0, 0.34);
    scene.add(westCrates);

    const westBike = createVintageBicycleGroup(textures);
    westBike.position.set(-8.2, 0, 0.44);
    scene.add(westBike);

    const eastBoxes = createClutterCratesGroup(textures, true);
    eastBoxes.position.set(7.6, 0, 0.5);
    scene.add(eastBoxes);

    // 5. East Stairwell Turn Assembly (9 concrete steps, landing, green iron rails, moonlit barred window)
    const stairwell = createStairwellAssemblyGroup(textures);
    stairwell.position.set(7.7, 0, -2.0);
    scene.add(stairwell);

    // 6. Three distributed 1999 Electric Meter Boxes
    const meterRigs = FLOOR_METER_BOXES.map((spec) => {
      const rig = createMeterBoxGroup(textures);
      rig.group.position.set(spec.x, spec.y, spec.z);
      rig.group.rotation.y = spec.rotY;
      scene.add(rig.group);
      return { spec, rig, doorAngle: 0 };
    });

    // 7. Six Overhead Corridor Lamps (emissive bulbs throughout; <= 4 zone PointLights + 1 arc light)
    const lampSpecs = [
      { id: 'foyer', x: 0, z: 4.4 },
      { id: 'mainMid', x: 0, z: -0.4 },
      { id: 'mainNorth', x: 0, z: -4.8 },
      { id: 'west', x: -6.2, z: -1.0 },
      { id: 'eastHall', x: 4.3, z: -1.0 },
      { id: 'eastStair', x: 7.7, z: -1.4 },
    ];
    const lamps = lampSpecs.map((spec) => {
      const rig = createCorridorLampGroup();
      rig.group.position.set(spec.x, FLOOR_HEIGHT, spec.z);
      scene.add(rig.group);
      return { ...spec, rig };
    });

    // 8. Tall Peking-Opera Apparition Silhouette (repositioned dynamically to player's active zone!)
    const apparition = createHorrorApparitionGroup();
    apparition.group.position.set(0.18, 0, -4.6);
    scene.add(apparition.group);

    // 9. Eight reachable & raycast-interactable 1999 vintage D-cell battery pickups grounded at y=0
    const batteryPickups = INITIAL_BATTERY_PICKUPS.map((spec) => {
      const rig = createBatteryPickupGroup(textures, spec.id);
      rig.group.position.set(spec.x, 0, spec.z);
      scene.add(rig.group);
      return { spec, rig, hoverScale: 1 };
    });
    const batteryHitboxes = batteryPickups.map((item) => item.rig.hitboxMesh);

    // ================= INSTANCED FLOATING DUST MOTES (72 particles across all 4 zones) =================
    const dustCount = 72;
    const dustGeo = new THREE.BoxGeometry(0.009, 0.009, 0.009);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xe6dcb8,
      transparent: true,
      opacity: 0.42,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    dustMesh.frustumCulled = false;
    const dustSeeds = Array.from({ length: dustCount }, (_, i) => {
      const zoneIdx = i % 4;
      const t1 = ((i * 37) % 100) / 100;
      const t2 = ((i * 71) % 100) / 100;
      let x = 0;
      let z = 0;
      if (zoneIdx === 0) {
        x = (t1 - 0.5) * 4.6;
        z = 2.4 + t2 * 3.8;
      } else if (zoneIdx === 1) {
        x = (t1 - 0.5) * 3.8;
        z = -6.2 + t2 * 8.0;
      } else if (zoneIdx === 2) {
        x = -9.0 + t1 * 6.4;
        z = -2.4 + t2 * 2.8;
      } else {
        x = 2.6 + t1 * 6.2;
        z = -3.4 + t2 * 3.8;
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

    // ================= NOCTURNAL WARM/COOL HORROR LIGHTING RIG (<= 5 PointLights) =================
    const hemiLight = new THREE.HemisphereLight(0x3e5c52, 0x090d0a, 0.22);
    scene.add(hemiLight);

    const dirKey = new THREE.DirectionalLight(0xeec07c, 0.22);
    dirKey.position.set(1.8, 4.8, 3.0);
    dirKey.target.position.set(-0.5, 0.8, -3.2);
    scene.add(dirKey, dirKey.target);
    if (!isSoftwareGl) {
      dirKey.castShadow = true;
      dirKey.shadow.mapSize.set(1024, 1024);
      dirKey.shadow.camera.left = -8;
      dirKey.shadow.camera.right = 8;
      dirKey.shadow.camera.top = 8;
      dirKey.shadow.camera.bottom = -8;
      dirKey.shadow.camera.near = 0.5;
      dirKey.shadow.camera.far = 18;
      dirKey.shadow.bias = -0.0005;
      dirKey.shadow.normalBias = 0.02;
    }

    // 4 zone ceiling/window unshadowed PointLights + 1 dynamic meter arc flash PointLight = 5 total
    const foyerLight = new THREE.PointLight(0xe5a64a, 4.4, 11.0, 1.72);
    foyerLight.position.set(0, FLOOR_HEIGHT - 0.52, 3.85);
    scene.add(foyerLight);

    const mainNorthLight = new THREE.PointLight(0xe8a848, 4.5, 11.5, 1.75);
    mainNorthLight.position.set(0, FLOOR_HEIGHT - 0.52, -4.4);
    scene.add(mainNorthLight);

    const westWingLight = new THREE.PointLight(0xd9a14d, 4.0, 11.0, 1.75);
    westWingLight.position.set(-6.2, FLOOR_HEIGHT - 0.52, -1.0);
    scene.add(westWingLight);

    // Cool cyan-slate moonlight pouring through the barred east stairwell window (warm/cool contrast)
    const eastStairLight = new THREE.PointLight(0x6ea6b8, 4.2, 11.5, 1.7);
    eastStairLight.position.set(7.4, FLOOR_HEIGHT - 0.65, -1.7);
    scene.add(eastStairLight);

    const arcLight = new THREE.PointLight(0x88d8ff, 0, 6.2, 1.9);
    arcLight.position.set(FLOOR_METER_BOXES[0].x + 0.35, 1.54, FLOOR_METER_BOXES[0].z);
    scene.add(arcLight);

    // Player iron-shell flashlight SpotLight tracking free-look yaw & pitch
    const flashlight = new THREE.SpotLight(0xffe7b8, 14.5, 16.0, Math.PI / 5.0, 0.55, 1.45);
    flashlight.position.copy(camera.position);
    flashlight.target.position.set(0, 1.4, -2.5);
    scene.add(flashlight, flashlight.target);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ================= FREE-LOOK INPUT & WALL-SLIDING PLAYER STATE =================
    const keys = new Set<string>();
    let spawnX: number = PLAYER_SPAWN.x;
    let spawnZ: number = PLAYER_SPAWN.z;
    let spawnYaw: number = PLAYER_SPAWN.yaw;
    if (typeof window !== 'undefined') {
      const posParam = new URLSearchParams(window.location.search).get('pos');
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

      // Throttled 20Hz hover raycast onto simplified 3D battery hitboxes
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
        onNearbyPickupChange: reportNearbyPickup,
        onNearbyMeterChange: reportNearbyMeter,
        onZoneChange: reportZone,
        onFootstep: reportFootstep,
      } = propsRef.current;

      if (!isPaused) {
        elapsed += dt;

        // 1. Free-look keyboard turning (ArrowLeft/Q = turn left, ArrowRight = turn right)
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
        const moveSpeed = 2.45;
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

        // Zone detection & lightweight coordinate dataset telemetry (~5Hz)
        const currentZone = detectFloorZone(camState.x, camState.z);
        if (currentZone !== lastReportedZone) {
          lastReportedZone = currentZone;
          reportZone(currentZone);
        }
        if (now - lastTelemetryPush > 180) {
          lastTelemetryPush = now;
          document.body.dataset.playerX = camState.x.toFixed(2);
          document.body.dataset.playerZ = camState.z.toFixed(2);
          document.body.dataset.playerYaw = camState.yaw.toFixed(2);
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

        // 4. Apply free-look camera pose + walk bob + decaying trauma shake & FOV kick
        const shakeAmp = prefersReducedMotion ? 0 : triggerTrauma * triggerTrauma;
        const shakeYaw = shakeAmp * Math.sin(elapsed * 54) * 0.065;
        const shakePitch = shakeAmp * Math.cos(elapsed * 61) * 0.048;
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

        const dreadFovNarrow = prefersReducedMotion ? 0 : -hbTension * 3.4 - beatPulse * hbTension * 1.1;
        const targetFov =
          baseFov +
          dreadFovNarrow +
          (triggerState && !prefersReducedMotion ? triggerIntensity * triggerState.event.fovKick : 0);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
          camera.updateProjectionMatrix();
        }

        if (scene.fog instanceof THREE.FogExp2) {
          const targetFogDensity = 0.095 + hbTension * 0.042 + beatPulse * hbTension * 0.01;
          scene.fog.density = THREE.MathUtils.lerp(
            scene.fog.density,
            targetFogDensity,
            1 - Math.exp(-6 * dt)
          );
        }

        // 5. Hand-held flashlight tracks right-hand offset in yaw space + battery output
        const rightX = Math.cos(effYaw);
        const rightZ = -Math.sin(effYaw);
        flashlight.position.set(
          camState.x + rightX * 0.16 + dirX * 0.08,
          1.42 + bobY * 0.6,
          camState.z + rightZ * 0.16 + dirZ * 0.08
        );
        _flashTarget.lerp(_targetLook, 1 - Math.exp(-14 * dt));
        flashlight.target.position.copy(_flashTarget);
        const flashFlicker =
          (triggerId === 'opera_whisper_flicker' || triggerId === 'door_404_hands') && triggerStrobe > 0.35
            ? 0.22
            : 1;
        const flashOutput = computeFlashlightOutput(chargePercent, isFlashOn, elapsed);
        flashlight.intensity = flashOutput.effectiveOn
          ? 14.5 * flashOutput.intensityMultiplier * flashFlicker
          : 0;
        _flashColorScratch
          .copy(_flashNormalColor)
          .lerp(_flashDyingColor, flashOutput.warmthShift);
        flashlight.color.copy(_flashColorScratch);
        flashlight.distance = flashOutput.effectiveOn ? 16.0 * flashOutput.rangeMultiplier : 0.1;
        flashlight.angle = 0.54 * (prefersReducedMotion ? 1 : flashOutput.coneMultiplier);
        flashlight.penumbra = 0.58 + (prefersReducedMotion ? 0 : flashOutput.flickerDip * 0.24);

        // 6. Battery pickups visibility, hover/nearby damped highlight & proximity check
        for (let b = 0; b < batteryPickups.length; b++) {
          const item = batteryPickups[b];
          const isCollected = collectedSet.has(item.spec.id);
          item.rig.group.visible = !isCollected;
          // Material has visible=false (invisible visually), while Object3D.visible gates Raycaster hits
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
            item.rig.brassMat.emissiveIntensity = isHighlighted ? 2.1 : 0.72;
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

        // 7. Three Electric Meter Boxes: proximity check, hinged doors, spinning discs & nearest arc flash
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

        // Determine which meter box is closest to player for meter_arc_jolt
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
          arcLight.intensity = 9.0 * (0.45 + triggerStrobe * 1.4);
          arcLight.color.copy(_arcColor);
        } else {
          arcLight.intensity = 0;
        }

        // 8. Zone Lighting & Horror Color/Strobe Modulation
        const timeSinceStomp = (Date.now() - stompTs) / 1000;
        const stompBoost =
          timeSinceStomp >= 0 && timeSinceStomp < 2.4 ? Math.max(0, 1 - timeSinceStomp / 2.4) : 0;
        const subtleHumFlicker = 0.94 + Math.sin(elapsed * 19) * 0.03 + Math.sin(elapsed * 3.1) * 0.04;

        if (triggerId === 'red_light_surge' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.45));
          foyerLight.color.copy(_lampColorScratch);
          mainNorthLight.color.copy(_lampColorScratch);
          westWingLight.color.copy(_lampColorScratch);
          eastStairLight.color.copy(_lampColorScratch);
          const surge = 0.55 + triggerStrobe * 0.95;
          foyerLight.intensity = 6.5 * surge;
          mainNorthLight.intensity = 8.4 * surge;
          westWingLight.intensity = 7.2 * surge;
          eastStairLight.intensity = 6.2 * surge;
          for (const l of lamps) l.rig.bulbMat.emissive.copy(_lampColorScratch);
        } else if (triggerId === 'door_404_hands' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.15));
          mainNorthLight.color.copy(_lampColorScratch);
          mainNorthLight.intensity = 7.8 * (0.4 + triggerStrobe * 0.95);
          foyerLight.intensity = 1.4;
          westWingLight.intensity = 2.0;
          eastStairLight.color.copy(_moonlightColor);
          eastStairLight.intensity = 3.2;
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(l.id === 'mainNorth' ? _lampColorScratch : _amberColor);
          }
        } else if (triggerId === 'opera_whisper_flicker' && triggerIntensity > 0.02) {
          const cutOut = triggerStrobe > 0.25 ? 1.65 : 0.08;
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, 0.65);
          foyerLight.color.copy(_lampColorScratch);
          mainNorthLight.color.copy(_lampColorScratch);
          westWingLight.color.copy(_lampColorScratch);
          eastStairLight.color.copy(_moonlightColor).lerp(_crimsonColor, 0.45);
          foyerLight.intensity = 3.4 * cutOut;
          mainNorthLight.intensity = 5.0 * cutOut;
          westWingLight.intensity = 3.8 * cutOut;
          eastStairLight.intensity = 4.6 * cutOut;
          for (const l of lamps) l.rig.bulbMat.emissive.copy(_lampColorScratch);
        } else {
          foyerLight.color.copy(_amberColor);
          mainNorthLight.color.copy(_amberColor);
          westWingLight.color.copy(_westAmberColor);
          eastStairLight.color.copy(_moonlightColor);
          foyerLight.intensity = (4.4 + stompBoost * 3.0) * subtleHumFlicker;
          mainNorthLight.intensity = (4.5 + stompBoost * 3.6) * subtleHumFlicker;
          westWingLight.intensity = (4.0 + stompBoost * 3.2) * subtleHumFlicker;
          eastStairLight.intensity = (4.2 + stompBoost * 1.8) * subtleHumFlicker;
          for (const l of lamps) {
            l.rig.bulbMat.emissive.copy(l.id === 'eastStair' ? _moonlightColor : _amberColor);
          }
        }

        // 9. Door 404 ghost hand & red shoes horror choreography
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

        // 10. Zone-aware Tall Peking-Opera Silhouette Apparition
        const showApparition =
          (triggerId === 'opera_whisper_flicker' && triggerIntensity > 0.08) ||
          (triggerId === 'red_light_surge' && triggerIntensity > 0.22);
        apparition.group.visible = showApparition;
        if (showApparition) {
          if (currentZone === 'east_stairwell') {
            // Lurking high on the concrete stairwell steps looking down at the player
            apparition.group.position.set(
              7.7 + Math.sin(elapsed * 18) * 0.05,
              0.72,
              -3.15 + triggerIntensity * 0.45
            );
            apparition.group.rotation.y = Math.sin(elapsed * 8) * 0.1;
          } else if (currentZone === 'west_wing') {
            // Manifesting at the deep West Wing shadow outside Unit 102 facing east
            apparition.group.position.set(
              -7.8 + triggerIntensity * 1.15,
              0,
              -1.15 + Math.sin(elapsed * 20) * 0.05
            );
            apparition.group.rotation.y = Math.PI / 2 + Math.sin(elapsed * 9) * 0.08;
          } else {
            // Lunging down the widened main corridor toward player from 404
            const zLunge =
              triggerId === 'opera_whisper_flicker' ? -4.5 + triggerIntensity * 1.6 : -5.1;
            apparition.group.position.set(0.14 + Math.sin(elapsed * 22) * 0.05, 0, zLunge);
            apparition.group.rotation.y = Math.sin(elapsed * 9) * 0.08;
          }

          const op = Math.min(0.95, 0.35 + triggerIntensity * 0.75);
          for (let m = 0; m < apparition.materials.length; m++) {
            apparition.materials[m].opacity = op;
          }
        }

        // 11. Update InstancedMesh floating dust motes (cull motes within 0.65m of lens, zero allocations)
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
        className="fixed inset-0 z-10 flex items-center justify-center bg-[#050706] text-xs tracking-widest text-[#9aa894]"
        data-testid="corridor-3d-fallback"
      >
        3D 楼层渲染上下文暂不可用，请刷新重试。
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 z-10 h-screen w-screen overflow-hidden bg-[#050706] transition-[filter] duration-150"
      style={{ filter: hallucinationCssFilter ?? 'none' }}
      data-testid="corridor-3d-canvas"
    />
  );
};
