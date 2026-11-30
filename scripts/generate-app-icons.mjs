/**
 * Zero-dependency generator for 《幸福里 404》 1999 retro electric-meter & 404 red-lamp
 * application icons:
 * - public/icon.svg (vector favicon & brand mark)
 * - public/pwa-192x192.png (standard PWA icon)
 * - public/pwa-512x512.png (standard PWA high-res icon)
 * - public/pwa-maskable-512x512.png (15% safe-zone padded maskable icon)
 * - public/apple-touch-icon.png (180x180 iOS Safari PNG icon)
 * - build/icon.png (512x512 Electron Linux/macOS icon source)
 * - build/icon.ico (multi-resolution Windows .exe icon: 16, 32, 48, 64, 128, 256)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const BUILD_DIR = path.join(ROOT, 'build');

// Precomputed CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/** 7-segment retro crimson LED digit SDF for "404" */
function sdDigit(char, x, y, w, h) {
  let d = 1e9;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const seg = (ax, ay, bx, by) => {
    d = Math.min(d, sdSegment(x, y, ax, ay, bx, by));
  };
  if (char === '4') {
    seg(-hw, -hh, -hw, 0.02 * h);
    seg(-hw, 0.02 * h, hw, 0.02 * h);
    seg(hw, -hh, hw, hh);
  } else if (char === '0') {
    seg(-hw, -hh, hw, -hh);
    seg(hw, -hh, hw, hh);
    seg(hw, hh, -hw, hh);
    seg(-hw, hh, -hw, -hh);
  }
  return d;
}

/**
 * Renders the 1999 幸福里 404 vintage electric-meter & crimson 404 indicator emblem.
 * @param {number} size
 * @param {boolean} maskable - When true, adds full-bleed dark-green enamel + 15% safe zone padding.
 */
