import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_UE5_SIZE_FALLBACK,
  formatUe5Bytes,
  formatUe5Eta,
  formatUe5InstallSource,
  formatUe5ProgressLabel,
  formatUe5Speed,
  formatUe5VersionTag,
  getDesktopUe5Api,
  resolveUe5PrimaryAction,
  resolveUe5ProgressPercent,
  resolveUe5TitlePill,
  shouldAutoLaunchUe5OnBoot,
  shouldDirectLaunchUe5OnTitleClick,
  type DesktopUe5Api,
  type Ue5RuntimeState,
} from './desktopUe5Bridge';

function makeState(overrides: Partial<Ue5RuntimeState> = {}): Ue5RuntimeState {
  return {
    stage: 'not-installed',
    installedVersion: '',
    remoteVersion: '3.1.0',
    engineVersion: '5.9',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 450 * 1024 * 1024,
    bytesPerSec: 0,
    notes: '',
    error: '',
    autoLaunchUe5: false,
    installSource: 'none',
    hasUpdate: false,
    isReady: false,
    installDir: '',
    exePath: '',
    publishedAt: '',
    lastCheckAt: '',
    ...overrides,
  };
}

function makeMockApi(): DesktopUe5Api {
  const base = makeState();
  return {
    getState: async () => base,
    check: async () => base,
    download: async () => base,
    cancel: async () => base,
    launch: async () => ({ ok: true }),
    setAutoLaunch: async () => base,
    openFolder: async () => true,
    onState: () => () => {},
  };
}

