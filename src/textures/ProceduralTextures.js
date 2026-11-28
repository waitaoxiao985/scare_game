/**
 * @file ProceduralTextures.js
 * @description Zero-asset procedural 1999 Chinese residential hallway pixel-art texture generator
 * for "幸福里 404：夜间抄表守则". Every texture is synthesized directly onto crisp integer pixel
 * grids (64x64, 64x128, 128x128) via Offscreen/HTML5 2D Canvas ImageData buffers with zero blurry
 * browser anti-aliasing and strict retro nearest-neighbor sRGB Three.js texture settings.
 */

import * as THREE from 'three';

// ============================================================================
// Canvas & Three.js Pixel Texture Helpers
// ============================================================================

/**
 * Creates a crisp 2D canvas suitable for `THREE.CanvasTexture` across browser,
 * Worker (`OffscreenCanvas`), and headless verification environments.
 *
 * @param {number} width - Canvas width in pixels.
 * @param {number} height - Canvas height in pixels.
 * @returns {HTMLCanvasElement | OffscreenCanvas | object}
 */
function createPixelCanvas(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  // Minimal headless fallback for Node-based import/smoke checks
  return {
    width,
    height,
    getContext() {
      return {
        imageSmoothingEnabled: false,
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      };
    },
  };
}

/**
 * Wraps a canvas in a `THREE.CanvasTexture` configured with strict retro pixel-art
 * filtering (`NearestFilter`, no mipmaps, `SRGBColorSpace`).
 *
 * @param {HTMLCanvasElement | OffscreenCanvas | object} canvas - Source pixel canvas.
 * @param {object} [options]
 * @param {boolean} [options.tileable=false] - Enable `RepeatWrapping` on S and T axes.
 * @returns {THREE.CanvasTexture}
 */
function configurePixelTexture(canvas, { tileable = false } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  if (tileable) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  } else {
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}

// ============================================================================
// Deterministic PRNG & Seamless Tileable Noise
// ============================================================================

/**
 * Deterministic 32-bit PRNG (Mulberry32) so procedural textures remain art-directed
 * and reproducible across runs.
 *
 * @param {number} seed - Integer seed.
 * @returns {() => number} Uniform float generator in [0, 1).
 */
function mulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fast integer coordinate hash in [0, 1) with periodic wrapping for seamless tileable noise.
 *
 * @param {number} x - Grid X.
 * @param {number} y - Grid Y.
 * @param {number} periodX - Tile period X.
 * @param {number} periodY - Tile period Y.
 * @param {number} seed - Hash seed.
 * @returns {number}
 */
function tiledHash2D(x, y, periodX, periodY, seed) {
  const wx = ((x % periodX) + periodX) % periodX;
  const wy = ((y % periodY) + periodY) % periodY;
  let h = Math.imul(wx + 374761393, 668265263) ^ Math.imul(wy + 1274126177, 2246822519) ^ Math.imul(seed, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Smooth periodic value noise in [0, 1) that tiles seamlessly over `(width, height)`.
 *
 * @param {number} x - Pixel X.
 * @param {number} y - Pixel Y.
 * @param {number} cellSize - Noise cell size in pixels (should divide width & height).
 * @param {number} width - Texture width.
 * @param {number} height - Texture height.
 * @param {number} seed - Noise seed.
 * @returns {number}
 */
function tiledValueNoise(x, y, cellSize, width, height, seed) {
  const cellsX = Math.max(1, Math.floor(width / cellSize));
  const cellsY = Math.max(1, Math.floor(height / cellSize));
  const gx = x / cellSize;
  const gy = y / cellSize;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = tiledHash2D(x0, y0, cellsX, cellsY, seed);
  const n10 = tiledHash2D(x0 + 1, y0, cellsX, cellsY, seed);
  const n01 = tiledHash2D(x0, y0 + 1, cellsX, cellsY, seed);
  const n11 = tiledHash2D(x0 + 1, y0 + 1, cellsX, cellsY, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/**
 * Clamps a numeric channel into integer byte range [0, 255].
 *
 * @param {number} v
 * @returns {number}
 */
function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

// ============================================================================
// Integer Pixel Surface Buffer (Crisp Zero-Blur Pixel Art Engine)
// ============================================================================

class PixelSurface {
  /**
   * @param {number} width
   * @param {number} height
   */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  /**
   * Creates an exact copy of this pixel surface.
   * @returns {PixelSurface}
   */
  clone() {
    const copy = new PixelSurface(this.width, this.height);
    copy.data.set(this.data);
    return copy;
  }

  /**
   * Sets a single integer pixel with optional seamless coordinate wrapping.
   */
  setPixel(x, y, r, g, b, a = 255, wrap = false) {
    let px = x | 0;
    let py = y | 0;
    if (wrap) {
      px = ((px % this.width) + this.width) % this.width;
      py = ((py % this.height) + this.height) % this.height;
    } else if (px < 0 || px >= this.width || py < 0 || py >= this.height) {
      return;
    }
    const idx = (py * this.width + px) * 4;
    this.data[idx] = clampByte(r);
    this.data[idx + 1] = clampByte(g);
    this.data[idx + 2] = clampByte(b);
    this.data[idx + 3] = clampByte(a);
  }

  /**
   * Alpha-blends a color onto `(x, y)` while preserving sharp pixel edges.
   */
  blendPixel(x, y, r, g, b, alpha01, wrap = false) {
    if (alpha01 <= 0) return;
    let px = x | 0;
    let py = y | 0;
    if (wrap) {
      px = ((px % this.width) + this.width) % this.width;
      py = ((py % this.height) + this.height) % this.height;
    } else if (px < 0 || px >= this.width || py < 0 || py >= this.height) {
      return;
    }
    const a = alpha01 >= 1 ? 1 : alpha01;
    const idx = (py * this.width + px) * 4;
    const dstA = this.data[idx + 3] / 255;
    if (dstA === 0) {
      this.data[idx] = clampByte(r);
      this.data[idx + 1] = clampByte(g);
      this.data[idx + 2] = clampByte(b);
      this.data[idx + 3] = clampByte(a * 255);
      return;
    }
    const inv = 1 - a;
    this.data[idx] = clampByte(this.data[idx] * inv + r * a);
    this.data[idx + 1] = clampByte(this.data[idx + 1] * inv + g * a);
    this.data[idx + 2] = clampByte(this.data[idx + 2] * inv + b * a);
    this.data[idx + 3] = clampByte(Math.max(this.data[idx + 3], a * 255));
  }

  /**
   * Fills an axis-aligned integer rectangle.
   */
  fillRect(x, y, w, h, r, g, b, a = 255) {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.width, (x | 0) + (w | 0));
    const y1 = Math.min(this.height, (y | 0) + (h | 0));
    const cr = clampByte(r);
    const cg = clampByte(g);
    const cb = clampByte(b);
    const ca = clampByte(a);
    for (let py = y0; py < y1; py++) {
      let idx = (py * this.width + x0) * 4;
      for (let px = x0; px < x1; px++) {
        this.data[idx] = cr;
        this.data[idx + 1] = cg;
        this.data[idx + 2] = cb;
        this.data[idx + 3] = ca;
        idx += 4;
      }
    }
  }

  /**
   * Blends a translucent color rectangle onto existing pixels.
   */
  blendRect(x, y, w, h, r, g, b, alpha01) {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.width, (x | 0) + (w | 0));
    const y1 = Math.min(this.height, (y | 0) + (h | 0));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.blendPixel(px, py, r, g, b, alpha01);
      }
    }
  }

  /**
   * Multiplies RGB values within a rectangular region (for shadows, grime, or blackout).
   */
  multiplyRect(x, y, w, h, mr, mg = mr, mb = mr) {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.width, (x | 0) + (w | 0));
    const y1 = Math.min(this.height, (y | 0) + (h | 0));
    for (let py = y0; py < y1; py++) {
      let idx = (py * this.width + x0) * 4;
      for (let px = x0; px < x1; px++) {
        this.data[idx] = clampByte(this.data[idx] * mr);
        this.data[idx + 1] = clampByte(this.data[idx + 1] * mg);
        this.data[idx + 2] = clampByte(this.data[idx + 2] * mb);
        idx += 4;
      }
    }
  }

  /**
   * Draws a 1px rectangular outline.
   */
  strokeRect(x, y, w, h, r, g, b, a = 255) {
    this.fillRect(x, y, w, 1, r, g, b, a);
    this.fillRect(x, y + h - 1, w, 1, r, g, b, a);
    this.fillRect(x, y, 1, h, r, g, b, a);
    this.fillRect(x + w - 1, y, 1, h, r, g, b, a);
  }

  /**
   * Draws an integer Bresenham line without anti-aliased blur.
   */
  drawLine(x0, y0, x1, y1, r, g, b, a = 255, wrap = false) {
    let cx = x0 | 0;
    let cy = y0 | 0;
    const tx = x1 | 0;
    const ty = y1 | 0;
    const dx = Math.abs(tx - cx);
    const dy = -Math.abs(ty - cy);
    const sx = cx < tx ? 1 : -1;
    const sy = cy < ty ? 1 : -1;
    let err = dx + dy;

    while (true) {
      this.setPixel(cx, cy, r, g, b, a, wrap);
      if (cx === tx && cy === ty) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        cx += sx;
      }
      if (e2 <= dx) {
        err += dx;
        cy += sy;
      }
    }
  }

  /**
   * Fills a crisp pixel circle.
   */
  fillCircle(cx, cy, radius, r, g, b, a = 255) {
    const r2 = radius * radius;
    const minY = Math.floor(cy - radius);
    const maxY = Math.ceil(cy + radius);
    const minX = Math.floor(cx - radius);
    const maxX = Math.ceil(cx + radius);
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy <= r2) {
          this.setPixel(px, py, r, g, b, a);
        }
      }
    }
  }

  /**
   * Fills a Manhattan-distance diamond (`|x - cx| + |y - cy| <= radius`).
   */
  fillDiamond(cx, cy, radius, r, g, b, a = 255) {
    for (let dy = -radius; dy <= radius; dy++) {
      const span = radius - Math.abs(dy);
      for (let dx = -span; dx <= span; dx++) {
        this.setPixel(cx + dx, cy + dy, r, g, b, a);
      }
    }
  }

  /**
   * Plots a '#' / '.' ASCII bitmap at `(x, y)` with integer `scale`.
   */
  drawBitmap(x, y, rows, r, g, b, scale = 1, a = 255) {
    const s = Math.max(1, scale | 0);
    for (let row = 0; row < rows.length; row++) {
      const line = rows[row];
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '#') {
          this.fillRect(x + col * s, y + row * s, s, s, r, g, b, a);
        }
      }
    }
  }

  /**
   * Transfers this pixel buffer to a new Canvas and returns a configured `THREE.CanvasTexture`.
   *
   * @param {object} [options]
   * @param {boolean} [options.tileable=false]
   * @returns {THREE.CanvasTexture}
   */
  toTexture({ tileable = false } = {}) {
    const canvas = createPixelCanvas(this.width, this.height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const imgData = ctx.createImageData(this.width, this.height);
    imgData.data.set(this.data);
    ctx.putImageData(imgData, 0, 0);
    return configurePixelTexture(canvas, { tileable });
  }
}

// ============================================================================
// Hand-Crafted Pixel Bitmap Glyphs (Chinese & Stencil Characters)
// ============================================================================

