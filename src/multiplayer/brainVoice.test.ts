import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { LlmApiConfig, MpBrainContext } from './protocol.ts';
import {
  buildGhostBrainSystemPrompt,
  extractActionsFromChatMessage,
  LlmGhostBrainDirector,
  normalizeBaseUrl,
  verifyLlmApiConfig,
} from './llmGhostBrain.ts';
import {
  base64ToBytes,
  bytesToBase64,
  computeSpatialFilterParams,
  computeSpatialGain,
  computeSpatialPan,
  createInitialVadState,
  encodePcmToWavBytes,
  pickSupportedAudioMimeType,
  SPATIAL_VOICE_MAX_DIST,
  stepVadState,
  VAD_MAX_CLIP_MS,
  VAD_MIN_CLIP_MS,
} from './spatialVoiceClient.ts';
import { transcribeVoiceClip, VoiceVault } from './voiceVault.ts';

function makeConfig(overrides: Partial<LlmApiConfig> = {}): LlmApiConfig {
  return {
    baseUrl: 'https://api.example.com/v1/',
    apiKey: 'sk-test-secret-123',
    model: 'deepseek-chat',
    sttMode: 'whisper_stt',
    ...overrides,
  };
}

function makeContext(overrides: Partial<MpBrainContext> = {}): MpBrainContext {
  return {
    roomCode: 'XFL-404',
    phase: 'playing',
    elapsedSec: 65,
    playerCount: 12,
    threatTier: 3,
    humanAliveCount: 9,
    ghostCount: 3,
    aiGhostCount: 2,
    sealsCompleted: 2,
    sealTarget: 5,
    mapSize: 112,
    activeRule: null,
    zones: [
      { id: 'courtyard_4', name: '4号楼院落', ring: 1, centerX: 0, centerZ: 0 },
      { id: 'substation', name: '国营变电站', ring: 1, centerX: -24, centerZ: -18 },
    ],
    humans: [
      {
        id: 'p1',
        name: '陈默',
        classId: 'electrician',
        x: -22,
        z: -16,
        zoneId: 'substation',
        flashlightOn: true,
        speaking: false,
        sealsCompleted: 1,
      },
      {
        id: 'p2',
        name: '齐师傅',
        classId: 'yinyang_eye',
        x: 6,
        z: 4,
        zoneId: 'courtyard_4',
        flashlightOn: true,
        speaking: true,
        sealsCompleted: 0,
      },
    ],
    ghosts: [
      { id: 'ai_1', name: '林素秋', classId: 'ai_lin_suqiu', x: 10, z: -8, state: 'chase' },
    ],
    sealNodes: [
      {
        id: 'seal-sub',
        zoneId: 'substation',
        label: '变电站电表',
        progress: 0.72,
        sealed: false,
        sealingByCount: 1,
      },
    ],
    phoneBooths: [{ id: 'booth-1', x: 12, z: 12, zoneId: 'courtyard_4', ringing: false }],
    voiceClips: [
      {
        id: 'vc_demo_1',
        ownerId: 'p2',
        ownerName: '齐师傅',
        transcript: '快来变电站这边帮我一把',
        durationMs: 2400,
        tags: ['help', 'direction'],
        createdAt: Date.now() - 5000,
        ageSec: 5,
      },
    ],
    recentEvents: ['变电站电表进度已达 72%'],
    ...overrides,
  };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('normalizeBaseUrl trims trailing slashes and endpoint suffixes', () => {
  assert.equal(normalizeBaseUrl('https://api.deepseek.com/v1///'), 'https://api.deepseek.com/v1');
  assert.equal(
    normalizeBaseUrl('https://relay.example.com/v1/chat/completions'),
    'https://relay.example.com/v1',
  );
  assert.equal(normalizeBaseUrl('   '), '');
});

test('verifyLlmApiConfig rejects empty apiKey without calling fetch', async () => {
  let called = false;
  const result = await verifyLlmApiConfig(
    { baseUrl: 'https://api.example.com/v1', apiKey: '   ', model: 'gpt-4o-mini' },
    async () => {
      called = true;
      return makeJsonResponse({});
    },
  );
  assert.equal(result.ok, false);
  assert.equal(called, false);
  assert.match(result.error ?? '', /API Key/i);
});

test('verifyLlmApiConfig surfaces HTTP 401 auth failure', async () => {
  const result = await verifyLlmApiConfig(makeConfig(), async () =>
    makeJsonResponse({ error: { message: 'Invalid API key provided' } }, 401),
  );
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /401/);
  assert.match(result.error ?? '', /Invalid API key/);
});

