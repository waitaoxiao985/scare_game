import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  STARTUP_MIN_DURATION_MS,
  STARTUP_PRELOAD_WEIGHTS,
  STARTUP_REDUCED_MOTION_DURATION_MS,
  STARTUP_SPLASH_CARDS,
  computeRawAssetProgress,
  computeStartupPreloadSnapshot,
  type StartupLoadProgress,
} from './startupPreloadEngine';

const ALL_READY: StartupLoadProgress = {
  bgmReady: true,
  sfxReady: true,
  coverAndFontsReady: true,
  glbProgress: 1,
};

const NONE_READY: StartupLoadProgress = {
  bgmReady: false,
  sfxReady: false,
  coverAndFontsReady: false,
  glbProgress: 0,
};

describe('startupPreloadEngine', () => {
  it('opens with prominent《幸福里 404》title card followed by advisory and VCR preload cards', () => {
    assert.equal(STARTUP_SPLASH_CARDS.length, 3);
    assert.equal(STARTUP_SPLASH_CARDS[0].minStartMs, 0);
    assert.equal(STARTUP_SPLASH_CARDS[1].minStartMs, 2400);
    assert.equal(STARTUP_SPLASH_CARDS[2].minStartMs, 5000);
    assert.equal(STARTUP_SPLASH_CARDS[0].title, '幸福里 404');
    assert.ok(STARTUP_SPLASH_CARDS[0].eyebrow.includes('夜间抄表守则'));
    assert.ok(
      STARTUP_SPLASH_CARDS[1].title.includes('耳机') ||
        STARTUP_SPLASH_CARDS[1].body.includes('耳机')
    );
    assert.ok(STARTUP_SPLASH_CARDS[2].eyebrow.includes('VCR'));

    const weightSum =
      STARTUP_PRELOAD_WEIGHTS.bgm +
      STARTUP_PRELOAD_WEIGHTS.sfx +
      STARTUP_PRELOAD_WEIGHTS.coverAndFonts +
      STARTUP_PRELOAD_WEIGHTS.glb;
    assert.ok(Math.abs(weightSum - 1) < 1e-9);
  });

  it('computes exact weighted raw asset progress (bgm 20%, sfx 15%, cover+fonts 15%, glb 50%)', () => {
    assert.equal(computeRawAssetProgress(NONE_READY), 0);
    assert.ok(
      Math.abs(
        computeRawAssetProgress({ ...NONE_READY, bgmReady: true }) - 0.2
      ) < 1e-9
    );
    assert.ok(
      Math.abs(
        computeRawAssetProgress({ ...NONE_READY, bgmReady: true, sfxReady: true }) - 0.35
      ) < 1e-9
    );
    assert.ok(
      Math.abs(
        computeRawAssetProgress({
          bgmReady: true,
          sfxReady: true,
          coverAndFontsReady: true,
          glbProgress: 0,
        }) - 0.5
      ) < 1e-9
    );
    assert.ok(
      Math.abs(
        computeRawAssetProgress({
          bgmReady: true,
          sfxReady: true,
          coverReady: true,
          fontsReady: false,
          glbProgress: 0.5,
        }) -
          (0.2 + 0.15 + 0.15 * 0.6 + 0.25)
      ) < 1e-9
    );
    assert.equal(computeRawAssetProgress(ALL_READY), 1);
  });

  it('enforces mandatory 100% gate: never completes early before assets OR minimum duration finish', () => {
    // Assets ready instantly, but cinema duration not yet reached -> must stay < 100 & incomplete
    const earlyAllReady = computeStartupPreloadSnapshot(ALL_READY, 3200, STARTUP_MIN_DURATION_MS);
    assert.equal(earlyAllReady.assetsComplete, true);
    assert.equal(earlyAllReady.complete, false);
    assert.ok(earlyAllReady.percent > 0 && earlyAllReady.percent < 100);

    // Duration exceeded, but GLBs stuck at 99% -> must cap at 99% & stay incomplete
    const almostReady = computeStartupPreloadSnapshot(
      { ...ALL_READY, glbProgress: 0.99 },
      12000,
      STARTUP_MIN_DURATION_MS
    );
    assert.equal(almostReady.assetsComplete, false);
    assert.equal(almostReady.complete, false);
    assert.equal(almostReady.percent, 99);

    // Duration exceeded, but BGM not ready -> still incomplete
    const noBgm = computeStartupPreloadSnapshot(
      { ...ALL_READY, bgmReady: false },
      10000,
      STARTUP_MIN_DURATION_MS
    );
    assert.equal(noBgm.complete, false);
    assert.ok(noBgm.percent <= 80);

    // Both assets ready AND min duration reached -> strictly 100% and complete
    const finished = computeStartupPreloadSnapshot(
      ALL_READY,
      STARTUP_MIN_DURATION_MS,
      STARTUP_MIN_DURATION_MS
    );
    assert.equal(finished.complete, true);
    assert.equal(finished.percent, 100);
  });

  it('advances monotonically from 0% to 100% across all 3 splash cards with smooth fade transitions', () => {
    let prevPercent = -1;
    for (let t = 0; t <= STARTUP_MIN_DURATION_MS; t += 200) {
      const ratio = t / STARTUP_MIN_DURATION_MS;
      const snap = computeStartupPreloadSnapshot(
        {
          bgmReady: t >= 200,
          sfxReady: t >= 800,
          coverAndFontsReady: t >= 1200,
          glbProgress: ratio,
        },
        t,
        STARTUP_MIN_DURATION_MS
      );
      assert.ok(
        snap.percent >= prevPercent,
        `percent regressed at t=${t}: ${snap.percent} < ${prevPercent}`
      );
      prevPercent = snap.percent;
    }
    assert.equal(prevPercent, 100);

    // Card 0 window (0..2400ms): fade-in -> hold -> fade-out
    const c0Start = computeStartupPreloadSnapshot(ALL_READY, 0);
    const c0Mid = computeStartupPreloadSnapshot(ALL_READY, 1200);
    const c0End = computeStartupPreloadSnapshot(ALL_READY, 2250);
    assert.equal(c0Start.cardIndex, 0);
    assert.equal(c0Start.cardOpacity, 0);
    assert.equal(c0Mid.cardIndex, 0);
    assert.equal(c0Mid.cardOpacity, 1);
    assert.equal(c0End.cardIndex, 0);
    assert.ok(c0End.cardOpacity > 0 && c0End.cardOpacity < 1);

    // Card 1 window (2400..5000ms)
    const c1Mid = computeStartupPreloadSnapshot(ALL_READY, 3600);
    const c1FadeOut = computeStartupPreloadSnapshot(ALL_READY, 4850);
    assert.equal(c1Mid.cardIndex, 1);
    assert.equal(c1Mid.cardOpacity, 1);
    assert.equal(c1FadeOut.cardIndex, 1);
    assert.ok(c1FadeOut.cardOpacity > 0 && c1FadeOut.cardOpacity < 1);

    // Card 2 window (5000ms+): stays visible at full opacity while waiting for slow GLBs
    const c2Slow = computeStartupPreloadSnapshot(
      { ...ALL_READY, glbProgress: 0.7 },
      9500,
      STARTUP_MIN_DURATION_MS
    );
    assert.equal(c2Slow.cardIndex, 2);
    assert.equal(c2Slow.cardOpacity, 1);
    assert.ok(c2Slow.statusLabel.includes('70%'));
  });

  it('supports shortened reduced-motion duration and handles NaN/negative inputs safely', () => {
    const rmCard1 = computeStartupPreloadSnapshot(
      ALL_READY,
      450,
      STARTUP_REDUCED_MOTION_DURATION_MS
    );
    assert.equal(rmCard1.cardIndex, 1);
    assert.equal(rmCard1.complete, false);

    const rmDone = computeStartupPreloadSnapshot(
      ALL_READY,
      STARTUP_REDUCED_MOTION_DURATION_MS,
      STARTUP_REDUCED_MOTION_DURATION_MS
    );
    assert.equal(rmDone.cardIndex, 2);
    assert.equal(rmDone.complete, true);
    assert.equal(rmDone.percent, 100);

    const bad = computeStartupPreloadSnapshot(
      { bgmReady: false, sfxReady: false, glbProgress: Number.NaN },
      -500,
      0
    );
    assert.equal(bad.percent, 0);
    assert.equal(bad.complete, false);
    assert.equal(bad.cardIndex, 0);
  });
});
