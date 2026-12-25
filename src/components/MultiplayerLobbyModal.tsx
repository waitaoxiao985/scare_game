/**
 * @module MultiplayerLobbyModal
 * 《幸福里 404：百鬼夜签》极简大白话联机大厅与强制云端 LLM API 校验建房面板
 * ------------------------------------------------------------------
 * 1999 中式民俗 VHS 档案风（暗墨底、泛黄档案纸、朱砂红印、绿屏 BB 机）。
 * 红线：未通过云端 LLM 连通性校验前，严禁解锁「② 开启房间」，无任何跳过按钮。
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Server,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { HUMAN_CLASS_LIST, getClassMeta } from '../multiplayer/classes.ts';
import {
  attachMpDatasetMirror,
  filterShareableLanUrls,
  mpClientStore,
  type MpClientStore,
} from '../multiplayer/mpClientStore.ts';
import {
  mpWsClient,
  verifyLlmViaHttp,
  type MpWsClient,
} from '../multiplayer/mpWsClient.ts';
import {
  DEFAULT_MP_PORT,
  type HumanClassId,
  type LlmApiConfig,
  type LlmSttMode,
  type LlmVerifyResult,
} from '../multiplayer/protocol.ts';
import { computeThreatScaling } from '../multiplayer/threatScaling.ts';
import { useMpSelector } from './MultiplayerHud.tsx';

export interface MultiplayerLobbyModalProps {
  /** 可选自定义 Store（默认全局 mpClientStore） */
  store?: MpClientStore;
  /** 可选自定义 WS 客户端（默认全局 mpWsClient） */
  wsClient?: MpWsClient;
  /** 关闭联机大厅返回标题 */
  onClose: () => void;
  /** 当房间进入 intro_ascend / playing 时通知外层切换至 Arena 3D */
  onEnterArena?: () => void;
}

type LobbyTab = 'host' | 'join' | 'waiting';

interface LlmPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  sttMode: LlmSttMode;
}

const LLM_PRESETS: readonly LlmPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    sttMode: 'whisper_stt',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    sttMode: 'multimodal_llm',
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    sttMode: 'multimodal_llm',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    sttMode: 'whisper_stt',
  },
];

const HUMAN_PLAIN_DESC: Record<HumanClassId, string> = {
  yinyang_eye: '按 Q 看穿墙壁与暗雾里的鬼，5.5 秒内现原形。',
  electrician: '封印速度快 60%；按 Q 点亮路灯驱散血雾。',
  soul_caller: '听得到远方声响方位；按 Q 摇铃震退周围的鬼。',
  talisman_scribe: '按 Q 脚下画符阵，鬼踩到定身 2.6 秒并破伪装。',
};

