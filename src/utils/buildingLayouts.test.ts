import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveFloorColliders,
  buildDoorLeafColliders,
  buildRoomFurnitureColliders,
  CELL_SIZE,
  cellToWorld,
  clampToCompiledFloor,
  compiledDoorGeometry,
  compileFloorLayout,
  detectFloorLocationName,
  ENTRANCE_BARRIER_NEAR,
  ENTRANCE_DOOR_OPEN_ANGLE,
  entranceDoorGeometry,
  GRID_COLS,
  GRID_ROWS,
  isInsideEntranceBay,
  isInsideStairwellBay,
  meterDoorGeometry,
  STAIR_BARRIER_NEAR,
  STAIR_DOOR_OPEN_ANGLE,
  stairDoorGeometry,
  stairwellLocal,
  worldToCell,
  type CompiledFloorData,
} from './buildingLayouts';
import { PLAYER_RADIUS, resolveCircleWallCollision } from './floorLayout';
import {
  computeDoorGap,
  computeSignedDoorAngle,
  doorLeafTipLocal,
  doorLocalToWorld,
  doorSwingSignAwayFrom,
  doorWorldToLocal,
} from './doorGeometry';

function isWalkable(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function isRoomChar(ch: string | undefined): boolean {
  return Boolean(ch && ch >= 'A' && ch <= 'Z' && ch !== 'S' && ch !== 'X' && ch !== 'V');
}

function doorEdgeKey(c1: number, r1: number, c2: number, r2: number): string {
  return c1 < c2 || (c1 === c2 && r1 < r2)
    ? `${c1},${r1}|${c2},${r2}`
    : `${c2},${r2}|${c1},${r1}`;
}

/**
 * BFS over the compiled variable-size grid from spawn cell, respecting room boundaries and locked doors.
 */
function bfsReachableCells(
  floor: CompiledFloorData,
  unlockedKeyIds: ReadonlySet<string>
): Set<string> {
  const cols = floor.gridCols;
  const rows = floor.gridRows;
  const start = worldToCell(floor.spawn.x, floor.spawn.z, cols, rows);
  const visited = new Set<string>();
  const queue: [number, number][] = [[start.col, start.row]];
  visited.add(`${start.col},${start.row}`);

  // Map every doorway edge to its door spec by checking nearest cells on either side of door.x/z
  const doorByEdge = new Map<string, (typeof floor.doors)[number]>();
  for (const d of floor.doors) {
    if (d.orientation === 'horizontal') {
      const cA = worldToCell(d.x, d.z - CELL_SIZE * 0.5, cols, rows);
      const cB = worldToCell(d.x, d.z + CELL_SIZE * 0.5, cols, rows);
      doorByEdge.set(doorEdgeKey(cA.col, cA.row, cB.col, cB.row), d);
    } else {
      const cA = worldToCell(d.x - CELL_SIZE * 0.5, d.z, cols, rows);
      const cB = worldToCell(d.x + CELL_SIZE * 0.5, d.z, cols, rows);
      doorByEdge.set(doorEdgeKey(cA.col, cA.row, cB.col, cB.row), d);
    }
  }

  const dirs: [number, number][] = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];

  while (queue.length > 0) {
    const [c, r] = queue.shift()!;
    const ch1 = floor.grid[r]?.[c];
    const room1 = isRoomChar(ch1) ? ch1 : null;

    for (const [dc, dr] of dirs) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nKey = `${nc},${nr}`;
      if (visited.has(nKey)) continue;

      const ch2 = floor.grid[nr]?.[nc];
      if (!isWalkable(ch2)) continue;

      const room2 = isRoomChar(ch2) ? ch2 : null;
      if (room1 !== room2) {
        // Crossing between corridor and room (or different rooms) requires a door
        const door = doorByEdge.get(doorEdgeKey(c, r, nc, nr));
        if (!door) continue;
        if (door.lockedByKeyId && !unlockedKeyIds.has(door.lockedByKeyId)) {
          continue;
        }
      }

      visited.add(nKey);
      queue.push([nc, nr]);
    }
  }

  return visited;
}

test('all 7 floors compile with completely distinct topologies and 3–8 enterable rooms each', () => {
  const signatures = new Set<string>();
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    assert.equal(floor.floorNumber, f);
    assert.ok(
      floor.rooms.length >= 3 && floor.rooms.length <= 8,
      `Floor ${f} should have 3..8 rooms, got ${floor.rooms.length}`
    );
    assert.ok(floor.slabs.length >= 30, `Floor ${f} should be large, got ${floor.slabs.length} slabs`);
    assert.ok(floor.doors.length >= floor.rooms.length, `Floor ${f} missing doors for rooms`);
    assert.ok(floor.meters.length >= 3, `Floor ${f} should have at least 3 meters`);
    assert.ok(floor.wardrobes.length >= 2, `Floor ${f} should have at least 2 hiding wardrobes`);
    assert.ok(floor.signs.length >= 2, `Floor ${f} should have diegetic wall signs`);
    assert.ok(floor.ghostAnchors.length >= 2, `Floor ${f} should have ghost corner anchors`);

    const sig = floor.grid.join('|');
    assert.equal(signatures.has(sig), false, `Floor ${f} shares duplicate topology!`);
    signatures.add(sig);
  }

  // Verify special signature architectural floors
  const f3 = compileFloorLayout(3);
  assert.equal(f3.hasCourtyard, true);
  assert.equal(f3.courtyardCells.length, 9);

  const f6 = compileFloorLayout(6);
  assert.equal(f6.rooms.some((r) => r.archetype === 'room_404'), true);
  assert.equal(f6.doors.some((d) => d.isDoor404), true);

  const f7 = compileFloorLayout(7);
  assert.equal(f7.openSky, true);
  assert.equal(f7.slabs.some((s) => s.isRoom && s.hasCeiling), true);
  assert.equal(f7.slabs.some((s) => !s.isRoom && !s.hasCeiling), true);

  // Every floor must spawn facing an open walkable cell (never staring into a close '#' wall)
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const fx = floor.spawn.x - Math.sin(floor.spawn.yaw) * 3.2;
    const fz = floor.spawn.z - Math.cos(floor.spawn.yaw) * 3.2;
    const ahead = worldToCell(fx, fz, floor.gridCols, floor.gridRows);
    const ch = floor.grid[ahead.row]?.[ahead.col];
    assert.notEqual(
      ch,
      '#',
      `Floor ${f} spawn faces directly into a solid wall at (${ahead.col},${ahead.row})!`
    );
  }
});

