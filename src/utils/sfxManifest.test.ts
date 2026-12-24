import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ALL_SFX_ASSET_IDS,
  CORE_PRELOAD_SFX_IDS,
  SFX_ASSET_PATHS,
  type SfxAssetId,
} from './sfxManifest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SFX_DIR = path.join(ROOT, 'public', 'audio', 'sfx');
const AMBIENT_AUDIO_SRC = path.join(ROOT, 'src', 'audio', 'ambientAudio.ts');
const SPATIAL_SOUNDSCAPE_SRC = path.join(ROOT, 'src', 'audio', 'spatialSoundscape.ts');

const SFX_METHODS = [
  'playFlashlightClick',
  'playStomp',
  'playPaperFlip',
  'playHorrorTrigger',
  'playHeartbeatPulse',
  'playHallucinationDistortion',
  'playBatteryPickup',
  'playLowBatteryWarning',
  'playBatteryDepleted',
  'playRandomizedFootstep',
  'playFootstepVariant',
  'playGhostWhisper',
  'playCardiacFlatline',
  'playGhostBeamSnap',
  'playGhostBlinkVanish',
  'playKnockDoor',
  'playCoughBehindDoor',
  'playWoodDoorLockedRattle',
  'playKnockBackBehindDoor',
  'playDoorThudBehindDoor',
  'playFootstepsRetreatBehindDoor',
  'playRadioCutoffBehindDoor',
  'playScratchBehindDoor',
  'playDeadboltClickBehindDoor',
  'playSignCheck',
  'playRuleViolationBuzz',
  'playStairAscend',
  'playDoorCreak',
  'playDoorTransitionBed',
  'playFireDoorHinge',
  'playDoorTransitionStep',
  'playDoorLatchClunk',
  'playLockedDoorRattle',
  'playKeyPickup',
  'playUnlockPadlock',
  'playBreakerThrow',
  'playWardrobeToggle',
  'playGhostPursuitStinger',
  'playWardrobeSniff',
  'playWardrobeBreach',
  'playWalkieSquelch',
  'playRedPenScratch',
  'playPrologue3DJumpScare',
  'playVcrInsert',
  'playVcrEject',
  'playVcrWrapCase',
  'playVcrRewind',
] as const;

const LIFECYCLE_METHODS = [
  'unlock',
  'isUnlocked',
  'getSpatialOutputBus',
  'registerStopListener',
  'setMasterVolume',
  'getMasterVolume',
  'setMuted',
  'isMuted',
  'start',
  'stop',
  'isRunning',
  'isTitleBgmActive',
  'startTitleBgm',
  'stopTitleBgm',
] as const;

test('manifest：43 项、无重复且路径严格为 ./audio/sfx/<id>.ogg', () => {
  assert.equal(ALL_SFX_ASSET_IDS.length, 43);
  assert.equal(new Set(ALL_SFX_ASSET_IDS).size, 43);
  assert.deepEqual(Object.keys(SFX_ASSET_PATHS).sort(), [...ALL_SFX_ASSET_IDS].sort());

  for (const id of ALL_SFX_ASSET_IDS) {
    assert.equal(SFX_ASSET_PATHS[id], `./audio/sfx/${id}.ogg`);
  }
});

test('manifest：16 个核心预加载 ID 全部合法且无重复', () => {
  assert.equal(CORE_PRELOAD_SFX_IDS.length, 16);
  assert.equal(new Set(CORE_PRELOAD_SFX_IDS).size, CORE_PRELOAD_SFX_IDS.length);
  for (const id of CORE_PRELOAD_SFX_IDS) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(SFX_ASSET_PATHS, id),
      `核心预加载 ID 未登记：${id}`
    );
  }
});

test('磁盘完整性：43 个 .ogg 全部存在、体积在 [2048, 262144] 且总体积 < 1 MiB', () => {
  let total = 0;
  for (const id of ALL_SFX_ASSET_IDS as readonly SfxAssetId[]) {
    const file = path.join(SFX_DIR, `${id}.ogg`);
    assert.ok(fs.existsSync(file), `缺少音效文件：${file}`);
    const size = fs.statSync(file).size;
    assert.ok(size >= 2048, `${id}.ogg 过小：${size} B`);
    assert.ok(size <= 262144, `${id}.ogg 过大：${size} B`);
    total += size;
  }
  assert.ok(total < 1024 * 1024, `音效总体积超限：${total} B`);
});

test('红线守卫：ambientAudio.ts 与 spatialSoundscape.ts 零手写合成', () => {
  const banned = [/createOscillator\s*\(/, /createBuffer\s*\(/, /getChannelData\s*\(/];
  for (const file of [AMBIENT_AUDIO_SRC, SPATIAL_SOUNDSCAPE_SRC]) {
    const source = fs.readFileSync(file, 'utf8');
    for (const pattern of banned) {
      assert.equal(pattern.test(source), false, `${path.basename(file)} 命中禁用合成 API：${pattern}`);
    }
  }
});

test('公开接口回归守卫：47 个 SFX 方法 + 生命周期方法 + 单例导出', () => {
  const source = fs.readFileSync(AMBIENT_AUDIO_SRC, 'utf8');
  for (const name of SFX_METHODS) {
    assert.ok(
      new RegExp(`public\\s+${name}\\s*\\(`).test(source),
      `缺少 SFX 方法声明：${name}`
    );
  }
  for (const name of LIFECYCLE_METHODS) {
    assert.ok(
      new RegExp(`public\\s+${name}\\s*\\(`).test(source),
      `缺少生命周期方法声明：${name}`
    );
  }
  assert.ok(
    source.includes('export const ambientAudio = new CorridorAmbientAudio()'),
    '缺少 ambientAudio 单例导出'
  );
});

test('听感回归守卫：playFootstepVariant 严禁误叠加 door_creak 刺耳门轴声', () => {
  const source = fs.readFileSync(AMBIENT_AUDIO_SRC, 'utf8');
  const match = source.match(/public\s+playFootstepVariant\s*\([\s\S]*?\n  \}/);
  assert.ok(match, '未找到 playFootstepVariant 方法体');
  const body = match[0];
  assert.equal(
    body.includes('door_creak'),
    false,
    'playFootstepVariant 严禁叠加 door_creak，否则走路时会周期性发出尖锐开门声'
  );
  assert.ok(body.includes("'footstep_concrete'"), 'playFootstepVariant 缺少 footstep_concrete');
  assert.ok(body.includes("'footstep_damp'"), 'playFootstepVariant 缺少 footstep_damp');
  assert.ok(body.includes("'footstep_creak'"), 'playFootstepVariant 缺少 footstep_creak');
});