/** 7x11 mechanical counter & unit plaque digits */
const DIGITS_7X11 = {
  '0': [
    '.#####.',
    '##...##',
    '##...##',
    '##..###',
    '##.#.##',
    '###..##',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '.#####.',
  ],
  '1': [
    '...##..',
    '..###..',
    '.####..',
    '...##..',
    '...##..',
    '...##..',
    '...##..',
    '...##..',
    '...##..',
    '...##..',
    '.######',
  ],
  '2': [
    '.#####.',
    '##...##',
    '.....##',
    '.....##',
    '....##.',
    '..###..',
    '.##....',
    '##.....',
    '##.....',
    '##...##',
    '#######',
  ],
  '3': [
    '.#####.',
    '##...##',
    '.....##',
    '.....##',
    '..####.',
    '.....##',
    '.....##',
    '.....##',
    '.....##',
    '##...##',
    '.#####.',
  ],
  '4': [
    '....##.',
    '...###.',
    '..####.',
    '.##.##.',
    '##..##.',
    '##..##.',
    '#######',
    '....##.',
    '....##.',
    '....##.',
    '....##.',
  ],
  '5': [
    '#######',
    '##.....',
    '##.....',
    '##.....',
    '######.',
    '.....##',
    '.....##',
    '.....##',
    '.....##',
    '##...##',
    '.#####.',
  ],
  '6': [
    '..####.',
    '.##....',
    '##.....',
    '##.....',
    '######.',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '.#####.',
  ],
  '7': [
    '#######',
    '##...##',
    '.....##',
    '....##.',
    '....##.',
    '...##..',
    '...##..',
    '..##...',
    '..##...',
    '..##...',
    '..##...',
  ],
  '8': [
    '.#####.',
    '##...##',
    '##...##',
    '##...##',
    '.#####.',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '.#####.',
  ],
  '9': [
    '.#####.',
    '##...##',
    '##...##',
    '##...##',
    '##...##',
    '.######',
    '.....##',
    '.....##',
    '.....##',
    '....##.',
    '.####..',
  ],
};

/** 8x14 industrial stairwell spray-paint stencil glyphs with authentic stencil bridge gaps */
const STENCIL_8X14 = {
  '0': [
    '..####..',
    '.##..##.',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '........',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '.##..##.',
    '..####..',
  ],
  '1': [
    '...##...',
    '..###...',
    '.####...',
    '...##...',
    '...##...',
    '...##...',
    '........',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '.######.',
  ],
  '2': [
    '.######.',
    '##....##',
    '......##',
    '......##',
    '.....##.',
    '...###..',
    '........',
    '.###....',
    '##......',
    '##......',
    '##......',
    '##....##',
    '........',
    '########',
  ],
  '3': [
    '.######.',
    '##....##',
    '......##',
    '......##',
    '.....##.',
    '..####..',
    '........',
    '.....##.',
    '......##',
    '......##',
    '......##',
    '##....##',
    '.######.',
    '........',
  ],
  '4': [
    '.....##.',
    '....###.',
    '...####.',
    '..##.##.',
    '.##..##.',
    '##...##.',
    '##...##.',
    '#####.##',
    '#####.##',
    '.....##.',
    '.....##.',
    '.....##.',
    '.....##.',
    '.....##.',
  ],
  '5': [
    '########',
    '........',
    '##......',
    '##......',
    '##......',
    '######..',
    '.....##.',
    '......##',
    '......##',
    '......##',
    '......##',
    '##....##',
    '.######.',
    '........',
  ],
  '6': [
    '..#####.',
    '.##.....',
    '##......',
    '##......',
    '##......',
    '######..',
    '........',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '.######.',
    '........',
  ],
  '7': [
    '########',
    '##....##',
    '......##',
    '.....##.',
    '.....##.',
    '....##..',
    '........',
    '...##...',
    '...##...',
    '..##....',
    '..##....',
    '..##....',
    '..##....',
    '..##....',
  ],
  '8': [
    '.######.',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '.######.',
    '........',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '.######.',
    '........',
  ],
  '9': [
    '.######.',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '.######.',
    '......##',
    '........',
    '......##',
    '......##',
    '.....##.',
    '##..##..',
    '.####...',
    '........',
  ],
  F: [
    '##.#####',
    '##.#####',
    '##......',
    '##......',
    '##......',
    '##.###..',
    '##.###..',
    '##......',
    '##......',
    '##......',
    '##......',
    '##......',
    '##......',
    '##......',
  ],
};

/** 3x5 micro bitmap font for meter specs and sticker phone numbers */
const MINI_3X5 = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  '-': ['...', '...', '###', '...', '...'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  k: ['#.#', '#.#', '##.', '#.#', '#.#'],
  W: ['#.#', '#.#', '#.#', '###', '#.#'],
  h: ['#..', '#..', '###', '#.#', '#.#'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  z: ['...', '###', '.#.', '#..', '###'],
};

/** 11x11 "福" glyph for woodDoorNormal */
const GLYPH_FU_11 = [
  '.##..#####.',
  '..#........',
  '####.#####.',
  '..##.#...#.',
  '.###.#####.',
  '#.#........',
  '..#..#####.',
  '..#..#.#.#.',
  '..#..#####.',
  '..#..#.#.#.',
  '..#..#####.',
];

/** 11x11 "奠" glyph for woodDoorWhiteAnomaly */
const GLYPH_DIAN_11 = [
  '..##...##..',
  '...#...#...',
  '.#########.',
  '..#.#.#.#..',
  '..#######..',
  '..#.....#..',
  '..#######..',
  '###########',
  '....###....',
  '..##...##..',
  '##.......##',
];

/** 16x14 "死" glyph for corrupted floorSign */
const GLYPH_SI_16 = [
  '.##############.',
  '.##############.',
  '....##...##.....',
  '...##....##..##.',
  '..######.##.##..',
  '.##...##.####...',
  '.##.#.##.###....',
  '##...##..##.....',
  '....##...##.....',
  '...##....##.....',
  '..##.....##...##',
  '.##......##...##',
  '##.......#######',
  '..........#####.',
];

/** 9x9 "安全用电" glyphs for retro safety poster */
const GLYPHS_POSTER_9 = [
  // 安
  [
    '....#....',
    '.#######.',
    '.#..#..#.',
    '...#.....',
    '#########',
    '..#...#..',
    '...###...',
    '..##.##..',
    '##.....##',
  ],
  // 全
  [
    '....#....',
    '...#.#...',
    '..#...#..',
    '.#.###.#.',
    '#...#...#',
    '..#####..',
    '....#....',
    '.#######.',
    '.........',
  ],
  // 用
  [
    '.#######.',
    '.#..#..#.',
    '.#..#..#.',
    '.#######.',
    '.#..#..#.',
    '.#######.',
    '.#..#..#.',
    '.#..#..#.',
    '#.....##.',
  ],
  // 电
  [
    '....#....',
    '.#######.',
    '.#..#..#.',
    '.#######.',
    '.#..#..#.',
    '.#######.',
    '....#...#',
    '....#...#',
    '.....####',
  ],
];

/** 9x9 "通知" glyphs for corridor notice */
const GLYPHS_NOTICE_9 = [
  // 通
  [
    '#..#####.',
    '.#....#..',
    '...#####.',
    '##.#.#.#.',
    '.#.#####.',
    '.#.#.#.#.',
    '.#.#...#.',
    '##.......',
    '..#######',
  ],
  // 知
  [
    '.#.......',
    '####.###.',
    '.#...#.#.',
    '#####.#.#',
    '..#..#.#.',
    '.#.#.###.',
    '#...#....',
    '#........',
    '.........',
  ],
];

/** 7x7 "户" glyph for meter unit plaque */
const GLYPH_HU_7 = [
  '...##..',
  '.#####.',
  '.#...#.',
  '.#####.',
  '.#.....',
  '.#.....',
  '#......',
];

/**
 * Helper to draw a string using MINI_3X5 glyphs onto a `PixelSurface`.
 */
function drawMiniText(surface, x, y, text, r, g, b, spacing = 1) {
  let cursorX = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const glyph = MINI_3X5[ch];
    if (glyph) {
      surface.drawBitmap(cursorX, y, glyph, r, g, b, 1);
      cursorX += 3 + spacing;
    } else {
      cursorX += 2 + spacing;
    }
  }
}

// ============================================================================
// Individual 1999 Hallway Pixel Texture Builders
// ============================================================================

/**
 * Builds `wallUpper` PixelSurface (64x64): peeling yellowed whitewash plaster with damp stains.
 * Seamlessly tileable in X and Y.
 *
 * @returns {PixelSurface}
 */
function buildWallUpperSurface() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nCoarse = tiledValueNoise(x, y, 16, W, H, 101);
      const nMid = tiledValueNoise(x, y, 8, W, H, 202);
      const nFine = tiledHash2D(x, y, W, H, 303);

      // Base 1999 yellowed lime plaster
      let r = 198 + (nCoarse - 0.5) * 26 + (nFine - 0.5) * 11;
      let g = 190 + (nCoarse - 0.5) * 24 + (nFine - 0.5) * 11;
      let b = 160 + (nCoarse - 0.5) * 22 + (nFine - 0.5) * 9;

      // Damp water-seepage blotches with darker tide-mark rings
      const damp = nCoarse * 0.62 + nMid * 0.38;
      if (damp > 0.62) {
        const ring = damp < 0.665 ? 0.80 : 0.87 - (damp - 0.665) * 0.32;
        r *= ring;
        g *= ring + 0.01;
        b *= ring - 0.03;
      }

      s.setPixel(x, y, r, g, b);
    }
  }

  // Peeling plaster patches exposing dark gray-brown rough cement underneath (seamless wrap)
  const patches = [
    { cx: 15, cy: 19, rx: 5, ry: 3, seed: 11 },
    { cx: 47, cy: 42, rx: 6, ry: 4, seed: 22 },
    { cx: 58, cy: 11, rx: 3, ry: 3, seed: 33 },
  ];

  for (const p of patches) {
    for (let dy = -p.ry - 1; dy <= p.ry + 1; dy++) {
      for (let dx = -p.rx - 1; dx <= p.rx + 1; dx++) {
        const jitter = (tiledHash2D(p.cx + dx, p.cy + dy, W, H, p.seed) - 0.5) * 0.38;
        const dist = (dx * dx) / (p.rx * p.rx) + (dy * dy) / (p.ry * p.ry) + jitter;
        if (dist < 0.85) {
          const grit = (tiledHash2D(p.cx + dx, p.cy + dy, W, H, p.seed + 9) - 0.5) * 14;
          s.setPixel(p.cx + dx, p.cy + dy, 94 + grit, 90 + grit, 79 + grit, 255, true);
        } else if (dist < 1.12) {
          // Raised curling plaster flake highlight on upper lip, shadow on lower lip
          if (dy < 0) {
            s.setPixel(p.cx + dx, p.cy + dy, 224, 217, 192, 255, true);
          } else {
            s.setPixel(p.cx + dx, p.cy + dy, 128, 122, 102, 255, true);
          }
        }
      }
    }
  }

  // Subtle hairline crack
  s.drawLine(34, 4, 38, 12, 125, 119, 101, 255, true);
  s.drawLine(38, 12, 36, 19, 132, 126, 108, 255, true);

  return s;
}

/**
 * Builds `wallWithAds` (64x64): upper plaster wall with colorful 1999 "开锁/疏通" mini ads.
 *
 * @param {PixelSurface} wallUpperBase
 * @returns {THREE.CanvasTexture}
 */
function buildWallWithAdsTexture(wallUpperBase) {
  const s = wallUpperBase.clone();

  // Ad #1 (upper-left): White/red paper sticker "急开锁 642891" with curled corner
  s.blendRect(7, 9, 25, 14, 40, 38, 30, 0.45); // drop shadow
  s.fillRect(6, 8, 25, 14, 232, 226, 208);
  s.fillRect(6, 8, 25, 4, 196, 38, 32); // red header banner
  // Tiny white header pixel strokes ("开锁")
  s.fillRect(9, 9, 4, 2, 244, 238, 224);
  s.fillRect(15, 9, 4, 2, 244, 238, 224);
  s.fillRect(21, 9, 5, 2, 244, 238, 224);
  drawMiniText(s, 7, 14, '642891', 26, 26, 28, 1);
  // Curled top-right corner
  s.fillRect(28, 8, 3, 3, 188, 180, 152);
  s.drawLine(28, 10, 30, 8, 245, 242, 230);

  // Ad #2 (mid-right): Cyan-yellow "专业疏通" sticker, half-scraped bottom corner
  s.blendRect(34, 25, 23, 13, 36, 34, 28, 0.4);
  s.fillRect(33, 24, 23, 13, 236, 214, 96);
  s.fillRect(33, 24, 23, 4, 28, 104, 168); // blue header
  s.fillRect(36, 25, 5, 2, 240, 244, 248);
  s.fillRect(43, 25, 4, 2, 240, 244, 248);
  s.fillRect(49, 25, 4, 2, 240, 244, 248);
  drawMiniText(s, 35, 30, '84044', 24, 28, 36, 1);
  // Torn/scraped lower-right corner exposing glue & plaster
  s.fillRect(51, 33, 5, 4, 196, 189, 163);
  s.fillRect(50, 34, 3, 3, 218, 214, 198);

  // Ad #3 (lower-left): Crooked blue-purple rubber ink stamp directly on plaster ("通下水")
  const stampR = 48;
  const stampG = 52;
  const stampB = 132;
  for (let i = 0; i < 20; i++) {
    const sy = 41 + Math.floor(i / 7);
    s.blendPixel(10 + i, sy, stampR, stampG, stampB, 0.72);
    s.blendPixel(10 + i, sy + 9, stampR, stampG, stampB, 0.68);
  }
  for (let k = 0; k < 4; k++) {
    const gx = 12 + k * 4;
    const gy = 44 + (k % 2);
    s.blendRect(gx, gy, 3, 2, stampR, stampG, stampB, 0.75);
    s.blendRect(gx, gy + 3, 2, 2, stampR, stampG, stampB, 0.65);
  }

  // Ad #4 (lower-right): Scraped remnant of old fluorescent pink/orange flyer
  s.fillRect(41, 46, 9, 7, 218, 104, 82);
  s.fillRect(45, 47, 5, 5, 212, 206, 186); // white glue backing remnant
  s.fillRect(48, 49, 3, 4, 188, 180, 152);

  return s.toTexture({ tileable: true });
}