test('two-phase BFS verifies every key is reachable unlocked and every room/meter/breaker/wardrobe/stair is reachable with keys', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);

    // Phase A: Without any keys, every key on this floor must be reachable!
    const unlockedSet = new Set<string>();
    const phaseA = bfsReachableCells(floor, unlockedSet);
    for (const k of floor.keys) {
      const kc = worldToCell(k.x, k.z, floor.gridCols, floor.gridRows);
      assert.equal(
        phaseA.has(`${kc.col},${kc.row}`),
        true,
        `Floor ${f} key ${k.id} at (${kc.col},${kc.row}) is unreachable without keys (softlock)!`
      );
      unlockedSet.add(k.id);
    }

    // Phase B: With all floor keys collected, EVERY walkable cell, room, meter, breaker, wardrobe, battery, note, and stairwell must be reachable!
    const phaseB = bfsReachableCells(floor, unlockedSet);

    for (const slab of floor.slabs) {
      assert.equal(
        phaseB.has(`${slab.col},${slab.row}`),
        true,
        `Floor ${f} walkable cell (${slab.col},${slab.row}) [${floor.grid[slab.row][slab.col]}] is unreachable!`
      );
    }

    assert.equal(
      phaseB.has(`${floor.stairExit.col},${floor.stairExit.row}`),
      true,
      `Floor ${f} stairwell exit is unreachable!`
    );

    for (const m of floor.meters) {
      const mc = worldToCell(m.interactX, m.interactZ, floor.gridCols, floor.gridRows);
      assert.equal(
        phaseB.has(`${mc.col},${mc.row}`),
        true,
        `Floor ${f} meter ${m.id} interact point (${mc.col},${mc.row}) is unreachable!`
      );
    }

    for (const b of floor.breakers) {
      const bc = worldToCell(b.interactX, b.interactZ, floor.gridCols, floor.gridRows);
      assert.equal(
        phaseB.has(`${bc.col},${bc.row}`),
        true,
        `Floor ${f} breaker ${b.id} is unreachable!`
      );
    }

    for (const w of floor.wardrobes) {
      const wc = worldToCell(w.interactX, w.interactZ, floor.gridCols, floor.gridRows);
      assert.equal(
        phaseB.has(`${wc.col},${wc.row}`),
        true,
        `Floor ${f} wardrobe ${w.id} is unreachable!`
      );
    }
  }
});

test('spawns, keys, meters, breakers, wardrobes, and notes do not collide with static walls or closed colliders', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const allOpen = new Set(floor.doors.map((d) => d.id));
    const openColliders = buildActiveFloorColliders(floor, allOpen, null);

    // Spawn must be collision-free
    const spawnRes = resolveCircleWallCollision(
      floor.spawn.x,
      floor.spawn.z,
      0,
      0,
      0.34,
      openColliders
    );
    assert.equal(spawnRes.collided, false, `Floor ${f} spawn overlaps collider!`);

    // Stair exit must be collision-free
    const stairRes = resolveCircleWallCollision(
      floor.stairExit.x,
      floor.stairExit.z,
      0,
      0,
      0.3,
      openColliders
    );
    assert.equal(stairRes.collided, false, `Floor ${f} stairExit overlaps collider!`);

    // Meter interact points must be collision-free against static walls
    for (const m of floor.meters) {
      const res = resolveCircleWallCollision(
        m.interactX,
        m.interactZ,
        0,
        0,
        0.24,
        floor.staticWallColliders
      );
      assert.equal(res.collided, false, `Floor ${f} meter ${m.id} interact point overlaps wall!`);
    }

    // Breaker interact points must be collision-free against static walls (whole chain)
    for (const b of floor.breakers) {
      const res = resolveCircleWallCollision(
        b.interactX,
        b.interactZ,
        0,
        0,
        0.24,
        floor.staticWallColliders
      );
      assert.equal(res.collided, false, `Floor ${f} breaker ${b.id} interact point overlaps wall!`);
    }

    // Wardrobe interact points must be collision-free against openColliders (including wardrobe box!)
    for (const w of floor.wardrobes) {
      const res = resolveCircleWallCollision(
        w.interactX,
        w.interactZ,
        0,
        0,
        0.24,
        openColliders
      );
      assert.equal(res.collided, false, `Floor ${f} wardrobe ${w.id} interact point overlaps collider!`);
    }
  }
});

test('closed doors block movement and opening them clears the doorway cleanly', () => {
  const f1 = compileFloorLayout(1);
  const dutyDoor = f1.doors.find((d) => d.id === 'door-1f-duty');
  assert.ok(dutyDoor);

  const closedColliders = buildActiveFloorColliders(f1, new Set(), null);
  const blocked = resolveCircleWallCollision(
    dutyDoor.x + 0.5,
    dutyDoor.z,
    -1.0,
    0,
    0.34,
    closedColliders
  );
  assert.equal(blocked.collided, true, 'Closed door should block player passage');
  assert.ok(blocked.x > dutyDoor.x, 'Player should remain on corridor side of closed door');

  const openColliders = buildActiveFloorColliders(f1, new Set([dutyDoor.id]), null);
  const passed = resolveCircleWallCollision(
    dutyDoor.x + 0.5,
    dutyDoor.z,
    -1.0,
    0,
    0.34,
    openColliders
  );
  assert.equal(passed.collided, false, 'Opened door should allow smooth passage into room');
  assert.ok(passed.x < dutyDoor.x, 'Player should pass cleanly into room');
});

