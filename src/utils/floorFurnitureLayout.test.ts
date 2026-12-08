import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildActiveFloorColliders,
  buildRoomFurnitureColliders,
  CELL_SIZE,
  compiledDoorGeometry,
  compileFloorLayout,
  meterDoorGeometry,
  worldToCell,
  type CompiledFloorData,
  type CompiledRoomInfo,
} from './buildingLayouts';
import { BATTERY_CONFIG } from './batteryEngine';
import { buildDoorLeafAabbs } from './doorGeometry';
import {
  FLOOR_HEIGHT,
  PLAYER_RADIUS,
  WALL_THICKNESS,
  resolveCircleWallCollision,
  type Aabb2D,
} from './floorLayout';
import {
  FLOOR_1_FURNITURE_PLACEMENTS,
  FLOOR_2_FURNITURE_PLACEMENTS,
  FURNITURE_DIMENSIONS,
  buildFloor1FurnitureColliders,
  buildFloorFurnitureColliders,
  computeFurniturePlacementAabb,
  getFloorFurniturePlacements,
  type FloorFurniturePlacement,
  type FurnitureKind,
} from './floorFurnitureLayout';

const FLOOR_1_FURNITURE_KINDS: readonly FurnitureKind[] = [
  'furn_luohan_bed',
  'furn_console_table',
  'furn_desk',
  'furn_shelf_cabinet',
  'furn_armchair',
  'furn_tea_table',
  'furn_stool',
  'furn_screen',
  'furn_rug',
  'furn_lantern',
];

const FLOOR_2_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_tofu_stove: 'prop_tofu_stove_90s.glb',
  furn_stone_mill: 'prop_stone_mill_90s.glb',
  furn_tv_cabinet: 'prop_tv_cabinet_90s.glb',
  furn_bath_pool: 'prop_bath_pool_90s.glb',
  furn_sewing_machine: 'prop_sewing_machine_90s.glb',
  furn_bookshelf_radio: 'prop_bookshelf_radio_90s.glb',
  furn_corridor_clutter: 'prop_corridor_clutter_90s.glb',
};

const TOTAL_1F_GLB_BUDGET_BYTES = 4 * 1024 * 1024; // 4 MB budget for all 10 1F antique GLBs
const MAX_2F_PROP_GLB_BYTES = 500 * 1024; // 500 KB max budget per 2F prop GLB

function aabbsOverlap(a: Aabb2D, b: Aabb2D, pad = 0): boolean {
  return (
    a.minX < b.maxX + pad &&
    a.maxX + pad > b.minX &&
    a.minZ < b.maxZ + pad &&
    a.maxZ + pad > b.minZ
  );
}

function pointDistanceToAabb(x: number, z: number, box: Aabb2D): number {
  const cx = Math.max(box.minX, Math.min(box.maxX, x));
  const cz = Math.max(box.minZ, Math.min(box.maxZ, z));
  return Math.hypot(x - cx, z - cz);
}

function computeRoomInteriorBounds(room: CompiledRoomInfo): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const halfCell = CELL_SIZE * 0.5;
  for (const c of room.cells) {
    minX = Math.min(minX, c.x - halfCell);
    maxX = Math.max(maxX, c.x + halfCell);
    minZ = Math.min(minZ, c.z - halfCell);
    maxZ = Math.max(maxZ, c.z + halfCell);
  }
  const wallInset = WALL_THICKNESS * 0.5;
  return {
    minX: Number((minX + wallInset).toFixed(3)),
    maxX: Number((maxX - wallInset).toFixed(3)),
    minZ: Number((minZ + wallInset).toFixed(3)),
    maxZ: Number((maxZ - wallInset).toFixed(3)),
  };
}

/**
 * Fine-grained 2D collision BFS over the compiled floor using real circle-vs-AABB checks
 * at PLAYER_RADIUS against `buildActiveFloorColliders` (which includes 1F furniture colliders).
 */