/**
 * Builds `wallLowerGreen` (64x64): 1999 dark-green enamel wainscot with thin dark-red top
 * border stripe & grime scuffs (tileable).
 *
 * @returns {THREE.CanvasTexture}
 */
function buildWallLowerGreenTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);
  const rand = mulberry32(19991127);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nBroad = tiledValueNoise(x, y, 16, W, H, 401);
      const nBrush = tiledValueNoise(x * 2, y, 8, W, H, 402);
      const grain = tiledHash2D(x, y, W, H, 403);

      if (y <= 2) {
        // Thin dark-red oil paint top border stripe ("顶描一道暗红细油漆线")
        const wear = (nBroad - 0.5) * 18 + (grain - 0.5) * 10;
        const edgeHi = y === 0 ? 10 : y === 2 ? -12 : 0;
        s.setPixel(x, y, 126 + wear + edgeHi, 32 + wear * 0.3, 29 + wear * 0.3);
      } else if (y === 3) {
        // Subtle enamel separation ridge
        s.setPixel(x, y, 22, 46, 33);
      } else {
        // Classic 1990s institutional dark-green enamel paint ("墨绿色油漆墙裙")
        const sheen = y < 14 ? (14 - y) * 0.9 : 0;
        const baseGrime = y > 54 ? (y - 54) * 2.4 : 0;
        const r = 30 + (nBroad - 0.5) * 10 + (nBrush - 0.5) * 6 + sheen * 0.5 - baseGrime * 0.7;
        const g = 66 + (nBroad - 0.5) * 16 + (nBrush - 0.5) * 9 + sheen - baseGrime * 1.3;
        const b = 46 + (nBroad - 0.5) * 12 + (nBrush - 0.5) * 6 + sheen * 0.6 - baseGrime * 0.9;
        s.setPixel(x, y, r, g, b);
      }
    }
  }

  // Dark rubber shoe / bicycle tire scuff streaks & grime smudges (wrapped horizontally)
  const scuffs = [
    { x: 8, y: 42, len: 11, dy: 1 },
    { x: 37, y: 49, len: 14, dy: -1 },
    { x: 54, y: 35, len: 13, dy: 2 },
    { x: 21, y: 55, len: 9, dy: 0 },
  ];
  for (const sc of scuffs) {
    for (let i = 0; i < sc.len; i++) {
      const px = sc.x + i;
      const py = sc.y + Math.round((sc.dy * i) / sc.len);
      s.setPixel(px, py, 18, 31, 23, 255, true);
      if (rand() > 0.35) {
        s.setPixel(px, py + 1, 22, 40, 29, 255, true);
      }
    }
  }

  // Small chipped enamel spot revealing gray cement
  s.setPixel(28, 22, 92, 94, 88, 255, true);
  s.setPixel(29, 22, 86, 88, 82, 255, true);
  s.setPixel(28, 23, 52, 88, 66, 255, true);

  return s.toTexture({ tileable: true });
}

/**
 * Builds `floorTerrazzo` (64x64): gray speckled terrazzo floor tiles with subtle grout lines & dirt.
 *
 * @returns {THREE.CanvasTexture}
 */
function buildFloorTerrazzoTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const tileX = Math.floor(x / 32);
      const tileY = Math.floor(y / 32);
      const tileTint = ((tileX + tileY) % 2 === 0 ? 2 : -2);
      const nDirt = tiledValueNoise(x, y, 16, W, H, 501);
      const chip = tiledHash2D(x, y, W, H, 502);

      // Grout lines at x = 0, 32 and y = 0, 32 (2x2 tiles per 64x64)
      const onGrout = x % 32 === 0 || y % 32 === 0;
      const nearGrout = x % 32 === 1 || x % 32 === 31 || y % 32 === 1 || y % 32 === 31;

      if (onGrout) {
        const gVar = (chip - 0.5) * 8;
        s.setPixel(x, y, 42 + gVar, 45 + gVar, 43 + gVar);
        continue;
      }

      // Base cement matrix
      let r = 74 + tileTint + (nDirt - 0.5) * 14;
      let g = 78 + tileTint + (nDirt - 0.5) * 14;
      let b = 76 + tileTint + (nDirt - 0.5) * 13;

      // Aggregate stone speckles (marble white, basalt black, ochre granite, jade-gray)
      if (chip > 0.90) {
        r = 166;
        g = 170;
        b = 164;
      } else if (chip > 0.82) {
        r = 126;
        g = 131;
        b = 127;
      } else if (chip < 0.10) {
        r = 34;
        g = 37;
        b = 36;
      } else if (chip < 0.16) {
        r = 98;
        g = 92;
        b = 79;
      }

      if (nearGrout) {
        r *= 0.91;
        g *= 0.91;
        b *= 0.91;
      }

      s.setPixel(x, y, r, g, b);
    }
  }

  // Occasional 2x1 larger marble aggregate chips away from grout seams
  const rand = mulberry32(40402);
  for (let i = 0; i < 28; i++) {
    const cx = 2 + Math.floor(rand() * 28) + (rand() > 0.5 ? 32 : 0);
    const cy = 2 + Math.floor(rand() * 28) + (rand() > 0.5 ? 32 : 0);
    const light = rand() > 0.4;
    const cr = light ? 156 : 38;
    const cg = light ? 160 : 41;
    const cb = light ? 154 : 40;
    s.setPixel(cx, cy, cr, cg, cb);
    s.setPixel(cx + 1, cy, cr - 8, cg - 8, cb - 8);
  }

  return s.toTexture({ tileable: true });
}

/**
 * Builds `ceilingPlaster` (64x64): damp concrete ceiling with hairline cracks (tileable).
 *
 * @returns {THREE.CanvasTexture}
 */
function buildCeilingPlasterTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nDamp = tiledValueNoise(x, y, 16, W, H, 601);
      const nMid = tiledValueNoise(x, y, 8, W, H, 602);
      const grain = tiledHash2D(x, y, W, H, 603);

      let r = 136 + (nMid - 0.5) * 18 + (grain - 0.5) * 10;
      let g = 139 + (nMid - 0.5) * 18 + (grain - 0.5) * 10;
      let b = 132 + (nMid - 0.5) * 16 + (grain - 0.5) * 9;

      // Dark damp concrete leak blotch
      if (nDamp > 0.58) {
        const stain = 1 - (nDamp - 0.58) * 0.65;
        r *= stain;
        g *= stain;
        b *= stain - 0.02;
      }

      // Precast concrete slab joint line at y = 0
      if (y === 0) {
        r *= 0.72;
        g *= 0.72;
        b *= 0.72;
      } else if (y === 1) {
        r += 8;
        g += 8;
        b += 7;
      }

      s.setPixel(x, y, r, g, b);
    }
  }

  // Tileable branching hairline cracks across ceiling
  const crackSegments = [
    [10, 0, 14, 14],
    [14, 14, 21, 26],
    [21, 26, 18, 41],
    [18, 41, 12, 54],
    [12, 54, 10, 64],
    [21, 26, 31, 32],
    [31, 32, 39, 30],
  ];
  for (const [x0, y0, x1, y1] of crackSegments) {
    s.drawLine(x0 + 1, y0, x1 + 1, y1, 152, 155, 147, 255, true);
    s.drawLine(x0, y0, x1, y1, 58, 61, 56, 255, true);
  }

  return s.toTexture({ tileable: true });
}

/**
 * Builds `ironGateDoor` (64x128): transparent-background (`alphaTest` ready) dark-green
 * rusty iron security grille door with lock plate.
 * Designed so the central peephole & "福"/"奠" diamond and side couplets on `woodDoor*`
 * remain cleanly visible through the open grille windows!
 *
 * @returns {THREE.CanvasTexture}
 */
function buildIronGateDoorTexture() {
  const W = 64;
  const H = 128;
  const s = new PixelSurface(W, H); // Initialized to rgba(0,0,0,0) transparent

  const paintIron = (x, y, shade = 0) => {
    const h = tiledHash2D(x, y, W, H, 701);
    const rustPatch = tiledValueNoise(x, y, 8, W, H, 702);
    if (rustPatch > 0.68 || (y > 98 && rustPatch > 0.54)) {
      // Oxidized rust flaking over old iron
      const rv = (h - 0.5) * 20 + shade;
      s.setPixel(x, y, 114 + rv, 56 + rv * 0.5, 31 + rv * 0.3, 255);
    } else {
      // Weathered 1999 dark-green painted steel
      const gv = (h - 0.5) * 12 + shade;
      s.setPixel(x, y, 28 + gv * 0.6, 58 + gv, 43 + gv * 0.75, 255);
    }
  };

  const fillIronRect = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const edge = x === x0 || y === y0 ? 10 : x === x0 + w - 1 || y === y0 + h - 1 ? -10 : 0;
        paintIron(x, y, edge);
      }
    }
  };

  // Outer angle-iron door frame
  fillIronRect(0, 0, W, 4);
  fillIronRect(0, H - 4, W, 4);
  fillIronRect(0, 0, 4, H);
  fillIronRect(W - 4, 0, 4, H);

  // Solid stamped lower steel kickplate (y = 106..124)
  fillIronRect(4, 106, W - 8, 18);
  s.strokeRect(8, 110, W - 16, 10, 19, 39, 29, 255);
  s.strokeRect(9, 111, W - 18, 8, 46, 82, 62, 255);

  // Horizontal crossbars leaving y = 18..66 open for peephole & "福"/"奠" diamond
  fillIronRect(4, 15, W - 8, 3);
  fillIronRect(4, 67, W - 8, 3);
  fillIronRect(4, 92, W - 8, 3);

  // Vertical iron bars (leaving wide 18px center gap x = 23..40 & side couplet gaps x = 4..11, 52..59)
  const barCols = [12, 21, 41, 50];
  for (const bx of barCols) {
    fillIronRect(bx, 4, 2, 102);
  }
  // Center vertical bars ONLY in top transom (y = 4..15) and lower grille (y = 70..106)
  fillIronRect(31, 4, 2, 11);
  fillIronRect(31, 70, 2, 36);

  // Wrought-iron decorative corner brackets around the central viewing window
  const drawScroll = (sx, sy, dx, dy) => {
    for (let i = 0; i < 5; i++) {
      paintIron(sx + dx * i, sy + dy * (4 - i), 6);
      paintIron(sx + dx * i, sy + dy * (5 - i), -4);
    }
  };
  drawScroll(23, 18, 1, 1);
  drawScroll(40, 18, -1, 1);
  drawScroll(23, 66, 1, -1);
  drawScroll(40, 66, -1, -1);

  // Lower wrought-iron diamond lattice (y = 73..89)
  for (const cx of [17, 27, 36, 46]) {
    for (let d = -5; d <= 5; d++) {
      const span = 5 - Math.abs(d);
      paintIron(cx - span, 80 + d, 5);
      paintIron(cx + span, 80 + d, -5);
    }
  }

  // Left-side heavy barrel hinges
  fillIronRect(0, 22, 5, 8);
  fillIronRect(0, 94, 5, 8);

  // Right-side solid steel lock box ("锁盒") + tarnished brass keyhole & handle
  fillIronRect(47, 61, 14, 16);
  s.strokeRect(47, 61, 14, 16, 16, 30, 22, 255);
  // Lever handle
  s.fillRect(44, 66, 9, 3, 96, 102, 98, 255);
  s.fillRect(44, 66, 9, 1, 138, 144, 140, 255);
  // Brass lock cylinder + keyhole slot
  s.fillRect(53, 71, 4, 4, 158, 128, 54, 255);
  s.fillRect(54, 72, 2, 2, 20, 18, 16, 255);

  return s.toTexture({ tileable: false });
}

