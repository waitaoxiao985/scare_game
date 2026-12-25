/**
 * 1999 幸福里 · 强制云端 LLM 鬼脑总指挥（OpenAI Compatible Tool Calls）
 *
 * 硬性约束：
 * - 零 React / 零 Three.js / 零 node:* 依赖
 * - 强制云端 LLM API：绝不做离线假规则引擎降级。
 * - 仅对单次 HTTP 超时或瞬断执行最多 1 次重试，失败则清晰上报错误状态。
 */

import type {
  LlmApiConfig,
  LlmBrainAction,
  LlmVerifyResult,
  MpBrainContext,
  MpPhenomenonKind,
} from './protocol.ts';
import type { FetchLike } from './voiceVault.ts';

export type GhostPhenomenonType = MpPhenomenonKind;
export type GhostBrainAction = LlmBrainAction;
export type { LlmVerifyResult };

export interface GhostBrainContext extends MpBrainContext {}

export interface GhostBrainTickResult {
  ok: boolean;
  skipped?: boolean;
  reason?: 'in_flight';
  actions: GhostBrainAction[];
  latencyMs: number;
  attempts: number;
  model?: string;
  error?: string;
  rawText?: string;
}

export interface GhostBrainStatus {
  inFlight: boolean;
  tickCount: number;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  lastLatencyMs: number;
  lastError: string | null;
  lastModel: string | null;
  lastTickAt: number | null;
}

export interface LlmGhostBrainOptions {
  timeoutMs?: number;
  maxRetries?: number;
  temperature?: number;
  maxTokens?: number;
  now?: () => number;
}

const VALID_PHENOMENA = new Set<GhostPhenomenonType>([
  'blackout',
  'red_mist',
  'phone_ring',
  'fake_walls',
]);

