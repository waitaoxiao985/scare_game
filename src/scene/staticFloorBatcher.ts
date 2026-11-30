import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CompiledFloorData } from '../utils/buildingLayouts';
import { FLOOR_HEIGHT, WALL_THICKNESS } from '../utils/floorLayout';

export interface FloorBatchMaterials {
  floorMat: THREE.Material;
  roomWoodMat: THREE.Material;
  roomTileMat: THREE.Material;
  roomBurntMat: THREE.Material;
  parapetMat: THREE.Material;
  ceilMat: THREE.Material;
  beamMat: THREE.Material;
  wallMat: THREE.Material;
  roomPlasterMat: THREE.Material;
}

export interface BatchedFloorArchitecture {
  group: THREE.Group;
  /** Merged static draw-call count (typically <= 10 meshes across the entire 35m floor) */
  batchCount: number;
  /** Equivalent unbatched static mesh count saved by merging (typically ~200–260 meshes) */
  unbatchedCount: number;
  dispose: () => void;
}

interface BatchBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  geometries: THREE.BufferGeometry[];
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
 * Normalizes any built-in BufferGeometry (PlaneGeometry / BoxGeometry) into non-indexed
 * position+normal+uv form so mergeGeometries never fails across mixed primitive types.
 */
function bakeToMergedGeo(
  geo: THREE.BufferGeometry,
  matrix: THREE.Matrix4
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  nonIndexed.applyMatrix4(matrix);
  // Strip any stray attributes beyond position, normal, uv so buckets match identically
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  return nonIndexed;
}

/**
 * Compiles all static floor slabs, ceilings, roof caps, corridor beams, walls, lintels,
 * parapets, and copings into material-bucketed merged BufferGeometries.
 * Reduces per-floor static draw calls from ~220–260 down to <= 11 (>95% reduction).
 */
