import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ENTERING_ROOM_LAMP_ON_RATIO,
  TAPE_CATALOG,
  TAPE_DESK_ANIMATION_MS,
  advanceTapeDeskAnimation,
  clampTapeFloor,
  createTapeDeskState,
  formatTapeCode,
  handleTapeDeskClick,
  triggerPrimaryTapeDeskAction,
} from './tapeDeskEngine';

test('TAPE_CATALOG 覆盖 1F–7F 且标签编号顺序一致', () => {
  assert.equal(TAPE_CATALOG.length, 7);
  TAPE_CATALOG.forEach((meta, idx) => {
    const floor = idx + 1;
    assert.equal(meta.floor, floor);
    assert.equal(meta.code, `0${floor} · ${floor}F`);
    assert.ok(meta.labelTitle.length > 0);
  });
  assert.equal(clampTapeFloor(0), 1);
  assert.equal(clampTapeFloor(9), 7);
  assert.equal(clampTapeFloor(Number.NaN), 1);
  assert.equal(formatTapeCode(4), 'TAPE-04');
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
  assert.equal(state.slots[0].status, 'ready_target');
  assert.equal(state.slots[0].highlighted, true);
  assert.equal(state.slots[1].status, 'shelved_upcoming');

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
  assert.equal(state.slots[0].status, 'inserting');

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
  assert.equal(state.slots[0].status, 'in_vcr_playing');

  // Zoom finishes -> done with readyFloor = 1
  const done = advanceTapeDeskAnimation(state);
  assert.equal(done.accepted, true);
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
  assert.equal(state.slots[0].status, 'stored_cleared');
  assert.equal(state.slots[1].status, 'stored_cleared');
  assert.equal(state.slots[2].status, 'in_vcr_fault');
  assert.equal(state.slots[2].sleeveEmpty, true);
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
  assert.equal(state.slots[2].status, 'ejected_in_hand');
  assert.equal(state.slots[2].highlighted, true);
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
  assert.equal(state.slots[2].status, 'ready_target');
  assert.equal(state.slots[2].sleeveEmpty, false);
  assert.equal(state.slots[2].highlighted, true);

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
  assert.equal(state.slots[0].status, 'in_vcr_played');
  assert.equal(state.slots[0].sealed, false);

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
  assert.equal(state.slots[0].status, 'stored_cleared');
  assert.equal(state.slots[0].sealed, true);
  assert.equal(state.slots[1].status, 'ready_target');
  assert.equal(state.slots[1].highlighted, true);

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