describe('desktopUe5Bridge pure helpers', () => {
  it('getDesktopUe5Api detects valid bridge and returns null on web or malformed hosts', () => {
    assert.equal(getDesktopUe5Api(null), null);
    assert.equal(getDesktopUe5Api({}), null);
    assert.equal(getDesktopUe5Api({ desktopGame: {} }), null);
    assert.equal(
      getDesktopUe5Api({ desktopGame: { ue5: {} as unknown as DesktopUe5Api } }),
      null
    );

    const api = makeMockApi();
    assert.equal(getDesktopUe5Api({ desktopGame: { ue5: api } }), api);
  });

  it('formatUe5Bytes and formatUe5Speed format KB / MB / GB and handle zero/invalid inputs cleanly', () => {
    assert.equal(formatUe5Bytes(0), '0 MB');
    assert.equal(formatUe5Bytes(-10), '0 MB');
    assert.equal(formatUe5Bytes(Number.NaN), '0 MB');
    assert.equal(formatUe5Bytes(512 * 1024), '512 KB');
    assert.equal(formatUe5Bytes(450 * 1024 * 1024), '450.0 MB');
    assert.equal(formatUe5Bytes(1.5 * 1024 * 1024 * 1024), '1.50 GB');

    assert.equal(formatUe5Speed(0), '—');
    assert.equal(formatUe5Speed(undefined), '—');
    assert.equal(formatUe5Speed(-5), '—');
    assert.equal(formatUe5Speed(800), '800 B/s');
    assert.equal(formatUe5Speed(640 * 1024), '640 KB/s');
    assert.equal(formatUe5Speed(12.5 * 1024 * 1024), '12.5 MB/s');

    assert.equal(formatUe5Eta(0, 1024 * 1024), '—');
    assert.equal(formatUe5Eta(1024 * 1024, 500), '—');
    assert.equal(formatUe5Eta(10 * 1024 * 1024, 2 * 1024 * 1024), '5 秒');
    assert.equal(formatUe5Eta(90 * 1024 * 1024, 1 * 1024 * 1024), '1 分 30 秒');
  });

  it('resolveUe5ProgressPercent clamps progress and falls back to downloadedBytes / totalBytes', () => {
    assert.equal(resolveUe5ProgressPercent(null), 0);
    assert.equal(
      resolveUe5ProgressPercent({ progress: 0.456, downloadedBytes: 0, totalBytes: 0 }),
      46
    );
    assert.equal(
      resolveUe5ProgressPercent({ progress: 1.5, downloadedBytes: 0, totalBytes: 0 }),
      100
    );
    assert.equal(
      resolveUe5ProgressPercent({
        progress: 0,
        downloadedBytes: 225 * 1024 * 1024,
        totalBytes: 450 * 1024 * 1024,
      }),
      50
    );
  });

  it('formatUe5ProgressLabel and resolveUe5TitlePill cover every runtime stage', () => {
    assert.equal(
      formatUe5ProgressLabel(makeState({ stage: 'not-installed', totalBytes: 0 })),
      `未安装 · 下载体积约 ${DEFAULT_UE5_SIZE_FALLBACK}`
    );
    assert.deepEqual(resolveUe5TitlePill(makeState({ stage: 'not-installed' })), {
      text: 'UE 5.9',
      tone: 'neutral',
    });

    const downloading = makeState({
      stage: 'downloading',
      progress: 0.62,
      downloadedBytes: 279 * 1024 * 1024,
      totalBytes: 450 * 1024 * 1024,
      bytesPerSec: 15.2 * 1024 * 1024,
    });
    assert.equal(
      formatUe5ProgressLabel(downloading),
      '下载中 62% · 279.0 MB / 450.0 MB · 15.2 MB/s'
    );
    assert.deepEqual(resolveUe5TitlePill(downloading), {
      text: '下载中 62%',
      tone: 'active',
    });

    const verifying = makeState({ stage: 'verifying', progress: 1 });
    assert.equal(formatUe5ProgressLabel(verifying), '正在校验安装包 SHA-256 完整性…');
    assert.deepEqual(resolveUe5TitlePill(verifying), { text: '校验中', tone: 'active' });

    const extracting = makeState({ stage: 'extracting', progress: 0.8 });
    assert.equal(formatUe5ProgressLabel(extracting), 'SHA-256 校验通过 · 解压安装中 80%');
    assert.equal(
      formatUe5ProgressLabel(makeState({ stage: 'extracting', progress: 0 })),
      'SHA-256 校验通过 · 正在解压安装…'
    );
    assert.deepEqual(resolveUe5TitlePill(extracting), { text: '解压中', tone: 'active' });

    const ready = makeState({ stage: 'ready', installedVersion: '3.1.0', isReady: true });
    assert.equal(formatUe5ProgressLabel(ready), '已就绪 · v3.1.0');
    assert.equal(
      formatUe5ProgressLabel(makeState({ ...ready, checkingUpdate: true })),
      '正在检查游戏更新…'
    );
    assert.equal(
      formatUe5ProgressLabel(makeState({ ...ready, lastUpdatedVersion: '3.4.0' })),
      '已自动更新至 v3.4.0 · 可进入游戏'
    );
    assert.equal(
      formatUe5ProgressLabel(
        makeState({
          ...downloading,
          installedVersion: '3.3.0',
          autoDownloading: true,
        })
      ),
      '自动更新中 62% · 279.0 MB / 450.0 MB · 15.2 MB/s'
    );
    assert.equal(
      formatUe5ProgressLabel(
        makeState({
          ...downloading,
          installedVersion: '',
          autoDownloading: true,
        })
      ),
      '自动下载中 62% · 279.0 MB / 450.0 MB · 15.2 MB/s'
    );
    assert.deepEqual(resolveUe5TitlePill(ready), { text: '已就绪', tone: 'ready' });

    const updateAvailable = makeState({
      stage: 'update-available',
      installedVersion: '3.1.0',
      remoteVersion: '3.2.0',
      hasUpdate: true,
      isReady: true,
    });
    assert.equal(formatUe5ProgressLabel(updateAvailable), '可更新至新版 v3.2.0');
    assert.deepEqual(resolveUe5TitlePill(updateAvailable), { text: '可更新', tone: 'update' });

    const running = makeState({ stage: 'running', installedVersion: '3.1.0' });
    assert.equal(
      formatUe5ProgressLabel(running),
      '虚幻 5 客户端运行中… 关闭游戏后自动返回启动器'
    );
    assert.deepEqual(resolveUe5TitlePill(running), { text: '运行中', tone: 'active' });

    const errored = makeState({ stage: 'error', error: 'SHA-256 校验失败，请重试' });
    assert.equal(formatUe5ProgressLabel(errored), 'SHA-256 校验失败，请重试');
    assert.deepEqual(resolveUe5TitlePill(errored), { text: '异常', tone: 'error' });
  });

  it('shouldDirectLaunchUe5OnTitleClick only enables 1-click launch when installed, ready, and up-to-date', () => {
    assert.equal(shouldDirectLaunchUe5OnTitleClick(null), false);
    assert.equal(shouldDirectLaunchUe5OnTitleClick(makeState({ stage: 'not-installed' })), false);
    assert.equal(
      shouldDirectLaunchUe5OnTitleClick(
        makeState({ stage: 'ready', isReady: true, hasUpdate: false })
      ),
      true
    );
    assert.equal(
      shouldDirectLaunchUe5OnTitleClick(
        makeState({ stage: 'ready', isReady: true, hasUpdate: true })
      ),
      false
    );
    assert.equal(
      shouldDirectLaunchUe5OnTitleClick(
        makeState({ stage: 'update-available', isReady: true, hasUpdate: true })
      ),
      false
    );
    assert.equal(
      shouldDirectLaunchUe5OnTitleClick(makeState({ stage: 'running', isReady: false })),
      false
    );
  });

  it('shouldAutoLaunchUe5OnBoot strictly guards against boot loops, unready stages, errors, and pre-boot-guard timing', () => {
    const readyAuto = makeState({
      stage: 'ready',
      isReady: true,
      autoLaunchUe5: true,
      installedVersion: '3.1.0',
    });

    // Happy path: ready + autoLaunchUe5 + not yet attempted
    assert.equal(shouldAutoLaunchUe5OnBoot(readyAuto, false), true);
    assert.equal(
      shouldAutoLaunchUe5OnBoot(readyAuto, false, {
        bootHealthyReported: true,
        suppressFromUrl: false,
      }),
      true
    );

    // Boot-loop guard: once attempted (e.g. after UE5 exits back to ready, or after failure), NEVER re-launch
    assert.equal(shouldAutoLaunchUe5OnBoot(readyAuto, true), false);

    // Boot-guard ordering: wait until markBootHealthy() has fired
    assert.equal(
      shouldAutoLaunchUe5OnBoot(readyAuto, false, { bootHealthyReported: false }),
      false
    );

    // Debug URL suppression
    assert.equal(
      shouldAutoLaunchUe5OnBoot(readyAuto, false, { suppressFromUrl: true }),
      false
    );

    // Preference disabled
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, autoLaunchUe5: false }), false),
      false
    );

    // Non-ready stages must never auto-launch
    for (const stage of [
      'not-installed',
      'checking',
      'update-available',
      'downloading',
      'verifying',
      'extracting',
      'launching',
      'running',
      'error',
    ] as const) {
      assert.equal(
        shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, stage }), false),
        false
      );
    }

    // Stray error text, pending update check, or active launcher update guards
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, initialCheckDone: false }), false),
      false
    );
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, checkingUpdate: true }), false),
      false
    );
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, hasUpdate: true }), false),
      false
    );
    assert.equal(
      shouldAutoLaunchUe5OnBoot(readyAuto, false, { hasActiveLauncherUpdate: true }),
      false
    );
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, isReady: false }), false),
      false
    );
    assert.equal(
      shouldAutoLaunchUe5OnBoot(makeState({ ...readyAuto, error: '启动失败' }), false),
      false
    );
  });

  it('resolveUe5PrimaryAction preserves Play CTA on error when already installed', () => {
    assert.equal(resolveUe5PrimaryAction(null), 'checking');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'checking', isReady: false })), 'checking');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'not-installed', isReady: false })), 'download');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'error', isReady: false })), 'download');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'error', isReady: true })), 'launch');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'ready', isReady: true })), 'launch');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'launching', isReady: false })), 'launching');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'update-available', isReady: true, hasUpdate: true })), 'update');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'downloading', isReady: false })), 'busy');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'verifying', isReady: false })), 'busy');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'extracting', isReady: false })), 'busy');
    assert.equal(resolveUe5PrimaryAction(makeState({ stage: 'running', isReady: false })), 'busy');
  });

  it('formats version tags and install sources cleanly', () => {
    assert.equal(formatUe5VersionTag('3.1.0'), 'v3.1.0');
    assert.equal(formatUe5VersionTag('v3.2.0'), 'v3.2.0');
    assert.equal(formatUe5VersionTag('', 'v3.1.0'), 'v3.1.0');
    assert.equal(formatUe5InstallSource('bundled'), '内置离线包');
    assert.equal(formatUe5InstallSource('userData'), '独立运行目录');
    assert.equal(formatUe5InstallSource('dev'), '本地开发构建');
    assert.equal(formatUe5InstallSource('none'), '未安装');
  });
});
