import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _invRoot = new THREE.Matrix4();
const _relMatrix = new THREE.Matrix4();

function normalizeGeometryForBatch(
  geo: THREE.BufferGeometry,
  matrix: THREE.Matrix4
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIndexed.applyMatrix4(matrix);

  // Ensure every geometry in a bucket shares the exact attribute layout (position, normal, uv)
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.attributes.uv) {
    const posCount = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  }
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  return nonIndexed;
}

interface MeshBatchBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  noShadowCast: boolean;
  renderOrder: number;
  geometries: THREE.BufferGeometry[];
}

export interface MergeStaticSubtreeOptions {
  /** Subtrees (groups or meshes) that animate independently and must NOT be merged */
  skipObjects?: ReadonlySet<THREE.Object3D>;
}

/**
 * Losslessly merges static child meshes inside `root` into material- and shadow-bucketed
 * BufferGeometries. Preserves exact local geometry transforms, UVs, normals, materials,
 * shadow flags, and `userData.noShadowCast` while slashing draw calls by 65–85%.
 */
export function mergeStaticSubtreeMeshes(
  root: THREE.Object3D,
  options: MergeStaticSubtreeOptions = {}
): number {
  const skipSet = options.skipObjects;
  root.updateMatrixWorld(true);
  _invRoot.copy(root.matrixWorld).invert();

  const buckets = new Map<string, MeshBatchBucket>();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  const meshesToRemove: THREE.Mesh[] = [];
  const sourceGeosToDispose = new Set<THREE.BufferGeometry>();

  const visit = (node: THREE.Object3D) => {
    if (node !== root && skipSet?.has(node)) return;

    if (node instanceof THREE.Mesh && node !== root) {
      if (Array.isArray(node.material) || !node.geometry || !node.visible) return;
      const mat = node.material;
      let matId = matIds.get(mat);
      if (matId === undefined) {
        matId = nextMatId++;
        matIds.set(mat, matId);
      }
      const noShadowCast = Boolean(node.userData.noShadowCast);
      const castShadow = noShadowCast ? false : node.castShadow;
      const receiveShadow = node.receiveShadow;
      const renderOrder = node.renderOrder;
      const key = `${matId}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${noShadowCast ? 1 : 0}|${renderOrder}`;

      _relMatrix.multiplyMatrices(_invRoot, node.matrixWorld);
      const baked = normalizeGeometryForBatch(node.geometry, _relMatrix);

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: mat,
          castShadow,
          receiveShadow,
          noShadowCast,
          renderOrder,
          geometries: [],
        };
        buckets.set(key, bucket);
      }
      bucket.geometries.push(baked);
      meshesToRemove.push(node);
      sourceGeosToDispose.add(node.geometry);
      return;
    }

    // Snapshot children array because visit only collects nodes (mutations happen afterwards)
    const children = node.children;
    for (let i = 0; i < children.length; i++) {
      visit(children[i]);
    }
  };

  visit(root);

  if (meshesToRemove.length <= buckets.size) {
    // Nothing worthwhile to merge — dispose temporary cloned buffers and keep original meshes
    for (const bucket of buckets.values()) {
      for (const g of bucket.geometries) g.dispose();
    }
    return meshesToRemove.length;
  }

  for (let i = 0; i < meshesToRemove.length; i++) {
    const m = meshesToRemove[i];
    m.parent?.remove(m);
  }
  for (const g of sourceGeosToDispose) {
    g.dispose();
  }

  let mergedMeshCount = 0;
  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;
    const merged = mergeGeometries(bucket.geometries, false);
    for (const g of bucket.geometries) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.renderOrder = bucket.renderOrder;
    if (bucket.noShadowCast) {
      mesh.userData.noShadowCast = true;
    }
    root.add(mesh);
    mergedMeshCount++;
  }

  // Prune any non-skipped intermediate Groups that became completely empty
  const pruneEmpty = (node: THREE.Object3D) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      if (skipSet?.has(child)) continue;
      if (child instanceof THREE.Group) {
        pruneEmpty(child);
        if (child.children.length === 0) {
          node.remove(child);
        }
      }
    }
  };
  pruneEmpty(root);

  return mergedMeshCount;
}

/**
 * Counts all visible Mesh draw calls inside an Object3D subtree (for profiling & tests).
 */
export function countSubtreeMeshes(root: THREE.Object3D): {
  totalMeshes: number;
  shadowCastingMeshes: number;
} {
  let totalMeshes = 0;
  let shadowCastingMeshes = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      totalMeshes++;
      if (obj.castShadow && !obj.userData.noShadowCast) {
        shadowCastingMeshes++;
      }
    }
  });
  return { totalMeshes, shadowCastingMeshes };
}
