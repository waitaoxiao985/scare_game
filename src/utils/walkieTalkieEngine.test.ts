import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseWalkieReply,
  computeWalkieLineDurationSec,
  computeWalkieTextLength,
  computeWalkieTypeSec,
  createInitialWalkieState,
  getActiveWalkieChoices,
  getWalkieView,
  isWalkieDefiant,
  queueWalkieBeat,
  resolveWalkieReplyKey,
  stepWalkie,
  WALKIE_CONFIG,
  WALKIE_SCRIPT,
  type WalkieBeatId,
  type WalkieState,
} from './walkieTalkieEngine';

/** 以 1/20s 步长推进，收集全部事件 */
function run(state: WalkieState, seconds: number, canAir = true) {
  let s = state;
  const events: Array<Record<string, unknown>> = [];
  const steps = Math.round(seconds * 20);
  for (let i = 0; i < steps; i++) {
    const res = stepWalkie(s, 0.05, { canAir });
    s = res.state;
    for (const evt of res.events) events.push({ ...evt, t: (i + 1) * 0.05 });
  }
  return { state: s, events };
}

/** 把一段通话完整播到底（中途不回应） */
function playOut(state: WalkieState) {
  let s = state;
  for (let i = 0; i < 400 && s.phase !== 'idle'; i++) {
    s = stepWalkie(s, 0.05, { canAir: true }).state;
  }
  return s;
}

test('台本完整：每段都有台词，选项按键唯一，字幕不超长', () => {
  for (const [id, beat] of Object.entries(WALKIE_SCRIPT)) {
    assert.equal(beat.id, id as WalkieBeatId);
    assert.ok(beat.lines.length >= 1, `${id} 至少一句台词`);
    for (const line of beat.lines) {
      assert.ok(line.trim().length > 0, `${id} 台词不为空`);
      assert.ok(
        computeWalkieTextLength(line) <= WALKIE_CONFIG.maxLineChars,
        `${id}「${line}」不超过 ${WALKIE_CONFIG.maxLineChars} 字`
      );
    }
    if (beat.defiantLines) {
      for (const line of beat.defiantLines) {
        assert.ok(
          computeWalkieTextLength(line) <= WALKIE_CONFIG.maxLineChars,
          `${id} 顶嘴版「${line}」不超长`
        );
      }
    }
    if (beat.choices) {
      const keys = beat.choices.map((c) => c.key);
      assert.deepEqual(keys, [...new Set(keys)], `${id} 选项按键不重复`);
      for (const c of beat.choices) {
        assert.ok(c.label.trim().length > 0 && c.response.trim().length > 0);
        assert.notEqual(c.stance, 'silent');
      }
    }
  }
});

test('逐字时长：中英文按字符计数，长句封顶', () => {
  assert.equal(computeWalkieTextLength('小陈？CH-04'), 8);
  assert.equal(computeWalkieTypeSec(''), 0);
  const long = '字'.repeat(100);
  assert.equal(computeWalkieTypeSec(long), WALKIE_CONFIG.maxTypeSec);
  const short = '字'.repeat(10);
  assert.equal(computeWalkieTypeSec(short), 10 * WALKIE_CONFIG.charTypeSec);
  assert.ok(computeWalkieLineDurationSec(long) > computeWalkieLineDurationSec(short));
});

test('入队去重：未知 / 已播 / 在播 / 已排队都忽略，延迟可以指定', () => {
  let s = createInitialWalkieState();
  assert.equal(queueWalkieBeat(s, 'nope' as WalkieBeatId), s);

  const queued = queueWalkieBeat(s, 'start', 4);
  assert.deepEqual(queued.queue, [{ beatId: 'start', delaySec: 4 }]);
  assert.equal(queueWalkieBeat(queued, 'start'), queued, '已在队列里则原样返回');

  const aired = stepWalkie(queueWalkieBeat(createInitialWalkieState(), 'start'), 0.05, {
    canAir: true,
  }).state;
  assert.equal(aired.beat?.id, 'start');
  assert.equal(queueWalkieBeat(aired, 'start'), aired, '正在播则忽略');

  const done = playOut(aired);
  assert.deepEqual(done.playedBeatIds, ['start']);
  assert.equal(queueWalkieBeat(done, 'start'), done, '播过则忽略');
  assert.equal(queueWalkieBeat(done, 'floor_2', -3).queue[0].delaySec, 0, '负延迟夹到 0');
});

