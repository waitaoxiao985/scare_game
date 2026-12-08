import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFloorScenario,
  createRuleTaboo,
  evaluateDoorKnock,
  evaluateEnding,
  evaluateMeterJudgment,
  FAKE_DOOR_REACTION_POOL,
  findNearestResidentDoor,
  formatFakeDoorLockedMessage,
  isHiddenEndingSign,
  MASTER_METER_ID,
  OPERA_LOOK_DOWN_PITCH_RAD,
  stepRuleTaboo,
  TRUE_ENDING_REQUIRED_NOTES,
} from './ruleEngine';
import { formatShortInteractPrompt } from './hudObjective';
import {
  EMPTY_ARCHIVE_STATE,
  ENDING_KINDS,
  loadArchiveState,
  recordRunCompletionInArchive,
  saveArchiveState,
  unlockAnomalyInArchive,
  unlockNoteInArchive,
} from './archiveStore';
import { STORY_NOTES } from '../data/storyClues';
import { ALL_COLLIDERS, FLOOR_SLABS, PLAYER_RADIUS } from './floorLayout';
import { compileFloorLayout } from './buildingLayouts';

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
  // 签错异常表＝C 方案：当场判死，蜂鸣/红闪并入死亡演出
  assert.equal(badSign.lethal, true);
  assert.equal(badSign.stressDelta, 1);
  assert.ok(badSign.message.includes('认账'));


  const goodFlag = evaluateMeterJudgment(sparkBox, 'flag');
  assert.equal(goodFlag.correct, true);
  assert.equal(goodFlag.completed, true);
  assert.equal(goodFlag.anomalyIdToUnlock, 7);

  // 其他分支绝不带 lethal 标记
  assert.equal(okSign.lethal, undefined);
  assert.equal(falseFlag.lethal, undefined);
  assert.equal(goodFlag.lethal, undefined);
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

