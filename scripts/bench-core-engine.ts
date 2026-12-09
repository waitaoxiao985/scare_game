/**
 * Core Engine Performance Benchmark Suite for 《幸福里 404：夜间抄表守则》
 *
 * Usage:
 *   npx tsx scripts/bench-core-engine.ts
 *   npx tsx scripts/bench-core-engine.ts --json
 *
 * Zero external dependencies. Measures V8-warmed throughput (ops/s),
 * latency percentiles (p50 / p95 / p99 in µs), nursery allocation pressure
 * (KiB per 1,000 calls), floor-compile cold timings, and synthetic 60Hz
 * frame CPU budgets across 1F–7F (focusing on 13×13 2F & 4F).
 */

import {
  compileFloorLayout,
  buildActiveFloorColliders,
  detectFloorLocationName,
  findNearestDoor,
  findNearestKey,
  findNearbyBreaker,
  findNearestWardrobe,
  findNearestResidentDoorOnFloor,
  compiledDoorGeometry,
  buildDoorLeafColliders,
  type CompiledFloorData,
} from '../src/utils/buildingLayouts.ts';
import {
  resolveCircleWallCollision,
  findNearestMeterBox,
  PLAYER_RADIUS,
  type Aabb2D,
} from '../src/utils/floorLayout.ts';
import { buildFloorFurnitureColliders } from '../src/utils/floorFurnitureLayout.ts';
import {
  buildDoorLeafAabbs,
  computeDoorGap,
  isPointInDoorSweep,
  isDoorPassable,
  isPointInDoorGap,
  doorLeafSpanWorld,
} from '../src/utils/doorGeometry.ts';
import {
  findGhostGridPath,
  hasLineOfSight2D,
  pickCornerPeekAnchor,
  stepGhostBehavior,
  createInitialGhostState,
  GHOST_COLLISION_RADIUS,
  GHOST_CONFIG,
  type GhostRuntimeState,
  type GhostStepInput,
} from '../src/utils/ghostEngine.ts';
import {
  rankFocusedInteractions,
  isRayOccludedByBlockers,
  buildOrientedDoorBoxFromSegment,
  PLAYER_EYE_HEIGHT,
  type InteractionFocusTarget,
  type InteractionFocusView,
} from '../src/utils/interactionFocus.ts';
import {
  generateFloorEnvDetails,
  createFloorParticlePool,
  stepFloorParticles,
  createPendulumState,
  stepPendulumSprings,
} from '../src/utils/environmentDynamics.ts';
import {
  stepFlashlightKinematics,
  computeFlashlightTransition,
  createInitialFlashlightState,
  generateDustParticleAttributes,
  computeDustBeamIllumination,
  DUST_PARTICLE_COUNT,
} from '../src/utils/flashlightDustEngine.ts';

interface BenchResult {
  name: string;
  category: string;
  samples: number;
  batchSize: number;
  opsPerSec: number;
  meanUs: number;
  p50Us: number;
  p95Us: number;
  p99Us: number;
  allocKiBPer1k: number;
  notes?: string;
}

interface ColdCompileResult {
  floor: number;
  grid: string;
  slabs: number;
  walls: number;
  staticWallColliders: number;
  doors: number;
  wardrobes: number;
  ghostAnchors: number;
  activeColliders: number;
  coldMs: number;
  heapDeltaKiB: number;
}

interface FrameBudgetComponent {
  label: string;
  benchName: string;
  callsPerFrame: number;
  p50Us: number;
  p95Us: number;
  allocBytesPerFrame: number;
}

interface FrameBudgetSummary {
  scenario: string;
  totalP50Us: number;
  totalP95Us: number;
  budgetPctAt60HzP50: number;
  budgetPctAt60HzP95: number;
  allocKiBPerFrame: number;
  allocMiBPerSecAt60Hz: number;
  components: FrameBudgetComponent[];
}

const JSON_MODE = process.argv.includes('--json');

// Prevent dead-code elimination by V8 TurboFan
let sink = 0;

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

/**
 * Estimates per-1k-call V8 young-gen allocation pressure (KiB / 1,000 calls).
 * Takes the median of positive heapUsed deltas across short bursts so minor GC
 * drops don't skew the reading, working accurately with or without `--expose-gc`.
 */
/**
 * Estimates per-1k-call V8 young-gen allocation pressure (KiB / 1,000 calls).
 * Dynamically sizes the burst to stay strictly below a single V8 scavenger
 * cycle (~512 KiB–1.5 MiB) and takes the upper-median positive heapUsed delta
 * so minor GC drops never distort the reading (works with or without --expose-gc).
 */
function measureAllocKiBPer1k(fn: () => unknown): number {
  const gcFn = (globalThis as { gc?: () => void }).gc;

  // Probe with 10 calls to size the burst safely inside one young-gen space (< ~400 KiB)
  if (gcFn) gcFn();
  const p0 = process.memoryUsage().heapUsed;
  for (let i = 0; i < 10; i++) {
    const r = fn();
    if (r) sink ^= 1;
  }
  const probeDelta = Math.max(0, process.memoryUsage().heapUsed - p0);
  const estBytesPerCall = probeDelta / 10;
  const burstCalls =
    estBytesPerCall > 32000
      ? 5
      : estBytesPerCall > 8000
        ? 15
        : estBytesPerCall > 1000
          ? 80
          : estBytesPerCall > 100
            ? 300
            : 1200;

  const bursts = 15;
  const deltasPer1k: number[] = [];

  for (let b = 0; b < bursts; b++) {
    if (gcFn) gcFn();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < burstCalls; i++) {
      const res = fn();
      if (res) sink ^= 1;
    }
    const after = process.memoryUsage().heapUsed;
    const diff = after - before;
    if (diff >= 0) {
      const net = Math.max(0, diff - 160);
      deltasPer1k.push((net / burstCalls) * 1000 / 1024);
    }
  }
  if (deltasPer1k.length === 0) return 0;
  deltasPer1k.sort((a, b) => a - b);
  // Use p75 of positive deltas to exclude any burst partially clipped by V8 scavenger
  return Number(percentile(deltasPer1k, 0.75).toFixed(2));
}

