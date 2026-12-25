import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ENTERING_ROOM_LAMP_ON_RATIO,
  TAPE_CATALOG,
  TAPE_DESK_ANIMATION_MS,
  TAPE_PROLOGUE_FLOOR,
  advanceTapeDeskAnimation,
  clampTapeFloor,
  createTapeDeskState,
  formatTapeCode,
  getTapeMeta,
  handleTapeDeskClick,
  isTapeDeskTargetAccepted,
  triggerPrimaryTapeDeskAction,
} from './tapeDeskEngine';

function getSlot(state: ReturnType<typeof createTapeDeskState>, floor: number) {
  const found = state.slots.find((s) => s.floor === floor);
  assert.ok(found, `Missing slot for floor ${floor}`);
  return found;
}

test('TAPE_CATALOG 覆盖 00 序章与 1F–7F 且标签编号顺序一致', () => {
  assert.equal(TAPE_CATALOG.length, 8);
  assert.equal(TAPE_PROLOGUE_FLOOR, 0);

  const tape0 = TAPE_CATALOG[0];
  assert.equal(tape0.floor, 0);
  assert.equal(tape0.code, '00 · 序章');
  assert.equal(tape0.labelTitle, '老周 11.24 失联实录');
  assert.equal(tape0.archiveStamp, '1999-11-24 00:05');
  assert.equal(tape0.accentHex, '#c84b42');

  for (let floor = 1; floor <= 7; floor++) {
    const meta = TAPE_CATALOG[floor];
    assert.equal(meta.floor, floor);
    assert.equal(meta.code, `0${floor} · ${floor}F`);
    assert.ok(meta.labelTitle.length > 0);
  }

  assert.equal(clampTapeFloor(-2), 0);
  assert.equal(clampTapeFloor(0), 0);
  assert.equal(clampTapeFloor(9), 7);
  assert.equal(clampTapeFloor(Number.NaN), 1);
  assert.equal(formatTapeCode(0), 'TAPE-00');
  assert.equal(formatTapeCode(4), 'TAPE-04');
  assert.equal(getTapeMeta(0).code, '00 · 序章');
  assert.equal(getTapeMeta(1).code, '01 · 1F');
});

test('start 模式：走进暗室落座开灯(entering_room) → 选带插 VCR → 推镜进 CRT → done', () => {
  let state = createTapeDeskState({
    mode: 'start',
    activeFloor: 1,
    clearedFloors: [],
  });

  // Starts with darkroom walk-in + sit + lamp click intro
  assert.equal(state.step, 'entering_room');
  assert.equal(state.lampOn, false);
  assert.equal(state.isAnimating, true);
  assert.equal(state.expectedTarget, null);
  assert.equal(state.vcrFloor, null);
  assert.equal(state.vcrLed, 'standby');
  assert.equal(state.crtMode, 'static_standby');

  // Cannot pick tapes before sitting down & switching on desk lamp
  assert.equal(handleTapeDeskClick(state, { kind: 'tape', floor: 1 }).accepted, false);

  // Room entry completes -> desk lamp turns ON & enters pick_target
  const seated = advanceTapeDeskAnimation(state);
  assert.equal(seated.accepted, true);
  state = seated.state;
  assert.equal(state.step, 'pick_target');
  assert.equal(state.lampOn, true);
  assert.equal(state.totalSteps, 1);
  assert.deepEqual(state.expectedTarget, { kind: 'tape', floor: 1 });
  assert.equal(getSlot(state, 1).status, 'ready_target');
  assert.equal(getSlot(state, 1).highlighted, true);
  assert.equal(getSlot(state, 2).status, 'shelved_upcoming');

  // Clicking wrong tape or VCR slot is rejected with feedback hint
  const wrongTape = handleTapeDeskClick(state, { kind: 'tape', floor: 2 });
  assert.equal(wrongTape.accepted, false);
  assert.ok(wrongTape.state.feedbackHint?.includes('1F'));

  const wrongVcr = handleTapeDeskClick(state, { kind: 'vcr_slot' });
  assert.equal(wrongVcr.accepted, false);

  // Clicking 1F tape starts insert animation + vcr_insert SFX cue
  const inserted = handleTapeDeskClick(state, { kind: 'tape', floor: 1 });
  assert.equal(inserted.accepted, true);
  assert.equal(inserted.sfxCue, 'vcr_insert');
  state = inserted.state;
  assert.equal(state.step, 'animating_insert');
  assert.equal(state.isAnimating, true);
  assert.equal(state.inHandFloor, 1);
  assert.equal(getSlot(state, 1).status, 'inserting');

  // Clicks during animation are ignored
  const duringAnim = handleTapeDeskClick(state, { kind: 'tape', floor: 1 });
  assert.equal(duringAnim.accepted, false);

  // Insert finishes -> zoom_into_tv with VCR playing & CRT zoom_enter
  const zoom = advanceTapeDeskAnimation(state);
  assert.equal(zoom.accepted, true);
  assert.equal(zoom.readyFloor, null);
  state = zoom.state;
  assert.equal(state.step, 'zoom_into_tv');
  assert.equal(state.vcrFloor, 1);
  assert.equal(state.vcrLed, 'playing');
  assert.equal(state.crtMode, 'zoom_enter');
  assert.equal(getSlot(state, 1).status, 'in_vcr_playing');

  // Zoom finishes -> done with readyFloor = 1
  const done = advanceTapeDeskAnimation(state);
  assert.equal(done.accepted, true);
  assert.equal(done.readyFloor, 1);
  assert.equal(done.state.step, 'done');
});