test('verifyLlmApiConfig performs real chat/completions ping and returns latency & model', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const result = await verifyLlmApiConfig(makeConfig(), async (url, init) => {
    seenUrl = String(url);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return makeJsonResponse({ model: 'deepseek-chat-0324', choices: [{ message: { content: 'pong' } }] });
  });
  assert.equal(result.ok, true);
  assert.equal(seenUrl, 'https://api.example.com/v1/chat/completions');
  assert.equal(seenBody.max_tokens, 16);
  assert.equal(result.model, 'deepseek-chat-0324');
  assert.ok(result.latencyMs >= 0);
});

test('VoiceVault enforces LRU eviction while preserving each speaker latest clip', () => {
  const vault = new VoiceVault({ maxClips: 3, minKeepPerSpeaker: 1 });
  const c1 = vault.addClip({
    id: 'c1',
    ownerId: 'u1',
    ownerName: '陈默',
    base64Audio: 'AAAA',
    mimeType: 'audio/webm',
    durationMs: 2000,
    transcript: '旧切片',
    createdAt: 1000,
  });
  const c2 = vault.addClip({
    id: 'c2',
    ownerId: 'u2',
    ownerName: '老周',
    base64Audio: 'BBBB',
    mimeType: 'audio/webm',
    durationMs: 2100,
    transcript: '快来救我',
    createdAt: 2000,
  });
  const c3 = vault.addClip({
    id: 'c3',
    ownerId: 'u1',
    ownerName: '陈默',
    base64Audio: 'CCCC',
    mimeType: 'audio/webm',
    durationMs: 2500,
    transcript: '我在变电站',
    createdAt: 3000,
  });
  assert.ok(c1 && c2 && c3);
  assert.equal(vault.size, 3);

  // 新增第 4 条（u3），应淘汰 u1 的旧切片 c1，保留 u2 唯一的 c2 与 u1 最新的 c3
  vault.addClip({
    id: 'c4',
    ownerId: 'u3',
    ownerName: '小蒋',
    base64Audio: 'DDDD',
    mimeType: 'audio/webm',
    durationMs: 1800,
    transcript: '身后有鬼快跑',
    createdAt: 4000,
  });
  assert.equal(vault.size, 3);
  assert.equal(vault.hasClip('c1'), false);
  assert.equal(vault.hasClip('c2'), true);
  assert.equal(vault.hasClip('c3'), true);
  assert.equal(vault.hasClip('c4'), true);

  const summary = vault.summarizeForBrain(2, 10_000);
  assert.equal(summary.length, 2);
  assert.equal('base64Audio' in summary[0], false);
  assert.equal(summary[0].id, 'c4');
  assert.equal(summary[0].ageSec, 6);
  assert.ok(summary[0].tags.includes('panic'));
});

test('transcribeVoiceClip supports whisper_stt FormData upload', async () => {
  let seenUrl = '';
  let seenAuth = '';
  let isFormData = false;
  let seenModel = '';

  const wavBytes = encodePcmToWavBytes(new Float32Array(800), 16000);
  const res = await transcribeVoiceClip(
    {
      id: 'vc1',
      ownerName: '陈默',
      base64Audio: bytesToBase64(wavBytes),
      mimeType: 'audio/wav',
    },
    makeConfig({
      sttMode: 'whisper_stt',
      sttBaseUrl: 'https://stt.example.com/v1/',
      sttApiKey: 'sk-stt-999',
      sttModel: 'FunAudioLLM/SenseVoiceSmall',
    }),
    async (url, init) => {
      seenUrl = String(url);
      const headers = new Headers(init?.headers);
      seenAuth = headers.get('Authorization') ?? '';
      isFormData = init?.body instanceof FormData;
      if (isFormData) {
        seenModel = String((init?.body as FormData).get('model') ?? '');
      }
      return makeJsonResponse({ text: '快救我，我在4号楼门口' });
    },
  );

  assert.equal(res.ok, true);
  assert.equal(res.mode, 'whisper_stt');
  assert.equal(seenUrl, 'https://stt.example.com/v1/audio/transcriptions');
  assert.equal(seenAuth, 'Bearer sk-stt-999');
  assert.equal(isFormData, true);
  assert.equal(seenModel, 'FunAudioLLM/SenseVoiceSmall');
  assert.equal(res.transcript, '快救我，我在4号楼门口');
  assert.ok(res.tags.includes('help'));
  assert.ok(res.tags.includes('direction'));
});

