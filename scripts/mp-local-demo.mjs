/**
 * 本地单人预览联机大沙盘启动脚本（免填云端 Key，仅供本机逛图/双开测试）。
 *
 * 1. 在 127.0.0.1:4049 启动一个贴合 1999 幸福里民俗的本地演示 OpenAI 兼容 LLM+STT HTTP 端；
 * 2. 同进程内拉起真实权威联机服 desktop/multiplayerServer.cjs（0.0.0.0:4040），真实走完启动校验与 Tool-Calls。
 */

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { startHostServer, stopHostServer } = require('../desktop/multiplayerServer.cjs');

const MOCK_LLM_PORT = 4049;
const MP_PORT = Number(process.env.MP_PORT ?? 4040);

const DEMO_RULES = [
  {
    ruleText: '子时三刻禁在供销社门口照手电，违者林素秋循光索命',
    ruleKind: 'NO_FLASHLIGHT',
    durationSec: 26,
    penalty: '手电失灵并暴露方位给林素秋',
  },
  {
    ruleText: '公用电话亭响铃三声内可按 E 接听残音，但听完务必立即撤离',
    ruleKind: 'PHONE_TRAP',
    durationSec: 26,
    penalty: '声纹惊动附近巡逻怨灵',
  },
  {
    ruleText: '水塔煤场阴气骤聚，单人停步过久将被户籍册点名',
    ruleKind: 'NO_STILL',
    durationSec: 26,
    penalty: '怨灵移速微增并逼近当前街区',
  },
];

const DEMO_DIRECTIVES = [
  {
    directiveText: '巡弋四号楼院口公用电话亭周边，借铃声试探活人动静。',
    focusArea: 'courtyard_b4',
    buffSpeedSec: 4,
  },
  {
    directiveText: '向国营变电站与红砖路灯区缓慢合围，盯紧孤立光束。',
    focusArea: 'substation',
    buffSpeedSec: 5,
  },
  {
    directiveText: '守望供销社菜市场与水塔煤场岔口，留意封印表箱震动。',
    focusArea: 'supply_market',
    buffSpeedSec: 5,
  },
  {
    directiveText: '在 05:55 末班公交站与水塔之间游走，扰乱活人路线。',
    focusArea: 'water_tower_coal',
    buffSpeedSec: 4,
  },
];

const DEMO_PHENOMENA = [
  { zoneId: 'courtyard_b4', phenomenon: 'phone_ring', durationSec: 20 },
  { zoneId: 'supply_market', phenomenon: 'red_mist', durationSec: 16 },
  { zoneId: 'substation', phenomenon: 'phone_ring', durationSec: 20 },
  { zoneId: 'water_tower_coal', phenomenon: 'red_mist', durationSec: 16 },
];

let brainTickCount = 0;

function readRequestBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function startDemoLlmServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = (req.url ?? '').split('?')[0];

      if (url === '/v1/audio/transcriptions' && req.method === 'POST') {
        await readRequestBody(req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: '快过来变电站这边帮我抄表，安全！' }));
        return;
      }

      if (url === '/v1/chat/completions' && req.method === 'POST') {
        const raw = await readRequestBody(req);
        let parsed = {};
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = {};
        }

        const isPing = !Array.isArray(parsed.tools) || parsed.tools.length === 0;
        if (isPing) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              id: 'demo-ping',
              object: 'chat.completion',
              model: parsed.model || 'demo-ghost-brain',
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: 'OK' },
                  finish_reason: 'stop',
                },
              ],
            }),
          );
          return;
        }

        brainTickCount += 1;
        const idx = brainTickCount - 1;
        const rule = DEMO_RULES[idx % DEMO_RULES.length];
        const directive = DEMO_DIRECTIVES[idx % DEMO_DIRECTIVES.length];
        const phen = DEMO_PHENOMENA[idx % DEMO_PHENOMENA.length];
        const toolCalls = [
          {
            id: `tc-rule-${brainTickCount}`,
            type: 'function',
            function: {
              name: 'enact_supernatural_rule',
              arguments: JSON.stringify(rule),
            },
          },
          {
            id: `tc-cmd-${brainTickCount}`,
            type: 'function',
            function: {
              name: 'command_ghost_squad',
              arguments: JSON.stringify(directive),
            },
          },
          {
            id: `tc-phen-${brainTickCount}`,
            type: 'function',
            function: {
              name: 'trigger_zone_phenomenon',
              arguments: JSON.stringify(phen),
            },
          },
        ];

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: `demo-brain-${brainTickCount}`,
            object: 'chat.completion',
            model: parsed.model || 'demo-ghost-brain',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: toolCalls,
                },
                finish_reason: 'tool_calls',
              },
            ],
          }),
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });

    server.once('error', reject);
    server.listen(MOCK_LLM_PORT, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  const mockServer = await startDemoLlmServer();
  const status = await startHostServer({
    port: MP_PORT,
    host: '0.0.0.0',
    roomName: '幸福里 404 · 本地单人沙盘预览',
    llmConfig: {
      baseUrl: `http://127.0.0.1:${MOCK_LLM_PORT}/v1`,
      apiKey: 'local-demo-key',
      model: 'demo-ghost-brain',
      sttMode: 'whisper_stt',
    },
  });

  console.log(`[mp-local-demo] 演示 LLM 端: http://127.0.0.1:${MOCK_LLM_PORT}/v1`);
  console.log(`[mp-local-demo] 权威联机服: ${status.wsUrl} (房间号: ${status.roomCode})`);
  console.log(`[mp-local-demo] 直进大沙盘: http://localhost:3000/?mp=1&ws=ws://127.0.0.1:${MP_PORT}&autojoin=1&autostart=1`);

  const shutdown = async () => {
    await stopHostServer();
    mockServer.close();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[mp-local-demo] 启动失败:', err);
  process.exit(1);
});
