import React from 'react';
import {
  CROSSHAIR_COLORS,
  type CrosshairColorId,
  type CrosshairStyle,
} from '../../utils/gameSettings';

const GLYPH_SHADOW = '0 0 3px rgba(0, 0, 0, 0.9)';

export interface CrosshairGlyphProps {
  style: CrosshairStyle;
  /** Base size in CSS pixels (2..12). */
  size: number;
  color: CrosshairColorId;
}

/**
 * Presentational crosshair mark shared by the in-game HUD and the settings preview.
 * Kept deliberately minimal so it blends into the 1999 horror palette instead of
 * looking like a modern competitive-shooter reticle.
 */
export const CrosshairGlyph = React.memo(function CrosshairGlyph({
  style,
  size,
  color,
}: CrosshairGlyphProps) {
  const hex = (CROSSHAIR_COLORS.find((entry) => entry.id === color) ?? CROSSHAIR_COLORS[0]).hex;
  const s = Math.min(12, Math.max(2, size));

  if (style === 'ring') {
    const diameter = Math.round(s * 2.2);
    return (
      <span className="relative block" style={{ width: diameter, height: diameter }}>
        <span
          className="absolute inset-0 rounded-full"
          style={{ border: `1px solid ${hex}`, boxShadow: GLYPH_SHADOW }}
        />
        <span
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ width: 2, height: 2, backgroundColor: hex, boxShadow: GLYPH_SHADOW }}
        />
      </span>
    );
  }

  if (style === 'cross') {
    const arm = s;
    const halfGap = 2;
    const footprint = arm * 2 + halfGap * 2;
    const armStyle = { backgroundColor: hex, boxShadow: GLYPH_SHADOW } as const;
    return (
      <span className="relative block" style={{ width: footprint, height: footprint }}>
        <span
          className="absolute left-1/2 top-0 -translate-x-1/2"
          style={{ width: 1, height: arm, ...armStyle }}
        />
        <span
          className="absolute bottom-0 left-1/2 -translate-x-1/2"
          style={{ width: 1, height: arm, ...armStyle }}
        />
        <span
          className="absolute left-0 top-1/2 -translate-y-1/2"
          style={{ width: arm, height: 1, ...armStyle }}
        />
        <span
          className="absolute right-0 top-1/2 -translate-y-1/2"
          style={{ width: arm, height: 1, ...armStyle }}
        />
      </span>
    );
  }

  return (
    <span
      className="block rounded-full"
      style={{ width: s, height: s, backgroundColor: hex, boxShadow: GLYPH_SHADOW }}
    />
  );
});

export interface HudCrosshairProps extends CrosshairGlyphProps {
  enabled: boolean;
  /** 0.05..1 */
  opacity: number;
  /** True when the crosshair is currently over an interactable target. */
  focused?: boolean;
}

/**
 * Center-screen crosshair for the first-person corridor. Rendered inside the HUD layer
 * only while the scene is live; the system cursor is hidden separately during gameplay.
 */
export const HudCrosshair = React.memo(function HudCrosshair({
  enabled,
  style,
  size,
  color,
  opacity,
  focused = false,
}: HudCrosshairProps) {
  if (!enabled) return null;
  const safeOpacity = focused ? 1 : Math.min(1, Math.max(0.05, opacity));
  return (
    <div
      className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      data-testid="hud-crosshair"
      data-focused={focused ? 'true' : 'false'}
      aria-hidden="true"
      style={{ opacity: safeOpacity, transition: 'opacity 80ms ease-out' }}
    >
      <div
        style={{
          transform: focused ? 'scale(1.38)' : 'scale(1)',
          filter: focused ? 'drop-shadow(0 0 4px rgba(242, 210, 128, 0.85))' : 'none',
          transition: 'transform 80ms ease-out, filter 80ms ease-out',
        }}
      >
        <CrosshairGlyph style={style} size={size} color={color} />
      </div>
    </div>
  );
});
