/**
 * @module MultiplayerHud
 * 《幸福里 404：百鬼夜签》极简大白话 1999 民俗俯视角联机 HUD
 * ------------------------------------------------------------------
 * 所有高频状态走 mpClientStore + useSyncExternalStore 量化订阅，
 * 避免 20Hz 快照引起整棵 UI 树无谓重渲染。
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Bell,
  Compass,
  Eye,
  Flame,
  Flashlight,
  Ghost,
  HelpCircle,
  LogOut,
  Mic,
  MicOff,
  Radio,
  Send,
  ShieldAlert,
  Skull,
  Sparkles,
  Users,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  GHOST_CLASS_LIST,
  getClassMeta,
  getGhostClassByHotkey,
} from '../multiplayer/classes.ts';
import { buildDistrictMap } from '../multiplayer/districtMap.ts';
import {
  attachMpDatasetMirror,
  findNearestUnsealedNode,
  formatRuleKindLabel,
  mpClientStore,
  mpShallowEqual,
  selectMpActiveRule,
  selectMpChatMessages,
  selectMpLlmDirective,
  selectMpMicQuantized,
  selectMpPhase,
  selectMpSkillBar,
  selectMpTopBar,
  selectMpVoiceClips,
  type MpClientState,
  type MpClientStore,
  type MpEqualityFn,
} from '../multiplayer/mpClientStore.ts';
import { mpWsClient, type MpWsClient } from '../multiplayer/mpWsClient.ts';
import type { GhostClassId, MpClassId } from '../multiplayer/protocol.ts';

export interface MultiplayerHudProps {
  /** 可选自定义 Store（默认全局 mpClientStore） */
  store?: MpClientStore;
  /** 可选自定义 WS 客户端（默认全局 mpWsClient） */
  wsClient?: MpWsClient;
  /** 返回单机主标题 */
  onLeaveToTitle: () => void;
  /** 局终返回联机大厅（未传时默认复位到 lobby 并保留连接） */
  onReturnToLobby?: () => void;
  /** 鬼玩家点击 VoiceVault 盗声原声切片回调（未传时直接调用 wsClient.ghostPlayClip） */
  onPlayVoiceClip?: (clipId: string) => void;
}

