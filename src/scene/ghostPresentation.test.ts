import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFloorLayout } from '../utils/buildingLayouts';
import { createInitialGhostState } from '../utils/ghostEngine';
import {
  computeGhostPoseAnimation,
  computePursuitRedPulse,
  computeWardrobeStalkAnchor,
  computeWardrobeStalkArrivalBlend,
  computeWardrobeStalkCameraRig,
  createHitShakeState,
  findStalkTargetWardrobe,
  normalizeGhostStepSignals,
  stepHitShake,
  triggerHitShake,
  WARDROBE_STALK_BASE_DIST,
  WARDROBE_STALK_DEPTH_AMP,
  WARDROBE_STALK_LATERAL_AMP,
  type ExtendedGhostStepOutput,
} from './ghostPresentation';

test('computeWardrobeStalkAnchor places ghost cleanly outside every floor wardrobe facing the slatted doors', () => {
  for (let floorNum = 1; floorNum <= 7; floorNum++) {
    const floor = compileFloorLayout(floorNum);
    for (const w of floor.wardrobes) {
      for (const t of [0, 1.1, 2.7, 4.3]) {
        const pose = computeWardrobeStalkAnchor(w, t, false);
        const dx = pose.x - w.x;
        const dz = pose.z - w.z;

        // Forward projection along wardrobe front normal must keep ghost outside front doors (0.34m)
        const forwardProj = dx * pose.frontX + dz * pose.frontZ;
        assert.ok(
          forwardProj >= WARDROBE_STALK_BASE_DIST - WARDROBE_STALK_DEPTH_AMP - 1e-4 &&
            forwardProj <= WARDROBE_STALK_BASE_DIST + WARDROBE_STALK_DEPTH_AMP + 1e-4,
          `Wardrobe ${w.id} forward distance out of safe band: ${forwardProj}`
        );
        assert.ok(forwardProj > 0.72, `Wardrobe ${w.id} ghost must not clip into doors (got ${forwardProj})`);

        // Lateral sway stays bounded within the double-door louver width
        const rightX = Math.cos(w.rotY);
        const rightZ = -Math.sin(w.rotY);
        const lateralProj = dx * rightX + dz * rightZ;
        assert.ok(
          Math.abs(lateralProj) <= WARDROBE_STALK_LATERAL_AMP + 1e-4,
          `Wardrobe ${w.id} lateral peek out of range: ${lateralProj}`
        );

        // Ghost facing vector (+Z rotated by yaw) points straight back at the wardrobe center
        const faceX = Math.sin(pose.yaw);
        const faceZ = Math.cos(pose.yaw);
        const toWardrobeLen = Math.hypot(w.x - pose.x, w.z - pose.z);
        const dot = (faceX * (w.x - pose.x) + faceZ * (w.z - pose.z)) / toWardrobeLen;
        assert.ok(dot > 0.999, `Wardrobe ${w.id} ghost should face louvers directly, got dot=${dot}`);

        // Rim light stays strictly outside the wardrobe doors (> 0.5m from center)
        const lightFwd = (pose.lightX - w.x) * pose.frontX + (pose.lightZ - w.z) * pose.frontZ;
        assert.ok(lightFwd >= 0.55, `Wardrobe ${w.id} stalk rim light leaked inside cabinet: ${lightFwd}`);
      }
    }
  }

  // Lateral peering visibly sweeps across left & right over time
  const sampleWardrobe = { x: 2, z: -4, rotY: Math.PI / 2 };
  const pLeft = computeWardrobeStalkAnchor(sampleWardrobe, Math.PI / (2 * 1.15), false);
  const pRight = computeWardrobeStalkAnchor(sampleWardrobe, (3 * Math.PI) / (2 * 1.15), false);
  assert.ok(pLeft.lateralPhase > 0.45 && pRight.lateralPhase < -0.45);
});

test('computeGhostPoseAnimation escalates forward torso lean & glide cadence in pursuing mode and peeks in wardrobe_stalk', () => {
  const base = computeGhostPoseAnimation({
    elapsed: 1.0,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0.3,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'flicker_approach',
  });
  const pursuing = computeGhostPoseAnimation({
    elapsed: 1.0,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0.3,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'pursuing',
  });

  // Stronger forward lean, reaching forward arms (< 0), elevated cloth/hair shiver
  assert.ok(pursuing.bodyRotX > base.bodyRotX + 0.14);
  assert.ok(pursuing.leftArmRotX < 0 && pursuing.rightArmRotX < 0);
  assert.ok(pursuing.shiver > base.shiver);

  // Higher stride cadence: sample vertical bob variation across short 0.18s window
  const baseB = computeGhostPoseAnimation({
    elapsed: 1.18,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0.3,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'flicker_approach',
  });
  const pursuingB = computeGhostPoseAnimation({
    elapsed: 1.18,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0.3,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'pursuing',
  });
  assert.ok(
    Math.abs(pursuingB.bodyRotZ - pursuing.bodyRotZ) > Math.abs(baseB.bodyRotZ - base.bodyRotZ) * 2
  );

  // Wardrobe stalk stoops slightly & scans head left/right across the louvers
  const stalkA = computeGhostPoseAnimation({
    elapsed: 1.2,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'wardrobe_stalk',
  });
  const stalkB = computeGhostPoseAnimation({
    elapsed: 4.0,
    peekAmount: 1,
    leanSign: 1,
    gazeIntensity: 0,
    beamHitIntensity: 0,
    beamSnapPulse: 0,
    mode: 'wardrobe_stalk',
  });
  assert.ok(stalkA.bodyRotX > base.bodyRotX);
  assert.ok(stalkA.headRotY * stalkB.headRotY < 0, 'wardrobe_stalk head should scan across both sides');
});