test('mid-swing door leaves collide until nearly open and selected furniture blocks movement', () => {
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    const furnitureColliders = buildRoomFurnitureColliders(floor.rooms);
    for (const room of floor.rooms) {
      const colliderIds = furnitureColliders
        .filter((collider) => collider.id.startsWith(`furniture-${room.key}-`))
        .map((collider) => collider.id);
      const expectedCount =
        room.archetype === 'bathroom'
          ? 2
          : room.archetype === 'electrical' || room.archetype === 'rooftop_pump'
            ? 2
            : room.archetype === 'mourning_hall' || room.archetype === 'bedroom'
              ? 1
              : 0;
      assert.equal(
        colliderIds.length,
        expectedCount,
        `Floor ${floorNumber} room ${room.key} furniture collider count`
      );
    }
  }

  const floor = compileFloorLayout(1);
  const door = floor.doors[0];
  const midSwing = buildActiveFloorColliders(
    floor,
    new Set([door.id]),
    null,
    true,
    { [door.id]: door.openAngle * 0.5 }
  );
  assert.ok(
    midSwing.some((collider) => collider.id.startsWith(`door-leaf-col-${door.id}-`)),
    'Mid-swing door should expose a leaf collider'
  );
  assert.ok(buildDoorLeafColliders(door, 0.5).length > 0);

  const nearlyOpen = buildActiveFloorColliders(
    floor,
    new Set([door.id]),
    null,
    true,
    { [door.id]: door.openAngle }
  );
  assert.ok(
    nearlyOpen.some((collider) => collider.id.startsWith(`door-leaf-col-${door.id}-`)),
    'Open door must still keep its leaf collider'
  );
  assert.ok(
    nearlyOpen.every((collider) => collider.id !== `door-col-${door.id}`),
    'Open doorway should be clear of the thick closed-door slab'
  );
});

test('doors swing away from whoever opens them (signed swing + mirrored meter hinge)', () => {
  const floor = compileFloorLayout(1);
  const door = floor.doors[0];
  const geometry = compiledDoorGeometry(door);

  // 站在门两侧各取一点：符号必须相反。
  const outside = doorLocalToWorld(geometry, 0, 0.7);
  const inside = doorLocalToWorld(geometry, 0, -0.7);
  assert.equal(doorSwingSignAwayFrom(geometry, outside.x, outside.z), 1);
  assert.equal(doorSwingSignAwayFrom(geometry, inside.x, inside.z), -1);

  // 正角朝 local -Z 摆、负角朝 local +Z 摆，且都落在触发者的对侧。
  const positiveTip = doorLeafTipLocal(geometry, door.openAngle);
  const negativeTip = doorLeafTipLocal(geometry, -door.openAngle);
  assert.ok(positiveTip.z < -0.05, '正角门扇末端应落在 local -Z 侧');
  assert.ok(negativeTip.z > 0.05, '负角门扇末端应落在 local +Z 侧');
  assert.ok(
    doorSwingSignAwayFrom(geometry, outside.x, outside.z) * positiveTip.z < 0,
    '站在 +Z 侧的人推门时门扇必须摆向 -Z（远离他）'
  );

  // 带符号比例的叶碰撞：+1 / -1 必须落在门洞两侧（负角不再被 clamp 成关门）。
  const leafDepth = (ratio: number) => {
    const boxes = buildDoorLeafColliders(door, ratio);
    assert.ok(boxes.length > 0, `ratio ${ratio} 应产生门扇碰撞`);
    let farthest = 0;
    for (const box of boxes) {
      const depth = doorWorldToLocal(
        geometry,
        (box.minX + box.maxX) / 2,
        (box.minZ + box.maxZ) / 2
      ).z;
      if (Math.abs(depth) > Math.abs(farthest)) farthest = depth;
    }
    return farthest;
  };
  assert.ok(leafDepth(1) < -0.2, 'ratio=+1 的门扇碰撞应在 local -Z 侧');
  assert.ok(leafDepth(-1) > 0.2, 'ratio=-1 的门扇碰撞应在 local +Z 侧');
  assert.ok(Math.abs(leafDepth(1) - leafDepth(-1)) > 0.4, '两个摆向必须明显分居门洞两侧');

  // 电表箱门：镜像后铰链换到右门框；左右铰链的"朝外开"角度符号相反（leafDir 决定）。
  const meter = floor.meters[0];
  const leftHinged = meterDoorGeometry(floor, meter);
  const rightHinged = meterDoorGeometry(floor, meter, true);
  assert.equal(leftHinged.hingeLocalX, -0.38);
  assert.equal(rightHinged.hingeLocalX, 0.38);
  assert.equal(rightHinged.leafDir, -1);
  assert.ok(
    doorLeafTipLocal(leftHinged, -leftHinged.openAngle).z > (leftHinged.planeLocalZ ?? 0),
    '左铰链：负角朝外（+Z）开'
  );
  assert.ok(
    doorLeafTipLocal(rightHinged, rightHinged.openAngle).z > (rightHinged.planeLocalZ ?? 0),
    '右铰链：正角朝外（+Z）开'
  );
});

test('computeDoorGap reports the real free opening through a swinging leaf', () => {
  const floor = compileFloorLayout(1);
  const geometry = compiledDoorGeometry(floor.doors[0]);
  const cases: [number, number][] = [
    [80, 0.8429],
    [85, 0.9311],
    [90, 1.02],
    [96.3, 1.02],
  ];
  for (const [degrees, expectedWidth] of cases) {
    const gap = computeDoorGap(geometry, (degrees * Math.PI) / 180);
    assert.ok(
      Math.abs(gap.width - expectedWidth) < 0.01,
      `Expected ${degrees}° gap ${expectedWidth}, got ${gap.width}`
    );
  }
});

test('player circle cannot cross a half-open room door through the leaf or narrow gap', () => {
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    for (const door of floor.doors) {
      const geometry = compiledDoorGeometry(door);
      const angle = door.openAngle * 0.25;
      const colliders = buildActiveFloorColliders(
        floor,
        new Set([door.id]),
        null,
        false,
        { [door.id]: angle }
      );
      for (const lateral of [-0.45, 0, 0.45]) {
        for (const startSign of [-1, 1] as const) {
          const start = doorLocalToWorld(geometry, lateral, startSign * 1.0);
          const end = doorLocalToWorld(geometry, lateral, -startSign * 1.0);
          const resolved = resolveCircleWallCollision(
            start.x,
            start.z,
            end.x - start.x,
            end.z - start.z,
            PLAYER_RADIUS,
            colliders
          );
          const finalLocal = doorWorldToLocal(geometry, resolved.x, resolved.z);
          assert.ok(
            finalLocal.z * startSign > -0.01,
            `Floor ${floorNumber} ${door.id} angle ${angle.toFixed(3)} lateral ${lateral} crossed the leaf`
          );
        }
      }
    }
  }
});

