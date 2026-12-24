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
  FLOOR_3_FURNITURE_PLACEMENTS,
  FLOOR_4_FURNITURE_PLACEMENTS,
  FLOOR_5_FURNITURE_PLACEMENTS,
  FLOOR_6_FURNITURE_PLACEMENTS,
  FLOOR_7_FURNITURE_PLACEMENTS,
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

const FLOOR_3_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_301_bed: 'prop_301_bed_90s.glb',
  furn_301_curtain: 'prop_301_curtain_90s.glb',
  furn_303_sofa: 'prop_303_sofa_90s.glb',
  furn_303_fan: 'prop_303_fan_90s.glb',
  furn_elec_cabinet: 'prop_elec_cabinet_90s.glb',
  furn_coal_heap: 'prop_coal_heap_90s.glb',
  furn_floor3_clutter: 'prop_floor3_clutter_90s.glb',
  furn_courtyard_railing: 'prop_courtyard_railing_90s.glb',
};

const FLOOR_4_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_401_brazier: 'prop_401_brazier_90s.glb',
  furn_401_inner_altar: 'prop_401_inner_altar_90s.glb',
  furn_402_coal_crate: 'prop_402_coal_crate_90s.glb',
  furn_403_emergency_lamp: 'prop_403_emergency_lamp_90s.glb',
  furn_405_paper_effigy: 'prop_405_paper_effigy_90s.glb',
  furn_405_paper_craft_table: 'prop_405_paper_craft_table_90s.glb',
  furn_405_white_lantern: 'prop_405_white_lantern_90s.glb',
  furn_floor4_corridor_altar: 'prop_floor4_corridor_altar_90s.glb',
};

const FLOOR_5_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_501_mourning_altar: 'prop_501_mourning_altar_90s.glb',
  furn_501_funeral_wreath: 'prop_501_funeral_wreath_90s.glb',
  furn_505_opera_trunk: 'prop_505_opera_trunk_90s.glb',
  furn_505_costume_rack: 'prop_505_costume_rack_90s.glb',
  furn_5f_fire_pump: 'prop_5f_fire_pump_90s.glb',
};

const FLOOR_6_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_603_burnt_stove: 'prop_603_burnt_stove_90s.glb',
  furn_6f_water_manifold: 'prop_6f_water_manifold_90s.glb',
  furn_404_burnt_shrine: 'prop_404_burnt_shrine_90s.glb',
  furn_404_charred_bed: 'prop_404_charred_bed_90s.glb',
};

const FLOOR_7_NEW_PROP_FILES: Readonly<Record<string, string>> = {
  furn_7f_water_tank_pump: 'prop_7f_water_tank_pump_90s.glb',
  furn_7f_drying_rack: 'prop_7f_drying_rack_90s.glb',
  furn_7f_master_console: 'prop_7f_master_console_90s.glb',
  furn_7f_roof_ac_unit: 'prop_7f_roof_ac_unit_90s.glb',
  furn_7f_roof_antenna_junk: 'prop_7f_roof_antenna_junk_90s.glb',
};

const TOTAL_1F_GLB_BUDGET_BYTES = 4 * 1024 * 1024; // 4 MB budget for all 10 1F antique GLBs
const MAX_2F_PROP_GLB_BYTES = 500 * 1024; // 500 KB max budget per 2F prop GLB
const MAX_3F_PROP_GLB_BYTES = 450 * 1024; // 450 KB (460800 bytes) strict max budget per 3F prop GLB
const MAX_4F_PROP_GLB_BYTES = 450 * 1024; // 450 KB (460800 bytes) strict max budget per 4F prop GLB
const MAX_5F_PROP_GLB_BYTES = 450 * 1024; // 450 KB (460800 bytes) strict max budget per 5F prop GLB
const MAX_6F_PROP_GLB_BYTES = 450 * 1024; // 450 KB (460800 bytes) strict max budget per 6F prop GLB
const MAX_7F_PROP_GLB_BYTES = 450 * 1024; // 450 KB (460800 bytes) strict max budget per 7F prop GLB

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

