import { GAME_META, TOTAL_ANOMALIES, STORY_FRAGMENTS } from '../config/rulesAndAnomalies.js';

// ============================================================================
// 幸福里 404 · UIManager
// Step 4: 1999 复古 CRT 标题页 / 沉浸式 HUD / 木夹板《守则》/ 异常档案簿
//         / 1.5 秒回煞处决像素特写 / 普通结局与 404 真结局演出
// --------------------------------------------------------------
// 只负责 DOM 呈现与程序化像素特写绘制，不含任何游戏规则判定。
// ============================================================================

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getUnlockedSize(unlocked) {
  if (!unlocked) return 0;
  if (unlocked instanceof Set) return unlocked.size;
  if (Array.isArray(unlocked)) return unlocked.length;
  return Number(unlocked) || 0;
}

function getDefaultAnomalyTotal() {
  return TOTAL_ANOMALIES;
}

export class UIManager {
  constructor({
    onStart = null,
    onOpenArchive = null,
    onCloseArchive = null,
    onClearArchive = null,
    onRestart = null,
    onReturnTitle = null,
    onCloseClipboard = null,
  } = {}) {
    this.onStart = onStart;
    this.onOpenArchive = onOpenArchive;
    this.onCloseArchive = onCloseArchive;
    this.onClearArchive = onClearArchive;
    this.onRestart = onRestart;
    this.onReturnTitle = onReturnTitle;
    this.onCloseClipboard = onCloseClipboard;

    // ---- DOM ----
    this.el = {
      crosshair: $('crosshair'),
      prompt: $('interact-prompt'),
      pointerHint: $('pointer-hint'),
      toast: $('toast'),
      gameHud: $('game-hud'),
      hudFloor: $('hud-floor'),
      hudClock: $('hud-clock'),
      hudRecord: $('hud-record'),
      hudObjective: $('hud-objective'),
      reading: $('reading-panel'),
      readingTitle: $('reading-title'),
      readingIssuer: $('reading-issuer'),
      readingBody: $('reading-body'),
      readingStamp: $('reading-stamp'),
      clipboard: $('clipboard'),
      clipboardPaper: $('clipboard-paper'),
      title: $('title-screen'),
      titleIntro: $('title-intro'),
      titleWarning: $('title-warning'),
      titleFoot: $('title-foot'),
      archive: $('archive-screen'),
      archiveGrid: $('archive-grid'),
      archiveStats: $('archive-stats'),
      archiveFragments: $('archive-fragments'),
      jumpscare: $('jumpscare'),
      scareCanvas: $('scare-canvas'),
      scareCaption: $('scare-caption'),
      ending: $('ending-screen'),
      endingStamp: $('ending-stamp'),
      endingTitle: $('ending-title'),
      endingTime: $('ending-time'),
      endingLines: $('ending-lines'),
      endingEpilogue: $('ending-epilogue'),
      endingStats: $('ending-stats'),
      debugBadge: $('debug-badge'),
      debugPanel: $('debug-panel'),
    };

    this._toastTimer = null;
    this._clearTimer = null;
    this._scareRaf = 0;
    this._debugEnabled = false;
    this._clearArmed = false;
    this._lastPrompt = null;
    this._lastReadingKey = null;
    this._listeners = [];

    this._scareCtx = this.el.scareCanvas
      ? this.el.scareCanvas.getContext('2d', { willReadFrequently: true })
      : null;

    this._bindButtons();
    this._renderTitle();
  }

  // ==========================================================================
  // 绑定
  // ==========================================================================

  _listen(node, event, handler) {
    if (!node) return;
    node.addEventListener(event, handler);
    this._listeners.push([node, event, handler]);
  }

