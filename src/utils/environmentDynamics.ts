import { CELL_SIZE, type CompiledFloorData } from './buildingLayouts';
import { FLOOR_HEIGHT } from './floorLayout';

/**
 * Pure environment detail placement, damped pendulum physics, and per-floor
 * InstancedMesh folklore particle dynamics (zero DOM / WebGL dependencies).
 */

export interface CableSpanSpec {
  id: string;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  sag: number;
  /** Whether this hanging span swings dynamically under wind & stomp impulses */
  sways: boolean;
  /** Horizontal perpendicular swing axis unit vector (for lateral pendulum rotation) */
  midX: number;
  midZ: number;
  axisAngleY: number;
  spanLength: number;
  phaseOffset: number;
}

export interface PipeRunSpec {
  id: string;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  radius: number;
  clampPositions: readonly { x: number; y: number; z: number }[];
}

export interface CobwebSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Diagonal facing angle pointing inward from the 90-degree solid-wall corner */
  rotY: number;
  size: number;
}

export interface IncenseSourceSpec {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface DripSourceSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  periodSec: number;
  phaseSec: number;
}

export interface FloorEnvDetailLayout {
  floorNumber: number;
  cables: readonly CableSpanSpec[];
  pipes: readonly PipeRunSpec[];
  cobwebs: readonly CobwebSpec[];
  incenseSources: readonly IncenseSourceSpec[];
  dripSources: readonly DripSourceSpec[];
}

export type FloorParticleLayerKind =
  | 'moths'
  | 'drips'
  | 'splashes'
  | 'flakes'
  | 'joss_paper'
  | 'incense_smoke'
  | 'embers';

export interface FloorParticleProfile {
  floorNumber: number;
  mothCount: number;
  dripCount: number;
  splashCount: number;
  flakeCount: number;
  flakeTintHex: number;
  jossPaperCount: number;
  jossPaperWindy: boolean;
  incenseSmokeCount: number;
  emberCount: number;
  windBaseStrength: number;
}

export interface PendulumSpringState {
  id: string;
  x: number;
  z: number;
  angleX: number;
  angleZ: number;
  velX: number;
  velZ: number;
  phaseOffset: number;
  stiffness: number;
  damping: number;
  maxAngle: number;
}

export interface MothParticle {
  homeX: number;
  homeY: number;
  homeZ: number;
  orbitRadius: number;
  orbitSpeed: number;
  phase: number;
  x: number;
  y: number;
  z: number;
  scatterVx: number;
  scatterVy: number;
  scatterVz: number;
  scale: number;
  wingPhase: number;
}

export interface DripParticle {
  sourceX: number;
  sourceY: number;
  sourceZ: number;
  y: number;
  vy: number;
  splashTimer: number;
  splashDuration: number;
  activeSplash: boolean;
  waitTimer: number;
  periodSec: number;
}

export interface SplashRingParticle {
  x: number;
  z: number;
  age: number;
  life: number;
  maxScale: number;
  speed: number;
}

export interface FlakeParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  resting: boolean;
  homeX: number;
  homeZ: number;
}

export interface JossPaperParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  resting: boolean;
  flutterPhase: number;
  homeX: number;
  homeZ: number;
}

export interface SmokePuffParticle {
  sourceX: number;
  sourceY: number;
  sourceZ: number;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  swirlPhase: number;
  scale: number;
  opacity: number;
}

export interface EmberParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  phase: number;
  homeX: number;
  homeZ: number;
}

export interface FloorParticlePool {
  floorNumber: number;
  profile: FloorParticleProfile;
  moths: MothParticle[];
  drips: DripParticle[];
  splashes: SplashRingParticle[];
  flakes: FlakeParticle[];
  jossPapers: JossPaperParticle[];
  smokePuffs: SmokePuffParticle[];
  embers: EmberParticle[];
  totalInstanceCount: number;
}

function createSeededRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isSolidWallCell(grid: readonly string[], col: number, row: number): boolean {
  if (row < 0 || row >= grid.length) return true;
  const line = grid[row];
  if (!line || col < 0 || col >= line.length) return true;
  return line[col] === '#';
}

function isCoveredCorridorChar(ch: string | undefined): boolean {
  return ch === '.' || ch === 'S' || ch === 'X';
}

/**
 * Tailored per-floor InstancedMesh folklore particle allocations (restrained realistic density).
 */
export function getFloorParticleProfile(floorNumber: number): FloorParticleProfile {
  switch (floorNumber) {
    case 1:
      return {
        floorNumber,
        mothCount: 24,
        dripCount: 16,
        splashCount: 0,
        flakeCount: 0,
        flakeTintHex: 0x9b9888,
        jossPaperCount: 0,
        jossPaperWindy: false,
        incenseSmokeCount: 0,
        emberCount: 0,
        windBaseStrength: 0.32,
      };
    case 2:
      return {
        floorNumber,
        mothCount: 26,
        dripCount: 22,
        splashCount: 0,
        flakeCount: 0,
        flakeTintHex: 0x879682,
        jossPaperCount: 0,
        jossPaperWindy: false,
        incenseSmokeCount: 0,
        emberCount: 0,
        windBaseStrength: 0.42,
      };
    case 3:
      return {
        floorNumber,
        mothCount: 0,
        dripCount: 0,
        splashCount: 64,
        flakeCount: 32,
        flakeTintHex: 0x7c8f88,
        jossPaperCount: 0,
        jossPaperWindy: false,
        incenseSmokeCount: 0,
        emberCount: 0,
        windBaseStrength: 0.65,
      };
    case 4:
      return {
        floorNumber,
        mothCount: 0,
        dripCount: 0,
        splashCount: 0,
        flakeCount: 64,
        flakeTintHex: 0xb0a994,
        jossPaperCount: 0,
        jossPaperWindy: false,
        incenseSmokeCount: 0,
        emberCount: 0,
        windBaseStrength: 0.48,
      };
    case 5:
      return {
        floorNumber,
        mothCount: 0,
        dripCount: 0,
        splashCount: 0,
        flakeCount: 0,
        flakeTintHex: 0x9b9484,
        jossPaperCount: 92,
        jossPaperWindy: false,
        incenseSmokeCount: 36,
        emberCount: 0,
        windBaseStrength: 0.52,
      };
    case 6:
      return {
        floorNumber,
        mothCount: 0,
        dripCount: 0,
        splashCount: 0,
        flakeCount: 44,
        flakeTintHex: 0x2a2523,
        jossPaperCount: 0,
        jossPaperWindy: false,
        incenseSmokeCount: 0,
        emberCount: 72,
        windBaseStrength: 0.56,
      };
    default:
      // 7F Open Rooftop & Machine Rooms
      return {
        floorNumber,
        mothCount: 0,
        dripCount: 0,
        splashCount: 76,
        flakeCount: 0,
        flakeTintHex: 0x8ea0a8,
        jossPaperCount: 42,
        jossPaperWindy: true,
        incenseSmokeCount: 0,
        emberCount: 0,
        windBaseStrength: 1.15,
      };
  }
}

