import {
  ANOMALIES,
  TOTAL_ANOMALIES,
  getAnomaly,
  getFloorPlan,
  pickAnomalyForFloor,
  NORMAL_NOTICES,
  FAKE_NOTICES,
  POSTER_TEXT,
  LAO_ZHOU_NOTES,
  GENERIC_DEATH_NOTE,
  STORY_FRAGMENTS,
  RULES,
  ENDINGS,
  TRUE_ENDING_THRESHOLD,
  loadArchive,
  saveArchive,
  clearArchive as clearStoredArchive,
} from '../config/rulesAndAnomalies.js';

// ============================================================================
// 幸福里 404 · AnomalyManager
// Step 4: 楼层状态机（1F → 7F）+ 电表两段交互 + 实时违规判官
//         + 1.5 秒回煞处决演出 + 双结局结算 + localStorage 异常图鉴
// --------------------------------------------------------------
// 判官直接读取 PlayerController.getSensorState() 与 LightingSystem.flashlightOn，
// 不重复实现移动/视角逻辑；视觉注入全部委托 CorridorScene / LightingSystem。
// ============================================================================

const UNIT_CODES = ['01', '02', '03', '04'];

/** 电表记录单三态 */
export const RECORD_STATE = {
  UNOPENED: 'unopened',
  INSPECTED: 'inspected',
  SIGNED: 'signed',
};

const EXECUTION_SECONDS = 1.5;
const PENALTY_SECONDS = 1.1;

/** 走廊深处的禁忌触发线（踏入走廊后即亮红灯 / 起戏腔，早于电表箱射线可达距离） */
const RED_LIGHT_TRIGGER_Z = -2.5;
const OPERA_TRIGGER_Z = -2.2;
const RED_LIGHT_MAX_ANGULAR_SPEED = 0.85;

export class AnomalyManager {
  constructor({
    corridor,
    lighting,
    player,
    audio,
    pixelRenderer,
    onToast = null,
    onFloorChange = null,
    onRecordChange = null,
    onObjective = null,
    onJumpscareStart = null,
    onJumpscareEnd = null,
    onEnding = null,
    onArchiveUnlock = null,
    onStoryNote = null,
  }) {
    this.corridor = corridor;
    this.lighting = lighting;
    this.player = player;
    this.audio = audio;
    this.pixelRenderer = pixelRenderer;

    this.onToast = onToast;
    this.onFloorChange = onFloorChange;
    this.onRecordChange = onRecordChange;
    this.onObjective = onObjective;
    this.onJumpscareStart = onJumpscareStart;
    this.onJumpscareEnd = onJumpscareEnd;
    this.onEnding = onEnding;
    this.onArchiveUnlock = onArchiveUnlock;
    this.onStoryNote = onStoryNote;

    // ---- 存档（跨周目保留图鉴） ----
    this.archive = loadArchive();

    // ---- 本局状态 ----
    this.floor = 1;
    this.maxFloor = 1;
    this.floorElapsed = 0;
    this.anomalyId = 1;
    this.settlement = 'normal';
    this.recordState = RECORD_STATE.UNOPENED;
    this.hasInspected = false;
    this.usedIds = new Set();
    this.taboo = null;
    this.ledUnit = '02';
    this.operaPlaying = false;
    this.runActive = false;
    this.runDeaths = 0;
    this.runUnlocked = new Set();

    // ---- 演出状态 ----
    this.execution = null; // { t, duration, info }
    this.penalty = null; // { t, duration }
    this.arcCooldown = 1.4;
    this.coughTimer = null;

    // ---- 纸面内容（每层随机） ----
    this.normalNotice = NORMAL_NOTICES[0];
    this.fakeNotice = FAKE_NOTICES[0];

    // ---- 合并式楼层反馈（由 main 一次性 drain 成单条 toast） ----
    this.notices = [];
    this._lastObjectiveText = null;
  }

  /** 压入一条楼层反馈，等待 main 合并显示 */
  _notice(msg) {
    if (msg) this.notices.push(msg);
  }

  /** 取出并清空待显示反馈 */
  drainNotices() {
    const list = this.notices.slice();
    this.notices.length = 0;
    return list;
  }

  // ==========================================================================
  // 生命周期
  // ==========================================================================

  /** 开始新周目（保留图鉴） */
  startRun() {
    this.archive.runs += 1;
    saveArchive(this.archive);

    this.floor = 1;
    this.maxFloor = 1;
    this.usedIds = new Set();
    this.runDeaths = 0;
    this.runUnlocked = new Set();
    this.execution = null;
    this.penalty = null;
    this.runActive = true;
    this.stopOpera();
    this.beginFloor(1);
  }