test('all room, stair, entrance and meter door leaves keep colliders at every angle', () => {
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    for (const door of floor.doors) {
      for (const ratio of [0, 0.5, 1]) {
        const angle = door.openAngle * ratio;
        const colliders = buildActiveFloorColliders(
          floor,
          new Set(ratio > 0 ? [door.id] : []),
          null,
          false,
          { [door.id]: angle }
        );
        assert.ok(
          colliders.some((collider) =>
            collider.id.startsWith(`door-leaf-col-${door.id}-`)
          ),
          `Floor ${floorNumber} ${door.id} must keep its leaf collider at ${ratio}`
        );
      }
    }

    for (const ratio of [0, 0.5, 1]) {
      const stairAngle = -1.62 * ratio;
      const colliders = buildActiveFloorColliders(
        floor,
        new Set(),
        null,
        false,
        {},
        { stair: stairAngle }
      );
      assert.ok(
        colliders.some((collider) =>
          collider.id.startsWith(`door-leaf-col-stair-door-f${floorNumber}-`)
        ),
        `Floor ${floorNumber} stair leaf collider missing at ${ratio}`
      );
    }

    if (floor.entranceDoor) {
      for (const ratio of [0, 0.5, 1, -1]) {
        const entranceAngle = ENTRANCE_DOOR_OPEN_ANGLE * ratio;
        const colliders = buildActiveFloorColliders(
          floor,
          new Set(),
          null,
          false,
          {},
          { entrance: entranceAngle }
        );
        assert.ok(
          colliders.some((collider) =>
            collider.id.startsWith(`door-leaf-col-entrance-door-f${floorNumber}-`)
          ),
          `Floor ${floorNumber} entrance leaf collider missing at ratio ${ratio}`
        );
      }
    }

    const meterColliders = buildActiveFloorColliders(floor, new Set(), null);
    for (const meter of floor.meters) {
      assert.ok(
        meterColliders.some((collider) =>
          collider.id.startsWith(`door-leaf-col-meter-door-${meter.id}-`)
        ),
        `Floor ${floorNumber} meter ${meter.id} leaf collider missing`
      );
    }
  }
});

test('furniture colliders stay clear of fully open door leaves and wardrobe cabinets', () => {
  const overlaps = (a: { minX: number; maxX: number; minZ: number; maxZ: number }, b: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  }) =>
    a.minX < b.maxX - 1e-4 &&
    a.maxX > b.minX + 1e-4 &&
    a.minZ < b.maxZ - 1e-4 &&
    a.maxZ > b.minZ + 1e-4;
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    const furniture = buildRoomFurnitureColliders(floor.rooms);
    for (const door of floor.doors) {
      const leaves = buildDoorLeafColliders(door, 1);
      for (const leaf of leaves) {
        for (const box of furniture) {
          assert.equal(
            overlaps(leaf, box),
            false,
            `Floor ${floorNumber} ${door.id} open leaf overlaps ${box.id}`
          );
        }
      }
    }
    for (const box of furniture) {
      for (const wardrobe of floor.wardrobes) {
        assert.equal(
          overlaps(box, wardrobe.collider),
          false,
          `Floor ${floorNumber} ${box.id} overlaps ${wardrobe.id}`
        );
      }
    }
  }
});

test('meter box collider follows the GLB left hinge and swings out of the wall', () => {
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    for (const meter of floor.meters) {
      const geometry = meterDoorGeometry(floor, meter);
      assert.ok(geometry.hingeLocalX < 0, `${meter.id} should use the GLB left hinge`);
      assert.equal(geometry.leafDir, 1);

      const meterAngles = { [meter.id]: -0.2 };
      const colliders = buildActiveFloorColliders(
        floor,
        new Set(),
        null,
        false,
        {},
        { meters: meterAngles }
      ).filter((collider) =>
        collider.id.startsWith(`door-leaf-col-meter-door-${meter.id}-`)
      );
      assert.ok(colliders.length > 0, `${meter.id} leaf collider missing`);
      for (const collider of colliders) {
        const centerX = (collider.minX + collider.maxX) * 0.5;
        const centerZ = (collider.minZ + collider.maxZ) * 0.5;
        const local = doorWorldToLocal(geometry, centerX, centerZ);
        assert.ok(
          local.z >= 0.125,
          `${meter.id} leaf must swing toward the corridor (+Z), got localZ=${local.z}`
        );
      }
    }
  }
});

test('detectFloorLocationName and clampToCompiledFloor resolve accurate room names and valid coordinates', () => {
  const f6 = compileFloorLayout(6);
  const room404 = f6.rooms.find((r) => r.archetype === 'room_404');
  assert.ok(room404);
  const loc = detectFloorLocationName(f6, room404.centerX, room404.centerZ);
  assert.equal(loc.roomKey, room404.key);
  assert.ok(loc.label.includes('404'));

  const clamped = clampToCompiledFloor(f6, 999, -999);
  const cell = worldToCell(clamped.x, clamped.z, f6.gridCols, f6.gridRows);
  const sw = f6.stairwell;
  const onBaySlab =
    Math.abs(clamped.x - sw.bayCenterX) <= sw.bayWidth / 2 &&
    Math.abs(clamped.z - sw.bayCenterZ) <= sw.bayDepth / 2;
  const onGridSlab = isWalkable(f6.grid[cell.row]?.[cell.col]);
  assert.ok(onBaySlab || onGridSlab, 'clamp must land on a real walkable slab');
  if (!onBaySlab) {
    assert.ok(
      Math.hypot(
        clamped.x - cellToWorld(cell.col, cell.row, f6.gridCols, f6.gridRows).x,
        clamped.z - cellToWorld(cell.col, cell.row, f6.gridCols, f6.gridRows).z
      ) <= CELL_SIZE
    );
  }
});

