import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CompiledFloorData, CompiledWallSpec } from '../utils/buildingLayouts';
import { FLOOR_HEIGHT, WALL_THICKNESS } from '../utils/floorLayout';
import type { WallPlasterShellTemplate } from './wallPlasterTextures';

export interface WallShellThemeColors {
  corridor: number;
  plaster: number;
  concrete: number;
  burnt: number;
  tile: number;
  parapet: number;
}

export const DEFAULT_WALL_SHELL_COLORS: WallShellThemeColors = {
  corridor: 0xf0eadb,
  plaster: 0xeae2d2,
  concrete: 0xc2c8c0,
  burnt: 0x56463e,
  tile: 0xd6e0da,
  parapet: 0xbec4bc,
};

/**
 * Shared invisible shadow-caster material for merged 12-tri wall occluder proxies.
 * Skips color/depth writes in the main pass while WebGLShadowMap overrides it with
 * MeshDepthMaterial during the flashlight shadow pass (~99% fewer shadow triangles).
 */
const WALL_SHADOW_PROXY_MATERIAL = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
  fog: false,
});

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
  /** Optional real 3D double-sided peeling-plaster wall shell GLB panels (InstancedMesh) */
  wallShell?: WallPlasterShellTemplate | null;
  /** Optional per-theme instance tint colors applied to 3D wall shell instances */
  wallThemeColors?: Partial<WallShellThemeColors>;
  /**
   * Optional materials for the flat pieces that sit next to doors (door-side stubs shorter
   * than 1.25 m + lintels) so they share the 3D wall shell's source texture and theme tint.
   * Falls back to the legacy flat wall materials when a theme has no entry.
   */
  doorEdgeMats?: Partial<Record<keyof WallShellThemeColors, THREE.Material>>;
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

function scaleWallBoxUVs(
  geo: THREE.BoxGeometry,
  length: number,
  thickness: number,
  metersPerTile = 2.2
): void {
  const uv = geo.attributes.uv;
  const repeatMain = Math.max(0.25, length / metersPerTile);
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

function scaleCeilingPlaneUVs(geo: THREE.PlaneGeometry, width: number, depth: number): void {
  const uv = geo.attributes.uv;
  const rx = Math.max(0.25, width / 3.2);
  const ry = Math.max(0.25, depth / 3.2);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * rx, uv.getY(i) * ry);
  }
  uv.needsUpdate = true;
}

/**
 * Maps door lintel UVs proportionally in world meters onto the seamless 2D-tileable plaster map
 * so narrow doorway headers and soffits match adjacent 3D wall grain with zero stretching or bleed.
 */
function scaleLintelBoxUVs(
  geo: THREE.BoxGeometry,
  totalLength: number,
  height: number,
  thickness: number,
  metersPerTile = 3.2
): void {
  const uv = geo.attributes.uv;
  const repeatMain = Math.max(0.2, totalLength / metersPerTile);
  const repeatHeight = Math.max(0.15, height / metersPerTile);
  const repeatCap = Math.max(0.08, thickness / metersPerTile);

  // End caps (+X/-X: indices 0..7)
  for (let i = 0; i < 8; i++) {
    uv.setXY(i, uv.getX(i) * repeatCap, uv.getY(i) * repeatHeight);
  }
  // Top & doorway soffit underside (+Y/-Y: indices 8..15)
  for (let i = 8; i < 16; i++) {
    uv.setXY(i, uv.getX(i) * repeatMain, uv.getY(i) * repeatCap);
  }
  // Front & back faces (+Z/-Z: indices 16..23)
  for (let i = 16; i < 24; i++) {
    uv.setXY(i, uv.getX(i) * repeatMain, uv.getY(i) * repeatHeight);
  }
  uv.needsUpdate = true;
}

function scaleParapetBoxUVs(geo: THREE.BoxGeometry, totalLength: number, height: number): void {
  const uv = geo.attributes.uv;
  const repX = Math.max(0.4, totalLength / 2.4);
  const repY = Math.max(0.25, height / 1.8);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repX, uv.getY(i) * repY);
  }
  uv.needsUpdate = true;
}

interface WallShellPlacement {
  matrix: THREE.Matrix4;
  colorHex: number;
}

function hashWallVariant(x: number, z: number, subIndex: number): number {
  const h = Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663) ^ Math.imul(subIndex + 1, 83492791);
  return Math.abs(h);
}

function resolveWallShellColor(
  wallTheme: CompiledWallSpec['wallTheme'],
  overrides?: Partial<WallShellThemeColors>
): number {
  const c = { ...DEFAULT_WALL_SHELL_COLORS, ...overrides };
  switch (wallTheme) {
    case 'burnt':
      return c.burnt;
    case 'concrete':
      return c.concrete;
    case 'parapet':
      return c.parapet;
    case 'tile':
      return c.tile;
    case 'plaster':
      return c.plaster;
    default:
      return c.corridor;
  }
}

function shouldUse3DWallShell(seg: CompiledWallSpec, len: number): boolean {
  return !seg.isParapet && !seg.isLintel && seg.height >= 2.5 && len >= 1.25;
}