  /** 进入指定楼层：抽异常 → 注入视觉 → 重置记录单与禁忌计时 */
  beginFloor(floor, { silentNotice = false } = {}) {
    const prevReachedMax = Math.max(this.maxFloor, this.archive.maxFloor || 1);
    this.floor = floor;
    this.maxFloor = Math.max(this.maxFloor, floor);
    if (floor > (this.archive.maxFloor || 1)) {
      this.archive.maxFloor = floor;
      saveArchive(this.archive);
    }
    this.floorElapsed = 0;
    this.recordState = RECORD_STATE.UNOPENED;
    this.hasInspected = false;
    this.execution = null;
    this.penalty = null;
    this.arcCooldown = 1.4;
    this._lastObjectiveText = null;
    this._clearCough();

    this.corridor.setMeterBoxOpen(false);
    this.stopOpera();

    // 纸面内容随机
    this.normalNotice = NORMAL_NOTICES[Math.floor(Math.random() * NORMAL_NOTICES.length)];
    this.fakeNotice = FAKE_NOTICES[Math.floor(Math.random() * FAKE_NOTICES.length)];

    // 不重复加权抽取
    const id = pickAnomalyForFloor(floor, this.usedIds);
    if (id !== 1) this.usedIds.add(id);
    this._applyAnomaly(id);

    this.player.respawn();

    const plan = getFloorPlan(floor);
    if (!silentNotice) {
      this._notice(`── ${floor}F · ${plan.label} ──`);
    }
    if (this.onFloorChange) {
      this.onFloorChange({ floor, plan, anomalyId: id, settlement: this.settlement });
    }
    if (this.onRecordChange) this.onRecordChange(this.recordState);
    this._emitObjective();

    // 4F 必附老周字条（首次抵达 4F 时弹出提示并持久收录于夹板/档案）
    if (plan.storyNote && prevReachedMax < 4) {
      const frag = STORY_FRAGMENTS.find((f) => f.floor === 4);
      if (frag && this.onStoryNote) this.onStoryNote(frag);
    }
  }

  /**
   * 注入指定异常的视觉 / 灯光 / 禁忌计时（beginFloor 与 F9 调试共用）。
   * @param {number} id
   */
  _applyAnomaly(id) {
    const def = getAnomaly(id);
    this.anomalyId = id;
    this.settlement = def.settlement;
    this.recordState = RECORD_STATE.UNOPENED;
    this.hasInspected = false;
    this.arcCooldown = 1.4;
    this._lastObjectiveText = null;
    this._clearCough();
    this.corridor.setMeterBoxOpen(false);
    this.stopOpera();

    if (id === 9) {
      this.fakeNotice = FAKE_NOTICES[Math.floor(Math.random() * FAKE_NOTICES.length)];
    }

    // 视觉注入顺序：先楼层号 → 再异常 → 最后灯光覆盖
    this.corridor.setFloorNumber(this.floor);
    this.corridor.setAnomaly(id);

    if (id === 12) {
      this.ledUnit = UNIT_CODES[Math.floor(Math.random() * UNIT_CODES.length)];
      this.corridor.setMeterLedUnit(this.ledUnit);
      this.lighting.setMode('blackout');
      this.taboo = { phase: 'search', t: 0 };
    } else if (id === 10 || id === 11) {
      this.lighting.setMode('yellow');
      this.taboo = { phase: 'dormant', t: 0 };
    } else {
      this.lighting.setMode('yellow');
      this.taboo = null;
    }
  }

  /** 清空跨周目图鉴存档（供 UIManager / main 调用，避免直接改写 manager.archive） */
  clearArchive() {
    clearStoredArchive();
    this.archive = { unlocked: [], runs: 0, deaths: 0, best: null, maxFloor: 1 };
    this.runUnlocked = new Set();
    if (!this.runActive) this.maxFloor = 1;
    return this.getArchiveData();
  }

  /** clearArchive 别名 */
  resetArchive() {
    return this.clearArchive();
  }

  /** 异常总数（不含正常层，对应 GDD 12 种异常） */
  getTotalAnomalies() {
    return TOTAL_ANOMALIES;
  }

  /** F9 调试：强制切换本层异常（保留当前楼层与图鉴） */
  debugForceAnomaly(id) {
    this.execution = null;
    this.penalty = null;
    this._applyAnomaly(id);
    if (this.onRecordChange) this.onRecordChange(this.recordState);
    this._emitObjective();
    this._toast(`[调试] 强制异常 ${id}：${getAnomaly(id).name}`, false, 2200);
  }

  dispose() {
    this._clearCough();
    this.stopOpera();
  }

  // ==========================================================================
  // 每帧判官
  // ==========================================================================

