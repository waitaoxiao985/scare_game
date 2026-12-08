#!/usr/bin/env node
/**
 * Automated GLB & Texture Audit for Chen Mo (3P Full Body + 1P FP Arms + Co-op Variants 02-04).
 * Zero external npm dependencies (pure Node.js built-ins). Exits non-zero on ANY failure.
 *
 * Usage: node scripts/verify-char-chenmo-glb.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CHAR_GLB = path.resolve(ROOT, 'public/models/char_chenmo.glb');
const FP_GLB = path.resolve(ROOT, 'public/models/char_chenmo_fp_arms.glb');
const VARIANT_PNGS = [
  path.resolve(ROOT, 'public/models/textures/char_chenmo_variant_02.png'),
  path.resolve(ROOT, 'public/models/textures/char_chenmo_variant_03.png'),
  path.resolve(ROOT, 'public/models/textures/char_chenmo_variant_04.png'),
];

const MAX_GLB_BYTES = 800 * 1024; // 819,200 bytes (< 800 KB)
const MAX_3P_TRIANGLES = 15000;
const EXPECTED_TEX_DIM = 512;

const MANDATORY_BONES_3P = [
  'root',
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'shoulder_L',
  'shoulder_R',
  'upper_arm_L',
  'upper_arm_R',
  'forearm_L',
  'forearm_R',
  'hand_L',
  'hand_R',
  'thigh_L',
  'thigh_R',
  'shin_L',
  'shin_R',
  'foot_L',
  'foot_R',
];
const OPTIONAL_BONES_3P = ['fingers_L', 'fingers_R'];

const REQUIRED_SKINNED_MESHES_3P = [
  'head',
  'hair',
  'face_mask',
  'jacket',
  'vest',
  'pants',
  'shoes',
];

const REQUIRED_STANDALONE_NODES_3P = [
  'head',
  'hair',
  'face_mask',
  'jacket',
  'vest',
  'pants',
  'shoes',
  'clipboard_left',
  'flashlight_right',
  'radio_ch04',
  'work_badge',
];

const EXPECTED_ANIMS_3P = [
  'idle',
  'walk',
  'run',
  'crouch_idle',
  'crouch_walk',
  'hide_wardrobe',
  'interact_sign',
  'interact_knock',
  'pull_breaker',
  'flashlight_on',
  'scared',
  'death',
];

const EXPECTED_ANIMS_FP = [
  'idle',
  'walk',
  'run',
  'sign',
  'knock',
  'pull_breaker',
  'flashlight_on',
];

const LOOP_LOCOMOTION_ANIMS = new Set([
  'idle',
  'walk',
  'run',
  'crouch_idle',
  'crouch_walk',
  'hide_wardrobe',
  'scared',
]);

// ============================================================================
// Binary GLB & Image Dimension Parsers
// ============================================================================

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`File too small to be GLB: ${filePath}`);
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'glTF') throw new Error(`Invalid GLB magic "${magic}" in ${filePath}`);
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`Unsupported glTF version ${version}`);

  let offset = 12;
  let gltf = null;
  let bin = Buffer.alloc(0);

  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    if (chunkType === 0x4e4f534a) {
      gltf = JSON.parse(chunkData.toString('utf8'));
    } else if (chunkType === 0x004e4942) {
      bin = chunkData;
    }
    offset += 8 + chunkLen;
  }
  if (!gltf) throw new Error(`Missing JSON chunk in ${filePath}`);
  return { buf, gltf, bin, sizeBytes: buf.length };
}

function parseImageDimensions(buf) {
  if (!buf || buf.length < 24) return { format: 'unknown', width: 0, height: 0 };
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return {
      format: 'png',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }
  // JPEG signature: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buf.readUInt16BE(i + 5);
        const width = buf.readUInt16BE(i + 7);
        return { format: 'jpeg', width, height };
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
    return { format: 'jpeg', width: 0, height: 0 };
  }
  // WebP RIFF....WEBP
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + buf.readUIntLE(24, 3);
      const h = 1 + buf.readUIntLE(27, 3);
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return { format: 'webp', width: w, height: h };
    }
  }
  return { format: 'unknown', width: 0, height: 0 };
}

const TYPE_NUM_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

const COMP_BYTE_SIZE = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

function readAccessor(gltf, bin, accessorIndex) {
  const acc = gltf.accessors?.[accessorIndex];
  if (!acc) throw new Error(`Invalid accessor index ${accessorIndex}`);
  const numComp = TYPE_NUM_COMPONENTS[acc.type];
  const compSize = COMP_BYTE_SIZE[acc.componentType];
  const count = acc.count;
  const out = new Float64Array(count * numComp);

  if (acc.bufferView !== undefined) {
    const bv = gltf.bufferViews[acc.bufferView];
    const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = bv.byteStride ?? numComp * compSize;
    const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const normalized = Boolean(acc.normalized);

    for (let i = 0; i < count; i++) {
      const rowOff = baseOffset + i * stride;
      for (let c = 0; c < numComp; c++) {
        const off = rowOff + c * compSize;
        let v = 0;
        switch (acc.componentType) {
          case 5120:
            v = view.getInt8(off);
            if (normalized) v = Math.max(v / 127, -1);
            break;
          case 5121:
            v = view.getUint8(off);
            if (normalized) v = v / 255;
            break;
          case 5122:
            v = view.getInt16(off, true);
            if (normalized) v = Math.max(v / 32767, -1);
            break;
          case 5123:
            v = view.getUint16(off, true);
            if (normalized) v = v / 65535;
            break;
          case 5125:
            v = view.getUint32(off, true);
            break;
          case 5126:
            v = view.getFloat32(off, true);
            break;
          default:
            throw new Error(`Unsupported componentType ${acc.componentType}`);
        }
        out[i * numComp + c] = v;
      }
    }
  }

  // Handle sparse accessor overrides if present
  if (acc.sparse) {
    const sp = acc.sparse;
    const idxBv = gltf.bufferViews[sp.indices.bufferView];
    const idxBase = (idxBv.byteOffset ?? 0) + (sp.indices.byteOffset ?? 0);
    const idxCompSize = COMP_BYTE_SIZE[sp.indices.componentType];
    const valBv = gltf.bufferViews[sp.values.bufferView];
    const valBase = (valBv.byteOffset ?? 0) + (sp.values.byteOffset ?? 0);
    const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    for (let s = 0; s < sp.count; s++) {
      const iOff = idxBase + s * idxCompSize;
      const idx =
        sp.indices.componentType === 5121
          ? view.getUint8(iOff)
          : sp.indices.componentType === 5123
            ? view.getUint16(iOff, true)
            : view.getUint32(iOff, true);
      const vRow = valBase + s * numComp * compSize;
      for (let c = 0; c < numComp; c++) {
        const off = vRow + c * compSize;
        out[idx * numComp + c] =
          acc.componentType === 5126 ? view.getFloat32(off, true) : view.getUint16(off, true);
      }
    }
  }

  return { data: out, count, numComp, acc };
}

// ============================================================================
// Lightweight 4x4 Column-Major Matrix & Quaternion Math for World Bounds & FK
// ============================================================================

function mat4Identity() {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mat4FromTRS(t, q, s) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  const m = new Float64Array(16);
  m[0] = (1 - (yy + zz)) * sx;
  m[1] = (xy + wz) * sx;
  m[2] = (xz - wy) * sx;
  m[3] = 0;
  m[4] = (xy - wz) * sy;
  m[5] = (1 - (xx + zz)) * sy;
  m[6] = (yz + wx) * sy;
  m[7] = 0;
  m[8] = (xz + wy) * sz;
  m[9] = (yz - wx) * sz;
  m[10] = (1 - (xx + yy)) * sz;
  m[11] = 0;
  m[12] = t[0];
  m[13] = t[1];
  m[14] = t[2];
  m[15] = 1;
  return m;
}

function mat4Mul(a, b) {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4 + 0];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function quatSlerp(a, b, t) {
  let [ax, ay, az, aw] = a;
  let [bx, by, bz, bw] = b;
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let s0, s1;
  if (1 - dot > 1e-6) {
    const omega = Math.acos(Math.min(1, dot));
    const sinO = Math.sin(omega);
    s0 = Math.sin((1 - t) * omega) / sinO;
    s1 = Math.sin(t * omega) / sinO;
  } else {
    s0 = 1 - t;
    s1 = t;
  }
  const rx = s0 * ax + s1 * bx;
  const ry = s0 * ay + s1 * by;
  const rz = s0 * az + s1 * bz;
  const rw = s0 * aw + s1 * bw;
  const len = Math.hypot(rx, ry, rz, rw) || 1;
  return [rx / len, ry / len, rz / len, rw / len];
}

function nodeLocalMatrix(node, overrides) {
  if (overrides) {
    const t = overrides.translation ?? node.translation ?? [0, 0, 0];
    const r = overrides.rotation ?? node.rotation ?? [0, 0, 0, 1];
    const s = overrides.scale ?? node.scale ?? [1, 1, 1];
    return mat4FromTRS(t, r, s);
  }
  if (node.matrix) return Float64Array.from(node.matrix);
  return mat4FromTRS(
    node.translation ?? [0, 0, 0],
    node.rotation ?? [0, 0, 0, 1],
    node.scale ?? [1, 1, 1]
  );
}

function buildHierarchy(gltf) {
  const nodes = gltf.nodes ?? [];
  const parentOf = new Int32Array(nodes.length).fill(-1);
  for (let i = 0; i < nodes.length; i++) {
    for (const ch of nodes[i].children ?? []) {
      parentOf[ch] = i;
    }
  }
  const sceneIdx = gltf.scene ?? 0;
  const roots = gltf.scenes?.[sceneIdx]?.nodes ?? [];
  return { nodes, parentOf, roots };
}

function computeWorldMatrices(gltf, overridesByNode = null) {
  const { nodes, roots } = buildHierarchy(gltf);
  const world = new Array(nodes.length);
  const visit = (idx, parentMat) => {
    const ov = overridesByNode ? overridesByNode.get(idx) : null;
    const local = nodeLocalMatrix(nodes[idx], ov);
    const wm = mat4Mul(parentMat, local);
    world[idx] = wm;
    for (const ch of nodes[idx].children ?? []) {
      visit(ch, wm);
    }
  };
  const id = mat4Identity();
  for (const r of roots) visit(r, id);
  // Cover any orphan nodes if present
  for (let i = 0; i < nodes.length; i++) {
    if (!world[i]) world[i] = nodeLocalMatrix(nodes[i], overridesByNode?.get(i) ?? null);
  }
  return world;
}

function isDescendantOf(parentOf, nodeIdx, ancestorIdx) {
  let cur = parentOf[nodeIdx];
  let guard = 0;
  while (cur !== -1 && guard++ < 256) {
    if (cur === ancestorIdx) return true;
    cur = parentOf[cur];
  }
  return false;
}

// ============================================================================
// Animation Sampling & 3-Peak Knock Detector
// ============================================================================

function sampleChannel(times, values, numComp, interpolation, t) {
  const n = times.length;
  if (n === 0) return null;
  const isCubic = interpolation === 'CUBICSPLINE';
  const getVal = (k) => {
    const base = isCubic ? (k * 3 + 1) * numComp : k * numComp;
    return Array.from(values.subarray(base, base + numComp));
  };
  if (n === 1 || t <= times[0]) return getVal(0);
  if (t >= times[n - 1]) return getVal(n - 1);

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  if (interpolation === 'STEP') return getVal(lo);
  const dt = times[hi] - times[lo];
  const alpha = dt > 1e-9 ? (t - times[lo]) / dt : 0;

  if (numComp === 4 && !isCubic) {
    return quatSlerp(getVal(lo), getVal(hi), alpha);
  }
  const v0 = getVal(lo);
  const v1 = getVal(hi);
  const res = new Array(numComp);
  for (let c = 0; c < numComp; c++) {
    res[c] = v0[c] + (v1[c] - v0[c]) * alpha;
  }
  if (numComp === 4) {
    const len = Math.hypot(res[0], res[1], res[2], res[3]) || 1;
    return [res[0] / len, res[1] / len, res[2] / len, res[3] / len];
  }
  return res;
}

function countDistinctPeaks(series, minProminenceRatio = 0.22) {
  if (series.length < 5) return { count: 0, peaks: [], range: 0 };
  let minV = Infinity;
  let maxV = -Infinity;
  for (const v of series) {
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const range = maxV - minV;
  if (range < 1e-4) return { count: 0, peaks: [], range };
  const minProm = range * minProminenceRatio;

  // Smooth lightly with 3-point moving average to avoid micro-jitter false peaks
  const sm = series.map((v, i) => {
    if (i === 0 || i === series.length - 1) return v;
    return 0.25 * series[i - 1] + 0.5 * v + 0.25 * series[i + 1];
  });

  // Collect raw local maxima
  const rawMaxima = [];
  for (let i = 1; i < sm.length - 1; i++) {
    if (sm[i] >= sm[i - 1] && sm[i] > sm[i + 1]) {
      rawMaxima.push({ idx: i, val: sm[i] });
    }
  }

  // Compute topological prominence for each local maximum
  const prominent = [];
  for (const cand of rawMaxima) {
    let leftMin = cand.val;
    for (let i = cand.idx - 1; i >= 0; i--) {
      if (sm[i] < leftMin) leftMin = sm[i];
      if (sm[i] > cand.val) break;
    }
    let rightMin = cand.val;
    for (let i = cand.idx + 1; i < sm.length; i++) {
      if (sm[i] < rightMin) rightMin = sm[i];
      if (sm[i] > cand.val) break;
    }
    const base = Math.max(leftMin, rightMin);
    const prominence = cand.val - base;
    if (prominence >= minProm) {
      prominent.push({ ...cand, prominence });
    }
  }
  return { count: prominent.length, peaks: prominent, range };
}

function detectKnockPeaks(gltf, bin, anim) {
  const nodes = gltf.nodes ?? [];
  const handRIdx = nodes.findIndex((n) => n.name === 'hand_R');
  const handLIdx = nodes.findIndex((n) => n.name === 'hand_L');
  const flashIdx = nodes.findIndex((n) => n.name === 'flashlight_right');
  const clipIdx = nodes.findIndex((n) => n.name === 'clipboard_left');

  // Pre-decode samplers
  const decodedChannels = [];
  let duration = 0;
  for (const ch of anim.channels ?? []) {
    if (ch.target?.node === undefined) continue;
    const sampler = anim.samplers[ch.sampler];
    const inp = readAccessor(gltf, bin, sampler.input);
    const out = readAccessor(gltf, bin, sampler.output);
    const maxT = inp.count > 0 ? inp.data[inp.count - 1] : 0;
    if (maxT > duration) duration = maxT;
    decodedChannels.push({
      node: ch.target.node,
      path: ch.target.path,
      interpolation: sampler.interpolation ?? 'LINEAR',
      times: inp.data,
      values: out.data,
      numComp: out.numComp,
    });
  }

  const samples = 160;
  const targets = [
    { name: 'hand_R', idx: handRIdx },
    { name: 'hand_L', idx: handLIdx },
    { name: 'flashlight_right', idx: flashIdx },
    { name: 'clipboard_left', idx: clipIdx },
  ].filter((t) => t.idx >= 0);

  const traces = new Map();
  for (const tgt of targets) {
    traces.set(tgt.name, { x: [], y: [], z: [] });
  }

  for (let s = 0; s <= samples; s++) {
    const t = duration > 0 ? (s / samples) * duration : 0;
    const overrides = new Map();
    for (const ch of decodedChannels) {
      let ov = overrides.get(ch.node);
      if (!ov) {
        ov = {};
        overrides.set(ch.node, ov);
      }
      ov[ch.path] = sampleChannel(ch.times, ch.values, ch.numComp, ch.interpolation, t);
    }
    const world = computeWorldMatrices(gltf, overrides);
    for (const tgt of targets) {
      const m = world[tgt.idx];
      const tr = traces.get(tgt.name);
      tr.x.push(m[12]);
      tr.y.push(m[13]);
      tr.z.push(m[14]);
    }
  }

  // Evaluate both positive and negative polarity on Z, Y, X (FP arms knock along -Z; 3P knocks along +Z)
  let best = { node: null, axis: null, count: 0, range: 0, peakTimes: [] };
  const details = {};
  for (const [name, tr] of traces.entries()) {
    details[name] = {};
    for (const axis of ['z', '-z', 'y', '-y', 'x', '-x']) {
      const neg = axis.startsWith('-');
      const raw = tr[neg ? axis[1] : axis];
      const arr = neg ? raw.map((v) => -v) : raw;
      const res = countDistinctPeaks(arr, 0.22);
      details[name][axis] = { count: res.count, range: Number(res.range.toFixed(4)) };
      // Prefer exact 3-peak detection with highest physical excursion
      const score = (res.count === 3 ? 1000 : 0) + res.range * 100;
      const bestScore = (best.count === 3 ? 1000 : 0) + best.range * 100;
      if (score > bestScore && res.range >= 0.015) {
        best = {
          node: name,
          axis,
          count: res.count,
          range: Number(res.range.toFixed(4)),
          peakTimes: res.peaks.map((p) => Number(((p.idx / samples) * duration).toFixed(3))),
        };
      }
    }
  }
  return { best, details };
}

// ============================================================================
// Core GLB Auditor
// ============================================================================

function auditGlb(filePath, opts) {
  const failures = [];
  const warnings = [];
  const fail = (msg) => failures.push(msg);

  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      file: path.relative(ROOT, filePath),
      failures: [`Missing required file: ${path.relative(ROOT, filePath)}`],
      warnings: [],
    };
  }

  const { gltf, bin, sizeBytes } = parseGlb(filePath);
  const sizeKiB = Number((sizeBytes / 1024).toFixed(2));
  if (sizeBytes >= MAX_GLB_BYTES) {
    fail(`File size ${sizeBytes} B (${sizeKiB} KiB) exceeds budget < ${MAX_GLB_BYTES} B (800 KiB)`);
  }

  const { nodes, parentOf } = buildHierarchy(gltf);
  const skins = gltf.skins ?? [];
  const jointIndices = skins[0]?.joints ?? [];
  const jointIndexSet = new Set(jointIndices);
  const jointIndexByName = new Map();
  for (const jIdx of jointIndices) {
    const n = nodes[jIdx];
    if (n?.name) jointIndexByName.set(n.name, jIdx);
  }
  const meshNodeIndexByName = new Map();
  const anyNodeIndexByName = new Map();
  nodes.forEach((n, idx) => {
    if (!n.name) return;
    if (!anyNodeIndexByName.has(n.name)) anyNodeIndexByName.set(n.name, idx);
    if (n.mesh !== undefined) meshNodeIndexByName.set(n.name, idx);
  });

  // 1. Triangle count & per-mesh breakdown
  let totalTriangles = 0;
  const meshStats = {};
  for (let mIdx = 0; mIdx < (gltf.meshes ?? []).length; mIdx++) {
    const mesh = gltf.meshes[mIdx];
    let meshTris = 0;
    let meshVerts = 0;
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      const posAcc = prim.attributes?.POSITION !== undefined ? gltf.accessors[prim.attributes.POSITION] : null;
      const vertCount = posAcc?.count ?? 0;
      meshVerts += vertCount;
      const idxCount = prim.indices !== undefined ? gltf.accessors[prim.indices].count : vertCount;
      if (mode === 4) meshTris += Math.floor(idxCount / 3);
      else if (mode === 5 || mode === 6) meshTris += Math.max(0, idxCount - 2);
    }
    totalTriangles += meshTris;
    meshStats[mesh.name ?? `mesh_${mIdx}`] = { triangles: meshTris, vertices: meshVerts };
  }

  if (opts.maxTriangles && totalTriangles >= opts.maxTriangles) {
    fail(`Triangle count ${totalTriangles} exceeds limit < ${opts.maxTriangles}`);
  }

  // 2. Cameras & lights check (zero extra cameras/lights)
  const cameraCount = (gltf.cameras?.length ?? 0) + nodes.filter((n) => n.camera !== undefined).length;
  const punctualLights = gltf.extensions?.KHR_lights_punctual?.lights?.length ?? 0;
  const lightNodes = nodes.filter((n) => n.extensions?.KHR_lights_punctual !== undefined).length;
  if (cameraCount > 0) fail(`Found ${cameraCount} extra camera node(s) in GLB (must be 0)`);
  if (punctualLights > 0 || lightNodes > 0) {
    fail(`Found extra light(s) in GLB (lights=${punctualLights}, nodes=${lightNodes}; must be 0)`);
  }

  // 3. Skeleton / Skin check
  if (skins.length !== 1) {
    fail(`Expected single shared skeleton (skins.length === 1), got ${skins.length}`);
  }
  const boneNames = jointIndices.map((jIdx) => nodes[jIdx]?.name ?? `<unnamed_${jIdx}>`);
  const boneSet = new Set(boneNames);

  if (opts.mandatoryBones) {
    const missingBones = opts.mandatoryBones.filter((b) => !boneSet.has(b));
    if (missingBones.length > 0) {
      fail(`Missing mandatory bone(s): ${missingBones.join(', ')}`);
    }
    // Check strict lowercase underscore naming (with optional _L / _R suffix)
    const badNames = boneNames.filter((b) => !/^[a-z][a-z0-9_]*(?:_[LR])?$/.test(b));
    if (badNames.length > 0) {
      fail(`Bone name(s) violate strict lowercase underscore naming: ${badNames.join(', ')}`);
    }
    const allowedSet = new Set([...opts.mandatoryBones, ...(opts.optionalBones ?? [])]);
    const extraBones = boneNames.filter((b) => !allowedSet.has(b));
    if (extraBones.length > 0) {
      warnings.push(`Extra non-standard bone(s): ${extraBones.join(', ')}`);
    }
  }

  // 4. Skinning integrity (JOINTS_0/WEIGHTS_0 + check JOINTS_1/WEIGHTS_1)
  let maxBoneInfluences = 0;
  let unweightedVertices = 0;
  let totalSkinnedVertices = 0;
  const skinnedNodeNames = new Set();

  for (const node of nodes) {
    if (node.mesh === undefined) continue;
    const isSkinned = node.skin !== undefined;
    if (isSkinned && node.name) skinnedNodeNames.add(node.name);
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives ?? []) {
      const hasJ0 = prim.attributes?.JOINTS_0 !== undefined && prim.attributes?.WEIGHTS_0 !== undefined;
      if (!isSkinned && !hasJ0) continue;
      if (isSkinned && !hasJ0) {
        fail(`Skinned node "${node.name}" missing JOINTS_0/WEIGHTS_0 attributes`);
        continue;
      }
      const w0 = readAccessor(gltf, bin, prim.attributes.WEIGHTS_0);
      const w1 =
        prim.attributes.WEIGHTS_1 !== undefined
          ? readAccessor(gltf, bin, prim.attributes.WEIGHTS_1)
          : null;
      totalSkinnedVertices += w0.count;

      for (let v = 0; v < w0.count; v++) {
        let influences = 0;
        let sumW = 0;
        for (let c = 0; c < 4; c++) {
          const wt = w0.data[v * 4 + c];
          if (wt > 1e-4) influences++;
          sumW += wt;
        }
        if (w1) {
          for (let c = 0; c < 4; c++) {
            const wt = w1.data[v * 4 + c];
            if (wt > 1e-4) influences++;
            sumW += wt;
          }
        }
        if (influences > maxBoneInfluences) maxBoneInfluences = influences;
        if (sumW < 0.01) unweightedVertices++;
      }
    }
  }

  if (maxBoneInfluences > 4) {
    fail(`Max bone influences per vertex is ${maxBoneInfluences} (must be <= 4)`);
  }
  if (unweightedVertices > 0) {
    fail(`Found ${unweightedVertices} unweighted vertices in skinned meshes (must be 0)`);
  }
  if (opts.requiredSkinnedMeshes) {
    for (const req of opts.requiredSkinnedMeshes) {
      if (!skinnedNodeNames.has(req)) {
        fail(`Required skinned mesh node "${req}" not found or not bound to skeleton`);
      }
    }
  }

  // 5. Required standalone named nodes & prop parenting
  if (opts.requiredStandaloneNodes) {
    const missingNodes = opts.requiredStandaloneNodes.filter(
      (name) => !meshNodeIndexByName.has(name) && !anyNodeIndexByName.has(name)
    );
    if (missingNodes.length > 0) {
      fail(`Missing required standalone named node(s): ${missingNodes.join(', ')}`);
    }
  }

  const parentingReport = {};
  const checkParenting = (childName, ancestorName) => {
    const cIdx = meshNodeIndexByName.get(childName) ?? anyNodeIndexByName.get(childName);
    const aIdx = jointIndexByName.get(ancestorName) ?? anyNodeIndexByName.get(ancestorName);
    if (cIdx === undefined) {
      fail(`Prop node "${childName}" missing`);
      return;
    }
    if (aIdx === undefined) {
      fail(`Ancestor bone "${ancestorName}" missing for prop "${childName}"`);
      return;
    }
    const ok = isDescendantOf(parentOf, cIdx, aIdx);
    const directParent = parentOf[cIdx] >= 0 ? nodes[parentOf[cIdx]].name : '<root>';
    parentingReport[childName] = {
      directParent,
      underRequiredBone: ancestorName,
      ok,
      hasMesh: nodes[cIdx].mesh !== undefined,
    };
    if (!ok) {
      fail(`Prop "${childName}" (parent="${directParent}") is NOT parented under "${ancestorName}"`);
    }
  };
  checkParenting('flashlight_right', 'hand_R');
  checkParenting('clipboard_left', 'hand_L');
  if (opts.checkAccessories) {
    for (const accName of ['radio_ch04', 'work_badge']) {
      const idx = meshNodeIndexByName.get(accName) ?? anyNodeIndexByName.get(accName);
      if (idx !== undefined) {
        parentingReport[accName] = {
          directParent: parentOf[idx] >= 0 ? nodes[parentOf[idx]].name : '<root>',
          skinned: nodes[idx].skin !== undefined,
          hasMesh: nodes[idx].mesh !== undefined,
        };
      }
    }
  }

  // 6. Embedded Textures & Materials (including emissive check)
  const images = gltf.images ?? [];
  const texturesInfo = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    let imgBuf = null;
    if (img.bufferView !== undefined) {
      const bv = gltf.bufferViews[img.bufferView];
      const off = bv.byteOffset ?? 0;
      imgBuf = bin.subarray(off, off + bv.byteLength);
    } else if (typeof img.uri === 'string' && img.uri.startsWith('data:')) {
      const b64 = img.uri.split(',')[1] ?? '';
      imgBuf = Buffer.from(b64, 'base64');
    }
    const dims = parseImageDimensions(imgBuf);
    texturesInfo.push({
      index: i,
      name: img.name ?? `image_${i}`,
      mimeType: img.mimeType ?? dims.format,
      bytes: imgBuf?.length ?? 0,
      width: dims.width,
      height: dims.height,
    });
    if (dims.width !== EXPECTED_TEX_DIM || dims.height !== EXPECTED_TEX_DIM) {
      fail(
        `Embedded texture[${i}] "${img.name ?? i}" is ${dims.width}x${dims.height} (must be ${EXPECTED_TEX_DIM}x${EXPECTED_TEX_DIM})`
      );
    }
  }
  if (images.length === 0) {
    fail(`GLB contains 0 embedded textures (expected at least 1 512x512 texture)`);
  }

  const materialsInfo = (gltf.materials ?? []).map((mat, i) => {
    const ef = mat.emissiveFactor ?? [0, 0, 0];
    const maxEmissive = Math.max(ef[0] ?? 0, ef[1] ?? 0, ef[2] ?? 0);
    return {
      index: i,
      name: mat.name ?? `mat_${i}`,
      hasBaseColorTex: mat.pbrMetallicRoughness?.baseColorTexture !== undefined,
      metallicFactor: mat.pbrMetallicRoughness?.metallicFactor ?? 1,
      roughnessFactor: mat.pbrMetallicRoughness?.roughnessFactor ?? 1,
      emissiveFactor: ef,
      maxEmissive,
    };
  });

  // 7. World-space Bounding Box, Ground Contact, Centering & Orientation (+Z front)
  const worldMats = computeWorldMatrices(gltf);
  const fullBbox = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  const bodyBbox = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  const nodeBounds = {};

  const bodyMeshSet = new Set(REQUIRED_SKINNED_MESHES_3P);

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    const wm = worldMats[nIdx];
    const nb = {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    };
    const isBody = bodyMeshSet.has(node.name);
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const pos = readAccessor(gltf, bin, prim.attributes.POSITION);
      for (let v = 0; v < pos.count; v++) {
        const [wx, wy, wz] = transformPoint(
          wm,
          pos.data[v * 3 + 0],
          pos.data[v * 3 + 1],
          pos.data[v * 3 + 2]
        );
        for (let k = 0; k < 3; k++) {
          const val = k === 0 ? wx : k === 1 ? wy : wz;
          if (val < nb.min[k]) nb.min[k] = val;
          if (val > nb.max[k]) nb.max[k] = val;
          if (val < fullBbox.min[k]) fullBbox.min[k] = val;
          if (val > fullBbox.max[k]) fullBbox.max[k] = val;
          if (isBody) {
            if (val < bodyBbox.min[k]) bodyBbox.min[k] = val;
            if (val > bodyBbox.max[k]) bodyBbox.max[k] = val;
          }
        }
      }
    }
    if (node.name && Number.isFinite(nb.min[0])) {
      nodeBounds[node.name] = {
        min: nb.min.map((v) => Number(v.toFixed(4))),
        max: nb.max.map((v) => Number(v.toFixed(4))),
        center: [0, 1, 2].map((k) => Number(((nb.min[k] + nb.max[k]) / 2).toFixed(4))),
      };
    }
  }

  let geometryReport = null;
  if (opts.checkFullBodyBounds) {
    const refBox = Number.isFinite(bodyBbox.min[0]) ? bodyBbox : fullBbox;
    const height = fullBbox.max[1] - fullBbox.min[1];
    const bodyHeight = refBox.max[1] - refBox.min[1];
    const minY = fullBbox.min[1];
    const bodyCenterX = (refBox.min[0] + refBox.max[0]) / 2;
    const bodyCenterZ = (refBox.min[2] + refBox.max[2]) / 2;
    const fullCenterX = (fullBbox.min[0] + fullBbox.max[0]) / 2;
    const fullCenterZ = (fullBbox.min[2] + fullBbox.max[2]) / 2;

    const headBoneIdx = jointIndexByName.get('head');
    const headBoneY = headBoneIdx !== undefined ? worldMats[headBoneIdx][13] : null;
    const headBounds = nodeBounds.head ?? null;
    const faceMaskBounds = nodeBounds.face_mask ?? null;
    // Eye height estimate: midpoint of upper-half of head mesh (just above face_mask top edge)
    const estimatedEyeY = headBounds
      ? Number((headBounds.min[1] + (headBounds.max[1] - headBounds.min[1]) * 0.56).toFixed(4))
      : headBoneY !== null
        ? Number((headBoneY + 0.06).toFixed(4))
        : null;

    // Front (+Z) orientation proof: face_mask / work_badge / shoes toe should be +Z relative to head/body center
    const headCenterZ = headBounds ? headBounds.center[2] : 0;
    const faceMaskCenterZ = faceMaskBounds ? faceMaskBounds.center[2] : null;
    const frontFacingPlusZ =
      (faceMaskCenterZ !== null && faceMaskCenterZ > headCenterZ + 0.01) ||
      (nodeBounds.shoes && nodeBounds.shoes.max[2] > Math.abs(nodeBounds.shoes.min[2]));

    geometryReport = {
      fullMin: fullBbox.min.map((v) => Number(v.toFixed(4))),
      fullMax: fullBbox.max.map((v) => Number(v.toFixed(4))),
      standingHeightM: Number(height.toFixed(4)),
      bodyHeightM: Number(bodyHeight.toFixed(4)),
      minYM: Number(minY.toFixed(5)),
      bodyCenterXZ: [Number(bodyCenterX.toFixed(4)), Number(bodyCenterZ.toFixed(4))],
      fullCenterXZ: [Number(fullCenterX.toFixed(4)), Number(fullCenterZ.toFixed(4))],
      headBoneYM: headBoneY !== null ? Number(headBoneY.toFixed(4)) : null,
      estimatedEyeYM: estimatedEyeY,
      faceMaskCenterZ,
      headCenterZ,
      frontFacingPlusZ,
    };

    if (Math.abs(minY) > 0.001) {
      fail(`Ground contact |minY| = ${Math.abs(minY).toFixed(5)}m exceeds <= 0.001m`);
    }
    if (bodyHeight < 1.64 || bodyHeight > 1.8) {
      fail(`Standing height ${bodyHeight.toFixed(4)}m outside expected ~1.72m range [1.64, 1.80]`);
    }
    if (estimatedEyeY !== null && (estimatedEyeY < 1.48 || estimatedEyeY > 1.64)) {
      fail(`Estimated eye height ${estimatedEyeY}m outside expected ~1.56m range [1.48, 1.64]`);
    }
    if (Math.abs(bodyCenterX) > 0.03) {
      fail(`Body center X = ${bodyCenterX.toFixed(4)}m exceeds |centerX| <= 0.03m`);
    }
    if (Math.abs(bodyCenterZ) > 0.03) {
      fail(`Body center Z = ${bodyCenterZ.toFixed(4)}m exceeds |centerZ| <= 0.03m`);
    }
    if (!frontFacingPlusZ) {
      fail(`Character does not appear to face +Z (faceMaskCenterZ=${faceMaskCenterZ}, headCenterZ=${headCenterZ})`);
    }
  } else {
    geometryReport = {
      fullMin: fullBbox.min.map((v) => Number(v.toFixed(4))),
      fullMax: fullBbox.max.map((v) => Number(v.toFixed(4))),
      flashlightBounds: nodeBounds.flashlight_right ?? null,
      clipboardBounds: nodeBounds.clipboard_left ?? null,
    };
  }

  // 8. Full Animation Audit
  const animations = gltf.animations ?? [];
  const actualAnimNames = animations.map((a) => a.name ?? '<unnamed>');
  const expectedSet = new Set(opts.expectedAnims);
  const actualSet = new Set(actualAnimNames);

  const missingAnims = opts.expectedAnims.filter((n) => !actualSet.has(n));
  const extraAnims = actualAnimNames.filter((n) => !expectedSet.has(n));
  if (missingAnims.length > 0) {
    fail(`Missing required animation(s): ${missingAnims.join(', ')}`);
  }
  if (extraAnims.length > 0) {
    fail(`Unexpected extra animation(s): ${extraAnims.join(', ')}`);
  }
  if (actualAnimNames.length !== opts.expectedAnims.length) {
    fail(`Animation count ${actualAnimNames.length} !== expected ${opts.expectedAnims.length}`);
  }

  const rootNodeIdx = jointIndexByName.get('root') ?? anyNodeIndexByName.get('root');
  const hipsNodeIdx = jointIndexByName.get('hips') ?? anyNodeIndexByName.get('hips');
  const animReports = [];

  for (const anim of animations) {
    let duration = 0;
    let maxKeyframes = 0;
    const uniqueTimestamps = new Set();
    const animatedNodes = new Set();

    let rootMaxXZ = 0;
    let hipsNetXZ = 0;
    let hipsMaxXZ = 0;

    for (const ch of anim.channels ?? []) {
      if (ch.target?.node === undefined) continue;
      animatedNodes.add(nodes[ch.target.node]?.name ?? `node_${ch.target.node}`);
      const sampler = anim.samplers[ch.sampler];
      const inp = readAccessor(gltf, bin, sampler.input);
      if (inp.count > maxKeyframes) maxKeyframes = inp.count;
      for (let k = 0; k < inp.count; k++) {
        const t = inp.data[k];
        if (t > duration) duration = t;
        uniqueTimestamps.add(Math.round(t * 10000));
      }

      if (ch.target.path === 'translation') {
        const out = readAccessor(gltf, bin, sampler.output);
        const isCubic = sampler.interpolation === 'CUBICSPLINE';
        const getPos = (k) => {
          const b = isCubic ? (k * 3 + 1) * 3 : k * 3;
          return [out.data[b], out.data[b + 1], out.data[b + 2]];
        };
        if (inp.count > 0) {
          const p0 = getPos(0);
          const pEnd = getPos(inp.count - 1);
          const netXZ = Math.hypot(pEnd[0] - p0[0], pEnd[2] - p0[2]);
          let maxExcursionXZ = 0;
          for (let k = 0; k < inp.count; k++) {
            const pk = getPos(k);
            const d = Math.hypot(pk[0] - p0[0], pk[2] - p0[2]);
            if (d > maxExcursionXZ) maxExcursionXZ = d;
          }
          if (ch.target.node === rootNodeIdx) {
            rootMaxXZ = Math.max(rootMaxXZ, maxExcursionXZ);
          } else if (ch.target.node === hipsNodeIdx) {
            hipsNetXZ = Math.max(hipsNetXZ, netXZ);
            hipsMaxXZ = Math.max(hipsMaxXZ, maxExcursionXZ);
          }
        }
      }
    }

    if (duration <= 0.05) {
      fail(`Animation "${anim.name}" has degenerate duration ${duration.toFixed(4)}s`);
    }
    if (rootMaxXZ > 0.005) {
      fail(`Animation "${anim.name}" has horizontal root translation drift ${rootMaxXZ.toFixed(4)}m (> 0.005m)`);
    }
    if (LOOP_LOCOMOTION_ANIMS.has(anim.name) && hipsNetXZ > 0.02) {
      fail(`Loop animation "${anim.name}" has net horizontal hips drift ${hipsNetXZ.toFixed(4)}m (> 0.02m)`);
    }

    let knockCheck = null;
    if (anim.name === opts.knockAnimName) {
      knockCheck = detectKnockPeaks(gltf, bin, anim);
      if (knockCheck.best.count !== 3) {
        fail(
          `Animation "${anim.name}" failed 3-peak knock check: detected ${knockCheck.best.count} peak(s) ` +
            `(node=${knockCheck.best.node}, axis=${knockCheck.best.axis}, range=${knockCheck.best.range}m)`
        );
      }
    }

    animReports.push({
      name: anim.name,
      durationSec: Number(duration.toFixed(3)),
      keyframes: uniqueTimestamps.size,
      maxChannelKeyframes: maxKeyframes,
      channels: (anim.channels ?? []).length,
      animatedBones: animatedNodes.size,
      rootMaxXZ: Number(rootMaxXZ.toFixed(4)),
      hipsNetXZ: Number(hipsNetXZ.toFixed(4)),
      hipsMaxXZ: Number(hipsMaxXZ.toFixed(4)),
      ...(knockCheck ? { knockPeaks: knockCheck.best } : {}),
    });
  }

  return {
    exists: true,
    file: path.relative(ROOT, filePath),
    sizeBytes,
    sizeKiB,
    triangles: totalTriangles,
    meshStats,
    skinsCount: skins.length,
    boneCount: boneNames.length,
    boneNames,
    skinning: {
      totalSkinnedVertices,
      maxBoneInfluences,
      unweightedVertices,
      skinnedNodes: Array.from(skinnedNodeNames),
    },
    parenting: parentingReport,
    textures: texturesInfo,
    materials: materialsInfo,
    geometry: geometryReport,
    cameras: cameraCount,
    lights: punctualLights + lightNodes,
    animationsCount: animations.length,
    animations: animReports,
    failures,
    warnings,
  };
}

// ============================================================================
// Variant PNG Texture Audit
// ============================================================================

function auditVariantTextures() {
  const results = [];
  const failures = [];
  for (const filePath of VARIANT_PNGS) {
    const rel = path.relative(ROOT, filePath);
    if (!fs.existsSync(filePath)) {
      failures.push(`Missing variant texture: ${rel}`);
      results.push({ file: rel, exists: false });
      continue;
    }
    const buf = fs.readFileSync(filePath);
    const dims = parseImageDimensions(buf);
    const sizeKiB = Number((buf.length / 1024).toFixed(2));
    results.push({
      file: rel,
      exists: true,
      sizeBytes: buf.length,
      sizeKiB,
      format: dims.format,
      width: dims.width,
      height: dims.height,
    });
    if (dims.format !== 'png') {
      failures.push(`Variant texture ${rel} is not valid PNG (format=${dims.format})`);
    }
    if (dims.width !== EXPECTED_TEX_DIM || dims.height !== EXPECTED_TEX_DIM) {
      failures.push(
        `Variant texture ${rel} is ${dims.width}x${dims.height} (must be ${EXPECTED_TEX_DIM}x${EXPECTED_TEX_DIM})`
      );
    }
  }
  return { results, failures };
}

// ============================================================================
// Main Execution
// ============================================================================

function main() {
  const fullBody = auditGlb(CHAR_GLB, {
    maxTriangles: MAX_3P_TRIANGLES,
    mandatoryBones: MANDATORY_BONES_3P,
    optionalBones: OPTIONAL_BONES_3P,
    requiredSkinnedMeshes: REQUIRED_SKINNED_MESHES_3P,
    requiredStandaloneNodes: REQUIRED_STANDALONE_NODES_3P,
    checkAccessories: true,
    checkFullBodyBounds: true,
    expectedAnims: EXPECTED_ANIMS_3P,
    knockAnimName: 'interact_knock',
  });

  const fpArms = auditGlb(FP_GLB, {
    maxTriangles: MAX_3P_TRIANGLES,
    mandatoryBones: null, // FP arms uses upper-body subset
    requiredSkinnedMeshes: null,
    requiredStandaloneNodes: ['clipboard_left', 'flashlight_right'],
    checkAccessories: false,
    checkFullBodyBounds: false,
    expectedAnims: EXPECTED_ANIMS_FP,
    knockAnimName: 'knock',
  });

  const variants = auditVariantTextures();

  const allFailures = [
    ...fullBody.failures.map((f) => `[3P char_chenmo.glb] ${f}`),
    ...fpArms.failures.map((f) => `[1P char_chenmo_fp_arms.glb] ${f}`),
    ...variants.failures.map((f) => `[Variant PNG] ${f}`),
  ];

  const report = {
    passed: allFailures.length === 0,
    summary: {
      char_chenmo_glb: fullBody.exists
        ? `${fullBody.sizeBytes} B (${fullBody.sizeKiB} KiB), ${fullBody.triangles} tris, ${fullBody.boneCount} bones, ${fullBody.animationsCount} anims, maxInf=${fullBody.skinning.maxBoneInfluences}, unweighted=${fullBody.skinning.unweightedVertices}`
        : 'MISSING',
      char_chenmo_fp_arms_glb: fpArms.exists
        ? `${fpArms.sizeBytes} B (${fpArms.sizeKiB} KiB), ${fpArms.triangles} tris, ${fpArms.boneCount} bones, ${fpArms.animationsCount} anims, maxInf=${fpArms.skinning.maxBoneInfluences}, unweighted=${fpArms.skinning.unweightedVertices}`
        : 'MISSING',
      variant_textures: variants.results.map((v) =>
        v.exists ? `${path.basename(v.file)}: ${v.width}x${v.height} (${v.sizeKiB} KiB)` : `${v.file}: MISSING`
      ),
    },
    fullBody,
    fpArms,
    variants: variants.results,
    failures: allFailures,
  };

  console.log(JSON.stringify(report, null, 2));

  if (allFailures.length > 0) {
    console.error(`\nFAILED (${allFailures.length} issue(s)):`);
    for (const f of allFailures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\nPASS: All Chen Mo GLB & variant texture audits succeeded.');
}

main();