  _bindButtons() {
    const on = (id, fn) => this._listen($(id), 'click', fn);

    on('btn-start', () => this.onStart && this.onStart());
    on('btn-archive', () => this.onOpenArchive && this.onOpenArchive('title'));
    on('btn-ending-archive', () => this.onOpenArchive && this.onOpenArchive('ending'));
    on('btn-archive-close', () => this.onCloseArchive && this.onCloseArchive());
    on('btn-restart', () => this.onRestart && this.onRestart());
    on('btn-ending-title', () => this.onReturnTitle && this.onReturnTitle());

    on('btn-archive-clear', () => {
      const btn = $('btn-archive-clear');
      if (!this._clearArmed) {
        this._clearArmed = true;
        if (btn) btn.textContent = '确认清空？再点一次';
        if (this._clearTimer !== null) clearTimeout(this._clearTimer);
        this._clearTimer = setTimeout(() => {
          this._clearArmed = false;
          this._clearTimer = null;
          if (btn) btn.textContent = '清空图鉴存档';
        }, 3200);
        return;
      }
      this._clearArmed = false;
      if (this._clearTimer !== null) {
        clearTimeout(this._clearTimer);
        this._clearTimer = null;
      }
      if (btn) btn.textContent = '清空图鉴存档';
      if (this.onClearArchive) this.onClearArchive();
    });

    // 点击夹板背板或底部关闭按钮放下夹板
    this._listen(this.el.clipboard, 'click', (e) => {
      if (
        (e.target === this.el.clipboard || e.target?.id === 'btn-clipboard-close') &&
        this.onCloseClipboard
      ) {
        this.onCloseClipboard(true);
      }
    });
  }

  _renderTitle() {
    if (this.el.titleIntro) {
      this.el.titleIntro.innerHTML = GAME_META.intro
        .map((l) => `<div>${escapeHtml(l)}</div>`)
        .join('');
    }
    if (this.el.titleWarning) {
      this.el.titleWarning.textContent = GAME_META.warning;
    }
    if (this.el.titleFoot) {
      this.el.titleFoot.innerHTML =
        `${escapeHtml(GAME_META.edition)}　${escapeHtml(GAME_META.docNo)}<br />` +
        'WASD 走动　鼠标视角　E 交互　R 敲门　F 手电　B 拍打　Space 跺脚　Tab 抄表守则<br />' +
        '点击画面锁定视角（亦可按住左键拖拽环顾）　F9 开发者调试面板';
    }
  }

  // ==========================================================================
  // 屏幕切换
  // ==========================================================================

  showTitle(archiveData) {
    this._show(this.el.title);
    if (archiveData && this.el.titleFoot) {
      const count = getUnlockedSize(archiveData.unlocked);
      const total = archiveData.anomalies?.length ?? getDefaultAnomalyTotal();
      const extra =
        count > 0
          ? `<br />已收录异常档案 ${count} / ${total}　巡楼 ${archiveData.runs || 0} 次`
          : '';
      this._renderTitle();
      this.el.titleFoot.innerHTML += extra;
    }
  }

  hideTitle() {
    this._hide(this.el.title);
  }

  showArchive(data) {
    this._renderArchive(data);
    this._show(this.el.archive);
  }

  hideArchive() {
    this._hide(this.el.archive);
  }

  setGameHudVisible(v) {
    this._toggle(this.el.gameHud, v);
    this.setCrosshairVisible(v);
    if (!v) {
      this.setInteractPrompt(null);
      this.hideReading();
    }
  }

  setCrosshairVisible(v) {
    this._toggle(this.el.crosshair, v);
  }

  setPointerLocked(locked) {
    if (this.el.pointerHint) {
      this.el.pointerHint.classList.toggle('locked', !!locked);
    }
  }

  // ==========================================================================
  // 沉浸式 HUD
  // ==========================================================================

  updateHud({ floor, clock, recordLabel, signed, objective }) {
    if (this.el.hudFloor) this.el.hudFloor.textContent = `${floor}F / 7F`;
    if (this.el.hudClock) this.el.hudClock.textContent = `${GAME_META.stampDate}　${clock}`;
    if (this.el.hudRecord) {
      this.el.hudRecord.innerHTML = `本层记录单：<span class="val">${escapeHtml(recordLabel)}</span>`;
      this.el.hudRecord.classList.toggle('signed', !!signed);
    }
    if (this.el.hudObjective && objective !== undefined) {
      this.el.hudObjective.textContent = objective || '';
    }
  }