test('方案 A：首次亮灯落座(activeFloor: 0)推荐 00 · 序章且同时允许直点 01 · 1F 零摩擦跳教程', () => {
  const freshSeated = createTapeDeskState({
    mode: 'start',
    activeFloor: 0,
    clearedFloors: [],
    skipRoomIntro: true,
  });

  assert.equal(freshSeated.step, 'pick_target');
  assert.equal(freshSeated.lampOn, true);
  assert.equal(freshSeated.targetFloor, 0);
  assert.deepEqual(freshSeated.expectedTarget, { kind: 'tape', floor: 0 });
  assert.deepEqual(freshSeated.alternateTargets, [{ kind: 'tape', floor: 1 }]);
  assert.ok(freshSeated.promptText.includes('00 · 老周 11.24 失联实录（新手教程）'));

  // 00 is highlighted + selectable; 01 is directly selectable too; 02 is still locked
  assert.equal(getSlot(freshSeated, 0).highlighted, true);
  assert.equal(getSlot(freshSeated, 0).selectable, true);
  assert.equal(getSlot(freshSeated, 1).highlighted, false);
  assert.equal(getSlot(freshSeated, 1).selectable, true);
  assert.equal(getSlot(freshSeated, 2).selectable, false);
  assert.equal(isTapeDeskTargetAccepted(freshSeated, { kind: 'tape', floor: 0 }), true);
  assert.equal(isTapeDeskTargetAccepted(freshSeated, { kind: 'tape', floor: 1 }), true);
  assert.equal(isTapeDeskTargetAccepted(freshSeated, { kind: 'tape', floor: 2 }), false);

  // Branch A: Pick 00 · 序章 -> VCR insert -> zoom -> readyFloor = 0
  let branch0 = handleTapeDeskClick(freshSeated, { kind: 'tape', floor: 0 });
  assert.equal(branch0.accepted, true);
  assert.equal(branch0.sfxCue, 'vcr_insert');
  assert.equal(branch0.state.inHandFloor, 0);
  branch0 = advanceTapeDeskAnimation(branch0.state);
  assert.equal(branch0.state.step, 'zoom_into_tv');
  assert.equal(branch0.state.vcrFloor, 0);
  branch0 = advanceTapeDeskAnimation(branch0.state);
  assert.equal(branch0.state.step, 'done');
  assert.equal(branch0.readyFloor, 0);

  // Branch B: Directly click 01 · 1F to skip tutorial -> VCR insert 1F -> zoom -> readyFloor = 1
  let branch1 = handleTapeDeskClick(freshSeated, { kind: 'tape', floor: 1 });
  assert.equal(branch1.accepted, true);
  assert.equal(branch1.sfxCue, 'vcr_insert');
  assert.equal(branch1.state.targetFloor, 1);
  assert.equal(branch1.state.inHandFloor, 1);
  branch1 = advanceTapeDeskAnimation(branch1.state);
  assert.equal(branch1.state.step, 'zoom_into_tv');
  assert.equal(branch1.state.vcrFloor, 1);
  branch1 = advanceTapeDeskAnimation(branch1.state);
  assert.equal(branch1.state.step, 'done');
  assert.equal(branch1.readyFloor, 1);
});