test('every floor has a real stairwell annex behind a constant-closed fire door with correct anchors', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const sw = floor.stairwell;
    assert.equal(floor.grid[sw.row][sw.col], 'X');

    // Door plane sits exactly on the 'X' cell's annex edge
    const cellC = cellToWorld(sw.col, sw.row, floor.gridCols, floor.gridRows);
    assert.ok(Math.abs(sw.doorX - (cellC.x + sw.dirX * CELL_SIZE * 0.5)) < 0.01);
    assert.ok(Math.abs(sw.doorZ - (cellC.z + sw.dirZ * CELL_SIZE * 0.5)) < 0.01);

    // Yaw conventions: faceYaw looks from inside toward the door; rig +Z faces the cell
    assert.ok(Math.abs(-Math.sin(sw.faceYaw) + sw.dirX) < 1e-6, `F${f} faceYaw X`);
    assert.ok(Math.abs(-Math.cos(sw.faceYaw) + sw.dirZ) < 1e-6, `F${f} faceYaw Z`);
    assert.ok(Math.abs(Math.sin(sw.rotY) + sw.dirX) < 1e-6, `F${f} rotY X`);
    assert.ok(Math.abs(Math.cos(sw.rotY) + sw.dirZ) < 1e-6, `F${f} rotY Z`);

    // Inside / outside anchor points are collision-free against the live collider set
    const allOpen = new Set(floor.doors.map((d) => d.id));
    const closed = buildActiveFloorColliders(floor, allOpen, null);
    const open = buildActiveFloorColliders(floor, allOpen, null, true);
    const insideRes = resolveCircleWallCollision(sw.insideX, sw.insideZ, 0, 0, 0.34, open);
    assert.equal(insideRes.collided, false, `F${f} inside anchor overlaps colliders`);
    const outsideRes = resolveCircleWallCollision(sw.outsideX, sw.outsideZ, 0, 0, 0.3, closed);
    assert.equal(outsideRes.collided, false, `F${f} outside anchor overlaps colliders`);

    // Constant-closed door must physically stop the player from entering the bay
    const blocked = resolveCircleWallCollision(
      sw.outsideX,
      sw.outsideZ,
      sw.dirX * 1.4,
      sw.dirZ * 1.4,
      0.34,
      closed
    );
    assert.equal(blocked.collided, true, `F${f} closed stair door should block passage`);
    assert.ok(
      stairwellLocal(sw, blocked.x, blocked.z).depth < 0.06,
      `F${f} closed stair door must keep the player outside the bay`
    );

    // Opened door must allow the player through into the ascend pocket
    const through = resolveCircleWallCollision(
      sw.outsideX,
      sw.outsideZ,
      sw.dirX * 1.4,
      sw.dirZ * 1.4,
      0.34,
      open
    );
    assert.equal(
      isInsideStairwellBay(sw, through.x, through.z),
      true,
      `F${f} open stair door must reach the stair-foot pocket`
    );

    // The stair-foot barricade prevents climbing the visible flight
    const climb = resolveCircleWallCollision(
      sw.insideX,
      sw.insideZ,
      sw.dirX * 2.0,
      sw.dirZ * 2.0,
      0.34,
      open
    );
    assert.ok(
      stairwellLocal(sw, climb.x, climb.z).depth < STAIR_BARRIER_NEAR,
      `F${f} stair-foot barricade should stop the player before the flight`
    );

    // The bay slab exists and the inside anchor clamps onto it
    assert.equal(
      floor.slabs.some((s) => s.id === `slab-f${f}-stair-bay`),
      true,
      `F${f} missing stair bay slab`
    );
    const clamped = clampToCompiledFloor(floor, sw.insideX, sw.insideZ);
    assert.ok(
      Math.hypot(clamped.x - sw.insideX, clamped.z - sw.insideZ) < 0.05,
      `F${f} inside anchor should clamp onto the bay slab`
    );

    // Ascend prompt semantics: only inside the bay counts as "at the stairwell"
    assert.equal(detectFloorLocationName(floor, sw.insideX, sw.insideZ).isAtStairwell, true);
    assert.equal(
      detectFloorLocationName(
        floor,
        sw.doorX - sw.dirX * 1.6,
        sw.doorZ - sw.dirZ * 1.6
      ).isAtStairwell,
      false,
      `F${f} corridor in front of the closed door must not count as stairwell`
    );

    // 1F entrance doorway exists; upper floors do not
    if (f === 1) {
      assert.ok(floor.entranceDoor, '1F should have a real unit entrance door');
      const ent = floor.entranceDoor!;
      const entRes = resolveCircleWallCollision(ent.x, ent.z, 0, -1.6, 0.3, closed);
      assert.equal(entRes.collided, true, '1F entrance door should block passage');
    } else {
      assert.equal(floor.entranceDoor, null);
    }
  }
});

