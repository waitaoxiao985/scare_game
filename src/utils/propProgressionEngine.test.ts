import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FurnitureKind } from './floorFurnitureLayout';
import {
  computeFloorProgressionStage,
  createEmptyReactivePropEvalOutput,
  createReactivePropState,
  getReactivePropCategory,
  isPropOutOfPlayerView,
  stepReactiveProp,
  type PropProgressionStage,
  type ReactivePropCategory,
} from './propProgressionEngine';

describe('computeFloorProgressionStage', () => {
  it('computes weighted stage thresholds (55% meters, 20% keys, 25% breakers)', () => {
    const start = computeFloorProgressionStage({
      checkedMeters: 0,
      totalMeters: 4,
      collectedKeys: 0,
      totalKeys: 2,
      pulledBreakers: 0,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(start.stage, 0);
    assert.equal(start.progress01, 0);

    // 1/5 meters = 0.11 < 0.22 -> stage 0
    const low = computeFloorProgressionStage({
      checkedMeters: 1,
      totalMeters: 5,
      collectedKeys: 0,
      totalKeys: 2,
      pulledBreakers: 0,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(low.stage, 0);
    assert.ok(Math.abs(low.progress01 - 0.11) < 1e-6);

    // 2/5 meters = 0.22 -> exact stage 1 boundary
    const edge1 = computeFloorProgressionStage({
      checkedMeters: 2,
      totalMeters: 5,
      collectedKeys: 0,
      totalKeys: 2,
      pulledBreakers: 0,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(edge1.stage, 1);
    assert.ok(Math.abs(edge1.progress01 - 0.22) < 1e-6);

    // 2/4 meters (0.275) + 1/2 keys (0.10) + 1/2 breakers (0.125) = 0.50 -> stage 1
    const belowEdge2 = computeFloorProgressionStage({
      checkedMeters: 2,
      totalMeters: 4,
      collectedKeys: 1,
      totalKeys: 2,
      pulledBreakers: 1,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(belowEdge2.stage, 1);
    assert.ok(Math.abs(belowEdge2.progress01 - 0.5) < 1e-6);

    // 3/4 meters (0.4125) + 1/2 keys (0.10) + 1/2 breakers (0.125) = 0.6375 -> stage 2
    const mid2 = computeFloorProgressionStage({
      checkedMeters: 3,
      totalMeters: 4,
      collectedKeys: 1,
      totalKeys: 2,
      pulledBreakers: 1,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(mid2.stage, 2);
    assert.ok(Math.abs(mid2.progress01 - 0.6375) < 1e-6);

    // 4/4 meters (0.55) + 1/2 keys (0.10) + 2/2 breakers (0.25) = 0.90 -> stage 3
    const high3 = computeFloorProgressionStage({
      checkedMeters: 4,
      totalMeters: 4,
      collectedKeys: 1,
      totalKeys: 2,
      pulledBreakers: 2,
      totalBreakers: 2,
      powerRestored: false,
      floorNumber: 4,
    });
    assert.equal(high3.stage, 3);
    assert.ok(Math.abs(high3.progress01 - 0.9) < 1e-6);
  });

  it('forces at least stage 3 when powerRestored is true', () => {
    const res = computeFloorProgressionStage({
      checkedMeters: 0,
      totalMeters: 5,
      collectedKeys: 0,
      totalKeys: 2,
      pulledBreakers: 0,
      totalBreakers: 1,
      powerRestored: true,
      floorNumber: 3,
    });
    assert.equal(res.stage, 3);
    assert.ok(res.progress01 >= 0.82 && res.progress01 <= 1);
  });

  it('handles zero totals and clamps out-of-range inputs safely', () => {
    const noKeys = computeFloorProgressionStage({
      checkedMeters: 4,
      totalMeters: 4,
      collectedKeys: 0,
      totalKeys: 0,
      pulledBreakers: 1,
      totalBreakers: 1,
      powerRestored: false,
      floorNumber: 1,
    });
    assert.equal(noKeys.stage, 3);
    assert.equal(noKeys.progress01, 1);

    const allZero = computeFloorProgressionStage({
      checkedMeters: -2,
      totalMeters: 0,
      collectedKeys: Number.NaN,
      totalKeys: 0,
      pulledBreakers: 5,
      totalBreakers: 0,
      powerRestored: false,
      floorNumber: 1,
    });
    assert.equal(allZero.stage, 0);
    assert.equal(allZero.progress01, 0);
  });
});

describe('isPropOutOfPlayerView', () => {
  it('follows Three.js camera yaw convention: forward = (-sin(yaw), -cos(yaw))', () => {
    // yaw = 0 looks toward -Z
    assert.equal(isPropOutOfPlayerView(0, -4, 0, 0, 0), false);
    assert.equal(isPropOutOfPlayerView(0, 4, 0, 0, 0), true);

    // yaw = PI/2 looks toward -X
    assert.equal(isPropOutOfPlayerView(-4, 0, 0, 0, Math.PI / 2), false);
    assert.equal(isPropOutOfPlayerView(4, 0, 0, 0, Math.PI / 2), true);

    // yaw = -PI/2 looks toward +X
    assert.equal(isPropOutOfPlayerView(4, 0, 0, 0, -Math.PI / 2), false);
    assert.equal(isPropOutOfPlayerView(-4, 0, 0, 0, -Math.PI / 2), true);

    // yaw = PI looks toward +Z
    assert.equal(isPropOutOfPlayerView(0, 4, 0, 0, Math.PI), false);
    assert.equal(isPropOutOfPlayerView(0, -4, 0, 0, Math.PI), true);
  });

  it('respects distance cutoff, side angle cutoff, and <1.2m face-to-face guard', () => {
    // 90 deg to the side -> dot = 0 < 0.15 -> out of view
    assert.equal(isPropOutOfPlayerView(3, 0, 0, 0, 0), true);

    // Far straight ahead (> 11m) -> out of view
    assert.equal(isPropOutOfPlayerView(0, -12, 0, 0, 0), true);
    assert.equal(isPropOutOfPlayerView(0, -10.5, 0, 0, 0), false);

    // Close face-to-face (< 1.2m straight ahead) MUST return false even with tiny minHiddenDistM
    assert.equal(isPropOutOfPlayerView(0, -0.8, 0, 0, 0, 0.5, 0.15), false);

    // Close directly behind (< 1.2m behind back) returns true
    assert.equal(isPropOutOfPlayerView(0, 0.8, 0, 0, 0), true);

    // Coincident position returns false
    assert.equal(isPropOutOfPlayerView(2, 3, 2, 3, 0), false);
  });
});

describe('getReactivePropCategory and createReactivePropState', () => {
  const expectedMapping: ReadonlyArray<readonly [FurnitureKind, ReactivePropCategory]> = [
    ['furn_405_paper_effigy', 'paper_effigy'],
    ['furn_401_inner_altar', 'inner_altar'],
    ['furn_401_brazier', 'brazier'],
    ['furn_403_emergency_lamp', 'emergency_lamp'],
    ['furn_405_white_lantern', 'white_lantern'],
    ['furn_lantern', 'classic_lantern'],
    ['furn_405_paper_craft_table', 'craft_table'],
    ['furn_402_coal_crate', 'coal_crate'],
    ['furn_floor4_corridor_altar', 'corridor_altar'],
    ['furn_303_fan', 'ceiling_fan'],
    ['furn_301_curtain', 'curtain'],
    ['furn_tv_cabinet', 'tv_cabinet'],
    ['furn_bookshelf_radio', 'bookshelf_radio'],
    ['furn_screen', 'folding_screen'],
    ['furn_501_mourning_altar', 'mourning_altar'],
    ['furn_501_funeral_wreath', 'funeral_wreath'],
    ['furn_505_costume_rack', 'costume_rack'],
    ['furn_603_burnt_stove', 'burnt_stove'],
    ['furn_404_burnt_shrine', 'burnt_shrine'],
    ['furn_7f_drying_rack', 'drying_rack'],
    ['furn_7f_master_console', 'master_console'],
  ];

  it('maps all 21 reactive furniture kinds and returns null for non-reactive kinds', () => {
    for (const [kind, category] of expectedMapping) {
      assert.equal(getReactivePropCategory(kind), category);
      const state = createReactivePropState({
        id: `prop-${kind}`,
        kind,
        x: 1,
        y: 0,
        z: -2,
        rotY: 0.5,
      });
      assert.ok(state !== null);
      assert.equal(state.category, category);
      assert.equal(state.appliedStage, 0);
      assert.equal(state.pendingStage, 0);
      assert.ok(state.phaseSeed >= 0 && state.phaseSeed < Math.PI * 2);
    }

    const nonReactiveKinds: readonly FurnitureKind[] = [
      'furn_luohan_bed',
      'furn_desk',
      'furn_rug',
      'furn_tofu_stove',
      'furn_301_bed',
      'furn_elec_cabinet',
      'furn_courtyard_railing',
    ];
    for (const kind of nonReactiveKinds) {
      assert.equal(getReactivePropCategory(kind), null);
      assert.equal(
        createReactivePropState({ id: `nr-${kind}`, kind, x: 0, y: 0, z: 0, rotY: 0 }),
        null,
      );
    }
  });
});

describe('stepReactiveProp silent mutation, monotonicity, and zero-GC buffer reuse', () => {
  it('holds geometric mutation while stared at, then mutates silently once player turns away', () => {
    const state = createReactivePropState({
      id: 'f4-405-effigy',
      kind: 'furn_405_paper_effigy',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    });
    assert.ok(state !== null);
    const out = createEmptyReactivePropEvalOutput();

    // Player at (0, 0) looking straight at (0, -4) with yaw = 0 -> IN VIEW
    const r1 = stepReactiveProp(state, 2, 1.0, 0, 0, 0, out);
    assert.equal(r1, out); // same object reference (zero GC)
    assert.equal(out.appliedStage, 0);
    assert.equal(out.didSilentMutate, false);
    assert.equal(state.pendingStage, 2);
    assert.equal(state.mutatedYawOffset, 0);
    assert.equal(state.mutatedTiltX, 0);

    // Player turns away (yaw = Math.PI -> looking +Z) and shifts slightly right (+X) -> OUT OF VIEW
    const r2 = stepReactiveProp(state, 2, 2.0, 2, 0, Math.PI, out);
    assert.equal(r2, out);
    assert.equal(out.appliedStage, 2);
    assert.equal(out.didSilentMutate, true);
    assert.ok(Math.abs(state.mutatedYawOffset) > 0.05 && Math.abs(state.mutatedYawOffset) <= 0.38);
    assert.ok(state.mutatedTiltX >= 0.06 && state.mutatedTiltX <= 0.08);

    // Next frame at same stage: no duplicate silent mutation
    stepReactiveProp(state, 2, 2.5, 2, 0, Math.PI, out);
    assert.equal(out.appliedStage, 2);
    assert.equal(out.didSilentMutate, false);

    // Monotonicity: passing a lower targetStage never downgrades appliedStage or pendingStage
    stepReactiveProp(state, 0, 3.0, 2, 0, Math.PI, out);
    assert.equal(state.appliedStage, 2);
    assert.equal(state.pendingStage, 2);
    assert.equal(out.appliedStage, 2);
    assert.equal(out.didSilentMutate, false);

    // Advance to stage 3 out of view -> mutates further up to ±0.55 rad & tiltX 0.11
    stepReactiveProp(state, 3, 4.0, 3, -4, Math.PI, out);
    assert.equal(out.appliedStage, 3);
    assert.equal(out.didSilentMutate, true);
    assert.ok(Math.abs(state.mutatedYawOffset) <= 0.55 + 1e-9);
    assert.ok(Math.abs(state.mutatedYawOffset) >= 0.54);
    assert.ok(Math.abs(state.mutatedTiltX - 0.11) < 1e-6);
  });

  it('resets all out fields cleanly when reusing a single buffer across distinct categories', () => {
    const lamp = createReactivePropState({
      id: 'f4-403-lamp',
      kind: 'furn_403_emergency_lamp',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    const fan = createReactivePropState({
      id: 'f3-303-fan',
      kind: 'furn_303_fan',
      x: 0,
      y: 2.4,
      z: -4,
      rotY: 0,
    })!;
    const crate = createReactivePropState({
      id: 'f4-402-crate',
      kind: 'furn_402_coal_crate',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;

    const sharedOut = createEmptyReactivePropEvalOutput();

    // Lamp sets primary + secondary emissive hexes & intensities
    stepReactiveProp(lamp, 3, 1.2, 0, 0, Math.PI, sharedOut);
    assert.equal(sharedOut.primaryEmissiveHex, 0xff1e12);
    assert.equal(sharedOut.secondaryEmissiveHex, 0xffc666);
    assert.ok(sharedOut.secondaryEmissiveIntensity >= 0.25 && sharedOut.secondaryEmissiveIntensity <= 0.55);

    // Fan sets fanSpinRadPerSec and must clear lamp's emissive hexes
    stepReactiveProp(fan, 0, 1.2, 0, 0, Math.PI, sharedOut);
    assert.equal(sharedOut.fanSpinRadPerSec, 0.9);
    assert.equal(sharedOut.primaryEmissiveHex, null);
    assert.equal(sharedOut.secondaryEmissiveHex, null);
    assert.equal(sharedOut.primaryEmissiveIntensity, 0);
    assert.equal(sharedOut.secondaryEmissiveIntensity, 0);

    // Crate must clear fanSpinRadPerSec
    stepReactiveProp(crate, 2, 1.2, 0, 0, Math.PI, sharedOut);
    assert.equal(sharedOut.fanSpinRadPerSec, 0);
    assert.equal(sharedOut.primaryEmissiveHex, null);
    assert.ok(Math.abs(crate.mutatedYawOffset) >= 0.03 && Math.abs(crate.mutatedYawOffset) <= 0.12);
  });

  it('produces valid, stage-appropriate behavior across all 21 categories and stages 0..3', () => {
    const allKinds: readonly FurnitureKind[] = [
      'furn_405_paper_effigy',
      'furn_401_inner_altar',
      'furn_401_brazier',
      'furn_403_emergency_lamp',
      'furn_405_white_lantern',
      'furn_lantern',
      'furn_405_paper_craft_table',
      'furn_402_coal_crate',
      'furn_floor4_corridor_altar',
      'furn_303_fan',
      'furn_301_curtain',
      'furn_tv_cabinet',
      'furn_bookshelf_radio',
      'furn_screen',
      'furn_501_mourning_altar',
      'furn_501_funeral_wreath',
      'furn_505_costume_rack',
      'furn_603_burnt_stove',
      'furn_404_burnt_shrine',
      'furn_7f_drying_rack',
      'furn_7f_master_console',
    ];
    const stages: readonly PropProgressionStage[] = [0, 1, 2, 3];
    const out = createEmptyReactivePropEvalOutput();

    for (const kind of allKinds) {
      const state = createReactivePropState({
        id: `verify-${kind}`,
        kind,
        x: 2,
        y: 0,
        z: -5,
        rotY: 0.25,
      });
      assert.ok(state !== null);

      for (const stage of stages) {
        stepReactiveProp(state, stage, 1.5 + stage * 0.7, 0, 0, Math.PI, out);
        assert.equal(out.appliedStage, stage);
        assert.ok(Number.isFinite(out.rotX));
        assert.ok(Number.isFinite(out.rotY));
        assert.ok(Number.isFinite(out.rotZ));
        assert.ok(Number.isFinite(out.posYOffset));
        assert.ok(Number.isFinite(out.primaryEmissiveIntensity) && out.primaryEmissiveIntensity >= 0);
        assert.ok(Number.isFinite(out.secondaryEmissiveIntensity) && out.secondaryEmissiveIntensity >= 0);
        assert.ok(out.colorDarkenFactor >= 0.7 && out.colorDarkenFactor <= 1.0);
        assert.ok(Number.isFinite(out.fanSpinRadPerSec) && out.fanSpinRadPerSec >= 0);
      }
    }

    // Spot-check key hero props
    const altar = createReactivePropState({
      id: 'hero-altar',
      kind: 'furn_401_inner_altar',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    stepReactiveProp(altar, 0, 0.5, 0, 0, Math.PI, out);
    assert.equal(out.primaryEmissiveHex, 0x5c0e0c);
    assert.equal(out.primaryEmissiveIntensity, 0);
    stepReactiveProp(altar, 3, 0.5, 0, 0, Math.PI, out);
    assert.ok(Math.abs(altar.mutatedTiltZ) >= 0.04 && Math.abs(altar.mutatedTiltZ) <= 0.05);
    assert.ok(out.primaryEmissiveIntensity > 0.2 && out.primaryEmissiveIntensity < 0.32);
    assert.equal(out.colorDarkenFactor, 0.78);

    const brazier = createReactivePropState({
      id: 'hero-brazier',
      kind: 'furn_401_brazier',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    stepReactiveProp(brazier, 0, 0.2, 0, 0, Math.PI, out);
    const ember0 = out.primaryEmissiveIntensity;
    stepReactiveProp(brazier, 3, 0.2, 0, 0, Math.PI, out);
    assert.equal(out.primaryEmissiveHex, 0xd9380a);
    assert.ok(out.primaryEmissiveIntensity > ember0 * 2.5);

    const whiteLantern = createReactivePropState({
      id: 'hero-white-lantern',
      kind: 'furn_405_white_lantern',
      x: 0,
      y: 2.5,
      z: -4,
      rotY: 0,
    })!;
    stepReactiveProp(whiteLantern, 3, 0.8, 0, 0, Math.PI, out);
    assert.equal(out.primaryEmissiveHex, 0xb6ccb8);
    assert.ok(out.primaryEmissiveIntensity > 0.4);

    // Ceiling fan stage 3 exhibits both dead stops and surges over time
    const fan = createReactivePropState({
      id: 'hero-fan',
      kind: 'furn_303_fan',
      x: 0,
      y: 2.5,
      z: -4,
      rotY: 0,
    })!;
    let sawStop = false;
    let sawSurge = false;
    for (let t = 0; t < 10; t += 0.2) {
      stepReactiveProp(fan, 3, t, 0, 0, Math.PI, out);
      if (out.fanSpinRadPerSec === 0) sawStop = true;
      if (out.fanSpinRadPerSec > 1.2) sawSurge = true;
    }
    assert.equal(sawStop, true);
    assert.equal(sawSurge, true);
  });
});

describe('5F–7F reactive props (costume_rack / burnt_shrine / master_console)', () => {
  it('locks 505 costume rack while stared at, then silently turns it toward the player', () => {
    const rack = createReactivePropState({
      id: 'f5-505-costume-rack',
      kind: 'furn_505_costume_rack',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    const out = createEmptyReactivePropEvalOutput();

    // Player at origin looking straight at the rack (yaw 0) -> IN VIEW, mutation deferred
    const r1 = stepReactiveProp(rack, 2, 1.0, 0, 0, 0, out);
    assert.equal(r1, out);
    assert.equal(out.appliedStage, 0);
    assert.equal(out.didSilentMutate, false);
    assert.equal(rack.pendingStage, 2);
    assert.equal(rack.mutatedYawOffset, 0);
    assert.equal(rack.mutatedTiltX, 0);
    assert.equal(rack.mutatedTiltZ, 0);

    // Player turns away and stands to the +X side -> silent mutation toward the player
    const r2 = stepReactiveProp(rack, 2, 2.0, 2, 0, Math.PI, out);
    assert.equal(r2, out);
    assert.equal(out.appliedStage, 2);
    assert.equal(out.didSilentMutate, true);
    assert.ok(rack.mutatedYawOffset > 0);
    assert.ok(rack.mutatedYawOffset <= 0.28 + 1e-9);
    assert.ok(Math.abs(rack.mutatedTiltX - 0.035) < 1e-9);
    assert.ok(Math.abs(rack.mutatedTiltZ) > 0.015 && Math.abs(rack.mutatedTiltZ) <= 0.016 + 1e-9);

    // Empty sleeves sway at stage 2; amplitude stays within the stage envelope
    assert.ok(Math.abs(out.rotX - rack.mutatedTiltX) <= 0.045 + 1e-9);
    assert.ok(Math.abs(out.rotZ - rack.mutatedTiltZ) <= 0.045 + 1e-9);
    assert.equal(out.colorDarkenFactor, 0.87);

    // Same stage again -> no duplicate silent mutation
    stepReactiveProp(rack, 2, 2.5, 2, 0, Math.PI, out);
    assert.equal(out.didSilentMutate, false);
  });

  it('intensifies the 404 burnt shrine radio dial pulse as the stage rises', () => {
    const shrine = createReactivePropState({
      id: 'f4-404-burnt-shrine',
      kind: 'furn_404_burnt_shrine',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    const out = createEmptyReactivePropEvalOutput();

    let minStage0 = Number.POSITIVE_INFINITY;
    let maxStage0 = 0;
    for (let i = 0; i < 24; i += 1) {
      stepReactiveProp(shrine, 0, 0.2 + i * 0.11, 0, 0, Math.PI, out);
      assert.equal(out.primaryEmissiveHex, 0xd92118);
      minStage0 = Math.min(minStage0, out.primaryEmissiveIntensity);
      maxStage0 = Math.max(maxStage0, out.primaryEmissiveIntensity);
    }

    let minStage3 = Number.POSITIVE_INFINITY;
    let maxStage3 = 0;
    for (let i = 0; i < 24; i += 1) {
      stepReactiveProp(shrine, 3, 0.2 + i * 0.11, 0, 0, Math.PI, out);
      minStage3 = Math.min(minStage3, out.primaryEmissiveIntensity);
      maxStage3 = Math.max(maxStage3, out.primaryEmissiveIntensity);
    }

    assert.ok(minStage0 > 0);
    assert.ok(maxStage0 <= 0.85 + 1e-9);
    assert.ok(minStage3 > maxStage0);
    assert.ok(maxStage3 <= 2.35 + 1e-9);
    assert.ok(maxStage3 > 1.9);
    assert.equal(out.colorDarkenFactor, 0.78);
    assert.ok(Math.abs(shrine.mutatedYawOffset) > 0.05 && Math.abs(shrine.mutatedYawOffset) <= 0.06);
    assert.ok(Math.abs(shrine.mutatedTiltZ) > 0.02 && Math.abs(shrine.mutatedTiltZ) <= 0.024 + 1e-9);
  });

  it('drives both alarm channels of the 7F master console and leaves no residue in a reused buffer', () => {
    const fan = createReactivePropState({
      id: 'f3-303-fan',
      kind: 'furn_303_fan',
      x: 0,
      y: 2.4,
      z: -4,
      rotY: 0,
    })!;
    const consoleProp = createReactivePropState({
      id: 'f7-master-console',
      kind: 'furn_7f_master_console',
      x: 0,
      y: 0,
      z: -4,
      rotY: 0,
    })!;
    const out = createEmptyReactivePropEvalOutput();

    // Dirty the shared buffer with a fan step first.
    stepReactiveProp(fan, 3, 1.3, 0, 0, Math.PI, out);
    assert.ok(out.fanSpinRadPerSec >= 0);

    const amberByStage: number[] = [];
    for (const stage of [0, 1, 2, 3] as const) {
      const returned = stepReactiveProp(consoleProp, stage, 0.4 + stage * 0.5, 0, 0, Math.PI, out);
      assert.equal(returned, out); // same buffer object (zero GC)
      assert.equal(out.primaryEmissiveHex, 0xff1e12);
      assert.equal(out.secondaryEmissiveHex, 0xffb833);
      assert.ok(out.primaryEmissiveIntensity >= 0 && out.primaryEmissiveIntensity <= 2.2 + 1e-9);
      assert.ok(out.secondaryEmissiveIntensity > 0);
      // No residue from the previously stepped fan category.
      assert.equal(out.fanSpinRadPerSec, 0);
      assert.equal(out.posYOffset, 0);
      assert.equal(out.rotX, 0);
      amberByStage.push(out.secondaryEmissiveIntensity);
    }

    // Amber lamp fades monotonically as the stage rises.
    for (let i = 1; i < amberByStage.length; i += 1) {
      assert.ok(amberByStage[i] < amberByStage[i - 1]);
    }
    assert.equal(out.colorDarkenFactor, 0.84);
    assert.equal(consoleProp.mutatedYawOffset, 0);
    assert.equal(consoleProp.mutatedTiltX, 0);
    assert.ok(Math.abs(consoleProp.mutatedTiltZ) > 0.015 && Math.abs(consoleProp.mutatedTiltZ) <= 0.02 + 1e-9);

    // Stage 3 strobes hard up to 2.2 at least once within a short window.
    let sawStrobe = false;
    for (let i = 0; i < 40 && !sawStrobe; i += 1) {
      stepReactiveProp(consoleProp, 3, 2.0 + i * 0.013, 0, 0, Math.PI, out);
      if (out.primaryEmissiveIntensity > 2.1) sawStrobe = true;
    }
    assert.equal(sawStrobe, true);
  });
});