export const MultiplayerLobbyModal: React.FC<MultiplayerLobbyModalProps> = ({
  store = mpClientStore,
  wsClient = mpWsClient,
  onClose,
  onEnterArena,
}) => {
  const connectionState = useMpSelector(store, (s) => s.connectionState);
  const phase = useMpSelector(store, (s) => s.phase);
  const lastError = useMpSelector(store, (s) => s.lastError);
  const players = useMpSelector(store, (s) => s.players);
  const selfId = useMpSelector(store, (s) => s.selfId);
  const selfState = useMpSelector(store, (s) => s.selfState);
  const isHost = useMpSelector(store, (s) => s.isHost);
  const roomCode = useMpSelector(store, (s) => s.roomCode);
  const lanIps = useMpSelector(store, (s) => s.lanIps);
  const llmModel = useMpSelector(store, (s) => s.llmModel);
  const wsUrlInStore = useMpSelector(store, (s) => s.wsUrl);

  const hasDesktopMp =
    typeof window !== 'undefined' && Boolean(window.desktopGame?.multiplayer);

  const [tab, setTab] = useState<LobbyTab>(() =>
    connectionState === 'connected' && phase === 'lobby' ? 'waiting' : 'host',
  );

  // ===== 房主创建配置 =====
  const [selectedPreset, setSelectedPreset] = useState<string>('deepseek');
  const [hostName, setHostName] = useState('值班陈默');
  const [hostPort, setHostPort] = useState(String(DEFAULT_MP_PORT));
  const [hostPassword, setHostPassword] = useState('');
  const [baseUrl, setBaseUrl] = useState(LLM_PRESETS[0].baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(LLM_PRESETS[0].model);
  const [sttMode, setSttMode] = useState<LlmSttMode>('whisper_stt');
  const [sttBaseUrl, setSttBaseUrl] = useState('');
  const [sttApiKey, setSttApiKey] = useState('');
  const [sttModel, setSttModel] = useState('');
  const [verifyServerUrl, setVerifyServerUrl] = useState(
    `ws://localhost:${DEFAULT_MP_PORT}`,
  );

  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<LlmVerifyResult | null>(null);
  const [startingHost, setStartingHost] = useState(false);
  const [hostError, setHostError] = useState<string | null>(null);
  const [hostedUrls, setHostedUrls] = useState<string[]>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // ===== 加入房间（支持 URL ?ws=&autojoin=1&autostart=1&name= 快捷预览）=====
  const initialQuery = useMemo(() => {
    if (typeof window === 'undefined') {
      return { ws: '', name: '', autojoin: false, autostart: false };
    }
    const params = new URLSearchParams(window.location.search);
    return {
      ws: params.get('ws')?.trim() ?? '',
      name: params.get('name')?.trim() ?? '',
      autojoin: params.get('autojoin') === '1',
      autostart: params.get('autostart') === '1',
    };
  }, []);

  const [joinWsUrl, setJoinWsUrl] = useState(
    initialQuery.ws || wsUrlInStore || `ws://localhost:${DEFAULT_MP_PORT}`,
  );
  const [joinPassword, setJoinPassword] = useState('');
  const [joinName, setJoinName] = useState(initialQuery.name || '巡楼同事');
  const [preferredClass, setPreferredClass] =
    useState<HumanClassId>('yinyang_eye');

  const autoJoinedRef = useRef(false);
  const autoStartedRef = useRef(false);

  // ===== 真实麦克风音量测试条（零振荡器）=====
  const [micTesting, setMicTesting] = useState(false);
  const [micTestLevel, setMicTestLevel] = useState(0);
  const [micTestError, setMicTestError] = useState<string | null>(null);
  const micCleanupRef = useRef<(() => void) | null>(null);

  // 同步联机只读探针到 document.body.dataset（仅 6 个 mp* 键）
  useEffect(() => attachMpDatasetMirror(store), [store]);

  // URL ?autojoin=1 时一次性自动加入指定 WS 房间（不绕过房主建房时的强制 LLM 校验）
  useEffect(() => {
    if (!initialQuery.autojoin || autoJoinedRef.current) return;
    if (connectionState !== 'idle') return;
    autoJoinedRef.current = true;
    const targetWs = initialQuery.ws || `ws://127.0.0.1:${DEFAULT_MP_PORT}`;
    setTab('join');
    wsClient.connect({
      wsUrl: targetWs,
      name: initialQuery.name || '巡楼同事',
      preferredClass,
    });
  }, [
    initialQuery.autojoin,
    initialQuery.ws,
    initialQuery.name,
    connectionState,
    wsClient,
    preferredClass,
  ]);

  // 一旦连接进 lobby 自动切到等待开始；开始游戏自动通知上层切入 Arena
  useEffect(() => {
    if (connectionState === 'connected' && phase === 'lobby') {
      setTab('waiting');
      if (initialQuery.autostart && isHost && !autoStartedRef.current) {
        autoStartedRef.current = true;
        wsClient.startMatch();
      }
    } else if (
      connectionState === 'connected' &&
      (phase === 'intro_ascend' || phase === 'playing')
    ) {
      onEnterArena?.();
    }
  }, [
    connectionState,
    phase,
    isHost,
    initialQuery.autostart,
    wsClient,
    onEnterArena,
  ]);

  // 清理麦克风测试流
  useEffect(() => {
    return () => {
      micCleanupRef.current?.();
      micCleanupRef.current = null;
    };
  }, []);

  const invalidateVerification = () => {
    setVerifyResult(null);
    setHostError(null);
  };

  const buildLlmConfig = (): LlmApiConfig => ({
    baseUrl: baseUrl.trim(),
    apiKey: apiKey.trim(),
    model: model.trim(),
    sttMode,
    ...(sttBaseUrl.trim() ? { sttBaseUrl: sttBaseUrl.trim() } : {}),
    ...(sttApiKey.trim() ? { sttApiKey: sttApiKey.trim() } : {}),
    ...(sttModel.trim() ? { sttModel: sttModel.trim() } : {}),
  });

  const handleApplyPreset = (preset: LlmPreset) => {
    setSelectedPreset(preset.id);
    if (preset.id !== 'custom') {
      setBaseUrl(preset.baseUrl);
      setModel(preset.model);
      setSttMode(preset.sttMode);
    }
    invalidateVerification();
  };

  const handleVerifyLlm = async () => {
    const cfg = buildLlmConfig();
    if (!cfg.baseUrl || !cfg.apiKey || !cfg.model) {
      setVerifyResult({
        ok: false,
        latencyMs: 0,
        model: cfg.model,
        error: '请先把接口地址、模型名称和 API 密钥填全。',
      });
      return;
    }
    setVerifying(true);
    setHostError(null);
    try {
      const mpBridge = window.desktopGame?.multiplayer;
      let res: LlmVerifyResult;
      if (mpBridge) {
        const raw = await mpBridge.verifyLlm(cfg);
        res = {
          ok: Boolean(raw.ok),
          latencyMs: raw.latencyMs ?? 0,
          model: raw.model ?? cfg.model,
          error: raw.error,
        };
      } else {
        res = await verifyLlmViaHttp(verifyServerUrl, cfg);
      }
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        ok: false,
        latencyMs: 0,
        model: cfg.model,
        error: err instanceof Error ? err.message : '检测请求失败',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleStartHost = async () => {
    if (!verifyResult?.ok) return;
    const cfg = buildLlmConfig();
    const mpBridge = window.desktopGame?.multiplayer;
    setStartingHost(true);
    setHostError(null);
    try {
      if (mpBridge) {
        const portNum = Math.max(
          1024,
          Math.min(65535, Number(hostPort) || DEFAULT_MP_PORT),
        );
        const status = await mpBridge.startHost({
          port: portNum,
          password: hostPassword.trim() || undefined,
          hostName: hostName.trim() || '值班陈默',
          llmConfig: cfg,
        });
        if (!status.running) {
          setHostError(status.error ?? '房间启动失败，请检查端口是否被占用');
          return;
        }
        const urls =
          status.lanUrls && status.lanUrls.length > 0
            ? status.lanUrls
            : status.wsUrl
              ? [status.wsUrl]
              : [`ws://127.0.0.1:${portNum}`];
        setHostedUrls(urls);
        const localWs = status.wsUrl ?? `ws://127.0.0.1:${portNum}`;
        wsClient.connect({
          wsUrl: localWs,
          name: hostName.trim() || '值班陈默',
          password: hostPassword.trim() || undefined,
          preferredClass,
        });
      } else {
        const targetWs =
          verifyServerUrl.trim() || `ws://localhost:${DEFAULT_MP_PORT}`;
        setHostedUrls([targetWs]);
        wsClient.connect({
          wsUrl: targetWs,
          name: hostName.trim() || '值班陈默',
          password: hostPassword.trim() || undefined,
          preferredClass,
        });
      }
    } catch (err) {
      setHostError(err instanceof Error ? err.message : '开启房间失败');
    } finally {
      setStartingHost(false);
    }
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    wsClient.connect({
      wsUrl: joinWsUrl,
      name: joinName.trim() || '巡楼同事',
      password: joinPassword.trim() || undefined,
      preferredClass,
    });
  };

  const handleToggleMicTest = async () => {
    if (micTesting) {
      micCleanupRef.current?.();
      micCleanupRef.current = null;
      setMicTesting(false);
      setMicTestLevel(0);
      return;
    }
    setMicTestError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setMicTestError('当前环境不支持麦克风。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let rafId = 0;

      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setMicTestLevel(Math.min(1, rms * 3.8));
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);

      micCleanupRef.current = () => {
        window.cancelAnimationFrame(rafId);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
      };
      setMicTesting(true);
    } catch (err) {
      setMicTestError(
        err instanceof Error
          ? `未拿到麦克风权限：${err.message}`
          : '麦克风开启失败',
      );
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(text);
      window.setTimeout(
        () => setCopiedUrl((prev) => (prev === text ? null : prev)),
        1800,
      );
    } catch {
      setCopiedUrl(null);
    }
  };

  const handleLeaveLobby = async () => {
    wsClient.disconnect();
    if (isHost && window.desktopGame?.multiplayer) {
      await window.desktopGame.multiplayer.stopHost().catch(() => {});
    }
    store.resetAll();
    setHostedUrls([]);
    setTab('host');
  };

  const scaling = useMemo(
    () => computeThreatScaling(Math.max(1, players.length)),
    [players.length],
  );

  // 真实端口解析 + 过滤 169.254.x.x 链路本地 IP，优先推荐局域网主地址
  const shareUrls = useMemo(() => {
    const raw: string[] = [];
    const extractPort = (urlStr?: string | null): number | null => {
      if (!urlStr) return null;
      try {
        const parsed = new URL(urlStr);
        if (parsed.port) {
          const p = Number(parsed.port);
          if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
        }
      } catch {
        // ignore invalid URL
      }
      return null;
    };

    const actualPort =
      extractPort(hostedUrls[0]) ??
      extractPort(wsUrlInStore) ??
      (Number(hostPort) || DEFAULT_MP_PORT);

    for (const ip of lanIps) {
      raw.push(`ws://${ip}:${actualPort}`);
    }
    for (const u of hostedUrls) raw.push(u);
    if (wsUrlInStore && connectionState === 'connected') {
      raw.push(wsUrlInStore);
    }
    return filterShareableLanUrls(raw);
  }, [hostedUrls, lanIps, hostPort, wsUrlInStore, connectionState]);

  const primaryInviteUrl = shareUrls[0] ?? null;
  const extraInviteUrls = shareUrls.slice(1);
  const canStartHost = Boolean(verifyResult?.ok) && !verifying && !startingHost;

  return (
    <div
      className="fixed inset-0 z-[50] flex items-center justify-center bg-black/82 p-4 font-serif-cn backdrop-blur-[3px]"
      data-testid="mp-lobby-modal"
    >
      <div className="relative flex max-h-[92vh] w-[min(860px,96vw)] flex-col overflow-hidden border-2 border-[#b52a24]/65 bg-[#14110c] text-[#ded4b2] shadow-[0_28px_90px_rgba(0,0,0,0.95)]">
        {/* 顶栏 */}
        <header className="flex items-center justify-between border-b border-[#4c4230] bg-[#1c1710] px-5 py-3">
          <div>
            <p className="font-mono-meter text-[10px] tracking-[0.22em] text-[#a99a74]">
              幸福里 404 · 多人联机
            </p>
            <h1 className="font-display-horror mt-0.5 text-2xl tracking-[0.14em] text-[#efe5c5]">
              百鬼夜签
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden border border-[#b52a24]/75 bg-[#290b0a] px-2.5 py-0.5 font-mono-meter text-[11px] text-[#f08e84] sm:inline-block">
              鬼脑必接 AI
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭联机大厅"
              className="cursor-pointer border border-[#5a503d] bg-[#120f0b] p-1.5 text-[#c8ba93] transition-colors hover:border-[#d94136] hover:text-[#ffb4ad]"
              data-testid="mp-lobby-close-btn"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* 简洁双入口 + 等待开始 */}
        <nav className="flex border-b border-[#3b3326] bg-[#110e0a]">
          {[
            { id: 'host' as const, label: '我要当房主', icon: Server },
            { id: 'join' as const, label: '加入好友房间', icon: Radio },
            {
              id: 'waiting' as const,
              label: `等待开始 (${players.length})`,
              icon: Users,
            },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-1 cursor-pointer items-center justify-center gap-2 border-b-2 px-4 py-2.5 text-sm tracking-wider transition-colors ${
                tab === id
                  ? 'border-[#d94136] bg-[#1f1712] text-[#f3e8c8]'
                  : 'border-transparent text-[#9d906f] hover:bg-[#19150f] hover:text-[#ded4b2]'
              }`}
              data-testid={`mp-tab-${id}`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* 内容区 */}
        <div className="paper-scroll flex-1 overflow-y-auto p-5">
          {/* ====== Tab 1: 我要当房主 ====== */}
          {tab === 'host' && (
            <div className="mx-auto max-w-[680px] space-y-4">
              <section className="border border-[#5c4f38] bg-[#1a1610] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-wider text-[#f0e4bf]">
                    <KeyRound
                      className="h-4 w-4 text-[#e2b857]"
                      aria-hidden="true"
                    />
                    连上 AI 鬼脑，就能当房主
                  </h2>
                  <span className="font-mono-meter text-[11px] text-[#d9a69d]">
                    必须先通过检测才可开房
                  </span>
                </div>

                {/* 第 1 步：选平台 */}
                <div>
                  <p className="mb-1.5 text-xs text-[#bfa979]">
                    ① 选择 AI 平台（点一下自动填地址）
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {LLM_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className={`cursor-pointer border px-3 py-1.5 text-xs tracking-wider transition-colors ${
                          selectedPreset === preset.id
                            ? 'border-[#e2b857] bg-[#2c2311] text-[#ffe9ad]'
                            : 'border-[#574b36] bg-[#120f0b] text-[#d0c29a] hover:border-[#b0965e]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 核心必填三项：默认直接可见（E2E 直接填写） */}
                <div className="grid gap-3 font-mono-meter text-xs sm:grid-cols-2">
                  <label className="block sm:col-span-2">
                    <span className="text-[11px] text-[#bfa979]">接口地址</span>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => {
                        setBaseUrl(e.target.value);
                        invalidateVerification();
                      }}
                      placeholder="https://api.deepseek.com/v1"
                      className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                      data-testid="mp-llm-baseurl-input"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#bfa979]">模型名称</span>
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => {
                        setModel(e.target.value);
                        invalidateVerification();
                      }}
                      placeholder="deepseek-chat"
                      className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                      data-testid="mp-llm-model-input"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#bfa979]">
                      API 密钥（仅存本机）
                    </span>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        invalidateVerification();
                      }}
                      placeholder="粘贴你的 sk-... 密钥"
                      className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                      data-testid="mp-llm-apikey-input"
                    />
                  </label>
                </div>

                {!hasDesktopMp && (
                  <div className="border border-[#e2b857]/45 bg-[#241c0d] p-2.5 text-[11px] leading-relaxed text-[#ecd8a2]">
                    <p>
                      浏览器里无法直接开房：请先在电脑终端运行{' '}
                      <code className="bg-black/50 px-1 text-[#89f0ad]">
                        npm run mp:server
                      </code>
                      ，再点下面检测按钮。
                    </p>
                    <input
                      type="text"
                      value={verifyServerUrl}
                      onChange={(e) => {
                        setVerifyServerUrl(e.target.value);
                        invalidateVerification();
                      }}
                      placeholder="ws://localhost:4040"
                      className="mt-2 w-full border border-[#5f523b] bg-[#0e0b08] px-2.5 py-1.5 font-mono-meter text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                    />
                  </div>
                )}

                {/* 高级设置（默认折叠，告别参数墙） */}
                <details className="border border-[#3f3628] bg-[#13100c] px-3 py-2 text-xs">
                  <summary className="cursor-pointer select-none text-[#b8aa84] hover:text-[#efe5c5]">
                    高级设置（端口 / 密码 / 语音识别）
                  </summary>
                  <div className="mt-3 space-y-3 font-mono-meter">
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <label className="block">
                        <span className="text-[11px] text-[#9d906f]">房主昵称</span>
                        <input
                          type="text"
                          value={hostName}
                          onChange={(e) => setHostName(e.target.value)}
                          maxLength={18}
                          className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-2 py-1.5 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-[#9d906f]">监听端口</span>
                        <input
                          type="text"
                          value={hostPort}
                          onChange={(e) => setHostPort(e.target.value)}
                          className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-2 py-1.5 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-[#9d906f]">房间密码</span>
                        <input
                          type="password"
                          value={hostPassword}
                          onChange={(e) => setHostPassword(e.target.value)}
                          placeholder="留空免密"
                          className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-2 py-1.5 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div>
                      <span className="text-[11px] text-[#9d906f]">
                        盗声语音识别方式
                      </span>
                      <div className="mt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSttMode('whisper_stt')}
                          className={`flex-1 cursor-pointer border px-2 py-1.5 text-[11px] ${
                            sttMode === 'whisper_stt'
                              ? 'border-[#e2b857] bg-[#292110] text-[#ffe59e]'
                              : 'border-[#4a4030] bg-[#0f0c09] text-[#9d906f]'
                          }`}
                        >
                          标准语音识别（推荐）
                        </button>
                        <button
                          type="button"
                          onClick={() => setSttMode('multimodal_llm')}
                          className={`flex-1 cursor-pointer border px-2 py-1.5 text-[11px] ${
                            sttMode === 'multimodal_llm'
                              ? 'border-[#e2b857] bg-[#292110] text-[#ffe59e]'
                              : 'border-[#4a4030] bg-[#0f0c09] text-[#9d906f]'
                          }`}
                        >
                          大模型直听
                        </button>
                      </div>
                    </div>

                    {sttMode === 'whisper_stt' && (
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          value={sttBaseUrl}
                          onChange={(e) => setSttBaseUrl(e.target.value)}
                          placeholder="可选识别接口地址"
                          className="border border-[#3f3628] bg-[#0b0907] px-2 py-1 text-[11px] text-[#d8cba5] focus:border-[#e2b857] focus:outline-none"
                        />
                        <input
                          type="password"
                          value={sttApiKey}
                          onChange={(e) => setSttApiKey(e.target.value)}
                          placeholder="可选识别密钥"
                          className="border border-[#3f3628] bg-[#0b0907] px-2 py-1 text-[11px] text-[#d8cba5] focus:border-[#e2b857] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={sttModel}
                          onChange={(e) => setSttModel(e.target.value)}
                          placeholder="可选识别模型名"
                          className="border border-[#3f3628] bg-[#0b0907] px-2 py-1 text-[11px] text-[#d8cba5] focus:border-[#e2b857] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </details>

                {/* 两步主操作按钮 */}
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={handleVerifyLlm}
                    disabled={verifying}
                    className="flex cursor-pointer items-center justify-center gap-2 border-2 border-[#e2b857] bg-[#2a210f] px-4 py-3 text-sm font-semibold tracking-[0.14em] text-[#ffe7a3] transition-colors hover:bg-[#3a2d13] disabled:cursor-not-allowed disabled:opacity-60"
                    data-testid="mp-verify-llm-btn"
                  >
                    {verifying ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>① 检测鬼脑</span>
                  </button>

                  <button
                    type="button"
                    disabled={!canStartHost}
                    onClick={handleStartHost}
                    className={`border-2 px-4 py-3 text-sm font-semibold tracking-[0.16em] transition-all ${
                      canStartHost
                        ? 'cursor-pointer border-[#d94136] bg-[#5a1410] text-[#ffe8e3] hover:bg-[#771a14]'
                        : 'cursor-not-allowed border-[#473f33] bg-[#1b1713] text-[#786e5c]'
                    }`}
                    data-testid="mp-start-host-btn"
                  >
                    {startingHost ? '正在开启…' : '② 开启房间'}
                  </button>
                </div>

                {/* 检测结果反馈 */}
                <div className="min-h-[22px] text-center font-mono-meter text-xs">
                  {verifyResult?.ok && (
                    <span
                      className="inline-flex items-center gap-1.5 text-[#78f0a4]"
                      data-testid="mp-verify-status-ok"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      已连通 · {verifyResult.model}（{verifyResult.latencyMs}ms），可以开房！
                    </span>
                  )}
                  {verifyResult && !verifyResult.ok && (
                    <span
                      className="inline-flex items-center gap-1.5 text-[#ff786c]"
                      data-testid="mp-verify-status-fail"
                    >
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {verifyResult.error ?? '检测失败，请核对接口与密钥'}
                    </span>
                  )}
                  {hostError && (
                    <p className="mt-1 text-[#ff9f96]">{hostError}</p>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* ====== Tab 2: 加入好友房间 ====== */}
          {tab === 'join' && (
            <form
              onSubmit={handleJoinRoom}
              className="mx-auto max-w-[520px] space-y-4 border border-[#4f4534] bg-[#18140f] p-5"
            >
              <div className="space-y-3 font-mono-meter text-xs">
                <label className="block">
                  <span className="text-[11px] text-[#bfa979]">
                    好友发来的房间地址
                  </span>
                  <input
                    type="text"
                    value={joinWsUrl}
                    onChange={(e) => setJoinWsUrl(e.target.value)}
                    placeholder="ws://192.168.1.x:4040"
                    className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                    data-testid="mp-join-ws-input"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] text-[#bfa979]">你的昵称</span>
                    <input
                      type="text"
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      maxLength={18}
                      className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#bfa979]">
                      房间密码（没设就留空）
                    </span>
                    <input
                      type="password"
                      value={joinPassword}
                      onChange={(e) => setJoinPassword(e.target.value)}
                      placeholder="留空免密"
                      className="mt-1 w-full border border-[#4c4230] bg-[#0c0a08] px-3 py-2 text-[#f0e6c5] focus:border-[#e2b857] focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* 麦克风实测 */}
              <div className="border border-[#3f5947] bg-[#09140d] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono-meter text-[11px] text-[#89f0ad]">
                    {micTesting ? (
                      <Mic className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <MicOff
                        className="h-4 w-4 text-[#6d947b]"
                        aria-hidden="true"
                      />
                    )}
                    测试麦克风（局内按 V 说话）
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleMicTest}
                    className="cursor-pointer border border-[#528c66] bg-[#0e2115] px-2.5 py-1 font-mono-meter text-[11px] text-[#9bf8bd] hover:border-[#89f0ad]"
                  >
                    {micTesting ? '停止' : '试音'}
                  </button>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden bg-[#17261c]">
                  <div
                    className="h-full bg-gradient-to-r from-[#38a169] via-[#78f0a4] to-[#e2b857] transition-all duration-75"
                    style={{ width: `${Math.round(micTestLevel * 100)}%` }}
                  />
                </div>
                {micTestError && (
                  <p className="mt-1.5 font-mono-meter text-[10px] text-[#ff877d]">
                    {micTestError}
                  </p>
                )}
              </div>

              {lastError && (
                <p className="border border-[#d94136]/60 bg-[#290b0b] px-3 py-1.5 font-mono-meter text-xs text-[#ff9f96]">
                  {lastError}
                </p>
              )}

              <button
                type="submit"
                disabled={connectionState === 'connecting'}
                className="w-full cursor-pointer border-2 border-[#e2b857] bg-[#2a2211] py-2.5 text-base font-semibold tracking-[0.18em] text-[#ffe8a6] transition-colors hover:bg-[#3a2f17] disabled:opacity-60"
                data-testid="mp-join-submit-btn"
              >
                {connectionState === 'connecting' ? '正在进入房间…' : '加入房间'}
              </button>
            </form>
          )}

          {/* ====== Tab 3: 等待开始 ====== */}
          {tab === 'waiting' && (
            <div className="space-y-4">
              {/* 主邀请地址 + 大白话本局难度 */}
              <div className="space-y-2.5 border border-[#4f4534] bg-[#18140f] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-meter text-xs text-[#e2b857]">
                    房号：{roomCode || '未连线'}
                    {llmModel ? ` · 鬼脑已接 ${llmModel}` : ''}
                  </span>
                  <span className="font-mono-meter text-[11px] text-[#78f0a4]">
                    {connectionState === 'connected'
                      ? '已连线'
                      : connectionState === 'connecting'
                        ? '连接中'
                        : connectionState === 'reconnecting'
                          ? '重连中'
                          : '未连线'}
                  </span>
                </div>

                {primaryInviteUrl && (
                  <div className="flex flex-wrap items-center gap-2 border border-[#3e6b4f] bg-[#09170f] p-2">
                    <span className="min-w-0 flex-1 truncate font-mono-meter text-xs text-[#a5f7c2]">
                      {primaryInviteUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(primaryInviteUrl)}
                      className="flex shrink-0 cursor-pointer items-center gap-1.5 border border-[#78f0a4] bg-[#10301c] px-3 py-1.5 text-xs font-medium text-[#d4ffe3] hover:bg-[#164227]"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      {copiedUrl === primaryInviteUrl
                        ? '已复制！'
                        : '一键复制给好友'}
                    </button>
                  </div>
                )}

                {extraInviteUrls.length > 0 && (
                  <details className="font-mono-meter text-[10px] text-[#9eb19a]">
                    <summary className="cursor-pointer hover:text-[#d8ead4]">
                      其他可用地址（{extraInviteUrls.length}）
                    </summary>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {extraInviteUrls.map((url) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => handleCopy(url)}
                          className="cursor-pointer border border-[#385241] bg-black/40 px-2 py-0.5 text-[#8fd4a7] hover:border-[#78f0a4]"
                        >
                          {url} {copiedUrl === url ? '✓' : ''}
                        </button>
                      ))}
                    </div>
                  </details>
                )}

                <p className="border-t border-[#3b3326] pt-2 text-xs text-[#ebd9ac]">
                  当前 <strong className="text-[#f3e9c9]">{players.length || 1}</strong> 人 ·{' '}
                  <strong className="text-[#ff877d]">{scaling.aiGhostCount}</strong> 只林素秋 · 需完成{' '}
                  <strong className="text-[#89f0ad]">{scaling.sealTargetCount}</strong> 处封印
                  <span className="ml-1 text-[#a89a74]">
                    （人越多鬼越强、地图自动变大）
                  </span>
                </p>
              </div>

              {/* 4 活人职业卡（大白话一行） */}
              <section>
                <h2 className="mb-2 text-sm font-semibold tracking-wider text-[#f0e4bf]">
                  选你的职业（开局前可随时换）
                </h2>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {HUMAN_CLASS_LIST.map((cls) => {
                    const selected =
                      (selfState?.classId ?? preferredClass) === cls.id;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => {
                          setPreferredClass(cls.id as HumanClassId);
                          if (connectionState === 'connected') {
                            wsClient.selectClass(cls.id as HumanClassId);
                          }
                        }}
                        className={`flex cursor-pointer flex-col border-2 p-3 text-left transition-all ${
                          selected
                            ? 'bg-[#211b12] shadow-[0_0_18px_rgba(226,184,87,0.22)]'
                            : 'border-[#4a4130] bg-[#14110c] hover:border-[#8a7a58]'
                        }`}
                        style={{
                          borderColor: selected ? cls.accentColor : undefined,
                        }}
                        data-testid={`mp-class-card-${cls.id}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-base font-semibold text-[#f3e9c9]">
                            {cls.name}
                          </span>
                          <span
                            className="font-mono-meter text-[10px]"
                            style={{ color: cls.accentColor }}
                          >
                            Q · {cls.shortTag}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#cfc29b]">
                          {HUMAN_PLAIN_DESC[cls.id as HumanClassId]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 在线玩家列表 */}
              <section className="border border-[#473f31] bg-[#120f0b] p-3">
                <h2 className="mb-2 text-xs font-semibold tracking-wider text-[#dcd1ad]">
                  已进房玩家（{players.length} 人）
                </h2>
                {players.length === 0 ? (
                  <p className="font-mono-meter text-xs text-[#7d7258]">
                    还没连进房间，请先切到「我要当房主」或「加入好友房间」。
                  </p>
                ) : (
                  <div className="horror-scroll grid max-h-[140px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
                    {players.map((p) => {
                      const cls = getClassMeta(p.classId);
                      const isSelf = p.id === selfId;
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center gap-2 border px-2.5 py-1.5 ${
                            isSelf
                              ? 'border-[#e2b857]/75 bg-[#211b10]'
                              : 'border-[#3a3327] bg-[#17130e]'
                          }`}
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-black/60"
                            style={{ backgroundColor: p.armbandColor }}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs text-[#efe5c5]">
                              {p.name}
                              {p.isHost ? ' [房主]' : ''}
                            </div>
                            <div className="truncate font-mono-meter text-[10px] text-[#a99b76]">
                              {cls.name}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 底部按钮 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleLeaveLobby}
                  className="cursor-pointer border border-[#5f533f] bg-[#15120d] px-4 py-2 text-xs text-[#c7b992] hover:border-[#d94136] hover:text-[#ffb4ad]"
                >
                  退出房间
                </button>
                {isHost ? (
                  <button
                    type="button"
                    onClick={() => wsClient.startMatch()}
                    disabled={connectionState !== 'connected'}
                    className="cursor-pointer border-2 border-[#d94136] bg-[#5c1410] px-7 py-2.5 text-base font-semibold tracking-[0.2em] text-[#ffeae4] transition-colors hover:bg-[#781b15] disabled:cursor-not-allowed disabled:opacity-50"
                    data-testid="mp-start-match-btn"
                  >
                    开启百鬼夜签
                  </button>
                ) : (
                  <span className="border border-[#5a503d] bg-[#1a1610] px-4 py-2 font-mono-meter text-xs text-[#bfa979]">
                    等房主点击开始…
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