test('computePursuitRedPulse intensifies crimson pressure as the ghost closes in', () => {
  const far = computePursuitRedPulse(2.0, 9.5, false);
  const close = computePursuitRedPulse(2.0, 2.0, false);
  assert.ok(close.lampRedMix > far.lampRedMix);
  assert.ok(close.ghostLightIntensity > far.ghostLightIntensity);
  assert.ok(close.postDreadBoost > far.postDreadBoost);
  assert.ok(close.lampRedMix <= 0.76 && close.ghostLightRedMix <= 1);
});

test('computeWardrobeStalkCameraRig tightens view restraint & adds held-breath sway when stalked', () => {
  const idle = computeWardrobeStalkCameraRig(1.5, 0, false);
  const stalked = computeWardrobeStalkCameraRig(0.6, 1, false);
  const stalkedReduced = computeWardrobeStalkCameraRig(0.6, 1, true);

  assert.equal(idle.eyeYOffset, 0);
  assert.equal(idle.fovOffset, 0);
  assert.ok(stalked.maxYawDelta < idle.maxYawDelta);
  assert.ok(stalked.maxPitch < idle.maxPitch);
  assert.ok(stalked.minPitch > idle.minPitch);
  assert.ok(Math.abs(stalked.eyeYOffset) > 0.002);
  assert.ok(stalked.fovOffset < -1.5);
  assert.equal(stalkedReduced.eyeYOffset, 0);
  assert.equal(stalkedReduced.rollOffset, 0);
  assert.ok(stalkedReduced.fovOffset < -1.5);
});

test('hit shake fires crisply on caught/wardrobe_breach and decays cleanly to rest', () => {
  let state = triggerHitShake(createHitShakeState(), 'wardrobe_breach');
  const first = stepHitShake(state, 0.016, 10.0, false);
  state = first.state;
  assert.equal(first.sample.active, true);
  assert.ok(Math.abs(first.sample.yaw) + Math.abs(first.sample.pitch) + Math.abs(first.sample.roll) > 0.04);
  assert.ok(first.sample.fovKick > 2.5);
  assert.ok(first.sample.doorBurstOpen > 0.7);

  // Advances to completion within ~0.5s
  const end = stepHitShake(state, 0.5, 10.5, false);
  assert.equal(end.sample.active, false);
  assert.equal(end.sample.yaw, 0);
  assert.equal(end.sample.doorBurstOpen, 0);

  // Open-corridor caught impact does not force wardrobe doors open
  const caught = stepHitShake(triggerHitShake(createHitShakeState(), 'caught'), 0.016, 4.0, false);
  assert.equal(caught.sample.active, true);
  assert.equal(caught.sample.doorBurstOpen, 0);
  assert.ok(caught.sample.postSurge > 0.5);
});

test('normalizeGhostStepSignals safely handles both legacy and extended ghostEngine payloads', () => {
  const legacy = {
    state: createInitialGhostState(),
    gazeIntensity: 0,
    beamHitIntensity: 0,
    distanceToPlayer: 10,
    justManifested: false,
    justFlickerStepped: false,
    justLitSnap: false,
  };
  const normLegacy = normalizeGhostStepSignals(legacy);
  assert.equal(normLegacy.mode, 'hidden');
  assert.equal(normLegacy.justCaughtPlayer, false);
  assert.equal(normLegacy.justBreachedWardrobe, false);

  const extended: ExtendedGhostStepOutput = {
    ...legacy,
    state: {
      ...legacy.state,
      mode: 'wardrobe_stalk',
      stalkWardrobeId: 'wardrobe-1f-duty',
    },
    justBreachedWardrobe: true,
    justCaughtPlayer: false,
  };
  const normExt = normalizeGhostStepSignals(extended);
  assert.equal(normExt.mode, 'wardrobe_stalk');
  assert.equal(normExt.justBreachedWardrobe, true);
  assert.equal(normExt.stalkWardrobeId, 'wardrobe-1f-duty');

  // Arrival blend transitions smoothly from approach to exact outside-louver anchor
  const floor1 = compileFloorLayout(1);
  const corridorLocker = floor1.wardrobes.find((w) => w.id === 'wardrobe-1f-corridor');
  assert.ok(corridorLocker, 'expected corridor locker wardrobe on 1F');
  assert.equal(
    computeWardrobeStalkArrivalBlend(corridorLocker.interactX + 3.0, corridorLocker.interactZ, corridorLocker, 0),
    0
  );
  const midBlend = computeWardrobeStalkArrivalBlend(
    corridorLocker.interactX + 0.75,
    corridorLocker.interactZ,
    corridorLocker,
    0
  );
  assert.ok(midBlend > 0.3 && midBlend < 0.7);
  assert.equal(
    computeWardrobeStalkArrivalBlend(corridorLocker.interactX + 2.0, corridorLocker.interactZ, corridorLocker, 0.2),
    1
  );

  // Coordinate fallback resolves target wardrobe from ghostState.stalkWardrobe
  const matched = findStalkTargetWardrobe(floor1.wardrobes, null, {
    interactX: corridorLocker.interactX,
    interactZ: corridorLocker.interactZ,
    insideX: corridorLocker.insideX,
    insideZ: corridorLocker.insideZ,
  });
  assert.equal(matched?.id, corridorLocker.id);
});
