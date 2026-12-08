import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { compileFloorLayout } from '../utils/buildingLayouts';
import type { CorridorTextureSet, ResidentUnitId } from './corridorTextures';
import {
  createBatteryPickupGroup,
  createCorridorLampGroup,
  createHandheldFlashlightGroup,
  createMeterBoxGroup,
  createPaleGhostGroup,
} from './corridorModels';
import {
  createCircuitBreakerGroup,
  createInteractiveDoorGroup,
  createKeyPickupGroup,
  createRoomFurnitureGroup,
  createWardrobeGroup,
} from './interiorProps';
import { countSubtreeMeshes } from './propBatchUtils';

function createMockTextureSet(): CorridorTextureSet {
  const mk = () => new THREE.Texture() as unknown as THREE.CanvasTexture;
  const mkData = () => new THREE.DataTexture() as THREE.DataTexture;
  const units = ['101', '102', '103', '104', '105', '106', '107'] as const;
  const unitPlaques = Object.fromEntries(units.map((u) => [u, mk()])) as Record<
    ResidentUnitId,
    THREE.CanvasTexture
  >;
  return {
    terrazzoMap: mk(),
    terrazzoBump: mk(),
    terrazzoRoughnessMap: mk(),
    terrazzoNormalMap: mkData(),
    wallMap: mk(),
    wallBump: mk(),
    wallRoughnessMap: mk(),
    wallNormalMap: mkData(),
    hazardSignMap: mk(),
    coupletMap: mk(),
    doorPlaqueMap: mk(),
    contactShadowMap: mk(),
    bulletinBoardMap: mk(),
    stairStencilMap: mk(),
    abyssFadeMap: mk(),
    batteryLabelMap: mk(),
    ghostShroudMap: mk(),
    ghostFaceMap: mk(),
    flashlightCookieMap: mk(),
    flashlightBarrelMap: mk(),
    flashlightBarrelBump: mk(),
    concreteMap: mk(),
    concreteBump: mk(),
    concreteNormalMap: mkData(),
    roomWoodMap: mk(),
    woodNormalMap: mkData(),
    roomTileMap: mk(),
    roomPlasterMap: mk(),
    roomBurntMap: mk(),
    unitPlaques,
    decals: {
      fuNormal: mk(),
      fuInverted: mk(),
      fuBlood: mk(),
      fuMourning: mk(),
      chunlianFaded: mk(),
      chunlianMourning: mk(),
      chunlianBlood: mk(),
      posterSafetyNormal: mk(),
      posterSafetyBurnt: mk(),
      noticeNormal: mk(),
      noticeFakeBlackstamp: mk(),
      koupi: {
        疏通: mk(),
        开锁: mk(),
        办证: mk(),
        家电: mk(),
      },
    },
    allTextures: [],
    dispose: () => undefined,
  };
}

