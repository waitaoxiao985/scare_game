/**
 * @module Corridor3DScene
 * Core Three.js WebGL2 first-person 3D engine (Dept 3 — 3D Rendering & Scene Art).
 *
 * Responsibilities:
 * - Builds and swaps 7 compiled floors (static batching + GLB prop templates + dynamic doors)
 * - Runs the rAF loop, 20Hz fixed-step driver (`onFixedStep`), pointer lock, WASD/collision,
 *   crosshair-adjacent interaction raycasting, ghost AI/GLB animations, and fire-door/death cinematics
 * - Never triggers per-frame React state updates; high-frequency values flow via `gameStore` & `playerPoseStore`
 *
 * See `docs/CODEBASE_MAP.md` for exact line ranges of each `// ================= ...` section.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildCorridorEnvData } from '../scene/corridorEnvTexture';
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
  upgradePaleGhostWithGlb,
  type GhostPhysicsRuntimeContext,
} from '../scene/corridorModels';
import { loadChenMoFpArmsRig, type ChenMoFpArmsRig } from '../scene/chenMoFpArms';
import { loadChenMoFpLegsRig, type ChenMoFpLegsRig } from '../scene/chenMoFpLegs';
import {
  computeFpArmsCameraOffset,
  computeFpArmsVisibility,
  createInitialFpArmsQueueState,
  resolveFpLocomotionClip,
  stepFpArmsActionQueue,
} from '../utils/fpArmsEngine';
import {
  computeFpLegsVisibility,
  createInitialFpLegsState,
  FP_LEGS_BACK_OFFSET_M,
  stepFpLegsKinematics,
} from '../utils/fpLegsEngine';
import { getStoryNoteForFloor, type ResidentDoorAnchor } from '../data/storyClues';
import { setPlayerPose } from '../utils/playerPoseStore';
import { type ActiveTabooType, type TabooPhase } from '../utils/ruleEngine';
import { createCorridorTextures } from '../scene/corridorTextures';
import {
  isSharedPropGeometry,
  isSharedPropMaterial,
  loadPropModelTemplates,
  PROP_MODEL_TOTAL_COUNT,
} from '../scene/propModelsLoader';
import {
  createCeilingPlasterMaps,
  loadWallPlasterMaps,
  loadWallPlasterShell,
} from '../scene/wallPlasterTextures';
import { createRainField, type RainFieldRig } from '../scene/floorDressing';
import {
  createFireDoorTransitionRig,
  FIRE_DOOR_SWING_RADIANS,
  type FireDoorTransitionRig,
} from '../scene/fireDoorTransition';
import { createFloorWallDecalsGroup, createStairwellAssemblyGroup } from '../scene/floorProps';
import { createFloorEnvironmentRig, type FloorEnvironmentRig } from '../scene/folkloreEnvironmentRig';
import {
  createFloorPropProgressionRig,
  type FloorPropProgressionRig,
  type ReactivePropMount,
} from '../scene/propProgressionRig';
import type { FloorProgressInput, ReactivePropCategory } from '../utils/propProgressionEngine';
import { spatialSoundscape } from '../audio/spatialSoundscape';
import type { SpatialListenerInput } from '../utils/spatialAudioEngine';
import { computeThemeFogScale, getFloorTheme, type FloorTheme } from '../scene/floorTheme';
import {
  applyWorldSpaceWetnessShader,
  createFloorWetnessUniforms,
  syncFloorWetnessUniforms,
} from '../scene/floorWetnessShader';
import { createRooftopSky, type RooftopSkyRig } from '../scene/rooftopSky';
import {
  buildBatchedFloorArchitectureAsync,
  DEFAULT_WALL_SHELL_COLORS,
  type BatchedFloorArchitecture,
  type WallShellThemeColors,
} from '../scene/staticFloorBatcher';
import {
  getFloorWetnessProfile,
  getSceneWarmupStage,
  remapProgress,
  SWAP_FLOOR_BUILD_REMAP,
  SWAP_SHADER_REMAP,
  type SceneWarmupStageId,
  type WarmupProgressBand,
} from '../utils/sceneWarmupEngine';
import {
  DEFAULT_GAME_SETTINGS,
  getGraphicsQualityPreset,
  type GameSettings,
} from '../utils/gameSettings';
import {
  createCircuitBreakerGroup,
  createDiegeticSignGroup,
  createFloor1TenementProps,
  createFloor2TenementProps,
  createFloor3TenementProps,
  createFloor4TenementProps,
  createFloorCorridorTenementProps,
  createInteractiveDoorGroup,
  createKeyPickupGroup,
  createRoomFurnitureGroup,
  createWallMountedFakeDoors,
  createWardrobeGroup,
  disposeObjectTree,
  type CircuitBreakerRig,
  type DiegeticSignRig,
  type InteractiveDoorRig,
  type KeyPickupRig,
  type WallMountedFakeDoorRig,
  type WardrobeRig,
} from '../scene/interiorProps';
import { getFloorFurniturePlacements } from '../utils/floorFurnitureLayout';
import {
  BATTERY_CONFIG,
  computeFlashlightOutput,
  computeLowBatteryWarningState,
  type BatteryPickupSpec,
} from '../utils/batteryEngine';
import {
  buildActiveFloorColliders,
  buildDoorLeafColliders,
  CELL_SIZE,
  clampToCompiledFloor,
  compileFloorLayout,
  compiledDoorGeometry,
  detectFloorLocationName,
  ENTRANCE_DOOR_OPEN_ANGLE,
  entranceDoorGeometry,
  meterDoorGeometry,
  stairDoorGeometry,
  type CompiledDoorSpec,
  type CompiledFloorData,
  type SpecialDoorAngles,
} from '../utils/buildingLayouts';
import {
  computeSignedDoorAngle,
  doorLeafSpanWorld,
  doorSwingSignAwayFrom,
  doorWorldToLocal,
  isDoorPassable,
  isPointInDoorGap,
  isPointInDoorSweep,
} from '../utils/doorGeometry';
import {
  computeFlashlightTransition,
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
  applyLookDynamics,
  computeDragLookDelta,
  computePointerLookDelta,
  createLookDynamicsState,
  createPointerLockFilterState,
  sanitizePointerDragMove,
  sanitizePointerLockMove,
} from '../utils/cameraLookEngine';
import {
  computeDynamicVoidFogDensity,
  computeRelativeMoveDelta,
  FLOOR_HEIGHT,
  METER_INTERACT_RADIUS,
  PLAYER_RADIUS,
  resolveCircleWallCollision,
  VOID_FOG_CONFIG,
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
  GHOST_COLLISION_RADIUS,
  GHOST_CONFIG,
  hasLineOfSight2D,
  stepGhostBehavior,
  type GhostRuntimeState,
} from '../utils/ghostEngine';
import {
  buildOrientedDoorBoxFromSegment,
  isRayOccludedByBlockers,
  PLAYER_EYE_HEIGHT,
  rankFocusedInteractions,
  type InteractionBox3,
  type InteractionFocusTarget,
} from '../utils/interactionFocus';
import {
  computePursuitRedPulse,
  computeWardrobeStalkAnchor,
  computeWardrobeStalkArrivalBlend,
  computeWardrobeStalkCameraRig,
  createHitShakeState,
  findStalkTargetWardrobe,
  normalizeGhostStepSignals,
  stepHitShake,
  triggerHitShake,
  type ExtendedGhostBehaviorMode,
  type ExtendedGhostStepInput,
  type HitShakeRuntimeState,
  type WardrobeStalkAnchorPose,
} from '../scene/ghostPresentation';
import { evaluateHorrorEnvelope } from '../utils/horrorTriggers';
import { createFixedStepAccumulator } from '../utils/fixedStep';
import {
  detectSoftwareWebGL,
  getInitialGhostCooldownSec,
  wrapAngleDelta,
  type ActiveHorrorTriggerState,
  type Corridor3DSceneProps,
  type GhostTelemetryPayload,
  type LocationTelemetryPayload,
  type PlayerTelemetryPayload,
} from '../scene/corridorSceneTypes';

export type {
  ActiveHorrorTriggerState,
  Corridor3DSceneProps,
  FakeDoorImpulseEvent,
  FpArmsActionEvent,
  GhostTelemetryPayload,
  LocationTelemetryPayload,
  PlayerTelemetryPayload,
} from '../scene/corridorSceneTypes';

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
const _objBox3Scratch = new THREE.Box3();
const _meshBox3Scratch = new THREE.Box3();

/**
 * Measures the tight world-space 3D bounding box of an interactable object's visible
 * physical meshes (automatically excluding invisible hitboxes, spark groups, and additive
 * glow/glint halos so crosshair raycasting matches the real visible object surface).
 */
const _measureStack: THREE.Object3D[] = [];
function measureVisibleInteractionBox(
  root: THREE.Object3D,
  skipRoot?: THREE.Object3D | null
): InteractionBox3 | null {
  root.updateWorldMatrix(true, true);
  _objBox3Scratch.makeEmpty();
  _measureStack.length = 0;
  _measureStack.push(root);
  while (_measureStack.length > 0) {
    const obj = _measureStack.pop()!;
    if (!obj.visible || obj === skipRoot) continue;
    if (obj instanceof THREE.Mesh && obj.geometry) {
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const isHiddenOrGlow =
        !mat ||
        (mat.transparent && mat.opacity <= 0.25) ||
        mat.blending === THREE.AdditiveBlending;
      if (!isHiddenOrGlow) {
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        if (obj.geometry.boundingBox) {
          _meshBox3Scratch.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
          _objBox3Scratch.union(_meshBox3Scratch);
        }
      }
    }
    for (let i = 0; i < obj.children.length; i++) {
      _measureStack.push(obj.children[i]);
    }
  }
  if (_objBox3Scratch.isEmpty()) return null;
  return {
    minX: _objBox3Scratch.min.x,
    maxX: _objBox3Scratch.max.x,
    minY: _objBox3Scratch.min.y,
    maxY: _objBox3Scratch.max.y,
    minZ: _objBox3Scratch.min.z,
    maxZ: _objBox3Scratch.max.z,
  };
}
const _amberColor = new THREE.Color(0xdc9a42);
const _moonlightColor = new THREE.Color(0x5d93a8);
const _crimsonColor = new THREE.Color(0xd92018);
const _pursuitDarkCrimson = new THREE.Color(0x961412);
const _ghostArcColorScratch = new THREE.Color();
const _arcColor = new THREE.Color(0x9ce2ff);
const _checkedLedColor = new THREE.Color(0x4fd47a);
const _uncheckedLedColor = new THREE.Color(0xd9241b);
const _lampColorScratch = new THREE.Color();
const _flashNormalColor = new THREE.Color(0xffe6b6);
const _flashDyingColor = new THREE.Color(0xff8438);
const _flashColorScratch = new THREE.Color();
const _themeLampColor = new THREE.Color();
const _ceilTintScratch = new THREE.Color();
const _ceilThemeScratch = new THREE.Color();
const _lanternWarmColor = new THREE.Color(0xff9a3c);

/**
 * Full-bleed Three.js multi-floor 1999 residential building (7 completely distinct 35.2m × 35.2m
 * winding topologies with 3–5 curated enterable rooms per floor, hinged/locked doors, throwable
 * circuit breakers, collectible keys, slatted hiding wardrobes, diegetic 3D signage, dynamic
 * 4-PointLight lamp pooling, and a procedural East Asian Onryo ghost).
 */
