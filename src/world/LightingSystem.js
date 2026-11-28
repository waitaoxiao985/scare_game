import * as THREE from 'three';

// ============================================================================
// 幸福里 404 · LightingSystem
// Step 2: 楼道声控灯状态机 + 老式手电筒（接触不良微闪）
// --------------------------------------------------------------
// 声控灯状态机：'yellow'（昏黄白炽，8 秒无动静自动熄灭）
//              'off'    （已熄灭，Space 跺脚可重亮）
//              'red'    （守则三血红禁忌灯，脉冲压迫）
//              'blackout'（守则五整层停电，灯丝垂死闪烁）
// 手电筒：老式铁壳，开关（F）+ 偶发接触不良微闪（含一盏近距补光）。
// ============================================================================

export const LIGHT_MODES = ['yellow', 'off', 'red', 'blackout'];

export const SOUND_LIGHT_DURATION = 8.0; // seconds before the bulb dims out

const RED_PRESSURE = { tint: 0.84, hemi: 0x4b100e, ground: 0x140404, hemiI: 0.28, point: 0xff231b, bulb: 0xff382c, pointI: 4.6 };

export class LightingSystem {
  /**
   * @param {object} opts
   * @param {THREE.Scene} opts.scene
   * @param {THREE.PerspectiveCamera} opts.camera      手电筒挂载在手电支架（挂相机）
   * @param {object} opts.corridor                     CorridorScene 实例（读取 height 等）
   * @param {object} opts.pixelRenderer                PixelRenderer 实例（红灯浸染）
   * @param {(mode: string) => void} [opts.onLightModeChange]  灯光模式变更回调（音频 / 电表联动）
   */
  constructor({ scene, camera, corridor, pixelRenderer, onLightModeChange = null, onToast = null }) {
    this.scene = scene;
    this.camera = camera;
    this.corridor = corridor;
    this.pixelRenderer = pixelRenderer;
    this.onLightModeChange = onLightModeChange;
    this.onToast = onToast;

    this._mode = 'yellow';
    this.soundLightTimer = SOUND_LIGHT_DURATION;

    this._disposables = [];
    this.ceilingLights = [];
    this.heliLight = null;

    this._buildHemi();
    this._buildCeilingFixtures();
    this._buildFlashlight();

    // 手电接触不良状态
    this.flash = {
      on: true,
      strength: 0, // 0..1 接触不良抖动强度（随机跌落/重启阶段自动注入）
      phase: Math.random() * 1000,
    };
    this._flashlightOn = true;
  }

  // --------------------------------------------------------------------------
  // Build
  // --------------------------------------------------------------------------

  _track(res) {
    this._disposables.push(res);
    return res;
  }

  _buildHemi() {
    this.heliLight = new THREE.HemisphereLight(0x28352c, 0x0b0e0d, 0.32);
    this.scene.add(this.heliLight);
  }