  setInteractPrompt(text) {
    if (!this.el.prompt) return;
    if (text === this._lastPrompt) return;
    this._lastPrompt = text;
    if (text) {
      this.el.prompt.textContent = text;
      this.el.prompt.classList.add('visible');
    } else {
      this.el.prompt.classList.remove('visible');
    }
  }

  // ==========================================================================
  // 准星聚焦纸面阅读
  // ==========================================================================

  showReading(data) {
    if (!this.el.reading || !data) return;
    const key = `${data.title}|${data.body}|${data.fake ? 1 : 0}|${data.stamp || ''}`;
    if (key !== this._lastReadingKey) {
      this._lastReadingKey = key;
      if (this.el.readingTitle) this.el.readingTitle.textContent = data.title || '';
      if (this.el.readingIssuer) this.el.readingIssuer.textContent = data.issuer || '';
      if (this.el.readingBody) this.el.readingBody.textContent = data.body || '';
      this.el.reading.classList.toggle('fake', !!data.fake);
      if (this.el.readingStamp) {
        if (data.stamp === 'black' || data.stamp === 'red') {
          this.el.readingStamp.textContent = '城南\n供电所';
          this.el.readingStamp.style.display = 'flex';
          this.el.readingStamp.style.whiteSpace = 'pre-line';
        } else {
          this.el.readingStamp.style.display = 'none';
        }
      }
    }
    this._show(this.el.reading);
  }

  hideReading() {
    this._hide(this.el.reading);
    this._lastReadingKey = null;
  }

  // ==========================================================================
  // 木夹板《供电所夜间抄表与巡楼守则》
  // ==========================================================================

  openClipboard(data) {
    if (!this.el.clipboardPaper || !data) return;
    const rules = data.rules || [];
    const notes = data.notes || [];
    const fragments = data.fragments || [];
    const unlockedCount = data.unlockedCount ?? 0;
    const total = data.total ?? getDefaultAnomalyTotal();

    const rulesHtml = rules
      .map(
        (r) =>
          `<div class="cb-rule"><div class="tag">${escapeHtml(r.tag)}【${escapeHtml(r.title)}】</div>` +
          `<div class="body">${escapeHtml(r.body)}</div>` +
          `<div class="keys">操作：${escapeHtml(r.keys)}</div></div>`
      )
      .join('');

    const notesHtml = notes.length
      ? notes
          .map(
            (n) =>
              `<div class="cb-note ${n.color === 'blue' ? 'blue' : 'red'}">「${escapeHtml(n.text)}」` +
              `<span class="who">——老周铅笔批注 · ${escapeHtml(n.name)}</span></div>`
          )
          .join('')
      : '<div class="cb-empty">（空白。老周还没在这块夹板上留下任何字。）</div>';

    const fragHtml = fragments.length
      ? fragments
          .map(
            (f) =>
              `<div class="cb-frag"><div class="t">${escapeHtml(f.title)}</div>` +
              `<div class="b">${escapeHtml(f.body)}</div></div>`
          )
          .join('')
      : '<div class="cb-empty">（尚未拼出任何碎片。）</div>';

    this.el.clipboardPaper.innerHTML =
      `<div class="cb-head"><h2>供电所夜间抄表与巡楼守则</h2>` +
      `<div class="sub">${escapeHtml(GAME_META.edition)}　${escapeHtml(GAME_META.docNo)}</div>` +
      `<div class="cb-progress">异常收集进度　${unlockedCount} / ${total}</div></div>` +
      rulesHtml +
      `<div class="cb-section-title">老周的红蓝铅笔批注</div>` +
      notesHtml +
      `<div class="cb-section-title">档案碎片</div>` +
      fragHtml +
      `<div class="cb-foot">` +
      `<button class="btn-paper" id="btn-clipboard-close">放下夹板 (Tab / Esc)</button>` +
      `<div>本所仅下发此铅印守则一份，别无补充</div></div>`;

    this.el.clipboardPaper.scrollTop = 0;
    this._show(this.el.clipboard);
  }

  closeClipboard() {
    this._hide(this.el.clipboard);
  }