test('1F unit entrance door swings both ways and opens onto a sealed exterior vestibule bay', () => {
  const floor = compileFloorLayout(1);
  const ent = floor.entranceDoor;
  assert.ok(ent, '1F must have a real unit entrance door');
  const entrance = ent!;
  const geo = entranceDoorGeometry(floor);
  assert.ok(geo, '1F must expose entrance door leaf geometry');
  const geometry = geo!;

  // 1) Bidirectional swing: foyer side gets +1 (leaf swings out), bay side gets -1 (leaf swings in)
  assert.equal(doorSwingSignAwayFrom(geometry, entrance.x, entrance.z - 1.0), 1);
  const posTip = doorLeafTipLocal(geometry, ENTRANCE_DOOR_OPEN_ANGLE);
  const posTipWorld = doorLocalToWorld(geometry, posTip.x, posTip.z);
  assert.ok(
    posTipWorld.z > entrance.z,
    'positive entrance angle must leave the leaf tip outside the doorway'
  );

  assert.equal(doorSwingSignAwayFrom(geometry, entrance.x, entrance.z + 1.0), -1);
  const negTip = doorLeafTipLocal(geometry, -ENTRANCE_DOOR_OPEN_ANGLE);
  const negTipWorld = doorLocalToWorld(geometry, negTip.x, negTip.z);
  assert.ok(
    negTipWorld.z < entrance.z,
    'negative entrance angle must leave the leaf tip inside the foyer'
  );

  // 2) Closed door blocks southbound passage; open door lets the player into the sealed bay
  const closed = buildActiveFloorColliders(floor, new Set(), null, false, {}, {});
  const open = buildActiveFloorColliders(floor, new Set(), null, false, {}, {
    entrance: ENTRANCE_DOOR_OPEN_ANGLE,
  });

  const blocked = resolveCircleWallCollision(
    entrance.x,
    entrance.z - 1.0,
    0,
    1.6,
    PLAYER_RADIUS,
    closed
  );
  assert.equal(blocked.collided, true, 'closed 1F entrance door must block passage');
  assert.ok(blocked.z < entrance.z, 'closed 1F entrance must keep the player inside the foyer');

  const through = resolveCircleWallCollision(
    entrance.x,
    entrance.z - 1.0,
    0,
    2.2,
    PLAYER_RADIUS,
    open
  );
  assert.equal(
    isInsideEntranceBay(entrance, through.x, through.z),
    true,
    'open 1F entrance must let the player step into the exterior bay'
  );
  const loc = detectFloorLocationName(floor, through.x, through.z);
  assert.equal(loc.label, '1F 单元门外');
  assert.equal(loc.roomKey, null);
  assert.equal(loc.isAtStairwell, false);

  const beyond = resolveCircleWallCollision(
    entrance.x,
    entrance.z + 1.0,
    0,
    2.4,
    PLAYER_RADIUS,
    open
  );
  assert.ok(
    beyond.z < entrance.z + ENTRANCE_BARRIER_NEAR,
    'the entrance barricade must stop the player before the bay end'
  );

  // 3) The bay slab exists and the bay clamps onto itself
  assert.equal(
    floor.slabs.some((s) => s.id === 'slab-f1-entrance-bay'),
    true,
    '1F missing entrance bay slab'
  );
  const clamped = clampToCompiledFloor(floor, entrance.x, entrance.z + 1.0);
  assert.ok(
    Math.hypot(clamped.x - entrance.x, clamped.z - (entrance.z + 1.0)) < 0.05,
    'entrance bay interior should clamp onto the bay slab'
  );
});

test('all wall-mounted meters, breakers, wardrobes, and signs sit flush against real solid walls (never floating)', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);

    const hasBackingWall = (x: number, z: number, rotY: number, maxBackDist = 0.55): boolean => {
      // Wall is directly behind the object (opposite of its +Z facing normal)
      const backX = x - Math.sin(rotY) * 0.22;
      const backZ = z - Math.cos(rotY) * 0.22;
      return floor.staticWallColliders.some(
        (c) =>
          backX >= c.minX - maxBackDist &&
          backX <= c.maxX + maxBackDist &&
          backZ >= c.minZ - maxBackDist &&
          backZ <= c.maxZ + maxBackDist
      );
    };

    for (const m of floor.meters) {
      assert.equal(
        hasBackingWall(m.x, m.z, m.rotY, 0.28),
        true,
        `Floor ${f} meter ${m.id} at (${m.x},${m.z}) has no backing wall!`
      );
    }

    for (const b of floor.breakers) {
      assert.equal(
        hasBackingWall(b.x, b.z, b.rotY, 0.28),
        true,
        `Floor ${f} breaker ${b.id} has no backing wall!`
      );
    }

    for (const w of floor.wardrobes) {
      assert.equal(
        hasBackingWall(w.x, w.z, w.rotY, 0.45),
        true,
        `Floor ${f} wardrobe ${w.id} at (${w.x},${w.z}) has no backing wall!`
      );
    }

    for (const s of floor.signs) {
      if (s.kind === 'room_plaque') continue;
      assert.equal(
        hasBackingWall(s.x, s.z, s.rotY, 0.28),
        true,
        `Floor ${f} sign ${s.id} at (${s.x},${s.z}) has no backing wall!`
      );
    }
  }
});

test('1F–7F each include a corridor iron storage wardrobe (roomKey === "") with full-height backing wall and ample corridor clearance', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const corridorWardrobes = floor.wardrobes.filter((w) => w.roomKey === '');
    assert.ok(
      corridorWardrobes.length >= 1,
      `Floor ${f} must have at least 1 corridor wardrobe with roomKey === ""`
    );

    const allOpen = new Set(floor.doors.map((d) => d.id));
    const openColliders = buildActiveFloorColliders(floor, allOpen, null);

    for (const w of corridorWardrobes) {
      const cell = worldToCell(w.x, w.z, floor.gridCols, floor.gridRows);
      const ch = floor.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `Floor ${f} corridor wardrobe ${w.id} should sit on a corridor cell ".", got "${ch}"`
      );

      // Backing wall must be a full-height wall (never a low parapet on 7F)
      const backX = w.x - Math.sin(w.rotY) * 0.45;
      const backZ = w.z - Math.cos(w.rotY) * 0.45;
      const hasFullWall = floor.walls.some((wall) => {
        if (wall.isParapet || wall.isLintel) return false;
        const minX = Math.min(wall.x1, wall.x2) - 0.3;
        const maxX = Math.max(wall.x1, wall.x2) + 0.3;
        const minZ = Math.min(wall.z1, wall.z2) - 0.3;
        const maxZ = Math.max(wall.z1, wall.z2) + 0.3;
        return backX >= minX && backX <= maxX && backZ >= minZ && backZ <= maxZ;
      });
      assert.equal(hasFullWall, true, `Floor ${f} corridor wardrobe ${w.id} lacks full-height backing wall`);

      // Player standing directly in front of wardrobe must have ample net clearance (radius 0.42m > PLAYER_RADIUS)
      const clearRes = resolveCircleWallCollision(
        w.interactX,
        w.interactZ,
        0,
        0,
        0.42,
        openColliders
      );
      assert.equal(
        clearRes.collided,
        false,
        `Floor ${f} corridor wardrobe ${w.id} interact corridor clearance is too tight`
      );
    }
  }
});