  update(dt, now) {
    // ---- 处决演出优先 ----
    if (this.execution) {
      this.execution.t += dt;
      // 灯光骤灭再亮起 + 故障撕裂拉满
      this.pixelRenderer.setGlitch(0.95);
      this.pixelRenderer.setRedTint(0.55 + 0.45 * Math.abs(Math.sin(now * 0.02)));
      if (this.execution.t >= this.execution.duration) {
        const info = this.execution.info;
        this.execution = null;
        this.pixelRenderer.setGlitch(0);
        this.pixelRenderer.setRedTint(0);
        if (this.onJumpscareEnd) this.onJumpscareEnd(info);
        this._wakeAtFirstFloor();
      }
      return;
    }

    // ---- 非致命惩罚爆闪 ----
    if (this.penalty) {
      this.penalty.t += dt;
      const k = 1 - Math.min(1, this.penalty.t / this.penalty.duration);
      this.pixelRenderer.setGlitch(0.7 * k);
      this.pixelRenderer.setRedTint(0.5 * k);
      if (this.penalty.t >= this.penalty.duration) {
        this.penalty = null;
        this.pixelRenderer.setGlitch(0);
        this.pixelRenderer.setRedTint(0);
      }
      return;
    }

    if (!this.runActive) return;

    this.floorElapsed += dt;
    const sensor = this.player.getSensorState();

    // ---- 守则三 / 四 / 五 实时判官 ----
    if (this.anomalyId === 10) this._judgeRedLight(dt, sensor);
    else if (this.anomalyId === 11) this._judgeOpera(dt, sensor);

    // ---- 异常 4：靠近 04 门缝鬼手 1.15m 内 → 砸门处决 ----
    if (this.anomalyId === 4) {
      const door = this.corridor.getInteractables().doors['04'];
      if (door) {
        const d = Math.hypot(sensor.x - door.center.x, sensor.z - door.center.z);
        if (d < getAnomaly(4).lethalProximity) {
          this._execute('你贴到了四〇四的门缝上。里面的手扣住了门框——然后砸了下来。', 4);
          return;
        }
      }
    }

    // ---- 异常 7：开箱疯转电弧音效节流 ----
    if (this.anomalyId === 7 && this.corridor.isMeterBoxOpen()) {
      this.arcCooldown -= dt;
      if (this.arcCooldown <= 0) {
        this.audio.playElectricArc();
        this.arcCooldown = 1.8 + Math.random() * 1.9;
      }
    }

    // ---- 5~6F 高压期：手电偶发接触不良 ----
    if (this.floor >= 5 && this.lighting.flashlightOn && Math.random() < 0.0022) {
      this.lighting.tapFlicker(0.55 + Math.random() * 0.35);
    }
  }

  /** 守则三【异常 10】血色声控灯：宽限 → 屏息 5 秒 → 跺脚净化 */
  _judgeRedLight(dt, sensor) {
    const t = this.taboo;
    if (!t) return;
    const def = getAnomaly(10);

    if (t.phase === 'dormant') {
      if (sensor.z > RED_LIGHT_TRIGGER_Z) {
        this.lighting.setMode('red');
        t.phase = 'grace';
        t.t = def.graceSeconds;
        this._toast('头顶白炽灯「啪」地爆成暗红——守则三：立刻关手电，站定不动！', true, 3200);
        this._emitObjective();
      }
      return;
    }

    if (t.phase === 'grace') {
      t.t -= dt;
      if (t.t <= 0) {
        t.phase = 'hold';
        t.t = def.holdSeconds;
        this._toast('红光在点名……屏息，别动，别转头。', true, 2200);
        this._emitObjective();
      } else {
        this._emitObjective();
      }
      return;
    }

    if (t.phase === 'hold') {
      // 宽限期后：开手电、移动或大幅转动视角即处决
      if (this.lighting.flashlightOn) {
        this._execute('红光之下你开着手电。光即是眼——它顺着光看见了你。', 10);
        return;
      }
      if (!sensor.isStill) {
        this._execute('红光之下你动了。动即是名——它把你的名字记进了台账。', 10);
        return;
      }
      if ((sensor.angularSpeed || 0) > RED_LIGHT_MAX_ANGULAR_SPEED) {
        this._execute('红光之下你转动了视线。动即是名——它察觉到了你的目光。', 10);
        return;
      }
      t.t -= dt;
      if (t.t <= 0) {
        t.phase = 'purified';
        this.lighting.setMode('off');
        const isNew = this.unlockAnomaly(10);
        this._toast(
          `红光自行熄灭了。用力跺脚（Space）震亮黄灯。${isNew ? '（档案已收录）' : ''}`,
          false,
          3200
        );
        this._emitObjective();
      } else {
        this._emitObjective();
      }
      return;
    }
    // purified：等待跺脚；cleared：转正常层结算
  }

