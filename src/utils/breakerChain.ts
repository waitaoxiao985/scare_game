/**
 * @module breakerChain
 * 4F v5.0「先副后主」双总闸链的纯规则判定（零 React / 零 Three.js，可直接 `npm test -- breakerChain.test.ts`）。
 *
 * 规则：
 * - 链条按 blueprint 顺序给出（副闸 → 主闸），主闸通过 `requiresBreakerId` 指向副闸。
 * - 先拉副闸、再拉主闸 → 链条完成，楼梯间门禁解除（`chainComplete`）。
 * - 先拉主闸（副闸未拉）→ 该闸不合闸（`out_of_order`），并触发整层断电惩罚（`blackoutPenalty`）。
 *   断电惩罚按现有断电规则处理，**不新增死法**。
 */

export type BreakerRole = 'sub' | 'main';

export interface BreakerChainLink {
  id: string;
  label: string;
  role: BreakerRole;
  /** 必须先拉合的闸 id（null = 无前置） */
  requiresBreakerId: string | null;
}

export type BreakerPullOutcome = 'pulled' | 'already_pulled' | 'out_of_order' | 'unknown_breaker';

export interface BreakerPullResult {
  outcome: BreakerPullOutcome;
  /** 本次拉闸后的已拉合列表（out_of_order / unknown_breaker 时保持不变） */
  pulledIds: readonly string[];
  /** 整条链是否已全部拉合（仅在全部拉合后解除楼梯间门禁） */
  chainComplete: boolean;
  /** 先拉了带前置条件的闸 → 整层断电惩罚 */
  blackoutPenalty: boolean;
  missingBreakerId: string | null;
  missingBreakerLabel: string | null;
}

export function isBreakerChainComplete(
  chain: readonly BreakerChainLink[],
  pulledIds: readonly string[]
): boolean {
  if (chain.length === 0) return false;
  const pulled = new Set(pulledIds);
  return chain.every((link) => pulled.has(link.id));
}

/** 下一把该拉的闸（按链条顺序，跳过已拉合的）；全部拉完返回 null。 */
export function nextBreakerInChain(
  chain: readonly BreakerChainLink[],
  pulledIds: readonly string[]
): BreakerChainLink | null {
  const pulled = new Set(pulledIds);
  for (const link of chain) {
    if (!pulled.has(link.id)) return link;
  }
  return null;
}

export function evaluateBreakerPull(
  chain: readonly BreakerChainLink[],
  pulledIds: readonly string[],
  targetId: string
): BreakerPullResult {
  const pulled = new Set(pulledIds);
  const target = chain.find((link) => link.id === targetId) ?? null;
  const unchanged = {
    pulledIds: [...pulledIds],
    chainComplete: isBreakerChainComplete(chain, pulledIds),
    blackoutPenalty: false,
    missingBreakerId: null,
    missingBreakerLabel: null,
  };

  if (!target) {
    return { outcome: 'unknown_breaker', ...unchanged };
  }
  if (pulled.has(target.id)) {
    return { outcome: 'already_pulled', ...unchanged };
  }

  if (target.requiresBreakerId && !pulled.has(target.requiresBreakerId)) {
    const missing = chain.find((link) => link.id === target.requiresBreakerId) ?? null;
    return {
      outcome: 'out_of_order',
      pulledIds: [...pulledIds],
      chainComplete: false,
      blackoutPenalty: true,
      missingBreakerId: target.requiresBreakerId,
      missingBreakerLabel: missing?.label ?? null,
    };
  }

  const next = [...pulledIds, target.id];
  return {
    outcome: 'pulled',
    pulledIds: next,
    chainComplete: isBreakerChainComplete(chain, next),
    blackoutPenalty: false,
    missingBreakerId: null,
    missingBreakerLabel: null,
  };
}
