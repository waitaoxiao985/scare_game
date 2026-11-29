import React from 'react';
import type { FloorTheme } from '../scene/floorTheme';

interface FloorTransitionOverlayProps {
  visible: boolean;
  targetFloor: number;
  maxFloor: number;
  clockString: string;
  theme: FloorTheme;
}

/**
 * Brief 1999 stairwell floor-stamp curtain when ascending between floors (1F -> 7F).
 */
export const FloorTransitionOverlay: React.FC<FloorTransitionOverlayProps> = ({
  visible,
  targetFloor,
  maxFloor,
  clockString,
  theme,
}) => {
  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#020403]/94 px-6 text-center transition-opacity duration-300"
      data-testid="floor-transition-overlay"
      aria-live="polite"
    >
      <div className="font-mono-meter text-xs tracking-[0.34em] text-[#8fa08a]">
        {clockString} · 折返楼梯间
      </div>
      <div className="font-display-horror mt-3 text-4xl font-bold tracking-[0.35em] text-[#f2ebd3] sm:text-5xl">
        {targetFloor}F / {maxFloor}F
      </div>
      <div
        className="mt-2 font-serif-cn text-lg tracking-[0.28em]"
        style={{ color: `#${theme.lampColor.toString(16).padStart(6, '0')}` }}
      >
        「{theme.name}」
      </div>
      <p className="mt-4 max-w-md font-serif-cn text-sm leading-relaxed tracking-[0.14em] text-[#c7d1be]/90">
        {theme.tagline}
      </p>
    </div>
  );
};
