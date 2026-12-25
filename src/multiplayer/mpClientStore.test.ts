import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectMpDataset,
  computeCompassDirection,
  createMpClientStore,
  createMpDatasetMirror,
  filterShareableLanUrls,
  findNearestUnsealedNode,
  formatRuleKindLabel,
  mpShallowEqual,
  quantizeMicLevel,
  selectMpMicQuantized,
  selectMpSkillBar,
  selectMpTopBar,
} from './mpClientStore.ts';
import type {
  MpPlayerSnapshot,
  MpSnapshotMessage,
  MpThreatSummary,
  MpWelcomeMessage,
} from './protocol.ts';

function makeThreat(overrides: Partial<MpThreatSummary> = {}): MpThreatSummary {
  return {
    playerCount: 4,
    humanAliveCount: 4,
    ghostCount: 0,
    aiGhostCount: 1,
    threatTier: 1,
    mapSize: 80,
    mapHalfSize: 40,
    ringCount: 1,
    sealTargetCount: 4,
    sealCompletedCount: 0,
    llmIntervalSec: 13.8,
    ghostMoveSpeed: 4.49,
    ghostDetectRadius: 15.34,
    ...overrides,
  };
}

function makePlayer(overrides: Partial<MpPlayerSnapshot> = {}): MpPlayerSnapshot {
  return {
    id: 'p1',
    name: '陈默',
    role: 'human',
    classId: 'yinyang_eye',
    skinVariant: 0,
    armbandColor: '#38bdf8',
    x: 0,
    z: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    alive: true,
    awaitingReincarnation: false,
    flashlightOn: true,
    speaking: false,
    micLevel: 0,
    skillCooldownSec: 0,
    skillMaxCooldownSec: 15,
    skillActiveSec: 0,
    sealsCompleted: 0,
    infections: 0,
    isHost: true,
    ...overrides,
  };
}

test('量化订阅：相同显示值与微小麦克风抖动不触发通知', () => {
  const store = createMpClientStore();
  let micNotifyCount = 0;
  let topBarNotifyCount = 0;

  store.subscribeSelector(
    selectMpMicQuantized,
    () => {
      micNotifyCount += 1;
    },
    mpShallowEqual,
  );
  store.subscribeSelector(
    selectMpTopBar,
    () => {
      topBarNotifyCount += 1;
    },
    mpShallowEqual,
  );

  // 同一个 0.02 量化桶内（0.20）不应触发
  store.setState({ micLevel: 0.201 });
  assert.equal(quantizeMicLevel(0.201), 0.2);
  assert.equal(micNotifyCount, 1);

  store.setState({ micLevel: 0.204 });
  assert.equal(micNotifyCount, 1);

  // 跨过 0.02 步长（0.22）触发
  store.setState({ micLevel: 0.22 });
  assert.equal(micNotifyCount, 2);

  // 写入与 topBar 无关字段，topBar 不应通知
  assert.equal(topBarNotifyCount, 0);
  store.setState({ sealedCount: 1 });
  assert.equal(topBarNotifyCount, 1);
  store.setState({ sealedCount: 1 });
  assert.equal(topBarNotifyCount, 1);
});

test('dataset 探针镜像仅同步 6 个 mp* 键，不触碰单机键名', () => {
  const store = createMpClientStore();
  const fakeDataset: Record<string, string | undefined> = {
    heartbeatBpm: '74',
    floor: '3',
    battery: '88',
  };
  const mirror = createMpDatasetMirror(() => store.getState(), fakeDataset);
  mirror.sync();

  assert.equal(fakeDataset.heartbeatBpm, '74');
  assert.equal(fakeDataset.floor, '3');
  assert.equal(fakeDataset.battery, '88');
  assert.equal(fakeDataset.mpState, 'idle');
  assert.equal(fakeDataset.mpRole, 'none');
  assert.equal(fakeDataset.mpPlayers, '0');
  assert.equal(fakeDataset.mpCameraMode, 'fp_intro');
  assert.equal(fakeDataset.mpThreatTier, '1');
  assert.equal(fakeDataset.mpActiveRule, 'none');
  assert.equal(store.getState().pointerLocked, false);
  store.setState({ pointerLocked: true });
  assert.equal(store.getState().pointerLocked, true);

  const welcome: MpWelcomeMessage = {
    type: 'welcome',
    playerId: 'p1',
    roomCode: 'XFL-404',
    isHost: true,
    phase: 'lobby',
    phaseRemainingSec: 0,
    mapSize: 112,
    mapHalfSize: 56,
    ringCount: 2,
    lanIps: ['192.168.1.9'],
    serverTime: 1000,
    players: [makePlayer()],
    threat: makeThreat({ playerCount: 10, threatTier: 3, mapSize: 112, ringCount: 2 }),
  };
  store.applyWelcome(welcome);
  mirror.sync();

  assert.equal(fakeDataset.mpState, 'lobby');
  assert.equal(fakeDataset.mpRole, 'human');
  assert.equal(fakeDataset.mpPlayers, '10');
  assert.equal(fakeDataset.mpThreatTier, '3');

  store.applyActiveRule({
    id: 'r1',
    ruleText: '听见电话铃声不得回头',
    ruleKind: 'gaze',
    penalty: '暴露位置',
    durationSec: 25,
    enactedAt: 1000,
    expiresAt: 26000,
    remainingSec: 25,
  });
  mirror.sync();
  assert.equal(fakeDataset.mpActiveRule, '听见电话铃声不得回头');

  // 单机键原封不动
  assert.equal(fakeDataset.heartbeatBpm, '74');
  assert.equal(fakeDataset.floor, '3');
  assert.equal(fakeDataset.battery, '88');
  assert.equal(Object.keys(collectMpDataset(store.getState())).length, 6);
  mirror.dispose();
});