  isClipboardOpen() {
    return !!(this.el.clipboard && !this.el.clipboard.classList.contains('hidden'));
  }

  // ==========================================================================
  // 异常档案簿
  // ==========================================================================

  _renderArchive(data) {
    if (!data) return;
    const unlockedSet = data.unlocked instanceof Set ? data.unlocked : new Set(data.unlocked || []);
    const anomalies = data.anomalies || [];
    const total = anomalies.length || getDefaultAnomalyTotal();

    if (this.el.archiveStats) {
      const best =
        data.best === 'true'
          ? '真结局《404 结案》'
          : data.best === 'normal'
            ? '普通结局《侥幸下班》'
            : '尚未通关';
      this.el.archiveStats.innerHTML =
        `已收录 <b>${unlockedSet.size} / ${total}</b> 种异常　·　` +
        `巡楼 <b>${data.runs || 0}</b> 次　·　处决 <b>${data.deaths || 0}</b> 次　·　最佳结局：<b>${best}</b><br />` +
        `集齐 <b>${data.threshold ?? 5}</b> 种以上异常档案并抵达 7F，可触发真结局《404 结案》。`;
    }

    if (this.el.archiveGrid) {
      this.el.archiveGrid.innerHTML = anomalies
        .map((a, idx) => {
          const got = unlockedSet.has(a.id);
          if (!got) {
            return (
              `<div class="arc-card locked"><div class="h"><span class="n">？？？</span>` +
              `<span class="k">${escapeHtml(a.klass)} 类</span></div>` +
              `<div class="d">未收录。在巡楼中识破并正确应对该异常，或在处决后解锁红笔批注。</div></div>`
            );
          }
          const note = data.notes ? data.notes[a.id] : null;
          return (
            `<div class="arc-card"><div class="h"><span class="n">${idx + 1}. ${escapeHtml(a.name)}</span>` +
            `<span class="k">${escapeHtml(a.klass)} 类</span></div>` +
            `<div class="d">${escapeHtml(a.desc)}</div>` +
            (note ? `<div class="note">「${escapeHtml(note.text)}」</div>` : '') +
            `<div class="hint">应对：${escapeHtml(a.hint)}</div></div>`
          );
        })
        .join('');
    }

    if (this.el.archiveFragments) {
      const gotIds = new Set((data.fragments || []).map((f) => f.id));
      const allFragments = data.allFragments || STORY_FRAGMENTS;
      this.el.archiveFragments.innerHTML = allFragments
        .map((f) => {
          if (!gotIds.has(f.id)) {
            return `<div class="arc-card locked" style="margin-bottom:8px"><div class="d">碎片未拼出 —— 继续收集异常档案。</div></div>`;
          }
          return (
            `<div class="arc-card" style="margin-bottom:8px"><div class="h"><span class="n">${escapeHtml(f.title)}</span></div>` +
            `<div class="d">${escapeHtml(f.body)}</div></div>`
          );
        })
        .join('');
    }
  }

  // ==========================================================================
  // 1.5 秒回煞处决：程序化像素戏装特写
  // ==========================================================================

  showJumpscare(info) {
    if (this.el.scareCaption) {
      const reason = escapeHtml(info?.reason || '你触犯了抄表守则。');
      const noteText = info?.note?.text ? escapeHtml(info.note.text) : '';
      this.el.scareCaption.innerHTML = noteText
        ? `${reason}<br /><span style="color:#e2b857">夹板已解锁红笔批注：「${noteText}」</span>`
        : reason;
    }
    this._show(this.el.jumpscare);
    this._startScareLoop();
  }

  hideJumpscare() {
    this._hide(this.el.jumpscare);
    if (this._scareRaf) {
      cancelAnimationFrame(this._scareRaf);
      this._scareRaf = 0;
    }
  }

  _startScareLoop() {
    if (!this._scareCtx) return;
    if (this._scareRaf) cancelAnimationFrame(this._scareRaf);
    const loop = (now) => {
      this._drawOperaFace(now);
      this._scareRaf = requestAnimationFrame(loop);
    };
    this._scareRaf = requestAnimationFrame(loop);
  }

