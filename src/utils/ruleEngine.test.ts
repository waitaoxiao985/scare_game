import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFloorScenario,
  createRuleTaboo,
  evaluateDoorKnock,
  evaluateEnding,
  evaluateMeterJudgment,
  findNearestResidentDoor,
  OPERA_LOOK_DOWN_PITCH_RAD,
  stepRuleTaboo,
} from './ruleEngine';
import {
  EMPTY_ARCHIVE_STATE,
  recordRunCompletionInArchive,
  unlockAnomalyInArchive,
  unlockNoteInArchive,
} from './archiveStore';
import { STORY_NOTES } from '../data/storyClues';
import { ALL_COLLIDERS, FLOOR_SLABS, PLAYER_RADIUS } from './floorLayout';

test('buildFloorScenario keeps 1F clean and injects authentic anomalies on 2F..7F', () => {
  const f1 = buildFloorScenario(1);
  assert.equal(Object.values(f1.meters).every((m) => !m.isAnomalous), true);

  const f2 = buildFloorScenario(2);
  assert.equal(f2.meters['meter-main'].mode, 'fast_spark');
  assert.equal(f2.meters['meter-main'].anomalyId, 7);

  const f3 = buildFloorScenario(3);
  assert.equal(f3.meters['meter-east'].mode, 'blackout_red');
  assert.equal(f3.blackoutTargetUnit, '03');

  const f5 = buildFloorScenario(5);
  assert.equal(f5.hasForgedNotice, true);
  assert.ok(f5.forgedNoticeText && f5.forgedNoticeText.includes('黑章'));
});

test('evaluateMeterJudgment enforces Rule 1 (sign normal) and Rule 2 (flag anomaly)', () => {
  const f2 = buildFloorScenario(2);
  const normalBox = f2.meters['meter-west'];
  const sparkBox = f2.meters['meter-main'];

  const okSign = evaluateMeterJudgment(normalBox, 'sign');
  assert.equal(okSign.correct, true);
  assert.equal(okSign.completed, true);

  const falseFlag = evaluateMeterJudgment(normalBox, 'flag');
  assert.equal(falseFlag.correct, false);
  assert.equal(falseFlag.completed, false);
  assert.ok(falseFlag.stressDelta > 0);

  const badSign = evaluateMeterJudgment(sparkBox, 'sign');
  assert.equal(badSign.correct, false);
  assert.equal(badSign.severity, 'violation');
  assert.equal(badSign.anomalyIdToUnlock, 7);
  assert.ok(badSign.stressDelta >= 0.4);

  const goodFlag = evaluateMeterJudgment(sparkBox, 'flag');
  assert.equal(goodFlag.correct, true);
  assert.equal(goodFlag.completed, true);
  assert.equal(goodFlag.anomalyIdToUnlock, 7);
});

test('evaluateDoorKnock verifies Rule 5 blackout unit and triggers 404 door slam', () => {
  const verified = evaluateDoorKnock('03', 3, '03', false);
  assert.equal(verified.kind, 'cough_verified');
  assert.equal(verified.verifiedBlackout, true);
  assert.equal(verified.anomalyIdToUnlock, 12);
  assert.ok(verified.stressDelta < 0);

  const door404 = evaluateDoorKnock('404', 4, null, false);
  assert.equal(door404.kind, 'slam_404');
  assert.equal(door404.anomalyIdToUnlock, 4);
  assert.ok(door404.stressDelta > 0.25);

  const near404 = findNearestResidentDoor(0, -18.1);
  assert.ok(near404);
  assert.equal(near404.anchor.unitSuffix, '404');
});

test('stepRuleTaboo enforces Rule 3 red-light freeze then stomp purge', () => {
  let taboo = createRuleTaboo('red_light_freeze');

  // Violating after grace period spikes stress (step past 1.7s grace period)
  let step = stepRuleTaboo(taboo, {
    dtSec: 0.5,
    flashlightOn: true,
    isStationary: false,
    cameraPitchRad: 0,
    justStomped: false,
  });
  for (let i = 0; i < 4; i++) {
    step = stepRuleTaboo(step.taboo, {
      dtSec: 0.5,
      flashlightOn: true,
      isStationary: false,
      cameraPitchRad: 0,
      justStomped: false,
    });
  }
  taboo = step.taboo;
  assert.equal(taboo.isViolating, true);
  assert.ok(step.stressDelta > 0);

  // Turning off flashlight and holding still advances to await_stomp
  for (let i = 0; i < 10; i++) {
    step = stepRuleTaboo(taboo, {
      dtSec: 0.5,
      flashlightOn: false,
      isStationary: true,
      cameraPitchRad: 0,
      justStomped: false,
    });
    taboo = step.taboo;
  }
  assert.equal(taboo.phase, 'await_stomp');

  // Pressing Space stomp resolves and unlocks anomaly #10
  step = stepRuleTaboo(taboo, {
    dtSec: 0.1,
    flashlightOn: false,
    isStationary: true,
    cameraPitchRad: 0,
    justStomped: true,
  });
  assert.equal(step.justResolved, true);
  assert.equal(step.taboo.phase, 'resolved');
  assert.equal(step.anomalyIdToUnlock, 10);
});