const CORNER_ROT_Y = [Math.PI * 0.25, -Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75] as const;
const SCRATCH_CORNERS = new Uint8Array(4);
let envScratchSlabIdx = new Int32Array(256);
let envScratchVisited = new Uint8Array(256);
let envScratchCandX = new Float64Array(128);
let envScratchCandZ = new Float64Array(128);
let envScratchCandRotY = new Float64Array(128);

function ensureEnvGridScratch(cellCount: number): void {
  if (cellCount > envScratchSlabIdx.length) {
    envScratchSlabIdx = new Int32Array(cellCount);
    envScratchVisited = new Uint8Array(cellCount);
  } else {
    envScratchSlabIdx.fill(0, 0, cellCount);
    envScratchVisited.fill(0, 0, cellCount);
  }
}

function ensureEnvCandScratch(needed: number): void {
  if (needed <= envScratchCandX.length) return;
  const nextCap = Math.max(needed, envScratchCandX.length * 2);
  const nx = new Float64Array(nextCap);
  const nz = new Float64Array(nextCap);
  const nr = new Float64Array(nextCap);
  nx.set(envScratchCandX);
  nz.set(envScratchCandZ);
  nr.set(envScratchCandRotY);
  envScratchCandX = nx;
  envScratchCandZ = nz;
  envScratchCandRotY = nr;
}

/**
 * Generates restrained, realistic 1999 wiring spans, wall-hugging iron pipes, ceiling L-corner
 * cobwebs, and floor-specific smoke/drip anchors strictly from the floor's 11x11 topology.
 */