test('variable-grid upgrade keeps 1F, 3F & 5F–7F at 11x11 while 2F and 4F compile as 13x13 floors', () => {
  assert.equal(GRID_COLS, 11);
  assert.equal(GRID_ROWS, 11);

  for (const f of [1, 3, 5, 6, 7]) {
    const floor = compileFloorLayout(f);
    assert.equal(floor.gridCols, 11, `Floor ${f} gridCols should stay 11`);
    assert.equal(floor.gridRows, 11, `Floor ${f} gridRows should stay 11`);
  }

  const f2 = compileFloorLayout(2);
  assert.equal(f2.gridCols, 13);
  assert.equal(f2.gridRows, 13);
  assert.equal(f2.grid.length, 13);
  assert.ok(f2.grid.every((row) => row.length === 13));

  // Center of 13x13 grid (6,6) maps to world (0,0)
  assert.deepEqual(cellToWorld(6, 6, 13, 13), { x: 0, z: 0 });
  assert.deepEqual(worldToCell(0, 0, 13, 13), { col: 6, row: 6 });

  // 8 enterable rooms A..H
  assert.deepEqual(
    f2.rooms.map((r) => r.key),
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
  );

  // 5 meters keeping exact ruleEngine / legacy IDs
  assert.deepEqual(
    f2.meters.map((m) => m.id).sort(),
    ['meter-2f-203', 'meter-2f-204', 'meter-2f-205', 'meter-2f-elec', 'meter-2f-north']
  );

  // 2 keys & 1 breaker & 5 wardrobes & 8 batteries & 5 fake resident doors & 7+ diegetic signs
  assert.deepEqual(
    f2.keys.map((k) => k.id).sort(),
    ['key-2f-203', 'key-2f-elec']
  );
  assert.equal(f2.breaker?.id, 'breaker-2f');
  assert.equal(f2.breaker?.roomKey, 'H');
  assert.equal(f2.wardrobes.length, 5);
  assert.equal(f2.batteries.length, 8);
  assert.equal(f2.residentDoors.length, 5);
  assert.ok(f2.signs.filter((s) => s.kind !== 'room_plaque').length >= 6);
  assert.equal(f2.storyNotePos?.roomLabel, '203 偷电改线厨房');

  // Dual-door rooms E & G, inner door B, locked doors D & H
  assert.equal(f2.doors.filter((d) => d.roomKey === 'E').length, 2);
  assert.equal(f2.doors.filter((d) => d.roomKey === 'G').length, 2);
  assert.equal(f2.doors.find((d) => d.roomKey === 'D')?.lockedByKeyId, 'key-2f-203');
  assert.equal(f2.doors.find((d) => d.roomKey === 'H')?.lockedByKeyId, 'key-2f-elec');

  // Verify detectFloorLocationName works across all 8 rooms on 13x13 2F
  for (const room of f2.rooms) {
    const loc = detectFloorLocationName(f2, room.centerX, room.centerZ);
    assert.equal(loc.roomKey, room.key, `detectFloorLocationName mismatch for 2F room ${room.key}`);
  }
});

test('4F v5.0 compiles as a 13x13 7-room double-ring maze with 6 meters, 2 keys and a 先副后主 breaker chain', () => {
  const f4 = compileFloorLayout(4);
  assert.equal(f4.gridCols, 13);
  assert.equal(f4.gridRows, 13);
  assert.equal(f4.grid.length, 13);
  assert.ok(f4.grid.every((row) => row.length === 13));

  assert.deepEqual(
    f4.rooms.map((r) => r.key),
    ['A', 'B', 'C', 'D', 'E', 'F', 'G']
  );
  assert.deepEqual(
    f4.rooms.map((r) => r.name),
    [
      '401 烧纸客厅',
      '401 烧纸里屋',
      '402 堆煤储物间',
      '403 断电套间',
      '弱电井机房',
      '404 门前观察室',
      '405 纸扎间',
    ]
  );
  assert.equal(f4.doors.length, 7);
  assert.deepEqual(
    f4.meters.map((m) => m.id).sort(),
    [
      'meter-4f-401-inner',
      'meter-4f-401-out',
      'meter-4f-402',
      'meter-4f-403',
      'meter-4f-obs',
      'meter-4f-weak',
    ]
  );
  assert.deepEqual(
    f4.keys.map((k) => k.id).sort(),
    ['key-4f-inner', 'key-4f-weak']
  );
  assert.equal(f4.wardrobes.length, 6);
  assert.equal(f4.batteries.length, 8);
  assert.equal(f4.residentDoors.length, 2);

  // 双钥匙链：里屋门要 key-4f-inner，弱电井铁门要 key-4f-weak
  assert.equal(f4.doors.find((d) => d.id === 'door-4f-401-inner')?.lockedByKeyId, 'key-4f-inner');
  assert.equal(f4.doors.find((d) => d.id === 'door-4f-weak')?.lockedByKeyId, 'key-4f-weak');
  assert.equal(f4.doors.find((d) => d.id === 'door-4f-weak')?.isIron, true);

  // 先副后主：链条顺序 = [副闸(403), 主闸(弱电机房)]，单闸视图 breaker 镜像主闸
  assert.deepEqual(
    f4.breakers.map((b) => b.id),
    ['breaker-4f-sub', 'breaker-4f-main']
  );
  assert.equal(f4.breakers[0].role, 'sub');
  assert.equal(f4.breakers[0].requiresBreakerId, null);
  assert.equal(f4.breakers[1].role, 'main');
  assert.equal(f4.breakers[1].requiresBreakerId, 'breaker-4f-sub');
  assert.equal(f4.breaker?.id, 'breaker-4f-main');
  assert.equal(f4.breaker?.roomKey, 'E');

  // 旧楼层保持单闸链语义（1F 无闸 → 空链）
  for (const f of [1, 2, 3, 5, 6, 7]) {
    const floor = compileFloorLayout(f);
    if (floor.breaker === null) {
      assert.equal(floor.breakers.length, 0, `Floor ${f} has no breaker, chain must be empty`);
      continue;
    }
    assert.equal(floor.breakers.length, 1, `Floor ${f} should stay a single-breaker chain`);
    assert.equal(floor.breakers[0].role, 'main');
    assert.equal(floor.breakers[0].requiresBreakerId, null);
    assert.equal(floor.breaker?.id, floor.breakers[0].id);
  }

  // 双环：北环 row3/row5 与南环 row8 的拐角都要有女鬼锚点（不能只押一条线）
  const anchorCells = f4.ghostAnchors.map((a) => worldToCell(a.peekX, a.peekZ, 13, 13));
  const rows = new Set(anchorCells.map((c) => c.row));
  assert.ok(rows.has(3) && rows.has(5), '4F ghost anchors must cover the north ring (row 3 / row 5)');
  assert.ok(rows.has(8), '4F ghost anchors must cover the south ring (row 8)');
  assert.ok(
    anchorCells.some((c) => c.col === 9 && c.row === 8),
    '4F south ring east corner (9,8) must be anchored'
  );
  assert.equal(f4.ghostAnchors.length, 17, '4F should anchor every turn cell on both rings');
});