test('stepRuleTaboo enforces Rule 4 opera look-down pitch threshold', () => {
  let taboo = createRuleTaboo('opera_look_down');

  // Looking down clears the taboo and unlocks anomaly #11
  let last = stepRuleTaboo(taboo, {
    dtSec: 0.2,
    flashlightOn: true,
    isStationary: false,
    cameraPitchRad: OPERA_LOOK_DOWN_PITCH_RAD - 0.1,
    justStomped: false,
  });
  taboo = last.taboo;
  for (let i = 0; i < 12 && taboo.phase !== 'resolved'; i++) {
    last = stepRuleTaboo(taboo, {
      dtSec: 0.4,
      flashlightOn: true,
      isStationary: false,
      cameraPitchRad: -0.42,
      justStomped: false,
    });
    taboo = last.taboo;
  }
  assert.equal(last.justResolved, true);
  assert.equal(last.anomalyIdToUnlock, 11);
});

test('evaluateEnding and archiveStore unlock true ending when enough clues or anomalies are gathered', () => {
  assert.equal(evaluateEnding(1, 1), 'normal');
  assert.equal(evaluateEnding(2, 3), 'true');
  assert.equal(evaluateEnding(4, 0), 'true');

  let archive = EMPTY_ARCHIVE_STATE;
  const u1 = unlockAnomalyInArchive(archive, 7);
  assert.equal(u1.isNew, true);
  archive = u1.next;
  assert.equal(unlockAnomalyInArchive(archive, 7).isNew, false);

  const n1 = unlockNoteInArchive(archive, 'note-1f');
  assert.equal(n1.isNew, true);
  archive = recordRunCompletionInArchive(n1.next, 'true', 7);
  assert.equal(archive.runs, 1);
  assert.equal(archive.maxFloorReached, 7);
  assert.deepEqual(archive.endingsUnlocked, ['true']);
});

test('all 6 Lao Zhou story notes sit cleanly on walkable slabs outside wall/obstacle colliders', () => {
  assert.equal(STORY_NOTES.length, 6);
  for (const note of STORY_NOTES) {
    const onSlab = FLOOR_SLABS.some(
      (s) =>
        note.x >= s.centerX - s.width / 2 + PLAYER_RADIUS &&
        note.x <= s.centerX + s.width / 2 - PLAYER_RADIUS &&
        note.z >= s.centerZ - s.depth / 2 + PLAYER_RADIUS &&
        note.z <= s.centerZ + s.depth / 2 - PLAYER_RADIUS
    );
    assert.equal(onSlab, true, `Story note ${note.id} must lie inside a walkable slab`);

    const blocked = ALL_COLLIDERS.some(
      (c) =>
        note.x >= c.minX - 0.1 &&
        note.x <= c.maxX + 0.1 &&
        note.z >= c.minZ - 0.1 &&
        note.z <= c.maxZ + 0.1
    );
    assert.equal(blocked, false, `Story note ${note.id} must not overlap a collider`);
  }
});

test('evaluateDoorInteract, canAscendFloor, and buildFloorScenario work seamlessly with compiled floor layouts', async () => {
  const { compileFloorLayout } = await import('./buildingLayouts');
  const { evaluateDoorInteract, canAscendFloor } = await import('./ruleEngine');

  const f6 = compileFloorLayout(6);
  const f6Scenario = buildFloorScenario(6, 0, f6.meters);
  assert.equal(f6Scenario.meters['meter-6f-601'].mode, 'blackout_red');
  assert.equal(f6Scenario.meters['meter-6f-603'].mode, 'fast_spark');
  assert.equal(f6Scenario.meters['meter-6f-404'].mode, 'reverse_ash');

  const door404 = f6.doors.find((d) => d.isDoor404)!;
  assert.equal(evaluateDoorInteract(door404, false, false, false).action, 'locked');
  assert.equal(evaluateDoorInteract(door404, false, false, true).action, 'unlock_and_open');
  assert.equal(evaluateDoorInteract(door404, true, true, true).action, 'close');

  assert.equal(canAscendFloor(3, 4, true, true).allowed, false);
  assert.equal(canAscendFloor(4, 4, true, false).allowed, false);
  assert.equal(canAscendFloor(4, 4, true, true).allowed, true);
  assert.equal(canAscendFloor(4, 4, false, false).allowed, true);
});