export function generateFloorEnvDetails(floor: CompiledFloorData): FloorEnvDetailLayout {
  const rand = createSeededRng(floor.floorNumber * 9187 + 137);
  const cables: CableSpanSpec[] = [];
  const pipes: PipeRunSpec[] = [];
  const cobwebs: CobwebSpec[] = [];
  const incenseSources: IncenseSourceSpec[] = [];
  const dripSources: DripSourceSpec[] = [];

  const slabs = floor.slabs;
  const slabCount = slabs.length;
  const grid = floor.grid;
  let minCol = 0;
  let maxCol = -1;
  let minRow = 0;
  let maxRow = -1;
  const coveredCorridors: (typeof floor.slabs)[number][] = [];

  if (slabCount > 0) {
    minCol = slabs[0].col;
    maxCol = minCol;
    minRow = slabs[0].row;
    maxRow = minRow;
    for (let i = 0; i < slabCount; i++) {
      const s = slabs[i];
      if (s.col < minCol) minCol = s.col;
      if (s.col > maxCol) maxCol = s.col;
      if (s.row < minRow) minRow = s.row;
      if (s.row > maxRow) maxRow = s.row;
      if (s.hasCeiling && !s.isRoom && isCoveredCorridorChar(grid[s.row]?.[s.col])) {
        coveredCorridors.push(s);
      }
    }
  }

  const spanCols = maxCol >= minCol ? maxCol - minCol + 1 : 0;
  const spanRows = maxRow >= minRow ? maxRow - minRow + 1 : 0;
  const gridCells = spanCols * spanRows;
  if (gridCells > 0) {
    ensureEnvGridScratch(gridCells);
    for (let i = 0; i < slabCount; i++) {
      const s = slabs[i];
      envScratchSlabIdx[(s.row - minRow) * spanCols + (s.col - minCol)] = i + 1;
    }
  }

  // 1. Overhead hanging power cables along straight covered corridor runs (restrained: ~12–18 spans)
  let cableIdx = 0;

  for (let i = 0; i < coveredCorridors.length; i++) {
    const slab = coveredCorridors[i];
    const cellIdx = (slab.row - minRow) * spanCols + (slab.col - minCol);
    const parity = (slab.col + slab.row) % 2;

    // Horizontal run (+X)
    if ((envScratchVisited[cellIdx] & 1) === 0 && parity === 0) {
      const nextIdxPlus1 = slab.col < maxCol ? envScratchSlabIdx[cellIdx + 1] : 0;
      if (nextIdxPlus1 !== 0) {
        const next = slabs[nextIdxPlus1 - 1];
        if (next.hasCeiling && !next.isRoom) {
          envScratchVisited[cellIdx] |= 1;
          envScratchVisited[cellIdx + 1] |= 1;
          const lateralOffset = (rand() > 0.5 ? 1 : -1) * (0.58 + rand() * 0.28);
          const startX = slab.centerX - CELL_SIZE * 0.42;
          const endX = next.centerX + CELL_SIZE * 0.42;
          const z = slab.centerZ + lateralOffset;
          const startY = FLOOR_HEIGHT - 0.06;
          const sag = 0.15 + rand() * 0.09;
          cables.push({
            id: `cable-${floor.floorNumber}-${cableIdx}`,
            startX,
            startY,
            startZ: z,
            endX,
            endY: startY,
            endZ: z,
            sag,
            sways: cableIdx % 2 === 0,
            midX: (startX + endX) * 0.5,
            midZ: z,
            axisAngleY: 0,
            spanLength: Math.abs(endX - startX),
            phaseOffset: rand() * Math.PI * 2,
          });
          cableIdx++;
        }
      }
    }

    // Vertical run (+Z)
    if ((envScratchVisited[cellIdx] & 2) === 0 && parity === 1) {
      const nextIdxPlus1 = slab.row < maxRow ? envScratchSlabIdx[cellIdx + spanCols] : 0;
      if (nextIdxPlus1 !== 0) {
        const next = slabs[nextIdxPlus1 - 1];
        if (next.hasCeiling && !next.isRoom) {
          envScratchVisited[cellIdx] |= 2;
          envScratchVisited[cellIdx + spanCols] |= 2;
          const lateralOffset = (rand() > 0.5 ? 1 : -1) * (0.58 + rand() * 0.28);
          const startZ = slab.centerZ - CELL_SIZE * 0.42;
          const endZ = next.centerZ + CELL_SIZE * 0.42;
          const x = slab.centerX + lateralOffset;
          const startY = FLOOR_HEIGHT - 0.06;
          const sag = 0.15 + rand() * 0.09;
          cables.push({
            id: `cable-${floor.floorNumber}-${cableIdx}`,
            startX: x,
            startY,
            startZ,
            endX: x,
            endY: startY,
            endZ,
            sag,
            sways: cableIdx % 2 === 0,
            midX: x,
            midZ: (startZ + endZ) * 0.5,
            axisAngleY: Math.PI / 2,
            spanLength: Math.abs(endZ - startZ),
            phaseOffset: rand() * Math.PI * 2,
          });
          cableIdx++;
        }
      }
    }
  }

  // On 7F open rooftop, run a couple of restrained rooftop lightning / power cables between enclosed machine rooms
  if (floor.openSky && floor.rooms.length >= 2) {
    for (let i = 0; i < floor.rooms.length - 1; i++) {
      const rA = floor.rooms[i];
      const rB = floor.rooms[i + 1];
      const dist = Math.hypot(rB.centerX - rA.centerX, rB.centerZ - rA.centerZ);
      if (dist > 3.5 && dist < 24) {
        const y = FLOOR_HEIGHT - 0.12;
        cables.push({
          id: `cable-7f-roof-${i}`,
          startX: rA.centerX,
          startY: y,
          startZ: rA.centerZ,
          endX: rB.centerX,
          endY: y,
          endZ: rB.centerZ,
          sag: Math.min(0.45, dist * 0.03),
          sways: true,
          midX: (rA.centerX + rB.centerX) * 0.5,
          midZ: (rA.centerZ + rB.centerZ) * 0.5,
          axisAngleY: -Math.atan2(rB.centerZ - rA.centerZ, rB.centerX - rA.centerX),
          spanLength: dist,
          phaseOffset: rand() * Math.PI * 2,
        });
      }
    }
  }

  // 2. Wall-hugging cast-iron water/heating pipes along solid corridor/machine-room walls (high at y = 2.74m)
  let pipeIdx = 0;
  const pipeCandidates = floor.openSky
    ? floor.slabs.filter((s) => s.isRoom && s.hasCeiling)
    : coveredCorridors;

  const isPipeWallNeighbor = (slab: (typeof floor.slabs)[number], col: number, row: number): boolean => {
    if (isSolidWallCell(floor.grid, col, row)) return true;
    if (floor.openSky && slab.isRoom) {
      const myChar = floor.grid[slab.row]?.[slab.col];
      const nChar = floor.grid[row]?.[col];
      return Boolean(myChar && nChar !== myChar);
    }
    return false;
  };

  const pipeInset = CELL_SIZE * 0.5 - 0.22;
  for (const slab of pipeCandidates) {
    if (!floor.openSky && (slab.col * 3 + slab.row * 5) % 3 !== 0) continue;
    const nSolid = isPipeWallNeighbor(slab, slab.col, slab.row - 1);
    const sSolid = isPipeWallNeighbor(slab, slab.col, slab.row + 1);
    const wSolid = isPipeWallNeighbor(slab, slab.col - 1, slab.row);
    const eSolid = isPipeWallNeighbor(slab, slab.col + 1, slab.row);

    const pipeY = FLOOR_HEIGHT - 0.42;
    if (nSolid || sSolid) {
      const z = slab.centerZ + (nSolid ? -pipeInset : pipeInset);
      const x1 = slab.centerX - CELL_SIZE * 0.46;
      const x2 = slab.centerX + CELL_SIZE * 0.46;
      pipes.push({
        id: `pipe-${floor.floorNumber}-${pipeIdx++}`,
        startX: x1,
        startY: pipeY,
        startZ: z,
        endX: x2,
        endY: pipeY,
        endZ: z,
        radius: 0.034,
        clampPositions: [
          { x: slab.centerX - 0.85, y: pipeY, z },
          { x: slab.centerX + 0.85, y: pipeY, z },
        ],
      });
      if ((floor.floorNumber === 1 || floor.floorNumber === 2) && dripSources.length < 10) {
        dripSources.push({
          id: `drip-${floor.floorNumber}-${dripSources.length}`,
          x: slab.centerX + (rand() - 0.5) * 0.7,
          y: pipeY - 0.04,
          z: z + (nSolid ? 0.05 : -0.05),
          periodSec: 2.1 + rand() * 2.4,
          phaseSec: rand() * 3.0,
        });
      }
    } else if (wSolid || eSolid) {
      const x = slab.centerX + (wSolid ? -pipeInset : pipeInset);
      const z1 = slab.centerZ - CELL_SIZE * 0.46;
      const z2 = slab.centerZ + CELL_SIZE * 0.46;
      pipes.push({
        id: `pipe-${floor.floorNumber}-${pipeIdx++}`,
        startX: x,
        startY: pipeY,
        startZ: z1,
        endX: x,
        endY: pipeY,
        endZ: z2,
        radius: 0.034,
        clampPositions: [
          { x, y: pipeY, z: slab.centerZ - 0.85 },
          { x, y: pipeY, z: slab.centerZ + 0.85 },
        ],
      });
      if ((floor.floorNumber === 1 || floor.floorNumber === 2) && dripSources.length < 10) {
        dripSources.push({
          id: `drip-${floor.floorNumber}-${dripSources.length}`,
          x: x + (wSolid ? 0.05 : -0.05),
          y: pipeY - 0.04,
          z: slab.centerZ + (rand() - 0.5) * 0.7,
          periodSec: 2.2 + rand() * 2.4,
          phaseSec: rand() * 3.0,
        });
      }
    }
    if (pipes.length >= 16) break;
  }

  // 3. Restrained L-corner high ceiling cobwebs (y = 2.86m, strictly covered grid cells, never open sky or stair annex bay)
  const cobwebInset = CELL_SIZE * 0.5 - 0.34;
  let candCount = 0;

  for (let i = 0; i < slabCount; i++) {
    const slab = slabs[i];
    if (!slab.hasCeiling || slab.id.endsWith('-stair-bay') || slab.id.endsWith('-entrance-bay')) continue;

    const nSolid = isSolidWallCell(grid, slab.col, slab.row - 1);
    const sSolid = isSolidWallCell(grid, slab.col, slab.row + 1);
    const wSolid = isSolidWallCell(grid, slab.col - 1, slab.row);
    const eSolid = isSolidWallCell(grid, slab.col + 1, slab.row);

    let cornerCount = 0;
    if (nSolid && wSolid) SCRATCH_CORNERS[cornerCount++] = 0;
    if (nSolid && eSolid) SCRATCH_CORNERS[cornerCount++] = 1;
    if (sSolid && wSolid) SCRATCH_CORNERS[cornerCount++] = 2;
    if (sSolid && eSolid) SCRATCH_CORNERS[cornerCount++] = 3;

    if (cornerCount > 0) {
      const code = SCRATCH_CORNERS[Math.floor(rand() * cornerCount)];
      ensureEnvCandScratch(candCount + 1);
      envScratchCandX[candCount] = slab.centerX + ((code & 1) !== 0 ? cobwebInset : -cobwebInset);
      envScratchCandZ[candCount] = slab.centerZ + ((code & 2) !== 0 ? cobwebInset : -cobwebInset);
      envScratchCandRotY[candCount] = CORNER_ROT_Y[code];
      candCount++;
    }
  }

  // Deterministic Fisher-Yates shuffle then pick restrained count (up to 9 corners)
  for (let i = candCount - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tx = envScratchCandX[i];
    envScratchCandX[i] = envScratchCandX[j];
    envScratchCandX[j] = tx;
    const tz = envScratchCandZ[i];
    envScratchCandZ[i] = envScratchCandZ[j];
    envScratchCandZ[j] = tz;
    const tr = envScratchCandRotY[i];
    envScratchCandRotY[i] = envScratchCandRotY[j];
    envScratchCandRotY[j] = tr;
  }
  const targetCobwebs = Math.min(9, Math.max(candCount > 0 ? 4 : 0, Math.floor(candCount * 0.45)));
  const pickCount = Math.min(targetCobwebs, candCount);
  for (let i = 0; i < pickCount; i++) {
    cobwebs.push({
      id: `cobweb-${floor.floorNumber}-${cobwebs.length}`,
      x: envScratchCandX[i],
      y: FLOOR_HEIGHT - 0.32,
      z: envScratchCandZ[i],
      rotY: envScratchCandRotY[i],
      size: 0.56 + rand() * 0.24,
    });
  }

  // 4. 5F Mourning Hall Incense Smoke Emitters
  if (floor.floorNumber === 5) {
    // Immediate south mourning foyer incense brazier drift
    incenseSources.push({
      id: 'incense-5f-foyer',
      x: floor.spawn.x - 0.85,
      y: 0.48,
      z: floor.spawn.z - 2.2,
    });
    const mourningRooms = floor.rooms.filter((r) => r.archetype === 'mourning_hall');
    for (const mr of mourningRooms) {
      incenseSources.push({
        id: `incense-5f-${mr.key}`,
        x: mr.centerX,
        y: 0.96,
        z: mr.centerZ,
      });
    }
    // Also place subtle corridor mourning incense anchors near central spine
    const midCorridor = coveredCorridors[Math.floor(coveredCorridors.length * 0.35)];
    const northCorridor = coveredCorridors[Math.floor(coveredCorridors.length * 0.7)];
    if (midCorridor) {
      incenseSources.push({
        id: 'incense-5f-corridor-1',
        x: midCorridor.centerX,
        y: 0.65,
        z: midCorridor.centerZ,
      });
    }
    if (northCorridor) {
      incenseSources.push({
        id: 'incense-5f-corridor-2',
        x: northCorridor.centerX,
        y: 0.65,
        z: northCorridor.centerZ,
      });
    }
  }

  // Fallback drip sources for 1F/2F if topology had fewer pipe edges
  if ((floor.floorNumber === 1 || floor.floorNumber === 2) && dripSources.length === 0) {
    for (let i = 0; i < Math.min(6, coveredCorridors.length); i += 2) {
      const s = coveredCorridors[i];
      dripSources.push({
        id: `drip-fallback-${i}`,
        x: s.centerX + 0.8,
        y: FLOOR_HEIGHT - 0.45,
        z: s.centerZ,
        periodSec: 2.6 + rand() * 1.8,
        phaseSec: rand() * 2.5,
      });
    }
  }

  return {
    floorNumber: floor.floorNumber,
    cables,
    pipes,
    cobwebs,
    incenseSources,
    dripSources,
  };
}