function runBench(
  name: string,
  category: string,
  fn: () => unknown,
  opts: {
    warmup?: number;
    samples?: number;
    batchSize?: number;
    notes?: string;
  } = {}
): BenchResult {
  const warmup = opts.warmup ?? 400;
  const samples = opts.samples ?? 240;
  const batchSize = opts.batchSize ?? 10;

  // Warm up V8 Ignition -> Sparkplug -> Maglev -> TurboFan
  for (let i = 0; i < warmup; i++) {
    const r = fn();
    if (r) sink ^= 1;
  }

  const perCallUs: number[] = new Array(samples);
  let totalNs = 0n;

  for (let s = 0; s < samples; s++) {
    const t0 = process.hrtime.bigint();
    for (let b = 0; b < batchSize; b++) {
      const r = fn();
      if (r) sink ^= 1;
    }
    const elapsedNs = process.hrtime.bigint() - t0;
    totalNs += elapsedNs;
    perCallUs[s] = Number(elapsedNs) / (batchSize * 1000);
  }

  perCallUs.sort((a, b) => a - b);
  const totalCalls = samples * batchSize;
  const meanUs = Number(totalNs) / (totalCalls * 1000);
  const opsPerSec = meanUs > 0 ? 1_000_000 / meanUs : 0;
  const allocKiBPer1k = measureAllocKiBPer1k(fn);

  return {
    name,
    category,
    samples,
    batchSize,
    opsPerSec: Math.round(opsPerSec),
    meanUs: Number(meanUs.toFixed(3)),
    p50Us: Number(percentile(perCallUs, 0.5).toFixed(3)),
    p95Us: Number(percentile(perCallUs, 0.95).toFixed(3)),
    p99Us: Number(percentile(perCallUs, 0.99).toFixed(3)),
    allocKiBPer1k,
    notes: opts.notes,
  };
}

