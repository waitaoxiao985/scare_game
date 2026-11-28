import * as THREE from 'three';
import { PixelRenderer } from './rendering/PixelRenderer.js';
import { createTextureSet } from './textures/ProceduralTextures.js';
import { SynthAudio } from './audio/SynthAudio.js';
import { CorridorScene } from './world/CorridorScene.js';
import { LightingSystem } from './world/LightingSystem.js';
import { PlayerController } from './player/PlayerController.js';
import { AnomalyManager, RECORD_STATE } from './systems/AnomalyManager.js';
import { UIManager } from './ui/UIManager.js';
import { getAnomaly } from './config/rulesAndAnomalies.js';

// ============================================================================
// 幸福里 404 · main.js
// Step 4（正式游戏主控）：TITLE / ARCHIVE / PLAYING / CLIPBOARD / JUMPSCARE / ENDING
// --------------------------------------------------------------
// 渲染底座 / 纹理库 / 合成音效 / 走廊 / 灯光 / 第一人称控制器全部复用既有模块；
// 本文件负责状态机编排、PointerLock 生命周期、HUD 刷新与开发者调试面板（F9）。
// ============================================================================

const PIXEL_WIDTH = 384;
const PIXEL_HEIGHT = 216;

const PHASE = {
  TITLE: 'TITLE',
  ARCHIVE: 'ARCHIVE',
  PLAYING: 'PLAYING',
  CLIPBOARD: 'CLIPBOARD',
  JUMPSCARE: 'JUMPSCARE',
  ENDING: 'ENDING',
};

let phase = PHASE.TITLE;
let archiveReturnTo = PHASE.TITLE;
let lastEnding = null;

// ============================================================================
// Renderer / Pixel Pipeline / Audio
// ============================================================================

const viewportEl = document.getElementById('viewport');

const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x030504, 1);
viewportEl.appendChild(renderer.domElement);

const pixelRenderer = new PixelRenderer(renderer, { width: PIXEL_WIDTH, height: PIXEL_HEIGHT });

const audio = new SynthAudio();
let audioUnlocked = false;
let currentLightMode = 'yellow';

async function unlockAudio() {
  if (audioUnlocked) return true;
  const running = await audio.resume();
  if (running) {
    audioUnlocked = true;
    audio.startAmbience();
    audio.setLightMode(currentLightMode);
  }
  return running;
}

function requestPointerLockSafe() {
  const el = renderer.domElement;
  if (!el || document.pointerLockElement === el || typeof el.requestPointerLock !== 'function') {
    return;
  }
  try {
    const res = el.requestPointerLock();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {
        // Pointer lock can be rejected in embedded contexts; drag-look remains active
      });
    }
  } catch {
    // Fallback to drag-look seamlessly
  }
}

// ============================================================================
// Scene / Camera / World
// ============================================================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030504);
scene.fog = new THREE.FogExp2(0x050806, 0.135);

const camera = new THREE.PerspectiveCamera(
  66,
  window.innerWidth / Math.max(1, window.innerHeight),
  0.06,
  28
);
camera.rotation.order = 'YXZ';
scene.add(camera);

const textures = createTextureSet();
const corridor = new CorridorScene({ scene, textures, floorNumber: 1 });

const lighting = new LightingSystem({
  scene,
  camera,
  corridor,
  pixelRenderer,
  onLightModeChange: (mode) => {
    currentLightMode = mode;
    audio.setLightMode(mode);
    corridor.setLightMode(mode);
  },
  onToast: (msg, isAlert, durationMs) => {
    if (phase === PHASE.PLAYING) {
      ui.toast(msg, isAlert, durationMs);
    }
  },
});

// ============================================================================
// PlayerController
// ============================================================================

const player = new PlayerController({
  camera,
  corridor,
  domElement: renderer.domElement,
  audio,
  entryPos: { x: 0.05, z: -4.85 },
  upTriggerZ: 5.25,
  downTriggerZ: -6.25,
  onStairTransition: (direction) => manager.handleStairTransition(direction),
  onInteractMeterBox: () => manager.handleMeterBox(),
  onKnockDoor: (unitLabel) => manager.handleKnock(unitLabel),
  onFlashlightToggle: () => manager.handleFlashlightToggle(),
  onTapFlicker: () => manager.handleTapFlicker(),
  onStomp: () => manager.handleStomp(),
  onFirstClick: () => unlockAudio(),
});
player.attach();
player.setInputEnabled(false);