export function useMpSelector<T>(
  store: MpClientStore,
  selector: (state: MpClientState) => T,
  isEqual: MpEqualityFn<T> = Object.is,
): T {
  const selectorRef = useRef(selector);
  const isEqualRef = useRef(isEqual);
  selectorRef.current = selector;
  isEqualRef.current = isEqual;

  const cacheRef = useRef<{ state: MpClientState; value: T } | null>(null);

  const getSnapshot = useCallback((): T => {
    const state = store.getState();
    const cached = cacheRef.current;
    if (cached && cached.state === state) return cached.value;
    const next = selectorRef.current(state);
    if (cached && isEqualRef.current(cached.value, next)) {
      cacheRef.current = { state, value: cached.value };
      return cached.value;
    }
    cacheRef.current = { state, value: next };
    return next;
  }, [store]);

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

const GHOST_PLAIN_DESC: Record<GhostClassId, string> = {
  painted_skin: '伪装活人；按 Q 播放队友原声诱杀。',
  blink_effigy: '跑得最快；按 Q 穿墙闪现 8.5 米突袭。',
  maze_phantom: '按 Q 造一堵假墙挡路遮视野 14 秒。',
  crimson_mist: '按 Q 放血雾弄瞎手电并倒扣封印进度。',
};

function renderSkillIcon(classId: string | null) {
  switch (classId) {
    case 'yinyang_eye':
      return <Eye className="h-5 w-5" aria-hidden="true" />;
    case 'electrician':
      return <Zap className="h-5 w-5" aria-hidden="true" />;
    case 'soul_caller':
      return <Bell className="h-5 w-5" aria-hidden="true" />;
    case 'talisman_scribe':
      return <Flame className="h-5 w-5" aria-hidden="true" />;
    case 'painted_skin':
      return <Volume2 className="h-5 w-5" aria-hidden="true" />;
    case 'blink_effigy':
      return <Sparkles className="h-5 w-5" aria-hidden="true" />;
    case 'maze_phantom':
      return <Compass className="h-5 w-5" aria-hidden="true" />;
    case 'crimson_mist':
      return <Skull className="h-5 w-5" aria-hidden="true" />;
    default:
      return <Ghost className="h-5 w-5" aria-hidden="true" />;
  }
}

function formatSecondsClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function shortenZoneName(name: string): string {
  return name
    .replace('幸福', '')
    .replace('国营', '')
    .replace('老式', '')
    .replace('末班', '')
    .replace('废墟', '')
    .slice(0, 4);
}

/** 136×136 SVG 1999 街区简图（联机沙盘专属，一眼看清位置与封印目标） */
const DistrictMinimap: React.FC<{ store: MpClientStore }> = React.memo(
  ({ store }) => {
    const totalPlayers = useMpSelector(store, (s) => s.totalPlayers || s.players.length || 1);
    const mapSize = useMpSelector(store, (s) => s.mapSize);
    const selfId = useMpSelector(store, (s) => s.selfId);
    const selfState = useMpSelector(store, (s) => s.selfState);
    const players = useMpSelector(store, (s) => s.players);
    const aiGhosts = useMpSelector(store, (s) => s.aiGhosts);
    const sealNodes = useMpSelector(store, (s) => s.sealNodes);

    const district = useMemo(
      () => buildDistrictMap(Math.max(1, totalPlayers)),
      [totalPlayers],
    );

    const size = 136;
    const half = Math.max(20, mapSize / 2 || district.mapHalfSize);
    const toPx = (wx: number, wz: number) => ({
      x: ((wx + half) / (half * 2)) * size,
      y: ((wz + half) / (half * 2)) * size,
    });

    const isGhost = selfState?.role === 'ghost';
    const hasYinyangVision =
      selfState?.classId === 'yinyang_eye' && (selfState?.skillActiveSec ?? 0) > 0;
    const revealGhosts = isGhost || hasYinyangVision;

    const selfPt = selfState ? toPx(selfState.x, selfState.z) : null;
    const busPt = toPx(district.busStop.x, district.busStop.z);

    // 手电朝向扇形（严格对齐 mpCameraEngine.yawToForwardXZ：yaw=0 指向北向 -Z）
    let conePoints = '';
    if (selfState && selfPt) {
      const fx = -Math.sin(selfState.yaw);
      const fz = -Math.cos(selfState.yaw);
      const len = 16;
      const spread = 0.42;
      const lx = -Math.sin(selfState.yaw - spread);
      const lz = -Math.cos(selfState.yaw - spread);
      const rx = -Math.sin(selfState.yaw + spread);
      const rz = -Math.cos(selfState.yaw + spread);
      conePoints = `${selfPt.x.toFixed(1)},${selfPt.y.toFixed(1)} ${(
        selfPt.x +
        lx * len
      ).toFixed(1)},${(selfPt.y + lz * len).toFixed(1)} ${(
        selfPt.x +
        fx * (len + 3)
      ).toFixed(1)},${(selfPt.y + fz * (len + 3)).toFixed(1)} ${(
        selfPt.x +
        rx * len
      ).toFixed(1)},${(selfPt.y + rz * len).toFixed(1)}`;
    }

    return (
      <div
        className="pointer-events-auto border border-[#72866c]/55 bg-[#070b08]/88 p-1.5 shadow-[0_6px_22px_rgba(0,0,0,0.85)]"
        data-testid="mp-minimap"
      >
        <div className="mb-1 flex items-center justify-between font-mono-meter text-[9px] tracking-[0.12em] text-[#a7bda3]">
          <span>街区简图</span>
          <span>{Math.round(half * 2)}m</span>
        </div>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="block border border-[#324235] bg-[#0b110d]"
        >
          {/* 街区区块与中文简称 */}
          {district.zones.map((z) => {
            const tl = toPx(z.centerX - z.halfW, z.centerZ - z.halfD);
            const br = toPx(z.centerX + z.halfW, z.centerZ + z.halfD);
            const cx = (tl.x + br.x) / 2;
            const cy = (tl.y + br.y) / 2;
            return (
              <g key={z.id}>
                <rect
                  x={tl.x}
                  y={tl.y}
                  width={Math.max(1, br.x - tl.x)}
                  height={Math.max(1, br.y - tl.y)}
                  fill="#152119"
                  fillOpacity="0.45"
                  stroke="#3b5241"
                  strokeWidth="0.6"
                />
                {z.ring <= 2 && (
                  <text
                    x={cx}
                    y={cy}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#6e8c74"
                    fontSize="7"
                  >
                    {shortenZoneName(z.name)}
                  </text>
                )}
              </g>
            );
          })}

          {/* 05:55 公交站黄标 */}
          <rect
            x={busPt.x - 3}
            y={busPt.y - 3}
            width="6"
            height="6"
            fill="#e2b857"
            stroke="#000"
            strokeWidth="0.5"
          />

          {/* 封印节点（未封印蓝点脉动 / 已封印绿点） */}
          {sealNodes.map((n) => {
            const pt = toPx(n.x, n.z);
            return n.sealed ? (
              <circle
                key={n.id}
                cx={pt.x}
                cy={pt.y}
                r="2.8"
                fill="#78f0a4"
                stroke="#062111"
                strokeWidth="0.6"
              />
            ) : (
              <g key={n.id}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="4.5"
                  fill="none"
                  stroke="#56ccf2"
                  strokeOpacity="0.65"
                  strokeWidth="0.8"
                >
                  <animate
                    attributeName="r"
                    values="3;6.5;3"
                    dur="1.8s"
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="stroke-opacity"
                    values="0.9;0.1;0.9"
                    dur="1.8s"
                    repeatCount="indefinite"
                  />
                </circle>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="2.6"
                  fill="#38bdf8"
                  stroke="#082330"
                  strokeWidth="0.6"
                />
              </g>
            );
          })}

          {/* 鬼位置（仅鬼阵营 / 阴阳眼激活 / 被照破显形） */}
          {aiGhosts.map((g) => {
            if (!revealGhosts && !g.revealed && !g.markedByYinyang) return null;
            const pt = toPx(g.x, g.z);
            return (
              <circle
                key={g.id}
                cx={pt.x}
                cy={pt.y}
                r="3"
                fill="#ff4f42"
                stroke="#290404"
                strokeWidth="0.7"
              />
            );
          })}

          {/* 其他玩家 */}
          {players.map((p) => {
            if (p.id === selfId) return null;
            const isPeerGhost = p.role === 'ghost';
            if (isPeerGhost && !revealGhosts && !p.revealed && !p.markedByYinyang) {
              return null;
            }
            const pt = toPx(p.x, p.z);
            return (
              <circle
                key={p.id}
                cx={pt.x}
                cy={pt.y}
                r="2.5"
                fill={isPeerGhost ? '#ff594d' : '#89f0ad'}
                stroke="#050806"
                strokeWidth="0.5"
              />
            );
          })}

          {/* 自己 + 手电扇形 */}
          {selfPt && (
            <g>
              {selfState?.flashlightOn && conePoints && (
                <polygon points={conePoints} fill="#f7de88" fillOpacity="0.28" />
              )}
              <circle
                cx={selfPt.x}
                cy={selfPt.y}
                r="3.2"
                fill="#fff6d6"
                stroke="#050806"
                strokeWidth="0.9"
              />
            </g>
          )}
        </svg>
        <div className="mt-1 flex items-center justify-between font-mono-meter text-[8px] text-[#8aa18c]">
          <span className="flex items-center gap-0.5">
            <i className="inline-block h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />
            封印
          </span>
          <span className="flex items-center gap-0.5">
            <i className="inline-block h-1.5 w-1.5 rounded-full bg-[#89f0ad]" />
            队友
          </span>
          <span className="flex items-center gap-0.5">
            <i className="inline-block h-1.5 w-1.5 bg-[#e2b857]" />
            公交站
          </span>
        </div>
      </div>
    );
  },
);

export const MultiplayerHud: React.FC<MultiplayerHudProps> = ({
  store = mpClientStore,
  wsClient = mpWsClient,
  onLeaveToTitle,
  onReturnToLobby,
  onPlayVoiceClip,
}) => {
  const phase = useMpSelector(store, selectMpPhase);
  const topBar = useMpSelector(store, selectMpTopBar, mpShallowEqual);
  const activeRule = useMpSelector(store, selectMpActiveRule);
  const llmDirective = useMpSelector(store, selectMpLlmDirective);
  const voiceClips = useMpSelector(store, selectMpVoiceClips);
  const chatMessages = useMpSelector(store, selectMpChatMessages);
  const skillBar = useMpSelector(store, selectMpSkillBar, mpShallowEqual);
  const mic = useMpSelector(store, selectMpMicQuantized, mpShallowEqual);
  const matchResult = useMpSelector(store, (s) => s.matchResult);
  const toastNotice = useMpSelector(store, (s) => s.toastNotice);
  const selfState = useMpSelector(store, (s) => s.selfState);
  const sealNodes = useMpSelector(store, (s) => s.sealNodes);
  const pointerLocked = useMpSelector(store, (s) => s.pointerLocked);

  const [chatText, setChatText] = useState('');
  const [ghostChannelOnly, setGhostChannelOnly] = useState(false);
  const [chatFocused, setChatFocused] = useState(false);
  const [showHelpCard, setShowHelpCard] = useState(false);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatListRef = useRef<HTMLDivElement | null>(null);

  const isGhost = skillBar.role === 'ghost';

  // 同步联机只读探针到 document.body.dataset（仅 6 个 mp* 键）
  useEffect(() => attachMpDatasetMirror(store), [store]);

  // 自动清理 2.5s 大白话飘字提示
  useEffect(() => {
    if (!toastNotice) return;
    const ms = Math.max(0, toastNotice.expiresAt - Date.now());
    const t = window.setTimeout(() => store.clearToast(toastNotice.id), ms);
    return () => window.clearTimeout(t);
  }, [toastNotice, store]);

  // 自动滚动传呼机消息流
  useEffect(() => {
    const el = chatListRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [chatMessages.length]);

  // 键盘快捷键：Enter 聚焦传呼机；阵亡转生期间按 1–4 立即选鬼复活
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typingInInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (skillBar.awaitingReincarnation && !typingInInput) {
        const picked = getGhostClassByHotkey(e.key);
        if (picked) {
          e.preventDefault();
          wsClient.selectClass(picked);
          store.setReincarnationOpen(false);
          store.showToast(`已转生为「${getClassMeta(picked).name}」`, 'skill', 2200);
          return;
        }
      }

      if (e.key === 'Enter' && !typingInInput && phase !== 'lobby') {
        e.preventDefault();
        chatInputRef.current?.focus();
      } else if (e.key === 'Escape' && typingInInput) {
        chatInputRef.current?.blur();
      } else if ((e.key === 'q' || e.key === 'Q') && !typingInInput && phase === 'playing') {
        if (skillBar.skillCooldownTenths <= 0 && skillBar.classId) {
          const meta = getClassMeta(skillBar.classId as MpClassId);
          store.showToast(`已释放：${meta.skillName}`, 'skill', 2000);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, skillBar.awaitingReincarnation, skillBar.skillCooldownTenths, skillBar.classId, store, wsClient]);

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatText.trim();
    if (!clean) {
      chatInputRef.current?.blur();
      return;
    }
    wsClient.sendChat(clean, isGhost && ghostChannelOnly ? 'ghost' : 'all');
    setChatText('');
    chatInputRef.current?.blur();
  };

  const handlePickReincarnation = (classId: GhostClassId) => {
    wsClient.selectClass(classId);
    store.setReincarnationOpen(false);
    store.showToast(`已转生为「${getClassMeta(classId).name}」`, 'skill', 2200);
  };

  const handleTriggerVoiceClip = (clipId: string) => {
    if (onPlayVoiceClip) {
      onPlayVoiceClip(clipId);
      return;
    }
    wsClient.ghostPlayClip(clipId);
    store.showToast('已播放盗声原声诱饵', 'skill', 2200);
  };

  const handleReturnLobby = () => {
    if (onReturnToLobby) {
      onReturnToLobby();
      return;
    }
    store.resetMatchState();
  };

  const sealPercent =
    topBar.sealTargetCount > 0
      ? Math.min(100, Math.round((topBar.sealedCount / topBar.sealTargetCount) * 100))
      : 0;

  const currentClassMeta = skillBar.classId
    ? getClassMeta(skillBar.classId as MpClassId)
    : null;

  // 计算最近未封印目标与当前正在封印进度条
  const nearestTarget = useMemo(() => {
    if (!selfState || isGhost) return null;
    return findNearestUnsealedNode(selfState.x, selfState.z, sealNodes);
  }, [selfState, isGhost, sealNodes]);

  const activeSealingNode = useMemo(() => {
    if (!selfState) return null;
    let best: (typeof sealNodes)[number] | null = null;
    let bestDist = 4.2;
    for (const node of sealNodes) {
      if (node.sealed || node.sealingByCount <= 0) continue;
      const d = Math.hypot(node.x - selfState.x, node.z - selfState.z);
      if (d <= bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  }, [selfState, sealNodes]);

  const cooldownRatio =
    skillBar.skillMaxCooldownSec > 0
      ? Math.max(0, Math.min(1, skillBar.skillCooldownTenths / skillBar.skillMaxCooldownSec))
      : 0;
  const ringRadius = 21;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - cooldownRatio);

  if (phase === 'lobby') return null;

  const goalText = isGhost
    ? '抓捕所有活人！按 Q 放技能，按 1–4 切鬼'
    : nearestTarget
      ? `去 ${nearestTarget.direction}·${nearestTarget.node.label}（${nearestTarget.distM}m）长按 E 封印 · 进度 ${topBar.sealedCount}/${topBar.sealTargetCount}`
      : `封印已完成 ${topBar.sealedCount}/${topBar.sealTargetCount} · 活到天亮`;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[30] select-none font-serif-cn"
      data-testid="mp-hud"
    >
      {/* 第一人称入场提示 */}
      {phase === 'intro_ascend' && (
        <div
          className="fixed left-1/2 top-14 z-[34] -translate-x-1/2 border border-[#e2b857]/45 bg-[#0a0c0a]/82 px-5 py-1 text-center shadow-[0_6px_24px_rgba(0,0,0,0.85)]"
          data-testid="mp-ascend-banner"
        >
          <p className="font-mono-meter text-[11px] tracking-[0.22em] text-[#e2b857]">
            REC · 第一人称夜班巡查入场
          </p>
        </div>
      )}

      {/* 第一人称屏幕中心极简准星 */}
      {phase !== 'ended' && !skillBar.awaitingReincarnation && (
        <div
          className="pointer-events-none fixed left-1/2 top-1/2 z-[31] -translate-x-1/2 -translate-y-1/2"
          data-testid="mp-crosshair"
        >
          {skillBar.nearbyInteractLabel ? (
            <div className="flex h-6 w-6 items-center justify-center rounded-full border border-[#e2b857]/85 bg-[#e2b857]/10 shadow-[0_0_10px_rgba(226,184,87,0.45)] transition-all duration-100">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ffe8a6]" />
            </div>
          ) : (
            <span className="block h-1.5 w-1.5 rounded-full bg-[#efe9d4]/75 shadow-[0_0_4px_rgba(0,0,0,0.9)] transition-all duration-100" />
          )}
        </div>
      )}

      {/* 顶部超薄大白话任务带 */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-[32] flex items-start justify-between gap-2 p-2.5">
        {/* 左上：活人 / 鬼 */}
        <div className="pointer-events-auto flex items-center gap-2.5 border border-[#72866c]/45 bg-[#090d0a]/84 px-3 py-1.5 shadow-[0_4px_18px_rgba(0,0,0,0.75)]">
          <span className="flex items-center gap-1 font-mono-meter text-xs text-[#e6dec0]">
            <Users className="h-3.5 w-3.5 text-[#89f0ad]" aria-hidden="true" />
            活人
            <strong
              className="text-sm text-[#fff6d6]"
              data-testid="mp-hud-humans"
            >
              {topBar.humanAliveCount}
            </strong>
          </span>
          <span className="h-3.5 w-px bg-[#72866c]/35" />
          <span className="flex items-center gap-1 font-mono-meter text-xs text-[#e6b3ad]">
            <Ghost className="h-3.5 w-3.5 text-[#ff6f61]" aria-hidden="true" />
            鬼
            <strong
              className="text-sm text-[#ff877d]"
              data-testid="mp-hud-ghosts"
            >
              {topBar.ghostCount}
            </strong>
          </span>
          <span
            className="hidden border border-[#d94136]/45 bg-[#260b0a] px-1.5 py-0.5 font-mono-meter text-[10px] text-[#ffb0a8] md:inline-block"
            data-testid="mp-hud-threat-tier"
          >
            第{topBar.threatTier}阶
          </span>
        </div>

        {/* 中上：一句大白话目标指引 + 细进度条 */}
        <div className="pointer-events-auto flex min-w-0 max-w-[min(560px,54vw)] flex-1 flex-col items-center border border-[#72866c]/45 bg-[#0c100d]/86 px-3.5 py-1.5 shadow-[0_4px_18px_rgba(0,0,0,0.78)]">
          <p className="truncate text-center text-xs font-medium tracking-[0.04em] text-[#f3e9c9]">
            <span className={isGhost ? 'mr-1.5 text-[#ff786c]' : 'mr-1.5 text-[#e2b857]'}>
              目标：
            </span>
            {goalText}
          </p>
          <div className="mt-1 h-1 w-full overflow-hidden bg-[#1e261f]">
            <div
              className="h-full bg-gradient-to-r from-[#38bdf8] via-[#78f0a4] to-[#e2b857] transition-all duration-300"
              style={{ width: `${sealPercent}%` }}
            />
          </div>
        </div>

        {/* 右上：延迟 + ? 键位 + 退房 + 1999 街区简图 */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-1.5 border border-[#72866c]/40 bg-[#090d0a]/82 px-2.5 py-1">
            <span className="font-mono-meter text-[10px] text-[#9ec7a8]">
              {topBar.latencyMs !== null ? `${topBar.latencyMs}ms` : '--ms'}
            </span>
            <button
              type="button"
              onClick={() => setShowHelpCard((v) => !v)}
              aria-label="展开操作说明"
              className="flex cursor-pointer items-center border border-[#5f7261] bg-black/40 p-0.5 text-[#cfe0cc] hover:border-[#e2b857] hover:text-[#ffe7a3]"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onLeaveToTitle}
              className="flex cursor-pointer items-center gap-1 border border-[#72866c]/45 bg-black/50 px-2 py-0.5 text-[11px] text-[#d5ccb0] transition-colors hover:border-[#d94136] hover:text-[#ffb4ad]"
              data-testid="mp-hud-leave-btn"
            >
              <LogOut className="h-3 w-3" aria-hidden="true" />
              <span>退房</span>
            </button>
          </div>

          <DistrictMinimap store={store} />
        </div>
      </header>

      {/* ? 键位详情浮卡 */}
      {showHelpCard && (
        <div className="pointer-events-auto fixed right-3 top-[224px] z-[36] w-[228px] border border-[#e2b857]/60 bg-[#0f0d09]/94 p-3 text-xs text-[#e8dec0] shadow-[0_8px_28px_rgba(0,0,0,0.9)]">
          <div className="mb-1.5 flex items-center justify-between border-b border-[#4a4130] pb-1 font-semibold text-[#ffe394]">
            <span>操作速查</span>
            <button
              type="button"
              onClick={() => setShowHelpCard(false)}
              className="cursor-pointer font-mono-meter text-[10px] text-[#a99a74] hover:text-white"
            >
              关闭
            </button>
          </div>
          <ul className="space-y-1 font-mono-meter text-[11px] leading-snug text-[#d4c8a3]">
            <li>WASD：移动走位</li>
            <li>鼠标移动：自由环顾</li>
            <li>Shift 键：疾跑冲刺</li>
            <li>E 长按：封印电表 / 接电话</li>
            <li>Q 键：释放职业技能</li>
            <li>F 键：开关手电</li>
            <li>V 按住：附近语音说话</li>
            <li>Enter：发传呼机文字</li>
            <li>Esc：释放鼠标指针</li>
            <li>1–4（变鬼后）：选鬼转生</li>
          </ul>
        </div>
      )}

      {/* 紧凑全中文鬼脑新规横幅（不遮屏幕中央） */}
      {activeRule && (
        <div
          className="pointer-events-none fixed left-1/2 top-[56px] z-[33] w-[min(540px,62vw)] -translate-x-1/2"
          data-testid="mp-active-rule-banner"
        >
          <div className="flex items-center justify-between gap-2.5 border border-[#d94136]/80 bg-[#1e0606]/90 px-3 py-1.5 shadow-[0_0_20px_rgba(181,42,36,0.4)]">
            <div className="flex min-w-0 items-center gap-2">
              <ShieldAlert
                className="h-3.5 w-3.5 shrink-0 text-[#ff6f61]"
                aria-hidden="true"
              />
              <span className="shrink-0 bg-[#5a1410] px-1.5 py-0.5 font-mono-meter text-[10px] text-[#ffd4cf]">
                {formatRuleKindLabel(activeRule.ruleKind)}
              </span>
              <span className="truncate text-xs font-medium text-[#faeae6]">
                {activeRule.ruleText}
              </span>
            </div>
            <span className="shrink-0 font-mono-meter text-xs font-semibold text-[#ffe08a]">
              {Math.max(0, Math.ceil(activeRule.remainingSec))}s
            </span>
          </div>
        </div>
      )}

      {/* 2.5s 技能 / 事件大白话飘字 */}
      {toastNotice && !skillBar.awaitingReincarnation && (
        <div className="pointer-events-none fixed left-1/2 top-[104px] z-[35] -translate-x-1/2">
          <div
            className={`border px-4 py-1 text-xs font-medium tracking-wider shadow-[0_4px_18px_rgba(0,0,0,0.85)] ${
              toastNotice.tone === 'warn'
                ? 'border-[#d94136] bg-[#2a0909]/92 text-[#ffc1b8]'
                : 'border-[#e2b857]/80 bg-[#1d170b]/92 text-[#ffebad]'
            }`}
          >
            {toastNotice.text}
          </div>
        </div>
      )}

      {/* 正在朱砂封印醒目进度条 */}
      {activeSealingNode && !isGhost && (
        <div className="pointer-events-none fixed bottom-[86px] left-1/2 z-[34] w-[min(360px,82vw)] -translate-x-1/2 border border-[#e2b857]/80 bg-[#140e08]/92 px-4 py-2 shadow-[0_6px_26px_rgba(0,0,0,0.88)]">
          <div className="flex items-center justify-between text-xs font-semibold text-[#ffebb0]">
            <span>正在朱砂封印 · {activeSealingNode.label}</span>
            <span className="font-mono-meter text-[#89f0ad]">
              {Math.min(100, Math.round(activeSealingNode.progress * 100))}%
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden bg-[#2b1f15]">
            <div
              className="h-full bg-gradient-to-r from-[#d94136] via-[#e2b857] to-[#78f0a4] transition-all duration-100"
              style={{
                width: `${Math.min(100, Math.round(activeSealingNode.progress * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* 左下：精简半透明传呼机（鬼阵营额外显示鬼脑指令 + 盗声切片） */}
      <aside className="pointer-events-auto fixed bottom-3 left-3 z-[32] flex w-[min(300px,42vw)] flex-col gap-1.5">
        {isGhost && !skillBar.awaitingReincarnation && (
          <div
            className="border border-[#d94136]/65 bg-[#160506]/86 p-2 shadow-[0_4px_18px_rgba(181,42,36,0.28)]"
            data-testid="mp-ghost-command-panel"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#d94136]/30 pb-1">
              <span className="font-mono-meter text-[10px] tracking-[0.14em] text-[#ff6f61]">
                鬼脑战术指令
              </span>
              {llmDirective?.focusArea && (
                <span className="bg-[#3d0c0c] px-1.5 py-0.5 font-mono-meter text-[9px] text-[#ffd4cf]">
                  目标:{llmDirective.focusArea}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#f6d9d5]">
              {llmDirective
                ? llmDirective.directiveText
                : '等待云端鬼脑下令…'}
            </p>

            {/* 盗声原声切片 */}
            <div className="mt-1.5 border-t border-[#d94136]/25 pt-1">
              <div className="mb-1 flex items-center gap-1 font-mono-meter text-[10px] text-[#e69a94]">
                <Volume2 className="h-3 w-3" aria-hidden="true" />
                <span>盗声切片（{voiceClips.length}）</span>
              </div>
              {voiceClips.length === 0 ? (
                <p className="font-mono-meter text-[10px] text-[#9b6c6a]">
                  靠近活人偷录语音后可播报诱杀
                </p>
              ) : (
                <div className="horror-scroll flex max-h-[72px] flex-col gap-1 overflow-y-auto pr-1">
                  {voiceClips.slice(0, 5).map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => handleTriggerVoiceClip(clip.id)}
                      className="flex cursor-pointer items-center justify-between gap-2 border border-[#d94136]/40 bg-[#26090a]/85 px-2 py-1 text-left transition-colors hover:border-[#ff877d] hover:bg-[#3d1012]"
                      data-testid={`mp-voice-clip-${clip.id}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono-meter text-[9px] text-[#ffb4ad]">
                          {clip.ownerName} · {(clip.durationMs / 1000).toFixed(1)}s
                        </div>
                        <div className="truncate text-[10px] text-[#f5e3e0]">
                          {clip.transcript || '（原声碎片）'}
                        </div>
                      </div>
                      <span className="shrink-0 border border-[#ff6f61]/60 px-1 py-0.5 font-mono-meter text-[9px] text-[#ff9f96]">
                        播
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 1999 绿屏传呼机（默认精简半透明，聚焦时提亮） */}
        <div
          className={`border border-[#50986d]/55 shadow-[0_4px_16px_rgba(0,0,0,0.75)] transition-opacity ${
            chatFocused
              ? 'bg-[#06120b]/94 opacity-100'
              : 'bg-[#06120b]/72 opacity-82 hover:opacity-100'
          }`}
          data-testid="mp-bb-pager"
        >
          <div className="flex items-center justify-between border-b border-[#3f7a57]/40 bg-[#0b1f13]/85 px-2 py-0.5">
            <span className="flex items-center gap-1 font-mono-meter text-[10px] text-[#78f0a4]">
              <Radio className="h-3 w-3" aria-hidden="true" />
              传呼机
            </span>
            {isGhost && (
              <button
                type="button"
                onClick={() => setGhostChannelOnly((v) => !v)}
                className={`cursor-pointer border px-1.5 py-0 font-mono-meter text-[9px] ${
                  ghostChannelOnly
                    ? 'border-[#d94136] bg-[#360b0a] text-[#ff9d94]'
                    : 'border-[#3f7a57] bg-black/40 text-[#78f0a4]'
                }`}
              >
                {ghostChannelOnly ? '鬼频' : '公频'}
              </button>
            )}
          </div>

          <div
            ref={chatListRef}
            className="horror-scroll flex h-[86px] flex-col gap-0.5 overflow-y-auto px-2 py-1 font-mono-meter text-[10px] leading-snug"
          >
            {chatMessages.length === 0 ? (
              <p className="text-[#4f8a64]">按 Enter 发文字…</p>
            ) : (
              chatMessages.slice(-30).map((m) => {
                const isSpoof = Boolean(m.spoofed || m.channel === 'spoof');
                const isGhostMsg = m.channel === 'ghost';
                const isSys = m.channel === 'system';
                return (
                  <div
                    key={m.id}
                    className={
                      isSpoof
                        ? 'animate-pulse border-l-2 border-[#d94136] bg-[#24090b]/85 px-1 py-0.5 text-[#ffada4]'
                        : isGhostMsg
                          ? 'text-[#f08378]'
                          : isSys
                            ? 'text-[#d9c48c]'
                            : 'text-[#89f0ad]'
                    }
                    data-spoofed={isSpoof ? 'true' : undefined}
                  >
                    <span className="mr-1 opacity-85">
                      {isSpoof ? '⚡[伪造]' : `[${m.senderName}]`}
                    </span>
                    <span>{isSpoof ? `${m.senderName}：${m.text}` : m.text}</span>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSendChat}
            className={`flex items-center gap-1 border-t px-2 py-1 ${
              chatFocused
                ? 'border-[#78f0a4] bg-[#0d2416]'
                : 'border-[#3f7a57]/40 bg-[#07150d]/85'
            }`}
          >
            <input
              ref={chatInputRef}
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              onFocus={() => setChatFocused(true)}
              onBlur={() => setChatFocused(false)}
              placeholder={
                isGhost && ghostChannelOnly ? '鬼频暗语…' : 'Enter 发言…'
              }
              maxLength={120}
              className="w-full bg-transparent font-mono-meter text-[11px] text-[#9bf8bd] placeholder-[#4a805e] focus:outline-none"
              data-testid="mp-chat-input"
            />
            <button
              type="submit"
              aria-label="发送传呼"
              className="cursor-pointer p-0.5 text-[#78f0a4] hover:text-[#c7ffe0]"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </form>
        </div>
      </aside>

      {/* 中下：未锁指针温和提示条 / E 提示 / 职业 / Q 技能冷却圆环 / 手电 / V 麦克风 */}
      <footer className="pointer-events-none fixed bottom-3 left-1/2 z-[32] flex -translate-x-1/2 flex-col items-center gap-1.5">
        {!pointerLocked &&
          phase === 'playing' &&
          !chatFocused &&
          !skillBar.awaitingReincarnation &&
          !matchResult &&
          !activeSealingNode && (
            <div
              className="border border-[#72866c]/55 bg-[#090d0a]/78 px-3 py-0.5 font-mono-meter text-[11px] tracking-[0.06em] text-[#e5dfc9]/90 shadow-[0_3px_12px_rgba(0,0,0,0.7)]"
              data-testid="mp-pointer-lock-hint"
            >
              点击画面锁定第一人称视角 · 按 Esc 释放鼠标
            </div>
          )}
        {skillBar.nearbyInteractLabel && !activeSealingNode && (
          <div className="border border-[#e2b857]/75 bg-[#12100a]/90 px-3 py-0.5 font-mono-meter text-xs text-[#f3dfb0] shadow-[0_4px_14px_rgba(0,0,0,0.8)]">
            <span className="mr-1.5 border border-[#e2b857] px-1 text-[10px] text-[#e2b857]">
              E
            </span>
            {skillBar.nearbyInteractLabel}
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-3 border border-[#72866c]/50 bg-[#090d0a]/86 px-3.5 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.82)]">
          {/* 职业名牌 */}
          <div className="flex flex-col pr-1">
            <span
              className={`font-mono-meter text-[9px] tracking-[0.14em] ${
                isGhost ? 'text-[#ff786c]' : 'text-[#89f0ad]'
              }`}
            >
              {isGhost ? '鬼阵营' : '活人'}
            </span>
            <span
              className="text-sm font-semibold text-[#ede3c6]"
              data-testid="mp-hud-class-name"
            >
              {currentClassMeta?.name ?? '未选职'}
            </span>
          </div>

          <span className="h-8 w-px bg-[#72866c]/35" />

          {/* Q 技能冷却圆环 */}
          <div className="relative flex items-center gap-2">
            <div className="relative h-11 w-11">
              <svg className="h-11 w-11 -rotate-90" viewBox="0 0 48 48">
                <circle
                  cx="24"
                  cy="24"
                  r={ringRadius}
                  fill="#101511"
                  stroke="#2a352c"
                  strokeWidth="3"
                />
                <circle
                  cx="24"
                  cy="24"
                  r={ringRadius}
                  fill="none"
                  stroke={
                    skillBar.skillCooldownTenths > 0
                      ? '#7d8a80'
                      : (currentClassMeta?.accentColor ?? '#e2b857')
                  }
                  strokeWidth="3"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={
                    skillBar.skillCooldownTenths > 0 ? ringDashOffset : 0
                  }
                />
              </svg>
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  color:
                    skillBar.skillCooldownTenths > 0
                      ? '#7f8c82'
                      : (currentClassMeta?.accentColor ?? '#e2b857'),
                }}
              >
                {skillBar.skillCooldownTenths > 0 ? (
                  <span className="font-mono-meter text-xs font-semibold text-[#e6dec0]">
                    {skillBar.skillCooldownTenths.toFixed(1)}
                  </span>
                ) : (
                  renderSkillIcon(skillBar.classId)
                )}
              </div>
              <span className="absolute -bottom-1 -right-1 border border-[#e2b857]/80 bg-black px-1 font-mono-meter text-[9px] text-[#e2b857]">
                Q
              </span>
            </div>
            <div className="hidden flex-col sm:flex">
              <span className="text-xs text-[#dfd5b6]">
                {currentClassMeta?.skillName ?? '技能'}
              </span>
              <span className="font-mono-meter text-[10px] text-[#8fa18e]">
                {skillBar.skillActiveTenths > 0
                  ? `生效 ${skillBar.skillActiveTenths.toFixed(1)}s`
                  : skillBar.skillCooldownTenths > 0
                    ? '冷却中'
                    : '就绪'}
              </span>
            </div>
          </div>

          <span className="h-8 w-px bg-[#72866c]/35" />

          {/* 手电状态 (F) */}
          <div className="flex flex-col items-center gap-0.5">
            <div
              className={`flex h-7 w-7 items-center justify-center border ${
                skillBar.flashlightOn
                  ? 'border-[#e2b857]/80 bg-[#261f0d] text-[#f4cf6a]'
                  : 'border-[#546153] bg-[#0e120f] text-[#5e6b5f]'
              }`}
            >
              <Flashlight className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <span className="font-mono-meter text-[9px] text-[#9eb19a]">
              F {skillBar.flashlightOn ? '开' : '关'}
            </span>
          </div>

          {/* 麦克风电平 (V) */}
          <div className="flex flex-col items-center gap-0.5">
            <div
              className={`flex h-7 w-7 items-center justify-center border ${
                mic.isSpeaking
                  ? 'border-[#78f0a4] bg-[#0d2917] text-[#78f0a4]'
                  : mic.micActive
                    ? 'border-[#5a7d65] bg-[#0c1610] text-[#9cc2a7]'
                    : 'border-[#546153] bg-[#0e120f] text-[#6a756b]'
              }`}
            >
              {mic.micActive ? (
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </div>
            <div className="flex items-center gap-1">
              <span className="font-mono-meter text-[9px] text-[#9eb19a]">V</span>
              <div className="flex h-2 items-end gap-[2px]">
                {[0.15, 0.35, 0.6, 0.85].map((threshold, idx) => (
                  <span
                    key={idx}
                    className={`w-[2.5px] transition-colors ${
                      mic.micLevel >= threshold
                        ? 'bg-[#78f0a4]'
                        : 'bg-[#2a382d]'
                    }`}
                    style={{ height: `${(idx + 1) * 2 + 1}px` }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </footer>

      {/* 右下：极简一行键位提示条 */}
      <div className="pointer-events-none fixed bottom-3 right-3 z-[31] hidden border border-[#4c5b49]/40 bg-[#080c09]/68 px-2.5 py-1 font-mono-meter text-[10px] text-[#9cb098] lg:block">
        WASD 移动 · 鼠标 环顾 · Shift 疾跑 · E 长按封印 · Q 技能 · F 手电 · V 语音
      </div>

      {/* 阵亡瞬间即时转生 4 鬼职业选角条（无干等观察期） */}
      {skillBar.awaitingReincarnation && (
        <div
          className="pointer-events-auto fixed left-1/2 top-[42%] z-[40] w-[min(740px,94vw)] -translate-x-1/2 -translate-y-1/2 border-2 border-[#d94136] bg-[#160506]/95 p-5 shadow-[0_0_50px_rgba(181,42,36,0.55)]"
          data-testid="mp-reincarnation-bar"
        >
          <div className="text-center">
            <p className="font-mono-meter text-[11px] tracking-[0.22em] text-[#ff877d]">
              你已变成鬼 · 按 1–4 马上继续抓人
            </p>
            <h2 className="font-display-horror mt-1 text-2xl tracking-[0.14em] text-[#f9dfd9]">
              选一个鬼职业
            </h2>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {GHOST_CLASS_LIST.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => handlePickReincarnation(cls.id as GhostClassId)}
                className="group flex cursor-pointer flex-col border border-[#d94136]/55 bg-[#24090a]/90 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-[#ffb4ad] hover:bg-[#3a1012]"
                data-testid={`mp-reincarnate-${cls.id}`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="border px-1.5 py-0.5 font-mono-meter text-xs font-bold"
                    style={{
                      borderColor: cls.accentColor,
                      color: cls.accentColor,
                    }}
                  >
                    {cls.hotkey}
                  </span>
                  <span className="font-mono-meter text-[10px] text-[#e6aba4]">
                    {cls.shortTag}
                  </span>
                </div>
                <span className="mt-2 text-base font-semibold text-[#f8e6e2]">
                  {cls.name}
                </span>
                <p className="mt-1 text-[11px] leading-relaxed text-[#e0b2ac]">
                  {GHOST_PLAIN_DESC[cls.id as GhostClassId]}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 局终战报覆盖层 */}
      {phase === 'ended' && matchResult && (
        <div
          className="pointer-events-auto fixed inset-0 z-[45] flex items-center justify-center bg-black/78 p-4 backdrop-blur-[2px]"
          data-testid="mp-match-result-overlay"
        >
          <div className="w-[min(660px,95vw)] border-2 border-[#b52a24]/85 bg-[#19150f] p-6 text-[#ded4b2] shadow-[0_24px_80px_rgba(0,0,0,0.92)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b52a24]/45 pb-3">
              <div>
                <p className="font-mono-meter text-[11px] tracking-[0.22em] text-[#b9a97e]">
                  幸福里 404 · 本局结算
                </p>
                <h2
                  className={`font-display-horror mt-1 text-3xl tracking-[0.12em] ${
                    matchResult.winner === 'humans_win'
                      ? 'text-[#89f0ad]'
                      : 'text-[#ff6f61]'
                  }`}
                >
                  {matchResult.winner === 'humans_win'
                    ? '活人胜利 · 天亮了'
                    : '百鬼胜利 · 全员入册'}
                </h2>
              </div>
              <span className="border-2 border-[#b52a24] px-3 py-1 font-mono-meter text-xs tracking-[0.18em] text-[#e6695e]">
                结案
              </span>
            </div>

            <p className="mt-3 text-sm text-[#e7dcba]">{matchResult.reason}</p>

            <div className="mt-4 grid grid-cols-3 gap-2 border border-[#5f553f]/60 bg-[#110e0a] p-3 text-center font-mono-meter">
              <div>
                <div className="text-[10px] text-[#9b8d69]">用时</div>
                <div className="text-lg text-[#e2b857]">
                  {formatSecondsClock(matchResult.durationSec)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#9b8d69]">完成封印</div>
                <div className="text-lg text-[#89f0ad]">
                  {matchResult.sealsCompleted} / {matchResult.sealTarget}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#9b8d69]">抓捕人数</div>
                <div className="text-lg text-[#f06a60]">
                  {matchResult.totalInfections}
                </div>
              </div>
            </div>

            <div className="paper-scroll mt-4 max-h-[210px] overflow-y-auto border border-[#4a4130] bg-[#0f0c09]">
              <table className="w-full text-left font-mono-meter text-xs">
                <thead className="sticky top-0 bg-[#231d15] text-[#bfa979]">
                  <tr>
                    <th className="px-3 py-1.5">玩家</th>
                    <th className="px-2 py-1.5">阵营</th>
                    <th className="px-2 py-1.5">职业</th>
                    <th className="px-2 py-1.5 text-right">封印</th>
                    <th className="px-3 py-1.5 text-right">抓捕</th>
                  </tr>
                </thead>
                <tbody>
                  {matchResult.players.map((p) => {
                    const cls = getClassMeta(p.classId);
                    return (
                      <tr
                        key={p.id}
                        className="border-t border-[#2b241a] text-[#ded4b2]"
                      >
                        <td className="px-3 py-1.5">{p.name}</td>
                        <td
                          className={`px-2 py-1.5 ${
                            p.role === 'human' ? 'text-[#89f0ad]' : 'text-[#ff786c]'
                          }`}
                        >
                          {p.role === 'human' ? '活人' : '鬼'}
                        </td>
                        <td className="px-2 py-1.5 text-[#c7b992]">{cls.name}</td>
                        <td className="px-2 py-1.5 text-right">
                          {p.sealsCompleted}
                        </td>
                        <td className="px-3 py-1.5 text-right">{p.infections}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleReturnLobby}
                className="cursor-pointer border border-[#e2b857]/70 bg-[#261f0e] px-5 py-2 text-sm text-[#f3dfb0] transition-colors hover:bg-[#362c13]"
                data-testid="mp-result-lobby-btn"
              >
                再来一局
              </button>
              <button
                type="button"
                onClick={onLeaveToTitle}
                className="cursor-pointer border border-[#72866c]/60 bg-[#121612] px-5 py-2 text-sm text-[#ded4b2] transition-colors hover:border-[#b52a24] hover:text-[#ffb4ad]"
                data-testid="mp-result-title-btn"
              >
                回主菜单
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
