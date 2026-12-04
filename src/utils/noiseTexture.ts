/**
 * Boot-time baked grain tile for the darkness-hallucination overlay.
 *
 * The old overlay used an inline SVG `feTurbulence` filter. Chromium rasterizes that
 * fractal-noise filter on first paint of the element, which stalls the main thread for
 * hundreds of milliseconds — most noticeably the first time the torch is switched off
 * (darkness hallucination) or the first ghost encounter. Baking a small grayscale PNG
 * once at module load keeps the cost on the boot loader instead of gameplay.
 */

let cachedDataUri: string | null = null;

const NOISE_TILE_SIZE = 96;

export function getHallucinationNoiseDataUri(): string {
  if (cachedDataUri !== null) return cachedDataUri;
  if (typeof document === 'undefined') {
    cachedDataUri = '';
    return cachedDataUri;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = NOISE_TILE_SIZE;
    canvas.height = NOISE_TILE_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cachedDataUri = '';
      return cachedDataUri;
    }
    const image = ctx.createImageData(NOISE_TILE_SIZE, NOISE_TILE_SIZE);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = 70 + Math.random() * 150;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    cachedDataUri = `url("${canvas.toDataURL('image/png')}")`;
  } catch {
    cachedDataUri = '';
  }
  return cachedDataUri;
}