export function buildBatchedFloorArchitecture(
  floorData: CompiledFloorData,
  materials: FloorBatchMaterials,
  isSoftwareGl: boolean
): BatchedFloorArchitecture {
  const group = new THREE.Group();
  const buckets = new Map<string, BatchBucket>();
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const oneScale = new THREE.Vector3(1, 1, 1);

  let unbatchedCount = 0;

  const pushToBucket = (
    key: string,
    material: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    geo: THREE.BufferGeometry
  ) => {
    unbatchedCount++;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material, castShadow, receiveShadow, geometries: [] };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(geo);
  };

  const addSlabs = () => {
    // 1. Slabs (Floors + Ceilings + Rooftop Caps + Corridor Beams)
    for (const slab of floorData.slabs) {
      const fGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
      scaleFloorPlaneUVs(fGeo, slab.width, slab.depth);

      const floorKey =
        slab.material === 'room_wood'
          ? 'floor_wood'
          : slab.material === 'room_tile'
            ? 'floor_tile'
            : slab.material === 'room_burnt'
              ? 'floor_burnt'
              : slab.material === 'room_concrete' || slab.material === 'rooftop_deck'
                ? 'floor_parapet'
                : 'floor_terrazzo';

      const slabMat =
        slab.material === 'room_wood'
          ? materials.roomWoodMat
          : slab.material === 'room_tile'
            ? materials.roomTileMat
            : slab.material === 'room_burnt'
              ? materials.roomBurntMat
              : slab.material === 'room_concrete' || slab.material === 'rooftop_deck'
                ? materials.parapetMat
                : materials.floorMat;

      euler.set(-Math.PI / 2, 0, 0);
      quat.setFromEuler(euler);
      pos.set(slab.centerX, 0, slab.centerZ);
      matrix.compose(pos, quat, oneScale);
      pushToBucket(floorKey, slabMat, false, true, bakeToMergedGeo(fGeo, matrix));

      if (slab.hasCeiling) {
        const cGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
        euler.set(Math.PI / 2, 0, 0);
        quat.setFromEuler(euler);
        pos.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
        matrix.compose(pos, quat, oneScale);
        pushToBucket('ceiling', materials.ceilMat, false, false, bakeToMergedGeo(cGeo, matrix));

        if (floorData.openSky && slab.isRoom) {
          const capGeo = new THREE.BoxGeometry(slab.width + 0.14, 0.14, slab.depth + 0.14);
          quat.identity();
          pos.set(slab.centerX, FLOOR_HEIGHT + 0.07, slab.centerZ);
          matrix.compose(pos, quat, oneScale);
          pushToBucket('parapet_noshadow', materials.parapetMat, false, true, bakeToMergedGeo(capGeo, matrix));
        } else if (!slab.isRoom && (slab.col + slab.row) % 2 === 0) {
          const beamGeo = new THREE.BoxGeometry(slab.width, 0.18, 0.22);
          quat.identity();
          pos.set(slab.centerX, FLOOR_HEIGHT - 0.09, slab.centerZ);
          matrix.compose(pos, quat, oneScale);
          pushToBucket('beam', materials.beamMat, false, false, bakeToMergedGeo(beamGeo, matrix));
        }
      }
    }
  };

  const addWalls = () => {
    // 2. Walls, Doorway Jambs, Lintels, Parapets & Copings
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

      const wallCast = !seg.isParapet && !isSoftwareGl;
      const wallKey =
        seg.wallTheme === 'parapet' || seg.wallTheme === 'concrete'
          ? wallCast
            ? 'wall_concrete_cast'
            : 'parapet_noshadow'
          : seg.wallTheme === 'burnt'
            ? 'wall_burnt'
            : seg.wallTheme === 'tile'
              ? 'wall_tile'
              : seg.wallTheme === 'plaster'
                ? 'wall_plaster'
                : 'wall_corridor';

      const chosenWallMat =
        seg.wallTheme === 'parapet' || seg.wallTheme === 'concrete'
          ? materials.parapetMat
          : seg.wallTheme === 'burnt'
            ? materials.roomBurntMat
            : seg.wallTheme === 'tile'
              ? materials.roomTileMat
              : seg.wallTheme === 'plaster'
                ? materials.roomPlasterMat
                : materials.wallMat;

      const rotY = -Math.atan2(dz, dx);
      euler.set(0, rotY, 0);
      quat.setFromEuler(euler);
      pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
      matrix.compose(pos, quat, oneScale);
      pushToBucket(wallKey, chosenWallMat, wallCast, true, bakeToMergedGeo(wGeo, matrix));

      if (seg.isParapet) {
        const copingGeo = new THREE.BoxGeometry(len + thick + 0.08, 0.07, thick + 0.08);
        pos.set((seg.x1 + seg.x2) / 2, seg.height + 0.035, (seg.z1 + seg.z2) / 2);
        matrix.compose(pos, quat, oneScale);
        pushToBucket('parapet_noshadow', materials.parapetMat, false, true, bakeToMergedGeo(copingGeo, matrix));
      }
    }
  };

  const finalizeBuckets = () => {
    const createdGeometries: THREE.BufferGeometry[] = [];
    let batchCount = 0;

    for (const bucket of buckets.values()) {
      if (bucket.geometries.length === 0) continue;
      const merged = mergeGeometries(bucket.geometries, false);
      for (const g of bucket.geometries) g.dispose();
      if (!merged) continue;

      merged.computeBoundingSphere();
      createdGeometries.push(merged);
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      group.add(mesh);
      batchCount++;
    }

    return {
      group,
      batchCount,
      unbatchedCount,
      dispose: () => {
        for (const g of createdGeometries) g.dispose();
        group.clear();
      },
    } satisfies BatchedFloorArchitecture;
  };

  addSlabs();
  addWalls();
  return finalizeBuckets();
}

/**
 * Frame-sliced variant of {@link buildBatchedFloorArchitecture}.
 * Building ~220 static geometries plus the merge step is a multi-hundred-millisecond synchronous
 * burst; splitting it across frames keeps the warm-up bar animating instead of freezing mid-way.
 */
