import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PROLOGUE_STORAGE_KEY,
  loadPrologueCompleted,
  savePrologueCompleted,
} from './prologueEngine';
import {
  buildTitleMenuItems,
  nextMenuFocusIndex,
  resolvePrimaryTitleAction,
  shouldShowVeteranTutorialPanel,
} from './titleMenuNav';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('minimalTitleLogic (buildTitleMenuItems & tutorial visibility)', () => {
  it('places 新手教程 (start-tutorial-btn) at index 0 as primary item above 开始巡楼 when showTutorial=true', () => {
    const items = buildTitleMenuItems({
      showTutorial: true,
      checkpointFloor: null,
      isDesktop: true,
    });

    assert.deepEqual(
      items.map((item) => item.id),
      ['tutorial', 'start', 'archive', 'settings', 'quit']
    );
    assert.equal(items[0].label, '新手教程');
    assert.equal(items[0].testId, 'start-tutorial-btn');
    assert.equal(items[0].isPrimary, true);
    assert.equal(items[0].navStart, true);

    // 开始巡楼 stays separated directly beneath 新手教程 and preserves data-start probe
    assert.equal(items[1].id, 'start');
    assert.equal(items[1].label, '开始巡楼');
    assert.equal(items[1].dataStart, true);
    assert.equal(items[1].isPrimary, false);

    // Only index 0 is highlighted primary
    assert.equal(items.filter((i) => i.isPrimary).length, 1);
    assert.equal(resolvePrimaryTitleAction({ showTutorial: true, checkpointFloor: null }), 'tutorial');
  });

  it('keeps 新手教程 at index 0 even when a floor checkpoint already exists before tutorial completion', () => {
    const items = buildTitleMenuItems({
      showTutorial: true,
      checkpointFloor: 4,
      isDesktop: true,
    });

    assert.deepEqual(
      items.map((item) => item.id),
      ['tutorial', 'continue', 'start', 'archive', 'settings', 'quit']
    );
    assert.ok(items.length <= 6);
    assert.equal(items[0].id, 'tutorial');
    assert.equal(items[0].isPrimary, true);
    assert.equal(items[1].id, 'continue');
    assert.equal(items[1].label, '继续巡楼 · 4F');
    assert.equal(items[1].testId, 'continue-checkpoint-btn');
    assert.equal(items[1].isPrimary, false);
    assert.equal(items[2].id, 'start');
    assert.equal(items[2].dataStart, true);
    assert.equal(items[2].isPrimary, false);
    assert.equal(resolvePrimaryTitleAction({ showTutorial: true, checkpointFloor: 4 }), 'tutorial');
  });

  it('completely hides 新手教程 when showTutorial=false and promotes 继续巡楼 · XF (with checkpoint) or 开始巡楼 (without)', () => {
    const withCheckpoint = buildTitleMenuItems({
      showTutorial: false,
      checkpointFloor: 3,
      isDesktop: true,
    });
    assert.deepEqual(
      withCheckpoint.map((item) => item.id),
      ['continue', 'start', 'archive', 'settings', 'quit']
    );
    assert.equal(withCheckpoint.some((item) => item.id === 'tutorial'), false);
    assert.equal(withCheckpoint[0].label, '继续巡楼 · 3F');
    assert.equal(withCheckpoint[0].testId, 'continue-checkpoint-btn');
    assert.equal(withCheckpoint[0].isPrimary, true);
    assert.equal(withCheckpoint[1].id, 'start');
    assert.equal(withCheckpoint[1].dataStart, true);
    assert.equal(withCheckpoint[1].isPrimary, false);
    assert.equal(resolvePrimaryTitleAction({ showTutorial: false, checkpointFloor: 3 }), 'continue');

    const freshPatrol = buildTitleMenuItems({
      showTutorial: false,
      checkpointFloor: null,
      isDesktop: false,
    });
    assert.deepEqual(
      freshPatrol.map((item) => item.id),
      ['start', 'archive', 'settings']
    );
    assert.equal(freshPatrol.some((item) => item.id === 'tutorial'), false);
    assert.equal(freshPatrol[0].id, 'start');
    assert.equal(freshPatrol[0].dataStart, true);
    assert.equal(freshPatrol[0].isPrimary, true);
    assert.equal(resolvePrimaryTitleAction({ showTutorial: false, checkpointFloor: null }), 'start');
  });

  it('syncs cleanly with xingfuli404.prologue.v2 persistence across first boot, unfinished upgrades, and completion', () => {
    assert.equal(PROLOGUE_STORAGE_KEY, 'xingfuli404.prologue.v2');
    const storage = createMemoryStorage();

    // First entry / upgrade while tutorial still unfinished -> showTutorial=true
    const beforeDone = !loadPrologueCompleted(storage);
    assert.equal(beforeDone, true);
    const beforeItems = buildTitleMenuItems({ showTutorial: beforeDone, isDesktop: true });
    assert.equal(beforeItems[0].id, 'tutorial');
    assert.equal(beforeItems[0].testId, 'start-tutorial-btn');

    // Complete 6F prologue tutorial -> persisted in xingfuli404.prologue.v2 -> removed from primary vertical list
    // and shown as the right-side veteran archival replay panel beside 开始巡楼!
    savePrologueCompleted(storage);
    const afterDone = !loadPrologueCompleted(storage);
    assert.equal(afterDone, false);
    const afterItems = buildTitleMenuItems({ showTutorial: afterDone, isDesktop: true });
    assert.equal(afterItems.some((item) => item.id === 'tutorial'), false);
    assert.equal(afterItems[0].id, 'start');
    assert.equal(afterItems[0].isPrimary, true);
    assert.equal(shouldShowVeteranTutorialPanel({ showTutorial: beforeDone, webDownloadOnly: false }), false);
    assert.equal(shouldShowVeteranTutorialPanel({ showTutorial: afterDone, webDownloadOnly: false }), true);
    assert.equal(shouldShowVeteranTutorialPanel({ showTutorial: afterDone, webDownloadOnly: true }), false);
  });

  it('ignores invalid checkpoint/handler flags and wraps arrow-key focus across all visible items', () => {
    const items = buildTitleMenuItems({
      showTutorial: true,
      checkpointFloor: 0,
      isDesktop: true,
      hasQuitHandler: false,
    });
    assert.deepEqual(
      items.map((item) => item.id),
      ['tutorial', 'start', 'archive', 'settings']
    );

    // ArrowDown from index 0 (tutorial) -> 1 (start) -> ... -> wraps back to 0 (tutorial)
    let idx = 0;
    for (let step = 0; step < items.length; step++) {
      const next = nextMenuFocusIndex(idx, items.length, 'ArrowDown');
      assert.notEqual(next, null);
      idx = next as number;
    }
    assert.equal(idx, 0);
    assert.equal(nextMenuFocusIndex(0, items.length, 'ArrowUp'), items.length - 1);
  });

  it('inserts 虚幻 5 次世代版 right below 开始巡楼 only when hasUe5Handler=true without altering primary action', () => {
    const newPlayerDesktop = buildTitleMenuItems({
      showTutorial: true,
      checkpointFloor: null,
      isDesktop: true,
      hasUe5Handler: true,
      hasMultiplayerHandler: true,
    });
    assert.deepEqual(
      newPlayerDesktop.map((item) => item.id),
      ['tutorial', 'start', 'ue5', 'multiplayer', 'archive', 'settings', 'quit']
    );
    assert.equal(newPlayerDesktop[0].id, 'tutorial');
    assert.equal(newPlayerDesktop[0].isPrimary, true);
    assert.equal(newPlayerDesktop[2].id, 'ue5');
    assert.equal(newPlayerDesktop[2].label, '虚幻 5 次世代版');
    assert.equal(newPlayerDesktop[2].testId, 'open-ue5-edition-btn');
    assert.equal(newPlayerDesktop[2].isPrimary, false);
    assert.equal(
      resolvePrimaryTitleAction({
        showTutorial: true,
        isDesktop: true,
        hasUe5Handler: true,
      }),
      'tutorial'
    );

    const veteranDesktop = buildTitleMenuItems({
      showTutorial: false,
      checkpointFloor: 2,
      isDesktop: true,
      hasUe5Handler: true,
    });
    assert.deepEqual(
      veteranDesktop.map((item) => item.id),
      ['continue', 'start', 'ue5', 'archive', 'settings', 'quit']
    );
    assert.equal(veteranDesktop[0].id, 'continue');
    assert.equal(veteranDesktop[0].isPrimary, true);
    assert.equal(veteranDesktop[2].id, 'ue5');
    assert.equal(
      resolvePrimaryTitleAction({
        showTutorial: false,
        checkpointFloor: 2,
        isDesktop: true,
        hasUe5Handler: true,
      }),
      'continue'
    );
  });
});