  /** 守则四【异常 11】夜半旦角戏腔：宽限 → 持续低头且不回头 */
  _judgeOpera(dt, sensor) {
    const t = this.taboo;
    if (!t) return;
    const def = getAnomaly(11);

    if (t.phase === 'dormant') {
      if (sensor.z > OPERA_TRIGGER_Z) {
        this.startOpera();
        t.phase = 'grace';
        t.t = def.graceSeconds;
        this._toast('沙沙的戏曲声自远而近——守则四：低头看地砖，严禁回头！', true, 3200);
        this._emitObjective();
      }
      return;
    }

    if (t.phase === 'grace') {
      t.t -= dt;
      if (t.t <= 0) {
        t.phase = 'hold';
        this._toast('身后传来绣花鞋碎步声。低头，别抬头，别回头。', true, 2600);
        this._emitObjective();
      } else {
        this._emitObjective();
      }
      return;
    }

    if (t.phase === 'hold') {
      if (sensor.isLookingBack) {
        this._execute('你回头了。她只在抬头的人脸上认人——现在她认得你了。', 11);
        return;
      }
      if (!sensor.isLookingDown) {
        this._execute('你抬起了头。戏腔戛然而止，一张苍白的戏装脸贴在你面前。', 11);
        return;
      }
    }
  }

  // ==========================================================================
  // 交互：E 电表箱两段 / R 敲门 / Space 跺脚 / F 手电
  // ==========================================================================

  /** 中心准星对准电表箱按 E：第一次开箱查表，第二次签字画勾 */
  handleMeterBox() {
    if (this.execution || this.penalty || !this.runActive) return;

    // 守则四：戏曲层不准抄表
    if (this.anomalyId === 11) {
      this._toast('戏腔未歇，此刻不宜抄表。低头，径直走上楼。', true, 2400);
      return;
    }

    // 守则三：红灯层未净化完成前不得抄表/签字
    if (this.anomalyId === 10 && this.taboo && this.taboo.phase !== 'cleared') {
      const phase = this.taboo.phase;
      if (phase === 'hold') {
        this._execute('红光之下你伸手碰了电表箱。动即是名——它把你的名字记进了台账。', 10);
        return;
      }
      if (phase === 'grace') {
        this._toast('血红灯光已亮！别管电表箱，立刻按 F 关手电站定！', true, 2600);
        return;
      }
      if (phase === 'purified') {
        this._toast('红光虽灭，楼道尚暗——先按 Space 跺脚震亮黄灯再抄表签字！', true, 2800);
        return;
      }
    }

    // 已签字画勾的楼层不再降级为「已开箱」，避免误按 E 导致白白重来
    if (this.recordState === RECORD_STATE.SIGNED) {
      if (this.corridor.isMeterBoxOpen()) {
        this.corridor.setMeterBoxOpen(false);
        this.audio.playMeterBoxToggle(false);
      }
      this._toast('本层记录单已签字画勾 ✓，请直接走上行楼梯。', false, 2200);
      return;
    }

    if (!this.corridor.isMeterBoxOpen()) {
      this.corridor.setMeterBoxOpen(true);
      this.audio.playMeterBoxToggle(true);
      this.recordState = RECORD_STATE.INSPECTED;
      this.hasInspected = true;

      if (this.anomalyId === 7) {
        this.audio.playElectricArc();
        this._toast('〇三户铝盘疯转，读数跳成 0404.4，蓝白电弧迸溅！严禁签字！', true, 3200);
      } else if (this.anomalyId === 8) {
        this._toast('四块表玻璃布满纸灰、全部倒转。箱门内侧一行红字：老周已经签过名了。', true, 3400);
      } else if (this.anomalyId === 12) {
        if (this.taboo) this.taboo.phase = 'identified';
        this._toast(`整层死寂。只有 ${this.ledUnit} 户电表还亮着红色指示灯。`, true, 3200);
      } else {
        this._toast('01~04 户机械电表均缓慢正转，读数与台账相符。', false, 2200);
      }

      if (this.onRecordChange) this.onRecordChange(this.recordState);
      this._emitObjective();
      return;
    }

    // 箱已开 → 第二次 E = 签字
    this._attemptSign();
  }

  _attemptSign() {
    const def = getAnomaly(this.anomalyId);

    // 正常层 / 已净化的红灯层
    if (this.settlement === 'normal') {
      this.recordState = RECORD_STATE.SIGNED;
      this.audio.playSignCheck();
      this.corridor.setMeterBoxOpen(false);
      this.audio.playMeterBoxToggle(false);
      this._toast('记录单已签字画勾 ✓　由走廊尽头上行楼梯前往上一层。', false, 2800);
      if (this.onRecordChange) this.onRecordChange(this.recordState);
      this._emitObjective();
      return;
    }

    // 致命签字：疯转 / 倒转 / 黑章假通知
    if (def.lethalOnSign) {
      const reasons = {
        7: '你在疯转的电表下签了字。铝盘归零的重锤声里，这笔账记到了你名下。',
        8: '你在倒转的电表下签了字。箱门内侧那行红字亮起来——轮到你了。',
        9: '你照黑章《补充通知》签了字。黑章不是公章，是回执：收讫，不退。',
      };
      this._execute(reasons[this.anomalyId] || '你在异常层签了字。', this.anomalyId);
      return;
    }

    // 停电层切勿抄表
    if (this.anomalyId === 12) {
      this._execute('停电层你抄了表签了字。她的名字，从此换成了你的。', 12);
      return;
    }

    // 其余退避型异常误签字 → 非致命惩罚，重置 1F
    this._penaltyReset('你在异常层签了字。夹板上的勾被红笔划掉——回到一楼重来。');
  }