/**
 * Builds the shared aged dark red-brown wooden door base (`64x128`) before couplets/anomalies.
 *
 * @returns {PixelSurface}
 */
function buildWoodDoorBaseSurface() {
  const W = 64;
  const H = 128;
  const s = new PixelSurface(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Vertical wood grain + subtle plank variation
      const grain = tiledValueNoise(x * 4, y, 16, W * 4, H, 801);
      const streak = tiledHash2D(x, Math.floor(y / 6), W, H, 802);
      const isFrame = x < 4 || x >= W - 4 || y < 4;

      let r = (isFrame ? 56 : 86) + (grain - 0.5) * 18 + (streak - 0.5) * 10;
      let g = (isFrame ? 23 : 36) + (grain - 0.5) * 9 + (streak - 0.5) * 5;
      let b = (isFrame ? 19 : 29) + (grain - 0.5) * 7 + (streak - 0.5) * 4;

      // Bottom floor dust & shoe scuffs
      if (y > 114) {
        const dirt = (y - 114) * 1.9;
        r -= dirt;
        g -= dirt * 0.6;
        b -= dirt * 0.5;
      }

      s.setPixel(x, y, r, g, b);
    }
  }

  // Inner door leaf seam
  s.strokeRect(4, 4, W - 8, H - 4, 34, 13, 11);

  // Recessed upper & lower wooden molding panels
  const drawPanel = (px, py, pw, ph) => {
    s.strokeRect(px, py, pw, ph, 42, 16, 13);
    s.fillRect(px + 1, py + ph - 1, pw - 1, 1, 112, 52, 42);
    s.fillRect(px + pw - 1, py + 1, 1, ph - 1, 108, 49, 40);
    s.strokeRect(px + 2, py + 2, pw - 4, ph - 4, 64, 26, 21);
  };
  drawPanel(12, 16, 40, 52);
  drawPanel(12, 74, 40, 42);

  // Interior brass/iron latch plate on right edge
  s.fillRect(51, 63, 6, 12, 68, 56, 42);
  s.strokeRect(51, 63, 6, 12, 36, 28, 20);
  s.fillRect(53, 67, 2, 4, 22, 18, 15);

  return s;
}

/**
 * Draws spring/funeral couplet scrolls onto a `64x128` wooden door surface.
 */
function drawDoorCouplets(s, { isWhiteFuneral = false } = {}) {
  const paperR = isWhiteFuneral ? 218 : 186;
  const paperG = isWhiteFuneral ? 220 : 36;
  const paperB = isWhiteFuneral ? 213 : 31;

  const inkR = isWhiteFuneral ? 20 : 26;
  const inkG = isWhiteFuneral ? 22 : 16;
  const inkB = isWhiteFuneral ? 20 : 12;

  const rand = mulberry32(isWhiteFuneral ? 99404 : 99101);

  const paintPaperRect = (rx, ry, rw, rh) => {
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const wear = (rand() - 0.5) * 16;
        // Occasional torn edge notch on weathered couplets
        if ((x === rx || x === rx + rw - 1) && rand() > 0.88) continue;
        s.setPixel(x, y, paperR + wear, paperG + wear * 0.6, paperB + wear * 0.6);
      }
    }
  };

  // Top horizontal scroll (横批) + Left & Right vertical couplet scrolls (对联)
  paintPaperRect(18, 6, 28, 7);
  paintPaperRect(4, 20, 7, 68);
  paintPaperRect(53, 20, 7, 68);

  // 4 horizontal glyph blocks on 横批
  for (let i = 0; i < 4; i++) {
    const gx = 20 + i * 6;
    s.fillRect(gx, 8, 4, 1, inkR, inkG, inkB);
    s.fillRect(gx + 1, 9, 2, 3, inkR, inkG, inkB);
    s.fillRect(gx, 11, 4, 1, inkR, inkG, inkB);
  }

  // 7 calligraphic pixel characters down each vertical scroll
  for (let i = 0; i < 7; i++) {
    const gy = 23 + i * 9;
    for (const gx of [5, 54]) {
      s.fillRect(gx, gy, 5, 1, inkR, inkG, inkB);
      s.fillRect(gx + 2, gy + 1, 1, 5, inkR, inkG, inkB);
      s.fillRect(gx + 1, gy + 3, 3, 1, inkR, inkG, inkB);
      if ((i + gx) % 2 === 0) {
        s.setPixel(gx, gy + 5, inkR, inkG, inkB);
        s.setPixel(gx + 4, gy + 5, inkR, inkG, inkB);
      } else {
        s.fillRect(gx + 1, gy + 5, 3, 1, inkR, inkG, inkB);
      }
      if (!isWhiteFuneral && i % 3 === 0) {
        // Subtle gold fleck on red festive paper
        s.setPixel(gx + 4, gy + 1, 218, 168, 58);
      }
    }
  }
}

/**
 * Draws the normal tarnished brass peephole at `(32, 27)`.
 */
function drawNormalPeephole(s) {
  s.fillCircle(32, 27, 3.2, 146, 116, 46);
  s.fillCircle(32, 27, 2.2, 186, 152, 66);
  s.setPixel(31, 25, 224, 196, 108);
  s.fillCircle(32, 27, 1.3, 18, 24, 28);
  s.setPixel(31, 26, 86, 110, 122); // tiny glass glint
}

/**
 * Builds `woodDoorNormal` (64x128): aged dark red-brown wooden door, brass peephole,
 * red diamond "福" character, and red spring couplets.
 *
 * @param {PixelSurface} baseSurface
 * @returns {{ surface: PixelSurface, texture: THREE.CanvasTexture }}
 */
function buildWoodDoorNormal(baseSurface) {
  const s = baseSurface.clone();
  drawDoorCouplets(s, { isWhiteFuneral: false });

  // Red diamond "福" centered at (32, 50)
  s.fillDiamond(32, 51, 13, 38, 14, 12); // subtle shadow
  s.fillDiamond(32, 50, 13, 196, 36, 30);
  // Thin gold inner diamond border
  for (let d = -11; d <= 11; d++) {
    const span = 11 - Math.abs(d);
    s.setPixel(32 - span, 50 + d, 214, 166, 58);
    s.setPixel(32 + span, 50 + d, 214, 166, 58);
  }
  // Crisp 11x11 "福" glyph in black ink with subtle warm gold highlight
  s.drawBitmap(27, 45, GLYPH_FU_11, 24, 12, 10, 1);

  drawNormalPeephole(s);
  return { surface: s, texture: s.toTexture({ tileable: false }) };
}

/**
 * Builds `woodDoorWhiteAnomaly` (64x128): funeral white couplets with black characters
 * + bleeding dark-red "奠" motif.
 *
 * @param {PixelSurface} baseSurface
 * @returns {THREE.CanvasTexture}
 */
function buildWoodDoorWhiteAnomalyTexture(baseSurface) {
  const s = baseSurface.clone();
  drawDoorCouplets(s, { isWhiteFuneral: true });

  // Pallid mourning paper diamond soaked in coagulated blood at (32, 50)
  s.fillDiamond(32, 51, 13, 24, 8, 8);
  s.fillDiamond(32, 50, 13, 212, 208, 198);
  for (let d = -12; d <= 12; d++) {
    const span = 12 - Math.abs(d);
    s.setPixel(32 - span, 50 + d, 38, 34, 34);
    s.setPixel(32 + span, 50 + d, 38, 34, 34);
  }

  // Dark blood seepage stain spreading from lower half of the diamond
  const rand = mulberry32(404666);
  for (let dy = -4; dy <= 13; dy++) {
    for (let dx = -10; dx <= 10; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= 12 && dy + rand() * 5 > 2) {
        s.blendPixel(32 + dx, 50 + dy, 118, 14, 14, 0.55);
      }
    }
  }

  // Bleeding dark-red / black "奠" character (11x11)
  s.drawBitmap(27, 45, GLYPH_DIAN_11, 96, 10, 10, 1);
  // Darker clotted ink core on select strokes
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      if (GLYPH_DIAN_11[r][c] === '#' && (r + c) % 2 === 0) {
        s.setPixel(27 + c, 45 + r, 46, 6, 6);
      }
    }
  }

  // Vertical pixel blood drips oozing down from "奠" diamond onto wood panels
  const drips = [
    { x: 32, y0: 61, len: 31 },
    { x: 28, y0: 58, len: 21 },
    { x: 36, y0: 57, len: 25 },
    { x: 30, y0: 55, len: 14 },
    { x: 25, y0: 54, len: 9 },
  ];
  for (const d of drips) {
    for (let i = 0; i < d.len; i++) {
      const py = d.y0 + i;
      const bright = i < 6 ? 136 : i > d.len - 3 ? 152 : 98;
      s.setPixel(d.x, py, bright, 12, 12);
      if (i < 5) {
        s.blendPixel(d.x + 1, py, 82, 8, 8, 0.6);
      }
    }
  }

  drawNormalPeephole(s);
  return s.toTexture({ tileable: false });
}

/**
 * Builds `woodDoorPeepholeAnomaly` (64x128): normal wooden door with an enlarged uncanny
 * pale bloodshot eyeball staring straight out of the peephole.
 *
 * @param {PixelSurface} normalDoorSurface
 * @returns {THREE.CanvasTexture}
 */
function buildWoodDoorPeepholeAnomalyTexture(normalDoorSurface) {
  const s = normalDoorSurface.clone();

  // Dark sunken socket & warped tarnished brass rim around enlarged peephole at (32, 27)
  s.fillCircle(32, 27, 7.6, 22, 10, 10);
  s.fillCircle(32, 27, 6.8, 124, 96, 40);
  s.fillCircle(32, 27, 5.8, 28, 12, 12);

  // Bulging uncanny pale sclera (almond/fisheye bulge)
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const dist = (dx * dx) / 34 + (dy * dy) / 22;
      if (dist <= 1.0) {
        const edgeShade = dist > 0.72 ? -32 : 0;
        s.setPixel(32 + dx, 27 + dy, 234 + edgeShade, 236 + edgeShade, 228 + edgeShade);
      }
    }
  }

  // Red bloodshot capillaries creeping inward from corners
  const veins = [
    [27, 26], [28, 26], [27, 28], [28, 29],
    [37, 26], [36, 27], [37, 28], [35, 25],
  ];
  for (const [vx, vy] of veins) {
    s.setPixel(vx, vy, 156, 32, 32);
  }

  // Eerie cold iris & dilated pitch-black staring pupil + sharp white wet glint
  s.fillCircle(32, 27, 3.1, 58, 49, 42);
  s.fillCircle(32, 27, 2.0, 8, 8, 10);
  s.setPixel(31, 26, 255, 255, 255);
  s.setPixel(33, 28, 168, 174, 178);

  // Faint fingernail scratch marks below peephole on wood
  s.drawLine(29, 34, 28, 38, 118, 66, 56);
  s.drawLine(35, 34, 36, 37, 118, 66, 56);

  return s.toTexture({ tileable: false });
}

/**
 * Builds `meterBoxExterior` (64x64): weathered gray-green steel electrical box door
 * with latch handle and yellow high-voltage lightning warning symbol.
 *
 * @returns {THREE.CanvasTexture}
 */
function buildMeterBoxExteriorTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nWear = tiledValueNoise(x, y, 16, W, H, 901);
      const grit = tiledHash2D(x, y, W, H, 902);
      const isCabinetRim = x < 3 || x >= W - 3 || y < 3 || y >= H - 3;

      let r = (isCabinetRim ? 58 : 84) + (nWear - 0.5) * 16 + (grit - 0.5) * 9;
      let g = (isCabinetRim ? 70 : 102) + (nWear - 0.5) * 18 + (grit - 0.5) * 10;
      let b = (isCabinetRim ? 64 : 92) + (nWear - 0.5) * 15 + (grit - 0.5) * 9;

      // Rust patches near corners & bottom edge
      if ((y > 54 && nWear > 0.52) || (x < 9 && y > 44 && nWear > 0.58)) {
        r = 108 + (grit - 0.5) * 18;
        g = 62 + (grit - 0.5) * 12;
        b = 38 + (grit - 0.5) * 8;
      }

      s.setPixel(x, y, r, g, b);
    }
  }

  // Recessed door seam + highlight bevel
  s.strokeRect(4, 4, W - 8, H - 8, 34, 42, 38);
  s.fillRect(5, 5, W - 10, 1, 114, 134, 122);
  s.fillRect(5, 5, 1, H - 10, 110, 130, 118);

  // Left barrel hinges
  s.fillRect(3, 12, 3, 7, 64, 58, 52);
  s.fillRect(3, 45, 3, 7, 64, 58, 52);

  // Cooling louver vents near bottom
  for (let vy = 45; vy <= 53; vy += 3) {
    s.fillRect(16, vy, 28, 1, 28, 34, 31);
    s.fillRect(16, vy + 1, 28, 1, 108, 126, 116);
  }

  // Right-side steel pull latch handle + keyhole
  s.fillRect(50, 26, 6, 13, 52, 58, 55);
  s.fillRect(51, 27, 4, 11, 146, 154, 150);
  s.fillRect(51, 27, 4, 1, 192, 198, 195);
  s.fillRect(52, 31, 2, 3, 24, 26, 26);

  // Yellow High-Voltage Warning Triangle ("当心触电") centered around (30, 22)
  const apexX = 30;
  const apexY = 11;
  const triH = 19;
  for (let row = 0; row < triH; row++) {
    const half = Math.floor((row * 11) / (triH - 1));
    const py = apexY + row;
    for (let dx = -half; dx <= half; dx++) {
      const isBorder = row === triH - 1 || Math.abs(dx) === half || Math.abs(dx) === half - 1 && row < 3;
      if (isBorder) {
        s.setPixel(apexX + dx, py, 24, 24, 22);
      } else {
        s.setPixel(apexX + dx, py, 228, 186, 36);
      }
    }
  }
  s.setPixel(apexX, apexY, 24, 24, 22);

  // Crisp jagged high-voltage lightning bolt inside triangle
  s.drawLine(31, 15, 28, 21, 20, 20, 18);
  s.drawLine(32, 15, 29, 21, 20, 20, 18);
  s.drawLine(28, 21, 32, 21, 20, 20, 18);
  s.drawLine(32, 21, 29, 27, 20, 20, 18);
  s.setPixel(28, 26, 20, 20, 18);
  s.setPixel(30, 26, 20, 20, 18);

  // Red stenciled warning bar below triangle
  for (let i = 0; i < 4; i++) {
    s.fillRect(19 + i * 6, 34, 4, 4, 168, 36, 32);
    s.setPixel(20 + i * 6, 35, 92, 108, 98);
  }

  return s.toTexture({ tileable: false });
}

/**
 * Builds `noticeNormal` (64x64): aged red paper corridor notice with black text lines
 * and official red square stamp.
 *
 * @returns {THREE.CanvasTexture}
 */
function buildNoticeNormalTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);
  const rand = mulberry32(19991101);

  // Thin aged plaster margin on outer 2px + dusty faded red paper sheet
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const edge = x < 2 || x >= W - 2 || y < 2 || y >= H - 2;
      if (edge) {
        s.setPixel(x, y, 162, 154, 130);
        continue;
      }
      const nPaper = tiledValueNoise(x, y, 16, W, H, 1001);
      const fiber = (rand() - 0.5) * 12;
      // Faded rose/salmon 1990s dyed notice paper so both black ink & vermilion red seal pop
      const r = 192 + (nPaper - 0.5) * 18 + fiber;
      const g = 92 + (nPaper - 0.5) * 14 + fiber * 0.6;
      const b = 86 + (nPaper - 0.5) * 14 + fiber * 0.6;
      s.setPixel(x, y, r, g, b);
    }
  }

  // Slight dark shadow along bottom/right paper edge
  s.fillRect(3, H - 3, W - 5, 1, 112, 68, 62);
  s.fillRect(W - 3, 3, 1, H - 5, 112, 68, 62);

  // Header "通知" centered at top
  s.drawBitmap(21, 6, GLYPHS_NOTICE_9[0], 24, 18, 18, 1);
  s.drawBitmap(34, 6, GLYPHS_NOTICE_9[1], 24, 18, 18, 1);
  s.fillRect(14, 17, 36, 1, 36, 22, 22);

  // Neat Chinese indented paragraph text lines (first line indented by 4px)
  const lineSpecs = [
    { x: 12, y: 21, w: 43 },
    { x: 8, y: 26, w: 47 },
    { x: 8, y: 31, w: 46 },
    { x: 8, y: 36, w: 44 },
    { x: 8, y: 41, w: 28 },
  ];
  for (const ln of lineSpecs) {
    let cx = ln.x;
    while (cx < ln.x + ln.w) {
      const seg = 2 + Math.floor(rand() * 3);
      s.fillRect(cx, ln.y, Math.min(seg, ln.x + ln.w - cx), 2, 26, 20, 20);
      if (rand() > 0.4) {
        s.setPixel(cx + 1, ln.y - 1, 34, 24, 24);
      }
      cx += seg + 1;
    }
  }

  // Date & unit signature line at bottom-right
  drawMiniText(s, 34, 53, '99-11', 28, 20, 20, 1);

  // Vivid cinnabar-red official square stamp ("红色方印") overlapping signature
  const sx = 39;
  const sy = 41;
  s.strokeRect(sx, sy, 15, 15, 228, 22, 18);
  s.strokeRect(sx + 1, sy + 1, 13, 13, 218, 24, 20);
  // Internal seal-script pixel lattice
  for (let ry = sy + 3; ry < sy + 12; ry += 2) {
    for (let rx = sx + 3; rx < sx + 12; rx += 2) {
      if ((rx + ry) % 4 !== 0) {
        s.fillRect(rx, ry, 2, 1, 226, 22, 18);
      }
    }
  }
  s.fillRect(sx + 7, sy + 3, 1, 9, 228, 22, 18);

  return s.toTexture({ tileable: false });
}

/**
 * Builds `noticeFakeBlackStamp` (64x64): bright blood-red tampered notice with crooked text
 * and smeared BLACK square stamp (Rule #6 anomaly).
 *
 * @returns {THREE.CanvasTexture}
 */
function buildNoticeFakeBlackStampTexture() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);
  const rand = mulberry32(404999);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x < 2 || x >= W - 2 || y < 2 || y >= H - 2) {
        s.setPixel(x, y, 132, 124, 104);
        continue;
      }
      const nBlood = tiledValueNoise(x, y, 8, W, H, 1101);
      const fiber = (rand() - 0.5) * 14;
      // Vivid fresh blood-red tampered paper with dark wet clots
      const clot = nBlood > 0.66 ? 0.68 : 1.0;
      s.setPixel(x, y, (178 + fiber) * clot, (20 + fiber * 0.25) * clot, (20 + fiber * 0.25) * clot);
    }
  }

  // Slightly skewed header "通知"
  s.drawBitmap(20, 5, GLYPHS_NOTICE_9[0], 10, 8, 8, 1);
  s.drawBitmap(34, 7, GLYPHS_NOTICE_9[1], 10, 8, 8, 1);
  s.drawLine(12, 16, 52, 18, 12, 8, 8);

  // Crooked, slanting tampered black text rows + frantic scratch-outs
  for (let row = 0; row < 5; row++) {
    const baseY = 21 + row * 5;
    const slant = row % 2 === 0 ? 1 : -1;
    let cx = 8;
    const maxX = row === 4 ? 35 : 54;
    while (cx < maxX) {
      const seg = 2 + Math.floor(rand() * 4);
      const py = baseY + Math.round(((cx - 8) / 42) * slant * 2) + (rand() > 0.75 ? 1 : 0);
      s.fillRect(cx, py, Math.min(seg, maxX - cx), 2, 10, 8, 8);
      cx += seg + 1;
    }
  }
  // Frantic diagonal scratch line over rule text
  s.drawLine(14, 29, 44, 32, 8, 6, 6);

  // Heavily inked, crooked & smeared BLACK square stamp ("黑色方印")
  const sx = 37;
  const sy = 39;
  s.strokeRect(sx, sy, 16, 16, 8, 8, 8);
  s.strokeRect(sx + 1, sy + 1, 14, 14, 14, 12, 12);
  // Offset double-stamp ghost & heavy black ink smear
  s.strokeRect(sx + 2, sy + 2, 15, 15, 22, 16, 16);
  for (let ry = sy + 3; ry < sy + 14; ry++) {
    for (let rx = sx + 3; rx < sx + 14; rx++) {
      if (rand() > 0.36) {
        s.setPixel(rx, ry, 10, 8, 8);
      }
    }
  }
  // Downward smeared ink streaks & thumb smudge
  for (let dx = 0; dx < 14; dx++) {
    const smearLen = 2 + Math.floor(rand() * 6);
    for (let dy = 0; dy < smearLen; dy++) {
      s.blendPixel(sx + 2 + dx, sy + 15 + dy, 8, 8, 8, 0.8 - dy * 0.12);
    }
  }

  return s.toTexture({ tileable: false });
}

/**
 * Helper to draw a retro poster character head & torso for `posterNormal`.
 */
function drawPosterPerson(s, { cx, headY, headR, shirtColor, hairColor, scarf = false }) {
  // Shoulders / torso
  for (let dy = 0; dy < 18; dy++) {
    const halfW = Math.min(11, headR + 2 + Math.floor(dy * 0.45));
    s.fillRect(cx - halfW, headY + headR + dy, halfW * 2 + 1, 1, shirtColor[0], shirtColor[1], shirtColor[2]);
  }
  // White collar V-neck
  s.fillRect(cx - 2, headY + headR, 5, 3, 238, 234, 222);
  if (scarf) {
    // Red pioneer scarf ("红领巾") on child
    s.drawLine(cx - 3, headY + headR + 1, cx, headY + headR + 6, 198, 32, 28);
    s.drawLine(cx + 3, headY + headR + 1, cx, headY + headR + 6, 198, 32, 28);
    s.fillRect(cx - 1, headY + headR + 3, 3, 5, 198, 32, 28);
  }
  // Neck + warm skin face
  s.fillRect(cx - 2, headY + headR - 1, 5, 3, 224, 176, 140);
  s.fillCircle(cx, headY, headR, 236, 192, 156);
  // Hair cap
  for (let dy = -headR - 1; dy <= -1; dy++) {
    for (let dx = -headR; dx <= headR; dx++) {
      if (dx * dx + dy * dy <= (headR + 0.6) * (headR + 0.6)) {
        if (dy < -2 || Math.abs(dx) >= headR - 1) {
          s.setPixel(cx + dx, headY + dy, hairColor[0], hairColor[1], hairColor[2]);
        }
      }
    }
  }
  // Wholesome retro pixel eyes, rosy cheeks & smile
  s.setPixel(cx - 2, headY - 1, 28, 22, 20);
  s.setPixel(cx + 2, headY - 1, 28, 22, 20);
  s.setPixel(cx - 3, headY + 1, 226, 138, 122);
  s.setPixel(cx + 3, headY + 1, 226, 138, 122);
  s.fillRect(cx - 1, headY + 2, 3, 1, 168, 62, 54);
}

/**
 * Builds `posterNormal` (64x64): retro "安全用电" pixel family safety poster.
 *
 * @returns {{ surface: PixelSurface, texture: THREE.CanvasTexture }}
 */