// ================= SECOND-ORDER PENDULUM SPRING SOLVER (LAMPS & HANGING CABLES) =================

export function createPendulumState(
  id: string,
  x: number,
  z: number,
  phaseOffset: number,
  options?: { stiffness?: number; damping?: number; maxAngle?: number }
): PendulumSpringState {
  return {
    id,
    x,
    z,
    angleX: 0,
    angleZ: 0,
    velX: 0,
    velZ: 0,
    phaseOffset,
    stiffness: options?.stiffness ?? 15.5,
    damping: options?.damping ?? 1.65,
    maxAngle: options?.maxAngle ?? 0.48,
  };
}

/**
 * Applies a distance-attenuated radial shockwave impulse (from [Space] stomp) to lamps & cables.
 */
export function applyPendulumShockwave(
  states: readonly PendulumSpringState[],
  originX: number,
  originZ: number,
  strength = 1.0,
  radius = 12.5
): number {
  let affected = 0;
  const radiusSq = radius * radius;
  const invRadius = 1 / radius;
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    const dx = st.x - originX;
    const dz = st.z - originZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > radiusSq) continue;

    const dist = Math.sqrt(distSq);
    const falloff = Math.pow(1 - dist * invRadius, 1.35);
    const dirX = dist > 0.05 ? dx / dist : Math.cos(st.phaseOffset);
    const dirZ = dist > 0.05 ? dz / dist : Math.sin(st.phaseOffset);
    const kick = (1.65 + (i % 3) * 0.25) * strength * falloff;

    st.velZ += dirX * kick + Math.sin(st.phaseOffset * 2.3) * 0.35 * falloff * strength;
    st.velX -= dirZ * kick + Math.cos(st.phaseOffset * 1.7) * 0.35 * falloff * strength;
    affected++;
  }
  return affected;
}

/**
 * Advances damped spring oscillators under continuous nocturnal draft & player passing wake.
 */
export function stepPendulumSprings(
  states: readonly PendulumSpringState[],
  elapsed: number,
  dt: number,
  windStrength: number,
  playerX: number,
  playerZ: number,
  playerSpeed: number
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const checkWake = playerSpeed > 1.4;
  const wakeSpeedFactor = checkWake ? Math.min(1, playerSpeed / 4.2) * 1.15 * safeDt : 0;
  const draftScaleX = 0.14 * windStrength;
  const draftScaleZ = 0.18 * windStrength;
  const elapsed135 = elapsed * 1.35;
  const elapsed112 = elapsed * 1.12;
  const elapsed45 = elapsed * 4.5;
  const elapsed39 = elapsed * 3.9;
  const wakeDistSqLimit = 11.56; // 3.4 * 3.4
  const invWakeDist = 1 / 3.4;

  for (let i = 0, len = states.length; i < len; i++) {
    const st = states[i];
    const phase = st.phaseOffset;

    // Subtle ambient corridor draft excitation
    const draftX = Math.sin(elapsed135 + phase) * draftScaleX;
    const draftZ = Math.cos(elapsed112 + phase * 1.3) * draftScaleZ;

    // Passing wake when player walks/sprints directly underneath
    if (checkWake) {
      const dx = st.x - playerX;
      const dz = st.z - playerZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < wakeDistSqLimit) {
        const wake = (1 - Math.sqrt(distSq) * invWakeDist) * wakeSpeedFactor;
        st.velZ += Math.sin(elapsed45 + phase) * wake;
        st.velX += Math.cos(elapsed39 + phase) * wake;
      }
    }

    const accX = -st.stiffness * st.angleX - st.damping * st.velX + draftX;
    const accZ = -st.stiffness * st.angleZ - st.damping * st.velZ + draftZ;

    st.velX += accX * safeDt;
    st.velZ += accZ * safeDt;
    const nextAngleX = st.angleX + st.velX * safeDt;
    const nextAngleZ = st.angleZ + st.velZ * safeDt;
    const maxAngle = st.maxAngle;
    st.angleX = nextAngleX < -maxAngle ? -maxAngle : nextAngleX > maxAngle ? maxAngle : nextAngleX;
    st.angleZ = nextAngleZ < -maxAngle ? -maxAngle : nextAngleZ > maxAngle ? maxAngle : nextAngleZ;
  }
}

// ================= PER-FLOOR INSTANCED PARTICLE PHYSICS ENGINE =================

