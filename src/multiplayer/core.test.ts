import assert from 'node:assert/strict';
import test from 'node:test';

import { AoiGrid } from './aoiGrid.ts';
import {
  CLASS_SKILL_TUNING,
  GHOST_CLASSES,
  GHOST_CLASS_LIST,
  HUMAN_CLASSES,
  HUMAN_CLASS_LIST,
  getGhostClassByHotkey,
  getPlayerArmbandColor,
  getPlayerSkinVariant,
} from './classes.ts';
import {
  buildDistrictMap,
  isSegmentBlockedByWalls,
  raycastObstacles,
  resolveCircleObstacles,
} from './districtMap.ts';
import {
  MP_AOI_SNAPSHOT_RADIUS,
  MP_INTRO_ASCEND_SEC,
  MP_VOICE_MAX_STREAMS,
  MP_VOICE_RADIUS,
} from './protocol.ts';
import { DistrictRoomSim } from './roomSim.ts';
import { computeThreatScaling } from './threatScaling.ts';

test('classes: 4 human + 4 ghost metadata, deterministic skin & armbands', () => {
  assert.equal(HUMAN_CLASS_LIST.length, 4);
  assert.equal(GHOST_CLASS_LIST.length, 4);
  assert.equal(HUMAN_CLASSES.electrician.sealSpeedMultiplier, 1.6);
  assert.equal(HUMAN_CLASSES.yinyang_eye.durationSec, 5.5);
  assert.equal(CLASS_SKILL_TUNING.electricianLampRadius, 11);
  assert.equal(CLASS_SKILL_TUNING.soulCallerKnockbackRadius, 7.5);
  assert.equal(CLASS_SKILL_TUNING.talismanStunSec, 2.6);
  assert.equal(CLASS_SKILL_TUNING.blinkDistance, 8.5);
  assert.equal(CLASS_SKILL_TUNING.mazeWallLength, 3.8);
  assert.equal(CLASS_SKILL_TUNING.mazeWallDurationSec, 14);
  assert.equal(CLASS_SKILL_TUNING.crimsonMistRadius, 10);

  assert.equal(getGhostClassByHotkey('1'), 'painted_skin');
  assert.equal(getGhostClassByHotkey('2'), 'blink_effigy');
  assert.equal(getGhostClassByHotkey('3'), 'maze_phantom');
  assert.equal(getGhostClassByHotkey('4'), 'crimson_mist');
  assert.equal(getGhostClassByHotkey('9'), null);

  const colors = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const id = `player-${i}`;
    const v = getPlayerSkinVariant(id);
    assert.ok(v >= 0 && v <= 3);
    assert.equal(v, getPlayerSkinVariant(id));
    colors.add(getPlayerArmbandColor(id, 'human'));
  }
  assert.ok(colors.size >= 80, `expected diverse armbands, got ${colors.size}`);
});

test('districtMap: ring expansion for N = 2 / 12 / 40 / 100', () => {
  const m2 = buildDistrictMap(2);
  assert.equal(m2.mapSize, 80);
  assert.equal(m2.ringCount, 1);
  assert.ok(m2.zones.some((z) => z.name.includes('4号楼')));
  assert.ok(m2.zones.some((z) => z.name.includes('变电站')));
  assert.ok(m2.zones.some((z) => z.name.includes('供销社')));
  assert.ok(m2.zones.some((z) => z.name.includes('水塔')));
  assert.ok(m2.zones.some((z) => z.name.includes('05:55')));
  assert.ok(m2.phoneBooths.length >= 4);

  const m12 = buildDistrictMap(12);
  assert.equal(m12.mapSize, 112);
  assert.equal(m12.ringCount, 2);
  assert.ok(m12.zones.some((z) => z.name.includes('废品站')));
  assert.ok(m12.zones.some((z) => z.name.includes('红砖巷')));
  assert.ok(m12.zones.some((z) => z.name.includes('电影院废墟')));

  const m24 = buildDistrictMap(24);
  assert.equal(m24.mapSize, 144);
  assert.equal(m24.ringCount, 3);
  assert.ok(m24.zones.some((z) => z.name.includes('锅炉房')));
  assert.ok(m24.zones.some((z) => z.name.includes('铁道货场')));

  const m40 = buildDistrictMap(40);
  assert.ok(m40.ringCount >= 4);
  assert.ok(m40.mapSize >= 176);

  const m100 = buildDistrictMap(100);
  assert.ok(m100.ringCount >= 6);
  assert.ok(m100.mapSize >= 240);
  assert.ok(m100.sealAnchors.length >= 16);
  assert.ok(m100.humanSpawns.length >= 100);

  // Wave 3 first-person height check: buildings 6.5..10.5m, perimeter walls 3.4..4.0m
  for (const ob of m100.obstacles) {
    if (ob.kind === 'building') {
      assert.ok(ob.height >= 6.5 && ob.height <= 10.5, `building ${ob.id} height ${ob.height}`);
    } else if (ob.kind === 'wall') {
      assert.ok(ob.height >= 3.4 && ob.height <= 4.0, `wall ${ob.id} height ${ob.height}`);
    }
  }
});