function collectWallShellPlacements(
  seg: CompiledWallSpec,
  len: number,
  thick: number,
  rotY: number,
  colorHex: number,
  panelAOut: WallShellPlacement[],
  panelBOut: WallShellPlacement[]
): number {
  const subCount = Math.max(1, Math.round(len / 3.2));
  const subLen = len / subCount;
  const centerY = seg.yOffset + seg.height * 0.5;
  const scaleH = seg.height + 0.02;
  const dx = seg.x2 - seg.x1;
  const dz = seg.z2 - seg.z1;
  const dirX = len > 1e-5 ? dx / len : 1;
  const dirZ = len > 1e-5 ? dz / len : 0;

  for (let i = 0; i < subCount; i++) {
    const startFrac = i / subCount;
    const endFrac = (i + 1) / subCount;
    const midFrac = (startFrac + endFrac) * 0.5;
    const leftExtra = i === 0 ? thick * 0.5 : 0.015;
    const rightExtra = i === subCount - 1 ? thick * 0.5 : 0.015;
    const spanW = subLen + leftExtra + rightExtra;
    const shiftAlong = (rightExtra - leftExtra) * 0.5;

    const cx = seg.x1 + dx * midFrac + dirX * shiftAlong;
    const cz = seg.z1 + dz * midFrac + dirZ * shiftAlong;

    const hash = hashWallVariant(cx, cz, i);
    const usePanelA = seg.wallTheme === 'burnt' ? hash % 3 !== 0 : hash % 2 === 0;
    const flip180 = (hash >> 2) % 2 === 1;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, rotY + (flip180 ? Math.PI : 0), 0)
    );
    m.compose(
      new THREE.Vector3(cx, centerY, cz),
      q,
      new THREE.Vector3(spanW, scaleH, thick)
    );

    const target = usePanelA ? panelAOut : panelBOut;
    target.push({ matrix: m, colorHex });
  }
  return subCount;
}

function buildWallShellInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: readonly WallShellPlacement[],
  castShadow: boolean
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geometry, material, placements.length);
  const tmpColor = new THREE.Color();
  for (let i = 0; i < placements.length; i++) {
    inst.setMatrixAt(i, placements[i].matrix);
    tmpColor.setHex(placements[i].colorHex);
    inst.setColorAt(i, tmpColor);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = castShadow;
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  return inst;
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
  const wallShellA: WallShellPlacement[] = [];
  const wallShellB: WallShellPlacement[] = [];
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
        scaleCeilingPlaneUVs(cGeo, slab.width, slab.depth);
        euler.set(Math.PI / 2, 0, 0);
        quat.setFromEuler(euler);
        pos.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
        matrix.compose(pos, quat, oneScale);
        pushToBucket('ceiling', materials.ceilMat, false, true, bakeToMergedGeo(cGeo, matrix));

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
      const rotY = -Math.atan2(dz, dx);

      if (materials.wallShell && shouldUse3DWallShell(seg, len)) {
        const tint = resolveWallShellColor(seg.wallTheme, materials.wallThemeColors);
        unbatchedCount += collectWallShellPlacements(
          seg,
          len,
          thick,
          rotY,
          tint,
          wallShellA,
          wallShellB
        );
        if (!isSoftwareGl) {
          const proxyGeo = new THREE.BoxGeometry(len + thick * 0.9, seg.height, thick * 0.72);
          euler.set(0, rotY, 0);
          quat.setFromEuler(euler);
          pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
          matrix.compose(pos, quat, oneScale);
          pushToBucket(
            'wall_shell_shadow_proxy',
            WALL_SHADOW_PROXY_MATERIAL,
            true,
            false,
            bakeToMergedGeo(proxyGeo, matrix)
          );
        }
        continue;
      }

      const wGeo = new THREE.BoxGeometry(len + thick, seg.height, thick);
      if (seg.isLintel) {
        scaleLintelBoxUVs(wGeo, len + thick, seg.height, thick, seg.wallTheme === 'corridor' ? 3.2 : 2.2);
      } else if (seg.isParapet) {
        scaleParapetBoxUVs(wGeo, len + thick, seg.height);
      } else {
        // Photo plaster tiles are square: corridor walls use one 3.2 m tile per floor height.
        scaleWallBoxUVs(wGeo, len + thick, thick, seg.wallTheme === 'corridor' ? 3.2 : 2.2);
      }

      const wallCast = !seg.isParapet && !isSoftwareGl;
      const baseWallKey =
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

      // 门边件（门两侧短墙 + 门楣）改用与墙壳同源同色的材质；女儿墙保持原混凝土贴图。
      const doorEdgeMat =
        seg.wallTheme === 'parapet' ? undefined : materials.doorEdgeMats?.[seg.wallTheme];
      const wallKey = doorEdgeMat ? `${baseWallKey}_door_edge` : baseWallKey;
      const wallMaterial = doorEdgeMat ?? chosenWallMat;

      euler.set(0, rotY, 0);
      quat.setFromEuler(euler);
      pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
      matrix.compose(pos, quat, oneScale);
      pushToBucket(wallKey, wallMaterial, wallCast, true, bakeToMergedGeo(wGeo, matrix));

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
    const createdInstances: THREE.InstancedMesh[] = [];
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

    if (materials.wallShell) {
      if (wallShellA.length > 0) {
        const instA = buildWallShellInstancedMesh(
          materials.wallShell.panelA.geometry,
          materials.wallShell.panelA.material,
          wallShellA,
          false
        );
        createdInstances.push(instA);
        group.add(instA);
        batchCount++;
      }
      if (wallShellB.length > 0) {
        const instB = buildWallShellInstancedMesh(
          materials.wallShell.panelB.geometry,
          materials.wallShell.panelB.material,
          wallShellB,
          false
        );
        createdInstances.push(instB);
        group.add(instB);
        batchCount++;
      }
    }

    return {
      group,
      batchCount,
      unbatchedCount,
      dispose: () => {
        for (const g of createdGeometries) g.dispose();
        for (const inst of createdInstances) inst.dispose();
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
  const wallShellA: WallShellPlacement[] = [];
  const wallShellB: WallShellPlacement[] = [];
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
      scaleCeilingPlaneUVs(cGeo, slab.width, slab.depth);
      euler.set(Math.PI / 2, 0, 0);
      quat.setFromEuler(euler);
      pos.set(slab.centerX, FLOOR_HEIGHT, slab.centerZ);
      matrix.compose(pos, quat, oneScale);
      pushToBucket('ceiling', materials.ceilMat, false, true, bakeToMergedGeo(cGeo, matrix));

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
    const rotY = -Math.atan2(dz, dx);

    if (materials.wallShell && shouldUse3DWallShell(seg, len)) {
      const tint = resolveWallShellColor(seg.wallTheme, materials.wallThemeColors);
      unbatchedCount += collectWallShellPlacements(
        seg,
        len,
        thick,
        rotY,
        tint,
        wallShellA,
        wallShellB
      );
      if (!isSoftwareGl) {
        const proxyGeo = new THREE.BoxGeometry(len + thick * 0.9, seg.height, thick * 0.72);
        euler.set(0, rotY, 0);
        quat.setFromEuler(euler);
        pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
        matrix.compose(pos, quat, oneScale);
        pushToBucket(
          'wall_shell_shadow_proxy',
          WALL_SHADOW_PROXY_MATERIAL,
          true,
          false,
          bakeToMergedGeo(proxyGeo, matrix)
        );
      }
      if (++processed % 12 === 0) await yieldFrame();
      continue;
    }

    const wGeo = new THREE.BoxGeometry(len + thick, seg.height, thick);
    if (seg.isLintel) {
      scaleLintelBoxUVs(wGeo, len + thick, seg.height, thick, seg.wallTheme === 'corridor' ? 3.2 : 2.2);
    } else if (seg.isParapet) {
      scaleParapetBoxUVs(wGeo, len + thick, seg.height);
    } else {
      // Photo plaster tiles are square: corridor walls use one 3.2 m tile per floor height.
      scaleWallBoxUVs(wGeo, len + thick, thick, seg.wallTheme === 'corridor' ? 3.2 : 2.2);
    }

    const wallCast = !seg.isParapet && !isSoftwareGl;
    const baseWallKey =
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

    // 门边件（门两侧短墙 + 门楣）改用与墙壳同源同色的材质；女儿墙保持原混凝土贴图。
    const doorEdgeMat =
      seg.wallTheme === 'parapet' ? undefined : materials.doorEdgeMats?.[seg.wallTheme];
    const wallKey = doorEdgeMat ? `${baseWallKey}_door_edge` : baseWallKey;
    const wallMaterial = doorEdgeMat ?? chosenWallMat;

    euler.set(0, rotY, 0);
    quat.setFromEuler(euler);
    pos.set((seg.x1 + seg.x2) / 2, seg.yOffset + seg.height / 2, (seg.z1 + seg.z2) / 2);
    matrix.compose(pos, quat, oneScale);
    pushToBucket(wallKey, wallMaterial, wallCast, true, bakeToMergedGeo(wGeo, matrix));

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
  const createdInstances: THREE.InstancedMesh[] = [];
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

  if (materials.wallShell) {
    if (wallShellA.length > 0) {
      const instA = buildWallShellInstancedMesh(
        materials.wallShell.panelA.geometry,
        materials.wallShell.panelA.material,
        wallShellA,
        false
      );
      createdInstances.push(instA);
      group.add(instA);
      batchCount++;
      await yieldFrame();
    }
    if (wallShellB.length > 0) {
      const instB = buildWallShellInstancedMesh(
        materials.wallShell.panelB.geometry,
        materials.wallShell.panelB.material,
        wallShellB,
        false
      );
      createdInstances.push(instB);
      group.add(instB);
      batchCount++;
      await yieldFrame();
    }
  }

  return {
    group,
    batchCount,
    unbatchedCount,
    dispose: () => {
      for (const g of createdGeometries) g.dispose();
      for (const inst of createdInstances) inst.dispose();
      group.clear();
    },
  };
}