test('AOI 快照覆盖 + LLM 指令 / 动态规则 / 盗声切片 / 伪造私聊事件', () => {
  const store = createMpClientStore({ selfId: 'p1' });

  const snap: MpSnapshotMessage = {
    type: 'snapshot',
    tick: 12,
    serverTime: 2000,
    phase: 'playing',
    phaseRemainingSec: 0,
    mapSize: 80,
    mapHalfSize: 40,
    ringCount: 1,
    threat: makeThreat({ threatTier: 2 }),
    selfState: makePlayer({ id: 'p1', skillCooldownSec: 6.24 }),
    players: [
      makePlayer({ id: 'p1' }),
      makePlayer({ id: 'p2', name: '老周', x: 5, z: -3 }),
    ],
    aiGhosts: [
      {
        id: 'ai-1',
        name: '林素秋',
        x: 10,
        z: 10,
        yaw: 0,
        state: 'chase',
        speed: 4.3,
        stunnedSec: 0,
        revealed: false,
        buffedSec: 2,
      },
    ],
    sealNodes: [
      {
        id: 's1',
        zoneId: 'courtyard',
        label: '院中电表',
        x: 2,
        z: 2,
        progress: 0.5,
        sealed: false,
        sealingByCount: 1,
        corrupted: false,
      },
    ],
    worldObjects: [],
    activeRule: {
      id: 'rule-1',
      ruleText: '熄灯十秒内不得靠近水塔',
      ruleKind: 'zone',
      penalty: '减速 30%',
      durationSec: 20,
      enactedAt: 1000,
      expiresAt: 21000,
      remainingSec: 19,
    },
    llmDirective: {
      id: 'dir-1',
      directiveText: '合围变电站抄表人',
      focusArea: 'substation',
      buffSpeedSec: 4,
      createdAt: 1500,
    },
    phenomena: [],
    ripples: [],
    voiceClips: [
      {
        id: 'c1',
        ownerId: 'p2',
        ownerName: '老周',
        transcript: '快来变电站这边搭把手',
        durationMs: 2400,
        tags: ['help'],
        createdAt: 1200,
      },
    ],
    totalPlayers: 6,
    humanAliveCount: 5,
    ghostCount: 1,
    sealedCount: 2,
    sealTargetCount: 5,
  };

  store.applySnapshot(snap);
  assert.equal(store.getState().cameraMode, 'fp_active');
  assert.equal(store.getState().players.length, 2);
  assert.equal(store.getState().aiGhosts.length, 1);
  assert.equal(store.getState().sealNodes.length, 1);
  assert.equal(store.getState().activeRule?.id, 'rule-1');
  assert.equal(store.getState().llmDirective?.focusArea, 'substation');
  assert.equal(store.getState().voiceClips.length, 1);
  assert.equal(selectMpSkillBar(store.getState()).skillCooldownTenths, 6.2);

  // 追加更新盗声切片（同 id 覆盖，新 id 前置）
  store.applyServerMessage({
    type: 'voice_clip_ready',
    clip: {
      id: 'c2',
      ownerId: 'p3',
      ownerName: '小蒋',
      transcript: '电话亭在响',
      durationMs: 1800,
      tags: ['panic'],
      createdAt: 3000,
    },
  });
  assert.equal(store.getState().voiceClips[0].id, 'c2');
  assert.equal(store.getState().voiceClips.length, 2);

  // 伪造私聊事件
  store.applyEvent({
    type: 'event',
    eventKind: 'whisper_deception',
    text: '我在水塔等你，别开手电',
    senderName: '老周',
    channel: 'spoof',
    spoofed: true,
    ts: 3500,
  });
  const lastMsg = store.getState().chatMessages.at(-1);
  assert.equal(lastMsg?.spoofed, true);
  assert.equal(lastMsg?.channel, 'spoof');
});

