import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  DEFAULT_OPENING_CINEMA_TIMELINE,
  OPENING_CINEMA_ACTS,
  OPENING_CINEMA_DEFAULT_DURATION_SEC,
  OPENING_CINEMA_ENDFRAME_URL,
  OPENING_CINEMA_LAMP_CLICK_SEC,
  OPENING_CINEMA_SEEN_KEY,
  OPENING_CINEMA_SKIP_UNLOCK_SEC,
  OPENING_CINEMA_SUBTITLES,
  OPENING_CINEMA_TRANSITION_MS,
  OPENING_CINEMA_VIDEO_URL,
  clearOpeningCinemaSeen,
  computeCinemaVideoVolume,
  evaluateOpeningCinemaPlayback,
  loadOpeningCinemaSeen,
  parseStoryboardTimeline,
  saveOpeningCinemaSeen,
  shouldAutoPlayOpeningCinema,
} from './openingCinemaEngine';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

test('openingCinemaEngine 持久化标志位 xingfuli404.openingSeen.v1 与常量契约', () => {
  assert.equal(OPENING_CINEMA_SEEN_KEY, 'xingfuli404.openingSeen.v1');
  assert.equal(OPENING_CINEMA_VIDEO_URL, './video/opening_cinema_1999.webm');
  assert.equal(OPENING_CINEMA_ENDFRAME_URL, './video/opening_cinema_endframe.webp');
  assert.equal(OPENING_CINEMA_TRANSITION_MS, 450);
  assert.equal(OPENING_CINEMA_DEFAULT_DURATION_SEC, 102.0);
  assert.equal(OPENING_CINEMA_LAMP_CLICK_SEC, 96.2);

  const storage = createMemoryStorage();
  assert.equal(loadOpeningCinemaSeen(storage), false);

  saveOpeningCinemaSeen(storage);
  assert.equal(loadOpeningCinemaSeen(storage), true);
  assert.equal(storage.getItem(OPENING_CINEMA_SEEN_KEY), '1');

  clearOpeningCinemaSeen(storage);
  assert.equal(loadOpeningCinemaSeen(storage), false);
});

test('shouldAutoPlayOpeningCinema 精确执行首次自动播放与全部 URL/模式豁免规则', () => {
  // Fresh launch -> auto-enter opening cinema!
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '', openingSeenBefore: false, webDownloadOnly: false }),
    true
  );
  // Fresh launch with ?skipboot=1 -> still auto-enters opening cinema unless ?title=1
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '?skipboot=1', openingSeenBefore: false, webDownloadOnly: false }),
    true
  );

  // Subsequent launch after seen -> show MinimalTitleScreen normally
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '', openingSeenBefore: true, webDownloadOnly: false }),
    false
  );

  // Explicit bypass URL flags always suppress first-launch auto-play
  for (const bypass of ['?autostart=1', '?desk=1', '?prologue=1', '?title=1', '?skipboot=1&title=1']) {
    assert.equal(
      shouldAutoPlayOpeningCinema({ search: bypass, openingSeenBefore: false, webDownloadOnly: false }),
      false,
      `Expected ${bypass} to bypass opening cinema`
    );
  }

  // Public GitHub Pages download-only mode never auto-plays opening cinema
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '', openingSeenBefore: false, webDownloadOnly: true }),
    false
  );
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '?intro=1', openingSeenBefore: false, webDownloadOnly: true }),
    false
  );

  // Explicit ?intro=1 forces opening cinema even after seen before (outside webDownloadOnly)
  assert.equal(
    shouldAutoPlayOpeningCinema({ search: '?intro=1', openingSeenBefore: true, webDownloadOnly: false }),
    true
  );
});

