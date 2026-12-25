import {
  computeMapSizeForRings,
  computeRingCountForPlayers,
} from './districtMap.ts';

export interface ThreatScaling {
  playerCount: number;
  aiGhostCount: number;
  ghostMoveSpeed: number;
  ghostDetectRadius: number;
  sealTargetCount: number;
  sealDurationSec: number;
  llmIntervalSec: number;
  threatTier: number;
  ringCount: number;
  mapSize: number;
  mapHalfSize: number;
  phenomenonCooldownSec: number;
  mistIntensity: number;
}

/**
 * 不限人数动态怨气缩放模型：
 * - aiGhostCount = 1 + Math.floor(Math.max(0, n - 1) / 6)
 * - 人数越多，封印节点需求越多、AI 林素秋感知与移速略增、LLM 决策更紧凑（设安全下限）
 * - 超自然天象阶位 threatTier 从 1 起随人数自然爬升（1..5+）
 */
export function computeThreatScaling(playerCount: number): ThreatScaling {
  const n = Math.max(1, Math.floor(playerCount));
  const extra = Math.max(0, n - 1);

  const aiGhostCount = 1 + Math.floor(extra / 6);
  const ringCount = computeRingCountForPlayers(n);
  const mapSize = computeMapSizeForRings(ringCount);
  const mapHalfSize = mapSize / 2;

  // 鬼移速：基础 4.05 m/s，随人数缓升，封顶 5.35 m/s 保证活人有走位空间
  const ghostMoveSpeed = Math.min(5.35, Number((4.05 + Math.log2(n) * 0.22).toFixed(2)));

  // 感知半径：基础 13m，随人数扩张，封顶 24m
  const ghostDetectRadius = Math.min(24, Number((13 + Math.sqrt(extra) * 1.35).toFixed(2)));

  // 封印目标数：1 人 3 个，2-4 人 4 个，5-8 人 5 个，往后按规模增至 12+
  const sealTargetCount =
    n <= 1
      ? 3
      : n <= 4
        ? 4
        : n <= 8
          ? 5
          : Math.min(18, 5 + Math.floor((n - 8) / 5) + 1);

  // 单个节点基础封印秒数（人数多则略微拉长鼓励分工，但封顶 11s）
  const sealDurationSec = Math.min(11, Number((6.2 + Math.log2(n) * 0.65).toFixed(2)));

  // LLM 鬼脑总指挥决策间隔（秒）：人数越多越紧凑，设下限 6.0s 防止 API 过载
  const llmIntervalSec = Math.max(6.0, Number((18.0 - Math.log2(n) * 2.1).toFixed(2)));

  // 天象阶位 1..5+（20 人以上 4，36 人以上 5，60+ 人可继续上探）
  let threatTier = 1;
  if (n >= 5) threatTier = 2;
  if (n >= 9) threatTier = 3;
  if (n >= 21) threatTier = 4;
  if (n >= 37) threatTier = 5;
  if (n >= 61) threatTier = 5 + Math.floor((n - 61) / 24) + 1;

  const phenomenonCooldownSec = Math.max(12, Math.round(32 - Math.min(16, threatTier * 3)));
  const mistIntensity = Math.min(1.0, Number((0.28 + threatTier * 0.12).toFixed(2)));

  return {
    playerCount: n,
    aiGhostCount,
    ghostMoveSpeed,
    ghostDetectRadius,
    sealTargetCount,
    sealDurationSec,
    llmIntervalSec,
    threatTier,
    ringCount,
    mapSize,
    mapHalfSize,
    phenomenonCooldownSec,
    mistIntensity,
  };
}