  /** 中心准星对准某户防盗门按 R */
  handleKnock(unitLabel) {
    if (this.execution || this.penalty || !this.runActive) return;

    // 守则三屏息期敲门属于大动作发声 → 处决
    if (this.anomalyId === 10 && this.taboo && this.taboo.phase === 'hold') {
      this._execute('红光之下你敲响了房门。动即是名——它循着敲门声找到了你。', 10);
      return;
    }

    // 守则五【异常 12】断电核验
    if (this.anomalyId === 12) {
      if (!this.hasInspected) {
        this._toast('还没核对电表。先开电表箱，看清是哪一户亮着红色指示灯。', true, 2800);
        return;
      }
      if (this.taboo && this.taboo.phase === 'verified') {
        this._toast('已听见门内咳嗽应答，切勿停留，立即走下行楼梯！', true, 2400);
        return;
      }
      if (this.coughTimer !== null) {
        this._toast('正在等待门内应答……', false, 1200);
        return;
      }
      if (unitLabel !== this.ledUnit) {
        this._execute(
          `你敲了 ${unitLabel} 户的门。敲错门，等同于替她点了别人的名——门内没有咳嗽，只有指甲刮擦木板的声音。`,
          12
        );
        return;
      }
      this.audio.playKnockDoor();
      this._toast(`礼貌敲门三下……（${unitLabel} 户）`, false, 1600);
      this._clearCough();
      this.coughTimer = setTimeout(() => {
        this.coughTimer = null;
        if (!this.runActive || this.execution || this.penalty || this.anomalyId !== 12) return;
        this.audio.playCoughBehindDoor();
        if (this.taboo) this.taboo.phase = 'verified';
        this._toast('门内传来苍老压抑的干咳声。即刻转身下楼，切勿抄表。', true, 3000);
        this._emitObjective();
      }, 900);
      return;
    }

    // 异常 4：敲 04 户门 = 作死
    if (this.anomalyId === 4 && unitLabel === '04') {
      this._execute('你敲了四〇四的门。门缝里的手指松开门框，转而扣住了你的手腕。', 4);
      return;
    }

    // 其余层礼貌敲门：无核验意义，仅回声
    this.audio.playKnockDoor();
    this._toast(`礼貌敲门三下……（${unitLabel} 户）门内没有应答。`, false, 2000);
  }

  /** Space 跺脚 */
  handleStomp() {
    if (this.execution || this.penalty || !this.runActive) return;

    if (this.anomalyId === 10 && this.taboo) {
      if (this.taboo.phase === 'hold') {
        this.audio.playStomp();
        this._execute('红光之下你用力跺了脚。动即是名——它听见了你的声音。', 10);
        return;
      }
      if (this.taboo.phase === 'grace') {
        this.audio.playStomp();
        this._toast('血红灯光下跺脚无效。关手电，站定，等它自己灭。', true, 2400);
        return;
      }
    }

    this.audio.playStomp();
    const hit = this.lighting.stomp();

    if (this.anomalyId === 10 && this.taboo && this.taboo.phase === 'purified') {
      this.taboo.phase = 'cleared';
      this.settlement = 'normal';
      if (hit !== 'yellow') this.lighting.setMode('yellow');
      this._toast('黄灯重新亮起。本层已净化——可以正常查表、签字、上楼。', false, 3000);
      this._emitObjective();
      return;
    }

    if (hit === 'blackout') {
      this._toast('跺脚回音空荡——整层停电，声控灯毫无反应。', true, 2400);
    } else if (hit === 'red') {
      this._toast('血红灯光下跺脚无效。', true, 1800);
    } else {
      this._toast('跺脚震亮声控黄灯（8 秒后自动熄灭）。', false, 1600);
    }
  }

  /** F 手电开关 */
  handleFlashlightToggle() {
    if (this.execution || this.penalty || !this.runActive) return;
    this.lighting.toggleFlashlight({ announce: true });
    this.audio.playFlashlightClick();
  }