test('all 10 1F furn_*.glb, 7 new 2F, 8 new 3F, 8 new 4F, 5 new 5F, 4 new 6F and 5 new 7F prop_*_90s.glb files exist, are valid GLBs, and stay within size budgets', () => {
  assert.equal(
    Object.keys(FURNITURE_DIMENSIONS).length,
    47,
    'Expected 10 1F + 7 2F + 8 3F + 8 4F + 5 5F + 4 6F + 5 7F furniture kinds'
  );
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

  for (const [kind, fileName] of Object.entries(FLOOR_3_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 3F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size < MAX_3F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB, ${stat.size} bytes) must be strictly < 450 KB (${MAX_3F_PROP_GLB_BYTES} bytes)`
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

  for (const [kind, fileName] of Object.entries(FLOOR_4_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 4F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size < MAX_4F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB, ${stat.size} bytes) must be strictly < 450 KB (${MAX_4F_PROP_GLB_BYTES} bytes)`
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

  for (const [kind, fileName] of Object.entries(FLOOR_5_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 5F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size < MAX_5F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB, ${stat.size} bytes) must be strictly < 450 KB (${MAX_5F_PROP_GLB_BYTES} bytes)`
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

  for (const [kind, fileName] of Object.entries(FLOOR_6_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 6F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size < MAX_6F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB, ${stat.size} bytes) must be strictly < 450 KB (${MAX_6F_PROP_GLB_BYTES} bytes)`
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

  for (const [kind, fileName] of Object.entries(FLOOR_7_NEW_PROP_FILES)) {
    const filePath = path.join(modelsDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing 7F exported GLB asset for ${kind}: ${filePath}`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 1024, `${fileName} is suspiciously small (${stat.size} bytes)`);
    assert.ok(
      stat.size < MAX_7F_PROP_GLB_BYTES,
      `${fileName} (${(stat.size / 1024).toFixed(1)} KB, ${stat.size} bytes) must be strictly < 450 KB (${MAX_7F_PROP_GLB_BYTES} bytes)`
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

test('1F, 2F, 3F, 4F, 5F, 6F & 7F furniture placements cover all curated kinds (100% 1F-7F coverage), and attach colliders properly', () => {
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

  const f3Placements = getFloorFurniturePlacements(3);
  assert.equal(f3Placements.length, FLOOR_3_FURNITURE_PLACEMENTS.length);
  assert.equal(f3Placements.length, 30, 'Expected 16 room + 12 courtyard railing + 2 corridor clutter placements on 3F');
  const used3fKinds = new Set(f3Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_3_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used3fKinds.has(kind), true, `3F prop kind ${kind} is never placed on 3F`);
  }
  const used3fRooms = new Set(f3Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', 'D', ''] as const) {
    assert.equal(used3fRooms.has(rk), true, `3F roomKey "${rk}" has no curated furniture placements`);
  }
  const f3ExteriorPlacements = getFloorFurniturePlacements(3, '');
  assert.equal(
    f3ExteriorPlacements.length,
    14,
    'Expected 12 courtyard railings + 2 corridor clutter placements via getFloorFurniturePlacements(3, "")'
  );

  // Rug, ceiling lantern, ceiling fan, and parapet railings must be non-colliding and non-shadow-casting
  for (const p of [
    ...f1Placements,
    ...f2Placements,
    ...f3Placements,
    ...getFloorFurniturePlacements(4),
    ...getFloorFurniturePlacements(5),
    ...getFloorFurniturePlacements(6),
  ]) {
    if (
      p.kind === 'furn_rug' ||
      p.kind === 'furn_lantern' ||
      p.kind === 'furn_405_white_lantern' ||
      p.kind === 'furn_303_fan' ||
      p.kind === 'furn_courtyard_railing'
    ) {
      assert.equal(p.footprint, null, `${p.id} (${p.kind}) must have null footprint`);
      assert.equal(p.castShadow, false, `${p.id} (${p.kind}) must have castShadow=false`);
    } else {
      assert.ok(p.footprint !== null, `${p.id} (${p.kind}) should have a solid footprint`);
      if (p.kind === 'furn_301_curtain') {
        assert.equal(p.castShadow, false, `${p.id} (${p.kind}) wall-mounted curtain must have castShadow=false`);
      }
    }
  }

  // 4F v5.0 curated placements: all 7 rooms + 4 corridor props + all 8 dedicated 4F GLBs covered
  const f4Placements = getFloorFurniturePlacements(4);
  assert.equal(f4Placements.length, FLOOR_4_FURNITURE_PLACEMENTS.length);
  assert.equal(f4Placements.length, 26, 'Expected 22 room + 4 corridor furniture placements on 4F');
  const used4fKinds = new Set(f4Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_4_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used4fKinds.has(kind), true, `4F prop kind ${kind} is never placed on 4F`);
  }
  const used4fRooms = new Set(f4Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', 'D', 'E', 'F', 'G', ''] as const) {
    assert.equal(used4fRooms.has(rk), true, `4F roomKey "${rk}" has no curated furniture placements`);
  }
  assert.equal(
    getFloorFurniturePlacements(4, '').length,
    4,
    'Expected 4 corridor ritual/clutter placements via getFloorFurniturePlacements(4, "")'
  );
  for (const p of f4Placements) {
    assert.ok(p.id.startsWith('f4-'), `4F placement ${p.id} must use the f4- id prefix`);
  }

  // 5F curated placements: all 4 rooms + corridor props + all 5 dedicated 5F GLBs covered
  const f5Placements = getFloorFurniturePlacements(5);
  assert.equal(f5Placements.length, FLOOR_5_FURNITURE_PLACEMENTS.length);
  assert.equal(f5Placements.length, 23, 'Expected 20 room + 3 corridor furniture placements on 5F');
  const used5fKinds = new Set(f5Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_5_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used5fKinds.has(kind), true, `5F prop kind ${kind} is never placed on 5F`);
  }
  const used5fRooms = new Set(f5Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', 'D', ''] as const) {
    assert.equal(used5fRooms.has(rk), true, `5F roomKey "${rk}" has no curated furniture placements`);
  }
  assert.equal(
    getFloorFurniturePlacements(5, '').length,
    3,
    'Expected 3 corridor ritual placements via getFloorFurniturePlacements(5, "")'
  );
  for (const p of f5Placements) {
    assert.ok(p.id.startsWith('f5-'), `5F placement ${p.id} must use the f5- id prefix`);
  }
  // Room C (505 戏服储藏室) is a split west/east pair around the central corridor
  const roomCSolids = f5Placements.filter((p) => p.roomKey === 'C' && p.footprint !== null);
  assert.ok(
    roomCSolids.filter((p) => p.x < 0).length >= 2,
    'Expected at least 2 solid 5F placements in the Room C west block'
  );
  assert.ok(
    roomCSolids.filter((p) => p.x > 0).length >= 2,
    'Expected at least 2 solid 5F placements in the Room C east block'
  );

  // 6F v6.0 curated placements: all 5 rooms + 3 corridor props + all 4 dedicated 6F GLBs covered
  const f6Placements = getFloorFurniturePlacements(6);
  assert.equal(f6Placements.length, FLOOR_6_FURNITURE_PLACEMENTS.length);
  assert.equal(f6Placements.length, 18, 'Expected 15 room + 3 corridor furniture placements on 6F');
  const used6fKinds = new Set(f6Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_6_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used6fKinds.has(kind), true, `6F prop kind ${kind} is never placed on 6F`);
  }
  const used6fRooms = new Set(f6Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', 'D', 'E', ''] as const) {
    assert.equal(used6fRooms.has(rk), true, `6F roomKey "${rk}" has no curated furniture placements`);
  }
  assert.equal(
    getFloorFurniturePlacements(6, '').length,
    3,
    'Expected 3 corridor clutter/altar placements via getFloorFurniturePlacements(6, "")'
  );
  for (const p of f6Placements) {
    assert.ok(p.id.startsWith('f6-'), `6F placement ${p.id} must use the f6- id prefix`);
  }

  // 7F v7.0 curated placements: all 3 rooms + 6 open-sky rooftop props + all 5 dedicated 7F GLBs covered
  const f7Placements = getFloorFurniturePlacements(7);
  assert.equal(f7Placements.length, FLOOR_7_FURNITURE_PLACEMENTS.length);
  assert.equal(f7Placements.length, 18, 'Expected 12 room + 6 open-sky rooftop placements on 7F');
  assert.equal(
    f7Placements.filter((p) => p.roomKey !== '').length,
    12,
    'Expected 12 room-mounted 7F placements (3 in A + 4 in B + 5 in C)'
  );
  const used7fKinds = new Set(f7Placements.map((p) => p.kind));
  for (const kind of Object.keys(FLOOR_7_NEW_PROP_FILES) as FurnitureKind[]) {
    assert.equal(used7fKinds.has(kind), true, `7F prop kind ${kind} is never placed on 7F`);
  }
  const used7fRooms = new Set(f7Placements.map((p) => p.roomKey));
  for (const rk of ['A', 'B', 'C', ''] as const) {
    assert.equal(used7fRooms.has(rk), true, `7F roomKey "${rk}" has no curated furniture placements`);
  }
  assert.equal(
    getFloorFurniturePlacements(7, '').length,
    6,
    'Expected 6 open-sky rooftop placements via getFloorFurniturePlacements(7, "")'
  );
  for (const p of f7Placements) {
    assert.ok(p.id.startsWith('f7-'), `7F placement ${p.id} must use the f7- id prefix`);
  }

  // Every floor 1F-7F must carry its own curated furniture colliders and never leak another floor's
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const active = buildActiveFloorColliders(floor, new Set(), null);
    const ownTag = `furn${f}f-`;
    for (const c of active) {
      if (!/^furn\d+f-/.test(c.id)) continue;
      assert.ok(
        c.id.startsWith(ownTag),
        `Floor ${f} must only include its own ${ownTag}* furniture colliders (got ${c.id})`
      );
    }
    assert.equal(
      active.some((c) => c.id.startsWith(ownTag)),
      true,
      `Floor ${f} should include at least one curated ${ownTag}* furniture collider`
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

  const floor3 = compileFloorLayout(3);
  const f3Colliders = buildFloorFurnitureColliders(3);
  const activeF3 = buildActiveFloorColliders(floor3, new Set(), null);
  for (const c of f3Colliders) {
    assert.equal(
      activeF3.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(3F) is missing furniture collider ${c.id}`
    );
  }
  const f3AutoRoomColliders = buildRoomFurnitureColliders(floor3.rooms, 3);
  assert.equal(
    f3AutoRoomColliders.some((c) => c.id.startsWith('furniture-A-')),
    false,
    '3F Room A (bedroom) must drop legacy procedural bed collider once curated GLB bed is registered'
  );
  assert.equal(
    f3AutoRoomColliders.some((c) => c.id.startsWith('furniture-C-')),
    true,
    '3F Room C (electrical) must retain its auto transformer collider'
  );

  const floor4 = compileFloorLayout(4);
  const f4Colliders = buildFloorFurnitureColliders(4);
  const activeF4 = buildActiveFloorColliders(floor4, new Set(), null);
  for (const c of f4Colliders) {
    assert.equal(
      activeF4.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(4F) is missing furniture collider ${c.id}`
    );
  }
  const f4AutoRoomColliders = buildRoomFurnitureColliders(floor4.rooms, 4);
  assert.equal(
    f4AutoRoomColliders.some((c) => c.id.startsWith('furniture-B-')),
    false,
    '4F Room B (401 里屋 bedroom) must drop legacy procedural bed collider once curated GLB bed is registered'
  );
  assert.equal(
    f4AutoRoomColliders.some((c) => c.id.startsWith('furniture-E-')),
    true,
    '4F Room E (弱电井机房 electrical) must retain its auto transformer collider'
  );

  const floor5 = compileFloorLayout(5);
  const f5Colliders = buildFloorFurnitureColliders(5);
  const activeF5 = buildActiveFloorColliders(floor5, new Set(), null);
  for (const c of f5Colliders) {
    assert.equal(
      activeF5.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(5F) is missing furniture collider ${c.id}`
    );
  }
  const f5AutoRoomColliders = buildRoomFurnitureColliders(floor5.rooms, 5);
  assert.equal(
    f5AutoRoomColliders.some((c) => c.id.startsWith('furniture-A-')),
    false,
    '5F Room A (501 设灵堂屋 mourning_hall) must drop legacy procedural altar collider once curated GLB altar is registered'
  );
  assert.equal(
    f5AutoRoomColliders.some((c) => c.id.startsWith('furniture-B-')),
    false,
    '5F Room B (502 守夜偏房 bedroom) must drop legacy procedural bed collider once curated GLB bed is registered'
  );
  assert.equal(
    f5AutoRoomColliders.some((c) => c.id.startsWith('furniture-D-')),
    true,
    '5F Room D (消防水泵房 electrical) must retain its auto transformer collider'
  );

  const floor6 = compileFloorLayout(6);
  const f6Colliders = buildFloorFurnitureColliders(6);
  const activeF6 = buildActiveFloorColliders(floor6, new Set(), null);
  for (const c of f6Colliders) {
    assert.equal(
      activeF6.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(6F) is missing furniture collider ${c.id}`
    );
  }
  const f6AutoRoomColliders = buildRoomFurnitureColliders(floor6.rooms, 6);
  assert.equal(
    f6AutoRoomColliders.some((c) => c.id.startsWith('furniture-B-')),
    false,
    '6F Room B (601 猫眼暗间 bedroom) must drop legacy procedural bed collider once curated GLB bed is registered'
  );
  assert.equal(
    f6AutoRoomColliders.some((c) => c.id.startsWith('furniture-D-')),
    true,
    '6F Room D (水表控制室 electrical) must retain its auto transformer collider'
  );

  const floor7 = compileFloorLayout(7);
  const f7Colliders = buildFloorFurnitureColliders(7);
  const activeF7 = buildActiveFloorColliders(floor7, new Set(), null);
  for (const c of f7Colliders) {
    assert.equal(
      activeF7.some((a) => a.id === c.id),
      true,
      `buildActiveFloorColliders(7F) is missing furniture collider ${c.id}`
    );
  }
  const f7AutoRoomColliders = buildRoomFurnitureColliders(floor7.rooms, 7);
  assert.equal(
    f7AutoRoomColliders.some((c) => c.id.startsWith('furniture-A-')),
    false,
    '7F Room A (电梯水箱机房 rooftop_pump) must drop the legacy procedural water-pump collider once curated GLBs are registered'
  );
  assert.equal(
    f7AutoRoomColliders.some((c) => c.id.startsWith('furniture-C-')),
    true,
    '7F Room C (天台总配电室 electrical) must retain its auto transformer collider'
  );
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
      // 门扇现在按"远离触发者"决定摆向：走廊侧扫掠区同样必须留空。
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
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
      // 电表箱门可以换铰链侧（朝玩家对侧开），镜像后的扫掠区同样不能压家具。
      ...buildDoorLeafAabbs(meterDoorGeometry(floor1, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor1, m, true), 1.0, 4),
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

  // Phase B: Open all doors unlocked by Phase A keys (independent tape space, no stairwell fire door)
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
      // 门扇现在按"远离触发者"决定摆向：走廊侧扫掠区同样必须留空。
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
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
      ...buildDoorLeafAabbs(meterDoorGeometry(floor2, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor2, m, true), 1.0, 4),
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

  // Phase B: Open all doors unlocked by Phase A keys (independent tape space, no stairwell fire door)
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

test('every 3F furniture, courtyard railing, and corridor clutter stays inside bounds, aligns 1:1 with all 12 parapets, and has zero overlaps against gameplay interactables or Room C transformer', () => {
  const floor3 = compileFloorLayout(3);
  const roomByKey = new Map(floor3.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor3.rooms, 3);
  assert.ok(
    existingRoomFurniture.some((c) => c.id.startsWith('furniture-C-')),
    'Expected 3F Room C auto transformer collider'
  );

  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];
  const railings: FloorFurniturePlacement[] = [];

  for (const p of FLOOR_3_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(p.y >= 0, `3F placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT + 0.001,
      `3F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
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
      assert.ok(room, `3F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds = computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `3F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else if (p.kind === 'furn_courtyard_railing') {
      assert.equal(p.y, 1.12, `3F courtyard railing ${p.id} must sit at parapet top y=1.12`);
      assert.equal(p.footprint, null, `3F courtyard railing ${p.id} must have null footprint`);
      assert.equal(p.castShadow, false, `3F courtyard railing ${p.id} must have castShadow=false`);
      railings.push(p);
    } else {
      // Corridor clutter must sit on a walkable corridor cell and never intersect any wall collider
      const cell = worldToCell(p.x, p.z, floor3.gridCols, floor3.gridRows);
      const ch = floor3.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `3F corridor placement ${p.id} at (${p.x}, ${p.z}) must sit on a corridor '.' cell (got '${ch}')`
      );
      for (const wall of floor3.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `3F corridor placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 3);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // 1:1 alignment between all 12 courtyard railings and the 12 isParapet courtyard walls at y=1.12
  const parapets = floor3.walls.filter((w) => w.isParapet);
  assert.equal(parapets.length, 12, 'Expected exactly 12 isParapet courtyard walls on 3F');
  assert.equal(railings.length, 12, 'Expected exactly 12 courtyard railing placements on 3F');
  assert.ok(
    Math.abs(FURNITURE_DIMENSIONS.furn_courtyard_railing.widthX - CELL_SIZE) < 0.005,
    `furn_courtyard_railing widthX (${FURNITURE_DIMENSIONS.furn_courtyard_railing.widthX}) must match CELL_SIZE (${CELL_SIZE})`
  );
  const matchedRailingIds = new Set<string>();
  for (const wall of parapets) {
    assert.equal(wall.height, 1.12, `3F parapet wall ${wall.id} height must be 1.12m`);
    const wallCenterX = (wall.x1 + wall.x2) * 0.5;
    const wallCenterZ = (wall.z1 + wall.z2) * 0.5;
    const wallLen = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    assert.ok(
      Math.abs(wallLen - CELL_SIZE) < 0.005,
      `3F parapet wall ${wall.id} length (${wallLen.toFixed(3)}) must match CELL_SIZE (${CELL_SIZE})`
    );
    const match = railings.find(
      (r) => Math.abs(r.x - wallCenterX) < 0.005 && Math.abs(r.z - wallCenterZ) < 0.005
    );
    assert.ok(
      match,
      `No 3F courtyard railing aligned with parapet wall ${wall.id} at (${wallCenterX}, ${wallCenterZ})`
    );
    matchedRailingIds.add(match.id);
    // Verify local +Z (sin(rotY), cos(rotY)) points inward toward the courtyard center (0, 0)
    const dirX = Math.sin(match.rotY);
    const dirZ = Math.cos(match.rotY);
    const toCenterDot = dirX * -match.x + dirZ * -match.z;
    assert.ok(
      toCenterDot > 4.0,
      `3F railing ${match.id} at (${match.x}, ${match.z}) rotY=${match.rotY} does not face inward (+Z into courtyard)`
    );
  }
  assert.equal(matchedRailingIds.size, 12, 'Each 3F parapet wall must match a distinct courtyard railing');

  // Pairwise non-overlap between 3F solid furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `3F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (Room C auto transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `3F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 4 3F door swing zones + closed leaf
  for (const door of floor3.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
      // 门扇现在按"远离触发者"决定摆向：走廊侧扫掠区同样必须留空。
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `3F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against all 4 wardrobes (footprint + interact point)
  assert.equal(floor3.wardrobes.length, 4, 'Expected 4 wardrobes on 3F');
  for (const w of floor3.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `3F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `3F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 4 meters (interact points & meter cabinet door swing)
  assert.equal(floor3.meters.length, 4, 'Expected 4 meters on 3F');
  for (const m of floor3.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor3, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor3, m), 1.0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor3, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor3, m, true), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `3F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox),
          false,
          `3F furniture ${entry.placement.id} overlaps meter ${m.id} cabinet door!`
        );
      }
    }
  }

  // Non-overlap against breaker-3f interact point
  assert.ok(floor3.breaker, 'Expected 3F to have breaker-3f');
  for (const entry of solidEntries) {
    const dist = pointDistanceToAabb(floor3.breaker.interactX, floor3.breaker.interactZ, entry.aabb);
    assert.ok(
      dist >= PLAYER_RADIUS,
      `3F furniture ${entry.placement.id} blocks breaker ${floor3.breaker.id} interact point (dist=${dist.toFixed(3)}m)`
    );
  }

  // Non-overlap against key-3f-elec, note-3f, and all 6 batteries
  assert.ok(floor3.keys.some((k) => k.id === 'key-3f-elec'), 'Expected key-3f-elec on 3F');
  for (const k of floor3.keys) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `3F furniture ${entry.placement.id} overlaps key ${k.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  assert.ok(floor3.storyNotePos, 'Expected note-3f on 3F');
  for (const entry of solidEntries) {
    const dist = pointDistanceToAabb(floor3.storyNotePos.x, floor3.storyNotePos.z, entry.aabb);
    assert.ok(
      dist >= PLAYER_RADIUS,
      `3F furniture ${entry.placement.id} overlaps 3F story note (dist=${dist.toFixed(3)}m)`
    );
  }

  assert.equal(floor3.batteries.length, 6, 'Expected 6 batteries on 3F');
  for (const b of floor3.batteries) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `3F furniture ${entry.placement.id} overlaps battery ${b.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 3F with active furniture colliders verifies 100% reachability of key-3f-elec, all 4 rooms, 4 meters, 4 wardrobes, breaker-3f, note-3f, 6 batteries, and far corridor anchor', () => {
  const floor3 = compileFloorLayout(3);

  // Phase A: Only initially unlocked doors can be opened
  const phaseADoors = new Set(
    floor3.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id)
  );
  const phaseAColliders = buildActiveFloorColliders(floor3, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor3, phaseAColliders, 0.25);

  const collectedKeys = new Set<string>();
  for (const k of floor3.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 3F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
    collectedKeys.add(k.id);
  }
  assert.equal(collectedKeys.has('key-3f-elec'), true, 'Phase A must reach key-3f-elec');

  // Phase B: Open all doors unlocked by Phase A keys (no stairwell fire door)
  const phaseBDoors = new Set(
    floor3.doors
      .filter((d) => !d.lockedByKeyId || collectedKeys.has(d.lockedByKeyId))
      .map((d) => d.id)
  );
  const phaseBColliders = buildActiveFloorColliders(floor3, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor3, phaseBColliders, 0.25);

  assert.equal(floor3.rooms.length, 4, 'Expected 4 rooms on 3F');
  for (const room of floor3.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 3F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor3.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 3F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor3.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 3F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  assert.ok(floor3.breaker, 'Expected 3F to have breaker-3f');
  assert.equal(
    phaseB.hasReachableNear(floor3.breaker.interactX, floor3.breaker.interactZ, 0.45),
    true,
    `Phase B: 3F breaker ${floor3.breaker.id} interact point is unreachable!`
  );

  assert.ok(floor3.storyNotePos, 'Expected 3F to have note-3f');
  assert.equal(
    phaseB.hasReachableNear(floor3.storyNotePos.x, floor3.storyNotePos.z, 0.95),
    true,
    `Phase B: 3F story note at (${floor3.storyNotePos.x}, ${floor3.storyNotePos.z}) is unreachable!`
  );

  for (const b of floor3.batteries) {
    const bc = worldToCell(b.x, b.z, floor3.gridCols, floor3.gridRows);
    const ch = floor3.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 3F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor3.stairExit.x, floor3.stairExit.z, 0.55),
    true,
    `Phase B: 3F stair exit (${floor3.stairExit.x}, ${floor3.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor3.stairwell.outsideX, floor3.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 3F stairwell approach (${floor3.stairwell.outsideX}, ${floor3.stairwell.outsideZ}) is unreachable!`
  );
});

