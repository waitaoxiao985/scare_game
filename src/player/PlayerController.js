import * as THREE from 'three';
import { CORRIDOR_META } from '../world/CorridorScene.js';

// ============================================================================
// 幸福里 404 · PlayerController
// Step 3: 第一人称控制器与交互传感系统
// --------------------------------------------------------------
// PointerLock 鼠标视角（保留拖拽降级）+ WASD 移动 + 圆形防穿墙碰撞（复用
// corridor.getPlayerBounds() / getObstacles()）、折返楼梯台阶高度平滑插值、
// P.T. 式“非欧几里得折返楼梯无缝传送”（onStairTransition('up'|'down')）、
// 中心准星 Raycaster 交互聚焦（电表箱 E / 01~04 户门 R / 公告栏/宣传画提示），
// 并暴露 getSensorState() 供 Step 4 守则三（红灯屏息）/ 守则四（戏曲禁回头）
// 等规则判定直接读取。
// ============================================================================

const DEG = 180 / Math.PI;
const LOOK_DOWN_DEG = -22; // 守则四：低头看地判定阈值
const LOOK_BACK_DEG = 50; // 面向走廊入口 -Z 方向的扇区半角

export class PlayerController {
  constructor(options = {}) {
    const {
      camera,
      corridor,
      domElement,
      audio = null,
      moveSpeed = 2.15,
      playerHeight = 1.56,
      stairRise = 0.68, // 深入楼梯间后相机抬升的最大高度
      stairSmooth = 4.0, // 台阶高度插值速率
      entryPos = { x: 0.05, z: -4.85 }, // 折返传送后的“本层入口端”
      upTriggerZ = 5.25, // 上行楼梯深处触发线
      downTriggerZ = -6.25, // 下行楼梯深处触发线
      maxAimDistance = 2.2, // 交互射线最大命中距离
      onStairTransition = null,
      onInteractMeterBox = null,
      onKnockDoor = null,
      onFlashlightToggle = null,
      onTapFlicker = null,
      onStomp = null,
      onFirstClick = null,
    } = options;

    this.camera = camera;
    this.corridor = corridor;
    this.domElement = domElement;
    this.audio = audio;

    this.moveSpeed = moveSpeed;
    this.playerHeight = playerHeight;
    this.stairRise = stairRise;
    this.stairSmooth = stairSmooth;
    this.entryPos = entryPos;
    this.upTriggerZ = upTriggerZ;
    this.downTriggerZ = downTriggerZ;
    this.maxAimDistance = maxAimDistance;

    this.onStairTransition = onStairTransition;
    this.onInteractMeterBox = onInteractMeterBox;
    this.onKnockDoor = onKnockDoor;
    this.onFlashlightToggle = onFlashlightToggle;
    this.onTapFlicker = onTapFlicker;
    this.onStomp = onStomp;
    this.onFirstClick = onFirstClick;

    // 碰撞边界与障碍（复用 CorridorScene 只读查询，保持与 Step 2 一致）
    this.bounds = corridor.getPlayerBounds();
    this.obstacles = corridor.getObstacles();

    // 视角状态
    this.yaw = Math.PI; // 出生即正对走廊 +Z 正方向
    this.pitch = -0.04;
    this.keysDown = new Set();
    this.isDraggingLook = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;
    // Step 4：正式游戏状态机（TITLE / CLIPBOARD / JUMPSCARE / ENDING）会关闭输入
    this.inputEnabled = true;

    // 运动状态
    this.walkBobPhase = 0;
    this.stepDistanceAccum = 0;
    this.stompRecoil = 0;
    this.stairOffset = 0; // 当前楼梯抬升高度偏移
    this.teleportCooldown = 0;
    this.transitionCount = { up: 0, down: 0 };
    this.soundActive = 0; // 声控源剩余时长（走动/跺脚会刷新黄灯倒计时）

    // 传感缓存
    this.sensor = { speed: 0, angularSpeed: 0, isMoving: false, isStill: true, lookingBack: false };
    this._lastYaw = this.yaw;
    this._lastPitch = this.pitch;
    this.focusedInteractable = null;

    camera.position.set(entryPos.x, playerHeight, entryPos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;

    this._buildAimTargets();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = this.maxAimDistance;

    // 事件绑定
    this._onPointerDownB = this._onPointerDown.bind(this);
    this._onPointerMoveB = this._onPointerMove.bind(this);
    this._onPointerUpB = this._onPointerUp.bind(this);
    this._onKeyDownB = this._onKeyDown.bind(this);
    this._onKeyUpB = this._onKeyUp.bind(this);
    this._onBlurB = this._onBlur.bind(this);
  }

  // --------------------------------------------------------------------------
  // 事件接管：鼠标视角 (PointerLock + 拖拽降级) 与按键
  // --------------------------------------------------------------------------

  attach() {
    this.domElement.addEventListener('pointerdown', this._onPointerDownB);
    window.addEventListener('pointermove', this._onPointerMoveB);
    window.addEventListener('pointerup', this._onPointerUpB);
    window.addEventListener('keydown', this._onKeyDownB);
    window.addEventListener('keyup', this._onKeyUpB);
    window.addEventListener('blur', this._onBlurB);
  }

  detach() {
    this.domElement.removeEventListener('pointerdown', this._onPointerDownB);
    window.removeEventListener('pointermove', this._onPointerMoveB);
    window.removeEventListener('pointerup', this._onPointerUpB);
    window.removeEventListener('keydown', this._onKeyDownB);
    window.removeEventListener('keyup', this._onKeyUpB);
    window.removeEventListener('blur', this._onBlurB);
  }

  dispose() {
    this.detach();
  }

  /**
   * Step 4：开关玩家输入（标题页 / 夹板 / 处决 / 结局期间关闭）。
   * 关闭时清空按键与拖拽状态，避免恢复输入后残留「按住 W」。
   * @param {boolean} enabled
   */
  setInputEnabled(enabled) {
    this.inputEnabled = !!enabled;
    if (!this.inputEnabled) {
      this.keysDown.clear();
      this.isDraggingLook = false;
      this.soundActive = 0;
      this.sensor.speed = 0;
      this.sensor.angularSpeed = 0;
      this.sensor.isMoving = false;
      this.sensor.isStill = true;
      this._lastYaw = this.yaw;
      this._lastPitch = this.pitch;
    }
    return this.inputEnabled;
  }

  /** 主动释放鼠标指针锁定（打开夹板 / 结局时调用） */
  releasePointerLock() {
    this.isDraggingLook = false;
    try {
      if (document.pointerLockElement === this.domElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // ignore
    }
  }

  /**
   * Step 4：无缝复位到本层入口端（楼层重置 / 处决后惊醒），
   * 不触发 onStairTransition、不累加传送计数。
   */
  respawn() {
    this.teleportCooldown = 0.6;
    this.stairOffset = 0;
    this.walkBobPhase = 0;
    this.stepDistanceAccum = 0;
    this.stompRecoil = 0;
    this.soundActive = 0;
    this.keysDown.clear();
    this.camera.position.set(this.entryPos.x, this.playerHeight, this.entryPos.z);
    this.yaw = Math.PI;
    this.pitch = -0.04;
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.sensor.speed = 0;
    this.sensor.angularSpeed = 0;
    this.sensor.isMoving = false;
    this.sensor.isStill = true;
    this.sensor.lookingBack = false;
    this._lastYaw = this.yaw;
    this._lastPitch = this.pitch;
  }

  _onPointerDown(e) {
    if (!this.inputEnabled) return;
    if (e.button !== 0) return;
    if (typeof this.onFirstClick === 'function') this.onFirstClick();

    if (document.pointerLockElement !== this.domElement) {
      this.isDraggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (typeof this.domElement.requestPointerLock === 'function') {
        try {
          const res = this.domElement.requestPointerLock();
          if (res && typeof res.catch === 'function') res.catch(() => {});
        } catch {
          // 拖拽降级兜底
        }
      }
    }
  }

  _onPointerMove(e) {
    if (!this.inputEnabled) return;
    if (document.pointerLockElement === this.domElement) {
      // 防 PointerLock 偶发单帧跳变（避免误判回头/转动）
      const dx = Math.max(-120, Math.min(120, e.movementX || 0));
      const dy = Math.max(-120, Math.min(120, e.movementY || 0));
      this._applyLook(dx, dy, 0.0022);
    } else if (this.isDraggingLook) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this._applyLook(dx, dy, 0.0042);
    }
  }

  _onPointerUp() {
    this.isDraggingLook = false;
  }

  _onBlur() {
    this.keysDown.clear();
    this.isDraggingLook = false;
  }

  /** @param sensitivity 符号遵循原 Step 2：dx 右移 → 视角右转（yaw 减小） */
  _applyLook(dx, dy, sensitivity) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const maxPitch = (80 * Math.PI) / 180;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));
  }

  _onKeyDown(e) {
    if (!this.inputEnabled) return;
    this.keysDown.add(e.code);
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat) return;

    switch (e.code) {
      case 'Space':
        this.stompRecoil = 1.0; // 视觉下蹲回弹
        this.soundActive = Math.max(this.soundActive, 0.5); // 跺脚也是声控源
        if (typeof this.onStomp === 'function') this.onStomp();
        break;
      case 'KeyF':
        if (typeof this.onFlashlightToggle === 'function') this.onFlashlightToggle();
        break;
      case 'KeyB':
        if (typeof this.onTapFlicker === 'function') this.onTapFlicker();
        break;
      case 'KeyE':
        // 中心准星对准电表箱时才触发开合
        if (this.focusedInteractable === 'meterBox' && typeof this.onInteractMeterBox === 'function') {
          this.onInteractMeterBox();
        }
        break;
      case 'KeyR':
        // 对准 01~04 某户防盗门时触发敲门
        if (
          this.focusedInteractable &&
          this.focusedInteractable.startsWith('door:') &&
          typeof this.onKnockDoor === 'function'
        ) {
          this.onKnockDoor(this.focusedInteractable.slice(5));
        }
        break;
      default:
        break;
    }
  }

  _onKeyUp(e) {
    this.keysDown.delete(e.code);
  }

  // --------------------------------------------------------------------------
  // 射线交互聚焦目标（只读快照，来自 CorridorScene.getInteractables）
  // --------------------------------------------------------------------------

  _buildAimTargets() {
    this._aimTargets = [];
    this._aimTypeByMesh = new Map();
    const add = (obj, type) => {
      if (!obj) return;
      if (obj.isGroup) {
        obj.traverse((c) => {
          if (c.isMesh) {
            this._aimTargets.push(c);
            this._aimTypeByMesh.set(c, type);
          }
        });
      } else if (obj.isMesh) {
        this._aimTargets.push(obj);
        this._aimTypeByMesh.set(obj, type);
      }
    };

    const interact = this.corridor.getInteractables();
    add(interact.meterBox.group, 'meterBox'); // 递归覆盖箱门与内部电表
    for (const [code, info] of Object.entries(interact.doors)) {
      add(info.mesh, `door:${code}`);
    }
    add(this.corridor.noticeMesh, 'notice');
    add(this.corridor.posterMesh, 'poster');
  }

  // --------------------------------------------------------------------------
  // 主更新：移动 / 碰撞 / 楼梯 / 传送 / 脚步 / 传感器 / 射线聚焦
  // --------------------------------------------------------------------------

  /**
   * @param {number} dt
   * @param {number} now
   */
  update(dt, now) {
    const camera = this.camera;
    const M = CORRIDOR_META;
    const bounds = this.bounds;
    const radius = M.playerRadius;

    // ---- 1. WASD / 方向键移动（圆形防穿墙碰撞，复用 Step 2 方案） ----
    const forwardVec = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const moveVec = new THREE.Vector3();

    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) moveVec.add(forwardVec);
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) moveVec.sub(forwardVec);
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) moveVec.add(rightVec);
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) moveVec.sub(rightVec);

    let movedDist = 0;
    const prevX = camera.position.x;
    const prevZ = camera.position.z;

    let newlyMoved = false;
    if (this.inputEnabled && moveVec.lengthSq() > 0) {
      newlyMoved = true;
      moveVec.normalize().multiplyScalar(this.moveSpeed * dt);
      camera.position.x = Math.max(bounds.minX, Math.min(bounds.maxX, prevX + moveVec.x));
      camera.position.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, prevZ + moveVec.z));
      this._resolveCollisions(camera.position, radius);

      movedDist = Math.hypot(camera.position.x - prevX, camera.position.z - prevZ);
      this.walkBobPhase += movedDist * 4.9;
      this.stepDistanceAccum += movedDist;
      if (this.stepDistanceAccum >= 0.88) {
        this.stepDistanceAccum -= 0.88;
        if (this.audio && typeof this.audio.playFootstep === 'function') {
          this.audio.playFootstep();
        }
      }
    }

    // 脚步也算声控源，持续移动会抑制声控灯熄灭
    if (newlyMoved && movedDist > 0) this.soundActive = Math.max(this.soundActive, 0.35);
    this.soundActive = Math.max(0, this.soundActive - dt);

    // ---- 2. 折返楼梯：随深入平滑抬升相机 Y，退回走廊平滑恢复 ----
    const z = camera.position.z;
    let targetOffset = 0;
    if (z > M.zMax) {
      const ratio = Math.min(1, (z - M.zMax) / (M.stairReach * 0.5));
      targetOffset = this.stairRise * ratio;
    } else if (z < M.zMin) {
      const ratio = Math.min(1, (M.zMin - z) / (M.stairReach * 0.5));
      targetOffset = this.stairRise * ratio;
    }
    this.stairOffset += (targetOffset - this.stairOffset) * Math.min(1, dt * this.stairSmooth);

    // ---- 3. P.T. 式非欧几里得无缝传送 ----
    if (this.teleportCooldown > 0) this.teleportCooldown -= dt;
    if (this.inputEnabled && this.teleportCooldown <= 0) {
      if (z > this.upTriggerZ) this._teleport('up');
      else if (z < this.downTriggerZ) this._teleport('down');
    }

    // ---- 4. 像素风脚步/跺脚晃动 ----
    this.stompRecoil = Math.max(0, this.stompRecoil - dt * 4.5);
    const stompOffset = -Math.sin(this.stompRecoil * Math.PI) * 0.075;
    const bobOffset = movedDist > 0 ? Math.sin(this.walkBobPhase) * 0.022 : 0;
    camera.position.y = this.playerHeight + this.stairOffset + bobOffset + stompOffset;

    // ---- 5. 相机基础朝向（main 随后叠加故障抖动） ----
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;

    // ---- 6. 传感器状态 ----
    const speed = dt > 1e-3 ? movedDist / dt : 0;
    const yawDelta = this._lastYaw !== undefined ? this.yaw - this._lastYaw : 0;
    const pitchDelta = this._lastPitch !== undefined ? this.pitch - this._lastPitch : 0;
    this._lastYaw = this.yaw;
    this._lastPitch = this.pitch;
    const angSpeed = dt > 1e-3 ? Math.hypot(yawDelta, pitchDelta) / dt : 0;

    // 停步/停手时快速回落（~0.12s 内归零），避免红灯宽限期末停步却被滤波尾迹误杀
    const speedAlpha = speed === 0 ? Math.min(1, dt * 28) : Math.min(1, dt * 12);
    const angAlpha = angSpeed === 0 ? Math.min(1, dt * 24) : Math.min(1, dt * 12);
    this.sensor.speed += (speed - this.sensor.speed) * speedAlpha;
    this.sensor.angularSpeed += (angSpeed - this.sensor.angularSpeed) * angAlpha;
    if (speed === 0 && this.sensor.speed < 0.008) this.sensor.speed = 0;
    if (angSpeed === 0 && this.sensor.angularSpeed < 0.01) this.sensor.angularSpeed = 0;

    this.sensor.isMoving = this.sensor.speed > 0.05;
    // 守则三屏息：要求位移静止且视角转动极小（容忍鼠标微颤，拦截主动转头）
    this.sensor.isStill = this.sensor.speed < 0.015 && this.sensor.angularSpeed < 0.85;
    // 面向走廊“入口（下行楼梯）侧”= -Z 方向（yaw 接近 0）±LOOK_BACK_DEG° 扇区判为回头。
    // 玩家默认前进方向为 +Z（getSensorState 出生 yaw = Math.PI），故 cos(yaw) 越接近 +1
    // 越接近“回头看入口”（朝向 -Z）。
    this.sensor.lookingBack = Math.cos(this.yaw) > Math.cos((LOOK_BACK_DEG * Math.PI) / 180);
  }

  _updateAim() {
    this.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const hits = this.raycaster.intersectObjects(this._aimTargets, false);
    let focus = null;
    for (const h of hits) {
      const type = this._aimTypeByMesh.get(h.object);
      if (type) {
        focus = type;
        break;
      }
    }
    this.focusedInteractable = focus;
  }

  /** 圆形碰撞体对静态 AABB 的推挤（与 Step 2 逻辑一致） */
  _resolveCollisions(position, radius) {
    for (const obs of this.obstacles) {
      const nearX = Math.max(obs.minX, Math.min(obs.maxX, position.x));
      const nearZ = Math.max(obs.minZ, Math.min(obs.maxZ, position.z));
      const dx = position.x - nearX;
      const dz = position.z - nearZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-9) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          position.x += (dx / dist) * overlap;
          position.z += (dz / dist) * overlap;
        } else {
          const pushX = Math.min(position.x - obs.minX, obs.maxX - position.x);
          const pushZ = Math.min(position.z - obs.minZ, obs.maxZ - position.z);
          if (pushX < pushZ) {
            position.x +=
              position.x < (obs.minX + obs.maxX) * 0.5 ? -radius - pushX : radius + pushX;
          } else {
            position.z +=
              position.z < (obs.minZ + obs.maxZ) * 0.5 ? -radius - pushZ : radius + pushZ;
          }
        }
      }
    }
  }

  /** 无缝折返传送回本层入口端，面向走廊 +Z */
  _teleport(direction) {
    this.transitionCount[direction]++;
    this.teleportCooldown = 0.6; // 防止反复触发
    this.stairOffset = 0;
    this.walkBobPhase = 0;
    this.stepDistanceAccum = 0;
    this.camera.position.set(this.entryPos.x, this.playerHeight, this.entryPos.z);
    this.yaw = Math.PI; // 面向走廊正方向
    this.pitch = Math.max(-0.3, Math.min(0.2, this.pitch));
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this._lastYaw = this.yaw;
    this._lastPitch = this.pitch;
    if (typeof this.onStairTransition === 'function') {
      this.onStairTransition(direction);
    }
  }

  /** 跺脚 / L 键等外部触发的下蹲回弹 */
  triggerStomp() {
    this.stompRecoil = 1.0;
  }

  /**
   * 重新执行中心准星 Raycaster 交互聚焦（应在相机最终朝向确定后调用，
   * 以保证准星与画面同步；此方法由 main 在叠加故障抖动后调用）。
   */
  updateAim() {
    this._updateAim();
  }

  // --------------------------------------------------------------------------
  // 传感器接口（供 Step 4 规则判官直接读取）
  // --------------------------------------------------------------------------

  getTransitionCount() {
    return { ...this.transitionCount };
  }

  /**
   * 实时传感器状态。
   * @returns {{
   *   x:number, y:number, z:number,
   *   yawDeg:number, pitchDeg:number,
   *   speed:number, angularSpeed:number,
   *   isMoving:boolean, isStill:boolean,
   *   isLookingDown:boolean, isLookingBack:boolean,
   *   focusedInteractable: string|null
   * }}
   */
  getSensorState() {
    const yawDeg = this._normalizeDeg(this.yaw);
    const pitchDeg = this.pitch * DEG;
    return {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      yawDeg,
      pitchDeg,
      speed: this.sensor.speed,
      angularSpeed: this.sensor.angularSpeed,
      isMoving: this.sensor.isMoving,
      isStill: this.sensor.isStill,
      isLookingDown: pitchDeg < LOOK_DOWN_DEG, // 守则四：低头看地
      isLookingBack: this.sensor.lookingBack, // 守则四：禁令回头（面向入口 -Z 扇区）
      focusedInteractable: this.focusedInteractable,
    };
  }

  /** 绑定到 0..360 的简洁规范化（供 HUD 显示） */
  _normalizeDeg(rad) {
    let d = ((rad * DEG) % 360);
    if (d < -180) d += 360;
    if (d > 180) d -= 360;
    return d;
  }
}

export default PlayerController;