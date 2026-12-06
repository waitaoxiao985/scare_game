/**
 * Shared crosshair-adjacent interaction focus.
 *
 * The corridor still uses proximity as a hard range limit, but a target only
 * becomes interactable when it is close to the player's actual view direction.
 * Keeping this math pure makes it straightforward to test and reuse for doors,
 * meters, pickups, notes and the stairwell fire door.
 */

export type InteractionFocusKind =
  | 'door'
  | 'meter'
  | 'key'
  | 'wardrobe'
  | 'breaker'
  | 'pickup'
  | 'note'
  | 'residentDoor'
  | 'stairDoor';

export interface InteractionFocusTarget {
  id: string;
  kind: InteractionFocusKind;
  /** World-space aim point (the visible object, not the player's standing point). */
  x: number;
  y: number;
  z: number;
  /** Optional proximity point; defaults to the aim point. */
  distanceX?: number;
  distanceZ?: number;
  /** Maximum horizontal interaction distance in metres. */
  maxDistance: number;
  /** Maximum angular distance from the crosshair in radians. */
  maxAimAngle?: number;
}

export interface InteractionFocusView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface FocusedInteraction<T extends InteractionFocusTarget> {
  target: T;
  distance: number;
  aimError: number;
}

export const DEFAULT_INTERACTION_AIM_ANGLE = 0.34;
export const PLAYER_EYE_HEIGHT = 1.56;

/** Normalizes an angle into [-PI, PI]. */
export function normalizeInteractionAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface InteractionAimResult {
  /** Horizontal distance used for the existing proximity ranges. */
  distance: number;
  /** Combined yaw/pitch error in radians. */
  aimError: number;
  /** True when the target is in the forward half-space. */
  inFront: boolean;
}

/**
 * Measures how far a world-space point is from the camera's view direction.
 * The yaw/pitch convention matches Corridor3DScene: yaw 0 looks toward -Z,
 * positive pitch looks up.
 */
export function computeInteractionAim(
  view: InteractionFocusView,
  target: Pick<InteractionFocusTarget, 'x' | 'y' | 'z'>
): InteractionAimResult {
  const dx = target.x - view.x;
  const dz = target.z - view.z;
  const distance = Math.hypot(dx, dz);

  if (distance < 1e-5) {
    const targetPitch = Math.atan2(target.y - view.y, 1e-4);
    return {
      distance: 0,
      aimError: Math.abs(normalizeInteractionAngle(targetPitch - view.pitch)),
      inFront: true,
    };
  }

  const targetYaw = Math.atan2(-dx, -dz);
  const yawError = Math.abs(normalizeInteractionAngle(targetYaw - view.yaw));
  const targetPitch = Math.atan2(target.y - view.y, distance);
  const pitchError = Math.abs(normalizeInteractionAngle(targetPitch - view.pitch));

  return {
    distance,
    aimError: Math.hypot(yawError, pitchError),
    inFront: yawError < Math.PI * 0.5,
  };
}

/**
 * Returns all eligible targets ordered by how close they are to the crosshair.
 * Callers can then apply line-of-sight checks in order until one passes.
 */
export function rankFocusedInteractions<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): FocusedInteraction<T>[] {
  const focused: FocusedInteraction<T>[] = [];

  for (const target of targets) {
    const aim = computeInteractionAim(view, target);
    const proximityDistance = Math.hypot(
      (target.distanceX ?? target.x) - view.x,
      (target.distanceZ ?? target.z) - view.z
    );
    if (!aim.inFront || proximityDistance > target.maxDistance + 1e-6) continue;
    const maxAimAngle = target.maxAimAngle ?? defaultMaxAimAngle;
    if (aim.aimError > maxAimAngle + 1e-6) continue;
    focused.push({ target, distance: proximityDistance, aimError: aim.aimError });
  }

  focused.sort((a, b) => a.aimError - b.aimError || a.distance - b.distance);
  return focused;
}

export function pickFocusedInteraction<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): T | null {
  return rankFocusedInteractions(view, targets, defaultMaxAimAngle)[0]?.target ?? null;
}

export function isInteractionTargetFocused(
  view: InteractionFocusView,
  target: Pick<
    InteractionFocusTarget,
    'x' | 'y' | 'z' | 'maxDistance' | 'maxAimAngle' | 'distanceX' | 'distanceZ'
  >,
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): boolean {
  const aim = computeInteractionAim(view, target);
  const proximityDistance = Math.hypot(
    (target.distanceX ?? target.x) - view.x,
    (target.distanceZ ?? target.z) - view.z
  );
  if (!aim.inFront || proximityDistance > target.maxDistance + 1e-6) return false;
  return aim.aimError <= (target.maxAimAngle ?? defaultMaxAimAngle) + 1e-6;
}