function renderIconRgba(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.78 : 0.94;
  const pxScale = 2 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Normalized coords in [-1, 1]
      const ux = ((px + 0.5) / size) * 2 - 1;
      const uy = ((py + 0.5) / size) * 2 - 1;

      // Subtle dark hammered-enamel background field (always opaque for maskable)
      const radial = Math.hypot(ux * 0.95, uy * 0.95);
      const grain =
        (Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1;
      const noise = (grain - Math.floor(grain) - 0.5) * 6;

      let r = 8 + (1 - clamp(radial, 0, 1)) * 11 + noise * 0.6;
      let g = 18 + (1 - clamp(radial, 0, 1)) * 18 + noise * 0.8;
      let b = 13 + (1 - clamp(radial, 0, 1)) * 12 + noise * 0.6;

      // Scaled artwork space inside safe zone
      const x = ux / scale;
      const y = uy / scale;

      // 1. Industrial 1999 cast-iron meter box chassis
      const boxD = sdRoundedBox(x, y, 0.88, 0.88, 0.14);
      const boxMask = 1 - smoothstep(-pxScale * 1.4, pxScale * 1.4, boxD);
      if (boxMask > 0) {
        const bevel = clamp(1 - (x + y) * 0.28, 0.72, 1.25);
        const br = (20 + (1 - radial * 0.5) * 14) * bevel + noise;
        const bg = (38 + (1 - radial * 0.5) * 24) * bevel + noise;
        const bb = (29 + (1 - radial * 0.5) * 16) * bevel + noise;
        r = r * (1 - boxMask) + br * boxMask;
        g = g * (1 - boxMask) + bg * boxMask;
        b = b * (1 - boxMask) + bb * boxMask;

        // Outer rusted iron border trim
        const rimMask = 1 - smoothstep(0.0, 0.038, Math.abs(boxD + 0.025));
        r = r * (1 - rimMask * 0.72) + 84 * rimMask * 0.72;
        g = g * (1 - rimMask * 0.72) + 114 * rimMask * 0.72;
        b = b * (1 - rimMask * 0.72) + 92 * rimMask * 0.72;
      }

      // 2. Corner steel rivets
      const rivets = [
        [-0.72, -0.72],
        [0.72, -0.72],
        [-0.72, 0.72],
        [0.72, 0.72],
      ];
      for (const [rx, ry] of rivets) {
        const rd = Math.hypot(x - rx, y - ry);
        const rm = 1 - smoothstep(0.045, 0.062, rd);
        if (rm > 0) {
          const hl = clamp(1 - ((x - rx) + (y - ry)) * 7, 0.5, 1.35);
          r = r * (1 - rm) + 74 * hl * rm;
          g = g * (1 - rm) + 94 * hl * rm;
          b = b * (1 - rm) + 78 * hl * rm;
        }
      }

      // 3. Recessed dark CRT/glass electric-meter window (upper-middle)
      const winD = sdRoundedBox(x, y + 0.14, 0.66, 0.36, 0.06);
      const winMask = 1 - smoothstep(-pxScale * 1.4, pxScale * 1.4, winD);
      if (winMask > 0) {
        const scan = Math.sin(py * 1.25) * 2.2;
        const wr = 8 + scan * 0.3;
        const wg = 13 + scan * 0.5;
        const wb = 11 + scan * 0.3;
        r = r * (1 - winMask) + wr * winMask;
        g = g * (1 - winMask) + wg * winMask;
        b = b * (1 - winMask) + wb * winMask;

        // Brass/aged amber window bezel
        const bezelMask = 1 - smoothstep(0.0, 0.028, Math.abs(winD + 0.012));
        r = r * (1 - bezelMask * 0.85) + 186 * bezelMask * 0.85;
        g = g * (1 - bezelMask * 0.85) + 150 * bezelMask * 0.85;
        b = b * (1 - bezelMask * 0.85) + 78 * bezelMask * 0.85;
      }

      // 4. Spinning mechanical aluminum meter disc slit (lower-middle)
      const slitD = sdRoundedBox(x, y - 0.38, 0.58, 0.065, 0.025);
      const slitMask = 1 - smoothstep(-pxScale * 1.3, pxScale * 1.3, slitD);
      if (slitMask > 0) {
        const discGlow = Math.exp(-Math.pow((x - 0.12) * 3.8, 2));
        const sr = 26 + discGlow * 170;
        const sg = 32 + discGlow * 145;
        const sb = 28 + discGlow * 86;
        r = r * (1 - slitMask) + sr * slitMask;
        g = g * (1 - slitMask) + sg * slitMask;
        b = b * (1 - slitMask) + sb * slitMask;

        // Red tick mark on spinning wheel
        const tick = Math.exp(-Math.pow((x - 0.24) * 18, 2));
        r = r + tick * 180 * slitMask;
        g = g * (1 - tick * 0.55 * slitMask);
        b = b * (1 - tick * 0.6 * slitMask);
      }

      // 5. Glowing crimson "404" digits inside glass window
      const d4L = sdDigit('4', x + 0.36, y + 0.14, 0.22, 0.34);
      const d0M = sdDigit('0', x, y + 0.14, 0.22, 0.34);
      const d4R = sdDigit('4', x - 0.36, y + 0.14, 0.22, 0.34);
      const d404 = Math.min(d4L, d0M, d4R);

      // Soft crimson phosphor aura inside & slightly around window
      const aura = Math.exp(-d404 * 8.2) * 0.62;
      r += aura * 228;
      g += aura * 44;
      b += aura * 36;

      // Crisp hot-core digits
      const strokeMask = 1 - smoothstep(0.032, 0.048, d404);
      if (strokeMask > 0) {
        const hotCore = 1 - smoothstep(0.0, 0.024, d404);
        const dr = 226 + hotCore * 29;
        const dg = 62 + hotCore * 118;
        const db = 54 + hotCore * 74;
        r = r * (1 - strokeMask) + dr * strokeMask;
        g = g * (1 - strokeMask) + dg * strokeMask;
        b = b * (1 - strokeMask) + db * strokeMask;
      }

      // 6. Top-right crimson corridor warning lamp LED + warm halo
      const ledD = Math.hypot(x - 0.58, y - 0.63);
      const ledGlow = Math.exp(-ledD * 6.5) * 0.72;
      r += ledGlow * 232;
      g += ledGlow * 54;
      b += ledGlow * 42;
      const ledCore = 1 - smoothstep(0.055, 0.075, ledD);
      if (ledCore > 0) {
        r = r * (1 - ledCore) + 255 * ledCore;
        g = g * (1 - ledCore) + 124 * ledCore;
        b = b * (1 - ledCore) + 96 * ledCore;
      }

      // 7. Bottom-left aged stencil serial bars ("1999")
      const bar1 = sdRoundedBox(x + 0.32, y - 0.63, 0.28, 0.025, 0.01);
      const bar2 = sdRoundedBox(x + 0.42, y - 0.71, 0.18, 0.018, 0.008);
      const barMask =
        1 - smoothstep(-pxScale * 1.2, pxScale * 1.2, Math.min(bar1, bar2));
      if (barMask > 0) {
        r = r * (1 - barMask * 0.78) + 216 * barMask * 0.78;
        g = g * (1 - barMask * 0.78) + 198 * barMask * 0.78;
        b = b * (1 - barMask * 0.78) + 148 * barMask * 0.78;
      }

      // Outer rounded alpha clipping ONLY for non-maskable standard icons
      let alpha = 255;
      if (!maskable) {
        const outerClip = sdRoundedBox(ux, uy, 0.94, 0.94, 0.18);
        alpha = Math.round((1 - smoothstep(-pxScale * 1.4, pxScale * 1.4, outerClip)) * 255);
      }

      const idx = (py * size + px) * 4;
      buf[idx] = clamp(Math.round(r), 0, 255);
      buf[idx + 1] = clamp(Math.round(g), 0, 255);
      buf[idx + 2] = clamp(Math.round(b), 0, 255);
      buf[idx + 3] = alpha;
    }
  }
  return buf;
}