function physicalBfsReachablePoints(
  floor: CompiledFloorData,
  activeColliders: readonly Aabb2D[],
  step = 0.25
): {
  visitedKeys: Set<string>;
  hasReachableNear: (x: number, z: number, maxDist: number) => boolean;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of floor.slabs) {
    minX = Math.min(minX, s.centerX - s.width * 0.5);
    maxX = Math.max(maxX, s.centerX + s.width * 0.5);
    minZ = Math.min(minZ, s.centerZ - s.depth * 0.5);
    maxZ = Math.max(maxZ, s.centerZ + s.depth * 0.5);
  }

  const snap = (v: number) => Math.round(v / step);
  const keyOf = (ix: number, iz: number) => `${ix},${iz}`;
  const isFree = (ix: number, iz: number) => {
    const x = ix * step;
    const z = iz * step;
    if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
    return !resolveCircleWallCollision(x, z, 0, 0, PLAYER_RADIUS, activeColliders).collided;
  };

  const startIx = snap(floor.spawn.x);
  const startIz = snap(floor.spawn.z);
  assert.equal(
    isFree(startIx, startIz),
    true,
    `1F spawn snapped cell (${startIx * step}, ${startIz * step}) collides with active colliders!`
  );

  const visitedKeys = new Set<string>();
  const queue: [number, number][] = [[startIx, startIz]];
  visitedKeys.add(keyOf(startIx, startIz));

  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const [ix, iz] = queue.shift()!;
    for (const [dx, dz] of dirs) {
      const nix = ix + dx;
      const niz = iz + dz;
      const nk = keyOf(nix, niz);
      if (visitedKeys.has(nk)) continue;
      if (!isFree(nix, niz)) continue;
      visitedKeys.add(nk);
      queue.push([nix, niz]);
    }
  }

  return {
    visitedKeys,
    hasReachableNear(x: number, z: number, maxDist: number): boolean {
      const targetCell = worldToCell(x, z, floor.gridCols, floor.gridRows);
      const targetCh = floor.grid[targetCell.row]?.[targetCell.col];
      const targetInRoom = Boolean(targetCh && targetCh >= 'A' && targetCh <= 'H');
      const cx = snap(x);
      const cz = snap(z);
      const rad = Math.ceil(maxDist / step) + 1;
      for (let ix = cx - rad; ix <= cx + rad; ix++) {
        for (let iz = cz - rad; iz <= cz + rad; iz++) {
          if (!visitedKeys.has(keyOf(ix, iz))) continue;
          const px = ix * step;
          const pz = iz * step;
          if (Math.hypot(px - x, pz - z) > maxDist) continue;
          if (targetInRoom) {
            const pc = worldToCell(px, pz, floor.gridCols, floor.gridRows);
            if (floor.grid[pc.row]?.[pc.col] !== targetCh) continue;
          }
          return true;
        }
      }
      return false;
    },
  };
}

