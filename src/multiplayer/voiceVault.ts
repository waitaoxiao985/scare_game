/**
 * 1999 幸福里 · VoiceVault 真实盗声切片内存库 + 云端 STT / 多模态直听转写
 *
 * 硬性约束：
 * - 零 React / 零 Three.js / 零 node:* 依赖
 * - 仅保存与转写真实玩家麦克风切片，严禁伪造合成音频
 */

import type { LlmApiConfig, VoiceClipMeta } from './protocol.ts';
import { base64ToBytes } from './spatialVoiceClient.ts';

export type FetchLike = typeof fetch;

export type VoiceClipTag = 'lure' | 'help' | 'panic' | 'direction' | 'calm' | 'callout';

export interface VoiceVaultClip extends VoiceClipMeta {
  /** 原始音频 Base64（不含 data: 前缀） */
  base64Audio: string;
  /** MIME 类型（如 audio/webm;codecs=opus / audio/wav） */
  mimeType: string;
  /** 最后访问/播放时间戳（ms），用于 LRU 淘汰 */
  lastAccessedAt: number;
  /** 被鬼盗播的次数 */
  playCount: number;
}

export interface AddVoiceClipInput {
  id?: string;
  ownerId: string;
  ownerName: string;
  base64Audio: string;
  mimeType: string;
  durationMs: number;
  transcript?: string;
  tags?: string[];
  createdAt?: number;
}

export interface VoiceVaultBrainSummary extends VoiceClipMeta {
  ageSec: number;
}

export interface TranscribeVoiceClipResult {
  ok: boolean;
  mode: 'whisper_stt' | 'multimodal_llm';
  transcript: string;
  tags: string[];
  error?: string;
}

export interface VoiceVaultOptions {
  maxClips?: number;
  minKeepPerSpeaker?: number;
  maxBase64Length?: number;
}

const DEFAULT_MAX_CLIPS = 48;
const DEFAULT_MIN_KEEP_PER_SPEAKER = 1;
const DEFAULT_MAX_BASE64_LENGTH = 480_000;
const ALLOWED_TAGS = new Set<string>(['lure', 'help', 'panic', 'direction', 'calm', 'callout']);

let clipSeq = 1;

function stripDataUrlPrefix(base64: string): string {
  const idx = base64.indexOf(',');
  return idx >= 0 ? base64.slice(idx + 1).trim() : base64.trim();
}

function normalizeEndpointBase(url: string): string {
  let cleaned = (url || '').trim().replace(/\/+$/, '');
  cleaned = cleaned.replace(/\/(chat\/completions|audio\/transcriptions)$/i, '');
  return cleaned.replace(/\/+$/, '');
}