  /** B 拍打手电 */
  handleTapFlicker() {
    if (this.execution || this.penalty || !this.runActive) return;
    this.lighting.tapFlicker(0.9);
    this.lighting.setFlashlight(true, { announce: false });
    this.audio.playFlashlightClick();
    this._toast('用力拍了下发黄的手电筒——接触不良微闪。', false, 1600);
  }

  // ==========================================================================
  // 楼层结算（接 PlayerController.onStairTransition）
  // ==========================================================================

  handleStairTransition(direction) {
    if (this.execution || this.penalty || !this.runActive) return;

    const signed = this.recordState === RECORD_STATE.SIGNED;

    // ---- 7F 终局核验层 ----
    if (this.floor >= 7) {
      if (direction === 'up' && signed) {
        this._finishRun();
        return;
      }
      this._penaltyReset('顶层总表还没核销签字。天光未亮，你还不能走——回到一楼重来。');
      return;
    }

    // ---- 守则四：戏曲层低头直接上楼 ----
    if (this.settlement === 'opera') {
      if (direction === 'up') {
        // 帧序兜底：player.update() 早于 manager.update() 触发传送，此处复核是否抬头/回头
        if (this.taboo && this.taboo.phase === 'hold') {
          const sensor = this.player.getSensorState();
          if (sensor.isLookingBack) {
            this._execute('踏上楼梯的一瞬你回头了。她只在抬头的人脸上认人——现在她认得你了。', 11);
            return;
          }
          if (!sensor.isLookingDown) {
            this._execute('踏上楼梯的一瞬你抬起了头。戏腔戛然而止，一张苍白的戏装脸贴在你面前。', 11);
            return;
          }
        }
        this.unlockAnomaly(11);
        this.stopOpera();
        this._advanceFloor('你低着头走上楼。戏腔在身后散成了沙沙的底噪。');
      } else if (this.taboo && this.taboo.phase !== 'dormant') {
        this._execute('你退进了下行楼梯——绣花鞋的碎步声就在你身后半步。', 11);
      } else {
        this._penaltyReset('尚未巡视本层就退下了楼梯。声控灯剧烈爆闪，墙面喷漆冷酷变回 1F。');
      }
      return;
    }

    // ---- 守则五：停电核验后下楼 ----
    if (this.settlement === 'blackout') {
      if (direction === 'up') {
        this._execute('停电层你强行上了楼。黑暗里有人替你签完了剩下的六层。', 12);
        return;
      }
      if (this.taboo && this.taboo.phase === 'verified') {
        this.unlockAnomaly(12);
        this._advanceFloor('听见过咳嗽，你转身下楼。这一层的账，认在了该认的人头上。');
      } else {
        this._penaltyReset('还没敲门核验就下了楼。红灯户号仍亮着——回到一楼重来。');
      }
      return;
    }

    // ---- 守则三：红灯层未净化 ----
    if (this.anomalyId === 10 && this.taboo && this.taboo.phase !== 'cleared') {
      const phase = this.taboo.phase;
      if (phase === 'grace' || phase === 'hold') {
        this._execute('红光还没灭你就迈开了脚步。它把你的名字记进了台账。', 10);
        return;
      }
      if (phase === 'dormant') {
        this._penaltyReset('尚未巡视本层就退下了楼梯。声控灯剧烈爆闪，墙面喷漆冷酷变回 1F。');
        return;
      }
      this._penaltyReset('红灯层没有跺脚净化就离开了。回到一楼重来。');
      return;
    }

    // ---- 常规作业（正常层 / 已净化红灯层） ----
    if (this.settlement === 'normal') {
      if (direction === 'up' && signed) {
        this._advanceFloor('记录单画勾，上行楼梯。楼层 +1。');
      } else if (direction === 'up') {
        this._penaltyReset('未签字就上楼。声控灯剧烈爆闪，墙面喷漆冷酷变回 1F。');
      } else {
        this._penaltyReset('正常层误走了下行楼梯。声控灯剧烈爆闪，墙面喷漆冷酷变回 1F。');
      }
      return;
    }

    // ---- 退避原则（A/B 类 + 黑章假通知） ----
    if (this.settlement === 'retreat') {
      if (direction === 'down' && !signed) {
        this.unlockAnomaly(this.anomalyId);
        const def = getAnomaly(this.anomalyId);
        this._advanceFloor(`识破「${def.name}」，未签字原路退避。楼层 +1，档案已收录。`);
      } else if (direction === 'up') {
        this._penaltyReset('异常层严禁上楼。声控灯剧烈爆闪，墙面喷漆冷酷变回 1F。');
      } else {
        this._penaltyReset('退避时签了字。夹板上的勾被红笔划掉——回到一楼重来。');
      }
      return;
    }

    this._penaltyReset('本层应对不合守则。回到一楼重来。');
  }

  _advanceFloor(message) {
    const next = this.floor + 1;
    this._notice(message);
    this.audio.playStomp();
    this.beginFloor(next);
  }