export const GHOST_BRAIN_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'mimic_voice_clip',
      description: '盗用 VoiceVault 中真实录到的玩家原声切片，由鬼或电话亭播放诱杀活人。',
      parameters: {
        type: 'object',
        properties: {
          clipId: { type: 'string', description: 'voiceClips 清单中真实存在的切片 ID' },
          sourceActorId: {
            type: 'string',
            description: "发声源鬼玩家 ID 或 'ai_ghost'",
          },
          targetPlayerId: { type: 'string', description: '可选，重点诱骗的活人玩家 ID' },
          reason: { type: 'string', description: '简短战术意图（≤24字）' },
        },
        required: ['clipId', 'sourceActorId', 'reason'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'command_ghost_squad',
      description: '向全体鬼阵营（含 AI 林素秋与转生鬼玩家）下达猩红总指挥战术指令。',
      parameters: {
        type: 'object',
        properties: {
          directiveText: { type: 'string', description: '冷峻诡谲的战术命令（≤48字）' },
          focusArea: { type: 'string', description: '主攻区块 ID 或地标名' },
          buffSpeedSec: { type: 'number', description: '可选，短时鬼速增幅秒数（0-15）' },
          targetPlayerIds: {
            type: 'array',
            items: { type: 'string' },
            description: '可选，优先合围的活人玩家 ID 列表',
          },
        },
        required: ['directiveText', 'focusArea'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'enact_supernatural_rule',
      description: '颁布一条临时生效的 1999 幸福里铅印怪谈守则，违者触发阴祟惩罚。',
      parameters: {
        type: 'object',
        properties: {
          ruleText: { type: 'string', description: '铅印公文腔怪谈守则（≤52字）' },
          ruleKind: {
            type: 'string',
            description: '规则类别（如 no_flashlight / keep_moving / silence / avoid_zone / taboo_seal）',
          },
          durationSec: { type: 'number', description: '持续秒数（8-60）' },
          penalty: { type: 'string', description: '违例惩罚（如 slow / reveal / seal_regress / terror）' },
        },
        required: ['ruleText', 'ruleKind', 'durationSec', 'penalty'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trigger_zone_phenomenon',
      description: '在指定拆迁区块降下超自然天象。',
      parameters: {
        type: 'object',
        properties: {
          zoneId: { type: 'string', description: '目标区块 ID' },
          phenomenon: {
            type: 'string',
            enum: ['blackout', 'red_mist', 'phone_ring', 'fake_walls'],
            description: '天象类型',
          },
          durationSec: { type: 'number', description: '持续秒数（6-45）' },
        },
        required: ['zoneId', 'phenomenon', 'durationSec'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'whisper_deception',
      description: '伪造某位活人队友的口吻，向指定活人的老式 BB 机发送挑拨或诱骗私聊。',
      parameters: {
        type: 'object',
        properties: {
          targetPlayerId: { type: 'string', description: '接收假私聊的活人玩家 ID' },
          spoofSenderName: { type: 'string', description: '冒用的队友昵称' },
          message: { type: 'string', description: '口语化短消息（≤42字）' },
        },
        required: ['targetPlayerId', 'spoofSenderName', 'message'],
      },
    },
  },
] as const;

export function normalizeBaseUrl(url: string): string {
  let cleaned = (url || '').trim();
  if (!cleaned) return '';
  cleaned = cleaned.replace(/\/+$/, '');
  cleaned = cleaned.replace(/\/(chat\/completions|audio\/transcriptions)$/i, '');
  return cleaned.replace(/\/+$/, '');
}

function extractHttpErrorMessage(status: number, bodyText: string): string {
  const trimmed = (bodyText || '').trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string' && parsed.error) {
        return `HTTP ${status}: ${parsed.error}`;
      }
      if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        return `HTTP ${status}: ${parsed.error.message}`;
      }
      if (typeof parsed.message === 'string' && parsed.message) {
        return `HTTP ${status}: ${parsed.message}`;
      }
    } catch {
      // 非 JSON 错误体直接截断返回
    }
    return `HTTP ${status}: ${trimmed.slice(0, 180)}`;
  }
  return `HTTP ${status}`;
}

/**
 * 真正请求 ${normalizedBaseUrl}/chat/completions 校验云端 LLM API 连通性与鉴权。
 */
export async function verifyLlmApiConfig(
  config: Pick<LlmApiConfig, 'baseUrl' | 'apiKey' | 'model'>,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 15_000,
): Promise<LlmVerifyResult> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const apiKey = (config.apiKey || '').trim();
  const model = (config.model || '').trim();

  if (!baseUrl) {
    return { ok: false, latencyMs: 0, model, error: '请填写云端 LLM Base URL' };
  }
  if (!/^https?:\/\/[^\s/]+/i.test(baseUrl)) {
    return { ok: false, latencyMs: 0, model, error: 'Base URL 必须以 http:// 或 https:// 开头' };
  }
  if (!apiKey) {
    return { ok: false, latencyMs: 0, model, error: '请填写云端 LLM API Key（不可留空）' };
  }
  if (!model) {
    return { ok: false, latencyMs: 0, model, error: '请填写模型名称（Model）' };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));

  try {
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 16,
        temperature: 0,
        messages: [{ role: 'user', content: 'ping' }],
      }),
      signal: controller.signal,
    });

    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        latencyMs,
        model,
        error: extractHttpErrorMessage(res.status, errBody),
      };
    }

    const data = (await res.json().catch(() => ({}))) as { model?: string };
    return {
      ok: true,
      latencyMs,
      model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : model,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      model,
      error: isAbort
        ? `连接云端 LLM 超时 (${timeoutMs}ms)`
        : err instanceof Error
          ? err.message
          : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildGhostBrainSystemPrompt(
  ctx: Pick<MpBrainContext, 'playerCount' | 'threatTier' | 'aiGhostCount' | 'sealsCompleted' | 'sealTarget'>,
): string {
  const tier = Math.max(1, Math.round(ctx.threatTier || 1));
  const aggroNote =
    tier >= 4
      ? '【最高戒备】夜色将破，封印逼近。必须果断协同多路围杀、频发毒辣守则并连续利用盗声撕裂活人互信。'
      : tier >= 2
        ? '【合围升级】活人已结群抄表。优先打断高进度封印节点，利用假门/红雾分割队伍并伪造私聊挑拨。'
        : '【试探布局】保持冷峻压迫，先用电话亭、窃听盗声与单条诡异守则瓦解活人胆量。';

  return [
    '你是 1999 年幸福里 4 号楼拆迁夜城的「鬼脑总指挥」。',
    '核心铁律：“楼是认纸的”。所有怪谈守则必须用冷硬铅印公文腔（如“寅时三刻停电，凡掌灯直行者，记名抵债”）；',
    '伪造 BB 机私聊则须模仿惊慌的活人口语（短句、真实地标、诱导落单）。',
    `当前局势：总人数 ${ctx.playerCount} 人，怨气阶位 ${tier} 阶，AI 林素秋 ${ctx.aiGhostCount} 具，封印进度 ${ctx.sealsCompleted}/${ctx.sealTarget}。`,
    aggroNote,
    '你必须通过提供的 5 个工具函数下达 1~3 条精确战术动作（mimic_voice_clip / command_ghost_squad / enact_supernatural_rule / trigger_zone_phenomenon / whisper_deception）。',
    '若 voiceClips 中有真实切片，优先盗用；严禁虚构不存在的 clipId。若模型无法使用原生 tool_calls，请只输出严格 JSON：{"actions":[{"name":"工具名","arguments":{...}}]}。',
  ].join('\n');
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function asTrimmedString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

/**
 * 将单个工具名与参数对象安全解析为强类型 GhostBrainAction。
 */
export function parseGhostBrainAction(
  name: string,
  rawArgs: unknown,
): GhostBrainAction | null {
  let args: Record<string, unknown> | null = null;
  if (typeof rawArgs === 'string') {
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        args = parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  } else if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    args = rawArgs as Record<string, unknown>;
  }
  if (!args) return null;

  switch (name.trim()) {
    case 'mimic_voice_clip': {
      const clipId = asTrimmedString(args.clipId, 80);
      const sourceActorId = asTrimmedString(args.sourceActorId, 80) || 'ai_ghost';
      const targetPlayerId = asTrimmedString(args.targetPlayerId, 80);
      const reason = asTrimmedString(args.reason, 80) || '诱敌深入';
      if (!clipId) return null;
      return {
        type: 'mimic_voice_clip',
        clipId,
        sourceActorId,
        ...(targetPlayerId ? { targetPlayerId } : {}),
        reason,
      };
    }
    case 'command_ghost_squad': {
      const directiveText = asTrimmedString(args.directiveText, 120);
      const focusArea = asTrimmedString(args.focusArea, 64);
      if (!directiveText || !focusArea) return null;
      const buffSpeedSec =
        args.buffSpeedSec !== undefined ? clampNumber(args.buffSpeedSec, 0, 15, 0) : undefined;
      const targetPlayerIds = Array.isArray(args.targetPlayerIds)
        ? args.targetPlayerIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim().slice(0, 80))
            .slice(0, 12)
        : undefined;
      return {
        type: 'command_ghost_squad',
        directiveText,
        focusArea,
        ...(buffSpeedSec && buffSpeedSec > 0 ? { buffSpeedSec } : {}),
        ...(targetPlayerIds && targetPlayerIds.length > 0 ? { targetPlayerIds } : {}),
      };
    }
    case 'enact_supernatural_rule': {
      const ruleText = asTrimmedString(args.ruleText, 140);
      const ruleKind = asTrimmedString(args.ruleKind, 48) || 'general_taboo';
      const penalty = asTrimmedString(args.penalty, 48) || 'reveal';
      if (!ruleText) return null;
      return {
        type: 'enact_supernatural_rule',
        ruleText,
        ruleKind,
        durationSec: clampNumber(args.durationSec, 8, 60, 22),
        penalty,
      };
    }
    case 'trigger_zone_phenomenon': {
      const zoneId = asTrimmedString(args.zoneId, 64);
      const phenom = asTrimmedString(args.phenomenon, 32) as GhostPhenomenonType;
      if (!zoneId || !VALID_PHENOMENA.has(phenom)) return null;
      return {
        type: 'trigger_zone_phenomenon',
        zoneId,
        phenomenon: phenom,
        durationSec: clampNumber(args.durationSec, 6, 45, 16),
      };
    }
    case 'whisper_deception': {
      const targetPlayerId = asTrimmedString(args.targetPlayerId, 80);
      const spoofSenderName = asTrimmedString(args.spoofSenderName, 40);
      const message = asTrimmedString(args.message, 120);
      if (!targetPlayerId || !spoofSenderName || !message) return null;
      return {
        type: 'whisper_deception',
        targetPlayerId,
        spoofSenderName,
        message,
      };
    }
    default:
      return null;
  }
}