test('canAir=false 时整段通话原地冻结（躲柜 / 犯禁忌期间不推进）', () => {
  const queued = queueWalkieBeat(createInitialWalkieState(), 'start', 0);
  const started = stepWalkie(queued, 0.05, { canAir: true }).state;
  assert.equal(started.phase, 'speaking');

  const frozen = run(started, 10, false);
  assert.equal(frozen.state, started, '状态对象原样返回');
  assert.deepEqual(frozen.events, []);
  assert.equal(getWalkieView(frozen.state)?.text, WALKIE_SCRIPT.start.lines[0]);
});

test('开场通话：逐句播出，最后一句弹出选项，不回应则记沉默并播沉默回应', () => {
  const queued = queueWalkieBeat(createInitialWalkieState(), 'start');
  const { state, events } = run(queued, 30);

  const lineStarts = events.filter((e) => e.type === 'line_start');
  assert.deepEqual(
    lineStarts.map((e) => e.text),
    [...WALKIE_SCRIPT.start.lines]
  );
  const opened = events.findIndex((e) => e.type === 'choices_open');
  assert.ok(opened >= 0, '最后一句弹出选项');
  assert.equal(events[opened].t, lineStarts[lineStarts.length - 1].t, '选项与最后一句同时出现');

  const closed = events.find((e) => e.type === 'choices_close');
  assert.equal(closed?.stance, 'silent');
  const response = events.find((e) => e.type === 'response_start');
  assert.equal(response?.text, WALKIE_SCRIPT.start.silenceResponse);
  assert.equal(response?.stance, 'silent');

  assert.equal(state.phase, 'idle');
  assert.deepEqual(state.playedBeatIds, ['start']);
  assert.deepEqual(state.stanceCounts, { probe: 0, comply: 0, defy: 0, silent: 1 });
});

test('按 1 回应「追问」：立刻收起选项并播出何所长的回应', () => {
  const queued = queueWalkieBeat(createInitialWalkieState(), 'start');
  // 一直推进到选项弹出
  let s = queued;
  for (let i = 0; i < 400; i++) {
    const res = stepWalkie(s, 0.05, { canAir: true });
    s = res.state;
    if (res.events.some((e) => e.type === 'choices_open')) break;
  }
  assert.ok(getActiveWalkieChoices(s));

  const miss = chooseWalkieReply(s, '3');
  assert.equal(miss.state, s, '无效按键不改变状态');
  const picked = chooseWalkieReply(s, '1');
  assert.equal(picked.state.phase, 'responding');
  assert.equal(picked.state.stanceCounts.probe, 1);
  assert.deepEqual(
    picked.events.map((e) => e.type),
    ['choices_close', 'response_start']
  );
  assert.equal(picked.view?.text, WALKIE_SCRIPT.start.choices?.[0].response);
  assert.equal(picked.view?.isResponse, true);
  assert.equal(picked.view?.choices, null);

  const done = playOut(picked.state);
  assert.equal(done.phase, 'idle');
  assert.equal(getWalkieView(done), null);
});

test('没到选项时按键无效；不在最后一句时不显示选项', () => {
  const queued = queueWalkieBeat(createInitialWalkieState(), 'first_flag');
  const started = stepWalkie(queued, 0.05, { canAir: true }).state;
  assert.equal(started.lineIndex, 0);
  assert.equal(getActiveWalkieChoices(started), null, '第一句不显示选项');
  assert.equal(getWalkieView(started)?.choices, null);
  assert.equal(chooseWalkieReply(started, '1').state, started);
});

test('没有选项的通话自动收线；沉默且无沉默回应时直接收线', () => {
  const a = playOut(stepWalkie(queueWalkieBeat(createInitialWalkieState(), 'first_meter'), 0.05, { canAir: true }).state);
  assert.equal(a.phase, 'idle');
  assert.equal(a.stanceCounts.silent, 0);

  const floor3 = WALKIE_SCRIPT.floor_3;
  assert.ok(floor3.choices && !floor3.silenceResponse);
  const b = playOut(stepWalkie(queueWalkieBeat(createInitialWalkieState(), 'floor_3'), 0.05, { canAir: true }).state);
  assert.equal(b.phase, 'idle');
  assert.equal(b.stanceCounts.silent, 1);
});