test('evaluateOpeningCinemaPlayback 覆盖 102s 全部 4 幕章节、字幕同步、静默开灯段与 1s 跳过解锁', () => {
  assert.equal(OPENING_CINEMA_ACTS.length, 4);
  assert.ok(OPENING_CINEMA_SUBTITLES.length >= 20);

  // Start (t = 0.2s): Act 1, skip still locked before 1.0s
  const t0 = evaluateOpeningCinemaPlayback(0.2, 102);
  assert.equal(t0.actIndex, 0);
  assert.equal(t0.actStep, 1);
  assert.equal(t0.totalActs, 4);
  assert.equal(t0.canSkip, false);
  assert.equal(t0.finished, false);

  // Skip unlocks cleanly at 1.0s
  const t1 = evaluateOpeningCinemaPlayback(OPENING_CINEMA_SKIP_UNLOCK_SEC, 102);
  assert.equal(t1.canSkip, true);
  assert.equal(t1.actIndex, 0);
  assert.ok(t1.subtitle && t1.subtitle.text.includes('幸福里'));

  // Act 2 (老周失联 + voice line)
  const t2 = evaluateOpeningCinemaPlayback(31.0, 102);
  assert.equal(t2.actIndex, 1);
  assert.equal(t2.actStep, 2);
  assert.equal(t2.act.title, '失联');
  assert.equal(t2.subtitle?.speaker, '老周');

  // Act 3 (顶班 · 何所长销户单 + voice line)
  const t3 = evaluateOpeningCinemaPlayback(58.5, 102);
  assert.equal(t3.actIndex, 2);
  assert.equal(t3.actStep, 3);
  assert.equal(t3.act.title, '顶班');
  assert.equal(t3.subtitle?.speaker, '何所长');
  assert.ok(t3.subtitle?.text.includes('老周没回来'));

  // Act 4 sit-down & 96.2s lamp-click moment intentionally silent (no subtitle obstruction!)
  const tLamp = evaluateOpeningCinemaPlayback(96.2, 102);
  assert.equal(tLamp.actIndex, 3);
  assert.equal(tLamp.actStep, 4);
  assert.equal(tLamp.act.title, '暗室落座');
  assert.equal(tLamp.subtitle, null);

  // Act 4 final rule cue (shot_22)
  const tFinal = evaluateOpeningCinemaPlayback(99.5, 102);
  assert.equal(tFinal.actStep, 4);
  assert.ok(tFinal.subtitle && tFinal.subtitle.text.includes('只签正常的表'));

  // End
  const tEnd = evaluateOpeningCinemaPlayback(102, 102);
  assert.equal(tEnd.finished, true);
  assert.equal(tEnd.progress, 1);
  assert.equal(tEnd.actStep, 4);

  // Proportional scaling when actual encoded video duration differs slightly
  const scaled = evaluateOpeningCinemaPlayback(50, 100, DEFAULT_OPENING_CINEMA_TIMELINE);
  assert.ok(Math.abs(scaled.progress - 0.5) < 1e-6);
  assert.equal(scaled.actStep, 2);
});

test('computeCinemaVideoVolume 与 storyboard.json 完整对齐解析', () => {
  assert.equal(computeCinemaVideoVolume(0.75, false), 0.75);
  assert.equal(computeCinemaVideoVolume(0.75, true), 0);
  assert.equal(computeCinemaVideoVolume(-0.2, false), 0);
  assert.equal(computeCinemaVideoVolume(1.8, false), 1);
  assert.equal(computeCinemaVideoVolume(Number.NaN, false), 0);

  assert.equal(parseStoryboardTimeline(null), null);
  assert.equal(parseStoryboardTimeline({ shots: [] }), null);

  // Validate against actual master storyboard.json when present in repo
  const storyboardPath = path.resolve(
    process.cwd(),
    'art-source',
    'opening_cinema',
    'storyboard.json'
  );
  if (fs.existsSync(storyboardPath)) {
    const raw = JSON.parse(fs.readFileSync(storyboardPath, 'utf-8'));
    const parsed = parseStoryboardTimeline(raw);
    assert.ok(parsed, 'storyboard.json should parse cleanly');
    assert.equal(parsed.durationSec, OPENING_CINEMA_DEFAULT_DURATION_SEC);
    assert.equal(parsed.acts.length, 4);
    for (let i = 0; i < 4; i++) {
      assert.equal(parsed.acts[i].startSec, OPENING_CINEMA_ACTS[i].startSec);
      assert.equal(parsed.acts[i].endSec, OPENING_CINEMA_ACTS[i].endSec);
      assert.equal(parsed.acts[i].title, OPENING_CINEMA_ACTS[i].title);
    }
  }
});
