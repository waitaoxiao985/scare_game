/**
 * 固定步长累加器（Fixed-Step Accumulator）
 * ------------------------------------------------------------------
 * 游戏逻辑不再用 `setInterval(…, 200)` 这种"墙上时钟"驱动，而是由渲染帧的
 * 真实 delta 累积出固定 1/20s 的步长：
 *
 *   - 与渲染帧率解耦：60fps / 30fps / 软渲染 12fps 下逻辑速度一致；
 *   - 掉帧后最多追赶 MAX_STEPS 步，多出的时间直接丢弃，避免"死亡螺旋"
 *     （即：追一步 -> 更卡 -> 欠更多）；
 *   - dt 恒定，引擎纯函数（advanceAcuteStress / drainBattery /
 *     stepRuleTaboo / advanceCardiacOverload）的行为完全可复现，
 *     也让未来的录像/回放与统一时钟成为可能。
 */

/** 逻辑步长：1/20 秒（沿用旧 200ms 心跳的步长，行为等价） */
export const FIXED_STEP_SEC = 1 / 20;

/** 单帧最多追赶的步数：0.25s 的欠账，超过就丢弃 */
export const MAX_FIXED_STEPS_PER_FRAME = 5;

export interface FixedStepOptions {
  stepSec?: number;
  maxStepsPerFrame?: number;
}

export interface FixedStepAccumulator {
  /**
   * 传入本帧真实 delta（秒），同步调用 step 0..maxSteps 次。
   * @returns 本帧实际执行的步数
   */
  advance(frameDtSec: number, step: (dtSec: number) => void): number;
  /** 清空累加器与统计（暂停 / 切楼层 / 卸载时调用） */
  reset(): void;
  /** 尚未消化的时间（秒），< stepSec */
  readonly pendingSec: number;
  /** 因超出追赶上限而被丢弃的累计时间（秒），用于诊断 */
  readonly droppedSec: number;
  /** 累计执行的逻辑步数 */
  readonly steps: number;
}

/** 浮点容差：1/30 与 1/20 这类步长在二进制下无法精确表示，
 *  累加 60 帧后会差出 1e-16 量级，导致边界帧少走一步。 */
const STEP_EPSILON = 1e-9;

export function createFixedStepAccumulator(
  options: FixedStepOptions = {}
): FixedStepAccumulator {
  const stepSec = options.stepSec ?? FIXED_STEP_SEC;
  const maxStepsPerFrame = Math.max(1, options.maxStepsPerFrame ?? MAX_FIXED_STEPS_PER_FRAME);

  let pending = 0;
  let dropped = 0;
  let totalSteps = 0;

  return {
    advance(frameDtSec, step) {
      // 负值 / NaN / Infinity 一律当作 0，避免一次异常 delta 把逻辑跑飞
      if (!Number.isFinite(frameDtSec) || frameDtSec <= 0) {
        return 0;
      }
      pending += frameDtSec;

      let executed = 0;
      while (pending + STEP_EPSILON >= stepSec && executed < maxStepsPerFrame) {
        step(stepSec);
        pending -= stepSec;
        executed += 1;
      }
      // 容差可能让 pending 变成极小的负数，夹回 0
      if (pending < 0) pending = 0;

      // 追赶上限已满但还有欠账：丢弃剩余部分，防止死亡螺旋
      if (pending + STEP_EPSILON >= stepSec) {
        dropped += pending;
        pending = 0;
      }

      totalSteps += executed;
      return executed;
    },

    reset() {
      pending = 0;
      dropped = 0;
      totalSteps = 0;
    },

    get pendingSec() {
      return pending;
    },
    get droppedSec() {
      return dropped;
    },
    get steps() {
      return totalSteps;
    },
  };
}