test('evaluateEnding only counts this run: flagged master meter + all 6 pages → true, else normal', () => {
  assert.equal(TRUE_ENDING_REQUIRED_NOTES, 6);
  // 没标记总表（理论上到不了楼梯间）
  assert.equal(evaluateEnding({ masterMeterFlagged: false, thisRunNoteCount: 6 }), 'normal');
  // 标记了总表但没带齐六页
  assert.equal(evaluateEnding({ masterMeterFlagged: true, thisRunNoteCount: 5 }), 'normal');
  assert.equal(evaluateEnding({ masterMeterFlagged: true, thisRunNoteCount: 0 }), 'normal');
  assert.equal(evaluateEnding({ masterMeterFlagged: true, thisRunNoteCount: 6 }), 'true');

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

test('hidden ending: signing the 7F master meter, and the archive keeps it across reloads', () => {
  // 真实 7F 楼层里只有这一块总表带 isMasterMeter，且它一定是倒转渗灰
  const floor7 = compileFloorLayout(7);
  const scenario = buildFloorScenario(7, 0, floor7.meters);
  const master = scenario.meters[MASTER_METER_ID];
  assert.ok(master, '7F 必须有全楼总表');
  assert.equal(master.isMasterMeter, true);
  assert.equal(master.mode, 'reverse_ash');
  assert.equal(master.isAnomalous, true);
  assert.ok(master.doorNote?.includes('陈默'), '总表箱门内侧写着玩家的名字');
  for (const [id, m] of Object.entries(scenario.meters)) {
    assert.equal(m.isMasterMeter, id === MASTER_METER_ID);
  }

  assert.equal(isHiddenEndingSign(master, 'sign'), true);
  assert.equal(isHiddenEndingSign(master, 'flag'), false);
  const plain = scenario.meters['meter-7f-tank'];
  assert.equal(isHiddenEndingSign(plain, 'sign'), false);

  // 存档：hidden 合法，且落盘后能读回；未知值被丢弃
  assert.deepEqual([...ENDING_KINDS], ['normal', 'true', 'hidden']);
  let archive = recordRunCompletionInArchive(EMPTY_ARCHIVE_STATE, 'hidden', 7);
  archive = recordRunCompletionInArchive(archive, 'true', 7);
  assert.deepEqual(archive.endingsUnlocked, ['hidden', 'true']);

  const store = new Map<string, string>();
  saveArchiveState(archive, {
    setItem: (k, v) => void store.set(k, v),
  });
  const reloaded = loadArchiveState({ getItem: (k) => store.get(k) ?? null });
  assert.deepEqual(reloaded.endingsUnlocked, ['hidden', 'true']);
  saveArchiveState({ ...archive, endingsUnlocked: ['hidden', 'bogus'] as never }, {
    setItem: (k, v) => void store.set(k, v),
  });
  const cleaned = loadArchiveState({ getItem: (k) => store.get(k) ?? null });
  assert.deepEqual(cleaned.endingsUnlocked, ['hidden']);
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

test('stepRuleTaboo exempts red-light/opera violations while isHiding and resolves opera_look_down inside wardrobe', () => {
  // Red-light freeze: hiding exempts flashlight/movement violation and advances cleanly to await_stomp
  let redTaboo = createRuleTaboo('red_light_freeze');
  for (let i = 0; i < 10 && redTaboo.phase !== 'await_stomp'; i++) {
    const step = stepRuleTaboo(redTaboo, {
      dtSec: 0.5,
      flashlightOn: true,
      isStationary: false,
      cameraPitchRad: 0,
      justStomped: false,
      isHiding: true,
    });
    assert.equal(step.taboo.isViolating, false);
    assert.equal(step.taboo.violationReason, null);
    assert.ok(step.stressDelta <= 0);
    redTaboo = step.taboo;
  }
  assert.equal(redTaboo.phase, 'await_stomp');

  // Opera look-down: hiding resolves directly even with level cameraPitchRad = 0
  let operaTaboo = createRuleTaboo('opera_look_down');
  let lastRes = stepRuleTaboo(operaTaboo, {
    dtSec: 0.5,
    flashlightOn: false,
    isStationary: true,
    cameraPitchRad: 0,
    justStomped: false,
    isHiding: true,
  });
  operaTaboo = lastRes.taboo;
  for (let i = 0; i < 10 && operaTaboo.phase !== 'resolved'; i++) {
    lastRes = stepRuleTaboo(operaTaboo, {
      dtSec: 0.5,
      flashlightOn: false,
      isStationary: true,
      cameraPitchRad: 0,
      justStomped: false,
      isHiding: true,
    });
    assert.equal(lastRes.taboo.isViolating, false);
    operaTaboo = lastRes.taboo;
  }
  assert.equal(lastRes.justResolved, true);
  assert.equal(lastRes.taboo.phase, 'resolved');
  assert.equal(lastRes.anomalyIdToUnlock, 11);
});

test('fake wooden doors disguise [E] prompt and cycle all 6 behind-door knock reactions safely', () => {
  // 1. HUD prompt before pressing [E] is 100% identical to a real closed enterable door
  const basePromptInput = {
    hidingWardrobe: false,
    nearbyNote: false,
    nearbyKey: false,
    nearbyBattery: false,
    nearbyBreakerUnpulled: false,
    nearbyMeter: false,
    nearbyWardrobe: false,
    nearbyStairDoor: false,
    isAtStairwell: false,
    ascendAllowed: false,
    floorNumber: 1,
    maxFloor: 7,
  } as const;
  const realClosed = formatShortInteractPrompt({ ...basePromptInput, nearbyDoorState: 'closed' });
  const fakeDisguised = formatShortInteractPrompt({
    ...basePromptInput,
    nearbyDoorState: 'fake_disguised',
  });
  assert.deepEqual(fakeDisguised, realClosed);

  const fakeLocked = formatShortInteractPrompt({
    ...basePromptInput,
    nearbyDoorState: 'fake_locked',
  });
  assert.equal(fakeLocked?.verb, '已反锁');
  assert.equal(fakeLocked?.note, '按 R 敲门');

  // 2. First try vs repeat try locked messages mention knocking with [R]
  assert.ok(formatFakeDoorLockedMessage('03', 1, false).includes('103'));
  assert.ok(formatFakeDoorLockedMessage('03', 1, false).includes('[R]'));
  assert.ok(formatFakeDoorLockedMessage('03', 1, true).includes('反锁'));

  // 3. 1F's 4 fake doors (103–106) produce 4 distinct eerie reactions on first knock
  const firstKinds = (['03', '04', '05', '06'] as const).map(
    (suffix) => evaluateDoorKnock(suffix, 1, null, false, { isFakeDoor: true, knockCount: 0 }).kind
  );
  assert.equal(new Set(firstKinds).size, 4);

  // 4. Knocking through 6 counts covers the entire 6-reaction pool with mild non-lethal tension
  const seen = new Set<string>();
  for (let i = 0; i < FAKE_DOOR_REACTION_POOL.length; i++) {
    const res = evaluateDoorKnock('03', 1, null, false, { isFakeDoor: true, knockCount: i });
    seen.add(res.kind);
    assert.ok((res.delayMs ?? 0) >= 300);
    assert.ok(res.stressDelta > 0 && res.stressDelta <= 0.2);
    assert.equal(res.verifiedBlackout, false);
  }
  assert.equal(seen.size, FAKE_DOOR_REACTION_POOL.length);

  // 5. Rule 5 blackout verification still takes priority over fake-door reactions
  const verified = evaluateDoorKnock('03', 3, '03', false, { isFakeDoor: true, knockCount: 0 });
  assert.equal(verified.kind, 'cough_verified');
  assert.equal(verified.verifiedBlackout, true);
});