  /** 96×96 程序化像素：苍白戏装旦角贴脸凝视 */
  _drawOperaFace(now) {
    const ctx = this._scareCtx;
    const W = 96;
    const H = 96;
    const t = now * 0.001;
    const jx = Math.round(Math.sin(t * 37) * 1.4);
    const jy = Math.round(Math.cos(t * 29) * 1.4);

    ctx.fillStyle = '#0a0203';
    ctx.fillRect(0, 0, W, H);

    // 背景血光脉冲
    const pulse = 24 + Math.round(18 * Math.abs(Math.sin(t * 6)));
    ctx.fillStyle = `rgb(${pulse + 26},${Math.round(pulse * 0.18)},${Math.round(pulse * 0.16)})`;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(jx, jy);

    const px = (x, y, w, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };

    // 黑发 / 片子（旦角贴鬓）
    px(20, 12, 56, 20, '#0d0b0c');
    px(16, 20, 8, 46, '#0d0b0c');
    px(72, 20, 8, 46, '#0d0b0c');

    // 红头面 / 额饰
    px(26, 8, 44, 8, '#7d1a18');
    px(30, 4, 36, 6, '#a3241f');
    px(44, 0, 8, 8, '#c9302a');
    px(28, 10, 6, 5, '#e0b64a');
    px(62, 10, 6, 5, '#e0b64a');
    px(46, 6, 4, 4, '#e8d089');

    // 苍白脸
    px(24, 22, 48, 52, '#ded6c2');
    px(22, 30, 52, 34, '#e6dfcd');
    px(26, 70, 44, 10, '#d3cab4');

    // 阴影 / 颊凹
    px(24, 44, 5, 22, '#b9b09a');
    px(67, 44, 5, 22, '#b9b09a');
    px(30, 62, 36, 4, '#c6bda6');

    // 眼窝（焦黑空洞）
    px(30, 36, 15, 11, '#0b0a0a');
    px(51, 36, 15, 11, '#0b0a0a');
    px(28, 38, 3, 7, '#0b0a0a');
    px(65, 38, 3, 7, '#0b0a0a');

    // 惨白瞳孔针尖（随时间微动，凝视感）
    const ex = Math.round(Math.sin(t * 2.2) * 2);
    px(35 + ex, 40, 3, 3, '#f2efe4');
    px(56 + ex, 40, 3, 3, '#f2efe4');

    // 吊眉（戏妆）
    px(28, 31, 17, 3, '#171414');
    px(51, 31, 17, 3, '#171414');
    px(43, 29, 3, 3, '#171414');
    px(50, 29, 3, 3, '#171414');

    // 鼻
    px(46, 46, 4, 12, '#c2b9a2');
    px(44, 56, 8, 3, '#a89e88');

    // 张开的口（暗红）
    px(40, 62, 16, 12, '#2a0708');
    px(42, 64, 12, 8, '#4a0d0e');
    px(44, 70, 8, 3, '#1a0405');

    // 唇红（戏妆残红）
    px(38, 60, 20, 3, '#8e1c1c');
    px(38, 73, 20, 3, '#6d1414');

    // 血痕自眼下垂
    px(34, 47, 3, 16, '#7d1a18');
    px(59, 47, 3, 20, '#7d1a18');
    px(35, 60, 2, 8, '#5c1211');

    // 戏服领口（暗红）
    px(18, 80, 60, 16, '#4a0f12');
    px(26, 84, 44, 12, '#611418');
    px(44, 82, 8, 14, '#8a1d20');
    px(30, 88, 5, 5, '#d8b24a');
    px(60, 88, 5, 5, '#d8b24a');

    ctx.restore();

    // 水平撕裂条（像素故障）
    for (let i = 0; i < 4; i++) {
      const y = Math.min(H - 3, Math.floor((t * 40 + i * 23) % H));
      const shift = Math.round(Math.sin(t * 13 + i) * 6);
      const slice = ctx.getImageData(0, y, W, 3);
      ctx.putImageData(slice, shift, y);
    }
  }

  // ==========================================================================
  // 双结局演出
  // ==========================================================================