export function createFloorParticlePool(
  floor: CompiledFloorData,
  details: FloorEnvDetailLayout,
  seedOffset = 0
): FloorParticlePool {
  const profile = getFloorParticleProfile(floor.floorNumber);
  const rand = createSeededRng(floor.floorNumber * 4729 + 31 + seedOffset);

  const moths: MothParticle[] = [];
  const drips: DripParticle[] = [];
  const splashes: SplashRingParticle[] = [];
  const flakes: FlakeParticle[] = [];
  const jossPapers: JossPaperParticle[] = [];
  const smokePuffs: SmokePuffParticle[] = [];
  const embers: EmberParticle[] = [];

  const corridorSlabs = floor.slabs.filter((s) => !s.isRoom);
  const allWalkableSlabs = floor.slabs;
  const pickSlab = (list: readonly (typeof floor.slabs)[number][]) =>
    list[Math.floor(rand() * list.length)] ?? floor.slabs[0];

  // 1. 1F / 2F Moths orbiting ceiling lamps
  if (profile.mothCount > 0 && floor.lamps.length > 0) {
    for (let i = 0; i < profile.mothCount; i++) {
      const lamp = floor.lamps[i % floor.lamps.length];
      const orbitRadius = 0.22 + rand() * 0.42;
      const phase = rand() * Math.PI * 2;
      const homeY = FLOOR_HEIGHT - 0.45 - rand() * 0.24;
      moths.push({
        homeX: lamp.x,
        homeY,
        homeZ: lamp.z,
        orbitRadius,
        orbitSpeed: (rand() > 0.5 ? 1 : -1) * (1.8 + rand() * 2.2),
        phase,
        x: lamp.x + Math.cos(phase) * orbitRadius,
        y: homeY,
        z: lamp.z + Math.sin(phase) * orbitRadius,
        scatterVx: 0,
        scatterVy: 0,
        scatterVz: 0,
        scale: 0.022 + rand() * 0.014,
        wingPhase: rand() * Math.PI * 2,
      });
    }
  }

  // 2. 1F / 2F Rust-pipe drips + floor ripples
  if (profile.dripCount > 0 && details.dripSources.length > 0) {
    for (let i = 0; i < profile.dripCount; i++) {
      const src = details.dripSources[i % details.dripSources.length];
      drips.push({
        sourceX: src.x + (rand() - 0.5) * 0.14,
        sourceY: src.y,
        sourceZ: src.z + (rand() - 0.5) * 0.14,
        y: src.y,
        vy: 0,
        splashTimer: 0,
        splashDuration: 0.55 + rand() * 0.25,
        activeSplash: false,
        waitTimer: rand() * src.periodSec,
        periodSec: src.periodSec,
      });
    }
  }

  // 3. 3F Courtyard & 7F Rooftop Rain Splash Rings
  if (profile.splashCount > 0) {
    const splashAnchors =
      floor.floorNumber === 3
        ? [...floor.courtyardCells.map((c) => ({ centerX: c.x, centerZ: c.z })), ...corridorSlabs]
        : floor.slabs.filter((s) => !s.hasCeiling);
    const poolSlabs = splashAnchors.length > 0 ? splashAnchors : allWalkableSlabs;
    for (let i = 0; i < profile.splashCount; i++) {
      const s = poolSlabs[Math.floor(rand() * poolSlabs.length)];
      const life = 0.42 + rand() * 0.48;
      splashes.push({
        x: s.centerX + (rand() - 0.5) * (CELL_SIZE * 0.86),
        z: s.centerZ + (rand() - 0.5) * (CELL_SIZE * 0.86),
        age: rand() * life,
        life,
        maxScale: 0.2 + rand() * 0.24,
        speed: 0.85 + rand() * 0.5,
      });
    }
  }

  // 4. 3F damp motes / 4F peeling plaster flakes / 6F burnt soot flakes
  if (profile.flakeCount > 0) {
    for (let i = 0; i < profile.flakeCount; i++) {
      const s = pickSlab(allWalkableSlabs);
      const hx = s.centerX + (rand() - 0.5) * (CELL_SIZE * 0.78);
      const hz = s.centerZ + (rand() - 0.5) * (CELL_SIZE * 0.78);
      const isResting = rand() < 0.38;
      flakes.push({
        x: hx,
        y: isResting ? 0.018 : 0.25 + rand() * (FLOOR_HEIGHT - 0.5),
        z: hz,
        vx: (rand() - 0.5) * 0.12,
        vy: isResting ? 0 : -(0.12 + rand() * 0.22),
        vz: (rand() - 0.5) * 0.12,
        rx: isResting ? -Math.PI / 2 : rand() * Math.PI * 2,
        ry: rand() * Math.PI * 2,
        rz: rand() * Math.PI * 2,
        vrx: (rand() - 0.5) * 1.8,
        vry: (rand() - 0.5) * 1.8,
        vrz: (rand() - 0.5) * 1.8,
        scale: 0.04 + rand() * 0.045,
        resting: isResting,
        homeX: hx,
        homeZ: hz,
      });
    }
  }

  // 5. 5F Joss Paper Money (tumbling + floor-resting) & 7F Rooftop Windblown Paper Scraps
  if (profile.jossPaperCount > 0) {
    const targetSlabs =
      floor.floorNumber === 7
        ? floor.slabs.filter((s) => !s.hasCeiling)
        : allWalkableSlabs;
    const poolSlabs = targetSlabs.length > 0 ? targetSlabs : allWalkableSlabs;
    for (let i = 0; i < profile.jossPaperCount; i++) {
      // On 5F, bias ~18% of sheets near the south mourning foyer so stomping kicks up an immediate flurry
      const nearFoyer = floor.floorNumber === 5 && i < Math.floor(profile.jossPaperCount * 0.18);
      const s = poolSlabs[Math.floor(rand() * poolSlabs.length)];
      const hx = nearFoyer
        ? floor.spawn.x + (rand() - 0.5) * 4.2
        : s.centerX + (rand() - 0.5) * (CELL_SIZE * 0.8);
      const hz = nearFoyer
        ? floor.spawn.z - 0.6 - rand() * 4.2
        : s.centerZ + (rand() - 0.5) * (CELL_SIZE * 0.8);
      // ~55% resting on the floor on 5F so walking/stomping dramatically kicks them up!
      const isResting = !profile.jossPaperWindy && rand() < 0.55;
      jossPapers.push({
        x: hx,
        y: isResting ? 0.016 : 0.35 + rand() * (FLOOR_HEIGHT - 0.6),
        z: hz,
        vx: profile.jossPaperWindy ? 1.1 + rand() * 0.9 : (rand() - 0.5) * 0.18,
        vy: isResting ? 0 : -(0.18 + rand() * 0.2),
        vz: profile.jossPaperWindy ? 0.45 + rand() * 0.45 : (rand() - 0.5) * 0.18,
        rx: isResting ? -Math.PI / 2 : rand() * Math.PI * 2,
        ry: rand() * Math.PI * 2,
        rz: isResting ? 0 : rand() * Math.PI * 2,
        vrx: (rand() - 0.5) * 2.2,
        vry: (rand() - 0.5) * 1.8,
        vrz: (rand() - 0.5) * 2.2,
        scale: profile.jossPaperWindy ? 0.11 + rand() * 0.05 : 0.14 + rand() * 0.05,
        resting: isResting,
        flutterPhase: rand() * Math.PI * 2,
        homeX: hx,
        homeZ: hz,
      });
    }
  }

  // 6. 5F Incense Smoke Puffs rising spirally from altar/braziers
  if (profile.incenseSmokeCount > 0 && details.incenseSources.length > 0) {
    for (let i = 0; i < profile.incenseSmokeCount; i++) {
      const src = details.incenseSources[i % details.incenseSources.length];
      const life = 3.8 + rand() * 2.2;
      smokePuffs.push({
        sourceX: src.x,
        sourceY: src.y,
        sourceZ: src.z,
        age: rand() * life,
        life,
        x: src.x,
        y: src.y,
        z: src.z,
        swirlPhase: rand() * Math.PI * 2,
        scale: 0.2,
        opacity: 0.25,
      });
    }
  }

  // 7. 6F Glowing Burnt Embers (concentrated around 603/404 and adjacent loops)
  if (profile.emberCount > 0) {
    const burntSlabs = floor.slabs.filter((s) => s.material === 'room_burnt');
    for (let i = 0; i < profile.emberCount; i++) {
      const useBurnt = burntSlabs.length > 0 && i < profile.emberCount * 0.55;
      const s = useBurnt
        ? burntSlabs[Math.floor(rand() * burntSlabs.length)]
        : pickSlab(allWalkableSlabs);
      const hx = s.centerX + (rand() - 0.5) * (CELL_SIZE * 0.8);
      const hz = s.centerZ + (rand() - 0.5) * (CELL_SIZE * 0.8);
      embers.push({
        x: hx,
        y: 0.18 + rand() * (FLOOR_HEIGHT - 0.45),
        z: hz,
        vx: (rand() - 0.5) * 0.16,
        vy: 0.14 + rand() * 0.24,
        vz: (rand() - 0.5) * 0.16,
        scale: 0.022 + rand() * 0.02,
        phase: rand() * Math.PI * 2,
        homeX: hx,
        homeZ: hz,
      });
    }
  }

  const totalInstanceCount =
    moths.length +
    drips.length * 2 +
    splashes.length +
    flakes.length +
    jossPapers.length +
    smokePuffs.length +
    embers.length;

  return {
    floorNumber: floor.floorNumber,
    profile,
    moths,
    drips,
    splashes,
    flakes,
    jossPapers,
    smokePuffs,
    embers,
    totalInstanceCount,
  };
}