function makeDeterministicRng(seed = 19990404): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function buildBenchFixtures(floors: readonly CompiledFloorData[]) {
  const floor1 = floors[0];
  const floor2 = floors[1]; // 13×13
  const floor4 = floors[3]; // 13×13
  const floor5 = floors[4]; // Joss paper + incense smoke
  const floor6 = floors[5]; // Embers + ash

  const openDoors2F = new Set<string>(floor2.doors.slice(0, 2).map((d) => d.id));
  const openDoors4F = new Set<string>(floor4.doors.slice(0, 2).map((d) => d.id));
  const openableDoors4F = new Set<string>(
    floor4.doors.filter((d) => !d.lockedByKeyId && !d.isDoor404).map((d) => d.id)
  );
  const blockedDoors4F = new Set<string>(
    floor4.doors.filter((d) => Boolean(d.lockedByKeyId) || d.isDoor404).map((d) => d.id)
  );

  const doorAngles2F: Record<string, number> = {};
  for (let i = 0; i < floor2.doors.length; i++) {
    doorAngles2F[floor2.doors[i].id] = i === 0 ? 0.92 : i === 1 ? 1.68 : 0;
  }
  const doorAngles4F: Record<string, number> = {};
  for (let i = 0; i < floor4.doors.length; i++) {
    doorAngles4F[floor4.doors[i].id] = i === 0 ? 0.85 : i === 1 ? 1.68 : 0;
  }
  const meterAngles4F: Record<string, number> = {};
  for (let i = 0; i < floor4.meters.length; i++) {
    meterAngles4F[floor4.meters[i].id] = i === 0 ? 0.72 : 0;
  }

  const colliders2F = buildActiveFloorColliders(
    floor2,
    openDoors2F,
    null,
    false,
    doorAngles2F,
    { stair: 0, entrance: 0, meters: {}, meterMirrors: {} }
  );
  const colliders4F = buildActiveFloorColliders(
    floor4,
    openDoors4F,
    null,
    false,
    doorAngles4F,
    { stair: 0.35, entrance: 0, meters: meterAngles4F, meterMirrors: {} }
  );

  // Sight blockers matching Corridor3DScene.getInteractionSightBlockers()
  const sightBlockers4F: Aabb2D[] = [...floor4.staticWallColliders];
  for (const door of floor4.doors) {
    const angle = doorAngles4F[door.id] ?? 0;
    const ratio = door.openAngle > 1e-6 ? angle / door.openAngle : 0;
    sightBlockers4F.push(...buildDoorLeafColliders(door, ratio));
  }

  // Pick realistic player & ghost positions on 4F (true cross-floor pursuit: stairwell (1,1) -> spawn (8,11))
  const player4F = { x: floor4.spawn.x, z: floor4.spawn.z, yaw: floor4.spawn.yaw };
  const ghostStart4F = { x: floor4.stairwell.outsideX, z: floor4.stairwell.outsideZ };

  // 2F cross-floor path endpoints
  const start2F = { x: floor2.spawn.x, z: floor2.spawn.z };
  const goal2F = { x: floor2.stairwell.doorX, z: floor2.stairwell.doorZ };

  // Realistic 60Hz InteractionFocus targets around a 4F door + meter + key + wardrobe
  const sampleDoor4F = floor4.doors[0];
  const sampleSeg = doorLeafSpanWorld(compiledDoorGeometry(sampleDoor4F), 0.45);
  const focusView4F: InteractionFocusView = {
    x: sampleDoor4F.x,
    y: PLAYER_EYE_HEIGHT,
    z: sampleDoor4F.z + 1.25,
    yaw: 0,
    pitch: -0.12,
  };
  const focusTargets4F: InteractionFocusTarget[] = [
    {
      id: sampleDoor4F.id,
      kind: 'door',
      x: (sampleSeg.x1 + sampleSeg.x2) * 0.5,
      y: 1.18,
      z: (sampleSeg.z1 + sampleSeg.z2) * 0.5,
      distanceX: sampleDoor4F.x,
      distanceZ: sampleDoor4F.z,
      maxDistance: 2.05,
      orientedBounds: buildOrientedDoorBoxFromSegment(
        sampleSeg.x1,
        sampleSeg.z1,
        sampleSeg.x2,
        sampleSeg.z2,
        0,
        2.34,
        0.09
      ),
    },
    ...floor4.meters.slice(0, 2).map((m, idx): InteractionFocusTarget => ({
      id: m.id,
      kind: 'meter',
      x: sampleDoor4F.x + (idx === 0 ? 0.55 : -0.7),
      y: 1.54,
      z: sampleDoor4F.z + 0.15,
      distanceX: sampleDoor4F.x + (idx === 0 ? 0.55 : -0.7),
      distanceZ: sampleDoor4F.z + 0.15,
      maxDistance: 2.2,
      bounds: {
        minX: sampleDoor4F.x + (idx === 0 ? 0.35 : -0.9),
        maxX: sampleDoor4F.x + (idx === 0 ? 0.75 : -0.5),
        minY: 1.25,
        maxY: 1.85,
        minZ: sampleDoor4F.z,
        maxZ: sampleDoor4F.z + 0.3,
      },
    })),
    {
      id: 'key-near',
      kind: 'key',
      x: sampleDoor4F.x - 0.15,
      y: 0.88,
      z: sampleDoor4F.z + 0.35,
      maxDistance: 1.95,
      bounds: {
        minX: sampleDoor4F.x - 0.22,
        maxX: sampleDoor4F.x - 0.08,
        minY: 0.84,
        maxY: 0.92,
        minZ: sampleDoor4F.z + 0.28,
        maxZ: sampleDoor4F.z + 0.42,
      },
    },
    {
      id: 'bat-near',
      kind: 'pickup',
      x: sampleDoor4F.x + 0.22,
      y: 0.12,
      z: sampleDoor4F.z + 0.48,
      maxDistance: 2.1,
      bounds: {
        minX: sampleDoor4F.x + 0.16,
        maxX: sampleDoor4F.x + 0.28,
        minY: 0.04,
        maxY: 0.2,
        minZ: sampleDoor4F.z + 0.42,
        maxZ: sampleDoor4F.z + 0.54,
      },
    },
    {
      id: 'wardrobe-near',
      kind: 'wardrobe',
      x: sampleDoor4F.x + 1.05,
      y: 1.15,
      z: sampleDoor4F.z + 0.4,
      maxDistance: 1.95,
      bounds: {
        minX: sampleDoor4F.x + 0.55,
        maxX: sampleDoor4F.x + 1.55,
        minY: 0,
        maxY: 2.25,
        minZ: sampleDoor4F.z + 0.05,
        maxZ: sampleDoor4F.z + 0.75,
      },
    },
  ];

  // Environment dynamics pools (4F, 5F, 6F)
  const envDetails4F = generateFloorEnvDetails(floor4);
  const envDetails5F = generateFloorEnvDetails(floor5);
  const envDetails6F = generateFloorEnvDetails(floor6);
  const particlePool4F = createFloorParticlePool(floor4, envDetails4F);
  const particlePool5F = createFloorParticlePool(floor5, envDetails5F);
  const particlePool6F = createFloorParticlePool(floor6, envDetails6F);

  const lampSprings4F = floor4.lamps.map((l, idx) =>
    createPendulumState(l.id, l.x, l.z, idx * 0.73)
  );
  const cableSprings4F = envDetails4F.cables
    .filter((c) => c.sways)
    .map((c) => createPendulumState(c.id, c.midX, c.midZ, c.phaseOffset, { stiffness: 12.2, damping: 1.4 }));

  // Ghost states
  const ghostPursuing4F: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    x: ghostStart4F.x,
    z: ghostStart4F.z,
    yaw: 0,
    peekAmount: 1,
    opacity: 0.98,
    timerSec: 12,
  };
  const ghostCornerPeek4F: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'corner_peek',
    anchorId: floor4.ghostAnchors[0]?.id ?? null,
    x: floor4.ghostAnchors[0]?.peekX ?? 0,
    z: floor4.ghostAnchors[0]?.peekZ ?? 0,
    yaw: 0,
    peekAmount: 0.8,
    opacity: 0.95,
    timerSec: 6,
  };

  const dustAttrs = generateDustParticleAttributes(DUST_PARTICLE_COUNT);
  const dustPoints = Array.from({ length: dustAttrs.count }, (_, i) => ({
    x: dustAttrs.positions[i * 3],
    y: dustAttrs.positions[i * 3 + 1],
    z: dustAttrs.positions[i * 3 + 2],
  }));

  return {
    floor1,
    floor2,
    floor4,
    floor5,
    floor6,
    openDoors2F,
    openDoors4F,
    openableDoors4F,
    blockedDoors4F,
    doorAngles2F,
    doorAngles4F,
    meterAngles4F,
    colliders2F,
    colliders4F,
    sightBlockers4F,
    player4F,
    ghostStart4F,
    start2F,
    goal2F,
    sampleDoor4F,
    focusView4F,
    focusTargets4F,
    envDetails4F,
    envDetails5F,
    envDetails6F,
    particlePool4F,
    particlePool5F,
    particlePool6F,
    lampSprings4F,
    cableSprings4F,
    ghostPursuing4F,
    ghostCornerPeek4F,
    dustPoints,
  };
}

