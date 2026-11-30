/**
 * Tiny procedural environment map for the corridor's image-based lighting.
 *
 * The scene only consumes IBL at `environmentIntensity ≈ 0.24` as a faint ambient
 * specular term. Building a full `RoomEnvironment` (dozens of meshes + 4 area lights,
 * rendered into a 6-face cube, then PMREM-convolved at 256px) costs 2–4 s of blocking
 * main-thread work on boot — by far the largest single warm-up stall.
 *
 * A 32×16 equirectangular gradient reproduces the same *look* (warm ceiling bounce,
 * neutral wall bounce, dark floor) for a fraction of the cost. three.js still runs its
 * PMREM prefilter over it, but on a 32×16 source that is effectively free.
 *
 * Kept dependency-free (plain data) so it is unit-testable without a WebGL context.
 */

export interface CorridorEnvOptions {
  width?: number;
  height?: number;
}

/**
 * Builds a linear-space RGBA equirectangular environment: rows run bottom (v=0, floor)
 * to top (v=1, ceiling). Values are HDR radiance, matching RoomEnvironment's overall
 * luminance so the existing `environmentIntensity` keeps the same exposure.
 */
export function buildCorridorEnvData({ width = 32, height = 16 }: CorridorEnvOptions = {}): Float32Array {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  const data = new Float32Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    // v = 0 at the bottom row, 1 at the top row.
    const v = (y + 0.5) / h;

    // Base wall bounce: dim, slightly cool grey that warms toward the ceiling.
    // Levels are tuned to match the irradiance the previous `RoomEnvironment` produced at
    // `environmentIntensity = 0.24`, so swapping the IBL source does not darken the corridor.
    let r = 0.22 + v * 0.42;
    let g = 0.23 + v * 0.38;
    let b = 0.24 + v * 0.34;

    // Warm incandescent ceiling band (the 1999 corridor lamps).
    const ceilBand = Math.max(0, (v - 0.78) / 0.22);
    const ceiling = ceilBand * ceilBand;
    r += ceiling * 2.05;
    g += ceiling * 1.60;
    b += ceiling * 1.02;

    // Dark wet floor: pull the lower band down so reflections stay grounded.
    const floorBand = Math.max(0, (0.22 - v) / 0.22);
    const floor = floorBand * floorBand;
    const floorScale = 1 - floor * 0.62;
    r *= floorScale;
    g *= floorScale;
    b *= floorScale;

    // Cool moonlight bias near the horizon (matches the exterior sky bounce).
    const horizon = 1 - Math.min(1, Math.abs(v - 0.5) / 0.28);
    b += horizon * 0.06;
    g += horizon * 0.03;

    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 1;
    }
  }

  return data;
}
