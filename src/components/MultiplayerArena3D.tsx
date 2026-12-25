import React, { useEffect, useRef } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import { getGhostClassByHotkey } from '../multiplayer/classes';
import {
  mpClientStore,
  type MpClientStore,
} from '../multiplayer/mpClientStore';
import {
  mpWsClient,
  type MpWsClient,
} from '../multiplayer/mpWsClient';
import { SpatialVoiceClient } from '../multiplayer/spatialVoiceClient';
import {
  clampFpPitch,
  localInputToWorldXZ,
  type MpCameraMode,
} from '../scene/mpCameraEngine';
import { MpDistrictRenderer } from '../scene/mpDistrictRenderer';
import {
  createPointerLockFilterState,
  sanitizePointerDragMove,
  sanitizePointerLockMove,
} from '../utils/cameraLookEngine';
import type { FootstepVariant } from '../utils/footstepEngine';

export interface MultiplayerArena3DProps {
  /** 可选自定义联机状态 Store（默认全局 mpClientStore） */
  store?: MpClientStore;
  /** 可选自定义 WebSocket 客户端（默认全局 mpWsClient） */
  wsClient?: MpWsClient;
  /** 相机模式切换回调（fp_intro -> fp_active） */
  onCameraModeChange?: (mode: MpCameraMode) => void;
  /** 外层容器自定义类名 */
  className?: string;
  /** 外层容器自定义样式 */
  style?: React.CSSProperties;
}

const INPUT_SEND_INTERVAL_MS = 50; // 20Hz authoritative input tick

function isTextInputFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return false;
}

/**
 * 《幸福里 404：百鬼夜签》540p 复古像素 **纯第一人称** 3D 联机大沙盘画布组件
 * --------------------------------------------------------------------------
 * - 点击画布请求 Pointer Lock，结合 cameraLookEngine 防抖算法实现丝滑 360° 环顾与俯仰
 * - 支持未锁指针时按住鼠标左键拖拽环顾兜底（适配无锁测试与触控板）
 * - WASD 按第一人称 yaw 旋转转换为世界坐标移动（W 恒朝准星前方、D 恒朝右侧横移）
 * - 零 60Hz React 重渲染；全复用 ambientAudio 真实 .ogg 样本（零手写合成音效）
 */