  _penaltyReset(message) {
    this.audio.playElectricArc();
    this.audio.playStomp();
    this.stopOpera();
    this._clearCough();
    // 先切回 1F（静默楼层横幅），再注入爆闪与红字惩罚提示，避免被 onFloorChange 覆盖
    this.beginFloor(1, { silentNotice: true });
    this.penalty = { t: 0, duration: PENALTY_SECONDS };
    this._toast(message, true, 3600);
  }

  // ==========================================================================
  // 处决演出与结算
  // ==========================================================================

  _execute(reason, anomalyId) {
    if (this.execution) return;
    this._clearCough();
    this.runDeaths += 1;
    this.archive.deaths += 1;

    // 解锁对应异常的红笔保命批注
    const note = LAO_ZHOU_NOTES[anomalyId] || GENERIC_DEATH_NOTE;
    this.unlockAnomaly(anomalyId, { silent: true });
    saveArchive(this.archive);

    this.stopOpera();
    this.lighting.setFlashlight(false, { announce: false });
    this.audio.playJumpscare();

    const def = getAnomaly(anomalyId);
    const info = { reason, anomalyId, name: def.name, note, deaths: this.runDeaths };
    this.execution = { t: 0, duration: EXECUTION_SECONDS, info };
    if (this.onJumpscareStart) this.onJumpscareStart(info);
  }

  /** 处决后在一楼入口惊醒喘息 */
  _wakeAtFirstFloor() {
    this.usedIds = new Set();
    this.beginFloor(1, { silentNotice: true });
    // 惊醒后把手电重新拍亮，避免玩家在黑暗中迷失方向
    this.lighting.setFlashlight(true, { announce: false });
    this.lighting.tapFlicker(0.8);
    this._toast('你在一楼楼梯口惊醒，喘着粗气。夹板上多了一条红笔批注。', true, 3600);
  }

  _finishRun() {
    this.runActive = false;
    this.stopOpera();
    this._clearCough();
    const count = this.archive.unlocked.length;
    const kind = count >= TRUE_ENDING_THRESHOLD ? 'true' : 'normal';
    this.archive.best = kind === 'true' ? 'true' : this.archive.best || 'normal';
    this.archive.maxFloor = Math.max(this.archive.maxFloor || 1, this.maxFloor);
    saveArchive(this.archive);
    if (this.onEnding) {
      this.onEnding({
        kind,
        ending: ENDINGS[kind],
        unlockedCount: count,
        total: TOTAL_ANOMALIES,
        threshold: TRUE_ENDING_THRESHOLD,
        deaths: this.runDeaths,
        maxFloor: this.maxFloor,
        fragments: this.getUnlockedFragments(),
        totalFragments: STORY_FRAGMENTS.length,
      });
    }
  }

  // ==========================================================================
  // 图鉴 / 剧情碎片 / 纸面内容
  // ==========================================================================

  unlockAnomaly(id, { silent = false } = {}) {
    if (!id || id === 1) return false;
    this.runUnlocked.add(id);
    if (this.archive.unlocked.includes(id)) return false;
    this.archive.unlocked.push(id);
    this.archive.unlocked.sort((a, b) => a - b);
    saveArchive(this.archive);
    if (!silent) {
      this._notice(`档案收录：${getAnomaly(id).name}`);
      if (this.onArchiveUnlock) this.onArchiveUnlock(getAnomaly(id));
    }
    return true;
  }

  getUnlockedFragments() {
    const count = this.archive.unlocked.length;
    const reachedMaxFloor = Math.max(this.runActive ? this.maxFloor : 1, this.archive.maxFloor || 1);
    return STORY_FRAGMENTS.filter(
      (f) => count >= f.unlockAt || (f.floor && reachedMaxFloor >= f.floor)
    );
  }

  /** 准星聚焦公告栏 / 宣传画时的可读纸面内容 */
  getReadingFor(focus) {
    if (focus === 'notice') {
      if (this.anomalyId === 9) {
        return { ...this.fakeNotice, fake: true };
      }
      return { ...this.normalNotice, fake: false };
    }
    if (focus === 'poster') {
      const p = this.anomalyId === 5 ? POSTER_TEXT.burned : POSTER_TEXT.normal;
      return { title: p.title, body: p.body, issuer: '城南供电所 · 宣', stamp: 'none', fake: false };
    }
    return null;
  }

  /** 木夹板数据（铅印守则 + 已解锁批注 + 收集进度 + 剧情碎片） */
  getClipboardData() {
    const notes = this.archive.unlocked
      .map((id) => ({ id, name: getAnomaly(id).name, ...(LAO_ZHOU_NOTES[id] || GENERIC_DEATH_NOTE) }))
      .filter((n) => n.text);
    return {
      rules: RULES,
      notes,
      fragments: this.getUnlockedFragments(),
      unlockedCount: this.archive.unlocked.length,
      total: TOTAL_ANOMALIES,
      totalFragments: STORY_FRAGMENTS.length,
      floor: this.floor,
      recordState: this.recordState,
    };
  }