function main(): void {
  // 1. Cold floor compilation benchmark (1F..7F, before compiledCache is populated)
  const coldCompiles: ColdCompileResult[] = [];
  const floors: CompiledFloorData[] = [];

  for (let f = 1; f <= 7; f++) {
    const heapBefore = process.memoryUsage().heapUsed;
    const t0 = process.hrtime.bigint();
    const compiled = compileFloorLayout(f);
    const elapsedNs = process.hrtime.bigint() - t0;
    const heapAfter = process.memoryUsage().heapUsed;
    floors.push(compiled);

    const activeCols = buildActiveFloorColliders(compiled, new Set(), null, false);
    coldCompiles.push({
      floor: f,
      grid: `${compiled.gridCols}x${compiled.gridRows}`,
      slabs: compiled.slabs.length,
      walls: compiled.walls.length,
      staticWallColliders: compiled.staticWallColliders.length,
      doors: compiled.doors.length,
      wardrobes: compiled.wardrobes.length,
      ghostAnchors: compiled.ghostAnchors.length,
      activeColliders: activeCols.length,
      coldMs: Number((Number(elapsedNs) / 1_000_000).toFixed(3)),
      heapDeltaKiB: Number(((heapAfter - heapBefore) / 1024).toFixed(1)),
    });
  }

  const fx = buildBenchFixtures(floors);
  const results: BenchResult[] = [];

  // 2. Floor Layout, Furniture & Dynamic Colliders
  results.push(
    runBench(
      'buildActiveFloorColliders (2F 13x13)',
      'colliders',
      () =>
        buildActiveFloorColliders(
          fx.floor2,
          fx.openDoors2F,
          null,
          false,
          fx.doorAngles2F,
          { stair: 0, entrance: 0, meters: {}, meterMirrors: {} }
        ),
      { warmup: 200, samples: 200, batchSize: 10, notes: `${fx.colliders2F.length} AABBs` }
    )
  );

  results.push(
    runBench(
      'buildActiveFloorColliders (4F 13x13)',
      'colliders',
      () =>
        buildActiveFloorColliders(
          fx.floor4,
          fx.openDoors4F,
          null,
          false,
          fx.doorAngles4F,
          { stair: 0.35, entrance: 0, meters: fx.meterAngles4F, meterMirrors: {} }
        ),
      { warmup: 200, samples: 200, batchSize: 10, notes: `${fx.colliders4F.length} AABBs` }
    )
  );

  results.push(
    runBench(
      'buildFloorFurnitureColliders (2F 13x13)',
      'colliders',
      () => buildFloorFurnitureColliders(2),
      { warmup: 200, samples: 200, batchSize: 20 }
    )
  );

  results.push(
    runBench(
      'buildFloorFurnitureColliders (4F 13x13)',
      'colliders',
      () => buildFloorFurnitureColliders(4),
      { warmup: 200, samples: 200, batchSize: 20 }
    )
  );

  // 3. 2D Circle-vs-AABB Collision (60Hz player + ghost)
  let moveStepCounter = 0;
  results.push(
    runBench(
      'resolveCircleWallCollision (2F full, walk)',
      'physics',
      () => {
        moveStepCounter = (moveStepCounter + 1) & 15;
        const ox = fx.floor2.spawn.x + (moveStepCounter - 8) * 0.01;
        const oz = fx.floor2.spawn.z;
        return resolveCircleWallCollision(ox, oz, 0.044, -0.044, PLAYER_RADIUS, fx.colliders2F);
      },
      { warmup: 500, samples: 260, batchSize: 20, notes: `${fx.colliders2F.length} colliders, 1 substep` }
    )
  );

  results.push(
    runBench(
      'resolveCircleWallCollision (4F full, sprint)',
      'physics',
      () => {
        moveStepCounter = (moveStepCounter + 1) & 15;
        const ox = fx.player4F.x + (moveStepCounter - 8) * 0.01;
        const oz = fx.player4F.z;
        // 4.1 m/s * 0.05s = 0.205m -> 2 substeps
        return resolveCircleWallCollision(ox, oz, -0.145, -0.145, PLAYER_RADIUS, fx.colliders4F);
      },
      { warmup: 500, samples: 260, batchSize: 20, notes: `${fx.colliders4F.length} colliders, 2 substeps` }
    )
  );

  results.push(
    runBench(
      'resolveCircleWallCollision (4F full, 60Hz walk)',
      'physics',
      () =>
        resolveCircleWallCollision(
          fx.player4F.x,
          fx.player4F.z,
          -0.044,
          0.012,
          PLAYER_RADIUS,
          fx.colliders4F
        ),
      { warmup: 500, samples: 260, batchSize: 20, notes: `${fx.colliders4F.length} colliders, 1 substep` }
    )
  );

  // 4. Location & Proximity Lookups
  results.push(
    runBench(
      'detectFloorLocationName (4F)',
      'queries',
      () => detectFloorLocationName(fx.floor4, fx.player4F.x, fx.player4F.z),
      { warmup: 1000, samples: 240, batchSize: 100 }
    )
  );

  const emptyCollectedKeys = new Set<string>();
  results.push(
    runBench(
      'findNearest* bundle (door/key/breaker/wardrobe/meter/resDoor, 4F)',
      'queries',
      () => {
        const d = findNearestDoor(fx.floor4, fx.player4F.x, fx.player4F.z);
        const k = findNearestKey(fx.floor4, fx.player4F.x, fx.player4F.z, emptyCollectedKeys);
        const b = findNearbyBreaker(fx.floor4, fx.player4F.x, fx.player4F.z);
        const w = findNearestWardrobe(fx.floor4, fx.player4F.x, fx.player4F.z);
        const m = findNearestMeterBox(fx.player4F.x, fx.player4F.z, fx.floor4.meters);
        const r = findNearestResidentDoorOnFloor(fx.floor4, fx.player4F.x, fx.player4F.z);
        return d || k || b || w || m || r;
      },
      { warmup: 500, samples: 240, batchSize: 50 }
    )
  );

  // 5. Door Geometry Hot Helpers (called per frame during swing & ghost checks)
  const sampleDoorGeo = compiledDoorGeometry(fx.sampleDoor4F);
  results.push(
    runBench(
      'doorGeometry.buildDoorLeafAabbs (6 segs)',
      'doorGeo',
      () => buildDoorLeafAabbs(sampleDoorGeo, 0.85, 6),
      { warmup: 500, samples: 240, batchSize: 30 }
    )
  );

  results.push(
    runBench(
      'doorGeometry.computeDoorGap',
      'doorGeo',
      () => computeDoorGap(sampleDoorGeo, 1.65),
      { warmup: 500, samples: 240, batchSize: 50 }
    )
  );

  results.push(
    runBench(
      'doorGeometry.isPointInDoorSweep (open 1.68 rad)',
      'doorGeo',
      () =>
        isPointInDoorSweep(
          sampleDoorGeo,
          fx.sampleDoor4F.x + 2.5,
          fx.sampleDoor4F.z + 2.5,
          1.68,
          PLAYER_RADIUS
        ),
      { warmup: 300, samples: 200, batchSize: 10, notes: 'worst-case 28 steps x 4 segs' }
    )
  );

  results.push(
    runBench(
      'getGhostPassableDoorIds equivalent (4F 7 doors)',
      'doorGeo',
      () => {
        const passable = new Set<string>();
        for (const door of fx.floor4.doors) {
          const angle = fx.doorAngles4F[door.id] ?? 0;
          const geo = compiledDoorGeometry(door);
          if (
            !isDoorPassable(
              geo,
              angle,
              GHOST_COLLISION_RADIUS,
              GHOST_CONFIG.doorGapClearance,
              GHOST_CONFIG.doorOpenAngleTolerance
            )
          ) {
            continue;
          }
          if (isPointInDoorGap(geo, angle, fx.player4F.x, fx.player4F.z, PLAYER_RADIUS)) continue;
          passable.add(door.id);
        }
        return passable;
      },
      { warmup: 400, samples: 220, batchSize: 30 }
    )
  );

  // 6. Ghost AI & BFS Pathfinding (60Hz during active encounters)
  results.push(
    runBench(
      'findGhostGridPath (2F 13x13 cross-floor BFS)',
      'ghost',
      () =>
        findGhostGridPath(
          fx.start2F.x,
          fx.start2F.z,
          fx.goal2F.x,
          fx.goal2F.z,
          fx.floor2,
          fx.openDoors2F,
          new Set(fx.floor2.doors.map((d) => d.id)),
          fx.doorAngles2F
        ),
      { warmup: 200, samples: 200, batchSize: 10, notes: '13x13 = 169 cells' }
    )
  );

  results.push(
    runBench(
      'findGhostGridPath (4F 13x13 cross-floor BFS)',
      'ghost',
      () =>
        findGhostGridPath(
          fx.ghostStart4F.x,
          fx.ghostStart4F.z,
          fx.player4F.x,
          fx.player4F.z,
          fx.floor4,
          fx.openDoors4F,
          fx.openableDoors4F,
          fx.doorAngles4F,
          fx.blockedDoors4F
        ),
      { warmup: 200, samples: 200, batchSize: 10, notes: '13x13 = 169 cells, 7 doors' }
    )
  );

  results.push(
    runBench(
      'hasLineOfSight2D (4F walls, radius=0)',
      'ghost',
      () =>
        hasLineOfSight2D(
          fx.player4F.x,
          fx.player4F.z,
          fx.player4F.x - 4.0,
          fx.player4F.z,
          fx.floor4.staticWallColliders,
          0
        ),
      { warmup: 500, samples: 240, batchSize: 30, notes: `${fx.floor4.staticWallColliders.length} walls, clear ray` }
    )
  );

  results.push(
    runBench(
      'hasLineOfSight2D (4F allColliders, radius=0.34)',
      'ghost',
      () =>
        hasLineOfSight2D(
          fx.player4F.x,
          fx.player4F.z,
          fx.player4F.x - 4.0,
          fx.player4F.z,
          fx.colliders4F,
          GHOST_COLLISION_RADIUS
        ),
      { warmup: 400, samples: 240, batchSize: 20, notes: `${fx.colliders4F.length} AABBs, allocates inflated Aabb2D per box` }
    )
  );

  const peekRng = makeDeterministicRng(404);
  results.push(
    runBench(
      'pickCornerPeekAnchor (4F, 17 anchors)',
      'ghost',
      () =>
        pickCornerPeekAnchor(
          fx.player4F.x,
          fx.player4F.z,
          fx.player4F.yaw,
          null,
          peekRng,
          fx.floor4.ghostAnchors,
          fx.floor4.staticWallColliders
        ),
      { warmup: 300, samples: 220, batchSize: 20, notes: `${fx.floor4.ghostAnchors.length} anchors` }
    )
  );

  const stepRng = makeDeterministicRng(1999);
  const ghostPursuitInput: GhostStepInput = {
    playerX: fx.player4F.x,
    playerZ: fx.player4F.z,
    playerYaw: fx.player4F.yaw,
    playerPitch: -0.04,
    flashlightOn: true,
    batteryPercent: 75,
    corridorElapsedSec: 42,
    dt: 1 / 60,
    rng: stepRng,
    wallColliders: fx.floor4.staticWallColliders,
    allColliders: fx.colliders4F,
    cornerAnchors: fx.floor4.ghostAnchors,
    isPlayerHidden: false,
    floorNumber: 4,
    isPlayerSprinting: true,
    isHoldingBreath: false,
    navFloor: fx.floor4,
    openDoorIds: fx.openDoors4F,
    openableDoorIds: fx.openableDoors4F,
    blockedDoorIds: fx.blockedDoors4F,
    doorAngles: fx.doorAngles4F,
  };

  results.push(
    runBench(
      'stepGhostBehavior (4F pursuing, 60Hz tick)',
      'ghost',
      () => stepGhostBehavior(fx.ghostPursuing4F, ghostPursuitInput),
      { warmup: 200, samples: 200, batchSize: 10, notes: 'BFS + LOS(r=0.34) + collision + gaze + beam' }
    )
  );

  results.push(
    runBench(
      'stepGhostBehavior (4F corner_peek, 60Hz tick)',
      'ghost',
      () => stepGhostBehavior(fx.ghostCornerPeek4F, ghostPursuitInput),
      { warmup: 300, samples: 220, batchSize: 20 }
    )
  );

  // 7. Crosshair 3D Interaction Focus (60Hz)
  results.push(
    runBench(
      'rankFocusedInteractions (6 targets w/ 3D bounds)',
      'interaction',
      () => rankFocusedInteractions(fx.focusView4F, fx.focusTargets4F),
      { warmup: 500, samples: 240, batchSize: 40 }
    )
  );

  results.push(
    runBench(
      'isRayOccludedByBlockers (4F sightBlockers, unoccluded)',
      'interaction',
      () => isRayOccludedByBlockers(fx.focusView4F, 1.35, fx.sightBlockers4F),
      { warmup: 400, samples: 240, batchSize: 20, notes: `${fx.sightBlockers4F.length} blockers, full scan` }
    )
  );

  results.push(
    runBench(
      'interactionFocus full door check (rank + filter + occlude)',
      'interaction',
      () => {
        const ranked = rankFocusedInteractions(fx.focusView4F, fx.focusTargets4F);
        for (const candidate of ranked) {
          const blockers =
            candidate.target.kind === 'door'
              ? fx.sightBlockers4F.filter(
                  (box) => !box.id.startsWith(`door-leaf-col-${candidate.target.id}-`)
                )
              : fx.sightBlockers4F;
          if (!isRayOccludedByBlockers(fx.focusView4F, candidate.rayDistance, blockers)) {
            return candidate.target;
          }
        }
        return null;
      },
      { warmup: 300, samples: 220, batchSize: 15, notes: 'Legacy baseline path (external .filter)' }
    )
  );

  results.push(
    runBench(
      'interactionFocus full door check (ignoreIdPrefix)',
      'interaction',
      () => {
        const ranked = rankFocusedInteractions(fx.focusView4F, fx.focusTargets4F);
        for (const candidate of ranked) {
          const ignorePrefix =
            candidate.target.kind === 'door'
              ? `door-leaf-col-${candidate.target.id}-`
              : undefined;
          if (
            !isRayOccludedByBlockers(
              fx.focusView4F,
              candidate.rayDistance,
              fx.sightBlockers4F,
              0.03,
              ignorePrefix
            )
          ) {
            return candidate.target;
          }
        }
        return null;
      },
      { warmup: 300, samples: 220, batchSize: 30, notes: 'Production Corridor3DScene path (zero .filter copy)' }
    )
  );

  // 8. Environment Dynamics (60Hz particles & springs + floor swap generation)
  let simTime = 10.0;
  results.push(
    runBench(
      'stepFloorParticles (5F joss/smoke/moths/drips)',
      'environment',
      () => {
        simTime += 1 / 60;
        stepFloorParticles(fx.particlePool5F, 1 / 60, simTime, 0, 0, 2.6, 0.4);
        return fx.particlePool5F.totalInstanceCount;
      },
      { warmup: 400, samples: 240, batchSize: 20, notes: `${fx.particlePool5F.totalInstanceCount} particles` }
    )
  );

  results.push(
    runBench(
      'stepFloorParticles (6F embers/flakes/moths)',
      'environment',
      () => {
        simTime += 1 / 60;
        stepFloorParticles(fx.particlePool6F, 1 / 60, simTime, 0, 0, 2.6, 0.4);
        return fx.particlePool6F.totalInstanceCount;
      },
      { warmup: 400, samples: 240, batchSize: 20, notes: `${fx.particlePool6F.totalInstanceCount} particles` }
    )
  );

  results.push(
    runBench(
      'stepPendulumSprings (4F lamps + cables)',
      'environment',
      () => {
        simTime += 1 / 60;
        stepPendulumSprings(fx.lampSprings4F, simTime, 1 / 60, 0.65, fx.player4F.x, fx.player4F.z, 3.2);
        stepPendulumSprings(fx.cableSprings4F, simTime, 1 / 60, 0.75, fx.player4F.x, fx.player4F.z, 3.2);
        return fx.lampSprings4F.length + fx.cableSprings4F.length;
      },
      {
        warmup: 500,
        samples: 240,
        batchSize: 40,
        notes: `${fx.lampSprings4F.length} lamps + ${fx.cableSprings4F.length} cables`,
      }
    )
  );

  results.push(
    runBench(
      'generateFloorEnvDetails (4F 13x13, floor swap)',
      'environment',
      () => generateFloorEnvDetails(fx.floor4),
      { warmup: 100, samples: 160, batchSize: 5 }
    )
  );

  results.push(
    runBench(
      'createFloorParticlePool (5F, floor swap)',
      'environment',
      () => createFloorParticlePool(fx.floor5, fx.envDetails5F),
      { warmup: 100, samples: 160, batchSize: 5 }
    )
  );

  // 9. Flashlight Kinematics & Dust (60Hz)
  let flashState = createInitialFlashlightState(0, 0, true);
  results.push(
    runBench(
      'stepFlashlightKinematics + computeFlashlightTransition',
      'flashlight',
      () => {
        simTime += 1 / 60;
        const out = stepFlashlightKinematics(flashState, {
          targetYaw: Math.sin(simTime * 0.7),
          targetPitch: -0.05,
          walkPhase: simTime * 4.0,
          isMoving: true,
          elapsedSec: simTime,
          dt: 1 / 60,
          effectiveOn: true,
          heartbeatTension: 0.68,
          reducedMotion: false,
        });
        flashState = out.state;
        return computeFlashlightTransition({
          effectiveOn: true,
          warmupFactor: out.warmupFactor,
          liveIntensityMultiplier: 0.9,
          liveRangeMultiplier: 0.95,
          liveWarmthShift: 0.2,
          lastLitIntensityMultiplier: 0.9,
          lastLitRangeMultiplier: 0.95,
          lastLitWarmthShift: 0.2,
          flickerScale: 1.0,
        });
      },
      { warmup: 1000, samples: 240, batchSize: 100 }
    )
  );

  results.push(
    runBench(
      'generateDustParticleAttributes (420 motes)',
      'flashlight',
      () => generateDustParticleAttributes(DUST_PARTICLE_COUNT),
      { warmup: 150, samples: 180, batchSize: 10 }
    )
  );

  const flashOrigin = { x: 0, y: 1.42, z: 3.0 };
  const flashDir = { x: 0, y: -0.05, z: -1 };
  const cosOuter = Math.cos(Math.PI / 3.9);
  const cosInner = Math.cos(Math.PI / 9.5);
  results.push(
    runBench(
      'computeDustBeamIllumination (420 motes CPU ref)',
      'flashlight',
      () => {
        let sum = 0;
        for (let i = 0; i < fx.dustPoints.length; i++) {
          sum += computeDustBeamIllumination(
            fx.dustPoints[i],
            flashOrigin,
            flashDir,
            cosOuter,
            cosInner,
            13.5,
            1.0
          );
        }
        return sum;
      },
      { warmup: 200, samples: 200, batchSize: 10 }
    )
  );

  // 10. Synthesize 60Hz Core Engine Frame Budgets
  const byName = new Map(results.map((r) => [r.name, r]));
  const buildBudget = (
    scenario: string,
    specs: { label: string; benchName: string; callsPerFrame: number }[]
  ): FrameBudgetSummary => {
    const components: FrameBudgetComponent[] = specs.map((sp) => {
      const b = byName.get(sp.benchName)!;
      return {
        label: sp.label,
        benchName: sp.benchName,
        callsPerFrame: sp.callsPerFrame,
        p50Us: Number((b.p50Us * sp.callsPerFrame).toFixed(3)),
        p95Us: Number((b.p95Us * sp.callsPerFrame).toFixed(3)),
        allocBytesPerFrame: Math.round(((b.allocKiBPer1k * 1024) / 1000) * sp.callsPerFrame),
      };
    });
    const totalP50Us = Number(components.reduce((s, c) => s + c.p50Us, 0).toFixed(2));
    const totalP95Us = Number(components.reduce((s, c) => s + c.p95Us, 0).toFixed(2));
    const totalAllocBytes = components.reduce((s, c) => s + c.allocBytesPerFrame, 0);
    const frameBudgetUs = 16_666.67;
    return {
      scenario,
      totalP50Us,
      totalP95Us,
      budgetPctAt60HzP50: Number(((totalP50Us / frameBudgetUs) * 100).toFixed(2)),
      budgetPctAt60HzP95: Number(((totalP95Us / frameBudgetUs) * 100).toFixed(2)),
      allocKiBPerFrame: Number((totalAllocBytes / 1024).toFixed(2)),
      allocMiBPerSecAt60Hz: Number(((totalAllocBytes * 60) / (1024 * 1024)).toFixed(2)),
      components,
    };
  };

  const steadyPursuitSpecs = [
    { label: 'Player wall collision (4F 60Hz)', benchName: 'resolveCircleWallCollision (4F full, 60Hz walk)', callsPerFrame: 1 },
    { label: 'Location detection (4F)', benchName: 'detectFloorLocationName (4F)', callsPerFrame: 1 },
    { label: 'Ghost passable doors (4F)', benchName: 'getGhostPassableDoorIds equivalent (4F 7 doors)', callsPerFrame: 1 },
    { label: 'Ghost AI pursuing tick (4F)', benchName: 'stepGhostBehavior (4F pursuing, 60Hz tick)', callsPerFrame: 1 },
    { label: 'Crosshair 3D focus + LOS (main + resident)', benchName: 'interactionFocus full door check (rank + filter + occlude)', callsPerFrame: 2 },
    { label: 'Environment particles (5F)', benchName: 'stepFloorParticles (5F joss/smoke/moths/drips)', callsPerFrame: 1 },
    { label: 'Pendulum springs (lamps + cables)', benchName: 'stepPendulumSprings (4F lamps + cables)', callsPerFrame: 1 },
    { label: 'Flashlight kinematics + transition', benchName: 'stepFlashlightKinematics + computeFlashlightTransition', callsPerFrame: 1 },
  ];

  const doorSwingPursuitSpecs = [
    ...steadyPursuitSpecs,
    { label: 'Collider rebuild (player + ghost cache miss)', benchName: 'buildActiveFloorColliders (4F 13x13)', callsPerFrame: 2 },
    { label: 'Sight blockers door leaves rebuild (7 doors)', benchName: 'doorGeometry.buildDoorLeafAabbs (6 segs)', callsPerFrame: 7 },
    { label: 'Door close-guard sweep check (player + ghost)', benchName: 'doorGeometry.isPointInDoorSweep (open 1.68 rad)', callsPerFrame: 2 },
  ];

  const prodSteadyPursuitSpecs = [
    { label: 'Player wall collision (4F 60Hz)', benchName: 'resolveCircleWallCollision (4F full, 60Hz walk)', callsPerFrame: 1 },
    { label: 'Location detection (4F)', benchName: 'detectFloorLocationName (4F)', callsPerFrame: 1 },
    { label: 'Ghost passable doors (4F)', benchName: 'getGhostPassableDoorIds equivalent (4F 7 doors)', callsPerFrame: 1 },
    { label: 'Ghost AI pursuing tick (4F)', benchName: 'stepGhostBehavior (4F pursuing, 60Hz tick)', callsPerFrame: 1 },
    { label: 'Crosshair 3D focus + LOS (ignoreIdPrefix)', benchName: 'interactionFocus full door check (ignoreIdPrefix)', callsPerFrame: 2 },
    { label: 'Environment particles (5F)', benchName: 'stepFloorParticles (5F joss/smoke/moths/drips)', callsPerFrame: 1 },
    { label: 'Pendulum springs (lamps + cables)', benchName: 'stepPendulumSprings (4F lamps + cables)', callsPerFrame: 1 },
    { label: 'Flashlight kinematics + transition', benchName: 'stepFlashlightKinematics + computeFlashlightTransition', callsPerFrame: 1 },
  ];

  const prodDoorSwingPursuitSpecs = [
    ...prodSteadyPursuitSpecs,
    { label: 'Collider rebuild (merged player+ghost cache)', benchName: 'buildActiveFloorColliders (4F 13x13)', callsPerFrame: 1 },
    { label: 'Sight blockers door leaves rebuild (7 doors)', benchName: 'doorGeometry.buildDoorLeafAabbs (6 segs)', callsPerFrame: 7 },
    { label: 'Door close-guard sweep check (player + ghost)', benchName: 'doorGeometry.isPointInDoorSweep (open 1.68 rad)', callsPerFrame: 2 },
  ];

  const frameBudgets = [
    buildBudget('A. Steady 60Hz Pursuit Frame (4F 13x13, static doors)', steadyPursuitSpecs),
    buildBudget('B. Worst-Case 60Hz Pursuit + Swinging Door Frame (4F 13x13)', doorSwingPursuitSpecs),
    buildBudget('C. Production 60Hz Steady Pursuit (ignoreIdPrefix)', prodSteadyPursuitSpecs),
    buildBudget('D. Production 60Hz Swinging Door (merged cache + ignoreIdPrefix)', prodDoorSwingPursuitSpecs),
  ];

  const payload = {
    meta: {
      nodeVersion: process.version,
      platform: `${process.platform}/${process.arch}`,
      timestamp: new Date().toISOString(),
      gcExposed: typeof (globalThis as { gc?: unknown }).gc === 'function',
      sinkCheck: sink,
    },
    coldCompiles,
    benchmarks: results,
    frameBudgets,
  };

  if (JSON_MODE) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return;
  }

  // Pretty console tables
  console.log('\n=== Xingfuli 404 Core Engine Benchmark Baseline ===');
  console.log(
    `Runtime: Node ${payload.meta.nodeVersion} (${payload.meta.platform}) | gcExposed=${payload.meta.gcExposed}`
  );

  console.log('\n[1] Cold compileFloorLayout (1F–7F)');
  console.table(coldCompiles);

  console.log('\n[2] Warmed Hot-Path Microbenchmarks');
  console.table(
    results.map((r) => ({
      Name: r.name,
      Cat: r.category,
      'ops/s': r.opsPerSec.toLocaleString('en-US'),
      'p50 (µs)': r.p50Us,
      'p95 (µs)': r.p95Us,
      'p99 (µs)': r.p99Us,
      'Alloc (KiB/1k)': r.allocKiBPer1k,
    }))
  );

  console.log('\n[3] Synthetic 60Hz Core Engine CPU & GC Budget (16,667 µs = 100%)');
  for (const fb of frameBudgets) {
    console.log(
      `\n--- ${fb.scenario} ---\n` +
        `Total p50: ${fb.totalP50Us} µs (${fb.budgetPctAt60HzP50}% of 60Hz) | ` +
        `p95: ${fb.totalP95Us} µs (${fb.budgetPctAt60HzP95}% of 60Hz) | ` +
        `Alloc: ${fb.allocKiBPerFrame} KiB/frame (${fb.allocMiBPerSecAt60Hz} MiB/s @ 60Hz)`
    );
    console.table(
      fb.components.map((c) => ({
        Component: c.label,
        Calls: c.callsPerFrame,
        'p50 (µs)': c.p50Us,
        'p95 (µs)': c.p95Us,
        'Share (p50)': `${((c.p50Us / Math.max(0.001, fb.totalP50Us)) * 100).toFixed(1)}%`,
        'Alloc (B/f)': c.allocBytesPerFrame,
      }))
    );
  }
}

main();