interface OpenAiChatMessage {
  content?: string | null;
  tool_calls?: Array<{
    function?: {
      name?: string;
      arguments?: string | Record<string, unknown>;
    };
  }>;
}

/**
 * 兼容 OpenAI 原生 tool_calls 与中转模型 content JSON fallback 的双通道解析器。
 */
export function extractActionsFromChatMessage(message: OpenAiChatMessage | undefined): GhostBrainAction[] {
  if (!message) return [];
  const actions: GhostBrainAction[] = [];

  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      const name = tc?.function?.name;
      if (typeof name !== 'string' || !name.trim()) continue;
      const parsed = parseGhostBrainAction(name, tc.function?.arguments);
      if (parsed) actions.push(parsed);
    }
    if (actions.length > 0) return actions;
  }

  const content = typeof message.content === 'string' ? message.content.trim() : '';
  if (!content) return [];

  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : content).trim();
  const objStart = candidate.indexOf('{');
  const arrStart = candidate.indexOf('[');
  let rawJson = candidate;
  if (arrStart >= 0 && (objStart < 0 || arrStart < objStart)) {
    const arrEnd = candidate.lastIndexOf(']');
    if (arrEnd > arrStart) rawJson = candidate.slice(arrStart, arrEnd + 1);
  } else if (objStart >= 0) {
    const objEnd = candidate.lastIndexOf('}');
    if (objEnd > objStart) rawJson = candidate.slice(objStart, objEnd + 1);
  } else {
    return [];
  }

  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const entries: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? Array.isArray((parsed as { actions?: unknown }).actions)
          ? ((parsed as { actions: unknown[] }).actions)
          : Array.isArray((parsed as { tool_calls?: unknown }).tool_calls)
            ? ((parsed as { tool_calls: unknown[] }).tool_calls)
            : [parsed]
        : [];

    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      if (typeof rec.name === 'string') {
        const action = parseGhostBrainAction(rec.name, rec.arguments ?? rec.args ?? rec);
        if (action) actions.push(action);
      } else if (typeof rec.type === 'string') {
        const action = parseGhostBrainAction(rec.type, rec.arguments ?? rec);
        if (action) actions.push(action);
      } else if (rec.function && typeof rec.function === 'object') {
        const fn = rec.function as { name?: unknown; arguments?: unknown };
        if (typeof fn.name === 'string') {
          const action = parseGhostBrainAction(fn.name, fn.arguments);
          if (action) actions.push(action);
        }
      }
    }
  } catch {
    return [];
  }

  return actions;
}