// ============================================================================
// UIManager
// ============================================================================

const ui = new UIManager({
  onStart: () => startGame(),
  onOpenArchive: (from) => openArchive(from),
  onCloseArchive: () => closeArchive(),
  onClearArchive: () => {
    manager.clearArchive();
    ui.showArchive(manager.getArchiveData());
    ui.toast('图鉴存档已清空。', false, 2000);
  },
  onRestart: () => startGame(),
  onReturnTitle: () => returnToTitle(),
  onCloseClipboard: (fromClick = false) => closeClipboard(fromClick),
});

// ============================================================================
// AnomalyManager（楼层状态机 + 实时违规判官）
// ============================================================================

let objectiveText = '';

const manager = new AnomalyManager({
  corridor,
  lighting,
  player,
  audio,
  pixelRenderer,
  onToast: (msg, isAlert, ms) => ui.toast(msg, isAlert, ms),
  onObjective: (text) => {
    objectiveText = text;
  },
  onFloorChange: () => {
    const notices = manager.drainNotices();
    if (notices.length) ui.toast(notices.join('　·　'), false, 3400);
    refreshHud();
  },
  onRecordChange: () => refreshHud(),
  onJumpscareStart: (info) => {
    setPhase(PHASE.JUMPSCARE);
    ui.showJumpscare(info);
  },
  onJumpscareEnd: () => {
    ui.hideJumpscare();
    setPhase(PHASE.PLAYING);
    manager.drainNotices();
    refreshHud();
  },
  onEnding: (payload) => {
    lastEnding = payload;
    setPhase(PHASE.ENDING);
    ui.showEnding(payload);
  },
  onStoryNote: (frag) => {
    ui.toast(`老周留下了东西：「${frag.title}」已夹进木夹板。按 Tab 查看。`, false, 4200);
  },
});

// 初始灯光 / 走廊为 1F 正常态（标题页背景）
function resetBackdropScene() {
  manager.stopOpera();
  pixelRenderer.setGlitch(0);
  pixelRenderer.setRedTint(0);
  lighting.setMode('yellow');
  lighting.setFlashlight(true, { announce: false });
  corridor.setMeterBoxOpen(false);
  corridor.setFloorNumber(1);
  corridor.setAnomaly(1);
  corridor.setLightMode('yellow');
}

resetBackdropScene();

// ============================================================================
// 状态机与 PointerLock 协同
// ============================================================================

function syncPointerLockHud() {
  ui.setPointerLocked(document.pointerLockElement === renderer.domElement);
}

function setPhase(next) {
  phase = next;
  const playing = next === PHASE.PLAYING;

  player.setInputEnabled(playing);
  ui.setGameHudVisible(playing);

  if (!playing) {
    player.releasePointerLock();
    ui.setInteractPrompt(null);
    ui.hideReading();
  }
  if (next !== PHASE.CLIPBOARD) ui.closeClipboard();
  if (next !== PHASE.JUMPSCARE) ui.hideJumpscare();
  if (next !== PHASE.ENDING) ui.hideEnding();
  if (next !== PHASE.ARCHIVE) ui.hideArchive();
  if (next !== PHASE.TITLE) ui.hideTitle();

  syncPointerLockHud();
  refreshHud();
}

function startGame() {
  unlockAudio();
  lastEnding = null;
  manager.startRun();
  setPhase(PHASE.PLAYING);
  requestPointerLockSafe();
  ui.toast('零点整。幸福里 4 号楼，一楼。按 Tab 随时翻开抄表守则。', false, 4200);
}

function returnToTitle() {
  ui.clearToast();
  resetBackdropScene();
  setPhase(PHASE.TITLE);
  ui.showTitle(manager.getArchiveData());
}

function openArchive(from) {
  archiveReturnTo = from === 'ending' ? PHASE.ENDING : PHASE.TITLE;
  setPhase(PHASE.ARCHIVE);
  ui.showArchive(manager.getArchiveData());
}