/**
 * Applies a stomp shockwave impulse to all floor particles within radius:
 * - Lifts resting 5F joss paper & 4F/6F flakes into fluttering flight
 * - Scatters 1F/2F moths & shakes water droplets loose immediately
 * - Swirls 6F embers upward & triggers 3F/7F nearby floor splashes
 */
export function applyParticleShockwave(
  pool: FloorParticlePool,
  originX: number,
  originZ: number,
  strength = 1.0,
  radius = 8.5
): number {
  let disturbed = 0;
  const radiusSq = radius * radius;
  const invRadius = 1 / radius;

  // Kick up joss papers!
  for (let i = 0, len = pool.jossPapers.length; i < len; i++) {
    const p = pool.jossPapers[i];
    const dx = p.x - originX;
    const dz = p.z - originZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > radiusSq) continue;

    const dist = Math.sqrt(distSq);
    const falloff = Math.pow(1 - dist * invRadius, 1.1);
    const invD = dist > 0.05 ? 1 / dist : 1;
    p.resting = false;
    p.y = Math.max(p.y, 0.08);
    p.vy = Math.max(p.vy, (1.25 + (i % 5) * 0.22) * falloff * strength);
    p.vx += dx * invD * (0.9 + (i % 3) * 0.2) * falloff * strength;
    p.vz += dz * invD * (0.9 + (i % 4) * 0.18) * falloff * strength;
    p.vrx = (i % 2 === 0 ? 1 : -1) * (3.6 + falloff * 3.4);
    p.vrz = (i % 3 === 0 ? 1 : -1) * (3.2 + falloff * 3.0);
    disturbed++;
  }

  // Shower plaster / ash flakes
  for (let i = 0, len = pool.flakes.length; i < len; i++) {
    const f = pool.flakes[i];
    const dx = f.x - originX;
    const dz = f.z - originZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > radiusSq) continue;

    const dist = Math.sqrt(distSq);
    const falloff = 1 - dist * invRadius;
    if (f.resting) {
      f.resting = false;
      // On 4F, half of nearby flakes shower fresh from ceiling beams!
      if (pool.floorNumber === 4 && i % 2 === 0) {
        f.y = FLOOR_HEIGHT - 0.15;
        f.vy = -(0.55 + falloff * 0.65);
      } else {
        f.y = 0.06;
        f.vy = (0.95 + falloff * 0.7) * strength;
      }
    } else {
      f.vy += (0.45 - (i % 2) * 0.65) * falloff * strength;
    }
    const invD = dist > 0.05 ? 1 / dist : 1;
    f.vx += dx * invD * 0.75 * falloff * strength;
    f.vz += dz * invD * 0.75 * falloff * strength;
    disturbed++;
  }

  // Swirl 6F burnt embers
  for (let i = 0, len = pool.embers.length; i < len; i++) {
    const e = pool.embers[i];
    const dx = e.x - originX;
    const dz = e.z - originZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > radiusSq) continue;
    const dist = Math.sqrt(distSq);
    const falloff = 1 - dist * invRadius;
    const invD = dist > 0.05 ? 1 / dist : 1;
    e.vy += (1.1 + (i % 4) * 0.2) * falloff * strength;
    e.vx += (-dz * invD * 0.9 + dx * invD * 0.5) * falloff * strength;
    e.vz += (dx * invD * 0.9 + dz * invD * 0.5) * falloff * strength;
    disturbed++;
  }

  // Scatter 1F/2F moths
  const mothRadius = radius + 2;
  const mothRadiusSq = mothRadius * mothRadius;
  const invMothRadius = 1 / mothRadius;
  for (let i = 0, len = pool.moths.length; i < len; i++) {
    const m = pool.moths[i];
    const dx = m.x - originX;
    const dz = m.z - originZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > mothRadiusSq) continue;
    const dist = Math.sqrt(distSq);
    const falloff = 1 - dist * invMothRadius;
    const invD = dist > 0.05 ? 1 / dist : 1;
    m.scatterVx += dx * invD * 1.9 * falloff * strength;
    m.scatterVy += (0.4 - (i % 2) * 0.7) * falloff * strength;
    m.scatterVz += dz * invD * 1.9 * falloff * strength;
    disturbed++;
  }

  // Shake loose water droplets immediately
  for (let i = 0, len = pool.drips.length; i < len; i++) {
    const d = pool.drips[i];
    const dx = d.sourceX - originX;
    const dz = d.sourceZ - originZ;
    if (dx * dx + dz * dz > radiusSq) continue;
    if (d.waitTimer > 0.05) {
      d.waitTimer = 0.02 + (i % 4) * 0.06;
      disturbed++;
    }
  }

  // Trigger instant puddles splashes around player feet on 3F/7F
  if (pool.splashes.length > 0) {
    let sparked = 0;
    for (let i = 0; i < pool.splashes.length && sparked < 10; i++) {
      const sp = pool.splashes[i];
      const angle = (sparked / 10) * Math.PI * 2;
      const r = 0.55 + (sparked % 3) * 0.45;
      sp.x = originX + Math.cos(angle) * r;
      sp.z = originZ + Math.sin(angle) * r;
      sp.age = 0.001;
      sp.maxScale = 0.34 + (sparked % 2) * 0.12;
      sparked++;
      disturbed++;
    }
  }

  return disturbed;
}