function shouldRetryStatus(status: number): boolean {
  return status === 429 || status === 408 || status >= 500;
}

export class LlmGhostBrainDirector {
  private readonly config: LlmApiConfig;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly temperature: number;
  private readonly maxTokens: number;
  private readonly now: () => number;

  private inFlight = false;
  private tickCount = 0;
  private successCount = 0;
  private failureCount = 0;
  private consecutiveFailures = 0;
  private lastLatencyMs = 0;
  private lastError: string | null = null;
  private lastModel: string | null = null;
  private lastTickAt: number | null = null;

  constructor(config: LlmApiConfig, options: LlmGhostBrainOptions = {}) {
    this.config = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
    this.timeoutMs = Math.max(1500, options.timeoutMs ?? 18_000);
    this.maxRetries = Math.max(0, Math.min(1, options.maxRetries ?? 1));
    this.temperature = options.temperature ?? 0.7;
    this.maxTokens = options.maxTokens ?? 420;
    this.now = options.now ?? (() => Date.now());
  }

  getStatus(): GhostBrainStatus {
    return {
      inFlight: this.inFlight,
      tickCount: this.tickCount,
      successCount: this.successCount,
      failureCount: this.failureCount,
      consecutiveFailures: this.consecutiveFailures,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      lastModel: this.lastModel,
      lastTickAt: this.lastTickAt,
    };
  }