export async function buildBatchedFloorArchitectureAsync(
  floorData: CompiledFloorData,
  materials: FloorBatchMaterials,
  isSoftwareGl: boolean,
  yieldFrame: () => Promise<void>
): Promise<BatchedFloorArchitecture> {
  const group = new THREE.Group();
  const buckets = new Map<string, BatchBucket>();
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const oneScale = new THREE.Vector3(1, 1, 1);
  let unbatchedCount = 0;

  const pushToBucket = (
    key: string,
    material: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    geo: THREE.BufferGeometry
  ) => {
    unbatchedCount++;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material, castShadow, receiveShadow, geometries: [] };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(geo);
  };

  // --- slabs, chunked by a handful of cells per frame ---
  let processed = 0;
  for (const slab of floorData.slabs) {
    const fGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
    scaleFloorPlaneUVs(fGeo, slab.width, slab.depth);
    const floorKey =
      slab.material === 'room_wood'
        ? 'floor_wood'
        : slab.material === 'room_tile'
          ? 'floor_tile'
          : slab.material === 'room_burnt'
            ? 'floor_burnt'
            : slab.material === 'room_concrete' || slab.material === 'rooftop_deck'
              ? 'floor_parapet'
              : 'floor_terrazzo';
    const slabMat =
      slab.material === 'room_wood'
        ? materials.roomWoodMat
        : slab.material === 'room_tile'
          ? materials.roomTileMat
          : slab.material === 'room_burnt'
            ? materials.roomBurntMat
            : slab.material === 'room_concrete' || slab.material === 'rooftop_deck'
              ? materials.parapetMat
              : materials.floorMat;

    euler.set(-Math.PI / 2, 0, 0);
    quat.setFromEuler(euler);
    pos.set(slab.centerX, 0, slab.centerZ);
    matrix.compose(pos, quat, oneScale);
    pushToBucket(floorKey, slabMat, false, true, bakeToMergedGeo(fGeo, matrix));

    if (slab.hasCeiling) {
      const cGeo = new THREE.PlaneGeometry(slab.width, slab.depth);
      euler.set(Math.PI / 2, 0, 0);
      quat.setFromEuler(euler);
      pos.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
      matrix.compose(pos, quat, oneScale);
      pushToBucket('ceiling', materials.ceilMat, false, false, bakeToMergedGeo(cGeo, matrix));

      if (floorData.openSky && slab.isRoom) {
        const capGeo = new THREE.BoxGeometry(slab.width + 0.14, 0.14, slab.depth + 0.14);
        quat.identity();
        pos.set(slab.centerX, FLOOR_HEIGHT + 0.07, slab.centerZ);
        matrix.compose(pos, quat, oneScale);
        pushToBucket('parapet_noshadow', materials.parapetMat, false, true, bakeToMergedGeo(capGeo, matrix));
      } else if (!slab.isRoom && (slab.col + slab.row) % 2 === 0) {
        const beamGeo = new THREE.BoxGeometry(slab.width, 0.18, 0.22);
        quat.identity();
        pos.set(slab.centerX, FLOOR_HEIGHT - 0.09, slab.centerZ);
        matrix.compose(pos, quat, oneScale);
        pushToBucket('beam', materials.beamMat, false, false, bakeToMergedGeo(beamGeo, matrix));
      }
    }

    if (++processed % 12 === 0) await yieldFrame();
  }
  await yieldFrame();

  // --- walls, chunked ---
  processed = 0;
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

    const wallCast = !seg.isParapet && !isSoftwareGl;
    const wallKey =
      seg.wallTheme === 'parapet' || seg.wallTheme === 'concrete'
        ? wallCast
          ? 'wall_concrete_cast'
          : 'parapet_noshadow'
        : seg.wallTheme === 'burnt'
          ? 'wall_burnt'
          : seg.wallTheme === 'tile'
            ? 'wall_tile'
            : seg.wallTheme === 'plaster'
              ? 'wall_plaster'
              : 'wall_corridor';
    const chosenWallMat =
      seg.wallTheme === 'parapet' || seg.wallTheme === 'concrete'
        ? materials.parapetMat
        : seg.wallTheme === 'burnt'
          ? materials.roomBurntMat
          : seg.wallTheme === 'tile'
            ? materials.roomTileMat
            : seg.wallTheme === 'plaster'
              ? materials.roomPlasterMat
              : materials.wallMat;

    const rotY = -Math.atan2(dz, dx);
    euler.set(0, rotY, 0);
    quat.setFromEuler(euler);
    pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
    matrix.compose(pos, quat, oneScale);
    pushToBucket(wallKey, chosenWallMat, wallCast, true, bakeToMergedGeo(wGeo, matrix));

    if (seg.isParapet) {
      const copingGeo = new THREE.BoxGeometry(len + thick + 0.08, 0.07, thick + 0.08);
      pos.set((seg.x1 + seg.x2) / 2, seg.height + 0.035, (seg.z1 + seg.z2) / 2);
      matrix.compose(pos, quat, oneScale);
      pushToBucket('parapet_noshadow', materials.parapetMat, false, true, bakeToMergedGeo(copingGeo, matrix));
    }

    if (++processed % 12 === 0) await yieldFrame();
  }
  await yieldFrame();

  // --- merge buckets, one per frame so the biggest merge never blocks a long stretch ---
  const createdGeometries: THREE.BufferGeometry[] = [];
  let batchCount = 0;
  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    createdGeometries.push(merged);
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    group.add(mesh);
    batchCount++;
    await yieldFrame();
  }

  return {
    group,
    batchCount,
    unbatchedCount,
    dispose: () => {
      for (const g of createdGeometries) g.dispose();
      group.clear();
    },
  };
}
