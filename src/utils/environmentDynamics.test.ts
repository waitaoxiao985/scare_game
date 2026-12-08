import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFloorLayout, worldToCell } from './buildingLayouts';
import {
  applyParticleShockwave,
  applyPendulumShockwave,
  createFloorParticlePool,
  createPendulumState,
  generateFloorEnvDetails,
  getFloorParticleProfile,
  stepFloorParticles,
  stepPendulumSprings,
} from './environmentDynamics';

test('generateFloorEnvDetails produces restrained overhead cables, pipes, and cobwebs on all 7 floors without entering courtyard or open sky ceilings', () => {
  for (let f = 1; f <= 7; f++) {
    const floor = compileFloorLayout(f);
    const details = generateFloorEnvDetails(floor);

    assert.ok(details.cables.length >= 2, `Floor ${f} should have overhead power cables`);
    assert.ok(details.pipes.length >= 2, `Floor ${f} should have wall-hugging cast-iron pipes`);

    if (!floor.openSky) {
      assert.ok(details.cobwebs.length >= 2, `Covered floor ${f} should have restrained corner cobwebs`);
      assert.ok(details.cobwebs.length <= 12, `Floor ${f} cobweb count should remain restrained`);
    }

    // All cables, pipes, and cobwebs must stay strictly above player eye height (2.4m+) so they never block plaques or sightlines
    for (const c of details.cables) {
      assert.ok(c.startY - c.sag >= 2.45, `Floor ${f} cable ${c.id} sags too low (${c.startY - c.sag})`);
    }
    for (const p of details.pipes) {
      assert.ok(p.startY >= 2.55, `Floor ${f} pipe ${p.id} mounted too low`);
    }
    for (const w of details.cobwebs) {
      assert.ok(w.y >= 2.55, `Floor ${f} cobweb ${w.id} mounted too low`);
      const cell = worldToCell(w.x, w.z, floor.gridCols, floor.gridRows);
      const slab = floor.slabs.find((s) => s.col === cell.col && s.row === cell.row);
      assert.ok(slab && slab.hasCeiling, `Floor ${f} cobweb ${w.id} must only exist in covered cells`);
    }

    if (f === 5) {
      assert.ok(details.incenseSources.length >= 1, '5F mourning floor must have incense smoke sources');
    }
    if (f === 1 || f === 2) {
      assert.ok(details.dripSources.length >= 2, `Floor ${f} should have damp pipe drip sources`);
    }
  }
});

test('getFloorParticleProfile assigns tailored folklore InstancedMesh ecosystems across all 7 floors', () => {
  assert.ok(getFloorParticleProfile(1).mothCount > 0 && getFloorParticleProfile(1).dripCount > 0);
  assert.ok(getFloorParticleProfile(2).mothCount > 0 && getFloorParticleProfile(2).dripCount > 0);
  assert.ok(getFloorParticleProfile(3).splashCount >= 50);
  assert.ok(getFloorParticleProfile(4).flakeCount >= 50);
  assert.ok(getFloorParticleProfile(5).jossPaperCount >= 70 && getFloorParticleProfile(5).incenseSmokeCount >= 24);
  assert.ok(getFloorParticleProfile(6).emberCount >= 50 && getFloorParticleProfile(6).flakeCount >= 30);
  assert.ok(getFloorParticleProfile(7).splashCount >= 60 && getFloorParticleProfile(7).jossPaperWindy);
});

test('pendulum spring solver responds to nearby stomp shockwaves with distance falloff and damps smoothly back to equilibrium', () => {
  const nearLamp = createPendulumState('near', 1.0, 0.0, 0.3);
  const farLamp = createPendulumState('far', 22.0, 0.0, 1.1);
  const states = [nearLamp, farLamp];

  const affected = applyPendulumShockwave(states, 0, 0, 1.0, 12.5);
  assert.equal(affected, 1);
  assert.ok(Math.hypot(nearLamp.velX, nearLamp.velZ) > 1.0, 'Near lamp should receive strong stomp kick');
  assert.equal(Math.hypot(farLamp.velX, farLamp.velZ), 0, 'Far lamp beyond radius should remain unaffected');

  // Step forward and confirm swing develops then damps without NaN/divergence
  let peakAngle = 0;
  for (let i = 0; i < 40; i++) {
    stepPendulumSprings(states, i * 0.025, 0.025, 0, 0, 0, 0);
    peakAngle = Math.max(peakAngle, Math.hypot(nearLamp.angleX, nearLamp.angleZ));
  }
  assert.ok(peakAngle > 0.12 && peakAngle <= nearLamp.maxAngle * 1.45, `Unexpected peak swing: ${peakAngle}`);

  // Let it damp for several seconds with zero wind
  for (let i = 0; i < 240; i++) {
    stepPendulumSprings(states, 1 + i * 0.025, 0.025, 0, 0, 0, 0);
  }
  const settledAngle = Math.hypot(nearLamp.angleX, nearLamp.angleZ);
  assert.ok(settledAngle < peakAngle * 0.2, `Pendulum should damp smoothly (settled=${settledAngle})`);
});

test('stomp shockwave and player wake kick up resting 5F joss paper and perturb 6F burnt embers', () => {
  const floor5 = compileFloorLayout(5);
  const details5 = generateFloorEnvDetails(floor5);
  const pool5 = createFloorParticlePool(floor5, details5, 1);

  const restingTarget = pool5.jossPapers.find((p) => p.resting);
  assert.ok(restingTarget, '5F should start with resting joss paper sheets on the floor');

  const disturbed = applyParticleShockwave(pool5, restingTarget.x, restingTarget.z, 1.0, 8.5);
  assert.ok(disturbed > 0);
  assert.equal(restingTarget.resting, false, 'Stomp must lift nearby resting joss paper off the floor');
  assert.ok(restingTarget.vy > 0.8, 'Lifted joss paper should have upward velocity');

  // Step particles and ensure finite coordinates & aerodynamic motion
  for (let i = 0; i < 30; i++) {
    stepFloorParticles(pool5, 0.03, i * 0.03, restingTarget.x, restingTarget.z, 3.2, 0);
  }
  assert.ok(Number.isFinite(restingTarget.x) && Number.isFinite(restingTarget.y));
  assert.ok(restingTarget.y > 0.05, 'Paper should flutter mid-air right after stomp');

  // 6F burnt embers shockwave check
  const floor6 = compileFloorLayout(6);
  const details6 = generateFloorEnvDetails(floor6);
  const pool6 = createFloorParticlePool(floor6, details6, 1);
  const ember = pool6.embers[0];
  const prevVy = ember.vy;
  applyParticleShockwave(pool6, ember.x, ember.z, 1.0, 8.5);
  assert.ok(ember.vy > prevVy + 0.5, 'Stomp must surge nearby 6F embers upward');
});