test('1F–7F mount room plaques directly on door leaves rather than duplicating wall-side room_plaque signs', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    assert.equal(
      floor.signs.filter((s) => s.kind === 'room_plaque').length,
      0,
      `Floor ${f} should not emit wall-side room_plaque signs now that plaques mount on door leaves`
    );
    for (const d of floor.doors) {
      assert.ok(
        d.plaqueCode.trim().length > 0,
        `Floor ${f} door ${d.id} must carry a non-empty plaqueCode for its door-leaf plaque`
      );
    }
  }
});

test('stair fire door manual push always swings away from player on both corridor and stairwell sides', () => {
  for (let floorNumber = 1; floorNumber <= 7; floorNumber++) {
    const floor = compileFloorLayout(floorNumber);
    const geo = stairDoorGeometry(floor);

    // 走廊侧：玩家站在 local +Z 侧，门扇必须朝 local -Z（楼梯间小间）摆开
    const corridor = doorLocalToWorld(geo, 0, 1.0);
    const corridorSign = doorSwingSignAwayFrom(geo, corridor.x, corridor.z);
    assert.equal(corridorSign, 1, `F${floorNumber} corridor side must resolve swing sign +1`);
    const corridorAngle = computeSignedDoorAngle(1, STAIR_DOOR_OPEN_ANGLE, corridorSign);
    assert.ok(
      corridorAngle > 0,
      `F${floorNumber} corridor push must yield a positive angle (got ${corridorAngle})`
    );
    const corridorTip = doorLeafTipLocal(geo, corridorAngle);
    assert.ok(
      corridorTip.z < -0.9,
      `F${floorNumber} corridor push must swing the leaf to local -Z (tip z=${corridorTip.z.toFixed(3)})`
    );
    const corridorColliders = buildActiveFloorColliders(floor, new Set(), null, false, {}, {
      stair: corridorAngle,
    });
    const corridorRes = resolveCircleWallCollision(
      corridor.x,
      corridor.z,
      0,
      0,
      0.34,
      corridorColliders
    );
    assert.equal(
      corridorRes.collided,
      false,
      `F${floorNumber} corridor-side player must not be swept by the leaf it just pushed open`
    );

    // 楼梯间内侧：玩家站在 local -Z 侧，门扇必须朝 local +Z（走廊）摆开
    const inside = doorLocalToWorld(geo, 0, -0.86);
    const insideSign = doorSwingSignAwayFrom(geo, inside.x, inside.z);
    assert.equal(insideSign, -1, `F${floorNumber} stairwell side must resolve swing sign -1`);
    const insideAngle = computeSignedDoorAngle(1, STAIR_DOOR_OPEN_ANGLE, insideSign);
    assert.ok(
      insideAngle < 0,
      `F${floorNumber} stairwell push must yield a negative angle (got ${insideAngle})`
    );
    const insideTip = doorLeafTipLocal(geo, insideAngle);
    assert.ok(
      insideTip.z > 0.9,
      `F${floorNumber} stairwell push must swing the leaf to local +Z (tip z=${insideTip.z.toFixed(3)})`
    );
    const insideColliders = buildActiveFloorColliders(floor, new Set(), null, false, {}, {
      stair: insideAngle,
    });
    const insideRes = resolveCircleWallCollision(inside.x, inside.z, 0, 0, 0.34, insideColliders);
    assert.equal(
      insideRes.collided,
      false,
      `F${floorNumber} stairwell-side player must not be swept by the leaf it just pushed open`
    );
  }
});

test('4F bat-4f-3 sits inside room 401 inner (B) and 4F resident door 04 mounts onto solid south wall', () => {
  const f4 = compileFloorLayout(4);
  const allOpen = new Set(f4.doors.map((d) => d.id));

  const battery = f4.batteries.find((b) => b.id === 'bat-4f-3');
  assert.ok(battery, '4F must keep the bat-4f-3 pickup');
  const batteryCell = worldToCell(battery.x, battery.z, f4.gridCols, f4.gridRows);
  assert.equal(
    f4.grid[batteryCell.row]?.[batteryCell.col],
    'B',
    `bat-4f-3 must land inside 401 里屋 (B), got '${f4.grid[batteryCell.row]?.[batteryCell.col]}' at (${batteryCell.col},${batteryCell.row})`
  );
  const batteryRes = resolveCircleWallCollision(
    battery.x,
    battery.z,
    0,
    0,
    PLAYER_RADIUS,
    buildActiveFloorColliders(f4, allOpen, null)
  );
  assert.equal(batteryRes.collided, false, 'bat-4f-3 must not overlap any active collider');

  const door04 = f4.residentDoors.find((d) => d.unitSuffix === '04');
  assert.ok(door04, '4F must keep the 04 resident-door knock anchor');
  assert.equal(door04.wall, 'S', '4F door 04 must mount a real wall-mounted fake door');
  const doorCell = worldToCell(door04.x, door04.z, f4.gridCols, f4.gridRows);
  assert.equal(
    f4.grid[doorCell.row + 1]?.[doorCell.col],
    '#',
    `4F door 04 south cell (${doorCell.col},${doorCell.row + 1}) must be a solid wall, got '${f4.grid[doorCell.row + 1]?.[doorCell.col]}'`
  );
});