test('batched wardrobes, doors, meter boxes, keys, breakers, and furniture drastically cut draw calls & shadow casters', () => {
  const tex = createMockTextureSet();
  const floor1 = compileFloorLayout(1);

  // Wardrobe (all rooms & corridor lockers across 1F–7F): previously 35 meshes -> <= 10 meshes, <= 4 shadow casters
  for (let floorNum = 1; floorNum <= 7; floorNum++) {
    const fl = compileFloorLayout(floorNum);
    for (const wSpec of fl.wardrobes) {
      const wardrobe = createWardrobeGroup(wSpec, tex);
      const wCounts = countSubtreeMeshes(wardrobe.group);
      assert.ok(
        wCounts.totalMeshes <= 10,
        `wardrobe ${wSpec.id} expected <= 10 meshes, got ${wCounts.totalMeshes}`
      );
      assert.ok(
        wCounts.shadowCastingMeshes <= 4,
        `wardrobe ${wSpec.id} expected <= 4 shadow casters, got ${wCounts.shadowCastingMeshes}`
      );
      assert.ok(wardrobe.leftLeaf.parent === wardrobe.group);
      assert.ok(wardrobe.rightLeaf.parent === wardrobe.group);
      wardrobe.dispose();
    }
  }

  // Interactive Door: previously up to 16 meshes -> <= 9 meshes, <= 2 shadow casters
  for (const doorSpec of floor1.doors) {
    const door = createInteractiveDoorGroup(doorSpec, tex, 1);
    const dCounts = countSubtreeMeshes(door.group);
    assert.ok(dCounts.totalMeshes <= 9, `door ${doorSpec.id} expected <= 9 meshes, got ${dCounts.totalMeshes}`);
    assert.ok(
      dCounts.shadowCastingMeshes <= 2,
      `door ${doorSpec.id} expected <= 2 shadow casters, got ${dCounts.shadowCastingMeshes}`
    );
    assert.ok(door.leafPivot.parent === door.group);
    door.dispose();
  }

  // Meter Box: previously 32 meshes (32 shadow casters) -> <= 15 meshes, <= 3 shadow casters, 4 spinning discs preserved
  const meter = createMeterBoxGroup(tex);
  const mCounts = countSubtreeMeshes(meter.group);
  assert.equal(meter.discs.length, 4);
  assert.ok(mCounts.totalMeshes <= 15, `meter expected <= 15 meshes, got ${mCounts.totalMeshes}`);
  assert.ok(
    mCounts.shadowCastingMeshes <= 3,
    `meter expected <= 3 shadow casters, got ${mCounts.shadowCastingMeshes}`
  );

  // Key Pickup & Breaker
  if (floor1.keys[0]) {
    const key = createKeyPickupGroup(floor1.keys[0]);
    const kCounts = countSubtreeMeshes(key.group);
    assert.ok(kCounts.totalMeshes <= 5, `key expected <= 5 meshes, got ${kCounts.totalMeshes}`);
    assert.ok(kCounts.shadowCastingMeshes <= 1);
    key.dispose();
  }
  const floor3 = compileFloorLayout(3);
  if (floor3.breaker) {
    const brk = createCircuitBreakerGroup(floor3.breaker);
    const bCounts = countSubtreeMeshes(brk.group);
    assert.ok(bCounts.totalMeshes <= 7, `breaker expected <= 7 meshes, got ${bCounts.totalMeshes}`);
    assert.ok(bCounts.shadowCastingMeshes <= 1);
    brk.dispose();
  }

  // Room furniture across all archetypes stays compact
  for (const room of floor1.rooms) {
    const furn = createRoomFurnitureGroup(room, tex);
    const fCounts = countSubtreeMeshes(furn.group);
    assert.ok(fCounts.totalMeshes <= 7, `room ${room.archetype} expected <= 7 meshes, got ${fCounts.totalMeshes}`);
    furn.dispose();
  }
});

test('batched pale ghost, lamps, batteries, and handheld flashlight stay lean while preserving animation pivots', () => {
  const tex = createMockTextureSet();

  // Pale ghost: previously ~45 meshes (14 separate hair tubes + 10 fingers) -> <= 14 meshes, <= 7 shadow casters
  const ghost = createPaleGhostGroup(tex);
  const gCounts = countSubtreeMeshes(ghost.group);
  assert.ok(gCounts.totalMeshes <= 14, `ghost expected <= 14 meshes, got ${gCounts.totalMeshes}`);
  assert.ok(
    gCounts.shadowCastingMeshes <= 7,
    `ghost expected <= 7 shadow casters, got ${gCounts.shadowCastingMeshes}`
  );
  // Ensure animation & opacity APIs still execute cleanly across legacy & pursuit/wardrobe_stalk modes
  ghost.setOpacity(0.85);
  ghost.animate(1.2, 0.5, 1, 0.6, 0.8, 0.4);
  ghost.animate(1.5, 1.0, 1, 0.5, 0.2, 0.1, 'pursuing');
  assert.ok(ghost.bodyPivot.rotation.x > 0.2, 'pursuing mode should lean torso forward');
  ghost.animate(2.0, 1.0, -1, 0.0, 0.0, 0.0, 'wardrobe_stalk');
  assert.ok(ghost.bodyPivot.rotation.x > 0.1, 'wardrobe_stalk mode should stoop toward louvers');

  // Corridor lamp: 3 meshes, 0 shadow casters
  const lamp = createCorridorLampGroup();
  const lCounts = countSubtreeMeshes(lamp.group);
  assert.equal(lCounts.totalMeshes, 3);
  assert.equal(lCounts.shadowCastingMeshes, 0);

  // Battery pickup: <= 7 meshes (incl. invisible hitbox), 0 shadow casters
  const bat = createBatteryPickupGroup(tex, 'bat-test');
  const batCounts = countSubtreeMeshes(bat.group);
  assert.ok(batCounts.totalMeshes <= 7, `battery expected <= 7 meshes, got ${batCounts.totalMeshes}`);
  assert.equal(batCounts.shadowCastingMeshes, 0);
  assert.equal(bat.hitboxMesh.userData.batteryPickupId, 'bat-test');

  // Handheld flashlight: <= 13 meshes, 0 shadow casters, preserves switchSlide & lensAnchor
  const flash = createHandheldFlashlightGroup(tex);
  const flCounts = countSubtreeMeshes(flash.group);
  assert.ok(flCounts.totalMeshes <= 13, `flashlight expected <= 13 meshes, got ${flCounts.totalMeshes}`);
  assert.equal(flCounts.shadowCastingMeshes, 0);
  flash.updateState(0.6, new THREE.Color(0xffe6b6), true, 0.016);
});