function buildPosterNormal() {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H);

  // Cream poster paper border + red inner frame
  s.fillRect(0, 0, W, H, 222, 214, 190);
  s.strokeRect(2, 2, W - 4, H - 4, 184, 42, 34);

  // Retro teal-green & warm yellow radiant background inside poster
  for (let y = 16; y < 56; y++) {
    for (let x = 4; x < 60; x++) {
      const dx = x - 32;
      const dy = y - 28;
      const angle = Math.atan2(dy, dx);
      const ray = Math.floor(((angle + Math.PI) / (Math.PI / 6))) % 2 === 0;
      if (ray) {
        s.setPixel(x, y, 126, 174, 162);
      } else {
        s.setPixel(x, y, 108, 158, 148);
      }
    }
  }

  // Top red banner + crisp 9x9 "安全用电" yellow pixel headline
  s.fillRect(3, 3, W - 6, 13, 188, 38, 32);
  for (let i = 0; i < 4; i++) {
    s.drawBitmap(8 + i * 12, 5, GLYPHS_POSTER_9[i], 244, 218, 92, 1);
  }

  // Retro family of three: Father (left), Mother (right), Child (front center)
  drawPosterPerson(s, {
    cx: 17,
    headY: 31,
    headR: 6,
    shirtColor: [44, 86, 138],
    hairColor: [32, 28, 28],
  });
  drawPosterPerson(s, {
    cx: 47,
    headY: 32,
    headR: 6,
    shirtColor: [164, 52, 58],
    hairColor: [36, 26, 24],
  });
  drawPosterPerson(s, {
    cx: 32,
    headY: 39,
    headR: 5,
    shirtColor: [224, 186, 68],
    hairColor: [30, 26, 26],
    scarf: true,
  });

  // Bottom slogan footer bar
  s.fillRect(3, 55, W - 6, 6, 232, 224, 200);
  for (let x = 10; x < 54; x += 5) {
    s.fillRect(x, 57, 3, 2, 178, 38, 32);
  }

  return { surface: s, texture: s.toTexture({ tileable: false }) };
}

/**
 * Builds `posterBurnedAnomaly` (64x64): same safety poster with all three faces burned
 * into dark hollow scorched voids.
 *
 * @param {PixelSurface} normalPosterSurface
 * @returns {THREE.CanvasTexture}
 */
function buildPosterBurnedAnomalyTexture(normalPosterSurface) {
  const s = normalPosterSurface.clone();
  const rand = mulberry32(404555);

  // Smoke & heat yellowing across the poster
  s.multiplyRect(0, 0, 64, 64, 0.86, 0.80, 0.72);

  // Charred paper burn eating into bottom-right corner
  for (let y = 48; y < 64; y++) {
    for (let x = 48; x < 64; x++) {
      if ((x - 48) + (y - 48) + rand() * 5 > 13) {
        s.setPixel(x, y, 22, 18, 16);
      } else if ((x - 48) + (y - 48) > 10) {
        s.setPixel(x, y, 76, 42, 22);
      }
    }
  }

  // Burn each family member's face into a crooked, sunken pitch-black hollow void
  const burnTargets = [
    { cx: 18, cy: 31, rx: 5.5, ry: 6.5 },
    { cx: 46, cy: 32, rx: 5.5, ry: 6.5 },
    { cx: 32, cy: 39, rx: 4.8, ry: 5.6 },
  ];

  for (const t of burnTargets) {
    for (let dy = -9; dy <= 11; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        // Slight diagonal neck/head twist skew
        const sx = dx - dy * 0.18;
        const dist = (sx * sx) / (t.rx * t.rx) + (dy * dy) / (t.ry * t.ry) + (rand() - 0.5) * 0.28;
        if (dist < 0.78) {
          // Hollow charred black void
          s.setPixel(t.cx + dx, t.cy + dy, 8, 6, 6);
        } else if (dist < 1.08) {
          // Blistered dark brown/ember scorch rim
          s.setPixel(t.cx + dx, t.cy + dy, 48, 24, 14);
        } else if (dist < 1.32) {
          s.blendPixel(t.cx + dx, t.cy + dy, 28, 16, 10, 0.55);
        }
      }
    }
    // Ash streaks running down onto shirt collars
    for (let i = 0; i < 8; i++) {
      s.blendPixel(t.cx - 1 + (i % 2), t.cy + Math.ceil(t.ry) + i, 16, 12, 12, 0.75 - i * 0.08);
    }
  }

  return s.toTexture({ tileable: false });
}

/**
 * Builds a `64x64` transparent stencil red spray-paint floor sign texture (`1F`..`7F`,
 * or `444F` / `死` when corrupted). Uses stippled opaque spray droplets (`alpha = 255`)
 * so it renders cleanly with both `alphaTest` and standard `transparent` materials.
 *
 * @param {number | string} floorNumber - Floor number (e.g. `1`..`7`).
 * @param {boolean | '444F' | '死'} [corrupted=false] - Whether to render corrupted anomaly text.
 * @returns {THREE.CanvasTexture}
 */
function buildFloorSignTexture(floorNumber, corrupted = false) {
  const W = 64;
  const H = 64;
  const s = new PixelSurface(W, H); // Transparent rgba(0,0,0,0)

  const rawFloor = String(floorNumber ?? '1').trim().toUpperCase();
  const cleanDigits = rawFloor.endsWith('F') ? rawFloor.slice(0, -1) : rawFloor;
  const seedBase = (cleanDigits.charCodeAt(0) || 49) * 977 + (corrupted ? 40400 : 100);
  const rand = mulberry32(seedBase);

  // Paint helper with spray-paint texture variation & opaque stippled overspray mist
  const sprayDot = (x, y, dark = false) => {
    const shade = (rand() - 0.5) * 24;
    const r = (dark ? 136 : 184) + shade;
    const g = (dark ? 12 : 22) + shade * 0.2;
    const b = (dark ? 12 : 20) + shade * 0.2;
    s.setPixel(x, y, r, g, b, 255);
  };

  if (!corrupted) {
    const label = `${cleanDigits || '1'}F`;
    const scale = label.length <= 2 ? 2 : 1;
    const charW = 8 * scale;
    const charH = 14 * scale;
    const gap = scale * 2;
    const totalW = label.length * charW + (label.length - 1) * gap;
    const startX = Math.floor((W - totalW) / 2);
    const startY = Math.floor((H - charH) / 2) - 2;

    for (let i = 0; i < label.length; i++) {
      const glyph = STENCIL_8X14[label[i]] || STENCIL_8X14['1'];
      const gx = startX + i * (charW + gap);
      for (let r = 0; r < glyph.length; r++) {
        for (let c = 0; c < glyph[r].length; c++) {
          if (glyph[r][c] === '#') {
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                sprayDot(gx + c * scale + sx, startY + r * scale + sy, false);
              }
            }
            // Overspray stipple around stencil edges
            if (rand() > 0.72) {
              const ox = gx + c * scale + Math.floor((rand() - 0.5) * 5);
              const oy = startY + r * scale + Math.floor((rand() - 0.5) * 5);
              sprayDot(ox, oy, true);
            }
          }
        }
      }
    }

    // Subtle vertical spray-paint drips under stencil bottom
    for (let d = 0; d < 3; d++) {
      const dx = startX + 5 + Math.floor(rand() * Math.max(8, totalW - 10));
      const dripLen = 3 + Math.floor(rand() * 7);
      for (let dy = 0; dy < dripLen; dy++) {
        sprayDot(dx, startY + charH - 2 + dy, dy > dripLen - 3);
      }
    }
  } else {
    const numericFloor = Number.parseInt(cleanDigits, 10);
    const useSiGlyph =
      corrupted === '死' ||
      (corrupted !== '444F' && Number.isFinite(numericFloor) && numericFloor !== 4 && numericFloor % 2 === 1);

    if (useSiGlyph) {
      // Corrupted jagged blood-red spray-painted "死" with heavy running drips
      const startX = 16;
      const startY = 12;
      for (let r = 0; r < GLYPH_SI_16.length; r++) {
        const rowJitter = r % 5 === 0 ? 1 : 0;
        for (let c = 0; c < GLYPH_SI_16[r].length; c++) {
          if (GLYPH_SI_16[r][c] === '#') {
            for (let sy = 0; sy < 2; sy++) {
              for (let sx = 0; sx < 2; sx++) {
                sprayDot(startX + c * 2 + sx + rowJitter, startY + r * 2 + sy, (r + c) % 3 === 0);
              }
            }
            if (rand() > 0.58) {
              sprayDot(
                startX + c * 2 + Math.floor((rand() - 0.5) * 7),
                startY + r * 2 + Math.floor((rand() - 0.5) * 7),
                true
              );
            }
          }
        }
      }
      // Long blood-paint drips down to bottom edge
      for (const [dx, y0, len] of [
        [21, 37, 24],
        [35, 38, 22],
        [45, 39, 19],
        [29, 36, 14],
      ]) {
        for (let i = 0; i < len; i++) {
          sprayDot(dx, y0 + i, i % 2 === 0);
        }
      }
    } else {
      // Corrupted skewed/overlapping "444F" stencil with heavy blood splatters
      const chars = ['4', '4', '4', 'F'];
      const offsets = [
        [5, 16],
        [18, 19],
        [31, 14],
        [45, 18],
      ];
      for (let i = 0; i < chars.length; i++) {
        const glyph = STENCIL_8X14[chars[i]];
        const [gx, gy] = offsets[i];
        for (let r = 0; r < glyph.length; r++) {
          for (let c = 0; c < glyph[r].length; c++) {
            if (glyph[r][c] === '#') {
              // 1.5x bold ragged stencil stroke
              const px = gx + Math.floor(c * 1.5);
              const py = gy + Math.floor(r * 1.7);
              sprayDot(px, py, i === 1);
              sprayDot(px + 1, py, false);
              sprayDot(px, py + 1, true);
              if (rand() > 0.64) {
                sprayDot(px + Math.floor((rand() - 0.5) * 6), py + Math.floor((rand() - 0.5) * 6), true);
              }
            }
          }
        }
      }
      for (const [dx, y0, len] of [
        [13, 39, 21],
        [26, 42, 19],
        [39, 37, 24],
        [47, 41, 16],
      ]) {
        for (let i = 0; i < len; i++) {
          sprayDot(dx, y0 + i, i > 6);
        }
      }
    }
  }

  return s.toTexture({ tileable: false });
}

// ============================================================================
// Public Export 1: createTextureSet()
// ============================================================================

/**
 * Generates the complete set of procedural 1999 Chinese hallway pixel-art `THREE.CanvasTexture`
 * assets, plus a cached `floorSign(floorNumber, corrupted)` factory and `dispose()` helper.
 *
 * @returns {{
 *   wallUpper: THREE.CanvasTexture,
 *   wallWithAds: THREE.CanvasTexture,
 *   wallLowerGreen: THREE.CanvasTexture,
 *   floorTerrazzo: THREE.CanvasTexture,
 *   ceilingPlaster: THREE.CanvasTexture,
 *   ironGateDoor: THREE.CanvasTexture,
 *   woodDoorNormal: THREE.CanvasTexture,
 *   woodDoorWhiteAnomaly: THREE.CanvasTexture,
 *   woodDoorPeepholeAnomaly: THREE.CanvasTexture,
 *   meterBoxExterior: THREE.CanvasTexture,
 *   noticeNormal: THREE.CanvasTexture,
 *   noticeFakeBlackStamp: THREE.CanvasTexture,
 *   posterNormal: THREE.CanvasTexture,
 *   posterBurnedAnomaly: THREE.CanvasTexture,
 *   floorSign: (floorNumber: number | string, corrupted?: boolean | '444F' | '死') => THREE.CanvasTexture,
 *   dispose: () => void
 * }}
 */