export const Corridor3DScene: React.FC<Corridor3DSceneProps> = React.memo(({
  paused,
  suspendLoop = false,
  flashlightOn,
  floorNumber = 1,
  openMeterIds,
  checkedMeterIds,
  openDoorIds,
  unlockedDoorIds,
  collectedKeyIds,
  powerRestored,
  pulledBreakerIds = [],
  onFocusedBreakerChange,
  hidingWardrobeId,
  isHoldingBreath,
  spawnOverride = null,
  suppressRandomGhost = false,
  pauseAmbientGhost = false,
  animateMeterDoor = false,
  prologueJumpScareActive = false,
  onPrologueJumpScareComplete,
  deathScareTick = 0,
  doorTransitionTick = 0,
  doorTransitionMode = 'full',
  doorTransitionAbortTick = 0,
  onDoorTransitionComplete,
  stairDoorToggleTick = 0,
  onNearbyStairDoorChange,
  entranceDoorToggleTick = 0,
  onNearbyEntranceDoorChange,
  fakeDoorImpulse = null,
  fpActionEvent = null,
  scriptedPursuitSpawn = null,
  collectedNoteIds = [],
  activeTaboo = null,
  stompTimestamp,
  activeTrigger,
  gameStore,
  onFixedStep,
  heartbeatTension = 0,
  cardiacOverloadRatio = 0,
  lastHeartbeatAt = 0,
  hallucinationGrade = null,
  batteryPercent: batteryPercentProp = 0,
  batteryPickups,
  collectedPickupIds,
  respawnedPickupIds = [],
  respawnedCollectedIds = [],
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
  onGhostCaughtPlayer,
  onGhostBreachedWardrobe,
  onLoadProgress,
  onSceneReady,
  onFloorSwapProgress,
  onFloorSwapComplete,
  onFpsSample,
  onPointerLockStateChange,
  gameSettings = DEFAULT_GAME_SETTINGS,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const wakeLoopRef = useRef<(() => void) | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    paused,
    suspendLoop,
    flashlightOn,
    floorNumber,
    openMeterIdsRef: openMeterIds,
    checkedMeterIdsRef: checkedMeterIds,
    openDoorIdsRef: openDoorIds,
    unlockedDoorIdsRef: unlockedDoorIds,
    collectedKeyIdsRef: collectedKeyIds,
    collectedNoteIdsRef: collectedNoteIds,
    collectedPickupIdsRef: collectedPickupIds,
    openMeterSet: new Set(openMeterIds),
    checkedMeterSet: new Set(checkedMeterIds),
    openDoorSet: new Set(openDoorIds),
    unlockedDoorSet: new Set(unlockedDoorIds),
    collectedKeySet: new Set(collectedKeyIds),
    powerRestored,
    pulledBreakerIdSet: new Set(pulledBreakerIds),
    onFocusedBreakerChange,
    hidingWardrobeId,
    isHoldingBreath,
    spawnOverride,
    suppressRandomGhost,
    pauseAmbientGhost,
    prologueJumpScareActive,
    animateMeterDoor,
    onPrologueJumpScareComplete,
    deathScareTick,
    doorTransitionTick,
    doorTransitionMode,
    doorTransitionAbortTick,
    onDoorTransitionComplete,
    stairDoorToggleTick,
    onNearbyStairDoorChange,
    entranceDoorToggleTick,
    onNearbyEntranceDoorChange,
    fakeDoorImpulse,
    fpActionEvent,
    scriptedPursuitSpawn,
    collectedNoteSet: new Set(collectedNoteIds),
    activeTaboo,
    stompTimestamp,
    activeTrigger,
    gameStore,
    onFixedStep,
    heartbeatTension,
    hallucinationGrade,
    cardiacOverloadRatio,
    lastHeartbeatAt,
    batteryPercent: batteryPercentProp,
    collectedSet: new Set(collectedPickupIds),
    batteryPickupsOverride: batteryPickups,
    batteryPickupsOverrideRef: batteryPickups,
    respawnedPickupIdsRef: respawnedPickupIds,
    respawnedCollectedIdsRef: respawnedCollectedIds,
    respawnedPickupIdSet: new Set(respawnedPickupIds),
    respawnedCollectedSet: new Set(respawnedCollectedIds),
    respawnedDirty: false,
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
    onGhostCaughtPlayer,
    onGhostBreachedWardrobe,
    onLoadProgress,
    onSceneReady,
    onFloorSwapProgress,
    onFloorSwapComplete,
    onFpsSample,
    onPointerLockStateChange,
    gameSettings,
  });

  propsRef.current.paused = paused;
  propsRef.current.suspendLoop = suspendLoop;
  propsRef.current.gameSettings = gameSettings;
  propsRef.current.flashlightOn = flashlightOn;
  propsRef.current.floorNumber = floorNumber;
  if (propsRef.current.openMeterIdsRef !== openMeterIds) {
    propsRef.current.openMeterIdsRef = openMeterIds;
    propsRef.current.openMeterSet = new Set(openMeterIds);
  }
  if (propsRef.current.checkedMeterIdsRef !== checkedMeterIds) {
    propsRef.current.checkedMeterIdsRef = checkedMeterIds;
    propsRef.current.checkedMeterSet = new Set(checkedMeterIds);
  }
  if (propsRef.current.openDoorIdsRef !== openDoorIds) {
    propsRef.current.openDoorIdsRef = openDoorIds;
    propsRef.current.openDoorSet = new Set(openDoorIds);
  }
  if (propsRef.current.unlockedDoorIdsRef !== unlockedDoorIds) {
    propsRef.current.unlockedDoorIdsRef = unlockedDoorIds;
    propsRef.current.unlockedDoorSet = new Set(unlockedDoorIds);
  }
  if (propsRef.current.collectedKeyIdsRef !== collectedKeyIds) {
    propsRef.current.collectedKeyIdsRef = collectedKeyIds;
    propsRef.current.collectedKeySet = new Set(collectedKeyIds);
  }
  if (propsRef.current.collectedNoteIdsRef !== collectedNoteIds) {
    propsRef.current.collectedNoteIdsRef = collectedNoteIds;
    propsRef.current.collectedNoteSet = new Set(collectedNoteIds);
  }
  if (propsRef.current.collectedPickupIdsRef !== collectedPickupIds) {
    propsRef.current.collectedPickupIdsRef = collectedPickupIds;
    propsRef.current.collectedSet = new Set(collectedPickupIds);
  }
  if (propsRef.current.batteryPickupsOverride !== batteryPickups) {
    propsRef.current.batteryPickupsOverride = batteryPickups;
  }
  if (
    propsRef.current.respawnedCollectedIdsRef !== respawnedCollectedIds ||
    propsRef.current.respawnedPickupIdsRef !== respawnedPickupIds
  ) {
    propsRef.current.respawnedCollectedIdsRef = respawnedCollectedIds;
    propsRef.current.respawnedPickupIdsRef = respawnedPickupIds;
    propsRef.current.respawnedPickupIdSet = new Set(respawnedPickupIds);
    propsRef.current.respawnedCollectedSet = new Set(respawnedCollectedIds);
    propsRef.current.respawnedDirty = true;
  }
  propsRef.current.powerRestored = powerRestored;
  propsRef.current.pulledBreakerIdSet = new Set(pulledBreakerIds);
  propsRef.current.onFocusedBreakerChange = onFocusedBreakerChange;
  propsRef.current.hidingWardrobeId = hidingWardrobeId;
  propsRef.current.isHoldingBreath = isHoldingBreath;
  propsRef.current.spawnOverride = spawnOverride;
  propsRef.current.suppressRandomGhost = suppressRandomGhost;
  propsRef.current.pauseAmbientGhost = pauseAmbientGhost;
  propsRef.current.prologueJumpScareActive = prologueJumpScareActive;
  propsRef.current.onPrologueJumpScareComplete = onPrologueJumpScareComplete;
  propsRef.current.deathScareTick = deathScareTick;
  propsRef.current.doorTransitionTick = doorTransitionTick;
  propsRef.current.doorTransitionMode = doorTransitionMode;
  propsRef.current.doorTransitionAbortTick = doorTransitionAbortTick;
  propsRef.current.onDoorTransitionComplete = onDoorTransitionComplete;
  propsRef.current.stairDoorToggleTick = stairDoorToggleTick;
  propsRef.current.onNearbyStairDoorChange = onNearbyStairDoorChange;
  propsRef.current.entranceDoorToggleTick = entranceDoorToggleTick;
  propsRef.current.onNearbyEntranceDoorChange = onNearbyEntranceDoorChange;
  propsRef.current.fakeDoorImpulse = fakeDoorImpulse;
  propsRef.current.fpActionEvent = fpActionEvent;
  propsRef.current.scriptedPursuitSpawn = scriptedPursuitSpawn;
  propsRef.current.activeTaboo = activeTaboo;
  propsRef.current.stompTimestamp = stompTimestamp;
  propsRef.current.activeTrigger = activeTrigger;
  propsRef.current.gameStore = gameStore;
  propsRef.current.onFixedStep = onFixedStep;
  propsRef.current.heartbeatTension = heartbeatTension;
  propsRef.current.hallucinationGrade = hallucinationGrade;
  propsRef.current.cardiacOverloadRatio = cardiacOverloadRatio;
  propsRef.current.lastHeartbeatAt = lastHeartbeatAt;
  propsRef.current.batteryPercent = batteryPercentProp;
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
  propsRef.current.onGhostCaughtPlayer = onGhostCaughtPlayer;
  propsRef.current.onGhostBreachedWardrobe = onGhostBreachedWardrobe;
  propsRef.current.onLoadProgress = onLoadProgress;
  propsRef.current.onSceneReady = onSceneReady;
  propsRef.current.onFloorSwapProgress = onFloorSwapProgress;
  propsRef.current.onFloorSwapComplete = onFloorSwapComplete;
  propsRef.current.onFpsSample = onFpsSample;
  propsRef.current.onPointerLockStateChange = onPointerLockStateChange;

  useEffect(() => {
    if (!suspendLoop) {
      wakeLoopRef.current?.();
    }
  }, [suspendLoop]);

  // The 3D scene must finish warming up even while the cinematic covers it, so `paused` must not
  // gate the boot sequence. Only user-visible simulation is paused; the boot path always runs.

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    const cleanupStack: (() => void)[] = [];
    document.body.dataset.sceneReady = '0';
    document.body.dataset.shaderWarmed = '0';
    document.body.dataset.ghostPrewarmed = '0';

    const yieldPaint = () =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.clearTimeout(fallbackTimer);
          resolve();
        };
        const fallbackTimer = window.setTimeout(finish, 90);
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(finish);
        });
      });

    const yieldSlice = () =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.clearTimeout(fallbackTimer);
          resolve();
        };
        const fallbackTimer = window.setTimeout(finish, 48);
        window.requestAnimationFrame(finish);
      });

    const reportProgress = (percent: number, label: string) => {
      if (disposed) return;
      propsRef.current.onLoadProgress?.(percent, label);
    };

    // Lightweight warm-up stage timings (exposed on body.dataset for profiling / regression checks)
    const warmupTimings: Record<string, number> = {};
    let stageStartedAt = performance.now();
    const markStage = (name: string) => {
      const now = performance.now();
      warmupTimings[name] = Number((now - stageStartedAt).toFixed(1));
      stageStartedAt = now;
      document.body.dataset.warmupTimings = JSON.stringify(warmupTimings);
    };

    const reportStage = (stageId: SceneWarmupStageId) => {
      if (disposed) return;
      const st = getSceneWarmupStage(stageId);
      propsRef.current.onLoadProgress?.(st.percent, st.label);
    };

    async function bootScene() {
      if (!container || disposed) return;

      // Assigned once the render loop helpers exist, so the failure path can still recover.
      let recoverFromBootFailure: (() => void) | null = null;

      try {
      // ================= STAGE 1: WEBGL RENDERER & IBL ENVIRONMENT =================
      reportStage('init_renderer');
      await yieldPaint();
      if (disposed) return;

      const isSoftwareGl = detectSoftwareWebGL();
      // Exposed so verification scripts can distinguish real main-thread stalls from the
      // slow CPU rasterisation you get under SwiftShader/llvmpipe in headless Chrome.
      document.body.dataset.rendererClass = isSoftwareGl ? 'software' : 'gpu';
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
        propsRef.current.onSceneReady?.();
        return;
      }

      const initialQualityPreset = getGraphicsQualityPreset(propsRef.current.gameSettings.graphicsQuality);
      let appliedQuality = propsRef.current.gameSettings.graphicsQuality;
      let appliedShadowMapSize = initialQualityPreset.shadowMapSize;
      const initialDpr = Math.min(
        window.devicePixelRatio || 1,
        isSoftwareGl ? 1 : initialQualityPreset.maxPixelRatio
      );
      const ADAPTIVE_DPR_LEVELS = [1.0, 0.85, 0.72] as const;
      let adaptiveDprLevel = 0;
      let adaptiveSlowAccumMs = 0;
      let adaptiveFastAccumMs = 0;
      let appliedEffectiveDpr = initialDpr;
      renderer.setPixelRatio(initialDpr);
      document.body.dataset.effectiveDpr = String(Number(initialDpr.toFixed(2)));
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
      // Gameplay intentionally hides the OS cursor; interactive elements re-enable it via CSS.
      renderer.domElement.style.cursor = 'none';
      container.appendChild(renderer.domElement);
      document.body.dataset.graphicsQuality = appliedQuality;

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const onContextRestored = () => setContextLost(false);
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      cleanupStack.push(() => {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      });

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x010201);
      scene.fog = new THREE.FogExp2(0x010201, propsRef.current.voidFogConfig.baseDensity);

      reportProgress(26, '构建老楼环境反射贴图 (IBL)');
      await yieldSlice();
      if (disposed) return;

      const pmrem = new THREE.PMREMGenerator(renderer);
      // A 32×16 procedural gradient replaces RoomEnvironment's full room rebuild.
      // Same IBL look (warm ceiling bounce, dark wet floor) at a fraction of the boot cost:
      // the old path spent seconds rebuilding a room scene, rendering 6 cube faces and
      // convolving a 256px PMREM before the loading bar could advance.
      const envFloat = buildCorridorEnvData();
      const envHalf = new Uint16Array(envFloat.length);
      for (let i = 0; i < envFloat.length; i++) {
        envHalf[i] = THREE.DataUtils.toHalfFloat(envFloat[i]);
      }
      const envSource = new THREE.DataTexture(
        envHalf,
        32,
        16,
        THREE.RGBAFormat,
        THREE.HalfFloatType
      );
      envSource.mapping = THREE.EquirectangularReflectionMapping;
      envSource.colorSpace = THREE.LinearSRGBColorSpace;
      envSource.needsUpdate = true;
      const envTarget = pmrem.fromEquirectangular(envSource);
      envSource.dispose();
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.24;
      pmrem.dispose();
      cleanupStack.push(() => envTarget.dispose());

      const baseFov = propsRef.current.gameSettings.fov;
      const camera = new THREE.PerspectiveCamera(
        baseFov,
        (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
        0.08,
        72
      );
      markStage('rendererAndIBL');

      // Helper to upload every unique texture in an object tree in small per-frame batches
      // so turning around a corner to view signs/cobwebs/plaques never triggers a mid-game hitch
      const uploadedTextures = new WeakSet<THREE.Texture>();
      const uploadTexturesInObjectAsync = async (root: THREE.Object3D, batchSize = 6) => {
        const pending: THREE.Texture[] = [];
        const collectTex = (t: unknown) => {
          if (t instanceof THREE.Texture && !uploadedTextures.has(t)) {
            uploadedTextures.add(t);
            pending.push(t);
          }
        };
        root.traverse((obj) => {
          const mat = (obj as THREE.Mesh).material;
          if (!mat) return;
          const list = Array.isArray(mat) ? mat : [mat];
          for (let i = 0; i < list.length; i++) {
            const m = list[i] as unknown as Record<string, unknown>;
            collectTex(m.map);
            collectTex(m.bumpMap);
            collectTex(m.roughnessMap);
            collectTex(m.emissiveMap);
            collectTex(m.normalMap);
            collectTex(m.alphaMap);
          }
        });
        for (let i = 0; i < pending.length; i++) {
          if (disposed) return;
          renderer.initTexture(pending[i]);
          if ((i + 1) % batchSize === 0 && i + 1 < pending.length) {
            await yieldSlice();
          }
        }
      };

      // ================= STAGE 2: PROCEDURAL PBR TEXTURES & GPU UPLOAD =================
      reportStage('bake_textures');
      await yieldPaint();
      if (disposed) return;

      const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      // Real "墙皮" 3D sculpted peeling-plaster wall shell GLB + seamless photo fallback maps
      // + 7 high-detail 1990s GLB architectural props + 10 1F antique Chinese furniture GLBs;
      // on any load failure we silently fall back to procedural geometry / canvas textures.
      const [wallSurface, wallShell, propModels] = await Promise.all([
        loadWallPlasterMaps(maxAnisotropy),
        loadWallPlasterShell(maxAnisotropy),
        loadPropModelTemplates(maxAnisotropy),
      ]);
      if (disposed) {
        wallShell?.dispose();
        propModels?.dispose();
        return;
      }
      if (wallShell) {
        cleanupStack.push(() => wallShell.dispose());
      }
      if (propModels) {
        cleanupStack.push(() => propModels.dispose());
      }
      document.body.dataset.wallShellGlb = wallShell ? '1' : '0';
      document.body.dataset.propModelsGlb = `${propModels?.loadedCount ?? 0}/${PROP_MODEL_TOTAL_COUNT}`;
      const textures = createCorridorTextures(maxAnisotropy, wallSurface);
      cleanupStack.push(() => textures.dispose());
      if (textures.ready) {
        await textures.ready;
        if (disposed) return;
      }
      const ceilMaps = wallSurface ? createCeilingPlasterMaps(wallSurface, maxAnisotropy) : null;
      if (ceilMaps) {
        cleanupStack.push(() => {
          ceilMaps.albedo.dispose();
          ceilMaps.normal.dispose();
          ceilMaps.roughness.dispose();
        });
      }

      // Pre-upload every procedural, 3D wall-shell & GLB prop texture into VRAM in non-blocking batches
      const initialVramTextures: THREE.Texture[] = [
        ...textures.allTextures,
        ...(ceilMaps ? [ceilMaps.albedo, ceilMaps.normal, ceilMaps.roughness] : []),
        ...(wallShell ? wallShell.textures : []),
        ...(propModels ? propModels.textures : []),
      ];
      for (let i = 0; i < initialVramTextures.length; i++) {
        if (disposed) return;
        const tex = initialVramTextures[i];
        if (!uploadedTextures.has(tex)) {
          uploadedTextures.add(tex);
          renderer.initTexture(tex);
        }
        if ((i + 1) % 6 === 0 && i + 1 < initialVramTextures.length) {
          const uploadPct = 42 + Math.round(((i + 1) / initialVramTextures.length) * 12);
          reportProgress(uploadPct, '上传老楼 3D 墙皮与 PBR 贴图至显存');
          await yieldSlice();
        }
      }
      if (disposed) return;

      const floorWetnessUniforms = createFloorWetnessUniforms(
        getFloorWetnessProfile(propsRef.current.floorNumber),
        initialQualityPreset.wetnessQuality
      );
      markStage('textures');

      // ================= SHARED FLOOR MATERIALS =================
      const floorMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.terrazzoMap,
        normalMap: textures.terrazzoNormalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: textures.terrazzoRoughnessMap,
        roughness: 1.0,
        metalness: 0.08,
        envMapIntensity: 0.95,
      });
      applyWorldSpaceWetnessShader(floorMat, floorWetnessUniforms, 'world_wetness_terrazzo_v1');

      const roomWoodMat = new THREE.MeshStandardMaterial({
        color: 0xd4c8b8,
        map: textures.roomWoodMap,
        normalMap: textures.woodNormalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.78,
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
        normalMap: textures.concreteNormalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.94,
        metalness: 0.02,
        envMapIntensity: 0.42,
      });
      const ceilMat = new THREE.MeshStandardMaterial({
        color: 0xbcb5a6,
        ...(ceilMaps
          ? {
              map: ceilMaps.albedo,
              normalMap: ceilMaps.normal,
              normalScale: new THREE.Vector2(0.72, 0.72),
              roughnessMap: ceilMaps.roughness,
            }
          : {}),
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.42,
      });
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.wallMap,
        normalMap: textures.wallNormalMap,
        normalScale: new THREE.Vector2(0.78, 0.78),
        roughnessMap: textures.wallRoughnessMap,
        roughness: 0.96,
        metalness: 0.01,
        envMapIntensity: 0.45,
      });
      const roomPlasterMat = new THREE.MeshStandardMaterial({
        color: 0xdfd8c6,
        map: wallSurface ? textures.wallMap : textures.roomPlasterMap,
        normalMap: textures.wallNormalMap,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: textures.wallRoughnessMap,
        roughness: 0.96,
        metalness: 0.01,
        envMapIntensity: 0.45,
      });
      const parapetMat = new THREE.MeshStandardMaterial({
        color: 0x8a8f8a,
        map: textures.concreteMap,
        normalMap: textures.concreteNormalMap,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.55,
      });
      applyWorldSpaceWetnessShader(parapetMat, floorWetnessUniforms, 'world_wetness_concrete_v1');

      // ===== DOOR-EDGE WALL MATERIALS (方案 A：与 3D 墙壳同源贴图 + 同主题着色) =====
      // 门两侧短墙（<1.25m）与门楣走平面 Box，以前用的是另一套底色/法线强度，
      // 和浮雕墙壳挨在一起会明显"两块皮"。这里统一成墙壳同源的裁切墙皮贴图 +
      // DEFAULT_WALL_SHELL_COLORS 主题色 + tuneShellMaterial 的法线/粗糙/环境反射参数。
      const shellThemeColors: WallShellThemeColors = { ...DEFAULT_WALL_SHELL_COLORS };
      const doorEdgeMat = (themeColor: number, fallbackMap: THREE.Texture | null) =>
        new THREE.MeshStandardMaterial({
          color: themeColor,
          map: wallSurface ? textures.wallMap : fallbackMap,
          normalMap: textures.wallNormalMap,
          normalScale: new THREE.Vector2(0.82, 0.82),
          roughnessMap: textures.wallRoughnessMap,
          roughness: 0.96,
          metalness: 0.01,
          envMapIntensity: 0.45,
        });
      const doorEdgeMats: Partial<Record<keyof WallShellThemeColors, THREE.Material>> = {
        corridor: doorEdgeMat(shellThemeColors.corridor, textures.wallMap),
        plaster: doorEdgeMat(shellThemeColors.plaster, textures.roomPlasterMap),
        concrete: doorEdgeMat(shellThemeColors.concrete, textures.concreteMap),
        burnt: doorEdgeMat(shellThemeColors.burnt, textures.roomBurntMap),
        tile: doorEdgeMat(shellThemeColors.tile, textures.roomTileMap),
      };
      const beamMat = new THREE.MeshStandardMaterial({
        color: 0x1d211b,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.4,
      });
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
        ...Object.values(doorEdgeMats),
      ]);
      cleanupStack.push(() => sharedMats.forEach((m) => m.dispose()));

      // ================= STAGE 3: FLOOR ARCHITECTURE, PROPS & LIGHTING RIG =================
      reportStage('build_floor');
      await yieldPaint();
      if (disposed) return;

    // Respect per-mesh batch/shadow authoring: meshes flagged noShadowCast (tiny internal parts,
    // hair strands, glass domes, floor decals) never cast shadows, while merged silhouettes do.
    const enablePropShadows = (root: THREE.Object3D) => {
      if (isSoftwareGl) return;
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.receiveShadow = true;
        if (obj.userData.noShadowCast) {
          obj.castShadow = false;
          return;
        }
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (mat && mat.transparent && (!mat.depthWrite || mat.opacity < 0.35)) {
          obj.castShadow = false;
          return;
        }
        obj.castShadow = true;
      });
    };

    // ================= DYNAMIC COMPILED FLOOR STATE =================
    let activeTheme: FloorTheme = getFloorTheme(propsRef.current.floorNumber);
    let activeFloor: CompiledFloorData = compileFloorLayout(propsRef.current.floorNumber);
    let batchedArch: BatchedFloorArchitecture | null = null;
    let envRig: FloorEnvironmentRig | null = null;
    let rooftopSky: RooftopSkyRig | null = null;
    let rainField: RainFieldRig | null = null;
    let rainIntensitySmooth = activeTheme.rainIntensity;

    const floorRootGroup = new THREE.Group();
    scene.add(floorRootGroup);

    let doorRigs: (InteractiveDoorRig & { currentAngle: number })[] = [];
    let fakeDoorRigs = new Map<string, WallMountedFakeDoorRig>();
    let wardrobeRigs: (WardrobeRig & {
      openAmount: number;
      cachedBounds?: InteractionBox3 | null;
      cachedOpenAmount?: number;
    })[] = [];
    let breakerRigs: (CircuitBreakerRig & {
      leverAngle: number;
      id: string;
      cachedBounds?: InteractionBox3 | null;
      cachedLeverAngle?: number;
    })[] = [];
    let keyRigs: KeyPickupRig[] = [];
    let signRigs: DiegeticSignRig[] = [];
    let meterRigs: {
      spec: MeterBoxSpec;
      rig: ReturnType<typeof createMeterBoxGroup>;
      doorAngle: number;
      /** Authored hinge offset so the leaf can be mirrored onto the opposite jamb. */
      basePivotX: number;
      /** True once the cabinet door has been flipped to open away from the player. */
      mirrored: boolean;
      cachedBounds?: InteractionBox3 | null;
      cachedDoorAngle?: number;
      cachedMirrored?: boolean;
    }[] = [];
    let lampRigs: {
      id: string;
      x: number;
      z: number;
      isRoom: boolean;
      isStairwell: boolean;
      isLantern?: boolean;
      lightY?: number;
      rig: ReturnType<typeof createCorridorLampGroup>;
    }[] = [];
    let pooledLightSlotsDirty = true;
    let batteryPickups: {
      spec: BatteryPickupSpec;
      rig: ReturnType<typeof createBatteryPickupGroup>;
      hoverScale: number;
      cachedBounds?: InteractionBox3 | null;
    }[] = [];
    let storyNoteCachedFloor: CompiledFloorData | null = null;
    let storyNoteCachedBounds: InteractionBox3 | null = null;
    let roomFurnitureCullTargets: {
      roomKey: string;
      group: THREE.Group;
      cx: number;
      cz: number;
      radius: number;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
    }[] = [];
    let floorDisposers: (() => void)[] = [];
    // Real, persistent stairwell fire door (constant-closed prop) + 1F unit entrance door
    // + the cold stairwell window light. All floor-bound; reset on every swap.
    let stairDoorRig: FireDoorTransitionRig | null = null;
    let entranceDoorRig: FireDoorTransitionRig | null = null;
    let stairColdLight: THREE.PointLight | null = null;
    let propProgressionRig: FloorPropProgressionRig | null = null;
    let lastPropProgStage = -1;
    let lastPropProgMutated = -1;
    const propProgressInput: FloorProgressInput = {
      checkedMeters: 0,
      totalMeters: 0,
      collectedKeys: 0,
      totalKeys: 0,
      pulledBreakers: 0,
      totalBreakers: 0,
      powerRestored: false,
      floorNumber: 1,
    };
    let lastSpFloor = -1;
    let lastSpLoops = -1;
    let lastSpAudible = -1;
    let lastSpOccluded = -1;
    let lastSpCues = -1;
    const spatialListenerInput: SpatialListenerInput = {
      x: 0,
      z: 0,
      yaw: 0,
      roomKey: null,
      stage: 0,
    };
    let frameMutatedCat: ReactivePropCategory | null = null;
    let frameMutatedX = 0;
    let frameMutatedZ = 0;
    /**
     * Per-door swing sign decided at the instant the leaf starts opening: +1 keeps the
     * authored direction, -1 mirrors it so the leaf always swings AWAY from whoever
     * opened it (player or ghost). Doors never flip while they stay open.
     * Declared before `disposeCurrentFloor` so initial floor setup never hits a TDZ ReferenceError.
     */
    const liveDoorSwingSigns: Record<string, 1 | -1> = {};
    const doorWasOpen: Record<string, boolean> = {};
    /** Meter cabinets cannot swing into the wall, so "away" = hinge on the far jamb. */
    const liveMeterDoorMirrors: Record<string, boolean> = {};
    const meterWasOpen: Record<string, boolean> = {};

    const storyNoteRig = createStoryNotePickupGroup(textures);
    storyNoteRig.group.visible = false;
    scene.add(storyNoteRig.group);

    const disposeCurrentFloor = () => {
      for (const fn of floorDisposers) fn();
      floorDisposers = [];

      // Dispose all instance-owned geometries and non-shared materials inside floorRootGroup
      // (preserve shared GLB prop templates across floor swaps until component unmount)
      floorRootGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !isSharedPropGeometry(obj.geometry)) {
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m && !sharedMats.has(m) && !isSharedPropMaterial(m)) m.dispose();
          });
        }
      });
      floorRootGroup.clear();

      doorRigs = [];
      // 换楼层后门 id 会复用：摆向/开合沿革必须清空，否则新楼层第一次推门会沿用旧符号。
      for (const key of Object.keys(liveDoorSwingSigns)) delete liveDoorSwingSigns[key];
      for (const key of Object.keys(doorWasOpen)) delete doorWasOpen[key];
      for (const key of Object.keys(liveMeterDoorMirrors)) delete liveMeterDoorMirrors[key];
      for (const key of Object.keys(meterWasOpen)) delete meterWasOpen[key];
      fakeDoorRigs.clear();
      wardrobeRigs = [];
      breakerRigs = [];
      keyRigs = [];
      signRigs = [];
      meterRigs = [];
      lampRigs = [];
      pooledLightSlotsDirty = true;
      batteryPickups = [];
      roomFurnitureCullTargets = [];
      stairDoorRig = null;
      entranceDoorRig = null;
      stairColdLight = null;
      propProgressionRig = null;
      lastPropProgStage = -1;
      lastPropProgMutated = -1;
      spatialSoundscape.stopAll(0.15);
      lastSpFloor = -1;
      lastSpLoops = -1;
      lastSpAudible = -1;
      lastSpOccluded = -1;
      lastSpCues = -1;

      if (batchedArch) {
        scene.remove(batchedArch.group);
        batchedArch.dispose();
        batchedArch = null;
      }
      if (envRig) {
        scene.remove(envRig.group);
        envRig.dispose();
        envRig = null;
      }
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

    // Chunked, frame-yielding floor construction so the warm-up progress bar (and the 10.5s
    // opening cinematic running above it) never freezes while a 35m floor is assembled.
    // Also reused for 1F→7F stairwell hot-swaps behind the floor-stamp curtain.
    // Resolves `true` only when every stage finished; `false` means the build was superseded
    // (a newer swap started) or the component unmounted, and the floor must be treated as
    // incomplete — callers must not lift the curtain on a `false` result.
    let floorSwapToken = 0;
    const buildCompiledFloorAsync = async (
      floorData: CompiledFloorData,
      theme: FloorTheme,
      onProgress?: (percent: number, label: string) => void,
      /**
       * Stairwell hot-swaps reuse the boot builder, but the boot percentages (69 %…78 %)
       * describe a timeline that already spent 42 % on renderer/texture setup. Remapping
       * them into the swap band keeps the curtain's phosphor bar honest instead of
       * jumping straight to ~70 % when the player takes the stairs.
       */
      progressRemap?: { source: WarmupProgressBand; target: WarmupProgressBand }
    ): Promise<boolean> => {
      const token = ++floorSwapToken;
      const stillValid = () => !disposed && token === floorSwapToken;
      const emit = (percent: number, label: string) => {
        onProgress?.(
          progressRemap ? remapProgress(percent, progressRemap.source, progressRemap.target) : percent,
          label
        );
      };
      disposeCurrentFloor();

      floorMat.color.setHex(theme.floorTint);
      if (ceilMaps) {
        // Tint ceiling ~15% darker than walls, subtly inflected by theme.ceilTint mood (never pitch black)
        ceilMat.color
          .setHex(theme.wallTint)
          .multiplyScalar(0.72)
          .lerp(_ceilTintScratch.setHex(0xbcb5a6), 0.35)
          .lerp(_ceilThemeScratch.setHex(theme.ceilTint).multiplyScalar(2.6), 0.14);
      } else {
        ceilMat.color.setHex(theme.ceilTint);
      }
      wallMat.color.setHex(theme.wallTint);
      renderer.toneMappingExposure = theme.exposure;
      scene.background = new THREE.Color(theme.fogColor);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(theme.fogColor);
      }

      emit(69, '合批构筑当前楼层墙体、楼板与天花板');
      await yieldSlice();
      if (!stillValid()) return false;

      // 1 & 2. Batched Static Architecture (Slabs, Ceilings, Beams, 3D Peeling Wall Shells, Lintels & Parapets)
      // 走廊墙壳按本层 theme.wallTint 着色，门边件必须跟着换色，否则每层又会出现色差。
      (doorEdgeMats.corridor as THREE.MeshStandardMaterial).color.setHex(theme.wallTint);
      batchedArch = await buildBatchedFloorArchitectureAsync(
        floorData,
        {
          floorMat,
          roomWoodMat,
          roomTileMat,
          roomBurntMat,
          parapetMat,
          ceilMat,
          beamMat,
          wallMat,
          roomPlasterMat,
          wallShell,
          wallThemeColors: {
            corridor: theme.wallTint,
          },
          doorEdgeMats,
        },
        isSoftwareGl,
        yieldSlice
      );
      if (!stillValid()) return false;
      scene.add(batchedArch.group);
      document.body.dataset.staticBatchDraws = String(batchedArch.batchCount);
      document.body.dataset.staticUnbatchedCount = String(batchedArch.unbatchedCount);

      emit(70, '铺设铸铁管道、悬垂电缆与梁角蛛网');
      await yieldSlice();
      if (!stillValid()) return false;

      // 2b. Restrained 1999 Environment Details (Pipes, Hanging Cables, Cobwebs) & Per-Floor Instanced Particles
      envRig = createFloorEnvironmentRig(floorData, maxAnisotropy, isSoftwareGl);
      scene.add(envRig.group);
      document.body.dataset.envParticleCount = String(envRig.totalParticleCount);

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

      emit(71, '安装合页木门、铁门与挂锁');
      await yieldSlice();
      if (!stillValid()) return false;

      // 4. Interactive Hinged Room / Iron / 404 Doors
      for (let i = 0; i < floorData.doors.length; i++) {
        const dSpec = floorData.doors[i];
        const rig = createInteractiveDoorGroup(
          dSpec,
          textures,
          maxAnisotropy,
          propModels,
          floorData.floorNumber
        );
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        doorRigs.push({ ...rig, currentAngle: 0 });
        floorDisposers.push(rig.dispose);
        if ((i + 1) % 3 === 0) {
          await yieldSlice();
          if (!stillValid()) return false;
        }      }

      emit(72, '安装百叶木柜、配电闸与钥匙');
      await yieldSlice();
      if (!stillValid()) return false;

      // 5. Enterable Slatted Hiding Wardrobes
      for (let i = 0; i < floorData.wardrobes.length; i++) {
        const wSpec = floorData.wardrobes[i];
        const rig = createWardrobeGroup(wSpec, textures, propModels);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        wardrobeRigs.push({ ...rig, openAmount: 0 });
        floorDisposers.push(rig.dispose);
        await yieldSlice();
        if (!stillValid()) return false;
      }

      // 6. 3D Knife-Switch Circuit Breaker Box (4F v5.0 起一条链上可以有多把闸：副闸 → 主闸)
      for (const breakerSpec of floorData.breakers) {
        const rig = createCircuitBreakerGroup(breakerSpec, propModels);
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        breakerRigs.push({ ...rig, leverAngle: 0.85, id: breakerSpec.id });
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

      emit(73, '喷涂门牌、导向牌与安全出口灯箱');
      await yieldSlice();
      if (!stillValid()) return false;

      // 8. Diegetic 3D Wall Signs (Enamel Plaques, Directional Boards, Floor Stencils, Exit Lightboxes)
      const initialExitLit = !floorData.breaker || propsRef.current.powerRestored;
      for (const sSpec of floorData.signs) {
        const rig = createDiegeticSignGroup(sSpec, maxAnisotropy, initialExitLit);
        floorRootGroup.add(rig.group);
        signRigs.push(rig);
        floorDisposers.push(rig.dispose);
      }

      emit(74, '布置各户室内陈设与家具');
      await yieldSlice();
      if (!stillValid()) return false;

      // 9. Curated 1999 Room Interior Furniture Ensembles (1F, 2F & 3F mount curated GLB furniture)
      let roomLanternGlowMat: THREE.MeshStandardMaterial | null = null;
      let roomLanternKey: string | null = null;
      const floorReactiveMounts: ReactivePropMount[] = [];
      for (let i = 0; i < floorData.rooms.length; i++) {
        const roomInfo = floorData.rooms[i];
        const furn = createRoomFurnitureGroup(roomInfo, textures, floorData.floorNumber, propModels);
        if (floorData.floorNumber === 1 && furn.lanternGlowMat) {
          roomLanternGlowMat = furn.lanternGlowMat;
          roomLanternKey = roomInfo.key;
        }
        for (let m = 0; m < furn.reactiveMounts.length; m++) {
          floorReactiveMounts.push(furn.reactiveMounts[m]);
        }
        enablePropShadows(furn.group);
        floorRootGroup.add(furn.group);
        floorDisposers.push(furn.dispose);
        if (roomInfo.cells.length > 0) {
          const halfCell = CELL_SIZE * 0.5;
          let rMinX = Infinity;
          let rMaxX = -Infinity;
          let rMinZ = Infinity;
          let rMaxZ = -Infinity;
          let maxDist = CELL_SIZE * 0.75;
          for (let c = 0; c < roomInfo.cells.length; c++) {
            const cell = roomInfo.cells[c];
            rMinX = Math.min(rMinX, cell.x - halfCell);
            rMaxX = Math.max(rMaxX, cell.x + halfCell);
            rMinZ = Math.min(rMinZ, cell.z - halfCell);
            rMaxZ = Math.max(rMaxZ, cell.z + halfCell);
            const d = Math.hypot(cell.x - roomInfo.centerX, cell.z - roomInfo.centerZ) + CELL_SIZE * 0.75;
            if (d > maxDist) maxDist = d;
          }
          roomFurnitureCullTargets.push({
            roomKey: roomInfo.key,
            group: furn.group,
            cx: roomInfo.centerX,
            cz: roomInfo.centerZ,
            radius: maxDist,
            minX: rMinX,
            maxX: rMaxX,
            minZ: rMinZ,
            maxZ: rMaxZ,
          });
        }
        await yieldSlice();
        if (!stillValid()) return false;
      }

      if (floorData.floorNumber === 1) {
        const tenementProps = createFloor1TenementProps(floorData, textures, propModels);
        floorRootGroup.add(tenementProps.group);
        floorDisposers.push(tenementProps.dispose);
      } else if (floorData.floorNumber === 2) {
        const floor2Props = createFloor2TenementProps(propModels);
        if (floor2Props.items.length > 0) {
          enablePropShadows(floor2Props.group);
          floorRootGroup.add(floor2Props.group);
          floorDisposers.push(floor2Props.dispose);
          for (let m = 0; m < floor2Props.reactiveMounts.length; m++) {
            floorReactiveMounts.push(floor2Props.reactiveMounts[m]);
          }
          for (let i = 0; i < floor2Props.items.length; i++) {
            const item = floor2Props.items[i];
            const pad = item.radius + 0.5;
            roomFurnitureCullTargets.push({
              roomKey: '',
              group: item.group,
              cx: item.cx,
              cz: item.cz,
              radius: item.radius,
              minX: item.cx - pad,
              maxX: item.cx + pad,
              minZ: item.cz - pad,
              maxZ: item.cz + pad,
            });
          }
        } else {
          floor2Props.dispose();
        }
      } else if (floorData.floorNumber === 3) {
        const floor3Props = createFloor3TenementProps(propModels);
        if (floor3Props.mountedCount > 0) {
          enablePropShadows(floor3Props.group);
          floorRootGroup.add(floor3Props.group);
          floorDisposers.push(floor3Props.dispose);
          for (let m = 0; m < floor3Props.reactiveMounts.length; m++) {
            floorReactiveMounts.push(floor3Props.reactiveMounts[m]);
          }
          for (let i = 0; i < floor3Props.items.length; i++) {
            const item = floor3Props.items[i];
            const pad = item.radius + 0.5;
            roomFurnitureCullTargets.push({
              roomKey: '',
              group: item.group,
              cx: item.cx,
              cz: item.cz,
              radius: item.radius,
              minX: item.cx - pad,
              maxX: item.cx + pad,
              minZ: item.cz - pad,
              maxZ: item.cz + pad,
            });
          }
        } else {
          floor3Props.dispose();
        }
      } else if (floorData.floorNumber === 4) {
        const floor4Props = createFloor4TenementProps(propModels);
        if (floor4Props.mountedCount > 0) {
          enablePropShadows(floor4Props.group);
          floorRootGroup.add(floor4Props.group);
          floorDisposers.push(floor4Props.dispose);
          for (let m = 0; m < floor4Props.reactiveMounts.length; m++) {
            floorReactiveMounts.push(floor4Props.reactiveMounts[m]);
          }
          for (let i = 0; i < floor4Props.items.length; i++) {
            const item = floor4Props.items[i];
            const pad = item.radius + 0.5;
            roomFurnitureCullTargets.push({
              roomKey: '',
              group: item.group,
              cx: item.cx,
              cz: item.cz,
              radius: item.radius,
              minX: item.cx - pad,
              maxX: item.cx + pad,
              minZ: item.cz - pad,
              maxZ: item.cz + pad,
            });
          }
        } else {
          floor4Props.dispose();
        }
      } else if (
        floorData.floorNumber === 5 ||
        floorData.floorNumber === 6 ||
        floorData.floorNumber === 7
      ) {
        const floorCorridorProps = createFloorCorridorTenementProps(
          floorData.floorNumber,
          propModels
        );
        if (floorCorridorProps.mountedCount > 0) {
          enablePropShadows(floorCorridorProps.group);
          floorRootGroup.add(floorCorridorProps.group);
          floorDisposers.push(floorCorridorProps.dispose);
          for (let m = 0; m < floorCorridorProps.reactiveMounts.length; m++) {
            floorReactiveMounts.push(floorCorridorProps.reactiveMounts[m]);
          }
          for (let i = 0; i < floorCorridorProps.items.length; i++) {
            const item = floorCorridorProps.items[i];
            const pad = item.radius + 0.5;
            roomFurnitureCullTargets.push({
              roomKey: '',
              group: item.group,
              cx: item.cx,
              cz: item.cz,
              radius: item.radius,
              minX: item.cx - pad,
              maxX: item.cx + pad,
              minZ: item.cz - pad,
              maxZ: item.cz + pad,
            });
          }
        } else {
          floorCorridorProps.dispose();
        }
      }

      propProgressionRig = createFloorPropProgressionRig(floorReactiveMounts);
      floorDisposers.push(propProgressionRig.dispose);
      spatialSoundscape.setFloor(floorData.floorNumber);

      const fakeDoorsBuilt = createWallMountedFakeDoors(
        floorData,
        maxAnisotropy,
        propModels,
        textures
      );
      if (fakeDoorsBuilt.rigs.size > 0) {
        floorRootGroup.add(fakeDoorsBuilt.group);
        floorDisposers.push(fakeDoorsBuilt.dispose);
        for (const [suffix, rig] of fakeDoorsBuilt.rigs.entries()) {
          fakeDoorRigs.set(suffix, rig);
        }
      }

      const wallDecalsBuilt = createFloorWallDecalsGroup(floorData, textures);
      if (wallDecalsBuilt.group.children.length > 0) {
        floorRootGroup.add(wallDecalsBuilt.group);
        floorDisposers.push(wallDecalsBuilt.dispose);
      } else {
        wallDecalsBuilt.dispose();
      }

      emit(75, '安装集中电表箱与旋转铝盘');
      await yieldSlice();
      if (!stillValid()) return false;

      // 10. Per-Floor Electric Meter Boxes
      for (let i = 0; i < floorData.meters.length; i++) {
        const mSpec = floorData.meters[i];
        const rig = createMeterBoxGroup(textures, propModels);
        rig.group.position.set(mSpec.x, mSpec.y, mSpec.z);
        rig.group.rotation.y = mSpec.rotY;
        enablePropShadows(rig.group);
        floorRootGroup.add(rig.group);
        meterRigs.push({
          spec: mSpec,
          rig,
          doorAngle: 0,
          basePivotX: rig.doorPivot.position.x,
          mirrored: false,
        });
        if ((i + 1) % 2 === 0) {
          await yieldSlice();
          if (!stillValid()) return false;
        }
      }

      emit(76, '吊装声控灯并投放备用电池');
      await yieldSlice();
      if (!stillValid()) return false;

      // 11. Overhead Ceiling Lamps (Visual Bulbs — illuminated by 4-PointLight dynamic pool)
      const f1LanternPlacement =
        floorData.floorNumber === 1
          ? getFloorFurniturePlacements(1).find((p) => p.kind === 'furn_lantern') ?? null
          : null;
      const f1LanternRoom =
        f1LanternPlacement && roomLanternKey
          ? floorData.rooms.find((r) => r.key === roomLanternKey) ?? null
          : null;
      for (const lSpec of floorData.lamps) {
        // On 1F parlor room with the antique Chinese lantern, skip clashing bare white ceiling bulbs
        if (
          f1LanternRoom &&
          f1LanternRoom.cells.some(
            (c) => Math.abs(lSpec.x - c.x) <= CELL_SIZE * 0.55 && Math.abs(lSpec.z - c.z) <= CELL_SIZE * 0.55
          )
        ) {
          continue;
        }
        const rig = createCorridorLampGroup(propModels);
        rig.group.position.set(lSpec.x, FLOOR_HEIGHT, lSpec.z);
        rig.bulbMat.emissiveIntensity = 0.78;
        floorRootGroup.add(rig.group);
        lampRigs.push({ ...lSpec, rig });
      }
      if (floorData.floorNumber === 1 && f1LanternPlacement) {
        const lanternMat =
          roomLanternGlowMat ??
          new THREE.MeshStandardMaterial({
            color: 0xffd28a,
            emissive: 0xe8832a,
            emissiveIntensity: 1.05,
            roughness: 0.72,
          });
        if (!roomLanternGlowMat) {
          floorDisposers.push(() => lanternMat.dispose());
        }
        lampRigs.push({
          id: 'lamp-1f-parlor-lantern',
          x: f1LanternPlacement.x,
          z: f1LanternPlacement.z,
          isRoom: true,
          isStairwell: false,
          isLantern: true,
          lightY: 2.72,
          rig: { group: new THREE.Group(), bulbMat: lanternMat },
        });
      }

      // 12. Per-Floor Battery Pickups (static layout + any already-respawned emergency spares)
      const overrideBatteries = propsRef.current.batteryPickupsOverride;
      const effectiveBatteries = overrideBatteries ?? floorData.batteries;
      for (const bSpec of effectiveBatteries) {
        const rig = createBatteryPickupGroup(textures, bSpec.id);
        rig.group.position.set(bSpec.x, 0, bSpec.z);
        floorRootGroup.add(rig.group);
        batteryPickups.push({ spec: bSpec, rig, hoverScale: 1 });
      }

      // 13. Real stairwell annex behind a constant-closed fire door.
      // The '楼梯间' is a true space now: concrete bay cut behind the 'X' cell edge,
      // the 14-part stair assembly (9 risers + landing + barred window) standing at the
      // threshold, a cold cyan spill from the stair window, and a persistent prop-style
      // fire door whose leaf can be pushed open (E) and self-closes — the floor-change
      // cinematic plays against THIS door, so the player always walks out of a real
      // doorway onto the next floor instead of materialising mid-corridor.
      emit(77, '砌筑楼梯间、安装常闭防火门与冷光');
      const swSpec = floorData.stairwell;
      {
        const stairDoor = createFireDoorTransitionRig({
          propStyle: true,
          bandSide: 1,
          bandOpacityScale: 1.1,
        });
        stairDoor.group.position.set(swSpec.doorX, 0, swSpec.doorZ);
        stairDoor.group.rotation.y = swSpec.rotY;
        stairDoor.group.visible = true;
        stairDoor.setDoorAngle(0);
        stairDoor.update({ reveal: 1, openProgress: 0, timeSec: 0 });
        floorRootGroup.add(stairDoor.group);
        stairDoorRig = stairDoor;
        const doorRigRef = stairDoor;
        floorDisposers.push(() => doorRigRef.dispose());

        const stairAssembly = createStairwellAssemblyGroup(textures);
        stairAssembly.position.set(
          swSpec.doorX + swSpec.dirX * 1.45,
          0,
          swSpec.doorZ + swSpec.dirZ * 1.45
        );
        stairAssembly.rotation.y = swSpec.rotY;
        floorRootGroup.add(stairAssembly);

        // Cold stairwell light: the barred window at bay-local (1.05, 2.08, -1.75)
        // spills pale moonlight-blue across the concrete treads.
        const coldLight = new THREE.PointLight(0x9fd8ff, 7.2, 5.8, 2);
        {
          // Local→world using the same frame as stairwellLocal(): +Z(local) faces the corridor.
          const lx = 1.02;
          const lz = -1.7;
          const c = Math.cos(swSpec.rotY);
          const s = Math.sin(swSpec.rotY);
          coldLight.position.set(
            swSpec.doorX + swSpec.dirX * 1.45 + lx * c + lz * s,
            2.15,
            swSpec.doorZ + swSpec.dirZ * 1.45 - lx * s + lz * c
          );
        }
        floorRootGroup.add(coldLight);
        stairColdLight = coldLight;
      }

      // 1F only: the apartment block's unit entrance door sits right behind the foyer
      // spawn, so a new run also starts from a real doorway instead of open corridor.
      if (floorData.entranceDoor) {
        const entDoor = createFireDoorTransitionRig({
          showExitSign: false,
          plateLines: ['幸福里 4 号楼', '单元门 · 请随手关闭'],
          propStyle: true,
          bandSide: 1,
          bandOpacityScale: 0.5,
        });
        entDoor.group.position.set(floorData.entranceDoor.x, 0, floorData.entranceDoor.z);
        entDoor.group.rotation.y = floorData.entranceDoor.rotY;
        entDoor.group.visible = true;
        entDoor.setDoorAngle(0);
        entDoor.update({ reveal: 1, openProgress: 0, timeSec: 0 });
        floorRootGroup.add(entDoor.group);
        entranceDoorRig = entDoor;
        const entRigRef = entDoor;
        floorDisposers.push(() => entRigRef.dispose());
      }

      // 14. Story Note Placement
      storyNoteCachedFloor = null;
      storyNoteCachedBounds = null;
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

      // 16. Pre-upload floor-bound CanvasTextures (plaques, signs, cobwebs, sky…) so the
      // first glimpse of the new corridor never hitches on a synchronous GPU upload.
      // The boot path used to do this separately; doing it here means stairwell
      // hot-swaps get the same treatment before the curtain lifts.
      emit(78, '上传门牌、导向牌与天空贴图至显存');
      await uploadTexturesInObjectAsync(floorRootGroup);
      if (!stillValid()) return false;
      // These are assigned inside this async builder, so read them through a widened cast
      // (TypeScript's flow analysis would otherwise narrow them to `null` at this point).
      const builtEnvRig = envRig as FloorEnvironmentRig | null;
      if (builtEnvRig) {
        await uploadTexturesInObjectAsync(builtEnvRig.group);
      }
      if (!stillValid()) return false;
      const builtRooftopSky = rooftopSky as RooftopSkyRig | null;
      if (builtRooftopSky) {
        await uploadTexturesInObjectAsync(builtRooftopSky.group);
      }
      if (!stillValid()) return false;
      return true;
    };

      await buildCompiledFloorAsync(activeFloor, activeTheme, reportProgress);
      if (disposed) return;
      markStage('floorBuild');

      // (Floor-bound CanvasTextures are now pre-uploaded at the tail of buildCompiledFloorAsync,
      // so stairwell hot-swaps and the boot path share one upload path.)

      reportProgress(80, '唤醒怨灵与漂浮尘埃粒子');
      await yieldSlice();
      if (disposed) return;

    // ================= PALE ONRYO FEMALE GHOST + FLOATING DUST =================
    const paleGhost = createPaleGhostGroup(textures);
    scene.add(paleGhost.group);

    // Swap in the baked Blender hero asset (11.5k tris, 4 NLA actions) BEFORE the Stage 4
    // precompile pass, so the SkinnedMesh skinning program is linked inside the composer's
    // render target instead of hitching on the first scare.
    await upgradePaleGhostWithGlb(paleGhost);
    if (disposed) return;
    document.body.dataset.paleGhostGlb = paleGhost.glb ? '1' : '0';
    await uploadTexturesInObjectAsync(paleGhost.group);
    if (disposed) return;

    const dustCloud = createCorridorDustPointCloud(DUST_PARTICLE_COUNT);
    const applyDustDrawRatio = (ratio: number) => {
      const safe = Math.max(0, Math.min(1, ratio));
      dustCloud.geometry.setDrawRange(0, Math.max(1, Math.round(dustCloud.count * safe)));
    };
    applyDustDrawRatio(initialQualityPreset.dustDrawRatio);
    dustCloud.material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    dustCloud.points.visible = !activeFloor.openSky;
    scene.add(dustCloud.points);

    // ================= DARKER NOCTURNAL LIGHTING RIG (4 POOLED LAMPS + 1 ARC = 5 POINTLIGHTS) =================
    let hemiBaseIntensity = activeFloor.openSky ? 0.34 : activeFloor.hasCourtyard ? 0.28 : 0.16;
    const hemiLight = new THREE.HemisphereLight(activeTheme.hemiColor, 0x181c17, hemiBaseIntensity);
    scene.add(hemiLight);

    const dirKey = new THREE.DirectionalLight(0xc29862, activeFloor.openSky || activeFloor.hasCourtyard ? 0.24 : 0.11);
    dirKey.position.set(2.5, 6.0, 3.0);
    dirKey.castShadow = false;
    scene.add(dirKey);

    const pooledLights: THREE.PointLight[] = [
      new THREE.PointLight(0xdc9a42, 2.5, 8.6, 2.0),
      new THREE.PointLight(0xdc9a42, 2.3, 8.4, 2.0),
      new THREE.PointLight(0xdc9a42, 2.1, 8.0, 2.0),
      new THREE.PointLight(0x5d93a8, 2.1, 7.8, 2.0),
    ];
    pooledLights.forEach((l) => {
      l.position.set(activeFloor.spawn.x, FLOOR_HEIGHT - 0.54, activeFloor.spawn.z);
      scene.add(l);
    });
    const pooledLightSlots: {
      assignedId: string | null;
      pendingId: string | null;
      fade: number;
      isStairwell: boolean;
      isLantern: boolean;
    }[] = pooledLights.map(() => ({
      assignedId: null,
      pendingId: null,
      fade: 1,
      isStairwell: false,
      isLantern: false,
    }));
    // Pre-allocated scratch buffers for zero-GC per-frame LOS-prioritized lamp pooling
    const _lampScores: { idx: number; visible: boolean; distSq: number }[] = [];
    const _desiredLampIdx: number[] = [-1, -1, -1, -1];
    const _claimedDesired: boolean[] = [false, false, false, false];
    const _slotTargetIdx: number[] = [-1, -1, -1, -1];

    const arcLight = new THREE.PointLight(0x88d8ff, 0, 6.2, 1.9);
    scene.add(arcLight);

    // ================= FLOOR-TRANSITION FIRE DOOR SET PIECE =================
    // Built once here; only visible during the scripted 1.5–2.5s "push the fire door open"
    // performance that covers entering a floor / ascending the stairwell. All animation is
    // driven by the tick loop script below (zero per-frame React renders).
    const fireDoorRig = createFireDoorTransitionRig();
    scene.add(fireDoorRig.group);
    // Dormant until the tick script places and reveals it. The warm-up stage draws it once
    // behind the loading curtain so its materials/textures never compile on showtime.
    fireDoorRig.group.visible = false;

    // Camera-parented black veil: a true black frame painted over the already-rendered scene,
    // used to hand off from the loading curtain and to veil the push-through. The scene itself
    // must NOT be reported as frozen while this plays, or the performance would be paused.
    const doorVeilMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const doorVeilGeo = new THREE.PlaneGeometry(2, 2);
    const doorVeil = new THREE.Mesh(doorVeilGeo, doorVeilMat);
    doorVeil.position.set(0, 0, -0.22);
    doorVeil.frustumCulled = false;
    doorVeil.renderOrder = 999;
    doorVeil.visible = false;
    camera.add(doorVeil);
    scene.add(camera);

    const themeLampBase = _themeLampColor.setHex(activeTheme.lampColor);
    let themeLampScale = activeTheme.lampIntensity;
    const themeStairColor = new THREE.Color();
    const applyThemeLightColors = (theme: FloorTheme) => {
      themeLampBase.setHex(theme.lampColor);
      themeLampScale = theme.lampIntensity;
      hemiLight.color.setHex(theme.hemiColor);
      hemiBaseIntensity = activeFloor.openSky ? 0.34 : activeFloor.hasCourtyard ? 0.28 : 0.16;
      hemiLight.intensity = hemiBaseIntensity;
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

    reportProgress(82, '架设铁壳手电、体积光锥与后期胶片管线');
    await yieldSlice();
    if (disposed) return;

    // ================= 1999 HANDHELD FLASHLIGHT + CHEN MO FP ARMS + VOLUMETRIC CONES =================
    const handheldFlashlight = createHandheldFlashlightGroup(textures);
    scene.add(handheldFlashlight.group);
    document.body.dataset.flashlightModel = 'visible';

    // Load Chen Mo's first-person rigged arms viewmodel (`char_chenmo_fp_arms.glb`) BEFORE Stage 4
    // shader precompilation; keep `handheldFlashlight` dormant underneath as automatic fallback.
    const chenMoFpArms: ChenMoFpArmsRig | null = await loadChenMoFpArmsRig();
    if (disposed) {
      chenMoFpArms?.dispose();
      return;
    }
    document.body.dataset.fpArmsGlb = chenMoFpArms ? '1' : '0';
    if (chenMoFpArms) {
      camera.add(chenMoFpArms.group);
      handheldFlashlight.group.visible = false;
      await uploadTexturesInObjectAsync(chenMoFpArms.group);
      if (disposed) return;
      chenMoFpArms.warmupSampleAllClips();
    }

    // Load Chen Mo's first-person lower-body rig (`char_chenmo_fp_legs.glb`) in world space
    // BEFORE Stage 4 shader precompilation so looking down shows coat hem, trousers & leather shoes.
    const chenMoFpLegs: ChenMoFpLegsRig | null = await loadChenMoFpLegsRig();
    if (disposed) {
      chenMoFpArms?.dispose();
      chenMoFpLegs?.dispose();
      return;
    }
    document.body.dataset.fpLegsGlb = chenMoFpLegs ? '1' : '0';
    if (chenMoFpLegs) {
      scene.add(chenMoFpLegs.group);
      await uploadTexturesInObjectAsync(chenMoFpLegs.group);
      if (disposed) {
        scene.remove(chenMoFpLegs.group);
        chenMoFpLegs.dispose();
        return;
      }
      chenMoFpLegs.warmupSampleAllClips();
    }

    const flashlight = new THREE.SpotLight(0xffe9be, 25.0, 23.0, Math.PI / 4.3, 0.48, 1.55);
    flashlight.map = textures.flashlightCookieMap;
    flashlight.position.set(activeFloor.spawn.x, 1.56, activeFloor.spawn.z);
    flashlight.target.position.set(activeFloor.spawn.x, 1.4, activeFloor.spawn.z - 2.5);
    if (!isSoftwareGl) {
      flashlight.castShadow = true;
      flashlight.shadow.mapSize.set(initialQualityPreset.shadowMapSize, initialQualityPreset.shadowMapSize);
      flashlight.shadow.camera.near = 0.14;
      flashlight.shadow.camera.far = 23.0;
      flashlight.shadow.bias = -0.0005;
      flashlight.shadow.normalBias = 0.03;
      flashlight.shadow.focus = 1;
    }
    scene.add(flashlight, flashlight.target);

    const flashlightSpill = new THREE.SpotLight(0xffe0aa, 2.2, 7.5, Math.PI / 2.6, 0.92, 2.0);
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
    // "流畅/标准" presets may render only the outer volumetric cone to halve additive fill-rate
    let volCoreEnabled = initialQualityPreset.dualVolumetricBeam;

    // ================= POST-PROCESSING (HARDWARE GPU ONLY) =================
    const initialW = container.clientWidth || window.innerWidth;
    const initialH = Math.max(1, container.clientHeight || window.innerHeight);
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let filmPass: ShaderPass | null = null;
    let outputPass: OutputPass | null = null;
    // bloomScale is the quality preset's share of full optical bloom strength
    let bloomScale = initialQualityPreset.bloomScale;
    let bloomResolutionDivisor = Math.max(2, initialQualityPreset.bloomResolutionDivisor);
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      // Honour the active quality preset's pixel ratio instead of hard-coding 2x retina buffers
      composer.setPixelRatio(initialDpr);
      composer.setSize(initialW, initialH);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(
          Math.max(1, Math.floor(initialW / bloomResolutionDivisor)),
          Math.max(1, Math.floor(initialH / bloomResolutionDivisor))
        ),
        0.34 * bloomScale,
        0.44,
        0.84
      );
      composer.addPass(bloomPass);
      outputPass = new OutputPass();
      composer.addPass(outputPass);
      filmPass = new ShaderPass(ANALOG_HORROR_FILM_SHADER);
      composer.addPass(filmPass);
    }
    document.body.dataset.postPipeline = composer ? 'composer' : 'direct';

      const ROOM_FURNITURE_CULL_DIST = 24;
      const updateRoomFurnitureCulling = (px: number, pz: number) => {
        for (let i = 0; i < roomFurnitureCullTargets.length; i++) {
          const entry = roomFurnitureCullTargets[i];
          const inRoom =
            px >= entry.minX &&
            px <= entry.maxX &&
            pz >= entry.minZ &&
            pz <= entry.maxZ;
          if (inRoom) {
            if (!entry.group.visible) entry.group.visible = true;
            continue;
          }
          const distToBounds = Math.max(
            0,
            Math.hypot(px - entry.cx, pz - entry.cz) - entry.radius
          );
          const threshold = entry.group.visible
            ? ROOM_FURNITURE_CULL_DIST + 1.0
            : ROOM_FURNITURE_CULL_DIST;
          const shouldShow = distToBounds <= threshold;
          if (entry.group.visible !== shouldShow) {
            entry.group.visible = shouldShow;
          }
        }
      };

      const renderFrame = () => {
      if (composer && getGraphicsQualityPreset(appliedQuality).enablePostProcessing) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    /**
     * Async, frame-sliced shader pre-compilation.
     *
     * Critical detail: `renderer.compile(scene, camera)` compiles the program variant for
     * "rendering straight to the canvas" (ACES tone mapping + sRGB output). The real pipeline
     * draws the scene into an EffectComposer RenderTarget, which selects a DIFFERENT program
     * variant (no tone mapping, linear working color space). The old synchronous warm-up
     * therefore compiled the wrong variant and the first `composer.render()` still blocked for
     * several seconds — which is exactly the frozen 68% progress bar.
     *
     * Here we bind the composer's write buffer first, then compile scene chunks plus every
     * post-processing pass material with `compileAsync` so the GPU compiles in parallel
     * (KHR_parallel_shader_compile) while the warm-up bar keeps animating.
     */
    const precompileSceneShaders = async (
      reportStage: (percent: number, label: string) => void = reportProgress,
      progressRemap?: { source: WarmupProgressBand; target: WarmupProgressBand }
    ) => {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const prevTarget = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;
      const emitStage = (percent: number, label: string) => {
        reportStage(
          progressRemap ? remapProgress(percent, progressRemap.source, progressRemap.target) : percent,
          label
        );
      };

      // Bind the exact render target the composer uses for the scene pass so the compiled
      // program variant matches what will actually be drawn at runtime.
      let boundTarget: THREE.WebGLRenderTarget | null = null;
      if (composer) {
        const composerInternals = composer as unknown as {
          renderTarget1?: THREE.WebGLRenderTarget;
          writeBuffer?: THREE.WebGLRenderTarget;
        };
        boundTarget = composerInternals.writeBuffer ?? composerInternals.renderTarget1 ?? null;
      }
      if (boundTarget) {
        renderer.setRenderTarget(boundTarget);
      }
      renderer.autoClear = false;

      // Temporarily reveal dormant FX so their shader programs are linked during warm-up
      const prevGhostVisible = paleGhost.group.visible;
      const prevGhostOpacityMats = paleGhost.materials.map((m) => m.opacity);
      const prevBeamVis = volBeamMesh.visible;
      const prevCoreVis = volCoreMesh.visible;
      const prevDustVis = dustCloud.points.visible;
      const prevNoteVis = storyNoteRig.group.visible;
      const prevSparkVis = meterRigs[0]?.rig.sparkGroup.visible ?? false;
      const prevArcIntensity = arcLight.intensity;

      const ghostProbe = paleGhost.group;
      ghostProbe.visible = true;
      // Place the probe on the camera's REAL forward vector instead of a hard-coded -Z
      // offset. On any spawn that does not face -Z the old fixed position fell outside the
      // view frustum, so `frustumCulled` skipped the probe and the warm-up frames never
      // actually drew lin_suqiu.glb — its SkinnedMesh programs then compiled cold on the
      // first real encounter.
      camera.updateMatrixWorld(true);
      _camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const probeX = camera.position.x + _camForward.x * 2.4;
      const probeZ = camera.position.z + _camForward.z * 2.4;
      ghostProbe.position.set(probeX, 0, probeZ);
      // Matches the runtime orientation (camState.yaw + Math.PI) expressed in world space.
      ghostProbe.rotation.y = Math.atan2(_camForward.x, _camForward.z);
      ghostProbe.updateMatrixWorld(true);
      paleGhost.setOpacity(1);
      paleGhost.animate(0.1, 0, 1, 0.4, 0.4, 0);
      // Build the one-shot scare AnimationAction + sample its skinned pose during warm-up,
      // otherwise the very first real jumpscare creates the action and uploads bone matrices
      // on the frame it fires (a visible hitch). Restore the idle clip afterwards.
      if (paleGhost.glb) {
        paleGhost.glb.playClip('lunge_jumpscare', 0.01, true);
        paleGhost.glb.update(0.05);
        paleGhost.glb.playClip('idle_peek', 0.01);
      }
      // Keep every ghost child's `castShadow` EXACTLY as it will be at the real encounter
      // (the GLB rig bakes it per mesh). Toggling it here would link depth variants the
      // runtime never uses. Only disable frustum culling for the warm-up frames so the
      // shadow pass really rasterizes the skinned mesh.
      const prevGhostFrustumCulled: boolean[] = [];
      const ghostProbeMeshes: THREE.Mesh[] = [];
      paleGhost.group.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        ghostProbeMeshes.push(mesh);
        prevGhostFrustumCulled.push(mesh.frustumCulled);
        mesh.frustumCulled = false;
      });
      // Snapshot the beam rig so the warm-up can aim it at the probe and restore afterwards.
      const prevFlashPos = flashlight.position.clone();
      const prevFlashTargetPos = flashlight.target.position.clone();
      const prevFlashIntensity = flashlight.intensity;
      const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      volBeamMesh.visible = true;
      volCoreMesh.visible = true;
      dustCloud.points.visible = true;
      storyNoteRig.group.visible = true;
      arcLight.position.set(camState.x, 1.5, camState.z - 1.5);
      arcLight.intensity = 1.2;
      if (meterRigs[0]) meterRigs[0].rig.sparkGroup.visible = true;

      // The flashlight is the only shadow source in the corridor. Its `castShadow` is NEVER
      // toggled at runtime: flipping it changes the program cache key for every shadow-casting
      // material and forces Three.js to recompile the whole floor (the 0.5–2s freeze on the
      // first torch-off / wardrobe hide). Keep this variant fixed for the entire lifetime and
      // freeze the shadow map instead (see the render loop's `shadowMap.autoUpdate`).
      flashlight.castShadow = !isSoftwareGl;
      flashlight.shadow.needsUpdate = true;

      // Ensure all room furniture groups are visible during shader precompilation so no room
      // GLB shader compiles cold on first approach.
      for (let i = 0; i < roomFurnitureCullTargets.length; i++) {
        roomFurnitureCullTargets[i].group.visible = true;
      }

      // Compile in small chunks. `compileAsync` still runs a synchronous `compile()` pass first
      // (program creation blocks), so each chunk must stay small: we compile the floor's prop
      // children in batches instead of handing over the whole 35m floor at once.
      const propChildren = [...floorRootGroup.children];
      const propBatches: THREE.Object3D[][] = [];
      const PROP_BATCH_SIZE = 6;
      for (let i = 0; i < propChildren.length; i += PROP_BATCH_SIZE) {
        propBatches.push(propChildren.slice(i, i + PROP_BATCH_SIZE));
      }

      // Every floor-bound effect must be linked here, not on the first visible frame:
      // the rain field (3F/7F), the rooftop sky dome (7F), the folklore props rig and the
      // handheld flashlight are ALL separate scene children, so they never showed up in
      // the prop batches above. Leaving them out meant the first frame after the curtain
      // lifted still compiled their programs synchronously — the exact hitch the curtain
      // is supposed to hide, and the reason upper floors felt heavier than 1F.
      const chunks: { label: string; percent: number; nodes: THREE.Object3D[] }[] = [
        {
          label: '预编译楼层架构与墙体着色器',
          percent: 83,
          nodes: batchedArch ? [batchedArch.group] : [],
        },
        {
          label: '预编译管道蛛网、民俗陈设与手电着色器',
          percent: 85,
          nodes: [
            ...(envRig ? [envRig.group] : []),
            ...(chenMoFpArms ? [chenMoFpArms.group] : []),
            ...(chenMoFpLegs ? [chenMoFpLegs.group] : []),
            handheldFlashlight.group,
          ],
        },
        {
          label: '预编译怨灵寿衣、体积光与拾取物着色器',
          percent: 87,
          nodes: [ghostProbe, volBeamMesh, volCoreMesh, storyNoteRig.group],
        },
        {
          label: '预编译尘埃、雨幕与天台天空着色器',
          percent: 89,
          nodes: [
            dustCloud.points,
            ...(rainField ? [rainField.points] : []),
            ...(rooftopSky ? [rooftopSky.group] : []),
          ],
        },
      ];

      try {
        for (const chunk of chunks) {
          if (disposed) break;
          emitStage(chunk.percent, chunk.label);
          await yieldSlice();
          if (disposed) break;
          for (const node of chunk.nodes) {
            if (disposed) break;
            await renderer.compileAsync(node, camera, scene);
          }
        }

        // Props: strictly monotonic 91%..94% band so the bar never steps backwards
        for (let i = 0; i < propBatches.length; i++) {
          if (disposed) break;
          const pct = 91 + Math.round(((i + 1) / propBatches.length) * 3);
          emitStage(pct, `预编译楼道陈设与灯罩着色器 (${i + 1}/${propBatches.length})`);
          await yieldSlice();
          if (disposed) break;
          for (const node of propBatches[i]) {
            if (disposed) break;
            await renderer.compileAsync(node, camera, scene);
          }
        }

        // Post-processing materials: compiled one per frame so the main thread stays responsive
        emitStage(95, '预编译泛光、胶片颗粒与暗角色散后期管线');
        await yieldSlice();
        if (!disposed) {          const postMaterials: THREE.Material[] = [];
          if (bloomPass) {
            const bloom = bloomPass as unknown as {
              materialHighPassFilter?: THREE.Material;
              separableBlurMaterials?: THREE.Material[];
              compositeMaterial?: THREE.Material;
            };
            if (bloom.materialHighPassFilter) postMaterials.push(bloom.materialHighPassFilter);
            if (bloom.separableBlurMaterials) postMaterials.push(...bloom.separableBlurMaterials);
            if (bloom.compositeMaterial) postMaterials.push(bloom.compositeMaterial);
          }
          if (outputPass?.material) postMaterials.push(outputPass.material);
          if (filmPass?.material) postMaterials.push(filmPass.material);

          const quadScene = new THREE.Scene();
          const quadCam = new THREE.Camera();
          const quadGeo = new THREE.PlaneGeometry(2, 2);
          const quadMesh = new THREE.Mesh(quadGeo, postMaterials[0] ?? new THREE.MeshBasicMaterial());
          quadScene.add(quadMesh);
          for (let i = 0; i < postMaterials.length; i++) {
            if (disposed) break;
            quadMesh.material = postMaterials[i];
            renderer.compile(quadScene, quadCam, quadScene);
            // One pass material per frame keeps the main thread responsive
            await yieldSlice();
          }
          quadGeo.dispose();
          quadScene.clear();
        }

        // Final safety net: `compileAsync` links a program but does not guarantee the
        // shadow-depth variant for a SkinnedMesh, and it never uploads a texture. Draw the
        // ghost for real into the composer target a few times while the curtain still hides
        // the screen. This is what actually removes the multi-second freeze on first reveal.
        emitStage(97, '预热怨灵蒙皮与阴影通道');
        await yieldSlice();
        if (!disposed) {
          // Aim the beam at the probe so the flashlight's shadow pass really draws the
          // skinned ghost into its depth map (the forward-only `compileAsync` never does).
          flashlight.position.copy(camera.position);
          flashlight.target.position.set(probeX, 1.1, probeZ);
          flashlight.target.updateMatrixWorld(true);
          flashlight.intensity = 25;
          renderer.shadowMap.autoUpdate = true;
          for (let i = 0; i < 6; i++) {
            if (disposed) break;
            ghostProbe.visible = true;
            ghostProbe.updateMatrixWorld(true);
            paleGhost.setOpacity(1);
            paleGhost.animate(0.1 + i * 0.05, 0, 1, 0.4, 0.4, 0);
            renderer.shadowMap.needsUpdate = true;
            renderFrame();
            (renderer.getContext() as WebGL2RenderingContext).flush();
            await yieldPaint();
          }
        }

        // 「推开防火门」演出构件同样是休眠对象（门扇 / 门框 / 安全出口牌 / 门缝光带 /
        // 相机黑幕）。若等第一帧推门才现编程序，弱机（尤其软件渲染）首帧会阻塞数秒，
        // 兜底定时器甚至会把它误判为卡死而跳过演出。这里在遮罩之下真实画两帧预热。
        emitStage(98, '预热防火门、安全出口牌与推门黑幕');
        await yieldSlice();
        if (!disposed) {
          const prevDoorVisible = fireDoorRig.group.visible;
          const prevVeilVisible = doorVeil.visible;
          const prevVeilOpacity = doorVeilMat.opacity;
          try {
            camera.updateMatrixWorld(true);
            _camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
            const doorProbeX = camera.position.x + _camForward.x * 2.1;
            const doorProbeZ = camera.position.z + _camForward.z * 2.1;
            fireDoorRig.group.position.set(doorProbeX, 0, doorProbeZ);
            fireDoorRig.group.rotation.y = Math.atan2(
              camera.position.x - doorProbeX,
              camera.position.z - doorProbeZ
            );
            fireDoorRig.group.visible = true;
            doorVeil.visible = true;
            doorVeilMat.opacity = 0.999;
            fireDoorRig.setDoorAngle(0.7);
            fireDoorRig.update({ reveal: 1, openProgress: 1, timeSec: 0.12 });
            await renderer.compileAsync(fireDoorRig.group, camera, scene);
            if (!disposed) {
              // compileAsync 只链接程序；贴图上传与半透明混合管线仍要真实绘制才算预热。
              for (let i = 0; i < 2; i++) {
                if (disposed) break;
                fireDoorRig.update({
                  reveal: 1,
                  openProgress: 0.55 + i * 0.45,
                  timeSec: 0.12 + i * 0.06,
                });
                renderFrame();
                (renderer.getContext() as WebGL2RenderingContext).flush();
                await yieldPaint();
              }
            }
          } finally {
            fireDoorRig.group.visible = prevDoorVisible;
            fireDoorRig.setDoorAngle(0);
            fireDoorRig.update({ reveal: 0, openProgress: 0, timeSec: 0 });
            doorVeil.visible = prevVeilVisible;
            doorVeilMat.opacity = prevVeilOpacity;
          }
        }
      } finally {
        // Restore every temporarily revealed effect
        ghostProbe.visible = prevGhostVisible;
        paleGhost.materials.forEach((m, i) => {
          m.opacity = prevGhostOpacityMats[i] ?? m.opacity;
        });
        if (prevGhostVisible && !forceGhostOnStart) paleGhost.setOpacity(0);
        for (let i = 0; i < ghostProbeMeshes.length; i++) {
          ghostProbeMeshes[i].frustumCulled = prevGhostFrustumCulled[i];
        }
        ghostProbe.updateMatrixWorld(true);
        flashlight.position.copy(prevFlashPos);
        flashlight.target.position.copy(prevFlashTargetPos);
        flashlight.target.updateMatrixWorld(true);
        flashlight.intensity = prevFlashIntensity;
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
        volBeamMesh.visible = prevBeamVis;
        volCoreMesh.visible = prevCoreVis;
        dustCloud.points.visible = prevDustVis;
        storyNoteRig.group.visible = prevNoteVis;
        if (meterRigs[0]) meterRigs[0].rig.sparkGroup.visible = prevSparkVis;
        arcLight.intensity = prevArcIntensity;
        renderer.autoClear = prevAutoClear;
        renderer.setRenderTarget(prevTarget);
        void gl;
      }
    };
    // Streams stairwell floor-swap build progress to the transition curtain's phosphor bar.
    // No-op when no curtain is listening (e.g. progress callbacks detached).
    const reportSwapStage = (percent: number, label: string) => {
      if (disposed) return;
      propsRef.current.onFloorSwapProgress?.(percent, label);
    };

    // ================= CAMERA, MOVEMENT, COLLISION & GHOST STATE =================
    const keys = new Set<string>();
    let spawnX = activeFloor.spawn.x;
    let spawnZ = activeFloor.spawn.z;
    let spawnYaw = activeFloor.spawn.yaw;
    let forceGhostOnStart = false;
    let ghostDisabled = false;

    let hasUrlPosParam = false;
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const posParam = urlParams.get('pos');
      if (posParam) {
        hasUrlPosParam = true;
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
      ghostDisabled = urlParams.get('noghost') === '1';
    }
    if (!hasUrlPosParam && propsRef.current.spawnOverride) {
      const ov = propsRef.current.spawnOverride;
      const clamped = clampToCompiledFloor(activeFloor, ov.x, ov.z);
      const initColliders = buildActiveFloorColliders(
        activeFloor,
        propsRef.current.openDoorSet,
        propsRef.current.hidingWardrobeId
      );
      const safe = resolveCircleWallCollision(clamped.x, clamped.z, 0, 0, PLAYER_RADIUS, initColliders);
      spawnX = safe.x;
      spawnZ = safe.z;
      spawnYaw = ov.yaw;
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
    const ghostPhysicsContext: GhostPhysicsRuntimeContext = {
      worldX: 0,
      worldZ: 0,
      worldYaw: 0,
      playerX: spawnX,
      playerZ: spawnZ,
      playerEyeY: 1.56,
      reducedMotion: false,
    };
    let wasGhostVisibleLastFrame = false;

    let flashlightState: FlashlightKinematicState = createInitialFlashlightState(
      camState.yaw,
      camState.pitch,
      propsRef.current.flashlightOn && propsRef.current.batteryPercent > 0
    );
    let fpLegsState = createInitialFpLegsState(spawnYaw, propsRef.current.stompTimestamp);
    let lastFpLegsVisibleAttr = '';
    let lastFpLegsClipAttr = '';

    /**
     * Snaps the camera, the pooled ceiling lamps and the whole handheld-beam rig to the
     * current `camState` / floor spawn and paints nothing.
     *
     * Used by BOTH the boot warm-up and every stairwell hot-swap. Without this the first
     * frame of a freshly built floor is aimed and lit with the PREVIOUS floor's camera and
     * lamp positions, then snaps on the next tick — a visible jolt right when the curtain
     * lifts, on every single floor.
     */
    const aimCameraAndLightsAtSpawn = () => {
      const cosPitch = Math.cos(camState.pitch);
      const sinPitch = Math.sin(camState.pitch);
      const fwdX = -Math.sin(camState.yaw) * cosPitch;
      const fwdY = sinPitch;
      const fwdZ = -Math.cos(camState.yaw) * cosPitch;

      camera.position.set(camState.x, 1.56, camState.z);
    const ghostPhysicsContext: GhostPhysicsRuntimeContext = {
      worldX: 0,
      worldZ: 0,
      worldYaw: 0,
      playerX: spawnX,
      playerZ: spawnZ,
      playerEyeY: 1.56,
      reducedMotion: false,
    };
    let wasGhostVisibleLastFrame = false;
      _targetLook.set(camState.x + fwdX * 4, 1.56 + fwdY * 4, camState.z + fwdZ * 4);
      camera.lookAt(_targetLook);
      camera.updateMatrixWorld(true);

      // Reset the beam kinematics so the lens starts aligned instead of lerping in from
      // the previous floor's orientation. Read the battery from the live store: the
      // `batteryPercent` prop is not wired through `CorridorPreview`, so at boot it is
      // undefined and the very first painted frame used to be drawn with the beam off.
      const liveBattery =
        propsRef.current.gameStore?.getState().batteryPercent ??
        propsRef.current.batteryPercent ??
        0;
      flashlightState = createInitialFlashlightState(
        camState.yaw,
        camState.pitch,
        propsRef.current.flashlightOn && liveBattery > 0
      );
      fpLegsState = {
        ...fpLegsState,
        bodyYaw: camState.yaw,
        isTurningInPlace: false,
      };
      if (chenMoFpLegs) {
        const backOffsetX = Math.sin(camState.yaw) * FP_LEGS_BACK_OFFSET_M;
        const backOffsetZ = Math.cos(camState.yaw) * FP_LEGS_BACK_OFFSET_M;
        const safeSpawnBody = resolveCircleWallCollision(
          camState.x,
          camState.z,
          backOffsetX,
          backOffsetZ,
          0.22,
          activeFloor.staticWallColliders
        );
        chenMoFpLegs.group.position.set(safeSpawnBody.x, 0, safeSpawnBody.z);
        chenMoFpLegs.group.rotation.y = camState.yaw + Math.PI;
      }

      // Position pooled lights at the 4 closest line-of-sight ceiling lamps immediately so frame 1 is lit.
      if (lampRigs.length > 0) {
        const wallBlockers = activeFloor.staticWallColliders;
        const sorted = lampRigs
          .map((l) => {
            const dx = l.x - camState.x;
            const dz = l.z - camState.z;
            const distSq = dx * dx + dz * dz;
            const visible =
              distSq < 0.04 || hasLineOfSight2D(camState.x, camState.z, l.x, l.z, wallBlockers);
            return { lamp: l, visible, distSq };
          })
          .sort((a, b) => {
            if (a.visible !== b.visible) return a.visible ? -1 : 1;
            return a.distSq - b.distSq;
          });
        const baseIntensity =
          1.95 * themeLampScale * (activeFloor.breaker && propsRef.current.powerRestored ? 1.45 : 1);
        for (let i = 0; i < pooledLights.length; i++) {
          const targetLamp = sorted[Math.min(i, sorted.length - 1)].lamp;
          const slot = pooledLightSlots[i];
          slot.assignedId = targetLamp.id;
          slot.pendingId = null;
          slot.fade = 1;
          slot.isStairwell = targetLamp.isStairwell;
          slot.isLantern = Boolean(targetLamp.isLantern);
          pooledLights[i].position.set(
            targetLamp.x,
            targetLamp.lightY ?? FLOOR_HEIGHT - 0.54,
            targetLamp.z
          );
          pooledLights[i].color.copy(
            slot.isStairwell
              ? themeStairColor
              : slot.isLantern
                ? _lanternWarmColor
                : themeLampBase
          );
          pooledLights[i].intensity = baseIntensity;
        }
        pooledLightSlotsDirty = false;
      }

      // Position handheld flashlight (or Chen Mo FP arms), spotlight, spill and volumetric cones for frame 1.
      camera.matrixWorld.extractBasis(_camRight, _camUp, _camBack);
      _camForward.copy(_camBack).negate();
      _flashTarget.set(camState.x + fwdX * 8, 1.56 + fwdY * 8, camState.z + fwdZ * 8);
      if (chenMoFpArms) {
        chenMoFpArms.group.position.set(0, 0, 0);
        chenMoFpArms.group.updateMatrixWorld(true);
        chenMoFpArms.lensAnchor.getWorldPosition(_lensWorldPos);
        flashlightSpill.position.copy(_lensWorldPos);
      } else {
        handheldFlashlight.group.position
          .copy(camera.position)
          .addScaledVector(_camRight, 0.25)
          .addScaledVector(_camUp, -0.22)
          .addScaledVector(_camForward, 0.41);
        handheldFlashlight.group.lookAt(_flashTarget);
        handheldFlashlight.group.updateMatrixWorld(true);
        handheldFlashlight.lensAnchor.getWorldPosition(_lensWorldPos);
        flashlightSpill.position.copy(_lensWorldPos);
      }
      _beamDirScratch.subVectors(_flashTarget, _lensWorldPos).normalize();
      flashlight.position.copy(_lensWorldPos).addScaledVector(_beamDirScratch, -0.035);
      flashlight.target.position.copy(_flashTarget);
      flashlight.target.updateMatrixWorld(true);
      flashlightSpill.target.position.copy(_flashTarget);
      flashlightSpill.target.updateMatrixWorld(true);
      volBeamMesh.position.copy(_lensWorldPos);
      volBeamMesh.lookAt(_flashTarget);
      volCoreMesh.position.copy(_lensWorldPos);
      volCoreMesh.lookAt(_flashTarget);
    };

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
      : createInitialGhostState(getInitialGhostCooldownSec(activeFloor.floorNumber));
    if (ghostDisabled) {
      ghostState = { ...ghostState, mode: 'hidden', opacity: 0, timerSec: Number.POSITIVE_INFINITY };
    }
    let lastForceGhostTick = propsRef.current.forceGhostTick;
    let lastScriptedPursuitTick = propsRef.current.scriptedPursuitSpawn?.tick ?? 0;
    let lastGhostTelemetryPush = 0;
    let ghostSnapCount = 0;
    let ghostBlinkFlickerTimer = 0;
    let ambientAdaptSmooth = 0;
    let lastHidingWardrobeId: string | null = propsRef.current.hidingWardrobeId;
    let savedPreHidePos: { x: number; z: number } | null = null;
    let lastPowerRestoredState = propsRef.current.powerRestored;
    let wardrobeStalkWeight = 0;
    let hitShakeState: HitShakeRuntimeState = createHitShakeState();
    let lastFakeDoorImpulseSeq = 0;
    let activeFakeDoorImpulse: {
      unitSuffix: string;
      kind: 'rattle' | 'knock_back' | 'door_thud' | 'scratch';
      elapsedSec: number;
      durationSec: number;
      cameraShake: number;
    } | null = null;
    let breachedWardrobeId: string | null = null;
    let lastFlashOnInWardrobe = propsRef.current.flashlightOn;
    let prologueScareElapsed = 0;
    let prologueScareWasActive = false;
    let prologueScareCompleted = false;
    let prologueScareStartYaw = 0;
    let prologueScareStartPitch = 0;
    // 死亡突脸演出（所有死因共用）：由 deathScareTick 自增触发，一次性播放
    let deathScareKey = propsRef.current.deathScareTick ?? 0;
    let deathScareActive = false;
    let deathScareElapsed = 0;
    let deathScareStartPitch = 0;

    // 楼层过渡「推开防火门」演出（首次进入 / 换层 / 读档继续）：全在帧循环内脚本化
    let doorFxTickKey = propsRef.current.doorTransitionTick ?? 0;
    let doorFxAbortKey = propsRef.current.doorTransitionAbortTick ?? 0;
    let doorFxActive = false;
    let doorFxReduced = false;
    let doorFxElapsed = 0;
    let doorFxDoorDist = 2.15;
    let doorFxTravelEnd = 2.7;
    let doorFxCamForward = 0;
    let doorFxCamBob = 0;
    let doorFxPitchOffset = 0;
    let doorFxYawSway = 0;
    let doorFxFovKick = 0;
    let doorFxHingePlayed = false;
    let doorFxStep1Played = false;
    let doorFxStep2Played = false;
    let doorFxLatchPlayed = false;
    let doorFxClickPlayed = false;
    // 本次演出是否锚定真实楼梯间门（门/楼梯间已是常驻实体）；缓存走位方向与出口朝向，
    // 因为黑幕里相机会原地转向，不能再用 camState.yaw 反推移动方向。
    let doorFxUseRealDoor = false;
    let doorFxMoveDirX = -Math.sin(camState.yaw);
    let doorFxMoveDirZ = -Math.cos(camState.yaw);
    let doorFxExitYaw = camState.yaw;
    let doorFxCommitDone = false;

    // 常闭式防火门（真实楼梯间门）的手动开合状态：帧循环内驱动，不经过 React 状态
    let stairDoorAmount = 0; // 0 关闭 .. 1 全开
    let stairDoorTarget = 0; // E 推开 = 1；自动回弹 = 0
    let stairDoorAutoCloseAt = 0; // 秒（performance 时钟），到点后若人不在门洞内则回弹
    let stairDoorToggleKey = propsRef.current.stairDoorToggleTick ?? 0;
    let stairDoorNearReported: 'out' | 'open' | null = null;
    /** 开门瞬间按玩家所在侧定方向：门扇永远往玩家对面摆（+1 朝楼梯间小间，-1 朝走廊）。 */
    let stairDoorSwingSign: 1 | -1 = 1;

    // 1F 单元入口大门的手动开合状态：帧循环内驱动，门扇永远往玩家对面摆开
    let entranceDoorAmount = 0; // 0 关闭 .. 1 全开
    let entranceDoorTarget = 0; // E 推开 = 1；自动回弹 = 0
    let entranceDoorAutoCloseAt = 0; // 秒（performance 时钟）
    let entranceDoorToggleKey = propsRef.current.entranceDoorToggleTick ?? 0;
    let entranceDoorNearReported: 'out' | 'open' | null = null;
    /** +1 朝 local -Z（向南/门外摆）；-1 朝 local +Z（向北/门厅内摆）。 */
    let entranceDoorSwingSign: 1 | -1 = 1;

    /** 演出收尾：把玩家提交到真实门外的走廊落点（仅当演出锚定真实门）。 */
    const commitDoorFxPose = () => {
      if (!doorFxUseRealDoor) return;
      const swCommit = activeFloor.stairwell;
      camState.x = swCommit.outsideX;
      camState.z = swCommit.outsideZ;
      camState.yaw = swCommit.exitYaw;
      camState.targetYaw = swCommit.exitYaw;
      fpLegsState = {
        ...fpLegsState,
        bodyYaw: swCommit.exitYaw,
        isTurningInPlace: false,
      };
      camState.pitch = -0.02;
      camState.targetPitch = -0.02;
      stairDoorAmount = 0;
      stairDoorTarget = 0;
      stairDoorSwingSign = 1;
      stairDoorAutoCloseAt = 0;
      stairDoorRig?.setDoorAngle(0);
    };

    let isDragging = false;
    let activePointerId: number | null = null;
    let pointerLockFilter = createPointerLockFilterState(performance.now());
    let pointerLockEngaged = false;
    // Tracks whether renderer.domElement itself currently holds pointer lock so
    // spurious pointerlockchange events (or lock changes on another element)
    // never fire a false "lost" callback that immediately re-pauses the game.
    let wasCanvasPointerLocked = false;
    // Set when the player deliberately double-clicks out of pointer lock; suppresses the
    // "lock lost" hint until the next explicit acquisition.
    let manualLockReleasePending = false;
    let lookDynamics = createLookDynamicsState();
    let dragDynamics = createLookDynamicsState();
    let lookSpikesRejected = 0;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastDragX = 0;
    let lastDragY = 0;
    let lastFootstepVariant: FootstepVariant | null = null;
    let lastReportedPickupId: string | null = null;
    let lastReportedMeterId: string | null = null;
    let lastReportedNoteId: string | null = null;
    let lastReportedDoorSuffix: ResidentDoorAnchor['unitSuffix'] | null = null;
    let lastReportedInteractiveDoorId: string | null = null;
    let lastReportedKeyId: string | null = null;
    let lastReportedNearBreaker = false;
    let lastReportedBreakerId: string | null = null;
    let lastReportedWardrobeId: string | null = null;
    let lastReportedLocationKey = '';
    let lastTelemetryPush = 0;
    let lastPlayerTelemetryPush = 0;
    let sprintStamina = 100;
    let sprintExhausted = false;
    let wasPausedLastTick = false;
    let lastProcessedStompTs = propsRef.current.stompTimestamp;
    let stompImpulseCount = 0;
    document.body.dataset.stompImpulseCount = '0';

    // Last lit beam shape: preserved while the tungsten filament cools down after switching the
    // flashlight off, so the beam fades smoothly instead of snapping to black on the next frame.
    let lastLitIntensityMult = 1;
    let lastLitRangeMult = 1;
    let lastLitConeMult = 1;
    let lastLitWarmthShift = 0;
    let fpArmsQueueState = createInitialFpArmsQueueState();
    let prevFlashEffectivelyOn = Boolean(propsRef.current.flashlightOn);
    let flashShadowActive = !isSoftwareGl;
    let floorSwapInFlight = false;
    // Live collider cache: rebuilt only when a door opens/closes, the hiding wardrobe changes,
    // or the floor is swapped — instead of re-allocating the whole wall list every frame.
    // Player and ghost share the exact same live collider cache when parameters match,
    // avoiding duplicate buildActiveFloorColliders work on door-swinging frames.
    type LiveColliderCache = {
      floor: CompiledFloorData | null;
      doorSet: ReadonlySet<string> | null;
      hideId: string | null;
      geometryVersion: number;
      stairAngle: number;
      entranceAngle: number;
      colliders: ReturnType<typeof buildActiveFloorColliders>;
    };
    const liveColliderCache: LiveColliderCache = {
      floor: null,
      doorSet: null,
      hideId: null,
      geometryVersion: -1,
      stairAngle: Number.NaN,
      entranceAngle: Number.NaN,
      colliders: [],
    };
    const ghostOpenableDoorIdsScratch = new Set<string>();
    const ghostBlockedDoorIdsScratch = new Set<string>();
    let ghostDoorSetsCacheFloor: CompiledFloorData | null = null;
    let ghostDoorSetsCacheUnlocked: ReadonlySet<string> | null = null;
    const ghostPassableDoorIdsScratch = new Set<string>();
    let lastGhostDoorRequestDataset: string | null = null;
    const focusTargetsScratch: InteractionFocusTarget[] = [];
    const residentTargetsScratch: (InteractionFocusTarget & { matchedDoorId?: string })[] = [];
    const liveDoorAngles: Record<string, number> = {};
    const liveDoorSpeeds: Record<string, number> = {};
    let latestPlayerOpenDoorSet: ReadonlySet<string> | null = null;
    const liveMeterDoorAngles: Record<string, number> = {};
    let liveDoorGeometryVersion = 1;
    let interactionSightFloor: CompiledFloorData | null = null;
    let interactionSightVersion = -1;
    let interactionSightBlockers: ReturnType<typeof buildDoorLeafColliders> = [];
    let lastLiveStairDoorAngle = Number.NaN;
    let lastLiveEntranceDoorAngle = Number.NaN;
    const ghostHoldDoorIds = new Set<string>();
    const closeGuardDoorIds = new Map<string, number>();
    const DOOR_CLOSE_GUARD_MS = 1000;
    let baseOpenDoorSet = new Set<string>();
    let baseOpenDoorSetDirty = true;
    let effectiveOpenDoorSet = new Set<string>();
    let effectiveOpenDoorSetDirty = true;
    let lastPlayerOpenSet: ReadonlySet<string> | null = null;
    let lastBaseOpenDoorSet: ReadonlySet<string> | null = null;
    let previousBaseOpenDoorSet: ReadonlySet<string> | null = null;

    const getBaseOpenDoorSet = (playerSet: ReadonlySet<string>): ReadonlySet<string> => {
      latestPlayerOpenDoorSet = playerSet;
      if (playerSet !== lastPlayerOpenSet || baseOpenDoorSetDirty) {
        const next = new Set(playerSet);
        for (const id of ghostHoldDoorIds) next.add(id);
        baseOpenDoorSet = next;
        lastPlayerOpenSet = playerSet;
        baseOpenDoorSetDirty = false;
      }
      return baseOpenDoorSet;
    };

    const getEffectiveOpenDoorSet = (baseSet: ReadonlySet<string>): ReadonlySet<string> => {
      if (baseSet !== lastBaseOpenDoorSet || effectiveOpenDoorSetDirty) {
        const next = new Set(baseSet);
        for (const id of closeGuardDoorIds.keys()) next.add(id);
        effectiveOpenDoorSet = next;
        lastBaseOpenDoorSet = baseSet;
        effectiveOpenDoorSetDirty = false;
      }
      return effectiveOpenDoorSet;
    };

    const updateLiveDoorAngles = (animationDt: number): void => {
      let changed = false;
      for (const doorRig of doorRigs) {
        const previousAngle = liveDoorAngles[doorRig.spec.id];
        const currentAngle = doorRig.currentAngle;
        const delta =
          previousAngle === undefined ? 0 : Math.abs(currentAngle - previousAngle);
        liveDoorSpeeds[doorRig.spec.id] = animationDt > 1e-6 ? delta / animationDt : 0;
        // Always advance the sampling baseline so a settled leaf reports zero
        // angular speed. Only coarse angle changes invalidate the collider cache.
        if (previousAngle === undefined || delta > 1e-6) {
          liveDoorAngles[doorRig.spec.id] = currentAngle;
        }
        if (previousAngle === undefined || delta > 0.006) {
          changed = true;
        }
      }
      if (changed) liveDoorGeometryVersion += 1;
    };

    const updateLiveMeterDoorAngles = (): void => {
      let changed = false;
      for (const entry of meterRigs) {
        const baseSign = entry.rig.doorOpenSign ?? 1;
        const actualAngle = entry.doorAngle * (entry.mirrored ? -baseSign : baseSign);
        const previousAngle = liveMeterDoorAngles[entry.spec.id];
        if (
          previousAngle === undefined ||
          Math.abs(actualAngle - previousAngle) > 0.006
        ) {
          liveMeterDoorAngles[entry.spec.id] = actualAngle;
          changed = true;
        }
      }
      if (changed) liveDoorGeometryVersion += 1;
    };

    const updateLiveStairDoorAngle = (angle: number): void => {
      if (
        Number.isNaN(lastLiveStairDoorAngle) ||
        Math.abs(angle - lastLiveStairDoorAngle) > 0.006
      ) {
        lastLiveStairDoorAngle = angle;
        liveDoorGeometryVersion += 1;
      }
    };

    const updateLiveEntranceDoorAngle = (angle: number): void => {
      if (
        Number.isNaN(lastLiveEntranceDoorAngle) ||
        Math.abs(angle - lastLiveEntranceDoorAngle) > 0.006
      ) {
        lastLiveEntranceDoorAngle = angle;
        liveDoorGeometryVersion += 1;
      }
    };

    /**
     * Static walls + every current door leaf. Interaction LOS deliberately excludes
     * furniture: a low bed should not hide a wall-mounted meter or a floor pickup.
     */
    const getInteractionSightBlockers = (): ReturnType<typeof buildDoorLeafColliders> => {
      if (
        interactionSightFloor === activeFloor &&
        interactionSightVersion === liveDoorGeometryVersion
      ) {
        return interactionSightBlockers;
      }
      interactionSightFloor = activeFloor;
      interactionSightVersion = liveDoorGeometryVersion;
      interactionSightBlockers = [...activeFloor.staticWallColliders];
      for (const door of activeFloor.doors) {
        const angle = liveDoorAngles[door.id] ?? 0;
        const ratio = door.openAngle > 1e-6 ? angle / door.openAngle : 0;
        interactionSightBlockers.push(...buildDoorLeafColliders(door, ratio));
      }
      return interactionSightBlockers;
    };

    const getLiveColliders = (
      floor: CompiledFloorData,
      doorSet: ReadonlySet<string>,
      hideId: string | null,
      doorAngles: Readonly<Record<string, number>>,
      specialDoorAngles: SpecialDoorAngles
    ): ReturnType<typeof buildActiveFloorColliders> => {
      const stairAngle = specialDoorAngles.stair ?? 0;
      const entranceAngle = specialDoorAngles.entrance ?? 0;
      if (
        floor !== liveColliderCache.floor ||
        doorSet !== liveColliderCache.doorSet ||
        hideId !== liveColliderCache.hideId ||
        liveColliderCache.geometryVersion !== liveDoorGeometryVersion ||
        liveColliderCache.stairAngle !== stairAngle ||
        liveColliderCache.entranceAngle !== entranceAngle
      ) {
        liveColliderCache.floor = floor;
        liveColliderCache.doorSet = doorSet;
        liveColliderCache.hideId = hideId;
        liveColliderCache.geometryVersion = liveDoorGeometryVersion;
        liveColliderCache.stairAngle = stairAngle;
        liveColliderCache.entranceAngle = entranceAngle;
        liveColliderCache.colliders = buildActiveFloorColliders(
          floor,
          doorSet,
          hideId,
          false,
          doorAngles,
          specialDoorAngles
        );
      }
      return liveColliderCache.colliders;
    };

    const getGhostPassableDoorIds = (
      floor: CompiledFloorData,
      playerX: number,
      playerZ: number
    ): ReadonlySet<string> => {
      ghostPassableDoorIdsScratch.clear();
      for (const door of floor.doors) {
        const angle = liveDoorAngles[door.id] ?? 0;
        if ((liveDoorSpeeds[door.id] ?? 0) > 0.08) continue;
        const geometry = compiledDoorGeometry(door);
        if (
          !isDoorPassable(
            geometry,
            angle,
            GHOST_COLLISION_RADIUS,
            GHOST_CONFIG.doorGapClearance,
            GHOST_CONFIG.doorOpenAngleTolerance
          )
        ) {
          continue;
        }
        if (isPointInDoorGap(geometry, angle, playerX, playerZ, PLAYER_RADIUS)) continue;
        ghostPassableDoorIdsScratch.add(door.id);
      }
      return ghostPassableDoorIdsScratch;
    };
    const isDoorOccupiedByBody = (door: CompiledDoorSpec): boolean => {
      const angle = liveDoorAngles[door.id] ?? 0;
      const geometry = compiledDoorGeometry(door);
      return (
        isPointInDoorGap(geometry, angle, camState.x, camState.z, PLAYER_RADIUS) ||
        isPointInDoorSweep(geometry, camState.x, camState.z, angle, PLAYER_RADIUS) ||
        isPointInDoorGap(
          geometry,
          angle,
          ghostState.x,
          ghostState.z,
          GHOST_COLLISION_RADIUS
        ) ||
        isPointInDoorSweep(
          geometry,
          ghostState.x,
          ghostState.z,
          angle,
          GHOST_COLLISION_RADIUS
        )
      );
    };
    const animateInteractiveDoorLeaves = (
      animationDt: number,
      currentOpenDoorSet: ReadonlySet<string>,
      currentOpenMeterSet: ReadonlySet<string>,
      animateRoomDoors = true,
      animateMeterDoors = true
    ) => {
      if (animateRoomDoors) {
        for (const doorRig of doorRigs) {
          const id = doorRig.spec.id;
          const isOpen = currentOpenDoorSet.has(id);
          if (isOpen && !doorWasOpen[id]) {
            // 开门瞬间定方向：谁推的门，门扇就往远离谁的那一侧摆。
            const openedByGhost =
              ghostHoldDoorIds.has(id) && !(latestPlayerOpenDoorSet?.has(id) ?? false);
            const actorX = openedByGhost ? ghostState.x : camState.x;
            const actorZ = openedByGhost ? ghostState.z : camState.z;
            liveDoorSwingSigns[id] = doorSwingSignAwayFrom(
              compiledDoorGeometry(doorRig.spec),
              actorX,
              actorZ
            );
          }
          doorWasOpen[id] = isOpen;
          const targetAngle = isOpen
            ? (liveDoorSwingSigns[id] ?? 1) * doorRig.spec.openAngle
            : 0;
          doorRig.currentAngle = THREE.MathUtils.damp(
            doorRig.currentAngle,
            targetAngle,
            9,
            animationDt
          );
          doorRig.leafPivot.rotation.y = doorRig.currentAngle;
        }
      }
      if (animateMeterDoors) {
        for (const entry of meterRigs) {
          const isOpen = currentOpenMeterSet.has(entry.spec.id);
          if (isOpen && !meterWasOpen[entry.spec.id]) {
            // 贴墙电表箱没法往墙里开，"远离玩家"= 把铰链换到玩家对侧的门框。
            const local = doorWorldToLocal(
              meterDoorGeometry(activeFloor, entry.spec),
              camState.x,
              camState.z
            );
            entry.mirrored = local.x < 0;
            entry.rig.doorPivot.position.x = entry.mirrored
              ? -entry.basePivotX
              : entry.basePivotX;
            entry.rig.doorPivot.scale.x = entry.mirrored ? -1 : 1;
            liveMeterDoorMirrors[entry.spec.id] = entry.mirrored;
            liveDoorGeometryVersion += 1;
          }
          meterWasOpen[entry.spec.id] = isOpen;
          entry.doorAngle = THREE.MathUtils.lerp(
            entry.doorAngle,
            isOpen ? 0.2 : 0,
            1 - Math.exp(-8 * animationDt)
          );
          const baseSign = entry.rig.doorOpenSign ?? 1;
          entry.rig.doorPivot.rotation.y =
            entry.doorAngle * (entry.mirrored ? -baseSign : baseSign);
        }
      }
    };

    const hasDoorAnimationWork = (
      currentOpenDoorSet: ReadonlySet<string>,
      currentOpenMeterSet: ReadonlySet<string>
    ) => {
      for (const doorRig of doorRigs) {
        const target = currentOpenDoorSet.has(doorRig.spec.id)
          ? (liveDoorSwingSigns[doorRig.spec.id] ?? 1) * doorRig.spec.openAngle
          : 0;
        if (Math.abs(doorRig.currentAngle - target) > 0.0008) return true;
      }
      for (const entry of meterRigs) {
        const target = currentOpenMeterSet.has(entry.spec.id) ? 0.2 : 0;
        if (Math.abs(entry.doorAngle - target) > 0.0008) return true;
      }
      return false;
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
    document.body.dataset.pointerLock = 'released';

    const isPointerLocked = () => document.pointerLockElement === renderer.domElement;
    const setDefaultCursor = () => {
      renderer.domElement.style.cursor = isPointerLocked() ? 'none' : 'default';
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
      dragDynamics = createLookDynamicsState();
      setDefaultCursor();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.paused || e.button !== 0) return;
      if (isPointerLocked()) {
        // Left-click never triggers object interaction (prevents accidental clicks during mouse look).
        return;
      }
      isDragging = true;
      activePointerId = e.pointerId;
      dragDynamics = createLookDynamicsState();
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      try {
        renderer.domElement.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      renderer.domElement.style.cursor = 'none';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.paused || doorFxActive) {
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
        const settings = propsRef.current.gameSettings;
        // Optional dead zone / smoothing / acceleration shaping (pure, state kept in locals).
        const dynamics = applyLookDynamics(e.movementX, e.movementY, lookDynamics, {
          deadzonePx: settings.mouseDeadzone,
          smoothing: settings.mouseSmoothing,
          acceleration: settings.mouseAcceleration,
        });
        lookDynamics = dynamics.state;
        if (dynamics.dx === 0 && dynamics.dy === 0) return;
        const deltas = computePointerLookDelta(dynamics.dx, dynamics.dy);
        const sens = settings.mouseSensitivity;
        const ySign = settings.invertY ? -1 : 1;
        const nextPose = applyCameraLookStep(
          camState.targetYaw,
          camState.targetPitch,
          deltas.deltaYaw * sens,
          deltas.deltaPitch * sens * ySign
        );
        camState.targetYaw = nextPose.targetYaw;
        camState.targetPitch = nextPose.targetPitch;
        return;
      }
      if (isDragging) {
        const rawDx = e.clientX - lastDragX;
        const rawDy = e.clientY - lastDragY;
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
        const settings = propsRef.current.gameSettings;
        const dynamics = applyLookDynamics(rawDx, rawDy, dragDynamics, {
          deadzonePx: settings.mouseDeadzone,
          smoothing: settings.mouseSmoothing,
          acceleration: settings.mouseAcceleration,
        });
        dragDynamics = dynamics.state;
        if (dynamics.dx === 0 && dynamics.dy === 0) return;
        const deltas = computeDragLookDelta(dynamics.dx, dynamics.dy);
        const sens = settings.mouseSensitivity;
        const ySign = settings.invertY ? -1 : 1;
        const nextPose = applyCameraLookStep(
          camState.targetYaw,
          camState.targetPitch,
          deltas.deltaYaw * sens,
          deltas.deltaPitch * sens * ySign
        );
        camState.targetYaw = nextPose.targetYaw;
        camState.targetPitch = nextPose.targetPitch;
        return;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      const moveDistSq =
        (e.clientX - pointerDownX) * (e.clientX - pointerDownX) +
        (e.clientY - pointerDownY) * (e.clientY - pointerDownY);
      cancelActiveDrag();
      if (moveDistSq < 36 && !propsRef.current.paused && !doorFxActive && !isPointerLocked()) {
        requestLookLock();
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      cancelActiveDrag();
    };
    const onDoubleClick = (e: MouseEvent) => {
      if (propsRef.current.paused || doorFxActive) return;
      e.preventDefault();
      if (document.pointerLockElement === renderer.domElement) {
        // Deliberate release: the parent pauses and opens settings.
        manualLockReleasePending = true;
        document.exitPointerLock?.();
        return;
      }
      // Double-click while already unlocked (e.g. before the first lock) still
      // means "pause and open settings".
      propsRef.current.onPointerLockStateChange?.(false, 'manual');
    };
    const onContextMenu = (e: MouseEvent) => {
      // Right-click must never open Chromium's context menu over the WebGL view.
      e.preventDefault();
    };
    const onPointerLockError = () => {
      document.body.dataset.pointerLock = 'released';
      setDefaultCursor();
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
      lookDynamics = createLookDynamicsState();
      dragDynamics = createLookDynamicsState();
      cancelActiveDrag();
      const locked = isPointerLocked();
      document.body.dataset.pointerLock = locked ? 'locked' : 'released';
      renderer.domElement.style.cursor = locked ? 'none' : 'default';
      if (locked) {
        wasCanvasPointerLocked = true;
        pointerLockEngaged = true;
        manualLockReleasePending = false;
        propsRef.current.onPointerLockStateChange?.(true, 'acquired');
        return;
      }
      if (!wasCanvasPointerLocked || !pointerLockEngaged) return;
      wasCanvasPointerLocked = false;
      if (manualLockReleasePending) {
        manualLockReleasePending = false;
        pointerLockEngaged = false;
        propsRef.current.onPointerLockStateChange?.(false, 'manual');
        return;
      }
      // Unexpected loss (Esc native release, Alt-Tab, browser UI): the parent pauses
      // when gameplay is active, or ignores if an overlay already froze the scene.
      propsRef.current.onPointerLockStateChange?.(false, 'lost');
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);

    const onResize = () => {
      const w = container?.clientWidth || window.innerWidth;
      const h = Math.max(1, container?.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
      bloomPass?.setSize(
        Math.max(1, Math.floor(w / bloomResolutionDivisor)),
        Math.max(1, Math.floor(h / bloomResolutionDivisor))
      );
    };
    window.addEventListener('resize', onResize);

    // ================= RENDER LOOP =================
    let frameId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    /**
     * 游戏逻辑固定步长累加器（1/20s）。
     * 逻辑速度与帧率解耦：60fps / 30fps / 软渲染下走一样多的逻辑步；
     * 掉帧时最多追赶 5 步，多余时间丢弃，避免死亡螺旋。
     */
    const fixedStep = createFixedStepAccumulator();
    let loopRunning = false;
    let sceneBooted = false;
    let fpsAccumMs = 0;
    let fpsAccumFrames = 0;
    let fpsWindowStart = performance.now();

    const startLoop = () => {
      if (disposed || loopRunning || !sceneBooted) return;
      loopRunning = true;
      lastNow = performance.now();
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    // Called when the caller lifts `suspendLoop` (opening cinematic finished) — resumes instantly.
    wakeLoopRef.current = () => {
      startLoop();
    };

    const stopLoop = () => {
      loopRunning = false;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
    };

    recoverFromBootFailure = () => {
      sceneBooted = true;
      startLoop();
    };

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
        heartbeatTension: hbTensionProp,
        cardiacOverloadRatio: overloadRatio,
        lastHeartbeatAt: hbLastAtProp,
        batteryPercent: chargePercentProp = 0,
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

      // 心率张力与心跳时间戳改为直接从 gameStore 读取（每帧实时），
      // 这样 CorridorPreview 无需为了 2Hz 心跳与 5Hz 张力而重渲染。
      const liveGame = propsRef.current.gameStore?.getState();
      const hbTension = liveGame ? liveGame.heartbeat.tension : hbTensionProp;
      const hbLastAt = liveGame ? liveGame.lastHeartbeatAt : hbLastAtProp;
      const chargePercent = liveGame ? liveGame.batteryPercent : chargePercentProp;

      if (isPaused && !wasPausedLastTick) {
        keys.clear();
        cancelActiveDrag();
        // 暂停期间不累积欠账，恢复后从干净状态开始
        fixedStep.reset();
      }
      wasPausedLastTick = isPaused;

      const baseOpenDoorSet = getBaseOpenDoorSet(openDoorSet);
      let closeGuardChanged = false;
      if (previousBaseOpenDoorSet && previousBaseOpenDoorSet !== baseOpenDoorSet) {
        for (const id of previousBaseOpenDoorSet) {
          if (baseOpenDoorSet.has(id)) continue;
          const door = activeFloor.doors.find((entry) => entry.id === id);
          if (door && isDoorOccupiedByBody(door)) {
            closeGuardDoorIds.set(id, now + DOOR_CLOSE_GUARD_MS);
            closeGuardChanged = true;
          }
        }
      }
      previousBaseOpenDoorSet = baseOpenDoorSet;

      if (closeGuardDoorIds.size > 0) {
        for (const [id, until] of closeGuardDoorIds) {
          if (baseOpenDoorSet.has(id)) {
            closeGuardDoorIds.delete(id);
            closeGuardChanged = true;
            continue;
          }
          const door = activeFloor.doors.find((entry) => entry.id === id);
          if (!door) {
            closeGuardDoorIds.delete(id);
            closeGuardChanged = true;
            continue;
          }
          if (isDoorOccupiedByBody(door)) {
            closeGuardDoorIds.set(id, now + DOOR_CLOSE_GUARD_MS);
          } else if (now >= until) {
            closeGuardDoorIds.delete(id);
            closeGuardChanged = true;
          }
        }
      }
      for (const door of activeFloor.doors) {
        if (baseOpenDoorSet.has(door.id)) continue;
        if (Math.abs(liveDoorAngles[door.id] ?? 0) <= 0.08) continue;
        if (!isDoorOccupiedByBody(door)) continue;
        if (closeGuardDoorIds.has(door.id)) continue;
        closeGuardDoorIds.set(door.id, now + DOOR_CLOSE_GUARD_MS);
        closeGuardChanged = true;
      }
      if (closeGuardChanged) effectiveOpenDoorSetDirty = true;

      const effectiveOpenDoorSet = getEffectiveOpenDoorSet(baseOpenDoorSet);
      const doorAnimationDt = propsRef.current.animateMeterDoor
        ? Math.max(rawDt, 0.001)
        : dt;
      const animateRoomDoors = !isPaused;
      const animateMeterDoors = !isPaused || propsRef.current.animateMeterDoor;
      if (
        !floorSwapInFlight &&
        (animateRoomDoors || animateMeterDoors) &&
        hasDoorAnimationWork(effectiveOpenDoorSet, openMeterSet)
      ) {
        animateInteractiveDoorLeaves(
          doorAnimationDt,
          effectiveOpenDoorSet,
          openMeterSet,
          animateRoomDoors,
          animateMeterDoors
        );
      }
      if (!floorSwapInFlight) {
        updateLiveDoorAngles(doorAnimationDt);
        updateLiveMeterDoorAngles();
      }

      // 跳过/打断「推门」演出：父层按键或死亡打断后 +1，立刻撤掉门景与黑幕（暂停中也收尾）。
      const incomingDoorAbort = propsRef.current.doorTransitionAbortTick ?? 0;
      if (incomingDoorAbort !== doorFxAbortKey) {
        doorFxAbortKey = incomingDoorAbort;
        if (doorFxActive) {
          // 跳过也必须落在真实门外：把相机提交到楼梯门口的走廊落点，门扇随手合上。
          commitDoorFxPose();
          doorFxActive = false;
          doorVeil.visible = false;
          doorVeilMat.opacity = 0;
          fireDoorRig.group.visible = false;
        }
      }

      // 0. Hot-swap entire floor architecture when ascending floors (1F..7F).
      // Runs even while the stairwell curtain holds gameplay paused: the new floor's
      // geometry, props and shader programs must be fully built and the first frame
      // painted BEFORE the curtain lifts, so the player never steps into a half-built
      // corridor. Progress streams to the curtain bar via onFloorSwapProgress.
      if (currentFloor !== activeFloor.floorNumber) {
        const nextFloorData = compileFloorLayout(currentFloor);
        const nextTheme = getFloorTheme(currentFloor);
        const prevFloorNumber = activeFloor.floorNumber;
        activeTheme = nextTheme;
        activeFloor = nextFloorData;
        floorSwapInFlight = true;
        reportSwapStage(3, `告别 ${prevFloorNumber}F · 清理旧楼层结构`);
        void (async () => {
          let floorReady = false;
          try {
            const built = await buildCompiledFloorAsync(
              nextFloorData,
              nextTheme,
              reportSwapStage,
              SWAP_FLOOR_BUILD_REMAP
            );
            if (disposed) return;
            if (!built) {
              // Superseded / aborted mid-build. `floorSwapInFlight` is released in
              // `finally`; no completion signal is sent, so the curtain cannot lift over a
              // half-built corridor (the shell's safety timer is the last resort).
              return;
            }
            syncFloorWetnessUniforms(
              floorWetnessUniforms,
              getFloorWetnessProfile(nextFloorData.floorNumber)
            );
            rainIntensitySmooth = nextTheme.rainIntensity;
            hemiLight.color.setHex(nextTheme.hemiColor);
            applyThemeLightColors(nextTheme);
            dustCloud.points.visible = !nextFloorData.openSky;
            // 换层落点 = 新楼层真实楼梯间门内侧、面朝门：只有让门的演出从这里起步，
            // 玩家才会看到自己从这扇门里推出来，而不是凭空站在走廊中央。
            const swNext = nextFloorData.stairwell;
            camState.x = swNext.insideX;
            camState.z = swNext.insideZ;
            camState.yaw = swNext.faceYaw;
            camState.targetYaw = swNext.faceYaw;
            camState.pitch = -0.02;
            camState.targetPitch = -0.02;
            camState.walkPhase = 0;
            camState.stepPhase = FOOTSTEP_CADENCE_RAD * 0.65;
            // 新楼层的防火门从关闭状态开始（演出会在黑幕里把它推开）。
            stairDoorAmount = 0;
            stairDoorTarget = 0;
            stairDoorAutoCloseAt = 0;
            stairDoorRig = null; // 旧楼层的 rig 已随 disposeCurrentFloor 销毁，构建时重装
            stairDoorNearReported = null;
            stairDoorSwingSign = 1;
            entranceDoorAmount = 0;
            entranceDoorTarget = 0;
            entranceDoorAutoCloseAt = 0;
            entranceDoorRig = null;
            if (entranceDoorNearReported !== null) {
              entranceDoorNearReported = null;
              propsRef.current.onNearbyEntranceDoorChange?.(null);
            }
            entranceDoorSwingSign = 1;
            savedPreHidePos = null;
            lastHidingWardrobeId = null;
            wardrobeStalkWeight = 0;
            ghostBlinkFlickerTimer = 0;
            hitShakeState = createHitShakeState();
            activeFakeDoorImpulse = null;
            breachedWardrobeId = null;
            lastFlashOnInWardrobe = propsRef.current.flashlightOn;
            ghostState = createInitialGhostState(getInitialGhostCooldownSec(nextFloorData.floorNumber));
            ghostHoldDoorIds.clear();
            closeGuardDoorIds.clear();
            previousBaseOpenDoorSet = null;
            lastBaseOpenDoorSet = null;
            lastPlayerOpenSet = null;
            baseOpenDoorSetDirty = true;
            effectiveOpenDoorSetDirty = true;
            for (const key of Object.keys(liveDoorAngles)) delete liveDoorAngles[key];
            for (const key of Object.keys(liveDoorSpeeds)) delete liveDoorSpeeds[key];
            for (const key of Object.keys(liveMeterDoorAngles)) delete liveMeterDoorAngles[key];
            lastLiveStairDoorAngle = Number.NaN;
            lastLiveEntranceDoorAngle = Number.NaN;
            liveDoorGeometryVersion += 1;
            document.body.dataset.ghostHeldDoors = '';
            document.body.dataset.ghostDoorRequest = '';

            // Aim the camera, the pooled ceiling lamps and the whole beam rig at the new
            // spawn BEFORE compiling/painting, so the unveiled frame is already the real one.
            aimCameraAndLightsAtSpawn();
            reportSwapStage(73, '楼层结构就绪 · 对齐相机与手电光束');

            await precompileSceneShaders(reportSwapStage, SWAP_SHADER_REMAP);
            if (disposed) return;
            reportSwapStage(97, '光影着色器已预热 · 绘制首帧');

            // Paint the real first frame on the new floor before the curtain may lift.
            renderFrame();
            await yieldSlice();
            if (disposed) return;
            // Second paint: the composer/shadow targets created during frame 1 are now
            // settled, so what the player sees on lift is exactly what keeps rendering.
            renderFrame();
            (renderer.getContext() as WebGL2RenderingContext).flush();

            document.body.dataset.floorNumber = String(nextFloorData.floorNumber);
            document.body.dataset.floorSwapPainted = String(nextFloorData.floorNumber);
            reportSwapStage(100, '首帧画面就绪 · 推开楼道门');
            floorReady = true;
          } catch (err) {
            // Never trap the player behind the curtain on a build crash: log, mark the floor
            // as swapped, and still hand the shell the completion signal so it lifts.
            console.error('[Corridor3DScene] floor swap build failed', err);
            document.body.dataset.floorNumber = String(nextFloorData.floorNumber);
            document.body.dataset.floorSwapError = String(err instanceof Error ? err.message : err);
            floorReady = true;
          } finally {
            // Always release the swap latch, even on a superseded build, or the tick loop
            // would skip gameplay forever.
            if (!disposed) {
              floorSwapInFlight = false;
              if (floorReady) propsRef.current.onFloorSwapComplete?.();
            }
          }
        })();
        document.body.dataset.floorNumber = String(prevFloorNumber);
      }

      if (!isPaused && !floorSwapInFlight) {
        elapsed += dt;

        // 固定步长的游戏逻辑（压力 / 禁忌 / 过载 / 电量 / 暗处），取代旧的 setInterval
        fixedStep.advance(dt, (stepDt) => propsRef.current.onFixedStep?.(stepDt));
        // Advance world-space wet puddle micro-ripple timer (active on 3F & 7F)
        floorWetnessUniforms.uWetTime.value = elapsed;

        // Update exit lightboxes when circuit breaker power state changes
        if (isPowerRestored !== lastPowerRestoredState) {
          lastPowerRestoredState = isPowerRestored;
          const exitLit = !activeFloor.breaker || isPowerRestored;
          for (const s of signRigs) {
            s.setLit?.(exitLit);
          }
        }

        // Live active colliders (opened doors & active hiding wardrobe removed cleanly).
        // Every leaf keeps its collider at every angle; the cache key includes all leaf angles.
        const currentStairDoorAngle = computeSignedDoorAngle(
          stairDoorAmount,
          FIRE_DOOR_SWING_RADIANS,
          stairDoorSwingSign
        );
        // 正角 = 朝 local -Z = 门外/南；负角 = 朝 local +Z = 门厅/北（切勿乘负的防火门常量）
        const currentEntranceDoorAngle =
          entranceDoorAmount * ENTRANCE_DOOR_OPEN_ANGLE * entranceDoorSwingSign;
        const liveSpecialDoorAngles: SpecialDoorAngles = {
          stair: currentStairDoorAngle,
          entrance: currentEntranceDoorAngle,
          meters: liveMeterDoorAngles,
          meterMirrors: liveMeterDoorMirrors,
        };
        let liveColliders = getLiveColliders(
          activeFloor,
          effectiveOpenDoorSet,
          activeHideId,
          liveDoorAngles,
          liveSpecialDoorAngles
        );

        // Handle entering / exiting a slatted hiding wardrobe (and honor external auto-light-off)
        if (activeHideId !== lastHidingWardrobeId) {
          if (activeHideId) {
            const targetW = activeFloor.wardrobes.find((w) => w.id === activeHideId);
            if (targetW) {
              savedPreHidePos = { x: targetW.interactX, z: targetW.interactZ };
              // Snap look orientation directly toward the wardrobe's front peek slit so the player
              // immediately looks out instead of staring into the dark door leaf while yaw damps
              camState.yaw = targetW.peekYaw;
              camState.targetYaw = targetW.peekYaw;
              camState.pitch = -0.02;
              camState.targetPitch = -0.02;
              if (!isFlashOn) {
                // External auto-extinguish on wardrobe entry: drop residual filament afterglow immediately
                flashlightState = createInitialFlashlightState(camState.yaw, camState.pitch, false);
              }
              lastFlashOnInWardrobe = isFlashOn;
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

        if (hidingWardrobe) {
          if (lastFlashOnInWardrobe && !isFlashOn) {
            // External auto-extinguish received while already inside wardrobe: quench glow quickly
            flashlightState = {
              ...flashlightState,
              warmupFactor: Math.min(flashlightState.warmupFactor, 0.12),
            };
          }
          lastFlashOnInWardrobe = isFlashOn;
        }

        // ===== 楼层过渡「推开防火门」：tick 自增即开演 =====
        // 演出锚定真实：每层楼梯间门口都有常驻的防火门 + 混凝土楼梯间，换层落点
        // 就在门内侧标准位。黑幕 → 门扇在黑里被推开 → 迈步穿过真实门洞 →
        // 黑场收拢 → 相机提交到门外走廊；回头就是刚穿过的那扇门。不再自适应摆门。
        const incomingDoorTick = propsRef.current.doorTransitionTick ?? 0;
        if (incomingDoorTick !== doorFxTickKey) {
          doorFxTickKey = incomingDoorTick;
          if (doorFxTickKey > 0) {
            doorFxActive = true;
            doorFxReduced = propsRef.current.doorTransitionMode === 'reduced';
            doorFxElapsed = 0;
            doorFxCamForward = 0;
            doorFxCamBob = 0;
            doorFxPitchOffset = 0;
            doorFxYawSway = 0;
            doorFxFovKick = 0;
            doorFxHingePlayed = false;
            doorFxStep1Played = false;
            doorFxStep2Played = false;
            doorFxLatchPlayed = false;
            doorFxClickPlayed = false;
            doorFxCommitDone = false;
            keys.clear();
            cancelActiveDrag();
            paleGhost.group.visible = false;

            // 演出是否发生在真实楼梯间门口（门洞两侧 ±2.6m 且横向 < 1m）？
            const swAct = activeFloor.stairwell;
            const actDx = camState.x - swAct.doorX;
            const actDz = camState.z - swAct.doorZ;
            const actDepth = actDx * swAct.dirX + actDz * swAct.dirZ;
            const actLateral = actDx * -swAct.dirZ + actDz * swAct.dirX;
            doorFxUseRealDoor =
              actDepth > -2.6 && actDepth < 2.6 && Math.abs(actLateral) < 1.0;

            if (doorFxUseRealDoor) {
              // 幂等对齐到门内侧标准位：换层落点已在此处；读档/?pos= 的偏差也收敛到门前。
              // 镜头正对门牌，门扇 0.86m 在前，门洞外 0.92m 就是走廊落点。
              camState.x = swAct.insideX;
              camState.z = swAct.insideZ;
              camState.yaw = swAct.faceYaw;
              camState.targetYaw = swAct.faceYaw;
              camState.pitch = -0.02;
              camState.targetPitch = -0.02;
              doorFxDoorDist = 0.86; // 门内侧深度 STAIR_INSIDE_DEPTH
              doorFxTravelEnd = 1.78; // 0.86 内侧 → 0.92 门外
              doorFxMoveDirX = -swAct.dirX;
              doorFxMoveDirZ = -swAct.dirZ;
              doorFxExitYaw = swAct.exitYaw;
              stairDoorAmount = 0;
              stairDoorTarget = 0;
              // 换层演出里玩家永远在走廊侧推门：门扇固定朝楼梯间小间摆。
              stairDoorSwingSign = 1;
              stairDoorRig?.setDoorAngle(0);
              stairDoorRig?.update({ reveal: 0, openProgress: 0, timeSec: 0 });
            } else {
              // 兜底（定向测试 / 任意位置读档）：原地放一段黑幕，不再凭空摆门。
              doorFxDoorDist = 0;
              doorFxTravelEnd = 0;
              doorFxMoveDirX = -Math.sin(camState.yaw);
              doorFxMoveDirZ = -Math.cos(camState.yaw);
              doorFxExitYaw = camState.yaw;
            }
            // 场景级自适应门景只保留给预热块，这里确保它绝不抢镜。
            fireDoorRig.group.visible = false;

            doorVeil.visible = true;
            doorVeilMat.opacity = 1;

            ambientAudio.playDoorTransitionBed(doorFxReduced ? 0.62 : 2.32);
            document.body.dataset.doorTransitionPhase = 'started';
            document.body.dataset.doorTransitionAnchor = doorFxUseRealDoor
              ? 'stair-door'
              : 'veil-only';
          }
        }

        // ===== 常闭式防火门：E 推开 / 自动回弹 / 邻近上报（演出期间由脚本驱动） =====
        if (!doorFxActive) {
          const swIdle = activeFloor.stairwell;
          const relX = camState.x - swIdle.doorX;
          const relZ = camState.z - swIdle.doorZ;
          const pDepth = relX * swIdle.dirX + relZ * swIdle.dirZ;
          const pLateral = relX * -swIdle.dirZ + relZ * swIdle.dirX;
          const stairGeometry = stairDoorGeometry(activeFloor);
          const stairLeafSeg = doorLeafSpanWorld(
            stairGeometry,
            computeSignedDoorAngle(
              stairDoorAmount,
              FIRE_DOOR_SWING_RADIANS,
              stairDoorSwingSign
            )
          );
          const stairFocusView = {
            x: camState.x,
            y: PLAYER_EYE_HEIGHT,
            z: camState.z,
            yaw: camState.yaw,
            pitch: camState.pitch,
          };
          const stairTarget: InteractionFocusTarget = {
            id: 'stair-fire-door',
            kind: 'stairDoor',
            x: (stairLeafSeg.x1 + stairLeafSeg.x2) * 0.5,
            y: 1.18,
            z: (stairLeafSeg.z1 + stairLeafSeg.z2) * 0.5,
            distanceX: swIdle.doorX,
            distanceZ: swIdle.doorZ,
            maxDistance: 2.6,
            orientedBounds: buildOrientedDoorBoxFromSegment(
              stairLeafSeg.x1,
              stairLeafSeg.z1,
              stairLeafSeg.x2,
              stairLeafSeg.z2,
              0,
              2.34,
              0.12
            ),
          };
          const stairRanked = rankFocusedInteractions(stairFocusView, [stairTarget])[0];
          const stairDoorFocused =
            Boolean(stairRanked) &&
            !isRayOccludedByBlockers(
              stairFocusView,
              stairRanked.rayDistance,
              activeFloor.staticWallColliders
            );

          const toggleTick = propsRef.current.stairDoorToggleTick ?? 0;
          if (toggleTick !== stairDoorToggleKey) {
            stairDoorToggleKey = toggleTick;
            // 门扇永远往玩家对面摆，所以玩家自己不可能再被扫掠区挡住；
            // 站在门洞里/楼梯间小间里按 E 也能开，不再静默失败。
            const canReachDoor =
              !isPaused &&
              !activeHideId &&
              stairDoorFocused &&
              pDepth > -2.15 &&
              pDepth < 1.2 &&
              Math.abs(pLateral) < 1.0;
            if (!canReachDoor) {
              document.body.dataset.stairDoorPhase = 'unreachable';
            } else if (stairDoorTarget > 0.5) {
              // 门已经开着：E 重新撑住门（续 3.4s 自动回弹），不再出现「按 E 没反应」。
              stairDoorAutoCloseAt = now / 1000 + 3.4;
              ambientAudio.playFireDoorHinge(0.45);
              document.body.dataset.stairDoorPhase = 'held-open';
            } else {
              stairDoorSwingSign = doorSwingSignAwayFrom(
                stairGeometry,
                camState.x,
                camState.z
              );
              stairDoorTarget = 1;
              stairDoorAutoCloseAt = now / 1000 + 3.4;
              ambientAudio.playFireDoorHinge(0.72);
              document.body.dataset.stairDoorPhase = 'opening';
            }
          }

          if (!isPaused) {
            const wasAmount = stairDoorAmount;
            if (stairDoorTarget > 0.5 && now / 1000 >= stairDoorAutoCloseAt) {
              // 人还站在门洞里（正在进出）就先不弹回，等离开再合门。
              const inDoorway = Math.abs(pLateral) < 1.05 && pDepth > -1.34 && pDepth < 1.34;
              const ghostRelX = ghostState.x - swIdle.doorX;
              const ghostRelZ = ghostState.z - swIdle.doorZ;
              const ghostDepth = ghostRelX * swIdle.dirX + ghostRelZ * swIdle.dirZ;
              const ghostLateral = ghostRelX * -swIdle.dirZ + ghostRelZ * swIdle.dirX;
              const ghostInDoorway =
                Math.abs(ghostLateral) < 1.05 &&
                ghostDepth > -1.34 &&
                ghostDepth < 1.34;
              if (!inDoorway && !ghostInDoorway) {
                stairDoorTarget = 0;
                document.body.dataset.stairDoorPhase = 'closing';
              }
            }
            stairDoorAmount = THREE.MathUtils.damp(stairDoorAmount, stairDoorTarget, 5.5, dt);
            if (stairDoorAmount > 0.995) stairDoorAmount = 1;
            if (stairDoorAmount < 0.004) stairDoorAmount = 0;
            if (stairDoorTarget === 0 && wasAmount > 0.55 && stairDoorAmount <= 0.55) {
              ambientAudio.playDoorLatchClunk();
              document.body.dataset.stairDoorPhase = 'closed';
            }
            if (stairDoorRig) {
              stairDoorRig.setDoorAngle(
                computeSignedDoorAngle(
                  stairDoorAmount,
                  FIRE_DOOR_SWING_RADIANS,
                  stairDoorSwingSign
                )
              );
              stairDoorRig.update({
                reveal: 0.9,
                openProgress: stairDoorAmount,
                timeSec: now / 1000,
              });
            }
          }
          // ===== 1F 单元入口大门：准星聚焦 / E 推开 / 3.4s 自动回弹 / 邻近上报 =====
          if (activeFloor.entranceDoor && entranceDoorRig) {
            const entSpec = activeFloor.entranceDoor;
            const entRelX = camState.x - entSpec.x;
            const entRelZ = camState.z - entSpec.z;
            const entDepth = entRelX * entSpec.dirX + entRelZ * entSpec.dirZ;
            const entLateral = entRelX * -entSpec.dirZ + entRelZ * entSpec.dirX;
            const entGeo = entranceDoorGeometry(activeFloor);
            let entranceDoorFocused = false;
            if (entGeo) {
              const entLeafSeg = doorLeafSpanWorld(
                entGeo,
                entranceDoorAmount * ENTRANCE_DOOR_OPEN_ANGLE * entranceDoorSwingSign
              );
              const entFocusView = {
                x: camState.x,
                y: PLAYER_EYE_HEIGHT,
                z: camState.z,
                yaw: camState.yaw,
                pitch: camState.pitch,
              };
              const entTarget: InteractionFocusTarget = {
                id: 'entrance-unit-door',
                kind: 'entranceDoor',
                x: (entLeafSeg.x1 + entLeafSeg.x2) * 0.5,
                y: 1.18,
                z: (entLeafSeg.z1 + entLeafSeg.z2) * 0.5,
                distanceX: entSpec.x,
                distanceZ: entSpec.z,
                maxDistance: 2.6,
                orientedBounds: buildOrientedDoorBoxFromSegment(
                  entLeafSeg.x1,
                  entLeafSeg.z1,
                  entLeafSeg.x2,
                  entLeafSeg.z2,
                  0,
                  2.34,
                  0.12
                ),
              };
              const entRanked = rankFocusedInteractions(entFocusView, [entTarget])[0];
              entranceDoorFocused =
                Boolean(entRanked) &&
                !isRayOccludedByBlockers(
                  entFocusView,
                  entRanked.rayDistance,
                  activeFloor.staticWallColliders
                );
            }

            const entToggleTick = propsRef.current.entranceDoorToggleTick ?? 0;
            if (entToggleTick !== entranceDoorToggleKey) {
              entranceDoorToggleKey = entToggleTick;
              const canReachEntrance =
                !isPaused &&
                !activeHideId &&
                entranceDoorFocused &&
                entDepth > -2.15 &&
                entDepth < 1.65 &&
                Math.abs(entLateral) < 1.05;
              if (!canReachEntrance || !entGeo) {
                document.body.dataset.entranceDoorPhase = 'unreachable';
              } else if (entranceDoorTarget > 0.5) {
                // 门已经开着：E 重新撑住门（续 3.4s 自动回弹）。
                entranceDoorAutoCloseAt = now / 1000 + 3.4;
                ambientAudio.playFireDoorHinge(0.45);
                document.body.dataset.entranceDoorPhase = 'held-open';
              } else {
                // 门扇永远往玩家对面摆：门厅内 = +1（往门外/南），门廊内 = -1（往门厅/北）。
                entranceDoorSwingSign = doorSwingSignAwayFrom(entGeo, camState.x, camState.z);
                entranceDoorTarget = 1;
                entranceDoorAutoCloseAt = now / 1000 + 3.4;
                ambientAudio.playFireDoorHinge(0.72);
                document.body.dataset.entranceDoorPhase = 'opening';
              }
            }

            if (!isPaused) {
              const wasEntAmount = entranceDoorAmount;
              if (entranceDoorTarget > 0.5 && now / 1000 >= entranceDoorAutoCloseAt) {
                const entInDoorway =
                  Math.abs(entLateral) < 1.05 && Math.abs(entDepth) < 1.34;
                const entGhostRelX = ghostState.x - entSpec.x;
                const entGhostRelZ = ghostState.z - entSpec.z;
                const entGhostDepth = entGhostRelX * entSpec.dirX + entGhostRelZ * entSpec.dirZ;
                const entGhostLateral =
                  entGhostRelX * -entSpec.dirZ + entGhostRelZ * entSpec.dirX;
                const entGhostInDoorway =
                  Math.abs(entGhostLateral) < 1.05 && Math.abs(entGhostDepth) < 1.34;
                if (!entInDoorway && !entGhostInDoorway) {
                  entranceDoorTarget = 0;
                  document.body.dataset.entranceDoorPhase = 'closing';
                }
              }
              entranceDoorAmount = THREE.MathUtils.damp(
                entranceDoorAmount,
                entranceDoorTarget,
                5.5,
                dt
              );
              if (entranceDoorAmount > 0.995) entranceDoorAmount = 1;
              if (entranceDoorAmount < 0.004) entranceDoorAmount = 0;
              if (
                entranceDoorTarget === 0 &&
                wasEntAmount > 0.55 &&
                entranceDoorAmount <= 0.55
              ) {
                ambientAudio.playDoorLatchClunk();
                document.body.dataset.entranceDoorPhase = 'closed';
              }
              const entAngle =
                entranceDoorAmount * ENTRANCE_DOOR_OPEN_ANGLE * entranceDoorSwingSign;
              entranceDoorRig.setDoorAngle(entAngle);
              entranceDoorRig.update({
                reveal: 0.9,
                openProgress: entranceDoorAmount,
                timeSec: now / 1000,
              });
            }

            const nearEntranceDoor =
              !activeHideId &&
              entranceDoorFocused &&
              entDepth > -2.15 &&
              entDepth < 1.65 &&
              Math.abs(entLateral) < 1.05;
            const entranceDoorPrompt: 'out' | 'open' | null = !nearEntranceDoor
              ? null
              : entranceDoorTarget > 0.5
                ? 'open'
                : 'out';
            if (entranceDoorPrompt !== entranceDoorNearReported) {
              entranceDoorNearReported = entranceDoorPrompt;
              propsRef.current.onNearbyEntranceDoorChange?.(entranceDoorPrompt);
            }
          } else if (entranceDoorNearReported !== null) {
            entranceDoorNearReported = null;
            propsRef.current.onNearbyEntranceDoorChange?.(null);
          }

          // 门开着时同样给提示（E = 撑住门），避免「门明明开着、按 E 却毫无反应」。
          const nearStairDoor =
            !activeHideId &&
            stairDoorFocused &&
            pDepth > -2.15 &&
            pDepth < 1.2 &&
            Math.abs(pLateral) < 1.0;
          const stairDoorPrompt: 'out' | 'open' | null = !nearStairDoor
            ? null
            : stairDoorTarget > 0.5
              ? 'open'
              : 'out';
          if (stairDoorPrompt !== stairDoorNearReported) {
            stairDoorNearReported = stairDoorPrompt;
            propsRef.current.onNearbyStairDoorChange?.(stairDoorPrompt);
          }
        }

        const nextStairDoorAngle = computeSignedDoorAngle(
          stairDoorAmount,
          FIRE_DOOR_SWING_RADIANS,
          stairDoorSwingSign
        );
        updateLiveStairDoorAngle(nextStairDoorAngle);
        liveSpecialDoorAngles.stair = nextStairDoorAngle;
        const nextEntranceDoorAngle =
          entranceDoorAmount * ENTRANCE_DOOR_OPEN_ANGLE * entranceDoorSwingSign;
        updateLiveEntranceDoorAngle(nextEntranceDoorAngle);
        liveSpecialDoorAngles.entrance = nextEntranceDoorAngle;
        liveColliders = getLiveColliders(
          activeFloor,
          effectiveOpenDoorSet,
          activeHideId,
          liveDoorAngles,
          liveSpecialDoorAngles
        );

        // 死亡突脸演出：tick 自增即开演（父层已冻结游戏逻辑，仅此演出在跑）
        const incomingDeathTick = propsRef.current.deathScareTick ?? 0;
        if (incomingDeathTick !== deathScareKey) {
          deathScareKey = incomingDeathTick;
          if (deathScareKey > 0) {
            deathScareActive = true;
            deathScareElapsed = 0;
            deathScareStartPitch = camState.pitch;
            keys.clear();
            cancelActiveDrag();
          }
        }
        const isDeathScare = deathScareActive;

        const isPrologueJumpScare = Boolean(propsRef.current.prologueJumpScareActive);
        if (isPrologueJumpScare && !prologueScareWasActive) {
          prologueScareElapsed = 0;
          prologueScareCompleted = false;
          prologueScareStartYaw = camState.yaw;
          prologueScareStartPitch = camState.pitch;
          keys.clear();
        } else if (!isPrologueJumpScare && prologueScareWasActive) {
          prologueScareElapsed = 0;
          prologueScareCompleted = false;
          paleGhost.group.position.y = 0;
          paleGhost.group.rotation.set(0, 0, 0);
          paleGhost.bodyPivot.position.y = 0;
          paleGhost.bodyPivot.rotation.set(0, 0, 0);
          paleGhost.group.visible = false;
          arcLight.intensity = 0;
        }
        prologueScareWasActive = isPrologueJumpScare;

        // 1. Free-look keyboard turning & wardrobe peek yaw clamp (tightens when ghost stalks louvers)
        if (!isPrologueJumpScare && !isDeathScare && !doorFxActive) {
          const turnInput =
            (keys.has('arrowleft') || keys.has('q') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
          if (turnInput !== 0) {
            camState.targetYaw += turnInput * 2.05 * dt;
          }
          if (hidingWardrobe) {
            const clampRig = computeWardrobeStalkCameraRig(
              elapsed,
              wardrobeStalkWeight,
              prefersReducedMotion
            );
            const deltaFromPeek = wrapAngleDelta(camState.targetYaw - hidingWardrobe.peekYaw);
            const clampedDelta = Math.max(
              -clampRig.maxYawDelta,
              Math.min(clampRig.maxYawDelta, deltaFromPeek)
            );
            camState.targetYaw = hidingWardrobe.peekYaw + clampedDelta;
            camState.targetPitch = Math.max(
              clampRig.minPitch,
              Math.min(clampRig.maxPitch, camState.targetPitch)
            );
          }

          const lookAlpha = 1 - Math.exp(-14 * dt);
          camState.yaw = THREE.MathUtils.lerp(camState.yaw, camState.targetYaw, lookAlpha);
          camState.pitch = THREE.MathUtils.lerp(camState.pitch, camState.targetPitch, lookAlpha);
        }

        // 2. Movement (disabled while concealed inside wardrobe or during 3D prologue jump-scare) + Sprint Stamina + Wall Sliding
        let isStationary = true;
        let isSprintingNow = false;
        let playerVx = 0;
        let playerVz = 0;
        if (isPrologueJumpScare || isDeathScare || doorFxActive) {
          // Force player to halt completely during the 404 door lunge & tackle / death scare / door push
          isStationary = true;
          isSprintingNow = false;
        } else if (hidingWardrobe) {
          // Nudge camera slightly forward (+8cm) inside the hollow cabinet toward the real 3D louver slats
          const peekTargetX = hidingWardrobe.insideX - Math.sin(hidingWardrobe.peekYaw) * 0.08;
          const peekTargetZ = hidingWardrobe.insideZ - Math.cos(hidingWardrobe.peekYaw) * 0.08;
          camState.x = THREE.MathUtils.damp(camState.x, peekTargetX, 10, dt);
          camState.z = THREE.MathUtils.damp(camState.z, peekTargetZ, 10, dt);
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

            const movedDx = camState.x - prevX;
            const movedDz = camState.z - prevZ;
            const movedDist = Math.hypot(movedDx, movedDz);
            if (movedDist > 0.0005) {
              isStationary = false;
              playerVx = movedDx / Math.max(0.001, dt);
              playerVz = movedDz / Math.max(0.001, dt);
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

        setPlayerPose(camState.x, camState.z, camState.yaw, !isStationary, camState.pitch, camera.fov);

        if (now - lastPlayerTelemetryPush >= 100) {
          lastPlayerTelemetryPush = now;
          reportPlayerTelemetry?.({
            pitch: camState.pitch,
            isStationary,
            isSprinting: isSprintingNow && !isStationary,
            stamina: sprintStamina,
            x: camState.x,
            z: camState.z,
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
        const liveHoldingBreath =
          propsRef.current.isHoldingBreath ?? liveGame?.isHoldingBreath ?? false;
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
        const scriptedSpawn = propsRef.current.scriptedPursuitSpawn;
        if (scriptedSpawn && scriptedSpawn.tick > lastScriptedPursuitTick) {
          lastScriptedPursuitTick = scriptedSpawn.tick;
          ghostState = {
            ...ghostState,
            mode: 'pursuing',
            anchorId: null,
            x: scriptedSpawn.x,
            z: scriptedSpawn.z,
            yaw: Math.atan2(camState.x - scriptedSpawn.x, camState.z - scriptedSpawn.z),
            peekAmount: 1,
            opacity: 0.96,
            timerSec: 15,
            elapsedInModeSec: 0,
          };
        }
        if (propsRef.current.suppressRandomGhost && ghostState.mode === 'hidden') {
          ghostState.timerSec = Math.max(ghostState.timerSec, 99);
        }
        if (ghostDisabled) {
          ghostState = {
            ...ghostState,
            mode: 'hidden',
            opacity: 0,
            timerSec: Number.POSITIVE_INFINITY,
            doorHoldId: null,
          };
          ghostHoldDoorIds.clear();
        }
        const prevGhostStateForFreeze = ghostState;
        const freezeAmbientGhost =
          isPrologueJumpScare ||
          (Boolean(propsRef.current.pauseAmbientGhost) && ghostState.mode === 'hidden');
        const ghostVisiblePreStep =
          ghostState.mode !== 'hidden' && ghostState.opacity > 0.03;
        if (
          ghostDoorSetsCacheFloor !== activeFloor ||
          ghostDoorSetsCacheUnlocked !== unlockedDoorSet
        ) {
          ghostDoorSetsCacheFloor = activeFloor;
          ghostDoorSetsCacheUnlocked = unlockedDoorSet;
          ghostOpenableDoorIdsScratch.clear();
          ghostBlockedDoorIdsScratch.clear();
          for (const door of activeFloor.doors) {
            const stillLocked = Boolean(door.lockedByKeyId) && !unlockedDoorSet.has(door.id);
            if (stillLocked || door.isDoor404) ghostBlockedDoorIdsScratch.add(door.id);
            else ghostOpenableDoorIdsScratch.add(door.id);
          }
        }
        const ghostPassableDoorIds = getGhostPassableDoorIds(
          activeFloor,
          camState.x,
          camState.z
        );
        const ghostColliders =
          ghostVisiblePreStep || (doorFxActive && Math.abs(stairDoorAmount) > 0.02)
            ? getLiveColliders(
                activeFloor,
                effectiveOpenDoorSet,
                activeHideId,
                liveDoorAngles,
                liveSpecialDoorAngles
              )
            : liveColliders;
        const ghostStepInput: ExtendedGhostStepInput = {
          playerX: camState.x,
          playerZ: camState.z,
          playerYaw: camState.yaw,
          playerPitch: camState.pitch,
          flashlightOn: isFlashOn,
          batteryPercent: chargePercent,
          corridorElapsedSec: elapsed,
          dt: freezeAmbientGhost ? 0 : dt,
          wallColliders: activeFloor.staticWallColliders,
          allColliders: ghostColliders,
          cornerAnchors: activeFloor.ghostAnchors,
          isPlayerHidden: isEffectivelyHidden,
          floorNumber: activeFloor.floorNumber,
          isPlayerSprinting: isSprintingNow && !isStationary,
          isHoldingBreath: liveHoldingBreath,
          hidingWardrobeId: activeHideId,
          targetWardrobe: hidingWardrobe
            ? {
                id: hidingWardrobe.id,
                interactX: hidingWardrobe.interactX,
                interactZ: hidingWardrobe.interactZ,
                insideX: hidingWardrobe.insideX,
                insideZ: hidingWardrobe.insideZ,
              }
            : null,
          navFloor: activeFloor,
          openDoorIds: effectiveOpenDoorSet,
          openableDoorIds: ghostOpenableDoorIdsScratch,
          blockedDoorIds: ghostBlockedDoorIdsScratch,
          doorAngles: liveDoorAngles,
          passableDoorIds: ghostPassableDoorIds,
        };
        const ghostStep = stepGhostBehavior(ghostState, ghostStepInput);
        ghostState = freezeAmbientGhost ? prevGhostStateForFreeze : ghostStep.state;
        if (!freezeAmbientGhost) {
          const reqDoorId = ghostStep.requestDoorOpenId;
          const holdDoorId = ghostStep.ghostDoorHoldId;
          let holdsChanged = false;
          if (ghostHoldDoorIds.size > 0) {
            for (const id of ghostHoldDoorIds) {
              if (id !== reqDoorId && id !== holdDoorId) {
                ghostHoldDoorIds.delete(id);
                holdsChanged = true;
              }
            }
          }
          if (
            reqDoorId &&
            !ghostHoldDoorIds.has(reqDoorId) &&
            activeFloor.doors.some((door) => door.id === reqDoorId)
          ) {
            ghostHoldDoorIds.add(reqDoorId);
            holdsChanged = true;
          }
          if (
            holdDoorId &&
            holdDoorId !== reqDoorId &&
            !ghostHoldDoorIds.has(holdDoorId) &&
            activeFloor.doors.some((door) => door.id === holdDoorId)
          ) {
            ghostHoldDoorIds.add(holdDoorId);
            holdsChanged = true;
          }
          if (holdsChanged) {
            baseOpenDoorSetDirty = true;
            effectiveOpenDoorSetDirty = true;
            lastPlayerOpenSet = null;
            document.body.dataset.ghostHeldDoors = Array.from(ghostHoldDoorIds).join(',');
          }
          const nextGhostDoorReq = reqDoorId ?? '';
          if (nextGhostDoorReq !== lastGhostDoorRequestDataset) {
            lastGhostDoorRequestDataset = nextGhostDoorReq;
            document.body.dataset.ghostDoorRequest = nextGhostDoorReq;
          }
        }
        const ghostSignals = normalizeGhostStepSignals(ghostStep);
        const ghostMode = ghostSignals.mode;
        if (!freezeAmbientGhost && ghostStep.justBlinkVanished) {
          ghostBlinkFlickerTimer = 0.12;
          ambientAudio.playGhostBlinkVanish();
        } else if (ghostBlinkFlickerTimer > 0) {
          ghostBlinkFlickerTimer = Math.max(0, ghostBlinkFlickerTimer - dt);
        }
        const ghostVisible = ghostMode !== 'hidden' && ghostState.opacity > 0.03;
        const isWardrobeStalking =
          Boolean(hidingWardrobe) && ghostMode === 'wardrobe_stalk' && ghostVisible;
        wardrobeStalkWeight = THREE.MathUtils.damp(
          wardrobeStalkWeight,
          isWardrobeStalking ? 1 : 0,
          4.5,
          dt
        );

        // Short camera impact jolt & immediate upward callback on grab / wardrobe breach
        if (!isPrologueJumpScare && ghostSignals.justBreachedWardrobe) {
          hitShakeState = triggerHitShake(hitShakeState, 'wardrobe_breach');
          breachedWardrobeId =
            activeHideId ??
            ghostSignals.stalkWardrobeId ??
            findStalkTargetWardrobe(
              activeFloor.wardrobes,
              hidingWardrobe,
              ghostState.stalkWardrobe,
              ghostSignals.stalkWardrobeId
            )?.id ??
            null;
          propsRef.current.onGhostBreachedWardrobe?.(breachedWardrobeId);
        } else if (!isPrologueJumpScare && ghostSignals.justCaughtPlayer) {
          hitShakeState = triggerHitShake(hitShakeState, 'caught');
          propsRef.current.onGhostCaughtPlayer?.();
        }
        const hitShakeStep = stepHitShake(hitShakeState, dt, elapsed, prefersReducedMotion);
        hitShakeState = hitShakeStep.state;
        const hitShake = hitShakeStep.sample;
        if (!hitShake.active) {
          breachedWardrobeId = null;
        }

        // Smoothly anchor ghost cleanly outside the hiding wardrobe louvers during wardrobe_stalk
        let ghostRenderX = ghostState.x;
        let ghostRenderZ = ghostState.z;
        let ghostRenderYaw = ghostState.yaw;
        let ghostAnimMode: ExtendedGhostBehaviorMode = ghostMode;
        let stalkAnchor: WardrobeStalkAnchorPose | null = null;
        if (ghostVisible && ghostMode === 'wardrobe_stalk') {
          const targetWardrobe = findStalkTargetWardrobe(
            activeFloor.wardrobes,
            hidingWardrobe,
            ghostState.stalkWardrobe,
            ghostSignals.stalkWardrobeId
          );
          if (targetWardrobe) {
            const arriveBlend = computeWardrobeStalkArrivalBlend(
              ghostState.x,
              ghostState.z,
              targetWardrobe,
              ghostState.wardrobeSniffSec
            );
            const anchorPose = computeWardrobeStalkAnchor(
              targetWardrobe,
              elapsed,
              prefersReducedMotion
            );
            if (arriveBlend > 0) {
              ghostRenderX = THREE.MathUtils.lerp(ghostState.x, anchorPose.x, arriveBlend);
              ghostRenderZ = THREE.MathUtils.lerp(ghostState.z, anchorPose.z, arriveBlend);
              ghostRenderYaw =
                ghostState.yaw + wrapAngleDelta(anchorPose.yaw - ghostState.yaw) * arriveBlend;
            }
            if (arriveBlend >= 0.5) {
              stalkAnchor = anchorPose;
              ghostAnimMode = 'wardrobe_stalk';
            } else {
              // Still closing in from the corridor toward the hiding wardrobe -> urgent glide
              ghostAnimMode = 'pursuing';
            }
          }
        }

        const pursuitRed =
          ghostVisible && ghostMode === 'pursuing'
            ? computePursuitRedPulse(elapsed, ghostStep.distanceToPlayer, prefersReducedMotion)
            : null;

        let scareEyeYOverride: number | null = null;
        let scareRollOverride = 0;
        let scareShakeYaw = 0;
        let scareShakePitch = 0;
        let scareFovKick = 0;
        let scarePostBoost = 0;
        let scareLightX = 0;
        let scareLightY = 1.72;
        let scareLightZ = -3.0;
        let scareLightIntensity = 0;

        if (isPrologueJumpScare) {
          prologueScareElapsed += dt;
          const scareT = Math.min(1.85, prologueScareElapsed);

          const doorX = 0;
          const doorZ = -3.2;
          const ghostOriginX = 0;
          const ghostOriginZ = -3.4;
          const toDoorX = doorX - camState.x;
          const toDoorZ = doorZ - camState.z;
          const distToDoor = Math.hypot(toDoorX, toDoorZ);
          const fwdDoorX = distToDoor > 0.15 ? toDoorX / distToDoor : 0;
          const fwdDoorZ = distToDoor > 0.15 ? toDoorZ / distToDoor : -1;
          const targetDoorYaw = Math.atan2(-fwdDoorX, -fwdDoorZ);
          const yawDeltaToDoor = wrapAngleDelta(targetDoorYaw - prologueScareStartYaw);

          const hasGlbGhost = Boolean(paleGhost.glb);
          const scareGhostX = wasGhostVisibleLastFrame ? paleGhost.group.position.x : ghostOriginX;
          const scareGhostZ = wasGhostVisibleLastFrame ? paleGhost.group.position.z : ghostOriginZ;
          const scareGhostYaw = Math.atan2(camState.x - scareGhostX, camState.z - scareGhostZ);
          if (!wasGhostVisibleLastFrame) {
            paleGhost.glb?.resetPhysics?.(scareGhostX, scareGhostZ, scareGhostYaw);
            wasGhostVisibleLastFrame = true;
          }
          paleGhost.group.visible = true;
          paleGhost.setOpacity(1.0);
          paleGhost.glb?.playClip('lunge_jumpscare', 0.06, true);
          ghostPhysicsContext.worldX = scareGhostX;
          ghostPhysicsContext.worldZ = scareGhostZ;
          ghostPhysicsContext.worldYaw = scareGhostYaw;
          ghostPhysicsContext.playerX = camState.x;
          ghostPhysicsContext.playerZ = camState.z;
          ghostPhysicsContext.playerEyeY = camera.position.y;
          ghostPhysicsContext.reducedMotion = prefersReducedMotion;
          paleGhost.animate(elapsed, 1.0, 1, 1.0, 0.9, 1.0, 'pursuing', ghostPhysicsContext);

          const redStrobe = Math.sin(scareT * 58) > -0.22 ? 1.0 : 0.32;

          if (scareT < 0.26) {
            // Phase 1 (0.00-0.26s): Halt player, smooth whip-pan toward 404 south door, ghost manifests 100% in crimson strobe
            const p1 = scareT / 0.26;
            const e1 = 1 - Math.pow(1 - p1, 3);
            camState.yaw = prologueScareStartYaw + yawDeltaToDoor * e1;
            camState.pitch = THREE.MathUtils.lerp(prologueScareStartPitch, 0.04, e1);
            camState.targetYaw = camState.yaw;
            camState.targetPitch = camState.pitch;
            scareEyeYOverride = 1.56;
            scareRollOverride = 0;
            scareFovKick = e1 * 2.5;
            scarePostBoost = 0.65;

            paleGhost.group.position.set(ghostOriginX, 0, ghostOriginZ);
            paleGhost.group.rotation.set(
              0,
              Math.atan2(camState.x - ghostOriginX, camState.z - ghostOriginZ),
              0
            );
            if (hasGlbGhost) {
              paleGhost.bodyPivot.rotation.set(0, 0, Math.sin(scareT * 38) * 0.03);
            } else {
              paleGhost.bodyPivot.rotation.set(0.14 * e1, 0, Math.sin(scareT * 38) * 0.05);
              paleGhost.leftArm.rotation.x = THREE.MathUtils.lerp(-0.45, -1.42, e1);
              paleGhost.rightArm.rotation.x = THREE.MathUtils.lerp(-0.45, -1.5, e1);
              paleGhost.headPivot.rotation.set(
                -0.08,
                Math.sin(scareT * 46) * 0.14,
                0.52 + Math.sin(scareT * 62) * 0.16
              );
            }

            scareLightX = doorX;
            scareLightY = 1.82;
            scareLightZ = doorZ + 0.48;
            scareLightIntensity = 8.4 * redStrobe;
          } else if (scareT < 0.76) {
            // Phase 2 (0.26-0.76s): Arms raised high forward-grabbing, violent head twitch, high-speed rush (>= 0.48m clear of near clip)
            const p2 = (scareT - 0.26) / 0.5;
            const e2 = Math.pow(p2, 1.55);
            camState.yaw = targetDoorYaw;
            camState.pitch = 0.04;
            camState.targetYaw = camState.yaw;
            camState.targetPitch = camState.pitch;
            scareEyeYOverride = 1.56;
            scareRollOverride = prefersReducedMotion ? 0 : Math.sin(scareT * 44) * 0.045 * e2;
            scareShakeYaw = prefersReducedMotion ? 0 : Math.sin(scareT * 68) * (0.015 + 0.035 * e2);
            scareShakePitch = prefersReducedMotion ? 0 : Math.cos(scareT * 61) * (0.012 + 0.028 * e2);
            scareFovKick = 2.5 + e2 * 6.5;
            scarePostBoost = 0.72 + e2 * 0.28;

            const bodyRotX = hasGlbGhost ? 0.06 : 0.22;
            const headForwardOffset = hasGlbGhost ? 0.34 : 1.68 * Math.sin(bodyRotX);
            const endDist = Math.max(0.48 + headForwardOffset, hasGlbGhost ? 0.84 : 0.48 + headForwardOffset);
            const endGroupX = camState.x + fwdDoorX * endDist;
            const endGroupZ = camState.z + fwdDoorZ * endDist;
            const curX = THREE.MathUtils.lerp(ghostOriginX, endGroupX, e2);
            const curZ = THREE.MathUtils.lerp(ghostOriginZ, endGroupZ, e2);
            const curY = hasGlbGhost ? 0 : THREE.MathUtils.lerp(0, -0.06, e2);

            paleGhost.group.position.set(curX, curY, curZ);
            paleGhost.group.rotation.set(0, Math.atan2(camState.x - curX, camState.z - curZ), 0);
            if (hasGlbGhost) {
              paleGhost.bodyPivot.rotation.set(bodyRotX, 0, Math.sin(scareT * 42) * 0.05);
            } else {
              paleGhost.bodyPivot.rotation.set(bodyRotX, 0, Math.sin(scareT * 42) * 0.08);
              paleGhost.leftArm.rotation.x = -1.42;
              paleGhost.rightArm.rotation.x = -1.5;
              const twitchSign = Math.sin(scareT * 58) >= 0 ? 1 : -1;
              paleGhost.headPivot.rotation.set(
                -0.14 + Math.cos(scareT * 74) * 0.16,
                Math.sin(scareT * 66) * 0.24,
                twitchSign * (0.58 + 0.26 * e2) + Math.sin(scareT * 96) * 0.22
              );
            }

            scareLightX = THREE.MathUtils.lerp(doorX, camState.x + fwdDoorX * 0.26, e2);
            scareLightY = 1.78;
            scareLightZ = THREE.MathUtils.lerp(doorZ + 0.48, camState.z + fwdDoorZ * 0.26, e2);
            scareLightIntensity = (8.6 + 2.6 * e2) * redStrobe;
          } else {
            // Phase 3 (0.76-1.85s): Slammed flat to floor (eyeY->0.34, pitch->+0.62, roll->0.32 + impact shake), ghost looms overhead (>= 0.48m clear)
            const dt3 = scareT - 0.76;
            const slam = Math.min(1, dt3 / 0.22);
            const slamEase = 1 - Math.pow(1 - slam, 3);
            const impactDecay = Math.exp(-dt3 * 4.6);

            camState.yaw = targetDoorYaw;
            camState.pitch = THREE.MathUtils.lerp(0.04, 0.62, slamEase);
            camState.targetYaw = camState.yaw;
            camState.targetPitch = camState.pitch;
            scareEyeYOverride =
              THREE.MathUtils.lerp(1.56, 0.34, slamEase) +
              (prefersReducedMotion ? 0 : Math.sin(dt3 * 36) * 0.042 * impactDecay);
            scareRollOverride =
              THREE.MathUtils.lerp(0, 0.32, slamEase) +
              (prefersReducedMotion
                ? 0
                : Math.sin(dt3 * 64) * 0.15 * impactDecay + Math.sin(scareT * 28) * 0.025);
            scareShakeYaw = prefersReducedMotion
              ? 0
              : Math.sin(dt3 * 78) * 0.14 * impactDecay + Math.sin(scareT * 36) * 0.024;
            scareShakePitch = prefersReducedMotion
              ? 0
              : Math.cos(dt3 * 70) * 0.11 * impactDecay + Math.cos(scareT * 31) * 0.02;
            scareFovKick = THREE.MathUtils.lerp(9.0, 5.5, slamEase) + 3.2 * impactDecay;
            scarePostBoost = 1.0;

            if (hasGlbGhost) {
              const bodyRotX = THREE.MathUtils.lerp(0.06, 0.32, slamEase);
              const groupDist = THREE.MathUtils.lerp(0.84, 0.9, slamEase);
              const curX = camState.x + fwdDoorX * groupDist;
              const curZ = camState.z + fwdDoorZ * groupDist;
              const curY = THREE.MathUtils.lerp(0, -0.58, slamEase);
              paleGhost.group.position.set(curX, curY, curZ);
              paleGhost.group.rotation.set(0, Math.atan2(camState.x - curX, camState.z - curZ), 0);
              paleGhost.bodyPivot.rotation.set(bodyRotX, 0, Math.sin(scareT * 34) * 0.04);
            } else {
              const bodyRotX = THREE.MathUtils.lerp(0.22, 0.72, slamEase);
              const headForwardOffset = 1.68 * Math.sin(bodyRotX);
              const headHeight = 1.68 * Math.cos(bodyRotX);
              const targetHeadHoriz = THREE.MathUtils.lerp(0.48, 0.52, slamEase);
              const targetHeadY = THREE.MathUtils.lerp(1.56, 0.34 + 0.38, slamEase);
              const groupDist = targetHeadHoriz + headForwardOffset;
              const curX = camState.x + fwdDoorX * groupDist;
              const curZ = camState.z + fwdDoorZ * groupDist;
              const curY = targetHeadY - headHeight;

              paleGhost.group.position.set(curX, curY, curZ);
              paleGhost.group.rotation.set(0, Math.atan2(camState.x - curX, camState.z - curZ), 0);
              paleGhost.bodyPivot.rotation.set(bodyRotX, 0, Math.sin(scareT * 34) * 0.06);
              paleGhost.leftArm.rotation.x = -1.42 + Math.sin(scareT * 24) * 0.08;
              paleGhost.rightArm.rotation.x = -1.5 + Math.cos(scareT * 26) * 0.08;
              paleGhost.headPivot.rotation.set(
                THREE.MathUtils.lerp(-0.14, 0.36, slamEase) + Math.cos(scareT * 60) * 0.08,
                Math.sin(scareT * 52) * 0.16,
                0.46 + Math.sin(scareT * 58) * 0.24
              );
            }

            scareLightX = camState.x + fwdDoorX * 0.26;
            scareLightY = Math.max(0.82, scareEyeYOverride + 0.44);
            scareLightZ = camState.z + fwdDoorZ * 0.26;
            scareLightIntensity = (8.2 + 3.6 * impactDecay) * redStrobe;
          }

          if (!prologueScareCompleted && prologueScareElapsed >= 1.85) {
            prologueScareCompleted = true;
            propsRef.current.onPrologueJumpScareComplete?.();
          }
        } else if (isDeathScare) {
          // ===== 死亡突脸演出（约 0.8s）：鬼脸沿视线急推贴脸 + 血红频闪 + FOV 急推 + 镜头痉挛 =====
          deathScareElapsed += dt;
          const t = deathScareElapsed;
          const hasGlbGhost = Boolean(paleGhost.glb);
          const fwdX = -Math.sin(camState.yaw);
          const fwdZ = -Math.cos(camState.yaw);

          // 强制把视线抬平，保证鬼脸充满画面（低头的玩家也能被贴脸）
          const levelEase = Math.min(1, t / 0.18);
          camState.pitch = THREE.MathUtils.lerp(deathScareStartPitch, 0.02, levelEase);
          camState.targetPitch = camState.pitch;
          camState.targetYaw = camState.yaw;

          // 2.05m -> 0.74m 急推；之后保留极小的痉挛抖动
          const rush = Math.min(1, t / 0.44);
          const rushEase = 1 - Math.pow(1 - rush, 3);
          const jitter =
            t > 0.44 && !prefersReducedMotion ? Math.sin((t - 0.44) * 92) * 0.012 : 0;
          const ghostDist = THREE.MathUtils.lerp(2.05, 0.74, rushEase) + jitter;
          const ghostX = camState.x + fwdX * ghostDist;
          const ghostZ = camState.z + fwdZ * ghostDist;

          const deathGhostYaw = Math.atan2(camState.x - ghostX, camState.z - ghostZ);
          if (!wasGhostVisibleLastFrame) {
            paleGhost.glb?.resetPhysics?.(ghostX, ghostZ, deathGhostYaw);
            wasGhostVisibleLastFrame = true;
          }
          paleGhost.group.visible = true;
          paleGhost.setOpacity(1.0);
          paleGhost.glb?.playClip('lunge_jumpscare', 0.05, true);
          ghostPhysicsContext.worldX = ghostX;
          ghostPhysicsContext.worldZ = ghostZ;
          ghostPhysicsContext.worldYaw = deathGhostYaw;
          ghostPhysicsContext.playerX = camState.x;
          ghostPhysicsContext.playerZ = camState.z;
          ghostPhysicsContext.playerEyeY = camera.position.y;
          ghostPhysicsContext.reducedMotion = prefersReducedMotion;
          paleGhost.animate(elapsed, 1.0, 1, 1.0, 0.9, 1.0, 'pursuing', ghostPhysicsContext);
          paleGhost.group.position.set(ghostX, 0, ghostZ);
          paleGhost.group.rotation.set(0, deathGhostYaw, 0);
          if (hasGlbGhost) {
            paleGhost.bodyPivot.rotation.set(
              0.08 + rushEase * 0.1,
              0,
              prefersReducedMotion ? 0 : Math.sin(t * 46) * 0.04
            );
          } else {
            paleGhost.bodyPivot.rotation.set(0.2 + rushEase * 0.16, 0, Math.sin(t * 44) * 0.06);
            paleGhost.leftArm.rotation.x = -1.42;
            paleGhost.rightArm.rotation.x = -1.5;
            paleGhost.headPivot.rotation.set(
              -0.1 + Math.cos(t * 72) * 0.14,
              Math.sin(t * 64) * 0.2,
              0.5 + Math.sin(t * 90) * 0.2
            );
          }

          scareEyeYOverride = 1.54;
          scareRollOverride = prefersReducedMotion ? 0 : Math.sin(t * 42) * 0.05 * rushEase;
          scareShakeYaw = prefersReducedMotion
            ? 0
            : Math.sin(t * 68) * (0.008 + 0.03 * rushEase);
          scareShakePitch = prefersReducedMotion
            ? 0
            : Math.cos(t * 61) * (0.007 + 0.026 * rushEase);
          scareFovKick = 3.0 + rushEase * 9.5 + (prefersReducedMotion ? 0 : Math.sin(t * 30) * 0.6);
          scarePostBoost = 0.7 + rushEase * 0.3;

          const redStrobe = Math.sin(t * 58) > -0.2 ? 1.0 : 0.32;
          scareLightX = ghostX;
          scareLightY = 1.8;
          scareLightZ = ghostZ;
          scareLightIntensity = (9.5 + 3.2 * rushEase) * redStrobe * (prefersReducedMotion ? 0.15 : 1);

          if (t >= 0.8) {
            deathScareActive = false;
            wasGhostVisibleLastFrame = false;
            paleGhost.group.visible = false;
            paleGhost.setOpacity(0);
            paleGhost.group.position.y = 0;
            paleGhost.bodyPivot.position.y = 0;
            paleGhost.bodyPivot.rotation.set(0, 0, 0);
          }
        } else if (doorFxActive) {
          // ===== 楼层过渡「推开防火门」：黑场 → 微光显门 → 推门透光 → 迈步穿门 → 门合拢 → 手电亮 =====
          // 真实门模式下门扇就是场景里那扇常驻防火门；黑场收拢时相机原地转向楼梯出口，
          // 并把玩家提交到门外走廊（回头可见刚穿过的门）。
          doorFxElapsed += dt;
          const t = doorFxElapsed;

          if (doorFxReduced) {
            // prefers-reduced-motion 简化版：0.6s 短黑场淡入淡出，不推镜头、不摇黄。
            // 门扇不开合，但黑幕最浓时把落点提交到门外，避免减动效下也被瞬移感冒犯。
            fireDoorRig.group.visible = false;
            const fadeIn = Math.min(1, t / 0.1);
            const fadeOut = Math.min(1, Math.max(0, (t - 0.34) / 0.2));
            doorVeilMat.opacity = Math.max(0, Math.min(1, fadeIn - fadeOut));
            doorVeil.visible = true;
            if (!doorFxCommitDone && t >= 0.34) {
              doorFxCommitDone = true;
              commitDoorFxPose();
            }
            if (!doorFxClickPlayed && t >= 0.24) {
              doorFxClickPlayed = true;
              if (isFlashOn) ambientAudio.playFlashlightClick(true);
            }
            if (t >= 0.6) {
              doorFxActive = false;
              doorVeil.visible = false;
              doorVeilMat.opacity = 0;
              document.body.dataset.doorTransitionPhase = 'complete';
              propsRef.current.onDoorTransitionComplete?.();
            }
          } else if (!doorFxUseRealDoor) {
            // 兜底（1F 门厅读档 / 任意位置）：0.9s 黑场 + 身后的门舌声，交代“刚从门里进来”，
            // 不搭门景也不推镜头。
            const veilIn = Math.min(1, t / 0.12);
            const veilOut = Math.min(1, Math.max(0, (t - 0.3) / 0.32));
            doorVeilMat.opacity = Math.max(0, Math.min(1, veilIn - veilOut));
            doorVeil.visible = true;
            fireDoorRig.group.visible = false;
            if (!doorFxHingePlayed && t >= 0.04) {
              doorFxHingePlayed = true;
              ambientAudio.playDoorLatchClunk();
            }
            if (!doorFxClickPlayed && t >= 0.32) {
              doorFxClickPlayed = true;
              if (isFlashOn) ambientAudio.playFlashlightClick(true);
            }
            if (t >= 0.9) {
              doorFxActive = false;
              doorVeil.visible = false;
              doorVeilMat.opacity = 0;
              document.body.dataset.doorTransitionPhase = 'complete';
              propsRef.current.onDoorTransitionComplete?.();
            }
          } else {
            const T_REVEAL_END = 0.5;
            const T_OPEN_START = 0.08;
            const T_OPEN_END = 0.42;
            const T_WALK_END = 1.62;
            const T_VEIL_FULL = 1.9;
            const T_END = 2.3;

            const reveal = Math.max(0, Math.min(1, t / T_REVEAL_END));
            const revealEase = reveal * reveal * (3 - 2 * reveal);
            const openP = Math.max(
              0,
              Math.min(1, (t - T_OPEN_START) / (T_OPEN_END - T_OPEN_START))
            );
            const openEase = 1 - Math.pow(1 - openP, 3);

            // 门扇推开到 ~87°，玩家穿过门框后缓缓回弹、被门框挡停在半掩（随后被黑场吞掉）。
            let doorAngle = openEase * FIRE_DOOR_SWING_RADIANS;
            if (t > T_WALK_END) {
              const closeP = Math.min(1, (t - T_WALK_END) / 0.32);
              doorAngle *= 1 - closeP * closeP;
            }
            // 真实防火门：门扇角度、透光带与安全出口灯都由常驻 rig 呈现。
            stairDoorAmount = doorAngle / FIRE_DOOR_SWING_RADIANS;
            if (stairDoorRig) {
              stairDoorRig.setDoorAngle(doorAngle);
              stairDoorRig.update({ reveal: revealEase, openProgress: openEase, timeSec: t });
            }
            fireDoorRig.group.visible = false;

            // 黑场收拢时相机原地转向楼梯出口（被黑幕完全遮住），玩家不会察觉转场。
            if (t > T_VEIL_FULL) {
              const swTurn = activeFloor.stairwell;
              const p = Math.min(1, (t - T_VEIL_FULL) / 0.26);
              const e = p * p * (3 - 2 * p);
              const deltaYaw = wrapAngleDelta(swTurn.exitYaw - swTurn.faceYaw);
              camState.yaw = swTurn.faceYaw + deltaYaw * e;
              camState.targetYaw = camState.yaw;
            }

            // 第一人称步态：先小幅前压看门 → 推门时再压半步 → 迈步穿过门框后立定
            let fwd: number;
            if (t < T_OPEN_START) {
              const p = Math.max(0, t / T_OPEN_START);
              fwd = 0.14 * p * p * (3 - 2 * p);
            } else if (t < 1.06) {
              const p = Math.min(1, (t - T_OPEN_START) / (1.06 - T_OPEN_START));
              const e = p * p * (3 - 2 * p);
              fwd = THREE.MathUtils.lerp(0.14, doorFxDoorDist * 0.42, e);
            } else if (t < T_WALK_END) {
              const p = Math.min(1, (t - 1.06) / (T_WALK_END - 1.06));
              const e = p * p * (3 - 2 * p);
              fwd = THREE.MathUtils.lerp(doorFxDoorDist * 0.42, doorFxTravelEnd, e);
            } else {
              fwd = doorFxTravelEnd;
            }
            doorFxCamForward = fwd;

            const walkAmt =
              t >= 0.9 && t <= T_WALK_END
                ? Math.min(1, (t - 0.9) / 0.12) * Math.min(1, Math.max(0, (T_WALK_END - t) / 0.1))
                : 0;
            doorFxCamBob =
              prefersReducedMotion || walkAmt <= 0
                ? 0
                : Math.sin(((t - 0.9) * Math.PI) / 0.16) * 0.026 * walkAmt;
            doorFxYawSway = prefersReducedMotion || t < 0.7 ? 0 : Math.sin(t * 7.3) * 0.006;
            doorFxPitchOffset =
              -0.055 * revealEase +
              (prefersReducedMotion || t < 0.7 ? 0 : Math.sin(t * 5.1) * 0.004);
            doorFxFovKick = 3.4 * Math.min(1, Math.max(0, (t - 0.92) / 0.42));

            // 黑幕：开场全黑 → 微光显门 → 穿门期间透亮 → 背后门合拢时收黑 → 手电亮起再退场
            let veil: number;
            if (t < T_REVEAL_END) {
              const p = t / T_REVEAL_END;
              veil = 1 - p * p * (3 - 2 * p);
            } else if (t < T_WALK_END) {
              veil = 0;
            } else if (t < T_VEIL_FULL) {
              const p = Math.min(1, (t - T_WALK_END) / (T_VEIL_FULL - T_WALK_END));
              veil = p * p * (3 - 2 * p);
            } else if (t < 2.12) {
              veil = 1;
            } else {
              const p = Math.min(1, (t - 2.12) / (T_END - 2.12));
              veil = 1 - p * p * (3 - 2 * p);
            }
            doorVeilMat.opacity = veil;
            doorVeil.visible = veil > 0.002;

            // 合成音效时间点与画面同步：门轴吱呀 / 两步落地 / 锁舌合门 / 手电咔哒。
            if (!doorFxHingePlayed && t >= T_OPEN_START) {
              doorFxHingePlayed = true;
              ambientAudio.playFireDoorHinge(0.85);
              document.body.dataset.doorTransitionPhase = 'opening';
            }
            if (!doorFxStep1Played && t >= 1.06) {
              doorFxStep1Played = true;
              ambientAudio.playDoorTransitionStep();
              document.body.dataset.doorTransitionPhase = 'walking';
            }
            if (!doorFxStep2Played && t >= 1.3) {
              doorFxStep2Played = true;
              ambientAudio.playDoorTransitionStep();
            }
            if (!doorFxLatchPlayed && t >= 1.94) {
              doorFxLatchPlayed = true;
              ambientAudio.playDoorLatchClunk();
              document.body.dataset.doorTransitionPhase = 'closing';
            }
            if (!doorFxClickPlayed && t >= 2.08) {
              doorFxClickPlayed = true;
              if (isFlashOn) ambientAudio.playFlashlightClick(true);
            }

            if (t >= T_END) {
              // 收尾提交：相机已在门外 0.92m、朝向楼梯出口；门扇合上、碰撞重新封门。
              commitDoorFxPose();
              doorFxActive = false;
              fireDoorRig.group.visible = false;
              fireDoorRig.setDoorAngle(0);
              stairDoorRig?.setDoorAngle(0);
              doorVeil.visible = false;
              doorVeilMat.opacity = 0;
              document.body.dataset.doorTransitionPhase = 'complete';
              propsRef.current.onDoorTransitionComplete?.();
            }
          }
        } else {
          paleGhost.group.visible = ghostVisible;
          if (ghostVisible) {
            if (ghostStep.justManifested || !wasGhostVisibleLastFrame) {
              paleGhost.glb?.resetPhysics?.(ghostRenderX, ghostRenderZ, ghostRenderYaw);
            }
            paleGhost.group.position.set(ghostRenderX, 0, ghostRenderZ);
            paleGhost.group.rotation.set(0, ghostRenderYaw, 0);
            paleGhost.setOpacity(ghostState.opacity);
            ghostPhysicsContext.worldX = ghostRenderX;
            ghostPhysicsContext.worldZ = ghostRenderZ;
            ghostPhysicsContext.worldYaw = ghostRenderYaw;
            ghostPhysicsContext.playerX = camState.x;
            ghostPhysicsContext.playerZ = camState.z;
            ghostPhysicsContext.playerEyeY = camera.position.y;
            ghostPhysicsContext.reducedMotion = prefersReducedMotion;
            paleGhost.animate(
              elapsed,
              ghostState.peekAmount,
              ghostState.leanSign,
              ghostStep.gazeIntensity,
              ghostStep.beamHitIntensity,
              ghostState.beamSnapPulse,
              ghostAnimMode,
              ghostPhysicsContext
            );
            wasGhostVisibleLastFrame = true;
          } else if (wasGhostVisibleLastFrame) {
            paleGhost.glb?.resetPhysics?.(ghostRenderX, ghostRenderZ, ghostRenderYaw);
            wasGhostVisibleLastFrame = false;
          }
        }

        if (ghostStep.justLitSnap) ghostSnapCount += 1;

        if (
          ghostStep.justManifested ||
          ghostStep.justFlickerStepped ||
          ghostStep.justLitSnap ||
          ghostSignals.justCaughtPlayer ||
          ghostSignals.justBreachedWardrobe ||
          now - lastGhostTelemetryPush >= 120
        ) {
          lastGhostTelemetryPush = now;
          document.body.dataset.ghostMode = ghostMode;
          document.body.dataset.ghostGaze = ghostStep.gazeIntensity.toFixed(2);
          document.body.dataset.ghostSnapCount = String(ghostSnapCount);
          reportGhostTelemetry?.({
            mode: ghostMode,
            gazeIntensity: ghostStep.gazeIntensity,
            beamHitIntensity: ghostStep.beamHitIntensity,
            distance: ghostStep.distanceToPlayer,
            isStationary,
            encounterCount: ghostState.encounterCount,
            justManifested: ghostStep.justManifested,
            justFlickerStepped: ghostStep.justFlickerStepped,
            justLitSnap: ghostStep.justLitSnap,
            justCaughtPlayer: ghostSignals.justCaughtPlayer,
            justBreachedWardrobe: ghostSignals.justBreachedWardrobe,
          });
        }

        if (now - lastTelemetryPush > 180) {
          lastTelemetryPush = now;
          document.body.dataset.playerX = camState.x.toFixed(2);
          document.body.dataset.playerZ = camState.z.toFixed(2);
          document.body.dataset.playerYaw = camState.yaw.toFixed(2);
        }

        // 5. Camera Pose + Walk Bob + Wardrobe Stalk Breath Restraint + Impact Shake
        const stalkCam = computeWardrobeStalkCameraRig(
          elapsed,
          hidingWardrobe ? wardrobeStalkWeight : 0,
          prefersReducedMotion
        );
        // Step physical vibration on wall-mounted fake wooden doors ([E] locked rattle / [R] knock reactions)
        const incomingFakeImpulse = propsRef.current.fakeDoorImpulse;
        if (incomingFakeImpulse && incomingFakeImpulse.seq !== lastFakeDoorImpulseSeq) {
          lastFakeDoorImpulseSeq = incomingFakeImpulse.seq;
          if (activeFakeDoorImpulse) {
            const prevRig = fakeDoorRigs.get(activeFakeDoorImpulse.unitSuffix);
            if (prevRig) {
              prevRig.leafPivot.rotation.y = prevRig.baseLeafRotY;
              prevRig.leafPivot.position.z = prevRig.baseLeafZ;
            }
          }
          const durationSec =
            incomingFakeImpulse.kind === 'knock_back'
              ? 1.22
              : incomingFakeImpulse.kind === 'door_thud'
                ? 0.62
                : incomingFakeImpulse.kind === 'scratch'
                  ? 1.24
                  : 0.28;
          activeFakeDoorImpulse = {
            unitSuffix: incomingFakeImpulse.unitSuffix,
            kind: incomingFakeImpulse.kind,
            elapsedSec: 0,
            durationSec,
            cameraShake: incomingFakeImpulse.cameraShake ?? 0,
          };
        }

        let fakeDoorCamShakeAmp = 0;
        if (activeFakeDoorImpulse) {
          activeFakeDoorImpulse.elapsedSec += dt;
          const t = activeFakeDoorImpulse.elapsedSec;
          const rig = fakeDoorRigs.get(activeFakeDoorImpulse.unitSuffix);
          if (t >= activeFakeDoorImpulse.durationSec) {
            if (rig) {
              rig.leafPivot.rotation.y = rig.baseLeafRotY;
              rig.leafPivot.position.z = rig.baseLeafZ;
            }
            activeFakeDoorImpulse = null;
          } else {
            let rotOff = 0;
            let zOff = 0;
            if (activeFakeDoorImpulse.kind === 'rattle') {
              const env = Math.max(0, 1 - t / 0.28);
              rotOff = Math.sin(t * 54) * 0.012 * env;
              zOff = Math.sin(t * 62) * 0.005 * env;
            } else if (activeFakeDoorImpulse.kind === 'knock_back') {
              const beats = [0, 0.42, 0.86];
              for (let b = 0; b < beats.length; b++) {
                const dtBeat = t - beats[b];
                if (dtBeat >= 0 && dtBeat < 0.2) {
                  const env = Math.exp(-dtBeat * 18);
                  rotOff += Math.sin(dtBeat * 46) * 0.015 * env;
                  zOff += Math.sin(dtBeat * 34) * 0.009 * env;
                }
              }
            } else if (activeFakeDoorImpulse.kind === 'door_thud') {
              const dtHit = t - 0.24;
              if (dtHit >= 0 && dtHit < 0.36) {
                const env = Math.exp(-dtHit * 11);
                rotOff = Math.sin(dtHit * 58) * 0.032 * env;
                zOff = Math.sin(dtHit * 44) * 0.016 * env;
                if (!prefersReducedMotion && activeFakeDoorImpulse.cameraShake > 0) {
                  fakeDoorCamShakeAmp = activeFakeDoorImpulse.cameraShake * env;
                }
              }
            } else if (activeFakeDoorImpulse.kind === 'scratch') {
              const scrapes = [0, 0.44, 0.88];
              for (let s = 0; s < scrapes.length; s++) {
                const dtScrape = t - scrapes[s];
                if (dtScrape >= 0 && dtScrape < 0.28) {
                  const env = Math.sin((dtScrape / 0.28) * Math.PI);
                  rotOff += Math.sin(dtScrape * 78) * 0.004 * env;
                  zOff += Math.sin(dtScrape * 92) * 0.002 * env;
                }
              }
            }
            if (rig) {
              rig.leafPivot.rotation.y = rig.baseLeafRotY + rotOff;
              rig.leafPivot.position.z = rig.baseLeafZ + zOff;
            }
          }
        }

        const gazeShake = prefersReducedMotion ? 0 : ghostStep.gazeIntensity * 0.012;
        const shakeAmp = prefersReducedMotion ? 0 : triggerTrauma * triggerTrauma;
        const shakeYaw =
          shakeAmp * Math.sin(elapsed * 54) * 0.065 +
          Math.sin(elapsed * 47) * gazeShake +
          Math.sin(elapsed * 63) * fakeDoorCamShakeAmp * 0.038 +
          hitShake.yaw;
        const shakePitch =
          shakeAmp * Math.cos(elapsed * 61) * 0.048 +
          Math.cos(elapsed * 53) * gazeShake +
          Math.cos(elapsed * 57) * fakeDoorCamShakeAmp * 0.028 +
          stalkCam.pitchOffset +
          hitShake.pitch;
        const shakeRoll =
          shakeAmp * Math.sin(elapsed * 43) * 0.055 +
          Math.sin(elapsed * 49) * fakeDoorCamShakeAmp * 0.032 +
          stalkCam.rollOffset +
          hitShake.roll;
        const bobY = prefersReducedMotion || hidingWardrobe || isPrologueJumpScare || isDeathScare || doorFxActive ? 0 : Math.sin(camState.walkPhase) * 0.024;
        const eyeY =
          scareEyeYOverride !== null
            ? scareEyeYOverride
            : hidingWardrobe
              ? 1.48 + stalkCam.eyeYOffset
              : 1.56 + (doorFxActive ? doorFxCamBob : bobY);

        const doorCamActive = doorFxActive && !doorFxReduced;
        const effYaw =
          isPrologueJumpScare || isDeathScare
            ? camState.yaw + scareShakeYaw
            : doorCamActive
              ? camState.yaw + doorFxYawSway
              : camState.yaw + shakeYaw;
        const rawEffPitch = isPrologueJumpScare || isDeathScare
          ? camState.pitch + scareShakePitch
          : doorCamActive
            ? camState.pitch + doorFxPitchOffset
            : camState.pitch + shakePitch;
        // Clamp effective pitch strictly inside ±89.25° so shake at ±89° never crosses ±90° and flips camera.
        const effPitch = Math.max(-1.558, Math.min(1.558, rawEffPitch));
        const cosPitch = Math.cos(effPitch);
        const dirX = -Math.sin(effYaw) * cosPitch;
        const dirY = Math.sin(effPitch);
        const dirZ = -Math.cos(effYaw) * cosPitch;

        // 推门演出期间镜头沿门轴方向平移（黑幕期间也保持对准门景），其余时间钉在玩家身上。
        // 演出期间相机沿缓存的门轴方向前进（黑幕里 yaw 会原地转向出口，不能再用 yaw 反推）。
        const camPoseX = camState.x + (doorCamActive ? doorFxMoveDirX * doorFxCamForward : 0);
        const camPoseZ = camState.z + (doorCamActive ? doorFxMoveDirZ * doorFxCamForward : 0);
        camera.position.set(camPoseX, eyeY, camPoseZ);
        _targetLook.set(camPoseX + dirX * 5.0, eyeY + dirY * 5.0, camPoseZ + dirZ * 5.0);
        camera.lookAt(_targetLook);
        camera.rotation.z += isPrologueJumpScare || isDeathScare
          ? scareRollOverride
          : doorCamActive
            ? 0
            : shakeRoll;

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
        const desiredFov = propsRef.current.gameSettings.fov;
        const targetFov =
          (hidingWardrobe ? Math.min(54, desiredFov) : desiredFov) +
          dreadFovNarrow +
          stalkCam.fovOffset +
          hitShake.fovKick +
          scareFovKick +
          (doorCamActive ? doorFxFovKick : 0) +
          (triggerState && !prefersReducedMotion ? triggerIntensity * triggerState.event.fovKick : 0);
        const desiredNear = hidingWardrobe ? 0.04 : 0.08;
        let projDirty = false;
        if (Math.abs(camera.near - desiredNear) > 0.001) {
          camera.near = desiredNear;
          projDirty = true;
        }
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
          projDirty = true;
        }
        if (projDirty) {
          camera.updateProjectionMatrix();
        }

        if (scene.fog instanceof THREE.FogExp2) {
          const themeFogScale = computeThemeFogScale(activeTheme, rainIntensitySmooth);
          const targetFogDensity =
            computeDynamicVoidFogDensity(fogConfig, 0, hbTension, beatPulse) * themeFogScale * 0.92;
          scene.fog.density = THREE.MathUtils.lerp(scene.fog.density, targetFogDensity, 1 - Math.exp(-6 * dt));
        }

        // 6. Handheld 1999 Flashlight + Volumetric Beam + Dust
        // 推门演出期间强制熄灯（尾段"咔哒"亮起靠演出结束后自然回温），避免光圈提前照亮门景。
        const flashEffectivelyOn = isFlashOn && !doorFxActive;
        const flashOutput = computeFlashlightOutput(chargePercent, flashEffectivelyOn, elapsed);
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

        const swayRight = (flashKin.originOffsetRight - 0.13) * 0.65;
        const swayUp = (flashKin.originOffsetUp + 0.08) * 0.65;
        const offRelaxDrop = flashEffectivelyOn ? 0 : -0.016;
        _flashDirScratch.set(flashKin.dirX, flashKin.dirY, flashKin.dirZ).normalize();
        _flashTarget.copy(camera.position).addScaledVector(_flashDirScratch, 6.5);

        const justTurnedFlashlightOn = flashEffectivelyOn && !prevFlashEffectivelyOn;
        prevFlashEffectivelyOn = flashEffectivelyOn;

        if (chenMoFpArms) {
          handheldFlashlight.group.visible = false;
          const fpVisible = computeFpArmsVisibility({
            hidingWardrobe: Boolean(hidingWardrobe),
            doorFxActive,
            isPrologueJumpScare,
            isDeathScare,
          });
          chenMoFpArms.group.visible = fpVisible;
          const fpStep = stepFpArmsActionQueue(fpArmsQueueState, {
            incomingEvent: propsRef.current.fpActionEvent ?? null,
            justTurnedFlashlightOn,
            oneShotFinished: chenMoFpArms.consumeOneShotFinished(),
          });
          fpArmsQueueState = fpStep.state;
          if (fpStep.triggerAction) {
            chenMoFpArms.playOneShot(fpStep.triggerAction);
          }
          chenMoFpArms.setLocomotion(
            resolveFpLocomotionClip({
              isStationary,
              isSprinting: isSprintingNow && !isStationary,
            })
          );
          const fpOffset = computeFpArmsCameraOffset({
            swayRight,
            swayUp,
            flashEffectivelyOn,
            reducedMotion: prefersReducedMotion,
          });
          chenMoFpArms.group.position.set(fpOffset.x, fpOffset.y, fpOffset.z);
          chenMoFpArms.update(dt, lastLitIntensityMult, _flashColorScratch, flashEffectivelyOn);
          chenMoFpArms.group.updateMatrixWorld(true);
          chenMoFpArms.lensAnchor.getWorldPosition(_lensWorldPos);
          _beamDirScratch.subVectors(_flashTarget, _lensWorldPos).normalize();
          flashlight.position.copy(_lensWorldPos).addScaledVector(_beamDirScratch, -0.035);
          flashlight.target.position.copy(_flashTarget);
          flashlightSpill.position.copy(_lensWorldPos);
          flashlightSpill.target.position.copy(_flashTarget);
        } else {
          handheldFlashlight.group.visible = !hidingWardrobe;
          handheldFlashlight.group.position
            .copy(camera.position)
            .addScaledVector(_camRight, 0.195 + swayRight)
            .addScaledVector(_camUp, -0.092 + swayUp + offRelaxDrop)
            .addScaledVector(_camForward, 0.258);
          handheldFlashlight.group.up.copy(_camUp);
          handheldFlashlight.group.lookAt(_flashTarget);
          handheldFlashlight.group.updateMatrixWorld(true);

          handheldFlashlight.lensAnchor.getWorldPosition(_lensWorldPos);
          _beamDirScratch.subVectors(_flashTarget, _lensWorldPos).normalize();
          flashlight.position.copy(_lensWorldPos).addScaledVector(_beamDirScratch, -0.035);
          flashlight.target.position.copy(_flashTarget);
          flashlightSpill.position.copy(_lensWorldPos);
          flashlightSpill.target.position.copy(_flashTarget);
        }

        if (chenMoFpLegs) {
          const legsVisible = computeFpLegsVisibility({
            hidingWardrobe: Boolean(hidingWardrobe),
            doorFxActive,
            isPrologueJumpScare,
            isDeathScare,
          });
          chenMoFpLegs.group.visible = legsVisible;

          const legStep = stepFpLegsKinematics(fpLegsState, {
            cameraYaw: camState.yaw,
            vx: playerVx,
            vz: playerVz,
            isStationary,
            isSprinting: isSprintingNow && !isStationary,
            stompTimestamp: stompTs,
            dt,
            reducedMotion: prefersReducedMotion,
          });
          fpLegsState = legStep.state;

          const safeBody = resolveCircleWallCollision(
            camState.x,
            camState.z,
            legStep.backOffsetX,
            legStep.backOffsetZ,
            0.22,
            liveColliders
          );
          chenMoFpLegs.group.position.set(safeBody.x, 0, safeBody.z);
          chenMoFpLegs.group.rotation.y = legStep.bodyYaw + Math.PI;

          if (legStep.triggerStomp) {
            chenMoFpLegs.playStomp();
          }
          chenMoFpLegs.setLocomotion(legStep.locomotionClip, legStep.locomotionTimeScale);
          chenMoFpLegs.update(dt);

          const nextVisAttr = legsVisible ? '1' : '0';
          if (nextVisAttr !== lastFpLegsVisibleAttr) {
            lastFpLegsVisibleAttr = nextVisAttr;
            document.body.dataset.fpLegsVisible = nextVisAttr;
          }
          const nextClipAttr = chenMoFpLegs.getActiveClip();
          if (nextClipAttr !== lastFpLegsClipAttr) {
            lastFpLegsClipAttr = nextClipAttr;
            document.body.dataset.fpLegsClip = nextClipAttr;
          }
        }

        const ghostBlinkDim = ghostBlinkFlickerTimer > 0 ? 0.18 : 1;
        const ghostFlashFlicker =
          ghostStep.justFlickerStepped || (ghostStep.gazeIntensity > 0.65 && Math.sin(elapsed * 41) > 0.88)
            ? 0.62
            : 1;
        const flashFlicker =
          ((triggerId === 'opera_whisper_flicker' || triggerId === 'door_404_hands') && triggerStrobe > 0.35
            ? 0.36
            : 1) *
          ghostFlashFlicker *
          ghostBlinkDim;

        // Smooth incandescent afterglow: the filament cools over ~360ms while retaining the beam
        // shape it had at the moment of switching off. Previously this multiplied the live (already
        // zeroed) battery output, so the light snapped to pure black on the first off-frame and the
        // slow dark-adaptation lift read as a jarring "black flash then brighten back" artifact.
        const flashTrans = computeFlashlightTransition({
          effectiveOn: flashOutput.effectiveOn,
          warmupFactor: flashKin.warmupFactor,
          liveIntensityMultiplier: flashOutput.intensityMultiplier,
          liveRangeMultiplier: flashOutput.rangeMultiplier,
          liveWarmthShift: flashOutput.warmthShift,
          lastLitIntensityMultiplier: lastLitIntensityMult,
          lastLitRangeMultiplier: lastLitRangeMult,
          lastLitWarmthShift: lastLitWarmthShift,
          flickerScale: flashFlicker,
        });
        lastLitIntensityMult = flashTrans.nextLastLitIntensity;
        lastLitRangeMult = flashTrans.nextLastLitRange;
        lastLitWarmthShift = flashTrans.nextLastLitWarmth;

        const warmIntensityScale = flashTrans.beamIntensityScale;
        const beamRangeMultiplier = flashTrans.beamRangeScale;
        const beamConeMultiplier = flashOutput.effectiveOn ? flashOutput.coneMultiplier : lastLitConeMult;
        if (flashOutput.effectiveOn) lastLitConeMult = flashOutput.coneMultiplier;

        flashlight.intensity = warmIntensityScale > 0.002 ? 25.0 * warmIntensityScale : 0;
        flashlightSpill.intensity = warmIntensityScale > 0.002 ? 2.2 * warmIntensityScale : 0;
        _flashColorScratch.copy(_flashNormalColor).lerp(_flashDyingColor, flashTrans.warmthShift);
        flashlight.color.copy(_flashColorScratch);
        flashlightSpill.color.copy(_flashColorScratch);
        if (chenMoFpArms) {
          chenMoFpArms.update(0, warmIntensityScale, _flashColorScratch, flashEffectivelyOn);
        } else {
          handheldFlashlight.updateState(warmIntensityScale, _flashColorScratch, flashEffectivelyOn, dt);
        }

        const activeRange = warmIntensityScale > 0.002 ? 23.0 * beamRangeMultiplier : 0.1;
        flashlight.distance = activeRange;
        flashlightSpill.distance = warmIntensityScale > 0.002 ? 7.5 * beamRangeMultiplier : 0.1;
        const primaryAngle = 0.68 * (prefersReducedMotion ? 1 : beamConeMultiplier);
        flashlight.angle = primaryAngle;
        flashlight.penumbra = 0.46 + (prefersReducedMotion ? 0 : flashOutput.flickerDip * 0.24);

        // While the flashlight is fully off, skip re-rendering its 1024² shadow map every frame:
        // the dark scene is only lit by ceiling lamps, which cast no shadows. CRITICAL: never
        // flip `flashlight.castShadow` here — that changes the program cache key for every
        // shadow-casting material and forces a synchronous whole-floor recompile (the 0.5–2s
        // freeze on first torch-off / wardrobe auto-extinguish). Freeze the shadow map instead.
        const wantsFlashShadow = !isSoftwareGl && flashlight.intensity > 0.002;
        if (wantsFlashShadow !== flashShadowActive) {
          flashShadowActive = wantsFlashShadow;
          renderer.shadowMap.autoUpdate = wantsFlashShadow;
          if (wantsFlashShadow) renderer.shadowMap.needsUpdate = true;
        }

        const coneScaleXY = prefersReducedMotion ? 1 : 0.92 + beamConeMultiplier * 0.08;
        volBeamMesh.position.copy(_lensWorldPos);
        volBeamMesh.lookAt(_flashTarget);
        volBeamMesh.scale.set(coneScaleXY, coneScaleXY, beamRangeMultiplier);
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
        volCoreMesh.scale.set(coneScaleXY, coneScaleXY, beamRangeMultiplier);
        volCoreMat.uniforms.uTime.value = elapsed * 1.15;
        volCoreMat.uniforms.uColor.value.copy(_flashColorScratch);
        volCoreMat.uniforms.uCeilingY.value = activeFloor.openSky ? 99 : FLOOR_HEIGHT;
        volCoreMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
          volCoreMat.uniforms.uOpacity.value,
          hidingWardrobe ? 0 : Math.min(0.17, 0.125 * warmIntensityScale),
          14,
          dt
        );
        volCoreMesh.visible =
          volCoreEnabled && volCoreMat.uniforms.uOpacity.value > 0.003;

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

        // Post-process params (reuses existing ANALOG_HORROR_FILM_SHADER uniforms — zero new variants)
        const lowBatWarn = computeLowBatteryWarningState(chargePercent, isFlashOn, elapsed);
        const postParams = computeHorrorPostParams({
          heartbeatTension: hbTension,
          ghostGazeIntensity: Math.max(
            ghostStep.gazeIntensity,
            stalkCam.postTensionLift,
            pursuitRed ? pursuitRed.postDreadBoost : 0,
            scarePostBoost
          ),
          beamHitIntensity: Math.max(ghostStep.beamHitIntensity, scarePostBoost * 0.85),
          triggerIntensity: Math.max(triggerIntensity, hitShake.postSurge, scarePostBoost),
          lowBatterySeverity: lowBatWarn.severity,
          cardiacOverloadRatio: overloadRatio,
        });
        if (bloomPass) {
          // bloomScale is the quality preset's share of full optical bloom strength
          bloomPass.strength = THREE.MathUtils.damp(
            bloomPass.strength,
            postParams.bloomStrength * Math.max(0.0001, bloomScale),
            8,
            dt
          );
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

          // Darkness-hallucination color grade is applied inside this shader pass instead of
          // a full-screen CSS `filter` on the WebGL canvas. The CSS filter forced Chromium to
          // rebuild a full-screen compositing layer on first use (the 0.5–2s stall when the
          // torch was switched off / the first hallucination fired).
          const hallucGrade = propsRef.current.hallucinationGrade;
          filmPass.uniforms.uHallucMix.value = THREE.MathUtils.damp(
            filmPass.uniforms.uHallucMix.value,
            hallucGrade ? 1 : 0,
            11,
            dt
          );
          if (hallucGrade) {
            const g = hallucGrade;
            filmPass.uniforms.uHallucHue.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucHue.value,
              g.hue,
              12,
              dt
            );
            filmPass.uniforms.uHallucSat.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucSat.value,
              g.saturation,
              12,
              dt
            );
            filmPass.uniforms.uHallucContrast.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucContrast.value,
              g.contrast,
              12,
              dt
            );
            filmPass.uniforms.uHallucBright.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucBright.value,
              g.brightness,
              12,
              dt
            );
            filmPass.uniforms.uHallucInvert.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucInvert.value,
              g.invert,
              12,
              dt
            );
            filmPass.uniforms.uHallucTintAmount.value = THREE.MathUtils.damp(
              filmPass.uniforms.uHallucTintAmount.value,
              g.tintAmount,
              12,
              dt
            );
            filmPass.uniforms.uHallucTint.value.setRGB(g.tint[0], g.tint[1], g.tint[2]);
          }
        }

        // 7. Animate Interactive Doors, Wardrobes, Keys, Circuit Breaker & Meters
        for (let i = 0; i < doorRigs.length; i++) {
          const dr = doorRigs[i];
          dr.leafPivot.rotation.y = dr.currentAngle;
          if (dr.padlockGroup) {
            dr.padlockGroup.visible = !unlockedDoorSet.has(dr.spec.id);
          }
        }

        for (let i = 0; i < wardrobeRigs.length; i++) {
          const wr = wardrobeRigs[i];
          const isInside = activeHideId === wr.spec.id;
          const isBreachedHere = breachedWardrobeId === wr.spec.id && hitShake.doorBurstOpen > 0.01;
          // Gently crack the real 3D wardrobe leaves (~0.155 rad peek slit) when hiding,
          // tighten slightly with tremble during wardrobe_stalk (~0.11 rad), or rip open on breach.
          let targetOpen = isInside ? 0.155 : 0;
          let dampSpeed = 10;
          if (isBreachedHere) {
            targetOpen = 0.155 + hitShake.doorBurstOpen * 1.05;
            dampSpeed = 20;
          } else if (isInside && wardrobeStalkWeight > 0.05) {
            const rattle = prefersReducedMotion
              ? 0
              : Math.sin(elapsed * 18) * 0.0035 * wardrobeStalkWeight;
            targetOpen = 0.11 + rattle;
          }
          wr.openAmount = THREE.MathUtils.damp(wr.openAmount, targetOpen, dampSpeed, dt);
          wr.leftLeaf.rotation.y = -wr.openAmount;
          wr.rightLeaf.rotation.y = wr.openAmount;
        }

        for (let bi = 0; bi < breakerRigs.length; bi++) {
          const br = breakerRigs[bi];
          const pulled = propsRef.current.pulledBreakerIdSet.has(br.id);
          const targetLever = pulled ? -0.78 : 0.85;
          br.leverAngle = THREE.MathUtils.damp(br.leverAngle, targetLever, 11, dt);
          br.leverPivot.rotation.x = br.leverAngle;
          br.statusLightMat.color.setHex(pulled ? 0x45e88a : 0xff3b2f);
          br.statusLightMat.emissive.setHex(pulled ? 0x2fd67b : 0xff281b);
        }

        for (let i = 0; i < keyRigs.length; i++) {
          const kr = keyRigs[i];
          const collected = collectedKeySet.has(kr.spec.id);
          kr.group.visible = !collected;
          if (!collected) {
            kr.keyGroup.rotation.y = elapsed * 1.15 + i;
            kr.keyGroup.position.y = 0.66 + Math.sin(elapsed * 2.8 + i) * 0.025;
            (kr.glowRing.material as THREE.MeshBasicMaterial).opacity =
              0.045 + Math.sin(elapsed * 2.8 + i) * 0.02;
          }
        }

        // Batteries visibility & proximity
        // Collected set now spans static + respawned batteries.
        // Sync pass: materialize/dispose rigs for dynamically respawned batteries.
        if (propsRef.current.respawnedDirty) {
          propsRef.current.respawnedDirty = false;
          const liveIds = new Set(
            (propsRef.current.batteryPickupsOverride ?? activeFloor.batteries).map((p) => p.id)
          );
          // Remove rigs whose spec no longer exists in the live list (floor swap leftovers)
          for (let b = batteryPickups.length - 1; b >= 0; b--) {
            if (!liveIds.has(batteryPickups[b].spec.id)) {
              floorRootGroup.remove(batteryPickups[b].rig.group);
              disposeObjectTree(batteryPickups[b].rig.group);
              batteryPickups.splice(b, 1);
            }
          }
          // Add rigs for newly respawned batteries that don't have one yet
          const haveIds = new Set(batteryPickups.map((bp) => bp.spec.id));
          const respawnedIds = propsRef.current.respawnedPickupIdSet;
          for (const p of propsRef.current.batteryPickupsOverride ?? []) {
            if (haveIds.has(p.id) || !respawnedIds.has(p.id)) continue;
            const rig = createBatteryPickupGroup(textures, p.id);
            rig.group.position.set(p.x, 0, p.z);
            floorRootGroup.add(rig.group);
            batteryPickups.push({ spec: p, rig, hoverScale: 1 });
          }
        }
        const respawnCollected = propsRef.current.respawnedCollectedSet;
        for (let b = 0; b < batteryPickups.length; b++) {
          const item = batteryPickups[b];
          const isRespawned = propsRef.current.respawnedPickupIdSet.has(item.spec.id);
          const isCollected = isRespawned
            ? respawnCollected.has(item.spec.id)
            : collectedSet.has(item.spec.id);
          item.rig.group.visible = !isCollected;
          item.rig.hitboxMesh.visible = false;
          if (!isCollected) {
            const isHighlighted = lastReportedPickupId === item.spec.id;
            item.hoverScale = THREE.MathUtils.damp(item.hoverScale, isHighlighted ? 1.24 : 1.0, 10, dt);
            item.rig.glintRing.scale.setScalar(item.hoverScale);
            item.rig.glintMat.opacity = isHighlighted
              ? 0.18 + Math.sin(elapsed * 4.2 + b) * 0.04
              : 0.04 + Math.sin(elapsed * 2.4 + b * 1.4) * 0.02;
            item.rig.brassMat.emissiveIntensity = isHighlighted ? 1.35 : 0.35;
          }
        }

        // Crosshair-center exact 3D raycast interaction detection for all interactive objects.
        // The center crosshair ray must directly hit the physical 3D object box (zero slack on large props,
        // 4cm micro-tolerance only on tiny keys/batteries/notes) with 3D wall/door occlusion.
        const liveCollectedForBatteries = (id: string): boolean =>
          propsRef.current.respawnedPickupIdSet.has(id)
            ? propsRef.current.respawnedCollectedSet.has(id)
            : collectedSet.has(id);
        const floorNote = getStoryNoteForFloor(activeFloor.floorNumber);
        const notePos = activeFloor.storyNotePos;
        const noteAvailable = Boolean(floorNote && notePos && !collectedNoteSet.has(floorNote.id));
        storyNoteRig.group.visible = noteAvailable;

        const focusView = {
          x: camState.x,
          y: eyeY,
          z: camState.z,
          yaw: effYaw,
          pitch: effPitch,
        };
        focusTargetsScratch.length = 0;
        const focusTargets = focusTargetsScratch;
        if (!hidingWardrobe) {
          const batRadiusLimit = BATTERY_CONFIG.pickupRadius + 0.1;
          const batRadiusLimitSq = batRadiusLimit * batRadiusLimit;
          for (let b = 0; b < batteryPickups.length; b++) {
            const item = batteryPickups[b];
            const p = item.spec;
            if (liveCollectedForBatteries(p.id)) continue;
            const dx = p.x - camState.x;
            const dz = p.z - camState.z;
            if (dx * dx + dz * dz > batRadiusLimitSq) continue;
            if (item.cachedBounds === undefined) {
              item.cachedBounds = measureVisibleInteractionBox(item.rig.group, item.rig.hitboxMesh);
            }
            const bounds = item.cachedBounds;
            if (!bounds) continue;
            focusTargets.push({
              id: p.id,
              kind: 'pickup',
              x: (bounds.minX + bounds.maxX) * 0.5,
              y: (bounds.minY + bounds.maxY) * 0.5,
              z: (bounds.minZ + bounds.maxZ) * 0.5,
              distanceX: p.x,
              distanceZ: p.z,
              maxDistance: BATTERY_CONFIG.pickupRadius,
              bounds,
            });
          }
          const meterRadiusLimit = METER_INTERACT_RADIUS + 0.1;
          const meterRadiusLimitSq = meterRadiusLimit * meterRadiusLimit;
          for (let m = 0; m < meterRigs.length; m++) {
            const entry = meterRigs[m];
            const meter = entry.spec;
            const dx = meter.interactX - camState.x;
            const dz = meter.interactZ - camState.z;
            if (dx * dx + dz * dz > meterRadiusLimitSq) {
              continue;
            }
            if (
              entry.cachedBounds === undefined ||
              entry.mirrored !== entry.cachedMirrored ||
              Math.abs(entry.doorAngle - (entry.cachedDoorAngle ?? Number.NaN)) > 0.002
            ) {
              entry.cachedBounds = measureVisibleInteractionBox(entry.rig.group, entry.rig.sparkGroup);
              entry.cachedDoorAngle = entry.doorAngle;
              entry.cachedMirrored = entry.mirrored;
            }
            const bounds = entry.cachedBounds;
            if (!bounds) continue;
            focusTargets.push({
              id: meter.id,
              kind: 'meter',
              x: (bounds.minX + bounds.maxX) * 0.5,
              y: (bounds.minY + bounds.maxY) * 0.5,
              z: (bounds.minZ + bounds.maxZ) * 0.5,
              distanceX: meter.interactX,
              distanceZ: meter.interactZ,
              maxDistance: METER_INTERACT_RADIUS,
              bounds,
            });
          }
          for (let d = 0; d < activeFloor.doors.length; d++) {
            const door = activeFloor.doors[d];
            const dx = door.x - camState.x;
            const dz = door.z - camState.z;
            if (dx * dx + dz * dz > 5.29) continue; // 2.3 * 2.3
            const angle = liveDoorAngles[door.id] ?? 0;
            const seg = doorLeafSpanWorld(compiledDoorGeometry(door), angle);
            focusTargets.push({
              id: door.id,
              kind: 'door',
              x: (seg.x1 + seg.x2) * 0.5,
              y: 1.18,
              z: (seg.z1 + seg.z2) * 0.5,
              distanceX: door.x,
              distanceZ: door.z,
              maxDistance: 2.05,
              orientedBounds: buildOrientedDoorBoxFromSegment(
                seg.x1,
                seg.z1,
                seg.x2,
                seg.z2,
                0,
                2.34,
                0.09
              ),
            });
          }
          for (let k = 0; k < keyRigs.length; k++) {
            const rig = keyRigs[k];
            const key = rig.spec;
            if (collectedKeySet.has(key.id)) continue;
            const dx = key.x - camState.x;
            const dz = key.z - camState.z;
            if (dx * dx + dz * dz > 4.2025) continue; // 2.05 * 2.05
            const bounds = measureVisibleInteractionBox(rig.group);
            if (!bounds) continue;
            focusTargets.push({
              id: key.id,
              kind: 'key',
              x: (bounds.minX + bounds.maxX) * 0.5,
              y: (bounds.minY + bounds.maxY) * 0.5,
              z: (bounds.minZ + bounds.maxZ) * 0.5,
              distanceX: key.x,
              distanceZ: key.z,
              maxDistance: 1.95,
              bounds,
            });
          }
          for (let bi = 0; bi < breakerRigs.length; bi++) {
            const rig = breakerRigs[bi];
            if (propsRef.current.pulledBreakerIdSet.has(rig.id)) continue;
            const br = activeFloor.breakers[bi];
            if (!br) continue;
            const dx = br.interactX - camState.x;
            const dz = br.interactZ - camState.z;
            if (dx * dx + dz * dz > 4.6225) continue; // 2.15 * 2.15
            if (
              rig.cachedBounds === undefined ||
              Math.abs(rig.leverAngle - (rig.cachedLeverAngle ?? Number.NaN)) > 0.002
            ) {
              rig.cachedBounds = measureVisibleInteractionBox(rig.group);
              rig.cachedLeverAngle = rig.leverAngle;
            }
            const bounds = rig.cachedBounds;
            if (!bounds) continue;
            focusTargets.push({
              id: br.id,
              kind: 'breaker',
              x: (bounds.minX + bounds.maxX) * 0.5,
              y: (bounds.minY + bounds.maxY) * 0.5,
              z: (bounds.minZ + bounds.maxZ) * 0.5,
              distanceX: br.interactX,
              distanceZ: br.interactZ,
              maxDistance: 2.05,
              bounds,
            });
          }
          for (let w = 0; w < wardrobeRigs.length; w++) {
            const rig = wardrobeRigs[w];
            const wardrobe = rig.spec;
            const dx = wardrobe.interactX - camState.x;
            const dz = wardrobe.interactZ - camState.z;
            if (dx * dx + dz * dz > 4.2025) { // 2.05 * 2.05
              continue;
            }
            if (
              rig.cachedBounds === undefined ||
              Math.abs(rig.openAmount - (rig.cachedOpenAmount ?? Number.NaN)) > 0.002
            ) {
              rig.cachedBounds = measureVisibleInteractionBox(rig.group);
              rig.cachedOpenAmount = rig.openAmount;
            }
            const bounds = rig.cachedBounds;
            if (!bounds) continue;
            focusTargets.push({
              id: wardrobe.id,
              kind: 'wardrobe',
              x: (bounds.minX + bounds.maxX) * 0.5,
              y: (bounds.minY + bounds.maxY) * 0.5,
              z: (bounds.minZ + bounds.maxZ) * 0.5,
              distanceX: wardrobe.interactX,
              distanceZ: wardrobe.interactZ,
              maxDistance: 1.95,
              bounds,
            });
          }
          if (noteAvailable && floorNote && notePos) {
            const dx = notePos.x - camState.x;
            const dz = notePos.z - camState.z;
            if (dx * dx + dz * dz <= 5.0625) { // 2.25 * 2.25
              if (storyNoteCachedFloor !== activeFloor || storyNoteCachedBounds === null) {
                storyNoteCachedBounds = measureVisibleInteractionBox(storyNoteRig.group);
                storyNoteCachedFloor = activeFloor;
              }
              const bounds = storyNoteCachedBounds;
              if (bounds) {
                focusTargets.push({
                  id: floorNote.id,
                  kind: 'note',
                  x: (bounds.minX + bounds.maxX) * 0.5,
                  y: (bounds.minY + bounds.maxY) * 0.5,
                  z: (bounds.minZ + bounds.maxZ) * 0.5,
                  distanceX: notePos.x,
                  distanceZ: notePos.z,
                  maxDistance: 2.15,
                  bounds,
                });
              }
            }
          }
        }

        const sightBlockers = getInteractionSightBlockers();
        let focusedTarget: InteractionFocusTarget | null = null;
        const rankedFocus = rankFocusedInteractions(focusView, focusTargets);
        for (const candidate of rankedFocus) {
          const ignorePrefix =
            candidate.target.kind === 'door'
              ? `door-leaf-col-${candidate.target.id}-`
              : undefined;
          if (
            !isRayOccludedByBlockers(
              focusView,
              candidate.rayDistance,
              sightBlockers,
              0.03,
              ignorePrefix
            )
          ) {
            focusedTarget = candidate.target;
            break;
          }
        }

        const focusedId = focusedTarget?.id ?? null;
        const focusedKind = focusedTarget?.kind ?? null;
        const nearestBatId = focusedKind === 'pickup' ? focusedId : null;
        if (nearestBatId !== lastReportedPickupId) {
          lastReportedPickupId = nearestBatId;
          reportNearbyPickup(nearestBatId);
        }

        const nearestMeterId = focusedKind === 'meter' ? focusedId : null;
        if (nearestMeterId !== lastReportedMeterId) {
          lastReportedMeterId = nearestMeterId;
          reportNearbyMeter(nearestMeterId);
        }

        const nearestIntDoorId = focusedKind === 'door' ? focusedId : null;
        if (nearestIntDoorId !== lastReportedInteractiveDoorId) {
          lastReportedInteractiveDoorId = nearestIntDoorId;
          reportNearbyInteractiveDoor?.(nearestIntDoorId);
        }

        const nearestKeyId = focusedKind === 'key' ? focusedId : null;
        if (nearestKeyId !== lastReportedKeyId) {
          lastReportedKeyId = nearestKeyId;
          reportNearbyKey?.(nearestKeyId);
        }

        const nearBreaker = focusedKind === 'breaker';
        if (nearBreaker !== lastReportedNearBreaker) {
          lastReportedNearBreaker = nearBreaker;
          reportNearbyBreaker?.(nearBreaker);
        }
        const focusedBreakerId = focusedKind === 'breaker' ? focusedId : null;
        if (focusedBreakerId !== lastReportedBreakerId) {
          lastReportedBreakerId = focusedBreakerId;
          propsRef.current.onFocusedBreakerChange?.(focusedBreakerId);
        }

        const nearestWId = focusedKind === 'wardrobe' ? focusedId : null;
        if (nearestWId !== lastReportedWardrobeId) {
          lastReportedWardrobeId = nearestWId;
          reportNearbyWardrobe?.(nearestWId);
        }

        // Story Note proximity
        const nearestNoteId = focusedKind === 'note' ? focusedId : null;
        if (noteAvailable && floorNote && notePos && !hidingWardrobe) {
          storyNoteRig.glintMat.opacity = nearestNoteId
            ? 0.78 + Math.sin(elapsed * 5.0) * 0.14
            : 0.38 + Math.sin(elapsed * 2.8) * 0.14;
          storyNoteRig.paperMat.emissiveIntensity = nearestNoteId ? 0.95 : 0.48;
        }
        if (nearestNoteId !== lastReportedNoteId) {
          lastReportedNoteId = nearestNoteId;
          reportNearbyNote?.(nearestNoteId);
        }

        // Resident door knocking ([R]) uses the exact same 3D raycast against the live door leaf.
        let nearestDoorSuffix: ResidentDoorAnchor['unitSuffix'] | null = null;
        if (!hidingWardrobe) {
          residentTargetsScratch.length = 0;
          const residentTargets = residentTargetsScratch;
          for (const anchor of activeFloor.residentDoors) {
            const adx = anchor.x - camState.x;
            const adz = anchor.z - camState.z;
            if (adx * adx + adz * adz > 5.5225) continue; // 2.35 * 2.35
            let matchedDoor: CompiledDoorSpec | null = null;
            if (!anchor.wall) {
              let bestDoorDist = 1.65;
              for (const door of activeFloor.doors) {
                const d = Math.hypot(door.x - anchor.x, door.z - anchor.z);
                if (d < bestDoorDist) {
                  bestDoorDist = d;
                  matchedDoor = door;
                }
              }
            }
            if (matchedDoor) {
              const angle = liveDoorAngles[matchedDoor.id] ?? 0;
              const seg = doorLeafSpanWorld(compiledDoorGeometry(matchedDoor), angle);
              residentTargets.push({
                id: anchor.unitSuffix,
                kind: 'residentDoor',
                matchedDoorId: matchedDoor.id,
                x: (seg.x1 + seg.x2) * 0.5,
                y: 1.18,
                z: (seg.z1 + seg.z2) * 0.5,
                distanceX: anchor.x,
                distanceZ: anchor.z,
                maxDistance: 2.25,
                orientedBounds: buildOrientedDoorBoxFromSegment(
                  seg.x1,
                  seg.z1,
                  seg.x2,
                  seg.z2,
                  0,
                  2.34,
                  0.09
                ),
              });
            } else if (anchor.wall) {
              // Wall-mounted disguised wooden fake door panel (e.g. 1F 103–106): exact physical 1.12m × 2.22m door surface
              const inset = CELL_SIZE * 0.5 - 0.145;
              const isNS = anchor.wall === 'N' || anchor.wall === 'S';
              const doorX =
                anchor.wall === 'W' ? anchor.x - inset : anchor.wall === 'E' ? anchor.x + inset : anchor.x;
              const doorZ =
                anchor.wall === 'N' ? anchor.z - inset : anchor.wall === 'S' ? anchor.z + inset : anchor.z;
              const halfX = isNS ? 0.56 : 0.16;
              const halfZ = isNS ? 0.16 : 0.56;
              residentTargets.push({
                id: anchor.unitSuffix,
                kind: 'residentDoor',
                x: doorX,
                y: 1.12,
                z: doorZ,
                distanceX: doorX,
                distanceZ: doorZ,
                maxDistance: 2.45,
                bounds: {
                  minX: doorX - halfX,
                  maxX: doorX + halfX,
                  minY: 0,
                  maxY: 2.24,
                  minZ: doorZ - halfZ,
                  maxZ: doorZ + halfZ,
                },
              });
            } else {
              residentTargets.push({
                id: anchor.unitSuffix,
                kind: 'residentDoor',
                x: anchor.x,
                y: 1.15,
                z: anchor.z,
                maxDistance: 2.25,
                bounds: {
                  minX: anchor.x - 0.48,
                  maxX: anchor.x + 0.48,
                  minY: 0,
                  maxY: 2.24,
                  minZ: anchor.z - 0.48,
                  maxZ: anchor.z + 0.48,
                },
              });
            }
          }
          for (const candidate of rankFocusedInteractions(focusView, residentTargets)) {
            const ignorePrefix = candidate.target.matchedDoorId
              ? `door-leaf-col-${candidate.target.matchedDoorId}-`
              : undefined;
            if (
              !isRayOccludedByBlockers(
                focusView,
                candidate.rayDistance,
                sightBlockers,
                0.03,
                ignorePrefix
              )
            ) {
              nearestDoorSuffix = candidate.target.id as ResidentDoorAnchor['unitSuffix'];
              break;
            }
          }
        }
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
          const isChecked = checkedMeterSet.has(entry.spec.id);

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

        if (doorFxActive) {
          // 推门演出期间所有叙事打光让位给门景三点光（绿牌 / 门面补光 / 门缝光带）
          arcLight.intensity = 0;
        } else if (isPrologueJumpScare || isDeathScare) {
          arcLight.position.set(scareLightX, scareLightY, scareLightZ);
          arcLight.intensity = scareLightIntensity;
          arcLight.distance = 8.5;
          arcLight.color.setHex(0xd4403e);
        } else if (showArcSparks && meterRigs[closestMeterIdx]) {
          const arcSpec = meterRigs[closestMeterIdx].spec;
          arcLight.position.set(arcSpec.interactX, 1.54, arcSpec.interactZ);
          arcLight.intensity = 8.2 * (0.45 + triggerStrobe * 1.4);
          arcLight.distance = 6.2;
          arcLight.color.copy(_arcColor);
        } else if (ghostVisible && ghostState.opacity > 0.15) {
          if (pursuitRed) {
            const toPX = camState.x - ghostRenderX;
            const toPZ = camState.z - ghostRenderZ;
            const len = Math.hypot(toPX, toPZ) || 1;
            arcLight.position.set(
              ghostRenderX + (toPX / len) * 0.72,
              1.52,
              ghostRenderZ + (toPZ / len) * 0.72
            );
            arcLight.intensity = pursuitRed.ghostLightIntensity * ghostState.opacity;
            arcLight.distance = 5.2;
            _ghostArcColorScratch
              .copy(_pursuitDarkCrimson)
              .lerp(_crimsonColor, pursuitRed.ghostLightRedMix);
            arcLight.color.copy(_ghostArcColorScratch);
          } else if (stalkAnchor) {
            // Keep key light strictly outside the slatted doors so the interior stays pitch dark
            arcLight.position.set(stalkAnchor.lightX, 1.56, stalkAnchor.lightZ);
            arcLight.intensity = 1.55 * ghostState.opacity;
            arcLight.distance = 2.8;
            arcLight.color.setHex(0x8ab5a8);
          } else {
            const toPX = camState.x - ghostRenderX;
            const toPZ = camState.z - ghostRenderZ;
            const len = Math.hypot(toPX, toPZ) || 1;
            arcLight.position.set(
              ghostRenderX + (toPX / len) * 0.72,
              1.48,
              ghostRenderZ + (toPZ / len) * 0.72
            );
            arcLight.intensity = 2.15 * ghostState.opacity;
            arcLight.distance = 3.8;
            arcLight.color.setHex(0x9ac6b8);
          }
        } else {
          arcLight.intensity = 0;
        }

        // 7b. Environment Dynamics: Stomp Shockwave + Hanging Cable/Lamp Pendulums + Per-Floor Instanced Particles
        if (stompTs > lastProcessedStompTs) {
          lastProcessedStompTs = stompTs;
          stompImpulseCount += 1;
          document.body.dataset.stompImpulseCount = String(stompImpulseCount);
          envRig?.triggerStomp(camState.x, camState.z, 1.0);
        }
        envRig?.update(elapsed, dt, camState.x, camState.z, playerVx, playerVz, camState.yaw);
        const lampBobOffsets = envRig?.syncLamps(lampRigs);

        // 8. Dynamic 4-PointLight Lamp Pooling (LOS-prioritized, fade-and-snap switching to eliminate wall sliding)
        if (lampRigs.length > 0) {
          if (pooledLightSlotsDirty) {
            for (let i = 0; i < pooledLightSlots.length; i++) {
              pooledLightSlots[i].assignedId = null;
              pooledLightSlots[i].pendingId = null;
              pooledLightSlots[i].fade = 1;
              pooledLightSlots[i].isStairwell = false;
              pooledLightSlots[i].isLantern = false;
            }
            pooledLightSlotsDirty = false;
          }

          const sightBlockers = getInteractionSightBlockers();
          const lampCount = lampRigs.length;
          while (_lampScores.length < lampCount) {
            _lampScores.push({ idx: 0, visible: false, distSq: 0 });
          }
          _lampScores.length = lampCount;

          for (let k = 0; k < lampCount; k++) {
            const l = lampRigs[k];
            const dx = l.x - camState.x;
            const dz = l.z - camState.z;
            const distSq = dx * dx + dz * dz;
            const visible =
              distSq < 0.04 || hasLineOfSight2D(camState.x, camState.z, l.x, l.z, sightBlockers);
            const entry = _lampScores[k];
            entry.idx = k;
            entry.visible = visible;
            entry.distSq = distSq;
          }
          _lampScores.sort((a, b) => {
            if (a.visible !== b.visible) return a.visible ? -1 : 1;
            return a.distSq - b.distSq;
          });

          const poolCount = pooledLights.length;
          for (let i = 0; i < poolCount; i++) {
            _desiredLampIdx[i] = _lampScores[Math.min(i, lampCount - 1)].idx;
            _claimedDesired[i] = false;
            _slotTargetIdx[i] = -1;
          }

          // Pass 1: Keep already-assigned lamps pinned to their current pool slot (zero slot shuffle)
          for (let i = 0; i < poolCount; i++) {
            const curId = pooledLightSlots[i].assignedId;
            if (!curId) continue;
            for (let d = 0; d < poolCount; d++) {
              if (!_claimedDesired[d] && lampRigs[_desiredLampIdx[d]].id === curId) {
                _claimedDesired[d] = true;
                _slotTargetIdx[i] = _desiredLampIdx[d];
                break;
              }
            }
          }
          // Pass 2: Assign remaining unclaimed top lamps to vacated slots
          for (let i = 0; i < poolCount; i++) {
            if (_slotTargetIdx[i] !== -1) continue;
            for (let d = 0; d < poolCount; d++) {
              if (!_claimedDesired[d]) {
                _claimedDesired[d] = true;
                _slotTargetIdx[i] = _desiredLampIdx[d];
                break;
              }
            }
          }

          // Pass 3: Update positions — follow subtle pendulum sway on the SAME lamp,
          // or fade down to near-zero and snap cleanly when switching to a different lamp (no sliding through walls)
          for (let i = 0; i < poolCount; i++) {
            const slot = pooledLightSlots[i];
            const targetLamp = lampRigs[_slotTargetIdx[i] >= 0 ? _slotTargetIdx[i] : 0];
            const targetBob = lampBobOffsets?.get(targetLamp.id);
            const targetX = targetLamp.x + (targetBob?.dx ?? 0);
            const targetY = targetLamp.lightY ?? FLOOR_HEIGHT - 0.54;
            const targetZ = targetLamp.z + (targetBob?.dz ?? 0);

            if (slot.assignedId === null) {
              slot.assignedId = targetLamp.id;
              slot.pendingId = null;
              slot.fade = 1;
              slot.isStairwell = targetLamp.isStairwell;
              slot.isLantern = Boolean(targetLamp.isLantern);
              pooledLights[i].position.set(targetX, targetY, targetZ);
            } else if (slot.assignedId === targetLamp.id) {
              slot.pendingId = null;
              slot.fade = Math.min(1, slot.fade + dt * 5.5);
              slot.isStairwell = targetLamp.isStairwell;
              slot.isLantern = Boolean(targetLamp.isLantern);
              pooledLights[i].position.x = THREE.MathUtils.damp(pooledLights[i].position.x, targetX, 14, dt);
              pooledLights[i].position.y = targetY;
              pooledLights[i].position.z = THREE.MathUtils.damp(pooledLights[i].position.z, targetZ, 14, dt);
            } else {
              slot.pendingId = targetLamp.id;
              slot.fade = Math.max(0, slot.fade - dt * 7.5);
              if (slot.fade <= 0.03) {
                slot.assignedId = targetLamp.id;
                slot.pendingId = null;
                slot.isStairwell = targetLamp.isStairwell;
                slot.isLantern = Boolean(targetLamp.isLantern);
                pooledLights[i].position.set(targetX, targetY, targetZ);
              }
            }
          }
        }

        const timeSinceStomp = (Date.now() - stompTs) / 1000;
        // Light-surge curve: hard bright pop for the first ~0.5s (sound-activated lamp filament
        // snapping on), then a slow exponential cool-down back to the dim baseline over ~2.6s.
        let stompBoost = 0;
        if (timeSinceStomp >= 0 && timeSinceStomp < 2.6) {
          const t = timeSinceStomp / 2.6;
          stompBoost = t < 0.19 ? 1 : Math.pow(1 - (t - 0.19) / 0.81, 2.4);
        }
        // Tone-mapping exposure lift: the whole frame brightens with the lamp surge,
        // then eases back down — "the picture gets brighter and then slowly dims".
        const stompExposureLift = stompBoost * 0.28;
        const targetExposure = activeTheme.exposure + stompExposureLift;
        if (Math.abs(renderer.toneMappingExposure - targetExposure) > 0.002) {
          renderer.toneMappingExposure = THREE.MathUtils.damp(
            renderer.toneMappingExposure,
            targetExposure,
            9,
            dt
          );
        }
        const subtleHumFlicker = 0.92 + Math.sin(elapsed * 19) * 0.04 + Math.sin(elapsed * 3.1) * 0.04;
        // Restoring the floor circuit breaker lifts dim blackout floors noticeably!
        const breakerLift = activeFloor.breaker && isPowerRestored ? 1.45 : 1.0;

        const isTabooRedHold =
          currTaboo?.type === 'red_light_freeze' && (currTaboo.phase === 'grace' || currTaboo.phase === 'enforce');
        const isTabooAwaitStomp =
          currTaboo?.type === 'red_light_freeze' && currTaboo.phase === 'await_stomp';

        const bulbEmissiveBase = 0.78 + stompBoost * 0.36;
        const lanternEmissiveBase = 1.05 + stompBoost * 0.32;

        if (isTabooRedHold) {
          const redThrob = 0.78 + Math.sin(elapsed * 6.5) * 0.22;
          for (let i = 0; i < pooledLights.length; i++) {
            pooledLights[i].color.copy(_crimsonColor);
            pooledLights[i].intensity = 4.6 * redThrob;
          }
          for (const l of lampRigs) {
            l.rig.bulbMat.emissive.copy(_crimsonColor);
            l.rig.bulbMat.emissiveIntensity = l.isLantern ? 1.15 : 0.92;
          }
        } else if (isTabooAwaitStomp) {
          for (let i = 0; i < pooledLights.length; i++) {
            pooledLights[i].color.copy(themeLampBase);
            pooledLights[i].intensity = 0.08;
          }
          for (const l of lampRigs) {
            l.rig.bulbMat.emissive.setHex(0x160a08);
            l.rig.bulbMat.emissiveIntensity = 0.25;
          }
        } else if (triggerId === 'red_light_surge' && triggerIntensity > 0.02) {
          _lampColorScratch.copy(_amberColor).lerp(_crimsonColor, Math.min(1, triggerIntensity * 1.45));
          const surge = 0.52 + triggerStrobe * 0.95;
          for (let i = 0; i < pooledLights.length; i++) {
            pooledLights[i].color.copy(_lampColorScratch);
            pooledLights[i].intensity = 4.5 * surge;
          }
          for (const l of lampRigs) {
            l.rig.bulbMat.emissive.copy(_lampColorScratch);
            l.rig.bulbMat.emissiveIntensity = l.isLantern ? 1.15 : 0.9;
          }
        } else if (pursuitRed) {
          const baseIntensity =
            (1.95 + stompBoost * 3.4) *
            subtleHumFlicker *
            themeLampScale *
            breakerLift *
            pursuitRed.lampIntensityMult;
          for (let i = 0; i < pooledLights.length; i++) {
            const slot = pooledLightSlots[i];
            _lampColorScratch
              .copy(
                slot.isStairwell
                  ? themeStairColor
                  : slot.isLantern
                    ? _lanternWarmColor
                    : themeLampBase
              )
              .lerp(_crimsonColor, pursuitRed.lampRedMix);
            pooledLights[i].color.copy(_lampColorScratch);
            pooledLights[i].intensity = baseIntensity;
          }
          for (const l of lampRigs) {
            _lampColorScratch
              .copy(
                l.isStairwell
                  ? themeStairColor
                  : l.isLantern
                    ? _lanternWarmColor
                    : themeLampBase
              )
              .lerp(_crimsonColor, pursuitRed.lampRedMix);
            l.rig.bulbMat.emissive.copy(_lampColorScratch);
            l.rig.bulbMat.emissiveIntensity = l.isLantern ? lanternEmissiveBase : bulbEmissiveBase;
          }
        } else {
          const baseIntensity = (1.95 + stompBoost * 3.4) * subtleHumFlicker * themeLampScale * breakerLift;
          for (let i = 0; i < pooledLights.length; i++) {
            const slot = pooledLightSlots[i];
            pooledLights[i].color.copy(
              slot.isStairwell
                ? themeStairColor
                : slot.isLantern
                  ? _lanternWarmColor
                  : themeLampBase
            );
            pooledLights[i].intensity = baseIntensity;
          }
          for (const l of lampRigs) {
            l.rig.bulbMat.emissive.copy(
              l.isStairwell
                ? themeStairColor
                : l.isLantern
                  ? _lanternWarmColor
                  : themeLampBase
            );
            l.rig.bulbMat.emissiveIntensity = l.isLantern ? lanternEmissiveBase : bulbEmissiveBase;
          }
        }

        // Dark-adaptation ambient lift while the flashlight is off.
        // Driven by the same smooth incandescent fade as the beam (flashTrans.targetDarkAdapt),
        // so ambient light rises in lockstep with the filament cooling instead of snapping the
        // frame to black and then slowly brightening back — that mismatch was the "black flash" bug.
        const wantsDarkAdapt = flashTrans.targetDarkAdapt;
        ambientAdaptSmooth = THREE.MathUtils.damp(
          ambientAdaptSmooth,
          wantsDarkAdapt,
          wantsDarkAdapt > ambientAdaptSmooth ? 6.5 : 9.0,
          dt
        );
        if (ambientAdaptSmooth > 0.001 && !isTabooRedHold && !isTabooAwaitStomp) {
          const adaptScale = ambientAdaptSmooth * themeLampScale;
          for (let i = 0; i < pooledLights.length; i++) {
            pooledLights[i].intensity += adaptScale * 2.2;
          }
          hemiLight.intensity = hemiBaseIntensity + adaptScale * 0.16 + stompBoost * 0.12;
        } else {
          hemiLight.intensity =
            (isTabooRedHold ? 0.16 : hemiBaseIntensity) +
            (!isTabooRedHold && !isTabooAwaitStomp ? stompBoost * 0.12 : 0);
        }

        // Apply per-slot smooth fade-and-snap envelope so pool transitions never pop or bleed through walls
        for (let i = 0; i < pooledLights.length; i++) {
          pooledLights[i].intensity *= pooledLightSlots[i].fade;
        }

        // 女鬼闪现消失瞬间：~0.12s 压暗走廊池化灯制造电流瞬断闪烁，计时归零即刻恢复
        if (ghostBlinkFlickerTimer > 0) {
          for (const pl of pooledLights) pl.intensity *= 0.18;
        }

        // 全楼阶段递进环境恶化 + 背身静默突变（零分配每帧驱动）
        frameMutatedCat = null;
        frameMutatedX = 0;
        frameMutatedZ = 0;
        if (propProgressionRig) {
          propProgressInput.checkedMeters = checkedMeterSet.size;
          propProgressInput.totalMeters = activeFloor.meters.length;
          propProgressInput.collectedKeys = collectedKeySet.size;
          propProgressInput.totalKeys = activeFloor.keys.length;
          propProgressInput.pulledBreakers = propsRef.current.pulledBreakerIdSet.size;
          propProgressInput.totalBreakers = activeFloor.breakers.length;
          propProgressInput.powerRestored = isPowerRestored;
          propProgressInput.floorNumber = activeFloor.floorNumber;
          const progSummary = propProgressionRig.update(
            propProgressInput,
            elapsed,
            dt,
            camState.x,
            camState.z,
            camState.yaw
          );
          frameMutatedCat = progSummary.silentMutatedCategory;
          frameMutatedX = progSummary.silentMutatedX;
          frameMutatedZ = progSummary.silentMutatedZ;
          if (isTabooRedHold || isTabooAwaitStomp) {
            for (const l of lampRigs) {
              if (!l.isLantern) continue;
              if (isTabooRedHold) {
                l.rig.bulbMat.emissive.copy(_crimsonColor);
                l.rig.bulbMat.emissiveIntensity = 1.15;
              } else {
                l.rig.bulbMat.emissive.setHex(0x160a08);
                l.rig.bulbMat.emissiveIntensity = 0.25;
              }
            }
          }
          if (
            progSummary.stage !== lastPropProgStage ||
            progSummary.mutatedCount !== lastPropProgMutated
          ) {
            lastPropProgStage = progSummary.stage;
            lastPropProgMutated = progSummary.mutatedCount;
            document.body.dataset.propProgressionStage = `stage:${progSummary.stage},mutated:${progSummary.mutatedCount}`;
          }
        }

        // 5F–7F 空间声场（Flow Music ogg 资产，零合成）+ 背身突变空间异响联动
        if (!doorFxActive && !deathScareActive) {
          spatialListenerInput.x = camState.x;
          spatialListenerInput.z = camState.z;
          spatialListenerInput.yaw = camState.yaw;
          spatialListenerInput.roomKey = loc.roomKey;
          spatialListenerInput.stage =
            lastPropProgStage >= 0 ? (lastPropProgStage as 0 | 1 | 2 | 3) : 0;
          const spSummary = spatialSoundscape.update(
            spatialListenerInput,
            effectiveOpenDoorSet,
            true,
            elapsed
          );
          if (frameMutatedCat !== null) {
            if (
              spatialSoundscape.playMutationCue(
                frameMutatedX,
                frameMutatedZ,
                frameMutatedCat,
                spatialListenerInput,
                elapsed
              )
            ) {
              spSummary.cuePlayCount += 1;
            }
          }
          if (
            spSummary.floorNumber !== lastSpFloor ||
            spSummary.emitterCount !== lastSpLoops ||
            spSummary.audibleCount !== lastSpAudible ||
            spSummary.occludedCount !== lastSpOccluded ||
            spSummary.cuePlayCount !== lastSpCues
          ) {
            lastSpFloor = spSummary.floorNumber;
            lastSpLoops = spSummary.emitterCount;
            lastSpAudible = spSummary.audibleCount;
            lastSpOccluded = spSummary.occludedCount;
            lastSpCues = spSummary.cuePlayCount;
            document.body.dataset.spatialAudioState = `f${spSummary.floorNumber}:loops=${spSummary.emitterCount},audible=${spSummary.audibleCount},occluded=${spSummary.occludedCount},cues=${spSummary.cuePlayCount}`;
          }
        } else {
          spatialSoundscape.silence(0.12);
        }

        // 推门演出期间：楼体灯 / 灯泡辉光 / 环境半球光全部让位给门景，
        // 只留绿牌、门面补光与门缝光带；演出结束后下一帧自动恢复。
        if (doorFxActive) {
          const doorDim = doorFxReduced ? 0.3 : 0.05;
          for (const pl of pooledLights) pl.intensity *= doorDim;
          for (const l of lampRigs) l.rig.bulbMat.emissive.multiplyScalar(doorDim);
          hemiLight.intensity *= doorFxReduced ? 0.45 : 0.14;
        }
      } else {
        spatialSoundscape.silence(0.12);
      }

      const currentQuality = propsRef.current.gameSettings.graphicsQuality;
      const qualityPreset = getGraphicsQualityPreset(currentQuality);
      const applyEffectiveDpr = () => {
        const baseDpr = Math.min(
          window.devicePixelRatio || 1,
          isSoftwareGl ? 1 : qualityPreset.maxPixelRatio
        );
        const scale = ADAPTIVE_DPR_LEVELS[adaptiveDprLevel] ?? 1.0;
        const nextDpr = Math.max(0.72, Number((baseDpr * scale).toFixed(2)));
        if (Math.abs(nextDpr - appliedEffectiveDpr) >= 0.02) {
          appliedEffectiveDpr = nextDpr;
          renderer.setPixelRatio(nextDpr);
          composer?.setPixelRatio(nextDpr);
          document.body.dataset.effectiveDpr = String(nextDpr);
        }
      };
      if (currentQuality !== appliedQuality) {
        appliedQuality = currentQuality;
        adaptiveDprLevel = 0;
        adaptiveSlowAccumMs = 0;
        adaptiveFastAccumMs = 0;
        applyEffectiveDpr();
        // Live-apply the remaining preset knobs so switching quality takes effect immediately
        bloomScale = qualityPreset.bloomScale;
        bloomResolutionDivisor = Math.max(2, qualityPreset.bloomResolutionDivisor);
        volCoreEnabled = qualityPreset.dualVolumetricBeam;
        applyDustDrawRatio(qualityPreset.dustDrawRatio);
        floorWetnessUniforms.uWetnessQuality.value = qualityPreset.wetnessQuality;
        if (!isSoftwareGl && flashlight.shadow.mapSize.x !== qualityPreset.shadowMapSize) {
          flashlight.shadow.mapSize.set(qualityPreset.shadowMapSize, qualityPreset.shadowMapSize);
          flashlight.shadow.map?.dispose();
          flashlight.shadow.map = null;
          flashlight.shadow.needsUpdate = true;
          appliedShadowMapSize = qualityPreset.shadowMapSize;
        }
        const w = container?.clientWidth || window.innerWidth;
        const h = Math.max(1, container?.clientHeight || window.innerHeight);
        bloomPass?.setSize(
          Math.max(1, Math.floor(w / bloomResolutionDivisor)),
          Math.max(1, Math.floor(h / bloomResolutionDivisor))
        );
        document.body.dataset.graphicsQuality = currentQuality;
      }
      void appliedShadowMapSize;

      // While a stairwell swap is building, the curtain owns the screen: do NOT render.
      // Rendering the half-built floor here would (a) upload textures and compile shaders
      // outside the pre-compile gate, (b) reset the composer's render target while
      // precompileSceneShaders still has it bound — which compiles the WRONG program variant
      // and is exactly what made the first frame after the curtain freeze — and (c) waste
      // the GPU on a frame nobody can see. The swap task paints the settled frame itself.
      if (!floorSwapInFlight) {
        updateRoomFurnitureCulling(camState.x, camState.z);
        renderFrame();

        // Adaptive DPR drop protection: gently steps down pixel ratio if sustained <40 FPS,
        // and recovers smoothly when sustained >64 FPS (zero React re-renders).
        if (!isSoftwareGl && !propsRef.current.suspendLoop && rawDt > 0 && rawDt < 0.25) {
          const frameMs = rawDt * 1000;
          if (frameMs > 25) {
            adaptiveSlowAccumMs += frameMs;
            adaptiveFastAccumMs = 0;
            if (adaptiveSlowAccumMs >= 1600 && adaptiveDprLevel < ADAPTIVE_DPR_LEVELS.length - 1) {
              adaptiveDprLevel += 1;
              adaptiveSlowAccumMs = 0;
              applyEffectiveDpr();
            }
          } else if (frameMs < 15.5) {
            adaptiveFastAccumMs += frameMs;
            adaptiveSlowAccumMs = Math.max(0, adaptiveSlowAccumMs - frameMs);
            if (adaptiveFastAccumMs >= 5000 && adaptiveDprLevel > 0) {
              adaptiveDprLevel -= 1;
              adaptiveFastAccumMs = 0;
              applyEffectiveDpr();
            }
          } else {
            adaptiveSlowAccumMs = Math.max(0, adaptiveSlowAccumMs - frameMs * 0.5);
            adaptiveFastAccumMs = 0;
          }
        }
      }

      // Real-time FPS / frame-time sampling for the optional HUD badge
      if (propsRef.current.gameSettings.showFps) {
        fpsAccumMs += rawDt * 1000;
        fpsAccumFrames += 1;
        const windowMs = now - fpsWindowStart;
        if (windowMs >= 500 && fpsAccumFrames > 0) {
          const fps = (fpsAccumFrames * 1000) / Math.max(1, fpsAccumMs);
          propsRef.current.onFpsSample?.({
            fps: Math.round(fps),
            frameMs: Number((fpsAccumMs / fpsAccumFrames).toFixed(2)),
          });
          fpsAccumMs = 0;
          fpsAccumFrames = 0;
          fpsWindowStart = now;
        }
      }

      if (propsRef.current.suspendLoop) {
        // Opening cinematic is still covering the viewport: park the loop, keep the frame painted.
        stopLoop();
        return;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

      cleanupStack.push(() => {
        loopRunning = false;
        wakeLoopRef.current = null;
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('dblclick', onDoubleClick);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearInputs);
        document.removeEventListener('visibilitychange', clearInputs);
        document.removeEventListener('pointerlockchange', onPointerLockChange);
        document.removeEventListener('pointerlockerror', onPointerLockError);
        window.removeEventListener('resize', onResize);
        delete document.body.dataset.pointerLock;
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        }
        disposeCurrentFloor();
        disposeObjectTree(paleGhost.group);
        disposeObjectTree(storyNoteRig.group);
        disposeObjectTree(handheldFlashlight.group);
        if (chenMoFpArms) {
          camera.remove(chenMoFpArms.group);
          chenMoFpArms.dispose();
        }
        delete document.body.dataset.fpArmsGlb;
        if (chenMoFpLegs) {
          scene.remove(chenMoFpLegs.group);
          chenMoFpLegs.dispose();
        }
        delete document.body.dataset.fpLegsGlb;
        delete document.body.dataset.fpLegsVisible;
        delete document.body.dataset.fpLegsClip;
        scene.remove(fireDoorRig.group);
        fireDoorRig.dispose();
        camera.remove(doorVeil);
        doorVeilGeo.dispose();
        doorVeilMat.dispose();
        volBeamGeo.dispose();
        volBeamMat.dispose();
        volCoreGeo.dispose();
        volCoreMat.dispose();
        dustCloud.points.geometry.dispose();
        dustCloud.material.dispose();
        composer?.dispose();
        bloomPass?.dispose();
        filmPass?.dispose();
      });

      // ================= STAGE 4: FULL GHOST & SCENE SHADER GPU PRE-COMPILATION =================
      reportStage('precompile_shaders');
      await yieldPaint();
      if (disposed) return;

      // Aim camera, pooled lamps and the handheld beam rig down the initial corridor sightline
      aimCameraAndLightsAtSpawn();
      camera.updateMatrixWorld(true);

      await precompileSceneShaders();
      if (disposed) return;
      markStage('precompile');

      document.body.dataset.shaderWarmed = '1';
      document.body.dataset.ghostPrewarmed = '1';

      // ================= STAGE 5: PAINT REAL FIRST PLAYER FRAME & UNVEIL =================
      reportStage('first_frame');
      await yieldPaint();
      if (disposed) return;

      // Two settled paints: the first creates the composer/shadow render targets, the second
      // draws into the exact pipeline the play loop will keep using. This is what makes the
      // hand-off from the curtain to gameplay a clean cut instead of a one-frame stall.
      renderFrame();
      await yieldPaint();
      if (disposed) return;
      renderFrame();
      (renderer.getContext() as WebGL2RenderingContext).flush();

      lastNow = performance.now();
      document.body.dataset.sceneReady = '1';
      document.body.dataset.sceneFirstFramePainted = '1';
      reportStage('ready');
      propsRef.current.onSceneReady?.();

      // Begin the real render loop unless the caller asked us to stay dormant (e.g. the opening
      // cinematic is still covering the screen). wakeLoop() resumes it instantly.
      sceneBooted = true;
      if (!propsRef.current.suspendLoop) {
        startLoop();
      } else {
        // Cinematic still running. If it finishes before this line, the prop may already be false;
        // the useEffect above handles that transition, so only park the loop when truly suspended.
        stopLoop();
      }
      } catch (err) {
        // Never leave the player stuck behind the warm-up curtain: surface the failure and
        // drop straight into the scene with whatever was built successfully.
        if (disposed) return;
        console.error('[Corridor3DScene] 3D warm-up failed', err);
        document.body.dataset.sceneWarmupError = String(err instanceof Error ? err.message : err);
        document.body.dataset.sceneReady = '1';
        reportStage('ready');
        propsRef.current.onSceneReady?.();
        recoverFromBootFailure?.();
      }
    }

    void bootScene();

    return () => {
      disposed = true;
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
      delete document.body.dataset.staticBatchDraws;
      delete document.body.dataset.staticUnbatchedCount;
      delete document.body.dataset.envParticleCount;
      delete document.body.dataset.stompImpulseCount;
      delete document.body.dataset.doorTransitionPhase;
      delete document.body.dataset.sceneReady;
      delete document.body.dataset.shaderWarmed;
      delete document.body.dataset.ghostPrewarmed;
      delete document.body.dataset.rendererClass;
      delete document.body.dataset.propProgressionStage;
      spatialSoundscape.stopAll(0.08);
      delete document.body.dataset.spatialAudioState;

      for (let i = cleanupStack.length - 1; i >= 0; i--) {
        cleanupStack[i]();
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
      className="fixed inset-0 z-10 h-screen w-screen overflow-hidden bg-[#010201]"
      data-testid="corridor-3d-canvas"
    />
  );
});
