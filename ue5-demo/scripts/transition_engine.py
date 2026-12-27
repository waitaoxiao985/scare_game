#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《幸福里 404》UE 5.9 · 关卡过渡进度引擎（纯逻辑，零 UE 依赖，可独立单测）
------------------------------------------------------------------------------
规则（与 three.js SceneWarmupOverlay 的「真实进度 + 蠕动下限」语义对齐）：
  - display 向 target 平滑趋近，速率与差值成正比（差得越远走得越快）。
  - target 由两段取小：
        time_pct  = elapsed / min_duration            （最短停留时长的线性时间轴）
        load_pct  = 包加载完成 ? 100 : 90             （包未就绪时条最多到 90%）
  - 静默蠕动：target 长时间不变且 display < 95 时，以极慢速度向上爬，
    保证进度条「看起来是活的」，但永远不超过 target + creep_ahead。
  - 完成（display >= 100 且包就绪且时间轴走完）才允许切入目标关卡。
用法：
    e = TransitionEngine(min_duration=1.2)
    e.step(dt, loaded) -> dict(pct, seg, done)
"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class TransitionEngine:
    min_duration: float = 1.2
    load_cap: float = 90.0
    creep_ahead: float = 10.0
    creep_speed: float = 1.15      # pct / s, same as three.js 1.15 * dt
    creep_after: float = 0.22      # s of target silence before creeping
    display: float = 0.0
    elapsed: float = 0.0
    loaded: bool = False
    _target: float = 0.0
    _last_target_change: float = 0.0
    _field_kwargs: dict = field(default_factory=dict, repr=False)

    def reset(self, min_duration: float | None = None) -> None:
        if min_duration is not None:
            self.min_duration = max(0.0, float(min_duration))
        self.display = 0.0
        self.elapsed = 0.0
        self.loaded = False
        self._target = 0.0
        self._last_target_change = 0.0

    def _compute_target(self) -> float:
        time_pct = 100.0 if self.min_duration <= 0 else min(100.0, 100.0 * self.elapsed / self.min_duration)
        load_pct = 100.0 if self.loaded else self.load_cap
        return min(time_pct, load_pct)

    def step(self, dt: float, loaded: bool) -> dict:
        dt = min(0.1, max(0.0, float(dt)))
        self.elapsed += dt
        self.loaded = bool(loaded)
        target = self._compute_target()
        if target != self._target:
            self._target = target
            self._last_target_change = self.elapsed

        cur = self.display
        if cur < target:
            diff = target - cur
            speed = max(52.0, diff * 16.0) if target >= 99 else max(20.0, diff * 7.5)
            cur = min(target, cur + speed * dt)

        silent = self.elapsed - self._last_target_change
        if cur < 95.0 and silent > self.creep_after:
            cur = min(min(95.0, target + self.creep_ahead), cur + self.creep_speed * dt)

        self.display = max(0.0, min(100.0, cur))
        done = self.loaded and self.elapsed >= self.min_duration and self.display >= 99.5
        return {"pct": round(self.display), "seg": round(self.display / 100.0 * 24), "done": done}


if __name__ == "__main__":
    # Smoke: never finishes before min_duration even if already loaded.
    e = TransitionEngine(min_duration=1.2)
    t = 0.0
    out = None
    while t < 5.0:
        out = e.step(1 / 60, True)
        t += 1 / 60
        if out["done"]:
            break
    print(f"loaded-immediately: done at {t:.2f}s pct={out['pct']} seg={out['seg']}")
    assert t >= 1.2, "finished before min_duration"
    e2 = TransitionEngine(min_duration=1.2)
    t = 0.0
    while t < 5.0:
        out = e2.step(1 / 60, False)
        t += 1 / 60
        assert out["pct"] <= 95
        if out["done"]:
            raise SystemExit("finished while package not loaded")
    print(f"never-loaded: stays at {out['pct']}% (cap respected)")
    print("transition_engine OK")
