/**
 * @module HudDarknessStatus
 * Minimalist darkness hallucination whisper.
 * Never clutters the screen with a darkness countdown timer; only whispers the
 * active hallucination label faintly when sensory distortion triggers.
 */

import React from 'react';
import type { HallucinationEffect } from '../../utils/hallucinationEngine';

export interface HudDarknessStatusProps {
  inDarkness: boolean;
  hallucination: HallucinationEffect | null;
}

export const HudDarknessStatus = React.memo(function HudDarknessStatus({
  hallucination,
}: HudDarknessStatusProps) {
  if (!hallucination) return null;

  return (
    <div
      data-testid="hud-darkness-status"
      className="font-mono-meter pointer-events-none text-[11px] tracking-[0.2em] text-[#c99df2]/80 [text-shadow:0_1px_5px_rgba(0,0,0,0.98)]"
    >
      {hallucination.label}
    </div>
  );
});