  /**
   * 请求云端 LLM 鬼脑执行一轮全局战术决策。
   * 绝不做假规则降级；若失败则如实返回 ok:false 与错误信息。
   */
  async requestTick(
    context: MpBrainContext,
    fetchImpl: FetchLike = fetch,
  ): Promise<GhostBrainTickResult> {
    if (this.inFlight) {
      return {
        ok: false,
        skipped: true,
        reason: 'in_flight',
        actions: [],
        latencyMs: 0,
        attempts: 0,
      };
    }

    const baseUrl = this.config.baseUrl;
    const apiKey = (this.config.apiKey || '').trim();
    const model = (this.config.model || '').trim();
    if (!baseUrl || !apiKey || !model) {
      const error = 'LLM 鬼脑配置不完整（baseUrl / apiKey / model 均不可为空）';
      this.failureCount += 1;
      this.consecutiveFailures += 1;
      this.lastError = error;
      this.lastTickAt = this.now();
      return { ok: false, actions: [], latencyMs: 0, attempts: 0, error };
    }

    this.inFlight = true;
    this.tickCount += 1;
    const startedAt = this.now();
    this.lastTickAt = startedAt;

    const systemPrompt = buildGhostBrainSystemPrompt(context);
    const userPayload = JSON.stringify({
      roomCode: context.roomCode,
      elapsedSec: Math.round(context.elapsedSec),
      playerCount: context.playerCount,
      humanAliveCount: context.humanAliveCount,
      ghostCount: context.ghostCount,
      aiGhostCount: context.aiGhostCount,
      threatTier: context.threatTier,
      sealsCompleted: context.sealsCompleted,
      sealTarget: context.sealTarget,
      mapSize: context.mapSize,
      activeRuleText: context.activeRule?.ruleText ?? null,
      zones: context.zones.slice(0, 20).map((z) => ({
        id: z.id,
        name: z.name,
        ring: z.ring,
      })),
      humans: context.humans.slice(0, 24).map((p) => ({
        id: p.id,
        name: p.name,
        classId: p.classId,
        x: Math.round(p.x * 10) / 10,
        z: Math.round(p.z * 10) / 10,
        zoneId: p.zoneId,
        flashlightOn: p.flashlightOn,
        speaking: p.speaking,
      })),
      ghosts: context.ghosts.slice(0, 20).map((g) => ({
        id: g.id,
        name: g.name,
        classId: g.classId,
        x: Math.round(g.x * 10) / 10,
        z: Math.round(g.z * 10) / 10,
        state: g.state,
      })),
      sealNodes: context.sealNodes.slice(0, 16).map((s) => ({
        id: s.id,
        zoneId: s.zoneId,
        label: s.label,
        progress: Math.round(s.progress * 100) / 100,
        sealed: s.sealed,
        sealingByCount: s.sealingByCount,
      })),
      phoneBooths: context.phoneBooths.slice(0, 10),
      voiceClips: context.voiceClips.slice(0, 12).map((c) => ({
        id: c.id,
        ownerId: c.ownerId,
        ownerName: c.ownerName,
        transcript: c.transcript,
        durationMs: c.durationMs,
        tags: c.tags,
        ageSec: c.ageSec ?? 0,
      })),
      recentEvents: context.recentEvents.slice(-6),
    });

    const maxAttempts = 1 + this.maxRetries;
    let lastErr = '';
    let attempts = 0;

    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        attempts = attempt;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
          const res = await fetchImpl(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: this.temperature,
              max_tokens: this.maxTokens,
              tools: GHOST_BRAIN_TOOLS,
              tool_choice: 'auto',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: `战局快照：\n${userPayload}` },
              ],
            }),
            signal: controller.signal,
          });

          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            lastErr = extractHttpErrorMessage(res.status, errBody);
            if (attempt < maxAttempts && shouldRetryStatus(res.status)) {
              continue;
            }
            break;
          }

          const data = (await res.json()) as {
            model?: string;
            choices?: Array<{ message?: OpenAiChatMessage }>;
          };
          const message = data.choices?.[0]?.message;
          const actions = extractActionsFromChatMessage(message);
          const latencyMs = Math.max(0, this.now() - startedAt);
          this.lastLatencyMs = latencyMs;
          this.lastModel = typeof data.model === 'string' && data.model.trim() ? data.model.trim() : model;

          if (actions.length === 0) {
            lastErr = '云端 LLM 未返回可执行的工具动作';
            this.failureCount += 1;
            this.consecutiveFailures += 1;
            this.lastError = lastErr;
            return {
              ok: false,
              actions: [],
              latencyMs,
              attempts,
              model: this.lastModel,
              error: lastErr,
              rawText: typeof message?.content === 'string' ? message.content : undefined,
            };
          }

          this.successCount += 1;
          this.consecutiveFailures = 0;
          this.lastError = null;
          return {
            ok: true,
            actions,
            latencyMs,
            attempts,
            model: this.lastModel,
          };
        } catch (err) {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          lastErr = isAbort
            ? `LLM 鬼脑请求超时 (${this.timeoutMs}ms)`
            : err instanceof Error
              ? err.message
              : String(err);
          if (attempt < maxAttempts) {
            continue;
          }
        } finally {
          clearTimeout(timer);
        }
      }

      const latencyMs = Math.max(0, this.now() - startedAt);
      this.lastLatencyMs = latencyMs;
      this.failureCount += 1;
      this.consecutiveFailures += 1;
      this.lastError = lastErr || 'LLM 鬼脑请求失败';
      return {
        ok: false,
        actions: [],
        latencyMs,
        attempts,
        error: this.lastError,
      };
    } finally {
      this.inFlight = false;
    }
  }
}