  showEnding(payload) {
    if (!payload) return;
    const { ending, kind, unlockedCount, threshold, deaths, maxFloor, fragments } = payload;
    const totalAnomalies = payload.total ?? getDefaultAnomalyTotal();
    const totalFragments = payload.totalFragments ?? STORY_FRAGMENTS.length;
    const fragCount = Array.isArray(fragments) ? fragments.length : 0;

    if (this.el.ending) this.el.ending.classList.toggle('true-end', kind === 'true');
    if (this.el.endingStamp) this.el.endingStamp.textContent = ending?.stamp || '';
    if (this.el.endingTitle) this.el.endingTitle.textContent = ending?.title || '';
    if (this.el.endingTime) {
      this.el.endingTime.textContent = `${GAME_META.stampDate}　${ending?.time || '06:00'}　天光`;
    }
    if (this.el.endingLines) {
      this.el.endingLines.innerHTML = (ending?.lines || [])
        .map((l) => `<p>${escapeHtml(l)}</p>`)
        .join('');
    }
    if (this.el.endingEpilogue) this.el.endingEpilogue.textContent = ending?.epilogue || '';
    if (this.el.endingStats) {
      this.el.endingStats.innerHTML =
        `异常档案 <b>${unlockedCount ?? 0} / ${totalAnomalies}</b>（真结局需 ≥ ${threshold ?? 5}）　·　` +
        `抵达楼层 <b>${maxFloor ?? 7}F</b>　·　本局处决 <b>${deaths ?? 0}</b> 次　·　` +
        `剧情碎片 <b>${fragCount} / ${totalFragments}</b><br />` +
        (kind === 'true'
          ? '你把四条供词抄进了记录单。备注栏没有空白。'
          : '图鉴跨周目保留。继续收集异常档案，揭开中元节火灾的瞒报链。');
    }
    this._show(this.el.ending);
  }

  hideEnding() {
    this._hide(this.el.ending);
  }

  // ==========================================================================
  // 调试面板（F9）
  // ==========================================================================

  setDebugEnabled(v) {
    this._debugEnabled = !!v;
    this._toggle(this.el.debugPanel, this._debugEnabled);
    this._toggle(this.el.debugBadge, this._debugEnabled);
    return this._debugEnabled;
  }

  isDebugEnabled() {
    return this._debugEnabled;
  }

  updateDebug(fields) {
    if (!this._debugEnabled) return;
    for (const [id, value] of Object.entries(fields)) {
      const node = $(id);
      if (!node) continue;
      if (typeof value === 'object' && value !== null) {
        node.textContent = value.text;
        node.className = `status-val ${value.cls || ''}`.trim();
      } else {
        node.textContent = value;
      }
    }
  }

  // ==========================================================================
  // Toast
  // ==========================================================================

  toast(message, isAlert = false, durationMs = 2600) {
    if (!this.el.toast) return;
    this.el.toast.textContent = message;
    this.el.toast.classList.toggle('alert', isAlert);
    this.el.toast.classList.add('visible');
    if (this._toastTimer !== null) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.toast.classList.remove('visible');
      this._toastTimer = null;
    }, durationMs);
  }

  clearToast() {
    if (this._toastTimer !== null) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this.el.toast) this.el.toast.classList.remove('visible');
  }

  // ==========================================================================
  // 内部工具
  // ==========================================================================

  _show(node) {
    if (node) node.classList.remove('hidden');
  }

  _hide(node) {
    if (node) node.classList.add('hidden');
  }

  _toggle(node, visible) {
    if (!node) return;
    node.classList.toggle('hidden', !visible);
  }

  dispose() {
    if (this._toastTimer !== null) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this._clearTimer !== null) {
      clearTimeout(this._clearTimer);
      this._clearTimer = null;
    }
    if (this._scareRaf) {
      cancelAnimationFrame(this._scareRaf);
      this._scareRaf = 0;
    }
    for (const [node, event, handler] of this._listeners) {
      node.removeEventListener(event, handler);
    }
    this._listeners.length = 0;
  }
}

export default UIManager;