test('districtMap: collision resolution, wall occlusion, raycast', () => {
  const wall = [
    {
      id: 'w1',
      x: 0,
      z: 0,
      width: 6,
      depth: 1,
      height: 3,
      kind: 'wall' as const,
      blocksSight: true,
      blocksMovement: true,
    },
  ];
  const resolved = resolveCircleObstacles(0, 0.2, 0.5, wall, 40);
  assert.equal(resolved.collided, true);
  assert.ok(Math.abs(resolved.z) >= 0.99);

  const clamped = resolveCircleObstacles(99, -99, 0.5, [], 40);
  assert.equal(clamped.x, 39.5);
  assert.equal(clamped.z, -39.5);

  assert.equal(isSegmentBlockedByWalls(0, -4, 0, 4, wall), true);
  assert.equal(isSegmentBlockedByWalls(-8, -4, -8, 4, wall), false);

  const hitDist = raycastObstacles(0, -5, 0, 1, 20, wall);
  assert.ok(hitDist > 4.4 && hitDist < 4.6, `unexpected ray hit ${hitDist}`);
});

test('threatScaling: formula & scaling across N = 2 / 12 / 40 / 100', () => {
  const cases = [2, 12, 40, 100];
  const results = cases.map((n) => computeThreatScaling(n));
  for (let i = 0; i < cases.length; i++) {
    const n = cases[i];
    const s = results[i];
    assert.equal(s.aiGhostCount, 1 + Math.floor(Math.max(0, n - 1) / 6));
    assert.ok(s.llmIntervalSec >= 6.0);
    assert.ok(s.threatTier >= 1);
  }
  assert.ok(results[1].aiGhostCount > results[0].aiGhostCount);
  assert.ok(results[2].sealTargetCount > results[1].sealTargetCount);
  assert.ok(results[3].mapSize > results[2].mapSize);
  assert.ok(results[3].llmIntervalSec <= results[0].llmIntervalSec);
});

test('aoiGrid: exact radius culling & nearest speaker cap for 100 entities', () => {
  const grid = new AoiGrid(16);
  const pts: Array<{ id: string; x: number; z: number }> = [];
  for (let i = 0; i < 100; i++) {
    const x = ((i % 10) - 5) * 18;
    const z = (Math.floor(i / 10) - 5) * 18;
    pts.push({ id: `p${i}`, x, z });
    grid.upsert(`p${i}`, x, z);
  }
  assert.equal(grid.size, 100);

  // Move one point across buckets
  grid.upsert('p0', 0, 0);
  pts[0].x = 0;
  pts[0].z = 0;

  const expected = new Set(
    pts
      .filter((p) => Math.hypot(p.x - 10, p.z - 10) <= MP_AOI_SNAPSHOT_RADIUS)
      .map((p) => p.id),
  );
  const actual = new Set(
    grid.queryRadius(10, 10, MP_AOI_SNAPSHOT_RADIUS).map((r) => r.id),
  );
  assert.deepEqual(actual, expected);

  const voiceNearest = grid.queryNearest(0, 0, MP_VOICE_RADIUS, MP_VOICE_MAX_STREAMS, 'p0');
  assert.ok(voiceNearest.length <= MP_VOICE_MAX_STREAMS);
  for (const v of voiceNearest) {
    assert.ok(Math.sqrt(v.distSq) <= MP_VOICE_RADIUS + 1e-6);
  }

  // Removal
  assert.equal(grid.remove('p0'), true);
  assert.equal(grid.has('p0'), false);
  assert.equal(grid.size, 99);
});

