/**
 * @module HudHeartbeatMeter
 * Minimalist high-stress heartbeat indicator.
 * Invisible during calm/uneasy exploration (audio + vignette convey baseline dread);
 * fades in only when BPM >= 130 or critical overload / direct ghost gaze occurs.
 */

import React from 'react';
import { HeartPulse } from 'lucide-react';
import { useGameSelector } from '../../hooks/useGameStore';
import {
  selectBpm,
  selectGazeWarning,
  selectHeartbeatLevel,
  selectIsCriticalOverload,
} from '../../utils/gameStore';

const HIGH_STRESS_BPM = 130;

export const HudHeartbeatMeter = React.memo(function HudHeartbeatMeter() {
  const bpm = useGameSelector(selectBpm);
  const level = useGameSelector(selectHeartbeatLevel);
  const critical = useGameSelector(selectIsCriticalOverload);
  const gazeWarning = useGameSelector(selectGazeWarning);

  const visible = bpm >= HIGH_STRESS_BPM || critical || gazeWarning;

  return (
    <div
      data-testid="hud-heartbeat-meter"
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={!visible}
      className={`pointer-events-none flex items-center gap-1.5 transition-opacity duration-500 ${
        visible ? 'opacity-95' : 'opacity-0'
      }`}
    >
      <HeartPulse
        className={`h-4 w-4 shrink-0 drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] ${
          critical || level === 'panic'
            ? 'animate-pulse text-[#ff4438]'
            : 'text-[#e28c4b]'
        }`}
        aria-hidden="true"
      />
      <strong
        data-testid="hud-bpm-value"
        className={`font-mono-meter text-xs font-semibold tabular-nums tracking-[0.08em] [text-shadow:0_1px_5px_rgba(0,0,0,0.98)] ${
          critical || level === 'panic' ? 'text-[#ff6a60]' : 'text-[#e8b878]'
        }`}
      >
        {bpm}
      </strong>
    </div>
  );
});