test('方案 A：6F 序章完成后 floor_advance(0 -> 1) 拔出 00 · 序章 → 封存进托盘 → 拿起 01 · 1F', () => {
  let state = createTapeDeskState({
    mode: 'floor_advance',
    previousFloor: 0,
    activeFloor: 1,
    clearedFloors: [0],
    skipRoomIntro: true,
  });

  assert.equal(state.step, 'eject_old');
  assert.equal(state.lampOn, true);
  assert.equal(state.oldFloor, 0);
  assert.equal(state.vcrFloor, 0);
  assert.equal(state.targetFloor, 1);
  assert.deepEqual(state.archivedClearedFloors, []);
  assert.equal(getSlot(state, 0).status, 'in_vcr_played');
  assert.equal(getSlot(state, 0).sealed, false);
  assert.ok(state.promptText.includes('00 · 序章'));

  // Step 1: Eject 00 · 序章
  const ejected = handleTapeDeskClick(state, { kind: 'vcr_slot' });
  assert.equal(ejected.accepted, true);
  assert.equal(ejected.sfxCue, 'vcr_eject');
  state = advanceTapeDeskAnimation(ejected.state).state;
  assert.equal(state.step, 'store_old');
  assert.equal(state.inHandFloor, 0);

  // Step 2: Seal 00 · 序章 onto cleared tray
  const stored = handleTapeDeskClick(state, { kind: 'cleared_tray' });
  assert.equal(stored.accepted, true);
  assert.equal(stored.sfxCue, 'vcr_wrap_case');
  state = advanceTapeDeskAnimation(stored.state).state;
  assert.equal(state.step, 'pick_target');
  assert.deepEqual(state.archivedClearedFloors, [0]);
  assert.equal(getSlot(state, 0).status, 'stored_cleared');
  assert.equal(getSlot(state, 0).sealed, true);
  assert.equal(getSlot(state, 1).highlighted, true);

  // Step 3: Insert 01 · 1F -> readyFloor = 1
  const inserted = handleTapeDeskClick(state, { kind: 'tape', floor: 1 });
  assert.equal(inserted.accepted, true);
  state = advanceTapeDeskAnimation(inserted.state).state;
  const done = advanceTapeDeskAnimation(state);
  assert.equal(done.readyFloor, 1);
  assert.equal(done.state.step, 'done');
});

test('death_retry 模式：直接亮灯落座 → 红灯卡带拔出 → 倒带包入牛皮纸盒 → 再次拿起插入重来', () => {
  let state = createTapeDeskState({
    mode: 'death_retry',
    activeFloor: 3,
    clearedFloors: [1, 2],
    deathLabel: '未关手电直视红灯',
  });

  // Directly seated with lamp ON (no walk-in delay)
  assert.equal(state.step, 'eject_old');
  assert.equal(state.lampOn, true);
  assert.equal(state.stepIndex, 1);
  assert.equal(state.totalSteps, 3);
  assert.equal(state.vcrFloor, 3);
  assert.equal(state.vcrLed, 'fault_blink');
  assert.equal(state.crtMode, 'fault_jam');
  assert.equal(state.deathLabel, '未关手电直视红灯');
  assert.equal(getSlot(state, 1).status, 'stored_cleared');
  assert.equal(getSlot(state, 2).status, 'stored_cleared');
  assert.equal(getSlot(state, 3).status, 'in_vcr_fault');
  assert.equal(getSlot(state, 3).sleeveEmpty, true);
  assert.deepEqual(state.expectedTarget, { kind: 'vcr_slot' });

  // Step 1: Cannot click kraft sleeve before ejecting
  assert.equal(
    handleTapeDeskClick(state, { kind: 'kraft_sleeve', floor: 3 }).accepted,
    false
  );

  const step1 = handleTapeDeskClick(state, { kind: 'vcr_slot' });
  assert.equal(step1.accepted, true);
  assert.equal(step1.sfxCue, 'vcr_eject');
  state = step1.state;
  assert.equal(state.step, 'animating_eject');

  state = advanceTapeDeskAnimation(state).state;
  assert.equal(state.step, 'rewrap_failed');
  assert.equal(state.stepIndex, 2);
  assert.equal(state.inHandFloor, 3);
  assert.equal(getSlot(state, 3).status, 'ejected_in_hand');
  assert.equal(getSlot(state, 3).highlighted, true);
  assert.deepEqual(state.expectedTarget, { kind: 'kraft_sleeve', floor: 3 });

  // Step 2: Rewind & wrap back into 3F kraft sleeve
  assert.equal(
    handleTapeDeskClick(state, { kind: 'kraft_sleeve', floor: 4 }).accepted,
    false
  );
  const step2 = handleTapeDeskClick(state, { kind: 'kraft_sleeve', floor: 3 });
  assert.equal(step2.accepted, true);
  assert.equal(step2.sfxCue, 'vcr_rewind_and_wrap');
  state = step2.state;
  assert.equal(state.step, 'animating_rewrap');
  assert.equal(state.vcrLed, 'rewinding');
  assert.equal(state.crtMode, 'rewind');

  state = advanceTapeDeskAnimation(state).state;
  assert.equal(state.step, 'pick_target');
  assert.equal(state.stepIndex, 3);
  assert.equal(state.inHandFloor, null);
  assert.equal(state.vcrLed, 'standby');
  assert.equal(getSlot(state, 3).status, 'ready_target');
  assert.equal(getSlot(state, 3).sleeveEmpty, false);
  assert.equal(getSlot(state, 3).highlighted, true);

  // Step 3: Re-insert 3F tape and enter floor 3 again
  const step3 = handleTapeDeskClick(state, { kind: 'tape', floor: 3 });
  assert.equal(step3.accepted, true);
  assert.equal(step3.sfxCue, 'vcr_insert');
  state = step3.state;

  state = advanceTapeDeskAnimation(state).state;
  assert.equal(state.step, 'zoom_into_tv');
  const finished = advanceTapeDeskAnimation(state);
  assert.equal(finished.readyFloor, 3);
  assert.equal(finished.state.step, 'done');
});