function closeArchive() {
  if (archiveReturnTo === PHASE.ENDING && lastEnding) {
    setPhase(PHASE.ENDING);
    ui.showEnding(lastEnding);
  } else {
    setPhase(PHASE.TITLE);
    ui.showTitle(manager.getArchiveData());
  }
}

function openClipboard() {
  setPhase(PHASE.CLIPBOARD);
  ui.openClipboard(manager.getClipboardData());
}

function closeClipboard(relockPointer = false) {
  ui.closeClipboard();
  setPhase(PHASE.PLAYING);
  if (relockPointer) {
    requestPointerLockSafe();
  }
}

// ============================================================================
// 键盘：Tab 夹板 / Esc 返回 / F9 调试 / 调试热键
// ============================================================================

let glitchPulse = 0;
const GLITCH_DECAY = 0.78;
let debugCoughTimer = null;

function onKeyDown(e) {
  // ---- F9：调试面板开关（任何状态可用） ----
  if (e.code === 'F9') {
    e.preventDefault();
    ui.setDebugEnabled(!ui.isDebugEnabled());
    refreshDebug();
    return;
  }

  // ---- Tab：举起 / 放下木夹板 ----
  if (e.code === 'Tab') {
    e.preventDefault();
    if (phase === PHASE.PLAYING) openClipboard();
    else if (phase === PHASE.CLIPBOARD) closeClipboard(false);
    return;
  }

  if (e.code === 'Escape') {
    if (phase === PHASE.CLIPBOARD) {
      closeClipboard(false);
      return;
    }
    if (phase === PHASE.ARCHIVE) {
      closeArchive();
      return;
    }
  }

  if (e.repeat) return;

  // ---- 以下仅在正式游玩且调试面板展开时生效 ----
  if (phase !== PHASE.PLAYING || !ui.isDebugEnabled()) return;
  unlockAudio();

  switch (e.code) {
    case 'KeyL':
      if (currentLightMode === 'yellow' || currentLightMode === 'off') {
        lighting.setMode('red', { announce: true });
      } else if (currentLightMode === 'red') {
        lighting.setMode('blackout', { announce: true });
      } else {
        lighting.setMode('yellow', { announce: true });
      }
      break;
    case 'Digit1': manager.debugForceAnomaly(1); break;
    case 'Digit2': manager.debugForceAnomaly(2); break;
    case 'Digit3': manager.debugForceAnomaly(3); break;
    case 'Digit4': manager.debugForceAnomaly(4); break;
    case 'Digit5': manager.debugForceAnomaly(5); break;
    case 'Digit6': manager.debugForceAnomaly(6); break;
    case 'Digit7': manager.debugForceAnomaly(7); break;
    case 'Digit8': manager.debugForceAnomaly(8); break;
    case 'Digit9': manager.debugForceAnomaly(9); break;
    case 'Digit0': manager.debugForceAnomaly(10); break;
    case 'Minus': manager.debugForceAnomaly(11); break;
    case 'Equal': manager.debugForceAnomaly(12); break;
    case 'BracketLeft':
    case 'Backquote':
      manager.debugForceAnomaly(13);
      break;
    case 'KeyG':
      glitchPulse = 1.0;
      audio.playJumpscare();
      ui.toast('[调试] 故障撕裂 + 处决音效脉冲', true, 1800);
      break;
    case 'KeyK':
      audio.playKnockDoor();
      ui.toast('[调试] 全局敲门测试', false, 1500);
      if (debugCoughTimer !== null) clearTimeout(debugCoughTimer);
      debugCoughTimer = setTimeout(() => {
        debugCoughTimer = null;
        audio.playCoughBehindDoor();
      }, 900);
      break;
    case 'KeyO':
      if (manager.operaPlaying) manager.stopOpera();
      else manager.startOpera();
      ui.toast(`[调试] 京剧收音机：${manager.operaPlaying ? '播送' : '静音'}`, false, 1600);
      break;
    case 'KeyN':
      ui.toast('[调试] 强制走上行楼梯结算本层', false, 1600);
      manager.handleStairTransition('up');
      break;
    default:
      break;
  }
}

function onWindowBlur() {
  if (player.keysDown) player.keysDown.clear();
  player.isDraggingLook = false;
}

function onResize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  pixelRenderer.setSize(w, h);
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('blur', onWindowBlur);
window.addEventListener('resize', onResize);
document.addEventListener('pointerlockchange', syncPointerLockHud);