export function audioExtFromMime(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export function audioFormatFromMime(mimeType: string): 'wav' | 'mp3' {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3';
  return 'wav';
}

/**
 * 基于真实转写文本提取检索标签（仅作 VoiceVault 索引，不做任何鬼脑决策）。
 */
export function inferTagsFromTranscript(transcript: string): VoiceClipTag[] {
  const text = (transcript || '').trim();
  if (!text) return [];
  const tags: VoiceClipTag[] = [];
  if (/(救|帮|拉我|快救|别走|救命|快来)/.test(text)) tags.push('help');
  if (/(鬼|跑|快跑|来了|身后|追|不对|吓|啊|血|别看)/.test(text)) tags.push('panic');
  if (/(这边|那边|东|西|南|北|门|楼|巷|变电|菜市|电话|公交|水塔|过来|跟我|这里)/.test(text)) {
    tags.push('direction');
  }
  if (/(过来|跟我走|没事|安全|我是|快过来|在这|集合)/.test(text)) tags.push('lure');
  if (tags.length === 0) tags.push('callout');
  return Array.from(new Set(tags));
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const norm = item.trim().toLowerCase();
    if (!norm) continue;
    if (ALLOWED_TAGS.has(norm) || /^[a-z0-9_-]{2,18}$/.test(norm)) {
      if (!out.includes(norm)) out.push(norm);
    }
  }
  return out.slice(0, 6);
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export class VoiceVault {
  private readonly maxClips: number;
  private readonly minKeepPerSpeaker: number;
  private readonly maxBase64Length: number;
  private readonly clips = new Map<string, VoiceVaultClip>();

  constructor(options: VoiceVaultOptions = {}) {
    this.maxClips = Math.max(1, options.maxClips ?? DEFAULT_MAX_CLIPS);
    this.minKeepPerSpeaker = Math.max(0, options.minKeepPerSpeaker ?? DEFAULT_MIN_KEEP_PER_SPEAKER);
    this.maxBase64Length = Math.max(1024, options.maxBase64Length ?? DEFAULT_MAX_BASE64_LENGTH);
  }

  get size(): number {
    return this.clips.size;
  }

  addClip(input: AddVoiceClipInput): VoiceVaultClip | null {
    const cleanAudio = stripDataUrlPrefix(input.base64Audio || '');
    if (!cleanAudio || cleanAudio.length > this.maxBase64Length) {
      return null;
    }
    const durationMs = Math.max(0, Math.round(input.durationMs || 0));
    if (durationMs <= 0) {
      return null;
    }
    const now = input.createdAt ?? Date.now();
    const id = input.id?.trim() || `vc_${now.toString(36)}_${(clipSeq++).toString(36)}`;
    const transcript = (input.transcript ?? '').trim();
    const providedTags = sanitizeTags(input.tags);
    const tags = providedTags.length > 0 ? providedTags : inferTagsFromTranscript(transcript);

    const clip: VoiceVaultClip = {
      id,
      ownerId: input.ownerId,
      ownerName: input.ownerName,
      base64Audio: cleanAudio,
      mimeType: (input.mimeType || 'audio/webm;codecs=opus').trim(),
      durationMs,
      transcript,
      tags,
      createdAt: now,
      lastAccessedAt: now,
      playCount: 0,
    };

    this.clips.set(id, clip);
    this.evictIfNeeded();
    return clip;
  }

  getClip(clipId: string, touch = true): VoiceVaultClip | undefined {
    const clip = this.clips.get(clipId);
    if (!clip) return undefined;
    if (touch) clip.lastAccessedAt = Date.now();
    return clip;
  }

  hasClip(clipId: string): boolean {
    return this.clips.has(clipId);
  }

  getClipsByOwner(ownerId: string): VoiceVaultClip[] {
    const out: VoiceVaultClip[] = [];
    for (const clip of this.clips.values()) {
      if (clip.ownerId === ownerId) out.push(clip);
    }
    out.sort((a, b) => b.createdAt - a.createdAt);
    return out;
  }

  updateTranscript(clipId: string, transcript: string, tags?: string[]): boolean {
    const clip = this.clips.get(clipId);
    if (!clip) return false;
    clip.transcript = transcript.trim();
    const normalized = sanitizeTags(tags);
    clip.tags = normalized.length > 0 ? normalized : inferTagsFromTranscript(clip.transcript);
    clip.lastAccessedAt = Date.now();
    return true;
  }

  markPlayed(clipId: string, nowMs = Date.now()): VoiceVaultClip | undefined {
    const clip = this.clips.get(clipId);
    if (!clip) return undefined;
    clip.playCount += 1;
    clip.lastAccessedAt = nowMs;
    return clip;
  }

  removeClip(clipId: string): boolean {
    return this.clips.delete(clipId);
  }

  clear(): void {
    this.clips.clear();
  }

  toMeta(clip: VoiceVaultClip): VoiceClipMeta {
    return {
      id: clip.id,
      ownerId: clip.ownerId,
      ownerName: clip.ownerName,
      transcript: clip.transcript,
      durationMs: clip.durationMs,
      tags: [...clip.tags],
      createdAt: clip.createdAt,
    };
  }

  getAllMeta(limit?: number): VoiceClipMeta[] {
    const list = Array.from(this.clips.values()).sort((a, b) => b.createdAt - a.createdAt);
    const sliced = typeof limit === 'number' && limit > 0 ? list.slice(0, limit) : list;
    return sliced.map((clip) => this.toMeta(clip));
  }

  /**
   * 导出给 LLM 鬼脑的纯文本摘要清单（绝对不含二进制音频）。
   */
  summarizeForBrain(maxClips = 12, nowMs = Date.now()): VoiceVaultBrainSummary[] {
    const list = Array.from(this.clips.values());
    list.sort((a, b) => {
      // 优先有转写文本的切片，其次按最近时间排序
      const aHasText = a.transcript.length > 0 ? 1 : 0;
      const bHasText = b.transcript.length > 0 ? 1 : 0;
      if (aHasText !== bHasText) return bHasText - aHasText;
      return b.createdAt - a.createdAt;
    });
    const cap = Math.max(0, maxClips);
    return list.slice(0, cap).map((clip) => ({
      id: clip.id,
      ownerId: clip.ownerId,
      ownerName: clip.ownerName,
      transcript: clip.transcript,
      durationMs: clip.durationMs,
      tags: [...clip.tags],
      createdAt: clip.createdAt,
      ageSec: Math.max(0, Math.round((nowMs - clip.createdAt) / 1000)),
    }));
  }

  private evictIfNeeded(): void {
    while (this.clips.size > this.maxClips) {
      // 统计每位说话人当前保留数量
      const ownerLatestIds = new Map<string, string[]>();
      const byOwnerSorted = new Map<string, VoiceVaultClip[]>();
      for (const clip of this.clips.values()) {
        const arr = byOwnerSorted.get(clip.ownerId) ?? [];
        arr.push(clip);
        byOwnerSorted.set(clip.ownerId, arr);
      }
      if (this.minKeepPerSpeaker > 0) {
        for (const [ownerId, arr] of byOwnerSorted.entries()) {
          arr.sort((a, b) => b.createdAt - a.createdAt);
          ownerLatestIds.set(
            ownerId,
            arr.slice(0, this.minKeepPerSpeaker).map((c) => c.id),
          );
        }
      }

      const protectedIds = new Set<string>();
      for (const ids of ownerLatestIds.values()) {
        for (const id of ids) protectedIds.add(id);
      }

      // 优先在非保护集合中按 LRU 淘汰
      let victim: VoiceVaultClip | null = null;
      for (const clip of this.clips.values()) {
        if (protectedIds.has(clip.id)) continue;
        if (!victim || clip.lastAccessedAt < victim.lastAccessedAt) {
          victim = clip;
        } else if (
          clip.lastAccessedAt === victim.lastAccessedAt &&
          clip.createdAt < victim.createdAt
        ) {
          victim = clip;
        }
      }

      // 若说话人数本身超过 maxClips，则被迫按全局 LRU 淘汰最老条目
      if (!victim) {
        for (const clip of this.clips.values()) {
          if (!victim || clip.lastAccessedAt < victim.lastAccessedAt) {
            victim = clip;
          } else if (
            clip.lastAccessedAt === victim.lastAccessedAt &&
            clip.createdAt < victim.createdAt
          ) {
            victim = clip;
          }
        }
      }

      if (!victim) break;
      this.clips.delete(victim.id);
    }
  }
}

/**
 * 调用云端 STT（whisper_stt）或多模态直听（multimodal_llm）转写真实玩家语音切片。
 */
export async function transcribeVoiceClip(
  clip: Pick<VoiceVaultClip, 'id' | 'base64Audio' | 'mimeType' | 'ownerName'>,
  llmConfig: LlmApiConfig,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 20_000,
): Promise<TranscribeVoiceClipResult> {
  const mode = llmConfig.sttMode === 'multimodal_llm' ? 'multimodal_llm' : 'whisper_stt';
  const cleanAudio = stripDataUrlPrefix(clip.base64Audio || '');
  if (!cleanAudio) {
    return { ok: false, mode, transcript: '', tags: [], error: '语音切片音频为空' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));

  try {
    if (mode === 'whisper_stt') {
      const baseUrl = normalizeEndpointBase(llmConfig.sttBaseUrl || llmConfig.baseUrl);
      const apiKey = (llmConfig.sttApiKey || llmConfig.apiKey || '').trim();
      const model = (llmConfig.sttModel || 'whisper-1').trim();
      if (!baseUrl || !apiKey) {
        return { ok: false, mode, transcript: '', tags: [], error: 'STT baseUrl 或 apiKey 缺失' };
      }

      const bytes = base64ToBytes(cleanAudio);
      const mimeType = clip.mimeType || 'audio/webm';
      const ext = audioExtFromMime(mimeType);
      const blob = new Blob(
        [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type: mimeType },
      );

      const form = new FormData();
      form.append('file', blob, `${clip.id}.${ext}`);
      form.append('model', model);
      form.append('language', 'zh');
      form.append('response_format', 'json');

      const res = await fetchImpl(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          mode,
          transcript: '',
          tags: [],
          error: `STT HTTP ${res.status}: ${errText.slice(0, 180)}`,
        };
      }

      const raw = await res.text();
      let transcript = '';
      try {
        const json = JSON.parse(raw) as { text?: string };
        transcript = typeof json.text === 'string' ? json.text.trim() : '';
      } catch {
        transcript = raw.trim();
      }
      return {
        ok: true,
        mode,
        transcript,
        tags: inferTagsFromTranscript(transcript),
      };
    }

    // multimodal_llm 直听模式
    const baseUrl = normalizeEndpointBase(llmConfig.baseUrl);
    const apiKey = (llmConfig.apiKey || '').trim();
    const model = (llmConfig.model || '').trim();
    if (!baseUrl || !apiKey || !model) {
      return { ok: false, mode, transcript: '', tags: [], error: 'LLM 配置不完整，无法直听转写' };
    }

    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 180,
        messages: [
          {
            role: 'system',
            content:
              '你是恐怖游戏语音档案转写器。请原样转写玩家中文语音并判断意图标签（仅从 lure, help, panic, direction, calm, callout 中选 1-3 个）。只输出严格 JSON：{"transcript":"...","tags":["..."]}。',
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `说话人：${clip.ownerName || '未知'}。请转写这段音频并打标。`,
              },
              {
                type: 'input_audio',
                input_audio: {
                  data: cleanAudio,
                  format: audioFormatFromMime(clip.mimeType),
                },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        mode,
        transcript: '',
        tags: [],
        error: `多模态转写 HTTP ${res.status}: ${errText.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = (data.choices?.[0]?.message?.content ?? '').trim();
    const parsed = extractJsonObject(content);
    if (parsed) {
      const transcript =
        typeof parsed.transcript === 'string'
          ? parsed.transcript.trim()
          : typeof parsed.text === 'string'
            ? parsed.text.trim()
            : '';
      const parsedTags = sanitizeTags(parsed.tags);
      return {
        ok: true,
        mode,
        transcript,
        tags: parsedTags.length > 0 ? parsedTags : inferTagsFromTranscript(transcript),
      };
    }

    return {
      ok: true,
      mode,
      transcript: content,
      tags: inferTagsFromTranscript(content),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      mode,
      transcript: '',
      tags: [],
      error: isAbort
        ? `语音转写超时 (${timeoutMs}ms)`
        : err instanceof Error
          ? err.message
          : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