test('all 10 1F furn_*.glb and 7 new 2F prop_*_90s.glb files exist, are valid GLBs, and stay within size budgets', () => {
  assert.equal(Object.keys(FURNITURE_DIMENSIONS).length, 17, 'Expected 10 1F + 7 2F furniture kinds');
  const modelsDir = path.resolve(process.cwd(), 'public', 'models');
  let total1fBytes = 0;

  for (const kind of FLOOR_1_FURNITURE_KINDS) {
    const filePath = path.join(modelsDir, `${kind}.glb`);
    assert.equal(fs.existsSync(filePath), true, `Missing exported GLB asset: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${kind}.glb is suspiciously small (${stat.size} bytes)`);
    const header = Buffer.alloc(4);
    const fd = fs.openSync(filePath, 'r');
    try {
      fs.readSync(fd, header, 0, 4, 0);
    } finally {
      fs.closeSync(fd);
    }
    assert.equal(
      header.toString('ascii'),
      'glTF',
      `${kind}.glb does not start with valid glTF binary magic header`
    );
    total1fBytes += stat.size;
  }

  assert.ok(
    total1fBytes <= TOTAL_1F_GLB_BUDGET_BYTES,
    `Total size of 10 1F furniture GLBs (${(total1fBytes / (1024 * 1024)).toFixed(2)} MB) exceeds 4.00 MB budget`
  );

  for (const [kind, fileName] of Object.entries(FLOOR_2_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 2F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size <= MAX_2F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB) exceeds 500 KB per-prop budget`
    );
    const header = Buffer.alloc(4);
    const fd = fs.openSync(filePath, 'r');
    try {
      fs.readSync(fd, header, 0, 4, 0);
    } finally {
      fs.closeSync(fd);
    }
    assert.equal(
      header.toString('ascii'),
      'glTF',
      `${fileName} does not start with valid glTF binary magic header`
    );
  }
});

test('1F & 2F furniture placements cover all curated kinds, keep floors 3F–7F empty, and attach colliders properly', () => {
  const f1Placements = getFloorFurniturePlacements(1);
  assert.equal(f1Placements.length, FLOOR_1_FURNITURE_PLACEMENTS.length);
  assert.ok(f1Placements.length >= 10, 'Expected at least 10 placed furniture pieces on 1F');

  const used1fKinds = new Set(f1Placements.map((p) => p.kind));
  for (const kind of FLOOR_1_FURNITURE_KINDS) {
    assert.equal(used1fKinds.has(kind), true, `Furniture kind ${kind} is never placed on 1F`);
  }

  const f2Placements = getFloorFurniturePlacements(2);
  assert.equal(f2Placements.length, FLOOR_2_FURNITURE_PLACEMENTS.length);
  assert.ok(f2Placements.length >= 20, 'Expected curated furniture across all 8 2F rooms + corridor');
  const used2fKinds = new Set(f2Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_2_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used2fKinds.has(kind), true, `2F prop kind ${kind} is never placed on 2F`);
  }
  const used2fRooms = new Set(f2Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', ''] as const) {
    assert.equal(used2fRooms.has(rk), true, `2F roomKey "${rk}" has no curated furniture placements`);
  }
  assert.ok(
    getFloorFurniturePlacements(2, '').length >= 2,
    'Expected at least 2 corridor clutter placements via getFloorFurniturePlacements(2, "")'
  );

  // Rug and ceiling lantern must be non-colliding and non-shadow-casting
  for (const p of [...f1Placements, ...f2Placements]) {
    if (p.kind === 'furn_rug' || p.kind === 'furn_lantern') {
      assert.equal(p.footprint, null, `${p.id} (${p.kind}) must have null footprint`);
      assert.equal(p.castShadow, false, `${p.id} (${p.kind}) must have castShadow=false`);
    } else {
      assert.ok(p.footprint !== null, `${p.id} (${p.kind}) should have a solid footprint`);
    }
  }

  // Floors 3F-7F should have no curated GLB placements and no furn1f-*/furn2f-* colliders
  for (let f = 3; f <= 7; f++) {
    assert.equal(getFloorFurniturePlacements(f).length, 0);
    const floor = compileFloorLayout(f);
    const active = buildActiveFloorColliders(floor, new Set(), null);
    assert.equal(
      active.some((c) => c.id.startsWith('furn1f-') || c.id.startsWith('furn2f-')),
      false,
      `Floor ${f} should not include 1F/2F furniture colliders`
    );
  }

  const floor1 = compileFloorLayout(1);
  const f1Colliders = buildFloor1FurnitureColliders();
  const activeF1 = buildActiveFloorColliders(floor1, new Set(), null);
  for (const c of f1Colliders) {
    assert.equal(
      activeF1.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(1F) is missing furniture collider ${c.id}`
    );
  }

  const floor2 = compileFloorLayout(2);
  const f2Colliders = buildFloorFurnitureColliders(2);
  const activeF2 = buildActiveFloorColliders(floor2, new Set(), null);
  for (const c of f2Colliders) {
    assert.equal(
      activeF2.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(2F) is missing furniture collider ${c.id}`
    );
  }
});

test('every 1F furniture collider sits strictly inside its room bounds with zero overlaps against doors, wardrobes, meters, keys, notes, batteries, or other furniture', () => {
  const floor1 = compileFloorLayout(1);
  const roomByKey = new Map(floor1.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor1.rooms, 1);

  const solidEntries: { placement: (typeof FLOOR_1_FURNITURE_PLACEMENTS)[number]; aabb: Aabb2D }[] =
    [];

  // 1. Strictly inside room interior bounds & vertical ceiling bounds
  for (const p of FLOOR_1_FURNITURE_PLACEMENTS) {
    const room = roomByKey.get(p.roomKey);
    assert.ok(room, `Placement ${p.id} references unknown 1F roomKey ${p.roomKey}`);
    const bounds = computeRoomInteriorBounds(room);
    const dim = FURNITURE_DIMENSIONS[p.kind];

    assert.ok(p.y >= 0, `Placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT + 0.01,
      `Placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
    );

    // Check full visual bounding box (including rug and lantern) stays inside room interior walls
    const c = Math.abs(Math.cos(p.rotY));
    const s = Math.abs(Math.sin(p.rotY));
    const visHalfX = dim.widthX * 0.5 * c + dim.depthZ * 0.5 * s;
    const visHalfZ = dim.widthX * 0.5 * s + dim.depthZ * 0.5 * c;
    assert.ok(
      p.x - visHalfX >= bounds.minX - 0.005 &&
        p.x + visHalfX <= bounds.maxX + 0.005 &&
        p.z - visHalfZ >= bounds.minZ - 0.005 &&
        p.z + visHalfZ <= bounds.maxZ + 0.005,
      `Placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
        `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
        `got X[${(p.x - visHalfX).toFixed(3)}..${(p.x + visHalfX).toFixed(3)}], ` +
        `Z[${(p.z - visHalfZ).toFixed(3)}..${(p.z + visHalfZ).toFixed(3)}]`
    );

    const aabb = computeFurniturePlacementAabb(p);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // 2. Pairwise non-overlap between 1F furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `Furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // 3. Non-overlap against existing procedural room furniture colliders (e.g. Room D transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `Furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // 4. Non-overlap against all 1F door swing zones (sampled along full swing arc) + closed leaf
  for (const door of floor1.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `Furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // 5. Non-overlap against wardrobes (footprint + interact point)
  for (const w of floor1.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `Furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `Furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m < ${PLAYER_RADIUS}m)`
      );
    }
  }

  // 6. Non-overlap against meter interact points & meter cabinet door swing
  for (const m of floor1.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor1, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor1, m), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `Furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox),
          false,
          `Furniture ${entry.placement.id} overlaps meter ${m.id} cabinet door!`
        );
      }
    }
  }

  // 7. Non-overlap against keys, story note, and batteries
  for (const k of floor1.keys) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `Furniture ${entry.placement.id} overlaps key ${k.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  if (floor1.storyNotePos) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(
        floor1.storyNotePos.x,
        floor1.storyNotePos.z,
        entry.aabb
      );
      assert.ok(
        dist >= PLAYER_RADIUS,
        `Furniture ${entry.placement.id} overlaps 1F story note (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  for (const b of floor1.batteries) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `Furniture ${entry.placement.id} overlaps battery ${b.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 1F with active furniture colliders verifies 100% reachability of every room, meter, key, wardrobe, note, battery, and stair exit', () => {
  const floor1 = compileFloorLayout(1);

  // Phase A: Only initially unlocked doors can be opened
  const phaseADoors = new Set(
    floor1.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id)
  );
  const phaseAColliders = buildActiveFloorColliders(floor1, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor1, phaseAColliders);

  const collectedKeys = new Set<string>();
  for (const k of floor1.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 1F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
    collectedKeys.add(k.id);
  }

  // Phase B: Open all doors unlocked by Phase A keys + stairwell fire door
  const phaseBDoors = new Set(
    floor1.doors
      .filter((d) => !d.lockedByKeyId || collectedKeys.has(d.lockedByKeyId))
      .map((d) => d.id)
  );
  const phaseBColliders = buildActiveFloorColliders(floor1, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor1, phaseBColliders);

  // Every 1F room must be enterable
  for (const room of floor1.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 1F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  // Every 1F meter interact point
  for (const m of floor1.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 1F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  // Every 1F wardrobe interact point
  for (const w of floor1.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 1F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  // 1F story note
  assert.ok(floor1.storyNotePos, 'Expected 1F to have a story note');
  assert.equal(
    phaseB.hasReachableNear(floor1.storyNotePos.x, floor1.storyNotePos.z, 0.95),
    true,
    `Phase B: 1F story note at (${floor1.storyNotePos.x}, ${floor1.storyNotePos.z}) is unreachable!`
  );

  // Every 1F battery (strict 0.65m stand reach for walkable/room batteries; pickupRadius for wall-inset batteries)
  for (const b of floor1.batteries) {
    const bc = worldToCell(b.x, b.z, floor1.gridCols, floor1.gridRows);
    const ch = floor1.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 1F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  // 1F stairwell exit (both stairExit cell & stairwell outside approach point)
  assert.equal(
    phaseB.hasReachableNear(floor1.stairExit.x, floor1.stairExit.z, 0.55),
    true,
    `Phase B: 1F stair exit (${floor1.stairExit.x}, ${floor1.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor1.stairwell.outsideX, floor1.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 1F stairwell approach (${floor1.stairwell.outsideX}, ${floor1.stairwell.outsideZ}) is unreachable!`
  );
});

test('every 2F furniture & corridor clutter collider sits strictly inside bounds with zero overlaps against walls, doors, wardrobes, meters, breaker, keys, note, batteries, or other furniture', () => {
  const floor2 = compileFloorLayout(2);
  const roomByKey = new Map(floor2.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor2.rooms, 2);

  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];

  for (const p of FLOOR_2_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(p.y >= 0, `2F placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT + 0.01,
      `2F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
    );

    const c = Math.abs(Math.cos(p.rotY));
    const s = Math.abs(Math.sin(p.rotY));
    const visHalfX = dim.widthX * 0.5 * c + dim.depthZ * 0.5 * s;
    const visHalfZ = dim.widthX * 0.5 * s + dim.depthZ * 0.5 * c;
    const visBox: Aabb2D = {
      id: `vis-${p.id}`,
      minX: p.x - visHalfX,
      maxX: p.x + visHalfX,
      minZ: p.z - visHalfZ,
      maxZ: p.z + visHalfZ,
    };

    if (p.roomKey !== '') {
      const room = roomByKey.get(p.roomKey);
      assert.ok(room, `2F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds = computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `2F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else {
      // Corridor clutter must sit on a walkable corridor cell and never intersect any wall collider
      const cell = worldToCell(p.x, p.z, floor2.gridCols, floor2.gridRows);
      const ch = floor2.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `2F corridor placement ${p.id} at (${p.x}, ${p.z}) must sit on a corridor '.' cell (got '${ch}')`
      );
      for (const wall of floor2.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `2F corridor placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 2);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // Pairwise non-overlap between 2F furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `2F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (washroomSink in G, transformer in H)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `2F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 2F door swing zones + closed leaf
  for (const door of floor2.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `2F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against wardrobes (footprint + interact point)
  for (const w of floor2.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `2F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against meter interact points & meter cabinet door swing
  for (const m of floor2.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor2, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor2, m), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox),
          false,
          `2F furniture ${entry.placement.id} overlaps meter ${m.id} cabinet door!`
        );
      }
    }
  }

  // Non-overlap against breaker interact point
  if (floor2.breaker) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(floor2.breaker.interactX, floor2.breaker.interactZ, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} blocks breaker ${floor2.breaker.id} interact point (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against keys, story note, and batteries
  for (const k of floor2.keys) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} overlaps key ${k.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  if (floor2.storyNotePos) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(floor2.storyNotePos.x, floor2.storyNotePos.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} overlaps 2F story note (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  for (const b of floor2.batteries) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `2F furniture ${entry.placement.id} overlaps battery ${b.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 2F with active furniture colliders verifies 100% reachability of all 8 rooms, 5 meters, 2 keys, 5 wardrobes, breaker, note, 8 batteries, and stair exit', () => {
  const floor2 = compileFloorLayout(2);

  // Phase A: Only initially unlocked doors can be opened
  const phaseADoors = new Set(
    floor2.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id)
  );
  const phaseAColliders = buildActiveFloorColliders(floor2, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor2, phaseAColliders);

  const collectedKeys = new Set<string>();
  for (const k of floor2.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 2F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
    collectedKeys.add(k.id);
  }

  // Phase B: Open all doors unlocked by Phase A keys + stairwell fire door
  const phaseBDoors = new Set(
    floor2.doors
      .filter((d) => !d.lockedByKeyId || collectedKeys.has(d.lockedByKeyId))
      .map((d) => d.id)
  );
  const phaseBColliders = buildActiveFloorColliders(floor2, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor2, phaseBColliders);

  for (const room of floor2.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 2F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor2.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 2F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor2.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 2F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  assert.ok(floor2.breaker, 'Expected 2F to have breaker-2f');
  assert.equal(
    phaseB.hasReachableNear(floor2.breaker.interactX, floor2.breaker.interactZ, 0.45),
    true,
    `Phase B: 2F breaker ${floor2.breaker.id} interact point is unreachable!`
  );

  assert.ok(floor2.storyNotePos, 'Expected 2F to have a story note');
  assert.equal(
    phaseB.hasReachableNear(floor2.storyNotePos.x, floor2.storyNotePos.z, 0.95),
    true,
    `Phase B: 2F story note at (${floor2.storyNotePos.x}, ${floor2.storyNotePos.z}) is unreachable!`
  );

  for (const b of floor2.batteries) {
    const bc = worldToCell(b.x, b.z, floor2.gridCols, floor2.gridRows);
    const ch = floor2.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 2F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor2.stairExit.x, floor2.stairExit.z, 0.55),
    true,
    `Phase B: 2F stair exit (${floor2.stairExit.x}, ${floor2.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor2.stairwell.outsideX, floor2.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 2F stairwell approach (${floor2.stairwell.outsideX}, ${floor2.stairwell.outsideZ}) is unreachable!`
  );
});