// ============================================================================
// HUD 刷新
// ============================================================================

function refreshHud() {
  if (phase !== PHASE.PLAYING) return;
  ui.updateHud({
    floor: manager.floor,
    clock: manager.getClockString(),
    recordLabel: manager.getRecordLabel(),
    signed: manager.recordState === RECORD_STATE.SIGNED,
    objective: objectiveText,
  });
}

function interactPromptText(focus) {
  if (!focus) return null;
  if (typeof manager.getInteractPrompt === 'function') {
    const custom = manager.getInteractPrompt(focus);
    if (custom !== undefined) return custom;
  }
  if (focus === 'meterBox') {
    if (manager.settlement === 'opera') return '戏腔未歇，此刻勿抄表（低头走上行楼梯）';
    if (manager.recordState === RECORD_STATE.SIGNED) return '本层记录单已签字 ✓（请走上行楼梯）';
    return corridor.isMeterBoxOpen()
      ? '[E] 确认无异常并签字画勾（若见异常切勿按 E，直接退避）'
      : '[E] 拉开铁皮电表箱';
  }
  if (focus.startsWith('door:')) return `[R] 敲门三下（${focus.slice(5)} 户）`;
  if (focus === 'notice') return '查看红纸公告栏';
  if (focus === 'poster') return '查看安全用电宣传画';
  return null;
}

function refreshDebug() {
  if (!ui.isDebugEnabled()) return;
  const s = player.getSensorState();
  const def = getAnomaly(manager.anomalyId);
  const counts = player.getTransitionCount();
  const archiveTotal = manager.getTotalAnomalies();

  const tags = [];
  if (s.isLookingDown) tags.push('低头');
  if (s.isLookingBack) tags.push('回头');
  if (s.isStill) tags.push('静止');
  else if (s.isMoving) tags.push('移动');
  const sensorText = tags.length
    ? tags.join('·')
    : `俯${s.pitchDeg.toFixed(0)}° 速${(s.speed * 100).toFixed(0)}`;

  const lightText =
    currentLightMode === 'yellow'
      ? `黄灯 (${lighting.soundLightTimer.toFixed(1)}s)`
      : currentLightMode === 'off'
        ? '已熄灭'
        : currentLightMode === 'red'
          ? '血红异常'
          : '整层停电';

  ui.updateDebug({
    'stat-res': `${PIXEL_WIDTH}×${PIXEL_HEIGHT}`,
    'stat-phase': phase,
    'stat-light': {
      text: lightText,
      cls: currentLightMode === 'red' || currentLightMode === 'blackout' ? 'danger' : 'ok',
    },
    'stat-flash': {
      text: lighting.flashlightOn ? '开启' : '关闭',
      cls: lighting.flashlightOn ? 'ok' : '',
    },
    'stat-meter': corridor.isMeterBoxOpen() ? '已拉开' : '关闭',
    'stat-anomaly': { text: `${def.id}. ${def.name}`, cls: def.danger ? 'danger' : 'ok' },
    'stat-settle': manager.settlement,
    'stat-taboo': manager.taboo ? manager.taboo.phase : '—',
    'stat-led': manager.ledUnit,
    'stat-opera': {
      text: manager.operaPlaying ? '播送中' : '静音',
      cls: manager.operaPlaying ? 'danger' : '',
    },
    'stat-floor': `${manager.floor}F / 7F`,
    'stat-stair': `上行${counts.up} 下行${counts.down}`,
    'stat-sensor': { text: sensorText, cls: s.isLookingBack ? 'danger' : 'ok' },
    'stat-archive': `${manager.archive.unlocked.length} / ${archiveTotal}`,
  });
}

// ============================================================================
// Main Frame Loop
// ============================================================================

let lastTime = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;
let hudTickAccum = 0;
let animFrameId = 0;