/**
 * Advances all per-floor InstancedMesh particle physics with wind + player movement wake.
 */
export function stepFloorParticles(
  pool: FloorParticlePool,
  dt: number,
  elapsed: number,
  playerX: number,
  playerZ: number,
  playerVx: number,
  playerVz: number
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const playerSpeed = Math.sqrt(playerVx * playerVx + playerVz * playerVz);
  const wind = pool.profile.windBaseStrength;

  // 1. Moths
  const moths = pool.moths;
  const mothLen = moths.length;
  if (mothLen > 0) {
    const mothDecay = Math.exp(-2.4 * safeDt);
    const mothFollow = Math.min(1, 3.2 * safeDt);
    const wingStep = 28 * safeDt;
    for (let i = 0; i < mothLen; i++) {
      const m = moths[i];
      m.phase += m.orbitSpeed * safeDt;
      m.wingPhase += wingStep;

      m.scatterVx *= mothDecay;
      m.scatterVy *= mothDecay;
      m.scatterVz *= mothDecay;

      const targetX = m.homeX + Math.cos(m.phase) * m.orbitRadius;
      const targetY = m.homeY + Math.sin(m.phase * 1.7) * 0.12;
      const targetZ = m.homeZ + Math.sin(m.phase) * m.orbitRadius;

      m.x += (targetX - m.x) * mothFollow + m.scatterVx * safeDt;
      m.y += (targetY - m.y) * mothFollow + m.scatterVy * safeDt;
      m.z += (targetZ - m.z) * mothFollow + m.scatterVz * safeDt;
    }
  }

  // 2. Water drips & floor ripple rings
  const drips = pool.drips;
  const dripLen = drips.length;
  if (dripLen > 0) {
    const dripGravity = 9.2 * safeDt;
    for (let i = 0; i < dripLen; i++) {
      const d = drips[i];
      if (d.activeSplash) {
        d.splashTimer += safeDt;
        if (d.splashTimer >= d.splashDuration) {
          d.activeSplash = false;
          d.splashTimer = 0;
          d.y = d.sourceY;
          d.vy = 0;
          d.waitTimer = d.periodSec * (0.65 + (i % 5) * 0.14);
        }
      } else if (d.waitTimer > 0) {
        d.waitTimer -= safeDt;
        d.y = d.sourceY;
      } else {
        d.vy -= dripGravity;
        d.y += d.vy * safeDt;
        if (d.y <= 0.02) {
          d.y = 0.02;
          d.vy = 0;
          d.activeSplash = true;
          d.splashTimer = 0;
        }
      }
    }
  }

  // 3. Rain splash rings
  const splashes = pool.splashes;
  for (let i = 0, len = splashes.length; i < len; i++) {
    const sp = splashes[i];
    sp.age += safeDt * sp.speed;
    if (sp.age >= sp.life) {
      sp.age = 0;
    }
  }

  // 4. Peeling plaster / damp / soot flakes
  const flakes = pool.flakes;
  const flakeLen = flakes.length;
  if (flakeLen > 0) {
    const flakeDecay = Math.exp(-1.2 * safeDt);
    const flakeGravity = 0.72 * safeDt;
    const flakeWindStep = 0.16 * wind * safeDt;
    const checkFlakeWake = playerSpeed > 1.2;
    const flakeWakeScale = checkFlakeWake ? Math.min(1, playerSpeed / 4.0) : 0;
    const flakeWakeDt5 = safeDt * 5;
    const elapsed14 = elapsed * 1.4;
    const elapsed11 = elapsed * 1.1;
    const flakeWakeDistSq = 4.84; // 2.2 * 2.2
    const invFlakeWakeDist = 1 / 2.2;
    const pvx028 = playerVx * 0.28;
    const pvz028 = playerVz * 0.28;

    for (let i = 0; i < flakeLen; i++) {
      const f = flakes[i];
      if (checkFlakeWake) {
        const dx = f.x - playerX;
        const dz = f.z - playerZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < flakeWakeDistSq) {
          const wake = (1 - Math.sqrt(distSq) * invFlakeWakeDist) * flakeWakeScale;
          if (f.resting && wake > 0.25) {
            f.resting = false;
            f.y = 0.05;
            f.vy = 0.55 * wake;
          }
          const wakeStep = wake * flakeWakeDt5;
          f.vx += (pvx028 + dx * 0.35) * wakeStep;
          f.vz += (pvz028 + dz * 0.35) * wakeStep;
        }
      }

      if (!f.resting) {
        const nextVy = f.vy - flakeGravity;
        f.vy = nextVy < -0.55 ? -0.55 : nextVy;
        f.vx = (f.vx + Math.sin(elapsed14 + i) * flakeWindStep) * flakeDecay;
        f.vz = (f.vz + Math.cos(elapsed11 + i * 1.3) * flakeWindStep) * flakeDecay;

        f.x += f.vx * safeDt;
        f.y += f.vy * safeDt;
        f.z += f.vz * safeDt;
        f.rx += f.vrx * safeDt;
        f.ry += f.vry * safeDt;
        f.rz += f.vrz * safeDt;

        if (f.y <= 0.018) {
          if (i % 3 === 0) {
            // Continuously recycle a subset from ceiling
            f.x = f.homeX + Math.sin(elapsed + i) * 0.5;
            f.z = f.homeZ + Math.cos(elapsed + i) * 0.5;
            f.y = FLOOR_HEIGHT - 0.18;
            f.vy = -0.15;
            f.vx = 0;
            f.vz = 0;
          } else {
            f.y = 0.018;
            f.vy = 0;
            f.vx = 0;
            f.vz = 0;
            f.rx = -Math.PI / 2;
            f.rz = 0;
            f.resting = true;
          }
        }
      }
    }
  }

  // 5. 5F Joss Paper Money & 7F Rooftop Windblown Scraps
  const jossPapers = pool.jossPapers;
  const paperLen = jossPapers.length;
  if (paperLen > 0) {
    const windy = pool.profile.jossPaperWindy;
    const paperDecay = Math.exp(-(windy ? 0.55 : 1.45) * safeDt);
    const paperGravity = (windy ? 0.42 : 0.78) * safeDt;
    const terminalFall = windy ? -0.25 : -0.32;
    const flutterStep = 4.2 * safeDt;
    const windyVxStep = 1.45 * wind * safeDt;
    const windyVzStep = 0.55 * wind * safeDt;
    const calmWindStep = 0.42 * wind * safeDt;
    const checkPaperWake = playerSpeed > 0.9;
    const paperWakeScale = checkPaperWake ? Math.min(1.2, playerSpeed / 3.4) : 0;
    const paperWakeDt45 = safeDt * 4.5;
    const paperWakeVrxStep = 4.2 * safeDt;
    const paperWakeDistSq = 6.76; // 2.6 * 2.6
    const invPaperWakeDist = 1 / 2.6;
    const pvx038 = playerVx * 0.38;
    const pvz038 = playerVz * 0.38;
    const maxHomeDistSq = 90.25; // 9.5 * 9.5
    const maxY = FLOOR_HEIGHT + 1.8;
    const elapsed07 = elapsed * 0.7;

    for (let i = 0; i < paperLen; i++) {
      const p = jossPapers[i];

      // Player walking/sprinting wake kicks up floor paper!
      if (checkPaperWake) {
        const dx = p.x - playerX;
        const dz = p.z - playerZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < paperWakeDistSq) {
          const dist = Math.sqrt(distSq);
          const wake = (1 - dist * invPaperWakeDist) * paperWakeScale;
          if (p.resting && wake > 0.2) {
            p.resting = false;
            p.y = 0.06;
            p.vy = 0.72 * wake;
          }
          const invClampedDist = dist > 0.15 ? 0.65 / dist : 0.65 / 0.15;
          const wakeStep = wake * paperWakeDt45;
          p.vx += (pvx038 + dx * invClampedDist) * wakeStep;
          p.vz += (pvz038 + dz * invClampedDist) * wakeStep;
          p.vrx += (i % 2 === 0 ? 1 : -1) * paperWakeVrxStep * wake;
        }
      }

      if (!p.resting) {
        p.flutterPhase += flutterStep;
        // Paper aerodynamic flutter: gentle descent + horizontal leaf-glide
        p.vy -= paperGravity;
        if (p.vy < terminalFall) {
          p.vy = terminalFall + Math.sin(p.flutterPhase) * 0.08;
        }
        if (windy) {
          p.vx = (p.vx + windyVxStep) * paperDecay;
          p.vz = (p.vz + windyVzStep) * paperDecay;
        } else {
          p.vx = (p.vx + Math.sin(p.flutterPhase) * calmWindStep) * paperDecay;
          p.vz = (p.vz + Math.cos(p.flutterPhase * 0.85) * calmWindStep) * paperDecay;
        }

        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.z += p.vz * safeDt;
        p.rx += p.vrx * safeDt;
        p.ry += p.vry * safeDt;
        p.rz += p.vrz * safeDt;

        // Keep within floor envelope around home area
        const hdx = p.x - p.homeX;
        const hdz = p.z - p.homeZ;
        if (hdx * hdx + hdz * hdz > maxHomeDistSq || p.y > maxY) {
          p.x = p.homeX;
          p.z = p.homeZ;
          p.y = windy ? 0.4 + (i % 5) * 0.45 : FLOOR_HEIGHT - 0.25;
          p.vx = windy ? 0.8 : 0;
          p.vz = windy ? 0.3 : 0;
          p.vy = -0.18;
        } else if (p.y <= 0.016) {
          if (windy || i % 3 === 0) {
            // Continuously keep ~1/3 fluttering from above so 5F mourning hall stays alive
            p.x = p.homeX + Math.sin(elapsed07 + i) * 0.8;
            p.z = p.homeZ + Math.cos(elapsed07 + i) * 0.8;
            p.y = FLOOR_HEIGHT - 0.22;
            p.vy = -0.18;
            p.vx = windy ? 0.9 : 0;
            p.vz = windy ? 0.35 : 0;
          } else {
            p.y = 0.016;
            p.vy = 0;
            p.vx = 0;
            p.vz = 0;
            p.rx = -Math.PI / 2;
            p.rz = 0;
            p.resting = true;
          }
        }
      }
    }
  }

  // 6. 5F Spiraling Incense Smoke Puffs
  const smokePuffs = pool.smokePuffs;
  const smokeLen = smokePuffs.length;
  if (smokeLen > 0) {
    const elapsed065 = elapsed * 0.65;
    for (let i = 0; i < smokeLen; i++) {
      const s = smokePuffs[i];
      s.age += safeDt;
      if (s.age >= s.life) {
        s.age = 0;
      }
      const t = s.age / s.life;
      const spiralR = 0.06 + t * 0.44;
      const ang = s.swirlPhase + t * 4.4 + elapsed065;
      s.x = s.sourceX + Math.cos(ang) * spiralR;
      s.z = s.sourceZ + Math.sin(ang) * spiralR;
      s.y = s.sourceY + t * 1.95;
      s.scale = 0.14 + t * 0.48;
      s.opacity = Math.sin(t * Math.PI) * 0.34;
    }
  }

  // 7. 6F Glowing Burnt Embers
  const embers = pool.embers;
  const emberLen = embers.length;
  if (emberLen > 0) {
    const emberDecayXZ = Math.exp(-1.1 * safeDt);
    const emberDecayY = Math.exp(-0.35 * safeDt);
    const emberPhaseStep = 2.6 * safeDt;
    const emberDriftStep = 0.24 * safeDt;
    const emberLiftStep = 0.08 * safeDt;
    const checkEmberWake = playerSpeed > 1.1;
    const emberWakeScale = checkEmberWake ? Math.min(1, playerSpeed / 3.8) : 0;
    const emberWakeDt4 = safeDt * 4;
    const emberWakeVyStep = 0.55 * safeDt;
    const emberWakeDistSq = 6.76; // 2.6 * 2.6
    const invEmberWakeDist = 1 / 2.6;
    const pvx04 = playerVx * 0.4;
    const pvz04 = playerVz * 0.4;
    const emberMaxY = FLOOR_HEIGHT - 0.16;
    const emberMaxDistSq = 42.25; // 6.5 * 6.5

    for (let i = 0; i < emberLen; i++) {
      const e = embers[i];
      e.phase += emberPhaseStep;

      if (checkEmberWake) {
        const dx = e.x - playerX;
        const dz = e.z - playerZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < emberWakeDistSq) {
          const wake = (1 - Math.sqrt(distSq) * invEmberWakeDist) * emberWakeScale;
          const wakeStep = wake * emberWakeDt4;
          e.vx += (pvx04 - dz * 0.5) * wakeStep;
          e.vz += (pvz04 + dx * 0.5) * wakeStep;
          e.vy += emberWakeVyStep * wake;
        }
      }

      e.vx = (e.vx + Math.sin(e.phase) * emberDriftStep) * emberDecayXZ;
      e.vz = (e.vz + Math.cos(e.phase * 0.9) * emberDriftStep) * emberDecayXZ;
      const nextVy = e.vy * emberDecayY + emberLiftStep;
      e.vy = nextVy < 0.12 ? 0.12 : nextVy > 1.3 ? 1.3 : nextVy;

      e.x += e.vx * safeDt;
      e.y += e.vy * safeDt;
      e.z += e.vz * safeDt;

      const hdx = e.x - e.homeX;
      const hdz = e.z - e.homeZ;
      if (e.y > emberMaxY || hdx * hdx + hdz * hdz > emberMaxDistSq) {
        e.x = e.homeX + Math.sin(elapsed + i) * 0.8;
        e.z = e.homeZ + Math.cos(elapsed + i) * 0.8;
        e.y = 0.1 + (i % 4) * 0.08;
        e.vx = 0;
        e.vz = 0;
        e.vy = 0.18 + (i % 5) * 0.04;
      }
    }
  }
}
