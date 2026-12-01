import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFloorWetnessProfile,
  getSceneWarmupStage,
  remapProgress,
  SCENE_WARMUP_STAGES,
  SWAP_FLOOR_BUILD_REMAP,
  SWAP_SHADER_REMAP,
} from './sceneWarmupEngine';

test('SCENE_WARMUP_STAGES progress monotonically from initial renderer setup to 100% ready', () => {
  assert.ok(SCENE_WARMUP_STAGES.length >= 5);
  let prev = 0;
  for (const stage of SCENE_WARMUP_STAGES) {
    assert.ok(stage.percent > prev, `Stage ${stage.id} percent should strictly increase`);
    assert.ok(stage.label.trim().length > 0, `Stage ${stage.id} must have a readable label`);
    prev = stage.percent;
  }
  assert.equal(getSceneWarmupStage('ready').percent, 100);
  assert.equal(getSceneWarmupStage('precompile_shaders').percent, 90);
});

test('getFloorWetnessProfile returns physically bounded wetness profiles with peak puddles on 3F and 7F', () => {
  const profiles = [1, 2, 3, 4, 5, 6, 7].map((f) => getFloorWetnessProfile(f));

  for (const p of profiles) {
    assert.ok(p.wetness > 0 && p.wetness <= 1, `Floor ${p.floorNumber} wetness must be in (0, 1]`);
    assert.ok(
      p.puddleThreshold >= 0.35 && p.puddleThreshold <= 0.78,
      `Floor ${p.floorNumber} puddleThreshold should stay in calibrated FBM range`
    );
    assert.ok(
      p.darkenStrength >= 0.15 && p.darkenStrength <= 0.5,
      `Floor ${p.floorNumber} darkenStrength should stay realistic`
    );
    assert.ok(p.rippleStrength >= 0 && p.rippleStrength <= 1);
  }

  // Rainy courtyard (3F) and open storm rooftop (7F) must be distinctly wetter with active ripples
  const f1 = getFloorWetnessProfile(1);
  const f3 = getFloorWetnessProfile(3);
  const f6 = getFloorWetnessProfile(6);
  const f7 = getFloorWetnessProfile(7);

  assert.ok(f3.wetness > f1.wetness, '3F rainwell should be wetter than 1F entry');
  assert.ok(f7.wetness > f3.wetness, '7F open storm rooftop should be the wettest floor');
  assert.ok(f3.rippleStrength > 0.3 && f7.rippleStrength > 0.5, 'Rainy floors must animate puddle ripples');
  assert.equal(f1.rippleStrength, 0, 'Indoor 1F should not have open-sky rain ripples');
  assert.equal(f6.rippleStrength, 0, 'Indoor 6F should not have open-sky rain ripples');
});

test('remapProgress squeezes the boot-timeline ranges into the stairwell-swap bands', () => {
  // The floor builder's raw 69 % (first report of a swap) must become the swap band's floor.
  assert.equal(
    remapProgress(69, SWAP_FLOOR_BUILD_REMAP.source, SWAP_FLOOR_BUILD_REMAP.target),
    SWAP_FLOOR_BUILD_REMAP.target.min
  );
  assert.equal(
    remapProgress(78, SWAP_FLOOR_BUILD_REMAP.source, SWAP_FLOOR_BUILD_REMAP.target),
    SWAP_FLOOR_BUILD_REMAP.target.max
  );
  assert.equal(
    remapProgress(83, SWAP_SHADER_REMAP.source, SWAP_SHADER_REMAP.target),
    SWAP_SHADER_REMAP.target.min
  );
  assert.equal(
    remapProgress(95, SWAP_SHADER_REMAP.source, SWAP_SHADER_REMAP.target),
    SWAP_SHADER_REMAP.target.max
  );

  // Mid-range values land strictly inside the band (the bar must never jump to 69 %).
  const half = remapProgress(73.5, SWAP_FLOOR_BUILD_REMAP.source, SWAP_FLOOR_BUILD_REMAP.target);
  assert.ok(half > SWAP_FLOOR_BUILD_REMAP.target.min && half < SWAP_FLOOR_BUILD_REMAP.target.max);
  assert.ok(half < 40, 'A half-built floor must not report most of the bar as complete');
});

test('remapProgress is monotonic, clamped and never overshoots 0..100', () => {
  let prev = -1;
  for (let p = 0; p <= 100; p += 5) {
    const out = remapProgress(p, SWAP_FLOOR_BUILD_REMAP.source, SWAP_FLOOR_BUILD_REMAP.target);
    assert.ok(out >= prev, `remap must be monotonic (${p} -> ${out} after ${prev})`);
    assert.ok(out >= 0 && out <= 100, `remap must stay inside 0..100 (got ${out})`);
    prev = out;
  }
  assert.equal(remapProgress(-50, { min: 0, max: 100 }, { min: 0, max: 100 }), 0);
  assert.equal(remapProgress(150, { min: 0, max: 100 }, { min: 0, max: 100 }), 100);
});