function animate(now) {
  animFrameId = requestAnimationFrame(animate);

  const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) * 0.001));
  lastTime = now;

  // ---- FPS（仅调试面板） ----
  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.3) {
    if (ui.isDebugEnabled()) {
      const fps = Math.round(fpsFrames / fpsAccum);
      ui.updateDebug({ 'stat-fps': { text: `${fps}`, cls: fps >= 45 ? 'ok' : '' } });
    }
    fpsFrames = 0;
    fpsAccum = 0;
  }

  // ---- 按状态机推进模拟（CLIPBOARD 真正暂停时间与灯光倒计时） ----
  if (phase === PHASE.TITLE || phase === PHASE.ARCHIVE || phase === PHASE.ENDING) {
    // 标题 / 图鉴 / 结局背景：走廊缓慢横摇，灯光常亮微颤不熄灭
    camera.position.set(0.05, 1.56, -3.2);
    camera.rotation.y = Math.PI + Math.sin(now * 0.00013) * 0.35;
    camera.rotation.x = -0.03 + Math.sin(now * 0.00021) * 0.04;
    camera.rotation.z = 0;
    lighting.update(dt, now, { soundActive: true });
    corridor.update(dt, now, { playerX: camera.position.x, playerZ: camera.position.z });
  } else if (phase === PHASE.PLAYING) {
    player.update(dt, now);
    const activeGlitch = manager.isExecuting() ? 0.85 : manager.penalty ? 0.45 : glitchPulse;
    const shake = activeGlitch > 0.02 ? (Math.random() - 0.5) * 0.045 * activeGlitch : 0;
    camera.rotation.y = player.yaw + shake;
    camera.rotation.x = player.pitch + shake * 0.6;
    camera.rotation.z = activeGlitch > 0.02 ? (Math.random() - 0.5) * 0.06 * activeGlitch : 0;

    player.updateAim();
    lighting.update(dt, now, { soundActive: player.soundActive > 0 });
    manager.update(dt, now);
    corridor.update(dt, now, { playerX: camera.position.x, playerZ: camera.position.z });
  } else if (phase === PHASE.JUMPSCARE) {
    // 处决演出期间继续推进 1.5s 演出计时与画面剧烈震颤
    const activeGlitch = manager.isExecuting() ? 0.85 : 0.6;
    const shake = (Math.random() - 0.5) * 0.065 * activeGlitch;
    camera.rotation.y = player.yaw + shake;
    camera.rotation.x = player.pitch + shake * 0.6;
    camera.rotation.z = (Math.random() - 0.5) * 0.08 * activeGlitch;
    manager.update(dt, now);
    corridor.update(dt, now, { playerX: camera.position.x, playerZ: camera.position.z });
  }
  // phase === PHASE.CLIPBOARD: 暂停所有模拟与计时，保持当前画面渲染在木夹板后方

  // ---- 后处理：演出期间由 AnomalyManager 接管 ----
  if (glitchPulse > 0) glitchPulse = Math.max(0, glitchPulse - dt * GLITCH_DECAY);
  if (!manager.hasVisualOverride()) {
    const operaBaseline =
      phase === PHASE.PLAYING && manager.operaPlaying
        ? 0.045 + 0.025 * Math.sin(now * 0.011)
        : 0;
    pixelRenderer.setGlitch(Math.min(1, Math.max(glitchPulse, operaBaseline)));
  }

  // ---- HUD / 纸面阅读 / 调试面板 ----
  hudTickAccum += dt;
  if (hudTickAccum >= 0.1) {
    hudTickAccum = 0;
    if (phase === PHASE.PLAYING) {
      refreshHud();
      const focus = player.focusedInteractable;
      ui.setInteractPrompt(interactPromptText(focus));
      const reading = manager.getReadingFor(focus);
      if (reading) ui.showReading(reading);
      else ui.hideReading();
    }
    refreshDebug();
  }

  pixelRenderer.render(scene, camera, dt);
}

// ============================================================================
// 启动
// ============================================================================

setPhase(PHASE.TITLE);
ui.showTitle(manager.getArchiveData());
animFrameId = requestAnimationFrame(animate);

// ============================================================================
// 资源回收
// ============================================================================

function cleanup() {
  cancelAnimationFrame(animFrameId);
  if (debugCoughTimer !== null) {
    clearTimeout(debugCoughTimer);
    debugCoughTimer = null;
  }
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('pointerlockchange', syncPointerLockHud);

  ui.dispose();
  manager.dispose();
  player.dispose();
  corridor.dispose();
  lighting.dispose();
  textures.dispose();
  pixelRenderer.dispose();
  audio.dispose();
  renderer.dispose();
}

window.addEventListener('beforeunload', cleanup);