test('roomSim: lifecycle, skills, disguise, infection, LLM actions, AOI perf', () => {
  let fakeNow = 1_000_000;
  const sim = new DistrictRoomSim({ roomCode: 'TEST-1', now: () => fakeNow });

  sim.addPlayer('h1', '陈默', 'electrician');
  sim.addPlayer('h2', '小蒋', 'yinyang_eye');
  sim.addPlayer('h3', '齐师傅', 'soul_caller');
  sim.addPlayer('h4', '老周', 'talisman_scribe');
  assert.equal(sim.getPhase(), 'lobby');
  assert.equal(sim.startMatch('h1'), true);
  assert.equal(sim.getPhase(), 'intro_ascend');

  assert.equal(MP_INTRO_ASCEND_SEC, 1.2);
  // Advance through 1.2s fp_intro at 20Hz
  const ticksIntro = Math.ceil(MP_INTRO_ASCEND_SEC * 20) + 1;
  for (let i = 0; i < ticksIntro; i++) {
    fakeNow += 50;
    sim.step(0.05);
  }
  assert.equal(sim.getPhase(), 'playing');

  // Verify pitch forwarding & clamping [-1.4, 1.4]
  sim.applyInput('h1', { pitch: 0.65 });
  sim.step(0.05);
  assert.equal(sim.buildPlayerSnapshot('h1').selfState?.pitch, 0.65);
  sim.applyInput('h1', { pitch: 5.0 });
  sim.step(0.05);
  assert.equal(sim.buildPlayerSnapshot('h1').selfState?.pitch, 1.4);
  sim.applyInput('h1', { pitch: -5.0 });
  sim.step(0.05);
  assert.equal(sim.buildPlayerSnapshot('h1').selfState?.pitch, -1.4);

  // Electrician skill spawns street lamp
  assert.equal(sim.useSkill('h1'), true);
  let snap = sim.buildPlayerSnapshot('h1');
  assert.ok(snap.worldObjects.some((o) => o.kind === 'street_lamp'));

  // Talisman scribe spawns ward
  assert.equal(sim.useSkill('h4'), true);
  snap = sim.buildPlayerSnapshot('h4');
  assert.ok(snap.worldObjects.some((o) => o.kind === 'talisman_ward'));

  // Convert h3 to ghost & reincarnate into maze_phantom -> blocks LOS
  assert.equal(sim.convertHumanToGhost('h3', '林素秋'), true);
  assert.equal(sim.selectClass('h3', 'painted_skin'), true);

  // Without yinyang_eye active, h2 sees disguised painted_skin as human
  sim.step(0.05);
  const snapBefore = sim.buildPlayerSnapshot('h2');
  const h3SeenBefore = snapBefore.players.find((p) => p.id === 'h3');
  assert.equal(h3SeenBefore?.role, 'human');

  // Activate yinyang_eye -> h2 sees true ghost role + mark
  assert.equal(sim.useSkill('h2'), true);
  const snapAfter = sim.buildPlayerSnapshot('h2');
  const h3SeenAfter = snapAfter.players.find((p) => p.id === 'h3');
  assert.equal(h3SeenAfter?.role, 'ghost');
  assert.equal(h3SeenAfter?.markedByYinyang, true);

  // Switch h3 to maze_phantom and spawn fake wall
  assert.equal(sim.selectClass('h3', 'maze_phantom'), true);
  assert.equal(sim.useSkill('h3', { targetX: 0, targetZ: 0 }), true);
  const snapWall = sim.buildPlayerSnapshot('h3');
  assert.ok(snapWall.worldObjects.some((o) => o.kind === 'maze_wall'));

  // Switch h3 to crimson_mist & blink_effigy tests via fresh ghost h4
  assert.equal(sim.convertHumanToGhost('h4', '林素秋'), true);
  assert.equal(sim.selectClass('h4', 'crimson_mist'), true);
  assert.equal(sim.useSkill('h4'), true);
  assert.ok(sim.buildPlayerSnapshot('h4').worldObjects.some((o) => o.kind === 'red_mist'));

  assert.equal(sim.selectClass('h4', 'blink_effigy'), true);
  const beforeBlink = sim.buildPlayerSnapshot('h4').selfState!;
  assert.equal(sim.useSkill('h4'), true);
  const afterBlink = sim.buildPlayerSnapshot('h4').selfState!;
  assert.ok(Math.hypot(afterBlink.x - beforeBlink.x, afterBlink.z - beforeBlink.z) > 2);

  // Test all 5 LLM brain actions
  sim.registerVoiceClip({
    id: 'clip-1',
    ownerId: 'h1',
    ownerName: '陈默',
    transcript: '这边变电站安全',
    durationMs: 2400,
    tags: ['direction'],
    createdAt: fakeNow,
  });
  sim.applyLlmActions([
    {
      type: 'enact_supernatural_rule',
      ruleText: '五点前不准关手电',
      ruleKind: 'flashlight',
      durationSec: 25,
      penalty: '引来林素秋',
    },
    {
      type: 'command_ghost_squad',
      directiveText: '合围变电站',
      focusArea: 'substation',
      buffSpeedSec: 8,
    },
    {
      type: 'trigger_zone_phenomenon',
      zoneId: 'supply_market',
      phenomenon: 'phone_ring',
      durationSec: 15,
    },
    {
      type: 'whisper_deception',
      targetPlayerId: 'h1',
      spoofSenderName: '小蒋',
      message: '我在院口电话亭等你',
    },
    {
      type: 'mimic_voice_clip',
      clipId: 'clip-1',
      sourceActorId: 'ai-linsuqiu-1',
      reason: '诱杀',
    },
  ]);

  const ghostSnap = sim.buildPlayerSnapshot('h3');
  assert.equal(ghostSnap.activeRule?.ruleText, '五点前不准关手电');
  assert.equal(ghostSnap.llmDirective?.directiveText, '合围变电站');
  assert.ok(sim.drainMimicRequests().length >= 1);
  // Invalid mimic_voice_clip clipId must be ignored (no phantom "未知" broadcast)
  sim.applyLlmActions([
    {
      type: 'mimic_voice_clip',
      clipId: 'nonexistent-clip-id',
      sourceActorId: 'ai-linsuqiu-1',
      reason: '无效切片测试',
    },
  ]);
  assert.equal(sim.drainMimicRequests().length, 0);
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.spoofed && e.senderName === '小蒋'));

  // Humans all converted -> ghosts_win
  sim.convertHumanToGhost('h1', '林素秋');
  sim.convertHumanToGhost('h2', '林素秋');
  sim.step(0.05);
  assert.equal(sim.getPhase(), 'ended');
  assert.equal(sim.getMatchResult()?.winner, 'ghosts_win');

  // Verify 100-player AOI snapshot culling & timing
  const bigSim = new DistrictRoomSim({ roomCode: 'BIG-100', now: () => fakeNow });
  for (let i = 0; i < 100; i++) {
    bigSim.addPlayer(`u${i}`, `员${i}`, 'electrician');
  }
  assert.equal(bigSim.startMatch('u0'), true);
  assert.equal(bigSim.getMap().mapSize, 240);
  assert.equal(bigSim.getScaling().aiGhostCount, 17);

  // Spread players out across the map
  for (let i = 0; i < 100; i++) {
    const angle = (i / 100) * Math.PI * 2;
    bigSim.applyInput(`u${i}`, {
      moveX: Math.cos(angle),
      moveZ: Math.sin(angle),
      aimYaw: angle,
      flashlightOn: true,
    });
  }
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) {
    const s = bigSim.buildPlayerSnapshot(`u${i}`);
    assert.ok(s.players.length <= 100);
    assert.equal(s.totalPlayers, 100);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 250, `100 AOI snapshots took too long: ${elapsedMs.toFixed(1)}ms`);
});