test('transcribeVoiceClip supports multimodal_llm input_audio mode', async () => {
  let seenInputAudioFormat = '';
  const res = await transcribeVoiceClip(
    {
      id: 'vc2',
      ownerName: '齐师傅',
      base64Audio: 'UklGRgAA',
      mimeType: 'audio/wav',
    },
    makeConfig({ sttMode: 'multimodal_llm', model: 'gemini-2.5-flash' }),
    async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const content = body.messages?.[1]?.content ?? [];
      const audioPart = content.find((c: { type?: string }) => c.type === 'input_audio');
      seenInputAudioFormat = audioPart?.input_audio?.format ?? '';
      return makeJsonResponse({
        choices: [
          {
            message: {
              content: '{"transcript":"过来这边很安全","tags":["lure","direction"]}',
            },
          },
        ],
      });
    },
  );

  assert.equal(res.ok, true);
  assert.equal(res.mode, 'multimodal_llm');
  assert.equal(seenInputAudioFormat, 'wav');
  assert.equal(res.transcript, '过来这边很安全');
  assert.deepEqual(res.tags, ['lure', 'direction']);
});

test('LlmGhostBrainDirector parses all 5 OpenAI tool_calls accurately', async () => {
  const director = new LlmGhostBrainDirector(makeConfig());
  const prompt = buildGhostBrainSystemPrompt(makeContext());
  assert.match(prompt, /楼是认纸的/);
  assert.match(prompt, /3 阶/);

  const res = await director.requestTick(makeContext(), async () =>
    makeJsonResponse({
      model: 'deepseek-chat',
      choices: [
        {
          message: {
            tool_calls: [
              {
                function: {
                  name: 'mimic_voice_clip',
                  arguments: JSON.stringify({
                    clipId: 'vc_demo_1',
                    sourceActorId: 'ai_1',
                    targetPlayerId: 'p1',
                    reason: '冒充队友诱出变电站',
                  }),
                },
              },
              {
                function: {
                  name: 'command_ghost_squad',
                  arguments: JSON.stringify({
                    directiveText: '合围变电站电表，勿留活口',
                    focusArea: 'substation',
                    buffSpeedSec: 8,
                    targetPlayerIds: ['p1'],
                  }),
                },
              },
              {
                function: {
                  name: 'enact_supernatural_rule',
                  arguments: JSON.stringify({
                    ruleText: '子夜停电，掌灯直行者记名抵债',
                    ruleKind: 'no_flashlight',
                    durationSec: 25,
                    penalty: 'reveal',
                  }),
                },
              },
              {
                function: {
                  name: 'trigger_zone_phenomenon',
                  arguments: JSON.stringify({
                    zoneId: 'substation',
                    phenomenon: 'red_mist',
                    durationSec: 18,
                  }),
                },
              },
              {
                function: {
                  name: 'whisper_deception',
                  arguments: JSON.stringify({
                    targetPlayerId: 'p1',
                    spoofSenderName: '齐师傅',
                    message: '我在电话亭这边，快过来',
                  }),
                },
              },
            ],
          },
        },
      ],
    }),
  );

  assert.equal(res.ok, true);
  assert.equal(res.actions.length, 5);
  assert.deepEqual(
    res.actions.map((a) => a.type),
    [
      'mimic_voice_clip',
      'command_ghost_squad',
      'enact_supernatural_rule',
      'trigger_zone_phenomenon',
      'whisper_deception',
    ],
  );
  assert.equal(director.getStatus().successCount, 1);
});

test('extractActionsFromChatMessage supports JSON fallback content', () => {
  const actions = extractActionsFromChatMessage({
    content:
      '```json\n{"actions":[{"name":"trigger_zone_phenomenon","arguments":{"zoneId":"courtyard_4","phenomenon":"blackout","durationSec":15}}]}\n```',
  });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'trigger_zone_phenomenon');
  if (actions[0].type === 'trigger_zone_phenomenon') {
    assert.equal(actions[0].phenomenon, 'blackout');
    assert.equal(actions[0].durationSec, 15);
  }
});