test('4F v5.0 curated room & corridor furniture stays inside bounds and never blocks doors, wardrobes, meters, dual breakers, keys, note or batteries', () => {
  const floor4 = compileFloorLayout(4);
  const roomByKey = new Map(floor4.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor4.rooms, 4);
  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];

  assert.equal(floor4.rooms.length, 7, 'Expected 7 rooms on 4F v5.0');
  assert.equal(floor4.doors.length, 7, 'Expected 7 doors on 4F v5.0');
  assert.equal(floor4.meters.length, 6, 'Expected 6 meters on 4F v5.0');
  assert.equal(floor4.wardrobes.length, 6, 'Expected 6 wardrobes on 4F v5.0');
  assert.equal(floor4.keys.length, 2, 'Expected 2 keys on 4F v5.0');
  assert.equal(floor4.breakers.length, 2, 'Expected 2 breakers (sub + main) on 4F v5.0');
  assert.equal(floor4.batteries.length, 8, 'Expected 8 batteries on 4F v5.0');

  for (const p of FLOOR_4_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT,
      `4F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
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
      assert.ok(room, `4F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds = computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `4F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else {
      const cell = worldToCell(p.x, p.z, floor4.gridCols, floor4.gridRows);
      const ch = floor4.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `4F corridor placement ${p.id} at (${p.x}, ${p.z}) must sit on a corridor '.' cell (got '${ch}')`
      );
      for (const wall of floor4.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `4F corridor placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 4);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // Pairwise non-overlap between 4F solid furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `4F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (Room E auto transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `4F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 7 door swing zones + closed leaf
  for (const door of floor4.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
      // 门扇现在按"远离触发者"决定摆向：走廊侧扫掠区同样必须留空。
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `4F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against all 6 wardrobes (footprint + interact point)
  for (const w of floor4.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `4F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `4F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 6 meters (interact points & meter cabinet door swing)
  for (const m of floor4.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor4, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor4, m), 1.0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor4, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor4, m, true), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `4F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox),
          false,
          `4F furniture ${entry.placement.id} overlaps meter ${m.id} cabinet door!`
        );
      }
    }
  }

  // Non-overlap against both breaker interact points (sub 403 + main 弱电井)
  for (const br of floor4.breakers) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(br.interactX, br.interactZ, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `4F furniture ${entry.placement.id} blocks breaker ${br.id} interact point (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against both keys, the story note, and all 8 batteries
  for (const k of floor4.keys) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `4F furniture ${entry.placement.id} overlaps key ${k.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }

  assert.ok(floor4.storyNotePos, 'Expected 4F story note (402 堆煤储物间)');
  for (const entry of solidEntries) {
    const dist = pointDistanceToAabb(floor4.storyNotePos.x, floor4.storyNotePos.z, entry.aabb);
    assert.ok(
      dist >= PLAYER_RADIUS,
      `4F furniture ${entry.placement.id} overlaps 4F story note (dist=${dist.toFixed(3)}m)`
    );
  }

  for (const b of floor4.batteries) {
    for (const entry of solidEntries) {
      const dist = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        dist >= PLAYER_RADIUS,
        `4F furniture ${entry.placement.id} overlaps battery ${b.id} (dist=${dist.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 4F v5.0 with active furniture colliders verifies 100% reachability of both keys, all 7 rooms, 6 meters, 6 wardrobes, dual breakers, story note, 8 batteries and far corridor anchor', () => {
  const floor4 = compileFloorLayout(4);

  // Phase A: Only initially unlocked doors can be opened (401 里屋 + 弱电井 need their keys)
  const phaseADoors = new Set(floor4.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id));
  const phaseAColliders = buildActiveFloorColliders(floor4, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor4, phaseAColliders, 0.25);

  const collectedKeys = new Set<string>();
  for (const k of floor4.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 4F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
    collectedKeys.add(k.id);
  }
  assert.equal(collectedKeys.has('key-4f-weak'), true, 'Phase A must reach key-4f-weak (402 堆煤储物间)');
  assert.equal(collectedKeys.has('key-4f-inner'), true, 'Phase A must reach key-4f-inner (405 纸扎间)');

  // Phase B: Open both key-locked doors (independent tape space, no stairwell fire door)
  const phaseBDoors = new Set(
    floor4.doors
      .filter((d) => !d.lockedByKeyId || collectedKeys.has(d.lockedByKeyId))
      .map((d) => d.id)
  );
  assert.equal(phaseBDoors.size, 7, 'Phase B must be able to open all 7 doors on 4F');
  const phaseBColliders = buildActiveFloorColliders(floor4, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor4, phaseBColliders, 0.25);

  for (const room of floor4.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 4F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor4.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 4F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor4.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 4F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  for (const br of floor4.breakers) {
    assert.equal(
      phaseB.hasReachableNear(br.interactX, br.interactZ, 0.45),
      true,
      `Phase B: 4F breaker ${br.id} interact point is unreachable!`
    );
  }

  assert.ok(floor4.storyNotePos, 'Expected 4F story note');
  assert.equal(
    phaseB.hasReachableNear(floor4.storyNotePos.x, floor4.storyNotePos.z, 0.95),
    true,
    `Phase B: 4F story note at (${floor4.storyNotePos.x}, ${floor4.storyNotePos.z}) is unreachable!`
  );

  for (const b of floor4.batteries) {
    const bc = worldToCell(b.x, b.z, floor4.gridCols, floor4.gridRows);
    const ch = floor4.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 4F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor4.stairExit.x, floor4.stairExit.z, 0.55),
    true,
    `Phase B: 4F stair exit (${floor4.stairExit.x}, ${floor4.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor4.stairwell.outsideX, floor4.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 4F stairwell approach (${floor4.stairwell.outsideX}, ${floor4.stairwell.outsideZ}) is unreachable!`
  );
});

test('5F curated room & corridor furniture stays inside bounds (split Room C blocks included) and never blocks doors, wardrobes, meters, breaker, key, note or batteries', () => {
  const floor5 = compileFloorLayout(5);
  const roomByKey = new Map(floor5.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor5.rooms, 5);
  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];

  assert.equal(floor5.rooms.length, 4, 'Expected 4 rooms on 5F');
  assert.equal(floor5.doors.length, 5, 'Expected 5 doors on 5F');
  assert.equal(floor5.meters.length, 4, 'Expected 4 meters on 5F');
  assert.equal(floor5.wardrobes.length, 4, 'Expected 4 wardrobes on 5F');
  assert.equal(floor5.keys.length, 1, 'Expected 1 key on 5F');
  assert.equal(floor5.breakers.length, 1, 'Expected 1 breaker on 5F');
  assert.equal(floor5.batteries.length, 6, 'Expected 6 batteries on 5F');

  // Room C (505 戏服储藏室) 是左右分体双库：按 x 符号拆成两个连通格块分别求室内边界
  const roomC = roomByKey.get('C');
  assert.ok(roomC, 'Expected Room C on 5F');
  const roomCWestBounds = computeRoomInteriorBounds({
    ...roomC,
    cells: roomC.cells.filter((c) => c.x < 0),
  });
  const roomCEastBounds = computeRoomInteriorBounds({
    ...roomC,
    cells: roomC.cells.filter((c) => c.x > 0),
  });
  assert.ok(
    roomCWestBounds.maxX < 0 && roomCEastBounds.minX > 0,
    'Room C west/east blocks must be strictly separated by the central corridor'
  );

  for (const p of FLOOR_5_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(p.y >= 0, `5F placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT,
      `5F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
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
      assert.ok(room, `5F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds =
        p.roomKey === 'C' ? (p.x < 0 ? roomCWestBounds : roomCEastBounds) : computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `5F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else {
      const cell = worldToCell(p.x, p.z, floor5.gridCols, floor5.gridRows);
      const ch = floor5.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `5F corridor placement ${p.id} at (${p.x}, ${p.z}) must sit on a corridor '.' cell (got '${ch}')`
      );
      for (const wall of floor5.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `5F corridor placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 5);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // Split Room C: every solid AABB must stay strictly inside its own connected block (never the corridor)
  for (const entry of solidEntries) {
    if (entry.placement.roomKey !== 'C') continue;
    const bounds = entry.placement.x < 0 ? roomCWestBounds : roomCEastBounds;
    assert.ok(
      entry.aabb.minX >= bounds.minX - 0.005 &&
        entry.aabb.maxX <= bounds.maxX + 0.005 &&
        entry.aabb.minZ >= bounds.minZ - 0.005 &&
        entry.aabb.maxZ <= bounds.maxZ + 0.005,
      `5F Room C furniture ${entry.placement.id} leaks outside its own block ` +
        `X[${bounds.minX}..${bounds.maxX}], Z[${bounds.minZ}..${bounds.maxZ}]: ` +
        `got X[${entry.aabb.minX}..${entry.aabb.maxX}], Z[${entry.aabb.minZ}..${entry.aabb.maxZ}]`
    );
    assert.equal(
      entry.aabb.minX < 4.89 && entry.aabb.maxX > -4.89,
      false,
      `5F Room C furniture ${entry.placement.id} intrudes into the central corridor X[-4.89..4.89]!`
    );
  }

  // Pairwise non-overlap between 5F solid furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `5F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (Room D auto transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `5F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 5 door swing zones + closed leaf
  for (const door of floor5.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `5F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against all 4 wardrobes (footprint + interact point)
  for (const w of floor5.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `5F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `5F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 4 meters (interact points & meter cabinet door swing)
  for (const m of floor5.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor5, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor5, m), 1.0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor5, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor5, m, true), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `5F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox, 0.05),
          false,
          `5F furniture ${entry.placement.id} encroaches on meter ${m.id} cabinet door swing!`
        );
      }
    }
  }

  // Non-overlap against the breaker interact point
  for (const br of floor5.breakers) {
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(br.interactX, br.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `5F furniture ${entry.placement.id} blocks breaker ${br.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against the key & story note pickup points
  for (const k of floor5.keys) {
    for (const entry of solidEntries) {
      const distToKey = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        distToKey >= PLAYER_RADIUS,
        `5F furniture ${entry.placement.id} blocks key ${k.id} pickup point (dist=${distToKey.toFixed(3)}m)`
      );
    }
  }
  assert.ok(floor5.storyNotePos, 'Expected 5F story note');
  for (const entry of solidEntries) {
    const distToNote = pointDistanceToAabb(
      floor5.storyNotePos.x,
      floor5.storyNotePos.z,
      entry.aabb
    );
    assert.ok(
      distToNote >= PLAYER_RADIUS,
      `5F furniture ${entry.placement.id} blocks story note pickup point (dist=${distToNote.toFixed(3)}m)`
    );
  }

  // Non-overlap against all 5 batteries
  for (const b of floor5.batteries) {
    for (const entry of solidEntries) {
      const distToBattery = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        distToBattery >= PLAYER_RADIUS,
        `5F furniture ${entry.placement.id} blocks battery ${b.id} at (${b.x}, ${b.z}) (dist=${distToBattery.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 5F with active furniture colliders verifies 100% reachability of key-5f-pump, all 4 rooms, 4 meters, 4 wardrobes, breaker-5f, story note, 6 batteries and far corridor anchor', () => {
  const floor5 = compileFloorLayout(5);

  // Phase A: only initially unlocked doors (消防水泵房铁门 needs key-5f-pump)
  const phaseADoors = new Set(floor5.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id));
  assert.equal(phaseADoors.size, 4, 'Phase A should allow opening the 4 unlocked 5F doors');
  const phaseAColliders = buildActiveFloorColliders(floor5, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor5, phaseAColliders, 0.25);

  for (const k of floor5.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 5F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
  }

  assert.ok(floor5.storyNotePos, 'Expected 5F story note');
  assert.equal(
    phaseA.hasReachableNear(floor5.storyNotePos.x, floor5.storyNotePos.z, 0.95),
    true,
    `Phase A: 5F story note at (${floor5.storyNotePos.x}, ${floor5.storyNotePos.z}) is unreachable!`
  );

  for (const room of floor5.rooms) {
    if (room.key === 'D') continue;
    const anyCellReachable = room.cells.some((c) => phaseA.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase A: 5F room ${room.key} (${room.name}) is physically unreachable without key-5f-pump!`
    );
  }

  // Phase B: open the key-locked pump room door (independent tape space, no stairwell fire door)
  const phaseBDoors = new Set(
    floor5.doors
      .filter((d) => !d.lockedByKeyId || d.lockedByKeyId === 'key-5f-pump')
      .map((d) => d.id)
  );
  assert.equal(phaseBDoors.size, 5, 'Phase B must be able to open all 5 doors on 5F');
  const phaseBColliders = buildActiveFloorColliders(floor5, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor5, phaseBColliders, 0.25);

  for (const room of floor5.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 5F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor5.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 5F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor5.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 5F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  for (const br of floor5.breakers) {
    assert.equal(
      phaseB.hasReachableNear(br.interactX, br.interactZ, 0.45),
      true,
      `Phase B: 5F breaker ${br.id} interact point is unreachable!`
    );
  }

  for (const b of floor5.batteries) {
    const bc = worldToCell(b.x, b.z, floor5.gridCols, floor5.gridRows);
    const ch = floor5.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 5F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor5.stairExit.x, floor5.stairExit.z, 0.55),
    true,
    `Phase B: 5F stair exit (${floor5.stairExit.x}, ${floor5.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor5.stairwell.outsideX, floor5.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 5F stairwell approach (${floor5.stairwell.outsideX}, ${floor5.stairwell.outsideZ}) is unreachable!`
  );
});

test('6F curated room & corridor furniture stays inside bounds and never blocks doors, wardrobes, meters, breaker, key, note or batteries', () => {
  const floor6 = compileFloorLayout(6);
  const roomByKey = new Map(floor6.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor6.rooms, 6);
  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];

  assert.equal(floor6.rooms.length, 5, 'Expected 5 rooms on 6F');
  assert.equal(floor6.doors.length, 5, 'Expected 5 doors on 6F');
  assert.equal(floor6.meters.length, 4, 'Expected 4 meters on 6F');
  assert.equal(floor6.wardrobes.length, 4, 'Expected 4 wardrobes on 6F');
  assert.equal(floor6.keys.length, 1, 'Expected 1 key on 6F');
  assert.equal(floor6.breakers.length, 1, 'Expected 1 breaker on 6F');
  assert.equal(floor6.batteries.length, 6, 'Expected 6 batteries on 6F');

  for (const p of FLOOR_6_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(p.y >= 0, `6F placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT,
      `6F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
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
      assert.ok(room, `6F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds = computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `6F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else {
      const cell = worldToCell(p.x, p.z, floor6.gridCols, floor6.gridRows);
      const ch = floor6.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `6F corridor placement ${p.id} at (${p.x}, ${p.z}) must sit on a corridor '.' cell (got '${ch}')`
      );
      for (const wall of floor6.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `6F corridor placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 6);
    if (aabb) {
      solidEntries.push({ placement: p, aabb });
    }
  }

  // Pairwise non-overlap between 6F solid furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `6F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (Room D auto transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `6F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 5 door swing zones + closed leaf
  for (const door of floor6.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `6F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against all 4 wardrobes (footprint + interact point)
  for (const w of floor6.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `6F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `6F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 4 meters (interact points & meter cabinet door swing)
  for (const m of floor6.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor6, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor6, m), 1.0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor6, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor6, m, true), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `6F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox, 0.05),
          false,
          `6F furniture ${entry.placement.id} encroaches on meter ${m.id} cabinet door swing!`
        );
      }
    }
  }

  // Non-overlap against the breaker interact point
  for (const br of floor6.breakers) {
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(br.interactX, br.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `6F furniture ${entry.placement.id} blocks breaker ${br.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against the key & story note pickup points
  for (const k of floor6.keys) {
    for (const entry of solidEntries) {
      const distToKey = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        distToKey >= PLAYER_RADIUS,
        `6F furniture ${entry.placement.id} blocks key ${k.id} pickup point (dist=${distToKey.toFixed(3)}m)`
      );
    }
  }
  assert.ok(floor6.storyNotePos, 'Expected 6F story note');
  for (const entry of solidEntries) {
    const distToNote = pointDistanceToAabb(
      floor6.storyNotePos.x,
      floor6.storyNotePos.z,
      entry.aabb
    );
    assert.ok(
      distToNote >= PLAYER_RADIUS,
      `6F furniture ${entry.placement.id} blocks story note pickup point (dist=${distToNote.toFixed(3)}m)`
    );
  }

  // Non-overlap against all 6 batteries
  for (const b of floor6.batteries) {
    for (const entry of solidEntries) {
      const distToBattery = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        distToBattery >= PLAYER_RADIUS,
        `6F furniture ${entry.placement.id} blocks battery ${b.id} at (${b.x}, ${b.z}) (dist=${distToBattery.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 6F with active furniture colliders verifies 100% reachability of all 5 rooms, 4 meters, key, 4 wardrobes, breaker, note, 6 batteries, and stair exit', () => {
  const floor6 = compileFloorLayout(6);

  // Phase A: only initially unlocked doors (404 防盗铁门 needs key-6f-404)
  const phaseADoors = new Set(floor6.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id));
  assert.equal(phaseADoors.size, 4, 'Phase A should allow opening the 4 unlocked 6F doors');
  const phaseAColliders = buildActiveFloorColliders(floor6, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor6, phaseAColliders, 0.25);

  for (const k of floor6.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 6F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
  }

  assert.ok(floor6.storyNotePos, 'Expected 6F story note');
  assert.equal(
    phaseA.hasReachableNear(floor6.storyNotePos.x, floor6.storyNotePos.z, 0.95),
    true,
    `Phase A: 6F story note at (${floor6.storyNotePos.x}, ${floor6.storyNotePos.z}) is unreachable!`
  );

  for (const room of floor6.rooms) {
    if (room.key === 'E') continue;
    const anyCellReachable = room.cells.some((c) => phaseA.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase A: 6F room ${room.key} (${room.name}) is physically unreachable without key-6f-404!`
    );
  }

  // Phase B: open the key-locked 404 防盗铁门 (independent tape space, no stairwell fire door)
  const phaseBDoors = new Set(
    floor6.doors
      .filter((d) => !d.lockedByKeyId || d.lockedByKeyId === 'key-6f-404')
      .map((d) => d.id)
  );
  assert.equal(phaseBDoors.size, 5, 'Phase B must be able to open all 5 doors on 6F');
  const phaseBColliders = buildActiveFloorColliders(floor6, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor6, phaseBColliders, 0.25);

  for (const room of floor6.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 6F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor6.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 6F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor6.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 6F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  for (const br of floor6.breakers) {
    assert.equal(
      phaseB.hasReachableNear(br.interactX, br.interactZ, 0.45),
      true,
      `Phase B: 6F breaker ${br.id} interact point is unreachable!`
    );
  }

  for (const b of floor6.batteries) {
    const bc = worldToCell(b.x, b.z, floor6.gridCols, floor6.gridRows);
    const ch = floor6.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 6F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor6.stairExit.x, floor6.stairExit.z, 0.55),
    true,
    `Phase B: 6F stair exit (${floor6.stairExit.x}, ${floor6.stairExit.z}) is unreachable!`
  );
  assert.equal(
    phaseB.hasReachableNear(floor6.stairwell.outsideX, floor6.stairwell.outsideZ, 0.55),
    true,
    `Phase B: 6F stairwell approach (${floor6.stairwell.outsideX}, ${floor6.stairwell.outsideZ}) is unreachable!`
  );
});

test('7F curated room & open-sky rooftop furniture stays inside bounds and never blocks doors, wardrobes, meters, breaker, key or batteries', () => {
  const floor7 = compileFloorLayout(7);
  const roomByKey = new Map(floor7.rooms.map((r) => [r.key, r]));
  const existingRoomFurniture = buildRoomFurnitureColliders(floor7.rooms, 7);
  const solidEntries: { placement: FloorFurniturePlacement; aabb: Aabb2D }[] = [];

  assert.equal(floor7.rooms.length, 3, 'Expected 3 rooms on 7F');
  assert.equal(floor7.doors.length, 3, 'Expected 3 doors on 7F');
  assert.equal(floor7.meters.length, 4, 'Expected 4 meters on 7F');
  assert.equal(floor7.wardrobes.length, 3, 'Expected 3 wardrobes on 7F');
  assert.equal(floor7.keys.length, 1, 'Expected 1 key on 7F');
  assert.equal(floor7.breakers.length, 1, 'Expected 1 breaker on 7F');
  assert.equal(floor7.batteries.length, 4, 'Expected 4 batteries on 7F');

  for (const p of FLOOR_7_FURNITURE_PLACEMENTS) {
    const dim = FURNITURE_DIMENSIONS[p.kind];
    assert.ok(p.y >= 0, `7F placement ${p.id} sinks below floor (y=${p.y})`);
    assert.ok(
      p.y + dim.heightY <= FLOOR_HEIGHT,
      `7F placement ${p.id} clips through ceiling (top=${(p.y + dim.heightY).toFixed(3)} > ${FLOOR_HEIGHT})`
    );
    assert.equal(p.footprint !== null, true, `7F placement ${p.id} must be a solid ground prop`);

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
      assert.ok(room, `7F placement ${p.id} references unknown roomKey ${p.roomKey}`);
      const bounds = computeRoomInteriorBounds(room);
      assert.ok(
        visBox.minX >= bounds.minX - 0.005 &&
          visBox.maxX <= bounds.maxX + 0.005 &&
          visBox.minZ >= bounds.minZ - 0.005 &&
          visBox.maxZ <= bounds.maxZ + 0.005,
        `7F placement ${p.id} (${p.kind}) exceeds room ${p.roomKey} interior bounds ` +
          `[${bounds.minX}..${bounds.maxX}, ${bounds.minZ}..${bounds.maxZ}]: ` +
          `got X[${visBox.minX.toFixed(3)}..${visBox.maxX.toFixed(3)}], ` +
          `Z[${visBox.minZ.toFixed(3)}..${visBox.maxZ.toFixed(3)}]`
      );
    } else {
      const cell = worldToCell(p.x, p.z, floor7.gridCols, floor7.gridRows);
      const ch = floor7.grid[cell.row]?.[cell.col];
      assert.equal(
        ch,
        '.',
        `7F rooftop placement ${p.id} at (${p.x}, ${p.z}) must sit on an open roof '.' cell (got '${ch}')`
      );
      for (const wall of floor7.staticWallColliders) {
        assert.equal(
          aabbsOverlap(visBox, wall),
          false,
          `7F rooftop placement ${p.id} clips wall collider ${wall.id}!`
        );
      }
    }

    const aabb = computeFurniturePlacementAabb(p, 7);
    if (aabb) {
      assert.ok(aabb.id.startsWith('furn7f-'), `7F placement ${p.id} collider must use the furn7f- tag`);
      solidEntries.push({ placement: p, aabb });
    }
  }

  // Pairwise non-overlap between 7F solid furniture colliders
  for (let i = 0; i < solidEntries.length; i++) {
    for (let j = i + 1; j < solidEntries.length; j++) {
      const a = solidEntries[i];
      const b = solidEntries[j];
      assert.equal(
        aabbsOverlap(a.aabb, b.aabb),
        false,
        `7F furniture colliders ${a.placement.id} and ${b.placement.id} overlap!`
      );
    }
  }

  // Non-overlap against existing procedural room furniture colliders (Room C auto transformer)
  for (const entry of solidEntries) {
    for (const existing of existingRoomFurniture) {
      assert.equal(
        aabbsOverlap(entry.aabb, existing),
        false,
        `7F furniture ${entry.placement.id} overlaps existing room collider ${existing.id}!`
      );
    }
  }

  // Non-overlap against all 3 door swing zones + closed leaf
  for (const door of floor7.doors) {
    const geom = compiledDoorGeometry(door);
    const swingAabbs: Aabb2D[] = [door.closedCollider];
    for (let step = 0; step <= 8; step++) {
      const angle = (step / 8) * door.openAngle;
      swingAabbs.push(...buildDoorLeafAabbs(geom, angle));
      swingAabbs.push(...buildDoorLeafAabbs(geom, -angle));
    }
    for (const entry of solidEntries) {
      for (const leafBox of swingAabbs) {
        assert.equal(
          aabbsOverlap(entry.aabb, leafBox, 0.05),
          false,
          `7F furniture ${entry.placement.id} encroaches on door ${door.id} swing zone!`
        );
      }
    }
  }

  // Non-overlap against all 3 wardrobes (footprint + interact point)
  for (const w of floor7.wardrobes) {
    for (const entry of solidEntries) {
      assert.equal(
        aabbsOverlap(entry.aabb, w.collider, 0.05),
        false,
        `7F furniture ${entry.placement.id} overlaps wardrobe ${w.id} footprint!`
      );
      const distToInteract = pointDistanceToAabb(w.interactX, w.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `7F furniture ${entry.placement.id} blocks wardrobe ${w.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 4 meters (interact points & meter cabinet door swing)
  for (const m of floor7.meters) {
    const meterDoorBoxes = [
      ...buildDoorLeafAabbs(meterDoorGeometry(floor7, m), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor7, m), 1.0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor7, m, true), 0, 4),
      ...buildDoorLeafAabbs(meterDoorGeometry(floor7, m, true), 1.0, 4),
    ];
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(m.interactX, m.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `7F furniture ${entry.placement.id} blocks meter ${m.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
      for (const mbox of meterDoorBoxes) {
        assert.equal(
          aabbsOverlap(entry.aabb, mbox, 0.05),
          false,
          `7F furniture ${entry.placement.id} encroaches on meter ${m.id} cabinet door swing!`
        );
      }
    }
  }

  // Non-overlap against the breaker interact point
  for (const br of floor7.breakers) {
    for (const entry of solidEntries) {
      const distToInteract = pointDistanceToAabb(br.interactX, br.interactZ, entry.aabb);
      assert.ok(
        distToInteract >= PLAYER_RADIUS,
        `7F furniture ${entry.placement.id} blocks breaker ${br.id} interact point (dist=${distToInteract.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against the key pickup point
  for (const k of floor7.keys) {
    for (const entry of solidEntries) {
      const distToKey = pointDistanceToAabb(k.x, k.z, entry.aabb);
      assert.ok(
        distToKey >= PLAYER_RADIUS,
        `7F furniture ${entry.placement.id} blocks key ${k.id} pickup point (dist=${distToKey.toFixed(3)}m)`
      );
    }
  }

  // Non-overlap against all 4 batteries
  for (const b of floor7.batteries) {
    for (const entry of solidEntries) {
      const distToBattery = pointDistanceToAabb(b.x, b.z, entry.aabb);
      assert.ok(
        distToBattery >= PLAYER_RADIUS,
        `7F furniture ${entry.placement.id} blocks battery ${b.id} at (${b.x}, ${b.z}) (dist=${distToBattery.toFixed(3)}m)`
      );
    }
  }
});

test('two-phase physical BFS on 7F with active furniture colliders verifies 100% reachability of key-7f-master, all 3 rooms, 4 meters, 3 wardrobes, breaker-7f, 4 batteries, and the 7F exit', () => {
  const floor7 = compileFloorLayout(7);

  // Phase A: only initially unlocked doors (天台总配电室铁门 needs key-7f-master)
  const phaseADoors = new Set(floor7.doors.filter((d) => !d.lockedByKeyId).map((d) => d.id));
  assert.equal(phaseADoors.size, 2, 'Phase A should allow opening the 2 unlocked 7F doors');
  const phaseAColliders = buildActiveFloorColliders(floor7, phaseADoors, null, false);
  const phaseA = physicalBfsReachablePoints(floor7, phaseAColliders, 0.25);

  for (const k of floor7.keys) {
    assert.equal(
      phaseA.hasReachableNear(k.x, k.z, 0.95),
      true,
      `Phase A: 7F key ${k.id} at (${k.x}, ${k.z}) is physically unreachable without keys!`
    );
  }

  for (const room of floor7.rooms) {
    if (room.key === 'C') continue;
    const anyCellReachable = room.cells.some((c) => phaseA.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase A: 7F room ${room.key} (${room.name}) is physically unreachable without key-7f-master!`
    );
  }

  for (const m of floor7.meters) {
    if (m.id === 'meter-7f-master') continue;
    assert.equal(
      phaseA.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase A: 7F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor7.wardrobes) {
    assert.equal(
      phaseA.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase A: 7F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  for (const b of floor7.batteries) {
    const bc = worldToCell(b.x, b.z, floor7.gridCols, floor7.gridRows);
    const ch = floor7.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseA.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase A: 7F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  // Phase B: open the key-locked 天台总配电室铁门 + 7F exit door
  const phaseBDoors = new Set(
    floor7.doors
      .filter((d) => !d.lockedByKeyId || d.lockedByKeyId === 'key-7f-master')
      .map((d) => d.id)
  );
  assert.equal(phaseBDoors.size, 3, 'Phase B must be able to open all 3 doors on 7F');
  const phaseBColliders = buildActiveFloorColliders(floor7, phaseBDoors, null, true);
  const phaseB = physicalBfsReachablePoints(floor7, phaseBColliders, 0.25);

  for (const room of floor7.rooms) {
    const anyCellReachable = room.cells.some((c) => phaseB.hasReachableNear(c.x, c.z, 1.2));
    assert.equal(
      anyCellReachable,
      true,
      `Phase B: 7F room ${room.key} (${room.name}) is physically unreachable!`
    );
  }

  for (const m of floor7.meters) {
    assert.equal(
      phaseB.hasReachableNear(m.interactX, m.interactZ, 0.45),
      true,
      `Phase B: 7F meter ${m.id} interact point (${m.interactX}, ${m.interactZ}) is unreachable!`
    );
  }

  for (const w of floor7.wardrobes) {
    assert.equal(
      phaseB.hasReachableNear(w.interactX, w.interactZ, 0.45),
      true,
      `Phase B: 7F wardrobe ${w.id} interact point (${w.interactX}, ${w.interactZ}) is unreachable!`
    );
  }

  for (const br of floor7.breakers) {
    assert.equal(
      phaseB.hasReachableNear(br.interactX, br.interactZ, 0.45),
      true,
      `Phase B: 7F breaker ${br.id} interact point is unreachable!`
    );
  }

  for (const b of floor7.batteries) {
    const bc = worldToCell(b.x, b.z, floor7.gridCols, floor7.gridRows);
    const ch = floor7.grid[bc.row]?.[bc.col];
    const isWalkableCell = Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
    const maxReach = isWalkableCell ? 0.65 : BATTERY_CONFIG.pickupRadius;
    assert.equal(
      phaseB.hasReachableNear(b.x, b.z, maxReach),
      true,
      `Phase B: 7F battery ${b.id} at (${b.x}, ${b.z}) is unreachable within ${maxReach}m!`
    );
  }

  assert.equal(
    phaseB.hasReachableNear(floor7.stairExit.x, floor7.stairExit.z, 0.55),
    true,
    `Phase B: 7F exit (${floor7.stairExit.x}, ${floor7.stairExit.z}) is unreachable!`
  );
});