  _buildCeilingFixtures() {
    const H = this.corridor.height;
    const fixturePositions = [2.15, -2.15];
    for (const zPos of fixturePositions) {
      const group = new THREE.Group();
      group.position.set(0, H, zPos);

      const baseMat = this._track(
        new THREE.MeshStandardMaterial({ color: 0x5c5b52, roughness: 0.75 })
      );
      const base = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.11, 0.13, 0.045, 8)),
        baseMat
      );
      base.position.y = -0.022;
      group.add(base);

      const bulbMat = this._track(
        new THREE.MeshBasicMaterial({ color: 0xffe4a8 })
      );
      const bulb = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.055, 8, 6)),
        bulbMat
      );
      bulb.position.y = -0.072;
      group.add(bulb);

      const pointLight = new THREE.PointLight(0xffcb78, 5.2, 8.8, 1.65);
      pointLight.position.y = -0.18;
      group.add(pointLight);

      this.scene.add(group);
      this.ceilingLights.push({ fixtureGroup: group, bulbMat, pointLight });
    }
  }

  _attachToHand(mesh) {
    this.camera.add(mesh);
    return mesh;
  }

  _buildFlashlight() {
    // 主聚光（铁壳手电照射 cone） + 近距补光（贴近电表箱、门缝观察时自然）
    const spot = new THREE.SpotLight(0xfff1cf, 10.5, 13.5, 0.45, 0.65, 1.55);
    spot.position.set(0.14, -0.13, -0.08);
    spot.target.position.set(0, -0.04, -5.0);
    spot.userData.base = 10.5;
    this.flashSpot = this._attachToHand(spot);
    this.flashSpotTarget = this._attachToHand(spot.target);

    const fill = new THREE.PointLight(0xffe9be, 0.65, 2.6, 2.0);
    fill.position.set(0.08, -0.08, -0.15);
    fill.userData.base = 0.65;
    this.flashFill = this._attachToHand(fill);

    this.flashLights = [spot, fill];
  }

  // --------------------------------------------------------------------------
  // 声控灯模式
  // --------------------------------------------------------------------------

  get mode() {
    return this._mode;
  }

  isYellowOn() {
    return this._mode === 'yellow';
  }

  /** 跺脚震灯：停电/红灯无效，其余切回黄灯。返回命中的 mode（供调用方 toast） */
  stomp() {
    const m = this._mode;
    if (m === 'blackout' || m === 'red') return m;
    this.setMode('yellow');
    return 'yellow';
  }

  /**
   * 切换楼道声控灯模式。
   * @param {'yellow'|'off'|'red'|'blackout'} mode
   * @param {{ announce?: boolean }} [opts]
   */
  setMode(mode, { announce = false } = {}) {
    if (!LIGHT_MODES.includes(mode)) return;
    this._mode = mode;

    const hemi = this.heliLight;
    const pr = this.pixelRenderer;

    if (mode === 'yellow') {
      this.soundLightTimer = SOUND_LIGHT_DURATION;
      pr.setRedTint(0);
      this.scene.fog.color.setHex(0x050806);
      hemi.color.setHex(0x2d3a30);
      hemi.groundColor.setHex(0x0c100d);
      hemi.intensity = 0.34;
      for (const l of this.ceilingLights) {
        l.pointLight.color.setHex(0xffc970);
        l.pointLight.intensity = 5.4;
        l.bulbMat.color.setHex(0xffe6ad);
      }
      if (announce) this._toast('声控灯光：昏黄白炽灯（8 秒无动静自动熄灭）');
    } else if (mode === 'off') {
      this.soundLightTimer = 0;
      pr.setRedTint(0);
      this.scene.fog.color.setHex(0x020403);
      hemi.color.setHex(0x131d17);
      hemi.groundColor.setHex(0x050706);
      hemi.intensity = 0.1;
      for (const l of this.ceilingLights) {
        l.pointLight.intensity = 0;
        l.bulbMat.color.setHex(0x282722);
      }
    } else if (mode === 'red') {
      this.soundLightTimer = 0;
      pr.setRedTint(RED_PRESSURE.tint);
      this.scene.fog.color.setHex(0x160303);
      hemi.color.setHex(RED_PRESSURE.hemi);
      hemi.groundColor.setHex(RED_PRESSURE.ground);
      hemi.intensity = RED_PRESSURE.hemiI;
      for (const l of this.ceilingLights) {
        l.pointLight.color.setHex(RED_PRESSURE.point);
        l.pointLight.intensity = RED_PRESSURE.pointI;
        l.bulbMat.color.setHex(RED_PRESSURE.bulb);
      }
      if (announce) this._toast('警告：血色声控灯模式！[守则三：关手电并静止]', true);
    } else if (mode === 'blackout') {
      this.soundLightTimer = 0;
      pr.setRedTint(0);
      this.scene.fog.color.setHex(0x010202);
      hemi.color.setHex(0x090d0b);
      hemi.groundColor.setHex(0x030404);
      hemi.intensity = 0.045;
      for (const l of this.ceilingLights) {
        l.pointLight.intensity = 0;
        l.bulbMat.color.setHex(0x181816);
      }
      if (announce) {
        this._toast('停电模式：整层断电！开电表箱可辨认电表红指示灯的户号', true);
      }
    }

    // 通知外部（SynthAudio 底噪/次声、CorridorScene 电表 LED 联动）
    if (typeof this.onLightModeChange === 'function') {
      this.onLightModeChange(mode);
    }
  }

  // --------------------------------------------------------------------------
  // 手电筒
  // --------------------------------------------------------------------------

  get flashlightOn() {
    return this._flashlightOn;
  }

  /** 强制手电筒熄灭（红灯屏息判官 / 处决演出时调用） */
  setFlashlight(on, { announce = false } = {}) {
    const changed = this._flashlightOn !== on;
    this._flashlightOn = on;
    this.flash.on = on;
    this.flashSpot.visible = on;
    this.flashFill.visible = on;
    if (changed && announce) {
      this._toast(on ? '手电筒：开启' : '手电筒：关闭', false, 1400);
    }
    return on;
  }

  toggleFlashlight({ announce = false } = {}) {
    return this.setFlashlight(!this._flashlightOn, { announce });
  }

  /** 人为注入一次接触不良微闪（按键拍亮 / 高压层随机触发） */
  tapFlicker(amount = 0.85) {
    this.flash.strength = Math.min(1, Math.max(this.flash.strength, amount));
  }

  // --------------------------------------------------------------------------
  // Frame update
  // --------------------------------------------------------------------------

  _toast(msg, isAlert = false, durationMs = 2600) {
    if (typeof this.onToast === 'function') this.onToast(msg, isAlert, durationMs);
  }

  /**
   * @param {number} dt
   * @param {number} now        performance.now()
   * @param {object} [opts]
   * @param {boolean} [opts.soundActive] 有人声控（跺脚/走动）时重置黄灯倒计时
   */
  update(dt, now, { soundActive = false } = {}) {
    const mode = this._mode;

    if (mode === 'yellow') {
      if (soundActive) this.soundLightTimer = Math.min(SOUND_LIGHT_DURATION, this.soundLightTimer + dt);
      this.soundLightTimer = Math.max(0, this.soundLightTimer - dt);

      if (this.soundLightTimer <= 0) {
        this.setMode('off');
        this._toast('楼道声控灯已自动熄灭（按 Space 跺脚重亮）', false, 2000);
      } else {
        // 50Hz 昏黄灯丝微颤 + 最后 0.9 秒濒临熄灭的剧烈闪动
        let flicker = 1.0 + Math.sin(now * 0.032) * 0.025;
        if (this.soundLightTimer < 0.9) {
          flicker *= Math.sin(now * 0.095) > -0.25 ? 0.82 : 0.2;
        }
        for (const l of this.ceilingLights) {
          l.pointLight.intensity = 5.4 * flicker;
        }
      }
    } else if (mode === 'red') {
      // 压迫感动脉血光脉冲
      const redPulse = 0.85 + 0.15 * Math.sin(now * 0.0042);
      for (const l of this.ceilingLights) {
        l.pointLight.intensity = RED_PRESSURE.pointI * redPulse;
      }
    } else if (mode === 'blackout') {
      // 停电灯丝垂死挣扎：骤灭前一次短暂回光
      const deathBlip = Math.sin(now * 0.7) > 0.985 ? 0.35 : 0;
      for (const l of this.ceilingLights) {
        l.pointLight.intensity = deathBlip;
        l.bulbMat.color.setHex(deathBlip > 0 ? 0x3a2f1c : 0x181816);
      }
    }

    // ---- 老式手电接触不良微闪 ----
    if (this._flashlightOn) {
      // 低概率偶发自激（高压层由 AnomalyManager 主动注入更强 tapFlicker）
      if (Math.random() < 0.0012) this.flash.strength = Math.min(1, this.flash.strength + 0.45);

      let factor = 1.0;
      if (this.flash.strength > 0.001) {
        this.flash.phase += dt * (17 + this.flash.strength * 26);
        factor =
          0.7 +
          0.3 * Math.sin(this.flash.strength * 60 + this.flash.phase);
        // 沿金属丝抖动：随机短暂跌光
        if (Math.random() < this.flash.strength * 0.12) factor *= 0.3;
      }
      for (const l of this.flashLights) {
        l.intensity = l.userData.base * Math.max(0.05, factor);
      }
    }

    // 接触不良强度随时间松弛回落
    this.flash.strength = Math.max(0, this.flash.strength - dt * 0.05);
  }

  dispose() {
    // 从相机拆除手电筒
    if (this.flashSpot) this.camera.remove(this.flashSpot);
    if (this.flashSpotTarget) this.camera.remove(this.flashSpotTarget);
    if (this.flashFill) this.camera.remove(this.flashFill);

    this.scene.remove(this.heliLight);
    for (const l of this.ceilingLights) {
      this.scene.remove(l.fixtureGroup);
    }
    for (const res of this._disposables) {
      if (res && typeof res.dispose === 'function') {
        try {
          res.dispose();
        } catch {
          // ignore
        }
      }
    }
  }
}

export default LightingSystem;