/** Packs PNG buffers into a valid multi-resolution Windows ICO file (Vista+ PNG-in-ICO standard) */
function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // palette count
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="60%">
      <stop offset="0%" stop-color="#1b3024"/>
      <stop offset="100%" stop-color="#070e0a"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>
  <rect x="16" y="16" width="480" height="480" rx="68" fill="url(#bg)" stroke="#55735d" stroke-width="10"/>
  <circle cx="72" cy="72" r="12" fill="#4f6655"/>
  <circle cx="440" cy="72" r="12" fill="#4f6655"/>
  <circle cx="72" cy="440" r="12" fill="#4f6655"/>
  <circle cx="440" cy="440" r="12" fill="#4f6655"/>
  <rect x="76" y="110" width="360" height="176" rx="18" fill="#080d0b" stroke="#b9964e" stroke-width="6"/>
  <g stroke="#e64237" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none" filter="url(#glow)">
    <!-- 4 -->
    <path d="M126 154 V200 H184 M184 154 V244"/>
    <!-- 0 -->
    <rect x="226" y="154" width="60" height="90" rx="6"/>
    <!-- 4 -->
    <path d="M328 154 V200 H386 M386 154 V244"/>
  </g>
  <rect x="108" y="330" width="296" height="32" rx="10" fill="#17221c" stroke="#425849" stroke-width="4"/>
  <rect x="220" y="336" width="96" height="20" rx="6" fill="#c7ab6c"/>
  <rect x="292" y="336" width="16" height="20" rx="3" fill="#d94136"/>
  <rect x="108" y="402" width="136" height="12" rx="4" fill="#c8ba92" opacity="0.78"/>
  <rect x="108" y="424" width="88" height="9" rx="3" fill="#c8ba92" opacity="0.5"/>
  <circle cx="388" cy="414" r="18" fill="#ff6152" filter="url(#glow)"/>
</svg>
`;

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(BUILD_DIR, { recursive: true });

// Write SVG icon
fs.writeFileSync(path.join(PUBLIC_DIR, 'icon.svg'), SVG_ICON, 'utf8');

// Generate standard PWA + iOS + Electron icons
const png512 = encodePng(512, 512, renderIconRgba(512, false));
const png192 = encodePng(192, 192, renderIconRgba(192, false));
const png180 = encodePng(180, 180, renderIconRgba(180, false));
const pngMaskable512 = encodePng(512, 512, renderIconRgba(512, true));

fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-512x512.png'), png512);
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-192x192.png'), png192);
fs.writeFileSync(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), png180);
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-maskable-512x512.png'), pngMaskable512);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png512);

// Generate multi-resolution Windows .ico for Electron .exe
const icoSizes = [16, 32, 48, 64, 128, 256];
const icoEntries = icoSizes.map((s) => ({
  size: s,
  png: encodePng(s, s, renderIconRgba(s, false)),
}));
const icoBuf = encodeIco(icoEntries);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), icoBuf);

console.log(
  `Generated 1999 幸福里 404 app icons:\n` +
    `  - public/icon.svg\n` +
    `  - public/pwa-192x192.png (${png192.length} bytes)\n` +
    `  - public/pwa-512x512.png (${png512.length} bytes)\n` +
    `  - public/pwa-maskable-512x512.png (${pngMaskable512.length} bytes)\n` +
    `  - public/apple-touch-icon.png (${png180.length} bytes)\n` +
    `  - build/icon.png (${png512.length} bytes)\n` +
    `  - build/icon.ico (${icoBuf.length} bytes, sizes: ${icoSizes.join(',')})`
);