test('LlmGhostBrainDirector enforces concurrency lock, retries once, and never fabricates fake rules', async () => {
  const director = new LlmGhostBrainDirector(makeConfig(), { maxRetries: 1, timeoutMs: 2000 });

  let resolveFirst!: (res: Response) => void;
  let firstCalls = 0;
  const firstPromise = director.requestTick(makeContext(), () => {
    firstCalls += 1;
    if (firstCalls === 1) {
      return new Promise<Response>((resolve) => {
        resolveFirst = resolve;
      });
    }
    return Promise.resolve(makeJsonResponse({ error: { message: 'still down' } }, 503));
  });

  const concurrent = await director.requestTick(makeContext(), async () => makeJsonResponse({}));
  assert.equal(concurrent.ok, false);
  assert.equal(concurrent.skipped, true);
  assert.equal(concurrent.reason, 'in_flight');

  resolveFirst(makeJsonResponse({ error: { message: 'upstream down' } }, 503));
  // 第一次失败后会触发一次重试，这里用独立 mock 检查重试行为
  const failed = await firstPromise;
  assert.equal(failed.ok, false);
  assert.equal(failed.actions.length, 0);

  let callCount = 0;
  const recovered = await director.requestTick(makeContext(), async () => {
    callCount += 1;
    if (callCount === 1) return makeJsonResponse({ error: 'temp glitch' }, 502);
    return makeJsonResponse({
      choices: [
        {
          message: {
            content:
              '{"actions":[{"name":"enact_supernatural_rule","arguments":{"ruleText":"闻铃声者停步","ruleKind":"stop","durationSec":20,"penalty":"slow"}}]}',
          },
        },
      ],
    });
  });
  assert.equal(callCount, 2);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 2);

  // 持久失败或空动作时绝不降级生成假规则
  const noFallback = await director.requestTick(makeContext(), async () =>
    makeJsonResponse({ choices: [{ message: { content: '我不知道' } }] }),
  );
  assert.equal(noFallback.ok, false);
  assert.equal(noFallback.actions.length, 0);
  assert.ok(director.getStatus().lastError);
});

test('spatialVoiceClient pure VAD, gain, pan, filter, and WAV encoding helpers', () => {
  // 1) 短促噪声 (<1.5s) 必须丢弃
  let vad = createInitialVadState();
  vad = stepVadState(vad, 0.2, 400).next;
  vad = stepVadState(vad, 0.2, 500).next;
  const shortEnd = stepVadState(vad, 0.005, 700);
  assert.equal(shortEnd.action, 'discard');

  // 2) 正常语音 (2.2s) 尾音静音后结算
  vad = createInitialVadState();
  vad = stepVadState(vad, 0.18, 1200).next;
  vad = stepVadState(vad, 0.15, 1000).next;
  const validEnd = stepVadState(vad, 0.002, 700);
  assert.equal(validEnd.action, 'finalize');
  assert.ok(validEnd.finalDurationMs >= VAD_MIN_CLIP_MS);
  assert.ok(validEnd.finalDurationMs <= VAD_MAX_CLIP_MS);

  // 3) 持续超过 4.5s 自动截断上传
  vad = createInitialVadState();
  vad = stepVadState(vad, 0.22, 3000).next;
  const maxEnd = stepVadState(vad, 0.2, 1600);
  assert.equal(maxEnd.action, 'finalize');
  assert.equal(maxEnd.finalDurationMs, VAD_MAX_CLIP_MS);

  // 4) 距离衰减与隔墙遮挡
  const nearOpen = computeSpatialGain(2, 0, SPATIAL_VOICE_MAX_DIST, false, 1);
  const nearOccluded = computeSpatialGain(2, 0, SPATIAL_VOICE_MAX_DIST, true, 1);
  const farOut = computeSpatialGain(SPATIAL_VOICE_MAX_DIST + 1, 0, SPATIAL_VOICE_MAX_DIST, false, 1);
  assert.ok(nearOpen > nearOccluded);
  assert.ok(nearOccluded > 0);
  assert.equal(farOut, 0);

  // 5) 立体声声像
  assert.equal(computeSpatialPan(0, 5), 0);
  assert.ok(computeSpatialPan(-10, 0) < -0.5);
  assert.ok(computeSpatialPan(10, 0) > 0.5);

  // 6) 滤波参数（隔墙低通 / 盗声磁带带通回声）
  assert.equal(computeSpatialFilterParams(false, false).type, 'allpass');
  assert.equal(computeSpatialFilterParams(true, false).type, 'lowpass');
  const mimicFilter = computeSpatialFilterParams(false, true);
  assert.equal(mimicFilter.type, 'bandpass');
  assert.ok(mimicFilter.echoDelaySec > 0);

  // 7) MIME 优先选择与 WAV 往返编码
  assert.equal(
    pickSupportedAudioMimeType((m) => m === 'audio/webm;codecs=opus'),
    'audio/webm;codecs=opus',
  );
  assert.equal(pickSupportedAudioMimeType(() => false), 'audio/wav');

  const pcm = new Float32Array([0, 0.25, -0.25, 0.5]);
  const wav = encodePcmToWavBytes(pcm, 16000);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  const roundTrip = base64ToBytes(bytesToBase64(wav));
  assert.equal(roundTrip.length, wav.length);
});

test('spatialVoiceClient source strictly forbids oscillator synthesis', () => {
  const filePath = fileURLToPath(new URL('./spatialVoiceClient.ts', import.meta.url));
  const source = readFileSync(filePath, 'utf8');
  const forbidden = ['create', 'Oscillator'].join('');
  assert.equal(source.includes(forbidden), false);
});