export function createTextureSet() {
  const wallUpperSurface = buildWallUpperSurface();
  const wallUpper = wallUpperSurface.toTexture({ tileable: true });
  const wallWithAds = buildWallWithAdsTexture(wallUpperSurface);
  const wallLowerGreen = buildWallLowerGreenTexture();
  const floorTerrazzo = buildFloorTerrazzoTexture();
  const ceilingPlaster = buildCeilingPlasterTexture();

  const ironGateDoor = buildIronGateDoorTexture();
  const woodDoorBase = buildWoodDoorBaseSurface();
  const { surface: normalDoorSurface, texture: woodDoorNormal } = buildWoodDoorNormal(woodDoorBase);
  const woodDoorWhiteAnomaly = buildWoodDoorWhiteAnomalyTexture(woodDoorBase);
  const woodDoorPeepholeAnomaly = buildWoodDoorPeepholeAnomalyTexture(normalDoorSurface);

  const meterBoxExterior = buildMeterBoxExteriorTexture();
  const noticeNormal = buildNoticeNormalTexture();
  const noticeFakeBlackStamp = buildNoticeFakeBlackStampTexture();

  const { surface: normalPosterSurface, texture: posterNormal } = buildPosterNormal();
  const posterBurnedAnomaly = buildPosterBurnedAnomalyTexture(normalPosterSurface);

  /** @type {Map<string, THREE.CanvasTexture>} */
  const floorSignCache = new Map();

  /**
   * Returns a cached 64x64 transparent stencil red spray-paint texture (`1F`..`7F`,
   * or `444F`/`死` when `corrupted` is truthy).
   *
   * @param {number | string} floorNumber
   * @param {boolean | '444F' | '死'} [corrupted=false]
   * @returns {THREE.CanvasTexture}
   */
  function floorSign(floorNumber, corrupted = false) {
    const key = `${floorNumber}_${corrupted}`;
    let tex = floorSignCache.get(key);
    if (!tex) {
      tex = buildFloorSignTexture(floorNumber, corrupted);
      floorSignCache.set(key, tex);
    }
    return tex;
  }

  const staticTextures = [
    wallUpper,
    wallWithAds,
    wallLowerGreen,
    floorTerrazzo,
    ceilingPlaster,
    ironGateDoor,
    woodDoorNormal,
    woodDoorWhiteAnomaly,
    woodDoorPeepholeAnomaly,
    meterBoxExterior,
    noticeNormal,
    noticeFakeBlackStamp,
    posterNormal,
    posterBurnedAnomaly,
  ];

  /**
   * Disposes all static textures in this texture set as well as any `floorSign` textures
   * created through it.
   */
  function dispose() {
    for (const tex of staticTextures) {
      tex.dispose();
    }
    for (const tex of floorSignCache.values()) {
      tex.dispose();
    }
    floorSignCache.clear();
  }

  return {
    wallUpper,
    wallWithAds,
    wallLowerGreen,
    floorTerrazzo,
    ceilingPlaster,
    ironGateDoor,
    woodDoorNormal,
    woodDoorWhiteAnomaly,
    woodDoorPeepholeAnomaly,
    meterBoxExterior,
    noticeNormal,
    noticeFakeBlackStamp,
    posterNormal,
    posterBurnedAnomaly,
    floorSign,
    dispose,
  };
}

// ============================================================================
// Public Export 2: DynamicMeterTexture (128x128 Live Mechanical Watt-Hour Meter)
// ============================================================================

const VALID_METER_MODES = new Set([
  'normal',
  'fast_spark',
  'reverse_ash',
  'blackout_red',
  'blackout_off',
]);

/**
 * Dynamic 128x128 procedural `THREE.CanvasTexture` simulating a 1990s Chinese DD862
 * black bakelite mechanical induction electric meter with:
 * - Unit label plaque (`01`..`04`)
 * - 5-digit rolling mechanical drum counter (4 black integer digits + 1 red decimal digit)
 * - Horizontal viewing slot with 3D-foreshortened spinning silver aluminum disc + red marker tick
 * - Status power LED & mode-driven horror anomalies (`normal`, `fast_spark`, `reverse_ash`,
 *   `blackout_red`, `blackout_off`).
 */
export class DynamicMeterTexture {
  /**
   * @param {object} [options]
   * @param {string | number} [options.unitLabel='01'] - Household unit plaque (`'01'`..`'04'`).
   * @param {'normal' | 'fast_spark' | 'reverse_ash' | 'blackout_red' | 'blackout_off'} [options.mode='normal']
   * @param {number} [options.initialReading=1042.5] - Initial kWh counter reading.
   */
  constructor({ unitLabel = '01', mode = 'normal', initialReading = 1042.5 } = {}) {
    this.width = 128;
    this.height = 128;
    this.unitLabel = String(unitLabel).padStart(2, '0').slice(0, 4);
    this.mode = VALID_METER_MODES.has(mode) ? mode : 'normal';

    this.normalReading = Number.isFinite(initialReading) ? Math.max(0, initialReading) : 1042.5;
    this.reading = this.normalReading;

    this.discAngle = (parseInt(this.unitLabel, 10) || 1) * 1.17;
    this.elapsed = 0;
    this._redrawAccumulator = 0;
    this._sparkSeed = 1337;

    this.canvas = createPixelCanvas(this.width, this.height);
    this._ctx = this.canvas.getContext('2d');
    this._ctx.imageSmoothingEnabled = false;
    this._imageData = this._ctx.createImageData(this.width, this.height);

    this._workSurface = new PixelSurface(this.width, this.height);
    this._baseSurface = this._buildStaticMeterBase();

    this.texture = configurePixelTexture(this.canvas, { tileable: false });
    this._redraw();
  }

  /**
   * Switches the electric meter anomaly/lighting mode and immediately updates the texture.
   *
   * @param {'normal' | 'fast_spark' | 'reverse_ash' | 'blackout_red' | 'blackout_off'} mode
   */
  setMode(mode) {
    const nextMode = VALID_METER_MODES.has(mode) ? mode : 'normal';
    this.mode = nextMode;
    this._redrawAccumulator = 0;
    this._redraw();
  }

  /**
   * Advances disc rotation, counter roll, and spark/LED animations, redrawing the 128x128
   * canvas throttled to ~20fps (`0.05s` interval) and marking `this.texture.needsUpdate = true`.
   *
   * @param {number} dt - Delta time in seconds.
   */
  update(dt) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0.016;
    this.elapsed += safeDt;

    switch (this.mode) {
      case 'normal':
        this.discAngle += safeDt * 1.15;
        this.normalReading = (this.normalReading + safeDt * 0.025) % 10000;
        this.reading = this.normalReading;
        break;
      case 'fast_spark':
        this.discAngle += safeDt * 25.0;
        this.reading = 404.4;
        break;
      case 'reverse_ash':
        this.discAngle -= safeDt * 4.6;
        this.normalReading = (this.normalReading - safeDt * 0.12 + 10000) % 10000;
        this.reading = this.normalReading;
        break;
      case 'blackout_red':
      case 'blackout_off':
        this.reading = this.normalReading;
        break;
    }

