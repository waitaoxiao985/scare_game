/**
 * Standalone headless multiplayer dedicated server CLI for 《幸福里 404：百鬼夜签》.
 *
 * Usage:
 *   node scripts/mp-server.mjs \
 *     --port 4040 \
 *     --llm-base-url https://api.deepseek.com/v1 \
 *     --llm-api-key sk-... \
 *     --llm-model deepseek-chat \
 *     --stt-mode whisper_stt \
 *     --password optional
 *
 * Environment variables fallback:
 *   MP_PORT, MP_HOST, MP_PASSWORD, MP_ROOM_NAME,
 *   MP_LLM_BASE_URL, MP_LLM_API_KEY, MP_LLM_MODEL,
 *   MP_STT_MODE, MP_STT_BASE_URL, MP_STT_API_KEY, MP_STT_MODEL
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { startHostServer, stopHostServer } = require('../desktop/multiplayerServer.cjs');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq !== -1) {
      out[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = 'true';
    }
  }
  return out;
}

function printUsage() {
  console.log(
    [
      '幸福里 404：百鬼夜签 — 独立无头联机专服',
      '',
      '参数 / 环境变量：',
      '  --port <num>              监听端口 (默认 4040, env: MP_PORT)',
      '  --host <addr>             监听地址 (默认 0.0.0.0, env: MP_HOST)',
      '  --password <str>          房间密码，可选 (env: MP_PASSWORD)',
      '  --room-name <str>         房间名 (env: MP_ROOM_NAME)',
      '  --llm-base-url <url>      [必填] OpenAI 兼容 API Base URL (env: MP_LLM_BASE_URL)',
      '  --llm-api-key <key>       [必填] 云端 LLM API Key (env: MP_LLM_API_KEY)',
      '  --llm-model <model>       [必填] 模型名 (env: MP_LLM_MODEL)',
      '  --stt-mode <mode>         whisper_stt | multimodal_llm (默认 whisper_stt, env: MP_STT_MODE)',
      '  --stt-base-url <url>      可选独立 STT Base URL (env: MP_STT_BASE_URL)',
      '  --stt-api-key <key>       可选独立 STT API Key (env: MP_STT_API_KEY)',
      '  --stt-model <model>       可选独立 STT 模型 (env: MP_STT_MODEL)',
      '  --skip-startup-verify     仅用于离线联调，跳过启动时云端连通性测试（不推荐）',
    ].join('\n')
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    printUsage();
    process.exit(0);
  }

  const port = Number(args.port ?? process.env.MP_PORT ?? 4040);
  const host = args.host ?? process.env.MP_HOST ?? '0.0.0.0';
  const password = args.password ?? process.env.MP_PASSWORD ?? '';
  const roomName = args['room-name'] ?? process.env.MP_ROOM_NAME ?? '幸福里 404 夜签专服';

  const llmConfig = {
    baseUrl: args['llm-base-url'] ?? process.env.MP_LLM_BASE_URL ?? '',
    apiKey: args['llm-api-key'] ?? process.env.MP_LLM_API_KEY ?? '',
    model: args['llm-model'] ?? process.env.MP_LLM_MODEL ?? '',
    sttMode: args['stt-mode'] ?? process.env.MP_STT_MODE ?? 'whisper_stt',
    sttBaseUrl: args['stt-base-url'] ?? process.env.MP_STT_BASE_URL ?? undefined,
    sttApiKey: args['stt-api-key'] ?? process.env.MP_STT_API_KEY ?? undefined,
    sttModel: args['stt-model'] ?? process.env.MP_STT_MODEL ?? undefined,
  };

  if (!llmConfig.baseUrl || !llmConfig.apiKey || !llmConfig.model) {
    console.error('[mp-server] 错误：必须提供云端 LLM API 配置（--llm-base-url / --llm-api-key / --llm-model）。');
    printUsage();
    process.exit(1);
  }

  const status = await startHostServer({
    port,
    host,
    password: password || undefined,
    roomName,
    llmConfig,
    skipLlmVerify: args['skip-startup-verify'] === 'true',
  });

  console.log(`[mp-server] 专服已启动 | 房间号: ${status.roomCode} | 端口: ${status.port}`);
  console.log(`[mp-server] 本机 WS: ${status.wsUrl}`);
  if (Array.isArray(status.lanUrls) && status.lanUrls.length > 0) {
    console.log(`[mp-server] 局域网地址:`);
    for (const url of status.lanUrls) {
      console.log(`  - ${url}`);
    }
  }
  console.log(`[mp-server] 云端鬼脑模型: ${status.llmModel} (STT: ${status.sttMode})`);

  const shutdown = async () => {
    console.log('\n[mp-server] 正在关闭专服...');
    await stopHostServer();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[mp-server] 启动失败:', err && err.message ? err.message : err);
  process.exit(1);
});