test('队列按先后顺序播出，两段之间留空拍', () => {
  const queued = queueWalkieBeat(queueWalkieBeat(createInitialWalkieState(), 'first_meter'), 'note_2');
  const { state, events } = run(queued, 40);
  const starts = events.filter((e) => e.type === 'line_start').map((e) => e.beatId);
  assert.deepEqual([...new Set(starts)], ['first_meter', 'note_2']);
  const firstEnd = events.find((e) => e.type === 'beat_end');
  const secondStart = events.filter((e) => e.type === 'line_start')[1];
  assert.ok(
    (secondStart.t as number) - (firstEnd?.t as number) >= WALKIE_CONFIG.gapSec - 0.06,
    '第二段在空拍之后才开始'
  );
  assert.equal(state.phase, 'idle');
  assert.equal(state.queue.length, 0);
});

test('顶嘴多于顺从时，七楼通话改用顶嘴版台词', () => {
  // 先造出「顶嘴 1 次」的立场记录
  const seeded: WalkieState = {
    ...createInitialWalkieState(),
    stanceCounts: { probe: 0, comply: 0, defy: 1, silent: 0 },
  };
  assert.equal(isWalkieDefiant(seeded), true);
  const defiant = stepWalkie(queueWalkieBeat(seeded, 'floor_7'), 0.05, { canAir: true }).state;
  assert.equal(defiant.lines[0], WALKIE_SCRIPT.floor_7.defiantLines?.[0]);

  // 默认（0 : 0）不算顶嘴，用普通台词
  const plain = stepWalkie(queueWalkieBeat(createInitialWalkieState(), 'floor_7'), 0.05, { canAir: true }).state;
  assert.equal(plain.lines[0], WALKIE_SCRIPT.floor_7.lines[0]);
});

test('显示状态：说话中打字、等待期整句、回应标记 isResponse', () => {
  const queued = queueWalkieBeat(createInitialWalkieState(), 'start');
  const speaking = stepWalkie(queued, 0.05, { canAir: true });
  assert.equal(speaking.view?.animate, true);
  assert.equal(speaking.view?.typeSec, computeWalkieTypeSec(WALKIE_SCRIPT.start.lines[0]));
  assert.equal(speaking.view?.isResponse, false);
  assert.equal(speaking.events[0].type, 'line_start');

  // 推到 awaiting
  let s = speaking.state;
  for (let i = 0; i < 400 && s.phase !== 'awaiting'; i++) {
    s = stepWalkie(s, 0.05, { canAir: true }).state;
  }
  const waiting = stepWalkie(s, 0.05, { canAir: true }).state;
  assert.equal(getWalkieView(waiting)?.animate, false);
  assert.equal(getWalkieView(waiting)?.choices?.length, 2);
  assert.equal(getActiveWalkieChoices(waiting)?.length, 2);
});

test('resolveWalkieReplyKey：奔跑按住 Shift（!/@/#）与小键盘/输入法下都能稳定识别 1/2/3', () => {
  assert.equal(resolveWalkieReplyKey({ key: '1', code: 'Digit1' }), '1');
  assert.equal(resolveWalkieReplyKey({ key: '2', code: 'Digit2' }), '2');
  assert.equal(resolveWalkieReplyKey({ key: '3', code: 'Digit3' }), '3');
  // Holding Shift while sprinting shifts e.key to '!' / '@' / '#' (or Chinese IME fullwidth '！')
  assert.equal(resolveWalkieReplyKey({ key: '!', code: 'Digit1' }), '1');
  assert.equal(resolveWalkieReplyKey({ key: '@', code: 'Digit2' }), '2');
  assert.equal(resolveWalkieReplyKey({ key: '#', code: 'Digit3' }), '3');
  assert.equal(resolveWalkieReplyKey({ key: '！', code: 'Digit1' }), '1');
  // Numpad & synthetic key-only events
  assert.equal(resolveWalkieReplyKey({ key: '1', code: 'Numpad1' }), '1');
  assert.equal(resolveWalkieReplyKey({ key: '2', code: 'Numpad2' }), '2');
  assert.equal(resolveWalkieReplyKey({ key: '3', code: 'Numpad3' }), '3');
  assert.equal(resolveWalkieReplyKey({ key: '1' }), '1');
  assert.equal(resolveWalkieReplyKey({ key: '2' }), '2');
  // Non-reply keys remain ignored
  assert.equal(resolveWalkieReplyKey({ key: '4', code: 'Digit4' }), null);
  assert.equal(resolveWalkieReplyKey({ key: 'Shift', code: 'ShiftLeft' }), null);
  assert.equal(resolveWalkieReplyKey({ key: 'e', code: 'KeyE' }), null);
});