test('阵亡转生开关、局终战报与状态重置', () => {
  const store = createMpClientStore({ selfId: 'p1' });

  store.applySnapshot({
    type: 'snapshot',
    tick: 1,
    serverTime: 1000,
    phase: 'playing',
    phaseRemainingSec: 0,
    mapSize: 80,
    mapHalfSize: 40,
    ringCount: 1,
    threat: makeThreat(),
    selfState: makePlayer({
      role: 'ghost',
      classId: 'painted_skin',
      alive: true,
      awaitingReincarnation: true,
    }),
    players: [],
    aiGhosts: [],
    sealNodes: [],
    worldObjects: [],
    activeRule: null,
    llmDirective: null,
    phenomena: [],
    ripples: [],
    totalPlayers: 4,
    humanAliveCount: 3,
    ghostCount: 1,
    sealedCount: 1,
    sealTargetCount: 4,
  });
  assert.equal(store.getState().reincarnationOpen, true);

  store.applyMatchResult({
    winner: 'ghosts_win',
    reason: '全员已入夜签',
    durationSec: 185,
    sealsCompleted: 2,
    sealTarget: 4,
    totalInfections: 3,
    players: [
      {
        id: 'p1',
        name: '陈默',
        role: 'ghost',
        classId: 'painted_skin',
        sealsCompleted: 1,
        infections: 2,
        alive: true,
      },
    ],
  });
  assert.equal(store.getState().phase, 'ended');
  assert.equal(store.getState().reincarnationOpen, false);
  assert.equal(store.getState().matchResult?.winner, 'ghosts_win');

  store.resetMatchState();
  assert.equal(store.getState().phase, 'lobby');
  assert.equal(store.getState().matchResult, null);
  assert.equal(store.getState().sealedCount, 0);

  store.resetAll();
  assert.equal(store.getState().connectionState, 'idle');
  assert.equal(store.getState().selfId, null);
});

test('Wave 2 大白话辅助函数：规则中文标签、过滤链路本地 IP、方向指引与飘字提示', () => {
  assert.equal(formatRuleKindLabel('NO_FLASHLIGHT'), '禁开手电');
  assert.equal(formatRuleKindLabel('PHONE_TRAP'), '电话陷阱');
  assert.equal(formatRuleKindLabel('NO_STILL'), '禁止久停');
  assert.equal(formatRuleKindLabel('unknown_folk_rule'), '夜签禁忌');

  const urls = filterShareableLanUrls([
    'ws://127.0.0.1:4040',
    'ws://169.254.12.34:4040',
    'ws://192.168.1.88:12345',
    'ws://192.168.1.88:12345',
  ]);
  assert.deepEqual(urls, ['ws://192.168.1.88:12345', 'ws://127.0.0.1:4040']);

  assert.equal(computeCompassDirection(0, -10), '正北');
  assert.equal(computeCompassDirection(-10, -10), '西北');
  assert.equal(computeCompassDirection(10, 0), '正东');
  assert.equal(computeCompassDirection(0, 10), '正南');

  const nearest = findNearestUnsealedNode(0, 0, [
    {
      id: 's1',
      zoneId: 'courtyard',
      label: '院中已封',
      x: 1,
      z: 1,
      progress: 1,
      sealed: true,
      sealingByCount: 0,
      corrupted: false,
    },
    {
      id: 's2',
      zoneId: 'substation',
      label: '国营变电站',
      x: -12,
      z: -12,
      progress: 0.2,
      sealed: false,
      sealingByCount: 1,
      corrupted: false,
    },
    {
      id: 's3',
      zoneId: 'market',
      label: '供销社',
      x: 30,
      z: 0,
      progress: 0,
      sealed: false,
      sealingByCount: 0,
      corrupted: false,
    },
  ]);
  assert.equal(nearest?.node.id, 's2');
  assert.equal(nearest?.direction, '西北');
  assert.equal(nearest?.distM, 17);

  const store = createMpClientStore();
  store.showToast('已释放：开阴瞳', 'skill', 2000);
  const toast = store.getState().toastNotice;
  assert.equal(toast?.text, '已释放：开阴瞳');
  store.clearToast(toast?.id);
  assert.equal(store.getState().toastNotice, null);

  store.applyEvent({
    type: 'event',
    eventKind: 'phone_clue',
    text: '林素秋正在国营变电站附近游荡',
    ts: 9000,
  });
  assert.equal(store.getState().toastNotice?.text, '林素秋正在国营变电站附近游荡');
});
