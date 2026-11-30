import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { compileFloorLayout } from '../utils/buildingLayouts';
import { buildBatchedFloorArchitecture } from './staticFloorBatcher';

test('buildBatchedFloorArchitecture merges static slabs, ceilings, beams, and walls into <= 11 draw calls across all 7 floors', () => {
  const mat = new THREE.MeshStandardMaterial();
  const mats = {
    floorMat: mat,
    roomWoodMat: mat,
    roomTileMat: mat,
    roomBurntMat: mat,
    parapetMat: mat,
    ceilMat: mat,
    beamMat: mat,
    wallMat: mat,
    roomPlasterMat: mat,
  };

  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const batched = buildBatchedFloorArchitecture(floor, mats, false);

    assert.ok(
      batched.unbatchedCount >= 140,
      `Floor ${f} expected >= 140 static elements before batching, got ${batched.unbatchedCount}`
    );
    assert.ok(
      batched.batchCount <= 11,
      `Floor ${f} expected <= 11 merged draw calls, got ${batched.batchCount}`
    );
    assert.equal(batched.group.children.length, batched.batchCount);

    // Every merged mesh must have a non-empty position attribute & valid bounding sphere
    for (const child of batched.group.children) {
      assert.ok(child instanceof THREE.Mesh);
      const posAttr = child.geometry.getAttribute('position');
      assert.ok(posAttr && posAttr.count > 0, `Floor ${f} merged batch has empty geometry`);
      assert.ok(child.geometry.boundingSphere && child.geometry.boundingSphere.radius > 0);
    }

    batched.dispose();
  }

  mat.dispose();
});