  getArchiveData() {
    return {
      anomalies: ANOMALIES.filter((a) => a.id !== 1),
      unlocked: new Set(this.archive.unlocked),
      notes: LAO_ZHOU_NOTES,
      fragments: this.getUnlockedFragments(),
      allFragments: STORY_FRAGMENTS,
      total: TOTAL_ANOMALIES,
      totalFragments: STORY_FRAGMENTS.length,
      runs: this.archive.runs,
      deaths: this.archive.deaths,
      best: this.archive.best,
      threshold: TRUE_ENDING_THRESHOLD,
    };
  }

  // ==========================================================================
  // HUD 状态
  // ==========================================================================

  getRecordLabel() {
    if (this.recordState === RECORD_STATE.SIGNED) return '已签字 ✓';
    if (this.recordState === RECORD_STATE.INSPECTED) return '已开箱';
    return '未查';
  }

  /** 午夜时间 00:00 → 06:00（1F 00:00 ~ 6F 05:59，7F 晨光 06:00 终局核验） */
  getClockString() {
    if (this.floor >= 7) return '06:00';
    const base = Math.max(0, (this.floor - 1) * 60);
    const minutes = Math.min(base + 59, base + this.floorElapsed * 0.5);
    const h = Math.floor(minutes / 60);
    const m = Math.floor(minutes % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  getObjective() {
    if (!this.runActive) return '';
    if (this.floor >= 7) {
      if (this.recordState === RECORD_STATE.SIGNED) return '总表已核销。走上行楼梯，离开这栋楼。';
      if (this.recordState === RECORD_STATE.INSPECTED) return '核对顶层总表，确认无异常后签字。';
      return '终局核验（06:00）：开启顶层总表箱核对读数。';
    }

    if (this.anomalyId === 10 && this.taboo) {
      switch (this.taboo.phase) {
        case 'grace':
          return `守则三：立刻按 F 关手电、双脚站定（${Math.max(0, this.taboo.t).toFixed(1)}s）`;
        case 'hold':
          return `屏息不动、切勿转头……${Math.max(0, this.taboo.t).toFixed(1)}s`;
        case 'purified':
          return '红光已灭。按 Space 跺脚震亮黄灯。';
        default:
          break;
      }
    }

    if (this.anomalyId === 11 && this.taboo && this.taboo.phase !== 'dormant') {
      const s = this.player.getSensorState();
      if (s && !s.isLookingDown) {
        return '⚠ 守则四：立刻压低视线盯死地砖！严禁回头！';
      }
      return '守则四：保持低头看地砖，严禁回头，径直走上行楼梯。';
    }

    if (this.anomalyId === 12 && this.taboo) {
      if (this.taboo.phase === 'search') return '守则五：开电表箱，找出唯一亮红灯的户号。';
      if (this.taboo.phase === 'identified') return `到 ${this.ledUnit} 户防盗门前，按 R 敲门三下。`;
      if (this.taboo.phase === 'verified') return '已听见咳嗽。转身走下行楼梯。';
    }

    if (this.settlement === 'normal') {
      if (this.recordState === RECORD_STATE.SIGNED) return '记录单已画勾。走上行楼梯前往上一层。';
      if (this.recordState === RECORD_STATE.INSPECTED) return '确认无异常后，再按 E 在记录单签字。';
      return '巡视四户门廊，开启走廊中央电表箱核对读数。';
    }

    return '察觉异样了吗？按 Tab 翻开夹板，对照铅印守则。';
  }

  _emitObjective() {
    if (!this.onObjective) return;
    const text = this.getObjective();
    if (text !== this._lastObjectiveText) {
      this._lastObjectiveText = text;
      this.onObjective(text);
    }
  }

  /** 演出期间由 AnomalyManager 接管后处理参数 */
  hasVisualOverride() {
    return !!(this.execution || this.penalty);
  }

  isExecuting() {
    return !!this.execution;
  }

  // ==========================================================================
  // 内部工具
  // ==========================================================================

  startOpera() {
    if (this.operaPlaying) return;
    this.operaPlaying = true;
    this.audio.startOperaRadio();
  }

  stopOpera() {
    if (!this.operaPlaying) return;
    this.operaPlaying = false;
    this.audio.stopOperaRadio();
  }

  _clearCough() {
    if (this.coughTimer !== null) {
      clearTimeout(this.coughTimer);
      this.coughTimer = null;
    }
  }

  _toast(msg, isAlert = false, durationMs = 2600) {
    if (this.onToast) this.onToast(msg, isAlert, durationMs);
  }
}

export default AnomalyManager;