test('floor_advance 模式：直接亮灯落座 → 拔出旧带(1F) → 放下到已通关托盘封存 → 拿起下一层(2F)插入进入', () => {
  let state = createTapeDeskState({
    mode: 'floor_advance',
    activeFloor: 2,
    clearedFloors: [1],
  });

  // Directly seated with lamp ON
  assert.equal(state.step, 'eject_old');
  assert.equal(state.lampOn, true);
  assert.equal(state.oldFloor, 1);
  assert.equal(state.targetFloor, 2);
  assert.equal(state.vcrFloor, 1);
  // 1F is still in VCR until placed onto the cleared tray
  assert.deepEqual(state.archivedClearedFloors, []);
  assert.equal(getSlot(state, 1).status, 'in_vcr_played');
  assert.equal(getSlot(state, 1).sealed, false);

  // Step 1: Eject 1F
  const ejectRes = triggerPrimaryTapeDeskAction(state);
  assert.equal(ejectRes.accepted, true);
  assert.equal(ejectRes.sfxCue, 'vcr_eject');
  state = advanceTapeDeskAnimation(ejectRes.state).state;
  assert.equal(state.step, 'store_old');
  assert.equal(state.stepIndex, 2);
  assert.deepEqual(state.expectedTarget, { kind: 'cleared_tray' });

  // Step 2: Store 1F on cleared tray
  assert.equal(handleTapeDeskClick(state, { kind: 'tape', floor: 2 }).accepted, false);
  const storeRes = handleTapeDeskClick(state, { kind: 'cleared_tray' });
  assert.equal(storeRes.accepted, true);
  assert.equal(storeRes.sfxCue, 'vcr_wrap_case');
  state = advanceTapeDeskAnimation(storeRes.state).state;

  assert.equal(state.step, 'pick_target');
  assert.equal(state.stepIndex, 3);
  assert.deepEqual(state.archivedClearedFloors, [1]);
  assert.equal(getSlot(state, 1).status, 'stored_cleared');
  assert.equal(getSlot(state, 1).sealed, true);
  assert.equal(getSlot(state, 2).status, 'ready_target');
  assert.equal(getSlot(state, 2).highlighted, true);

  // Step 3: Pick 2F tape and enter 2F
  const insertRes = handleTapeDeskClick(state, { kind: 'tape', floor: 2 });
  assert.equal(insertRes.accepted, true);
  assert.equal(insertRes.sfxCue, 'vcr_insert');
  state = advanceTapeDeskAnimation(insertRes.state).state;
  assert.equal(state.step, 'zoom_into_tv');
  const finished = advanceTapeDeskAnimation(state);
  assert.equal(finished.readyFloor, 2);
  assert.equal(finished.state.step, 'done');
});

test('动画时长表、开灯节点与 skipRoomIntro 边界安全合法', () => {
  assert.equal(TAPE_DESK_ANIMATION_MS.entering_room, 2400);
  assert.ok(ENTERING_ROOM_LAMP_ON_RATIO > 0.8 && ENTERING_ROOM_LAMP_ON_RATIO < 0.95);
  for (const [k, ms] of Object.entries(TAPE_DESK_ANIMATION_MS)) {
    const maxMs = k === 'entering_room' ? 3200 : 2000;
    assert.ok(ms >= 500 && ms <= maxMs, `${k} out of bounds: ${ms}`);
  }
  const idle = createTapeDeskState({
    mode: 'start',
    activeFloor: 4,
    clearedFloors: [1, 2, 3],
    skipRoomIntro: true,
  });
  assert.equal(idle.step, 'pick_target');
  assert.equal(idle.lampOn, true);
  const noop = advanceTapeDeskAnimation(idle);
  assert.equal(noop.accepted, false);
  assert.equal(noop.state, idle);
});