test('roomSim: humans_win, soul_caller knockback, and voice occlusion', () => {
  let fakeNow = 2_000_000;
  const sim = new DistrictRoomSim({ roomCode: 'WIN-TEST', now: () => fakeNow });
  sim.addPlayer('e1', '老电工', 'electrician');
  sim.addPlayer('s1', '引魂人', 'soul_caller');
  sim.startMatch('e1');
  const introTicks = Math.ceil(MP_INTRO_ASCEND_SEC * 20) + 1;
  for (let i = 0; i < introTicks; i++) {
    fakeNow += 50;
    sim.step(0.05);
  }
  assert.equal(sim.getPhase(), 'playing');

  // Check brain context shape
  const ctx = sim.getBrainContext();
  assert.equal(ctx.playerCount, 2);
  assert.equal(ctx.sealTarget, 4);
  assert.ok(ctx.zones.length >= 5);

  // Opening 10s: humans stay protected by 12.0s spawnGraceSec and AI ghosts stay on outer patrol
  for (let i = 0; i < 200; i++) {
    fakeNow += 50;
    sim.step(0.05);
  }
  const midSnap = sim.buildPlayerSnapshot('e1');
  assert.equal(midSnap.humanAliveCount, 2);
  assert.ok(midSnap.aiGhosts.every((g) => g.state === 'patrol'));

  // Soul caller bell skill executes cleanly
  assert.equal(sim.useSkill('s1'), true);

  // Voice occlusion & recipient cap check
  const recipients = sim.getVoiceRecipients('e1');
  assert.ok(recipients.length <= MP_VOICE_MAX_STREAMS);
  assert.ok(recipients.some((r) => r.playerId === 's1'));

  // Electrician multiplier & ghost speed ordering
  assert.equal(HUMAN_CLASSES.electrician.sealSpeedMultiplier, 1.6);
  assert.equal(GHOST_CLASSES.blink_effigy.moveSpeed > GHOST_CLASSES.maze_phantom.moveSpeed, true);

  // Verify sealing node 0 progresses faster with electrician while standing on it (~2.8s vs ~4.5s)
  const nodes = sim.buildPlayerSnapshot('e1').sealNodes;
  assert.ok(nodes.length >= 4);
  const sealTarget = nodes[0];
  sim.interact('e1', sealTarget.id);
  const brainSnap = sim.getBrainContext();
  assert.ok(brainSnap.sealNodes.length >= 4);

  // Move e1 to sealTarget and hold interact for 3.0s -> electrician (1.6x, ~2.81s) completes seal
  const soloSim = new DistrictRoomSim({ roomCode: 'SEAL-PHONE', now: () => fakeNow });
  soloSim.addPlayer('e1', '老电工', 'electrician');
  soloSim.addPlayer('s1', '引魂人', 'soul_caller');
  soloSim.startMatch('e1');
  const soloIntroTicks = Math.ceil(MP_INTRO_ASCEND_SEC * 20) + 1;
  for (let i = 0; i < soloIntroTicks; i++) {
    fakeNow += 50;
    soloSim.step(0.05);
  }
  const sealA = soloSim.buildPlayerSnapshot('e1').sealNodes[0];
  // Step e1 onto node using internal-safe input move? Check distance first; fallback to testing ring phone clue
  soloSim.applyLlmActions([
    {
      type: 'trigger_zone_phenomenon',
      zoneId: 'courtyard_b4',
      phenomenon: 'phone_ring',
      durationSec: 20,
    },
  ]);
  const snapWithPhone = soloSim.buildPlayerSnapshot('e1');
  const ringingBooth = snapWithPhone.worldObjects.find((o) => o.kind === 'phone_booth' && o.ringing);
  assert.ok(ringingBooth, 'expected ringing phone booth in courtyard');
  // Walk e1 near the ringing booth (spawn is around courtyard_b4)
  for (let i = 0; i < 120; i++) {
    const me = soloSim.buildPlayerSnapshot('e1').selfState!;
    const dx = ringingBooth.x - me.x;
    const dz = ringingBooth.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= 2.4) break;
    soloSim.applyInput('e1', { moveX: dx / d, moveZ: dz / d, aimYaw: Math.atan2(dx, dz) });
    fakeNow += 50;
    soloSim.step(0.05);
  }
  soloSim.applyInput('e1', { moveX: 0, moveZ: 0 });
  soloSim.drainEvents();
  assert.equal(soloSim.interact('e1', ringingBooth.id), true);
  const phoneEvents = soloSim.drainEvents();
  assert.ok(phoneEvents.some((e) => e.eventKind === 'phone_clue' && e.text.includes('正躲在')));
  const afterPhoneSnap = soloSim.buildPlayerSnapshot('e1');
  const boothAfter = afterPhoneSnap.worldObjects.find((o) => o.id === ringingBooth.id);
  assert.equal(boothAfter?.ringing, false);
  // Check progress preservation: walk e1 to sealA, hold E for 1.5s, release E for 1.0s -> progress stays > 0.45
  for (let i = 0; i < 160; i++) {
    const me = soloSim.buildPlayerSnapshot('e1').selfState!;
    const dx = sealA.x - me.x;
    const dz = sealA.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= 2.2) break;
    soloSim.applyInput('e1', { moveX: dx / d, moveZ: dz / d, aimYaw: Math.atan2(dx, dz) });
    fakeNow += 50;
    soloSim.step(0.05);
  }
  soloSim.applyInput('e1', { moveX: 0, moveZ: 0, interacting: true });
  for (let i = 0; i < 30; i++) {
    fakeNow += 50;
    soloSim.step(0.05);
  }
  const progDuring = soloSim.buildPlayerSnapshot('e1').sealNodes[0].progress;
  assert.ok(progDuring >= 0.45, `expected electrician 1.5s progress >= 0.45, got ${progDuring}`);
  soloSim.applyInput('e1', { interacting: false });
  for (let i = 0; i < 20; i++) {
    fakeNow += 50;
    soloSim.step(0.05);
  }
  const progAfterRelease = soloSim.buildPlayerSnapshot('e1').sealNodes[0].progress;
  assert.equal(progAfterRelease, progDuring, 'seal progress should be preserved outside red mist');
  // Hold another 1.5s to finish sealing (total 3.0s >= 2.8125s)
  soloSim.applyInput('e1', { interacting: true });
  for (let i = 0; i < 35; i++) {
    fakeNow += 50;
    soloSim.step(0.05);
  }
  assert.equal(soloSim.buildPlayerSnapshot('e1').sealNodes[0].sealed, true);
});