export const MultiplayerArena3D: React.FC<MultiplayerArena3DProps> = ({
  store = mpClientStore,
  wsClient = mpWsClient,
  onCameraModeChange,
  className,
  style,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCameraModeChangeRef = useRef(onCameraModeChange);
  onCameraModeChangeRef.current = onCameraModeChange;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const renderer = new MpDistrictRenderer({
      canvas,
      onCameraModeChange: (mode) => {
        store.setState({ cameraMode: mode });
        onCameraModeChangeRef.current?.(mode);
      },
    });

    // Real Web Audio 3D spatial voice client (zero synthesis)
    const voiceClient = new SpatialVoiceClient({
      voiceActivation: false,
      onVoiceFrame: (frame) => {
        wsClient.sendVoiceFrame({
          audioBase64: frame.base64Audio,
          mimeType: frame.mimeType,
          level: frame.level,
          speaking: true,
        });
      },
      onVoiceClip: (clip) => {
        wsClient.uploadVoiceClip({
          audioBase64: clip.base64Audio,
          mimeType: clip.mimeType,
          durationMs: clip.durationMs,
          level: clip.peakLevel,
        });
      },
      onMicLevel: (level, active) => {
        store.setState({
          micLevel: level,
          isSpeaking: active,
        });
      },
    });

    const unsubRelay = wsClient.onVoiceRelay((pkt) => {
      void voiceClient.playSpatialVoiceFrame(
        pkt.senderId,
        pkt.audioBase64,
        pkt.mimeType,
        pkt.relX,
        pkt.relZ,
        pkt.occluded,
        pkt.isMimic
      );
    });

    const unsubMimic = wsClient.onVoiceMimicPlay((pkt) => {
      renderer.triggerShake(0.24);
      if (pkt.audioBase64 && pkt.mimeType) {
        void voiceClient.playSpatialVoiceFrame(
          `mimic:${pkt.clipId}`,
          pkt.audioBase64,
          pkt.mimeType,
          pkt.relX,
          pkt.relZ,
          pkt.occluded,
          true
        );
      } else {
        ambientAudio.playGhostWhisper(0.55);
      }
    });

    const pushSnapshotToRenderer = () => {
      const s = store.getSnapshot();
      renderer.applySnapshot(
        {
          type: 'snapshot',
          tick: s.tick,
          serverTime: s.serverTime,
          phase: s.phase,
          phaseRemainingSec: s.phaseRemainingSec,
          mapSize: s.mapSize,
          mapHalfSize: s.mapHalfSize,
          ringCount: s.ringCount,
          threat: s.threat ?? {
            playerCount: s.totalPlayers || 1,
            humanAliveCount: s.humanAliveCount,
            ghostCount: s.ghostCount,
            aiGhostCount: s.aiGhosts.length,
            threatTier: 1,
            mapSize: s.mapSize,
            mapHalfSize: s.mapHalfSize,
            ringCount: s.ringCount,
            sealTargetCount: s.sealTargetCount,
            sealCompletedCount: s.sealedCount,
            llmIntervalSec: 18,
            ghostMoveSpeed: 3.6,
            ghostDetectRadius: 16,
          },
          selfState: s.selfState ?? undefined,
          players: s.players,
          aiGhosts: s.aiGhosts,
          sealNodes: s.sealNodes,
          worldObjects: s.worldObjects,
          activeRule: s.activeRule,
          llmDirective: s.llmDirective,
          phenomena: s.phenomena,
          ripples: s.ripples,
          totalPlayers: s.totalPlayers,
          humanAliveCount: s.humanAliveCount,
          ghostCount: s.ghostCount,
          sealedCount: s.sealedCount,
          sealTargetCount: s.sealTargetCount,
        },
        s.selfId
      );
    };

    // Mutable control state (declared BEFORE subscribe to avoid TDZ)
    const keysDown = new Set<string>();
    let aimYaw = store.getSnapshot().selfState?.yaw ?? 0;
    let aimPitch = 0;
    let flashlightOn = store.getSnapshot().flashlightOn;
    let inputSeq = 0;
    let pttHeld = false;
    let micBootAttempted = false;
    let lastFootstepVariant: FootstepVariant | null = null;
    let lastFootstepMs = 0;
    let lastHeartbeatMs = 0;
    let lastSealedCount = store.getSnapshot().sealedCount;
    let lastInteractLabel: string | null = null;

    // Pointer-lock + fallback drag state
    let pointerLockFilter = createPointerLockFilterState(0);
    let dragging = false;
    let dragPointerId: number | null = null;
    let dragLastX = 0;
    let dragLastY = 0;

    let lastSeenTick = -1;
    let lastSeenPhase = store.getSnapshot().phase;
    pushSnapshotToRenderer();

    const unsubStore = store.subscribe(() => {
      const s = store.getSnapshot();
      if (s.sealedCount > lastSealedCount) {
        ambientAudio.playSignCheck();
        renderer.triggerArmsAction('sign');
        renderer.triggerShake(0.24);
      }
      lastSealedCount = s.sealedCount;
      if (s.tick !== lastSeenTick || s.phase !== lastSeenPhase) {
        lastSeenTick = s.tick;
        lastSeenPhase = s.phase;
        pushSnapshotToRenderer();
        const nextLabel = renderer.getNearbyInteractLabel();
        if (nextLabel !== lastInteractLabel) {
          lastInteractLabel = nextLabel;
          store.setState({ nearbyInteractLabel: nextLabel });
        }
      }
    });

    const ensureMicStarted = () => {
      if (micBootAttempted) return;
      micBootAttempted = true;
      void voiceClient
        .startMic()
        .then(() => {
          store.setState({ micActive: true });
        })
        .catch(() => {
          micBootAttempted = false;
          store.setState({ micActive: false });
        });
    };

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === canvas;
      if (locked) {
        pointerLockFilter = createPointerLockFilterState(performance.now());
      }
      store.setState({ pointerLocked: locked });
    };

    const handlePointerDown = (e: PointerEvent) => {
      ambientAudio.unlock();
      if (e.button === 0 && !isTextInputFocused()) {
        if (document.pointerLockElement !== canvas) {
          try {
            const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Pointer Lock may be blocked in automated headless contexts; drag fallback handles look
          }
          dragging = true;
          dragPointerId = e.pointerId;
          dragLastX = e.clientX;
          dragLastY = e.clientY;
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (dragPointerId === null || e.pointerId === dragPointerId) {
        dragging = false;
        dragPointerId = null;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) {
        const res = sanitizePointerLockMove(
          pointerLockFilter,
          e.movementX,
          e.movementY,
          performance.now()
        );
        pointerLockFilter = res.state;
        if (!res.result.rejectedSpike) {
          aimYaw += res.result.deltaYaw;
          aimPitch = clampFpPitch(aimPitch + res.result.deltaPitch);
          renderer.setLocalControlState(aimYaw, aimPitch, flashlightOn);
        }
        return;
      }
      if (dragging) {
        const res = sanitizePointerDragMove(
          e.clientX,
          e.clientY,
          dragLastX,
          dragLastY,
          e.buttons,
          e.pointerId,
          dragPointerId
        );
        if (res.shouldCancelDrag) {
          dragging = false;
          dragPointerId = null;
          return;
        }
        if (res.ignorePointer) return;
        dragLastX = res.nextLastX;
        dragLastY = res.nextLastY;
        if (!res.rejectedSpike) {
          aimYaw += res.deltaYaw;
          aimPitch = clampFpPitch(aimPitch + res.deltaPitch);
          renderer.setLocalControlState(aimYaw, aimPitch, flashlightOn);
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTextInputFocused()) return;
      const code = e.code;
      keysDown.add(code);
      if (e.repeat) return;

      const s = store.getSnapshot();

      // Instant ghost reincarnation class selection via keys 1–4
      if (s.selfState?.awaitingReincarnation || s.reincarnationOpen) {
        const ghostClass = getGhostClassByHotkey(e.key);
        if (ghostClass) {
          wsClient.selectClass(ghostClass);
          store.setReincarnationOpen(false);
          renderer.triggerShake(0.32);
          return;
        }
      }

      if (code === 'KeyF') {
        flashlightOn = !flashlightOn;
        ambientAudio.unlock();
        ambientAudio.playFlashlightClick(flashlightOn);
        renderer.triggerArmsAction('flashlight_on');
        renderer.setLocalControlState(aimYaw, aimPitch, flashlightOn);
        store.setState({ flashlightOn });
      } else if (code === 'KeyE') {
        ambientAudio.unlock();
        if (s.selfState) {
          const nearSeal = s.sealNodes.some(
            (n) => !n.sealed && Math.hypot(n.x - s.selfState!.x, n.z - s.selfState!.z) <= 3.6
          );
          if (nearSeal) {
            ambientAudio.playBreakerThrow();
            renderer.triggerArmsAction('pull_breaker');
          } else {
            ambientAudio.playPaperFlip();
            renderer.triggerArmsAction('knock');
          }
        }
        wsClient.interact();
      } else if (code === 'KeyQ') {
        ambientAudio.unlock();
        if (s.selfState?.role === 'ghost') {
          ambientAudio.playGhostPursuitStinger();
        } else {
          ambientAudio.playGhostBeamSnap();
          renderer.triggerArmsAction('sign');
        }
        const targetX = s.selfState ? s.selfState.x - Math.sin(aimYaw) * 4.5 : undefined;
        const targetZ = s.selfState ? s.selfState.z - Math.cos(aimYaw) * 4.5 : undefined;
        wsClient.useSkill({ targetX, targetZ });
        renderer.triggerShake(0.28);
      } else if (code === 'KeyV') {
        if (!pttHeld) {
          pttHeld = true;
          ensureMicStarted();
          voiceClient.setPushToTalk(true);
          store.setState({ isSpeaking: true });
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
      if (e.code === 'KeyV' && pttHeld) {
        pttHeld = false;
        voiceClient.setPushToTalk(false);
        store.setState({ isSpeaking: false });
      }
    };

    const handleBlur = () => {
      keysDown.clear();
      dragging = false;
      dragPointerId = null;
      if (pttHeld) {
        pttHeld = false;
        voiceClient.setPushToTalk(false);
        store.setState({ isSpeaking: false });
      }
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('blur', handleBlur);
    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);

    const applyResize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        renderer.resize(rect.width, rect.height);
      }
    };
    applyResize();
    const ro = new ResizeObserver(applyResize);
    ro.observe(container);

    // 20Hz authoritative input sender + real .ogg footstep / proximity heartbeat cues
    const inputTimer = window.setInterval(() => {
      const s = store.getSnapshot();
      const nowMs = performance.now();

      let forward = 0;
      let right = 0;
      if (!isTextInputFocused()) {
        if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) forward += 1;
        if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) forward -= 1;
        if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) right += 1;
        if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) right -= 1;
      }
      const sprinting = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
      const { moveX, moveZ } = localInputToWorldXZ(forward, right, aimYaw);
      const speedRatio = Math.hypot(moveX, moveZ);

      renderer.setLocalControlState(aimYaw, aimPitch, flashlightOn, speedRatio, sprinting);

      if (wsClient.isOpen && (s.phase === 'playing' || s.phase === 'intro_ascend')) {
        inputSeq += 1;
        wsClient.send({
          type: 'input',
          seq: inputSeq,
          moveX,
          moveZ,
          aimYaw,
          pitch: aimPitch,
          flashlightOn,
          interacting: keysDown.has('KeyE'),
          sprint: sprinting,
        });

        if (s.phase === 'playing' && speedRatio > 0.1 && ambientAudio.isUnlocked()) {
          const stepGapMs = sprinting ? 250 : 360;
          if (nowMs - lastFootstepMs >= stepGapMs) {
            lastFootstepMs = nowMs;
            lastFootstepVariant = ambientAudio.playRandomizedFootstep(lastFootstepVariant);
          }
        }
      }

      // Proximity heartbeat pressure when ghost is within 14m
      if (s.phase === 'playing' && s.selfState && s.selfState.role === 'human' && ambientAudio.isUnlocked()) {
        let nearestDist = 999;
        for (const g of s.aiGhosts) {
          const d = Math.hypot(g.x - s.selfState.x, g.z - s.selfState.z);
          if (d < nearestDist) nearestDist = d;
        }
        for (const p of s.players) {
          if (p.id !== s.selfId && p.role === 'ghost' && p.alive && !p.awaitingReincarnation) {
            const d = Math.hypot(p.x - s.selfState.x, p.z - s.selfState.z);
            if (d < nearestDist) nearestDist = d;
          }
        }
        if (nearestDist <= 14.0) {
          const tension = Math.max(0, Math.min(1, 1 - nearestDist / 14.0));
          const intervalMs = 1050 - tension * 620;
          if (nowMs - lastHeartbeatMs >= intervalMs) {
            lastHeartbeatMs = nowMs;
            ambientAudio.playHeartbeatPulse(0.28 + tension * 0.55, tension, 220 - tension * 120);
          }
        }
      }
    }, INPUT_SEND_INTERVAL_MS);

    let rafId = 0;
    const loop = () => {
      renderer.renderFrame();
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearInterval(inputTimer);
      ro.disconnect();
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('blur', handleBlur);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      if (document.pointerLockElement === canvas) {
        try {
          document.exitPointerLock?.();
        } catch {
          // ignore
        }
      }
      store.setState({ pointerLocked: false, nearbyInteractLabel: null });
      unsubStore();
      unsubRelay();
      unsubMimic();
      voiceClient.dispose();
      renderer.dispose();
    };
  }, [store, wsClient]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        backgroundColor: '#060b11',
        ...style,
      }}
      data-mp-arena="true"
    >
      <canvas
        ref={canvasRef}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          imageRendering: 'pixelated',
          cursor: 'crosshair',
        }}
      />
    </div>
  );
};

export default MultiplayerArena3D;
