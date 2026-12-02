import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { compileFloorLayout } from '../utils/buildingLayouts';
import {
  buildBatchedFloorArchitecture,
  buildBatchedFloorArchitectureAsync,
} from './staticFloorBatcher';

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

test('buildBatchedFloorArchitectureAsync yields between chunks and produces identical batches', async () => {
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
    let yields = 0;
    const sync = buildBatchedFloorArchitecture(floor, mats, false);
    const async = await buildBatchedFloorArchitectureAsync(floor, mats, false, async () => {
      yields++;
    });

    assert.ok(yields >= 2, `Floor ${f} should yield multiple times, got ${yields}`);
    assert.equal(async.batchCount, sync.batchCount, `Floor ${f} batch count must match sync build`);
    assert.equal(async.unbatchedCount, sync.unbatchedCount);
    assert.equal(async.group.children.length, sync.group.children.length);

    // Same merged vertex totals => geometry content is preserved exactly
    const vertexTotals = (root: THREE.Object3D) =>
      root.children.reduce((sum, c) => {
        const geo = (c as THREE.Mesh).geometry;
        return sum + (geo.getAttribute('position')?.count ?? 0);
      }, 0);
    assert.equal(vertexTotals(async.group), vertexTotals(sync.group), `Floor ${f} vertex count drift`);

    sync.dispose();
    async.dispose();
  }

  mat.dispose();
});

test('buildBatchedFloorArchitecture replaces full-height walls with 3D InstancedMesh wall shells + low-poly shadow proxy across all 7 floors within <= 12 draw calls', async () => {
  const mat = new THREE.MeshStandardMaterial();
  const shellGeoA = new THREE.BoxGeometry(1, 1, 1);
  const shellGeoB = new THREE.BoxGeometry(1, 1, 1);
  const shellMatA = new THREE.MeshStandardMaterial();
  const shellMatB = new THREE.MeshStandardMaterial();
  const wallShell = {
    panelA: { geometry: shellGeoA, material: shellMatA },
    panelB: { geometry: shellGeoB, material: shellMatB },
    textures: [],
    dispose: () => {},
  };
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
    wallShell,
  };

  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const sync = buildBatchedFloorArchitecture(floor, mats, false);
    const asyncRes = await buildBatchedFloorArchitectureAsync(floor, mats, false, async () => {});

    const instanced = sync.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh
    );
    assert.ok(instanced.length >= 1 && instanced.length <= 2, `Floor ${f} expected 1..2 3D wall shell InstancedMeshes`);
    const totalShellInstances = instanced.reduce((s, m) => s + m.count, 0);
    const minExpected = f === 7 ? 20 : 25;
    assert.ok(totalShellInstances >= minExpected, `Floor ${f} expected >= ${minExpected} 3D wall shell instances, got ${totalShellInstances}`);
    for (const m of instanced) {
      assert.equal(m.castShadow, false, `Floor ${f} high-poly 3D wall shell must NOT cast shadows directly`);
      assert.equal(m.receiveShadow, true, `Floor ${f} 3D wall shell must receive shadows`);
    }
    const shadowProxy = sync.group.children.find(
      (c): c is THREE.Mesh =>
        c instanceof THREE.Mesh &&
        !(c instanceof THREE.InstancedMesh) &&
        c.castShadow &&
        !c.receiveShadow &&
        (c.material as THREE.Material).colorWrite === false
    );
    assert.ok(shadowProxy, `Floor ${f} expected merged low-poly shadow-only wall occluder proxy`);
    assert.ok(sync.batchCount <= 12, `Floor ${f} with 3D wall shells + shadow proxy exceeded <= 12 draw calls: ${sync.batchCount}`);
    assert.equal(asyncRes.batchCount, sync.batchCount, `Floor ${f} async/sync batchCount mismatch with 3D wall shells`);

    sync.dispose();
    asyncRes.dispose();
  }

  shellGeoA.dispose();
  shellGeoB.dispose();
  shellMatA.dispose();
  shellMatB.dispose();
  mat.dispose();
});