    this._redrawAccumulator += safeDt;
    if (this._redrawAccumulator >= 0.05) {
      this._redrawAccumulator %= 0.05;
      this._redraw();
    }
  }

  /**
   * Disposes the underlying `THREE.CanvasTexture`.
   */
  dispose() {
    if (this.texture) {
      this.texture.dispose();
    }
  }

  /**
   * Pre-renders the static 128x128 black bakelite casing, unit plaque, faceplate, counter frame,
   * and terminal block once so runtime 20fps updates require only a fast buffer copy + dynamic parts.
   *
   * @private
   * @returns {PixelSurface}
   */
  _buildStaticMeterBase() {
    const W = this.width;
    const H = this.height;
    const s = new PixelSurface(W, H);

    // Molded black-brown phenolic bakelite body ("老式黑色胶木机械电表")
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const edgeDist = Math.min(x, W - 1 - x, y, H - 1 - y);
        const grain = tiledHash2D(x, y, W, H, 1201);
        if (edgeDist < 2) {
          s.setPixel(x, y, 10, 10, 12);
          continue;
        }
        // Subtle vertical bakelite ribbing on side flanks
        const rib = (x < 11 || x > W - 12) && x % 3 === 0 ? 5 : 0;
        const sheen = y < 10 ? (10 - y) * 1.1 : 0;
        const v = 22 + rib + sheen + (grain - 0.5) * 6;
        s.setPixel(x, y, v, v, v + 2);
      }
    }

    // Outer chamfer highlight
    s.strokeRect(2, 2, W - 4, H - 4, 44, 45, 49);
    s.strokeRect(3, 3, W - 6, H - 6, 16, 16, 18);

    // Top Header Zone: High-contrast enamel Unit Label Plaque ('01'..'04' + '户')
    s.fillRect(12, 7, 50, 18, 224, 218, 202);
    s.strokeRect(12, 7, 50, 18, 152, 34, 30);
    // Plaque mounting rivets
    s.setPixel(14, 16, 78, 76, 72);
    s.setPixel(59, 16, 78, 76, 72);

    // Draw bold 7x11 unit digits ('01'..'04') + '户'
    let labelX = 18;
    for (let i = 0; i < Math.min(this.unitLabel.length, 3); i++) {
      const ch = this.unitLabel[i];
      const glyph = DIGITS_7X11[ch] || DIGITS_7X11['0'];
      s.drawBitmap(labelX, 10, glyph, 20, 20, 22, 1);
      labelX += 9;
    }
    if (this.unitLabel.length <= 2) {
      s.drawBitmap(46, 12, GLYPH_HU_7, 164, 32, 28, 1);
    }

    // Top-right model markings + recessed chrome bezel for Status LED at (104, 16)
    drawMiniText(s, 67, 10, 'DD862', 158, 162, 164, 1);
    drawMiniText(s, 67, 18, '220V', 124, 128, 130, 1);
    s.fillCircle(106, 16, 6.2, 58, 62, 66);
    s.fillCircle(106, 16, 4.8, 18, 20, 22);

    // Recessed Glass Window & Brushed Dark Aluminum Faceplate (x = 12..115, y = 28..100)
    s.strokeRect(11, 27, 106, 74, 10, 11, 13);
    for (let y = 28; y < 100; y++) {
      for (let x = 12; x < 116; x++) {
        const brush = (tiledHash2D(Math.floor(x / 4), y, 32, 128, 1205) - 0.5) * 7;
        s.setPixel(x, y, 42 + brush, 46 + brush, 49 + brush);
      }
    }
    s.strokeRect(14, 30, 100, 68, 118, 124, 128);

    // 5-Digit Counter Window Bezel (x = 20..107, y = 35..57) + "kWh" label
    s.fillRect(20, 35, 88, 22, 74, 80, 84);
    s.strokeRect(20, 35, 88, 22, 18, 20, 22);
    // Red border accent around the rightmost fractional decimal drum
    s.strokeRect(89, 36, 17, 20, 188, 36, 32);
    // White decimal point between 4th and 5th drum
    s.fillRect(86, 51, 2, 2, 238, 236, 228);

    drawMiniText(s, 54, 59, 'kWh', 208, 212, 214, 1);

    // Horizontal Rotor Disc Viewing Slot Frame (x = 18..109, y = 66..84)
    s.strokeRect(18, 66, 92, 18, 108, 114, 118);
    s.fillRect(19, 67, 90, 16, 9, 10, 12);

    // Red directional arrow & nameplate specs under disc slot
    s.fillRect(48, 88, 30, 1, 192, 42, 36);
    s.setPixel(76, 87, 192, 42, 36);
    s.setPixel(76, 89, 192, 42, 36);
    drawMiniText(s, 26, 91, '50Hz', 148, 152, 154, 1);
    drawMiniText(s, 84, 91, '10A', 148, 152, 154, 1);

    // Bottom Lead-Sealed Bakelite Terminal Cover (y = 104..123)
    s.fillRect(16, 104, 96, 19, 18, 18, 21);
    s.strokeRect(16, 104, 96, 19, 36, 37, 41);
    // Two brass terminal screws + lead seal ("铅封")
    for (const sx of [32, 96]) {
      s.fillCircle(sx, 113, 3.2, 146, 118, 52);
      s.drawLine(sx - 2, 113, sx + 2, 113, 34, 26, 14);
    }
    s.drawLine(35, 113, 64, 118, 112, 116, 120);
    s.fillCircle(64, 118, 2.5, 128, 132, 136);

    return s;
  }

  /**
   * Renders the 5 rolling mechanical counter drums (4 black integer + 1 red decimal).
   *
   * @private
   * @param {PixelSurface} s
   */
  _drawCounterDrums(s) {
    const val = ((this.reading % 10000) + 10000) % 10000;
    const tenthsTotal = val * 10;
    const tenthInt = Math.floor(tenthsTotal);
    const frac = tenthsTotal - tenthInt;

    const padded = String(tenthInt % 100000).padStart(5, '0');
    const drumXs = [23, 39, 55, 71, 91];

    for (let i = 0; i < 5; i++) {
      const isDecimal = i === 4;
      const dx = drumXs[i];
      const dy = 38;
      const dw = 13;
      const dh = 16;

      // Drum background with cylindrical top/bottom shading
      for (let row = 0; row < dh; row++) {
        const shade = row < 3 || row > dh - 4 ? 0.68 : 1.0;
        if (isDecimal) {
          s.fillRect(dx, dy + row, dw, 1, 178 * shade, 28 * shade, 26 * shade);
        } else {
          s.fillRect(dx, dy + row, dw, 1, 20 * shade, 22 * shade, 25 * shade);
        }
      }

      const digitChar = padded[i];
      const glyph = DIGITS_7X11[digitChar] || DIGITS_7X11['0'];

      if (isDecimal) {
        // Smooth pixel-stepped vertical drum rolling on the red tenths wheel + tick marks
        const scrollPx =
          this.mode === 'fast_spark'
            ? Math.round(Math.sin(this.elapsed * 38) * 1.5)
            : Math.round(frac * 12);
        const nextChar = String((parseInt(digitChar, 10) + 1) % 10);
        const nextGlyph = DIGITS_7X11[nextChar];

        this._plotClippedGlyph(s, dx + 2, dy + 3 - scrollPx, glyph, dy, dy + dh, 244, 240, 230);
        if (scrollPx > 2) {
          this._plotClippedGlyph(s, dx + 2, dy + 15 - scrollPx, nextGlyph, dy, dy + dh, 244, 240, 230);
        }
        // Graduated tenth ticks on right edge of red drum
        for (let t = 0; t < dh; t += 3) {
          s.fillRect(dx + dw - 2, dy + ((t + scrollPx) % dh), 2, 1, 240, 228, 214);
        }
      } else {
        this._plotClippedGlyph(s, dx + 3, dy + 3, glyph, dy, dy + dh, 236, 234, 224);
      }
    }
  }

  /**
   * Clips a 7x11 digit glyph vertically inside `[minY, maxY)` of a rolling counter window.
   * @private
   */
  _plotClippedGlyph(s, x, y, rows, minY, maxY, r, g, b) {
    for (let row = 0; row < rows.length; row++) {
      const py = y + row;
      if (py < minY || py >= maxY) continue;
      const line = rows[row];
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '#') {
          s.setPixel(x + col, py, r, g, b);
        }
      }
    }
  }

  /**
   * Renders the 3D-projected horizontal spinning silver aluminum disc and its red calibration
   * stripe inside the recessed viewing slot (`x = 22..105, y = 71..79`).
   *
   * @private
   * @param {PixelSurface} s
   */
  _drawSpinningDisc(s) {
    const cx = 64;
    const radius = 41;
    const discY = 72;
    const discH = 6;

    // Central vertical rotor spindle shaft visible inside slot above & below disc
    s.fillRect(cx - 1, 68, 3, 14, 96, 102, 108);
    s.fillRect(cx, 68, 1, 14, 158, 166, 172);

    // Cylindrical metallic silver disc rim
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = dx / radius;
      const cosProfile = Math.sqrt(Math.max(0, 1 - nx * nx));
      const baseLum = 104 + cosProfile * 116;
      s.fillRect(cx + dx, discY, 1, discH, baseLum * 0.96, baseLum * 0.99, baseLum);
      s.setPixel(cx + dx, discY, baseLum * 1.08, baseLum * 1.1, baseLum * 1.12);
      s.setPixel(cx + dx, discY + discH - 1, baseLum * 0.62, baseLum * 0.65, baseLum * 0.68);
    }

    // 16 knurled edge notches projected around the front half of the circular disc
    const notchCount = 16;
    for (let i = 0; i < notchCount; i++) {
      const theta = this.discAngle + (i * Math.PI * 2) / notchCount;
      const depth = Math.sin(theta);
      if (depth > 0.05) {
        const px = Math.round(cx - radius * Math.cos(theta));
        s.fillRect(px, discY + 1, 1, discH - 2, 78, 84, 88);
        if (depth > 0.5) {
          s.fillRect(px + 1, discY + 1, 1, discH - 2, 236, 242, 246);
        }
      }
    }

    // Iconic red calibration marker stripe ("红色色标") on front rim
    const drawMarkerAt = (angle, alpha) => {
      const depth = Math.sin(angle);
      if (depth <= 0.04) return;
      const mx = Math.round(cx - radius * Math.cos(angle));
      const mw = Math.max(1, Math.round(7 * depth));
      const startX = Math.max(cx - radius, mx - Math.floor(mw / 2));
      const endX = Math.min(cx + radius, startX + mw);
      for (let x = startX; x <= endX; x++) {
        for (let y = discY; y < discY + discH; y++) {
          s.blendPixel(x, y, 224, 28, 24, alpha);
        }
      }
    };

    drawMarkerAt(this.discAngle, 1.0);
    if (this.mode === 'fast_spark') {
      // Motion-blur afterimage streaks during frantic anomaly spin
      drawMarkerAt(this.discAngle - 0.45, 0.55);
      drawMarkerAt(this.discAngle - 0.9, 0.28);
    }
  }

  /**
   * Draws subtle diagonal glass cover reflection across the meter faceplate.
   * @private
   */
  _drawGlassHighlight(s) {
    for (let i = 0; i < 56; i++) {
      s.blendPixel(18 + i, 32 + i, 210, 224, 232, 0.12);
      s.blendPixel(19 + i, 32 + i, 210, 224, 232, 0.08);
      if (i < 38) {
        s.blendPixel(32 + i, 32 + i, 210, 224, 232, 0.07);
      }
    }
  }

  /**
   * Draws flashing cyan-white pixel electric arcs for `'fast_spark'` mode.
   * @private
   */
  _drawFastSparks(s) {
    this._sparkSeed = (this._sparkSeed + 1) | 0;
    const rand = mulberry32(this._sparkSeed * 7919);

    // Bursting arcs on ~70% of 20fps frames for violent crackling flicker
    if (rand() > 0.28) {
      const originX = 34 + Math.floor(rand() * 58);
      const originY = 74;
      // Bright cyan-white core flash inside disc slot
      s.fillCircle(originX, originY, 4.2, 82, 224, 255);
      s.fillCircle(originX, originY, 2.2, 255, 255, 255);

      // 2-3 jagged lightning branches
      const branches = 2 + Math.floor(rand() * 2);
      for (let b = 0; b < branches; b++) {
        let ax = originX;
        let ay = originY;
        for (let seg = 0; seg < 4; seg++) {
          const nx = ax + Math.floor((rand() - 0.5) * 18);
          const ny = ay + Math.floor((rand() - 0.5) * 16);
          s.drawLine(ax + 1, ay, nx + 1, ny, 48, 196, 255);
          s.drawLine(ax, ay, nx, ny, 245, 252, 255);
          ax = nx;
          ay = ny;
        }
      }

      // Flying hot pixel sparks
      for (let p = 0; p < 8; p++) {
        const px = originX + Math.floor((rand() - 0.5) * 38);
        const py = originY + Math.floor((rand() - 0.5) * 28);
        s.setPixel(px, py, 255, 248, 196);
      }
    }
  }

  /**
   * Draws smoky dark burnt paper-ash smudge over the glass window for `'reverse_ash'` mode.
   * @private
   */
  _drawReverseAshSmudge(s) {
    for (let y = 29; y < 99; y++) {
      for (let x = 13; x < 115; x++) {
        const dx = (x - 64) / 52;
        const dy = (y - 64) / 36;
        const radial = dx * dx + dy * dy;
        const nSmoke = tiledValueNoise(x, y, 16, 128, 128, 1401);
        const nFine = tiledHash2D(x, y, 128, 128, 1402);

        // Heavier ash accumulation around corners & upper counter rim while keeping disc readable
        const density = Math.max(0, nSmoke * 0.62 + radial * 0.28 - 0.22);
        if (density > 0.08) {
          s.blendPixel(x, y, 22, 20, 19, Math.min(0.72, density));
        }
        // Burnt paper-ash flakes clinging inside the glass
        if (nFine > 0.965) {
          s.setPixel(x, y, 14, 13, 12);
          s.blendPixel(x + 1, y, 42, 37, 34, 0.7);
        }
      }
    }
  }

  /**
   * Draws the status indicator LED at `(106, 16)` according to `this.mode`.
   * @private
   */
  _drawStatusLed(s) {
    const lx = 106;
    const ly = 16;

    if (this.mode === 'normal') {
      const pulse = 0.9 + 0.1 * Math.sin(this.elapsed * 3.0);
      s.fillCircle(lx, ly, 3.2, 62 * pulse, 148 * pulse, 58 * pulse);
      s.fillCircle(lx, ly, 1.6, 168 * pulse, 226 * pulse, 112 * pulse);
      s.setPixel(lx - 1, ly - 1, 228, 248, 196);
    } else if (this.mode === 'fast_spark') {
      const flash = Math.sin(this.elapsed * 42) > 0;
      if (flash) {
        s.fillCircle(lx, ly, 4.0, 96, 228, 255);
        s.fillCircle(lx, ly, 2.0, 255, 255, 255);
      } else {
        s.fillCircle(lx, ly, 3.2, 228, 142, 34);
        s.setPixel(lx, ly, 255, 232, 168);
      }
    } else if (this.mode === 'reverse_ash') {
      const flicker = 0.55 + 0.35 * Math.sin(this.elapsed * 11.0);
      s.fillCircle(lx, ly, 3.0, 142 * flicker, 84 * flicker, 28 * flicker);
      s.setPixel(lx, ly, 206 * flicker, 132 * flicker, 46 * flicker);
    } else if (this.mode === 'blackout_red') {
      // Intense glowing crimson LED with stepped pixel radial bloom + bounce light on unit plaque
      const throb = 0.92 + 0.08 * Math.sin(this.elapsed * 4.2);
      for (let dy = -16; dy <= 16; dy++) {
        for (let dx = -22; dx <= 16; dx++) {
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= 16 && dist > 3.5) {
            const falloff = Math.pow(1 - dist / 16, 2.1) * 0.58 * throb;
            s.blendPixel(lx + dx, ly + dy, 232, 18, 24, falloff);
          }
        }
      }
      // Subtle red bounce spill onto the unit plaque so the player can identify the unit
      s.blendRect(12, 7, 50, 18, 156, 20, 24, 0.16 * throb);

      s.fillCircle(lx, ly, 3.8, 245, 26, 30);
      s.fillCircle(lx, ly, 2.1, 255, 118, 112);
      s.fillRect(lx - 1, ly - 1, 2, 2, 255, 242, 242);
    } else {
      // 'blackout_off': cold unlit dark diode
      s.fillCircle(lx, ly, 3.0, 26, 18, 20);
      s.setPixel(lx - 1, ly - 1, 44, 38, 40);
    }
  }

  /**
   * Full 128x128 frame composite onto `this.canvas` and GPU upload flag update.
   * @private
   */
  _redraw() {
    const s = this._workSurface;
    s.data.set(this._baseSurface.data);

    this._drawCounterDrums(s);
    this._drawSpinningDisc(s);
    this._drawGlassHighlight(s);

    if (this.mode === 'fast_spark') {
      this._drawFastSparks(s);
    } else if (this.mode === 'reverse_ash') {
      this._drawReverseAshSmudge(s);
    } else if (this.mode === 'blackout_red' || this.mode === 'blackout_off') {
      // Darken entire meter face for power-outage floor while keeping unit digits faintly legible
      const factor = this.mode === 'blackout_red' ? 0.22 : 0.16;
      s.multiplyRect(0, 0, this.width, this.height, factor, factor, factor * 1.05);
    }

    this._drawStatusLed(s);

    this._imageData.data.set(s.data);
    this._ctx.putImageData(this._imageData, 0, 0);
    this.texture.needsUpdate = true;
  }
}
