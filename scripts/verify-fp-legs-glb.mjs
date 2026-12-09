#!/usr/bin/env node
/**
 * Automated GLB Audit for Chen Mo First-Person Lower-Body Legs (char_chenmo_fp_legs.glb).
 * Zero external npm dependencies (pure Node.js built-ins). Exits non-zero on ANY failure.
 *
 * Usage: node scripts/verify-fp-legs-glb.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FP_LEGS_GLB = path.resolve(ROOT, 'public/models/char_chenmo_fp_legs.glb');

const MAX_GLB_BYTES = 320 * 1024; // < 320 KiB (327,680 bytes)
const MAX_TRIANGLES = 4500;
const EXPECTED_TEX_DIM = 512;

const MANDATORY_BONES = [
  'root',
  'hips',
  'spine',
  'thigh_L',
  'shin_L',
  'foot_L',
  'thigh_R',
  'shin_R',
  'foot_R',
];

const REQUIRED_SKINNED_MESHES = ['jacket_hem', 'pants', 'shoes'];
const EXPECTED_ANIMS = ['idle', 'walk', 'run', 'stomp'];
const LOOP_ANIMS = new Set(['idle', 'walk', 'run']);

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
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`File too small to be GLB: ${filePath}`);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`Invalid GLB magic in ${filePath}`);
  if (buf.readUInt32LE(4) !== 2) throw new Error(`Unsupported glTF version in ${filePath}`);

  let offset = 12;
  let gltf = null;
  let bin = Buffer.alloc(0);
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    if (chunkType === 0x4e4f534a) gltf = JSON.parse(chunkData.toString('utf8'));
    else if (chunkType === 0x004e4942) bin = chunkData;
    offset += 8 + chunkLen;
  }
  if (!gltf) throw new Error(`Missing JSON chunk in ${filePath}`);
  return { gltf, bin, sizeBytes: buf.length };
}

function parseImageDimensions(buf) {
  if (!buf || buf.length < 24) return { format: 'unknown', width: 0, height: 0 };
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return { format: 'unknown', width: 0, height: 0 };
}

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
  return { data: out, count, numComp, acc };
}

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
  m[4] = (xy - wz) * sy;
  m[5] = (1 - (xx + zz)) * sy;
  m[6] = (yz + wx) * sy;
  m[8] = (xz + wy) * sz;
  m[9] = (yz - wx) * sz;
  m[10] = (1 - (xx + yy)) * sz;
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

function computeWorldMatrices(gltf, overridesByNode = null) {
  const nodes = gltf.nodes ?? [];
  const sceneIdx = gltf.scene ?? 0;
  const roots = gltf.scenes?.[sceneIdx]?.nodes ?? [];
  const world = new Array(nodes.length);
  const visit = (idx, parentMat) => {
    const ov = overridesByNode ? overridesByNode.get(idx) : null;
    const wm = mat4Mul(parentMat, nodeLocalMatrix(nodes[idx], ov));
    world[idx] = wm;
    for (const ch of nodes[idx].children ?? []) visit(ch, wm);
  };
  const id = mat4Identity();
  for (const r of roots) visit(r, id);
  for (let i = 0; i < nodes.length; i++) {
    if (!world[i]) world[i] = nodeLocalMatrix(nodes[i], overridesByNode?.get(i) ?? null);
  }
  return world;
}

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
  if (numComp === 4 && !isCubic) return quatSlerp(getVal(lo), getVal(hi), alpha);

  const v0 = getVal(lo);
  const v1 = getVal(hi);
  const res = new Array(numComp);
  for (let c = 0; c < numComp; c++) res[c] = v0[c] + (v1[c] - v0[c]) * alpha;
  if (numComp === 4) {
    const len = Math.hypot(res[0], res[1], res[2], res[3]) || 1;
    return [res[0] / len, res[1] / len, res[2] / len, res[3] / len];
  }
  return res;
}

function main() {
  const failures = [];
  const fail = (msg) => failures.push(msg);

  if (!fs.existsSync(FP_LEGS_GLB)) {
    console.error(`FAILED: Missing ${path.relative(ROOT, FP_LEGS_GLB)}`);
    process.exit(1);
  }

  const { gltf, bin, sizeBytes } = parseGlb(FP_LEGS_GLB);
  const sizeKiB = Number((sizeBytes / 1024).toFixed(2));
  if (sizeBytes >= MAX_GLB_BYTES) {
    fail(`File size ${sizeBytes} B (${sizeKiB} KiB) exceeds budget < ${MAX_GLB_BYTES} B (320 KiB)`);
  }

  const nodes = gltf.nodes ?? [];
  const skins = gltf.skins ?? [];

  // 0. Zero `.001` naming pollution check
  const pollutedNames = [];
  for (const n of nodes) if (/\.\d{3}$/.test(n.name ?? '')) pollutedNames.push(`node:${n.name}`);
  for (const m of gltf.meshes ?? []) if (/\.\d{3}$/.test(m.name ?? '')) pollutedNames.push(`mesh:${m.name}`);
  for (const a of gltf.animations ?? []) if (/\.\d{3}$/.test(a.name ?? '')) pollutedNames.push(`anim:${a.name}`);
  if (pollutedNames.length > 0) {
    fail(`Found Blender duplicate suffixes (.001): ${pollutedNames.join(', ')}`);
  }

  // 1. Triangle count & per-mesh stats
  let totalTriangles = 0;
  const meshStats = {};
  for (let mIdx = 0; mIdx < (gltf.meshes ?? []).length; mIdx++) {
    const mesh = gltf.meshes[mIdx];
    let tris = 0;
    let verts = 0;
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      const posAcc = prim.attributes?.POSITION !== undefined ? gltf.accessors[prim.attributes.POSITION] : null;
      const vCount = posAcc?.count ?? 0;
      verts += vCount;
      const iCount = prim.indices !== undefined ? gltf.accessors[prim.indices].count : vCount;
      if (mode === 4) tris += Math.floor(iCount / 3);
      else if (mode === 5 || mode === 6) tris += Math.max(0, iCount - 2);
    }
    totalTriangles += tris;
    meshStats[mesh.name ?? `mesh_${mIdx}`] = { triangles: tris, vertices: verts };
  }
  if (totalTriangles >= MAX_TRIANGLES) {
    fail(`Triangle count ${totalTriangles} exceeds budget < ${MAX_TRIANGLES}`);
  }

  // 2. Zero extra cameras / lights
  const cameraCount = (gltf.cameras?.length ?? 0) + nodes.filter((n) => n.camera !== undefined).length;
  const lightCount =
    (gltf.extensions?.KHR_lights_punctual?.lights?.length ?? 0) +
    nodes.filter((n) => n.extensions?.KHR_lights_punctual !== undefined).length;
  if (cameraCount > 0) fail(`Found ${cameraCount} camera(s) in GLB (must be 0)`);
  if (lightCount > 0) fail(`Found ${lightCount} light(s) in GLB (must be 0)`);

  // 3. Skeleton & Bone Check
  if (skins.length !== 1) fail(`Expected single shared skin (skins.length === 1), got ${skins.length}`);
  const jointIndices = skins[0]?.joints ?? [];
  const boneNames = jointIndices.map((idx) => nodes[idx]?.name ?? `<unnamed_${idx}>`);
  const jointIndexByName = new Map();
  const jointSlotByName = new Map();
  jointIndices.forEach((nIdx, slot) => {
    const name = nodes[nIdx]?.name;
    if (name) {
      jointIndexByName.set(name, nIdx);
      jointSlotByName.set(name, slot);
    }
  });

  const boneSet = new Set(boneNames);
  const missingBones = MANDATORY_BONES.filter((b) => !boneSet.has(b));
  const extraBones = boneNames.filter((b) => !MANDATORY_BONES.includes(b));
  if (missingBones.length > 0) fail(`Missing mandatory bones: ${missingBones.join(', ')}`);
  if (extraBones.length > 0) fail(`Unexpected extra bones: ${extraBones.join(', ')}`);

  // 4. Skinning integrity
  let maxBoneInfluences = 0;
  let unweightedVertices = 0;
  let totalSkinnedVertices = 0;
  const skinnedNodes = new Set();
  for (const node of nodes) {
    if (node.mesh === undefined || node.skin === undefined) continue;
    if (node.name) skinnedNodes.add(node.name);
    const mesh = gltf.meshes[node.mesh];
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.JOINTS_0 === undefined || prim.attributes?.WEIGHTS_0 === undefined) {
        fail(`Skinned node "${node.name}" missing JOINTS_0/WEIGHTS_0`);
        continue;
      }
      const w0 = readAccessor(gltf, bin, prim.attributes.WEIGHTS_0);
      totalSkinnedVertices += w0.count;
      for (let v = 0; v < w0.count; v++) {
        let inf = 0;
        let sum = 0;
        for (let c = 0; c < 4; c++) {
          const wt = w0.data[v * 4 + c];
          if (wt > 1e-4) inf++;
          sum += wt;
        }
        if (inf > maxBoneInfluences) maxBoneInfluences = inf;
        if (sum < 0.01) unweightedVertices++;
      }
    }
  }
  if (maxBoneInfluences > 4) fail(`Max bone influences ${maxBoneInfluences} > 4`);
  if (unweightedVertices > 0) fail(`Found ${unweightedVertices} unweighted vertices`);
  for (const req of REQUIRED_SKINNED_MESHES) {
    if (!skinnedNodes.has(req)) fail(`Required skinned mesh "${req}" missing`);
  }

  // 5. Textures & Materials
  const images = gltf.images ?? [];
  if (images.length !== 1) fail(`Expected exactly 1 embedded 512x512 atlas texture, got ${images.length}`);
  const textures = images.map((img, i) => {
    const bv = gltf.bufferViews[img.bufferView];
    const imgBuf = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
    const dims = parseImageDimensions(imgBuf);
    if (dims.width !== EXPECTED_TEX_DIM || dims.height !== EXPECTED_TEX_DIM) {
      fail(`Embedded texture[${i}] is ${dims.width}x${dims.height} (expected 512x512)`);
    }
    return { name: img.name ?? `image_${i}`, bytes: imgBuf.length, width: dims.width, height: dims.height };
  });
  const materials = (gltf.materials ?? []).map((m) => ({
    name: m.name,
    emissive: m.emissiveFactor ?? [0, 0, 0],
    roughness: Number((m.pbrMetallicRoughness?.roughnessFactor ?? 1).toFixed(3)),
  }));
  for (const m of materials) {
    if (Math.max(...m.emissive) > 0.001) fail(`Material "${m.name}" has non-zero emissive`);
  }

  // 6. Rest-pose World Bounds, Orientation (+Z Front, +X Left, -X Right) & Ground Contact
  const restWorld = computeWorldMatrices(gltf);
  const fullMin = [Infinity, Infinity, Infinity];
  const fullMax = [-Infinity, -Infinity, -Infinity];
  const nodeBounds = {};

  // Collect shoe vertices partitioned by left/right foot for animated sole-height audit
  const shoeVertsL = [];
  const shoeVertsR = [];

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    const wm = restWorld[nIdx];
    const nbMin = [Infinity, Infinity, Infinity];
    const nbMax = [-Infinity, -Infinity, -Infinity];
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const pos = readAccessor(gltf, bin, prim.attributes.POSITION);
      for (let v = 0; v < pos.count; v++) {
        const p = transformPoint(wm, pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2]);
        for (let k = 0; k < 3; k++) {
          if (p[k] < nbMin[k]) nbMin[k] = p[k];
          if (p[k] > nbMax[k]) nbMax[k] = p[k];
          if (p[k] < fullMin[k]) fullMin[k] = p[k];
          if (p[k] > fullMax[k]) fullMax[k] = p[k];
        }
        if (node.name === 'shoes') {
          if (p[0] >= 0) shoeVertsL.push(p);
          else shoeVertsR.push(p);
        }
      }
    }
    if (node.name && Number.isFinite(nbMin[0])) {
      nodeBounds[node.name] = {
        min: nbMin.map((v) => Number(v.toFixed(4))),
        max: nbMax.map((v) => Number(v.toFixed(4))),
      };
    }
  }

  const minY = fullMin[1];
  const maxY = fullMax[1];
  const centerX = (fullMin[0] + fullMax[0]) * 0.5;
  const centerZ = (fullMin[2] + fullMax[2]) * 0.5;
  if (Math.abs(minY) > 0.002) fail(`Rest-pose |minY| = ${Math.abs(minY).toFixed(5)}m exceeds <= 0.002m`);
  if (maxY > 0.93) fail(`Rest-pose maxY = ${maxY.toFixed(4)}m exceeds 0.93m (occludes thighs / catches flashlight bloom!)`);
  if (maxY < 0.86) fail(`Rest-pose maxY = ${maxY.toFixed(4)}m too low (jacket waist hem missing?)`);
  if (skinnedNodes.has('vest_hem')) fail('Found deprecated high vest_hem dome in FP legs GLB');
  if (nodeBounds.pants && nodeBounds.pants.max[1] > 0.866) {
    fail(`Pants top ${nodeBounds.pants.max[1]}m exceeds 0.866m (risks poking through jacket_hem closure)`);
  }
  if (Math.abs(centerX) > 0.03) fail(`|centerX| = ${Math.abs(centerX).toFixed(4)}m > 0.03m`);

  const footLIdx = jointIndexByName.get('foot_L');
  const footRIdx = jointIndexByName.get('foot_R');
  const hipsIdx = jointIndexByName.get('hips');
  const rootIdx = jointIndexByName.get('root');

  const footLRestX = restWorld[footLIdx][12];
  const footRRestX = restWorld[footRIdx][12];
  if (!(footLRestX > 0.05 && footRRestX < -0.05)) {
    fail(`Foot X polarity wrong (expected foot_L > +0.05, foot_R < -0.05; got L=${footLRestX.toFixed(4)}, R=${footRRestX.toFixed(4)})`);
  }
  const shoesFacingPlusZ = nodeBounds.shoes && nodeBounds.shoes.max[2] > Math.abs(nodeBounds.shoes.min[2]);
  if (!shoesFacingPlusZ) {
    fail(`Shoes do not point +Z in glTF (shoes bounds Z: ${JSON.stringify(nodeBounds.shoes)})`);
  }

  // Inverse bind matrices for exact skinned shoe sole height evaluation during animations
  const ibmAcc = readAccessor(gltf, bin, skins[0].inverseBindMatrices);
  const getIBM = (jointSlot) => ibmAcc.data.subarray(jointSlot * 16, jointSlot * 16 + 16);
  const ibmFootL = getIBM(jointSlotByName.get('foot_L'));
  const ibmFootR = getIBM(jointSlotByName.get('foot_R'));

  // 7. Animation Audit (4 exact clips: idle, walk, run, stomp)
  const animations = gltf.animations ?? [];
  const actualNames = animations.map((a) => a.name ?? '<unnamed>');
  const missingAnims = EXPECTED_ANIMS.filter((n) => !actualNames.includes(n));
  const extraAnims = actualNames.filter((n) => !EXPECTED_ANIMS.includes(n));
  if (missingAnims.length > 0) fail(`Missing animation(s): ${missingAnims.join(', ')}`);
  if (extraAnims.length > 0) fail(`Unexpected extra animation(s): ${extraAnims.join(', ')}`);

  const expectedDurations = {
    idle: [2.35, 2.45],
    walk: [0.95, 1.05],
    run: [0.62, 0.72],
    stomp: [0.55, 0.65],
  };

  const restHipsY = restWorld[hipsIdx][13];
  const animReports = [];

  for (const anim of animations) {
    let duration = 0;
    const decoded = [];
    let rootMaxXZ = 0;
    let hipsNetXZ = 0;

    for (const ch of anim.channels ?? []) {
      if (ch.target?.node === undefined) continue;
      const sampler = anim.samplers[ch.sampler];
      const inp = readAccessor(gltf, bin, sampler.input);
      const out = readAccessor(gltf, bin, sampler.output);
      const maxT = inp.count > 0 ? inp.data[inp.count - 1] : 0;
      if (maxT > duration) duration = maxT;
      decoded.push({
        node: ch.target.node,
        path: ch.target.path,
        interpolation: sampler.interpolation ?? 'LINEAR',
        times: inp.data,
        values: out.data,
        numComp: out.numComp,
      });

      if (ch.target.path === 'translation' && inp.count > 0) {
        const isCubic = sampler.interpolation === 'CUBICSPLINE';
        const getP = (k) => {
          const b = isCubic ? (k * 3 + 1) * 3 : k * 3;
          return [out.data[b], out.data[b + 1], out.data[b + 2]];
        };
        const p0 = getP(0);
        const pEnd = getP(inp.count - 1);
        const netXZ = Math.hypot(pEnd[0] - p0[0], pEnd[2] - p0[2]);
        let maxXZ = 0;
        for (let k = 0; k < inp.count; k++) {
          const pk = getP(k);
          maxXZ = Math.max(maxXZ, Math.hypot(pk[0] - p0[0], pk[2] - p0[2]));
        }
        if (ch.target.node === rootIdx) rootMaxXZ = Math.max(rootMaxXZ, maxXZ);
        if (ch.target.node === hipsIdx) hipsNetXZ = Math.max(hipsNetXZ, netXZ);
      }
    }

    const durRange = expectedDurations[anim.name];
    if (durRange && (duration < durRange[0] || duration > durRange[1])) {
      fail(`Animation "${anim.name}" duration ${duration.toFixed(3)}s outside expected [${durRange[0]}, ${durRange[1]}]s`);
    }
    if (rootMaxXZ > 0.005) fail(`Animation "${anim.name}" root XZ drift ${rootMaxXZ.toFixed(4)}m > 0.005m`);
    if (LOOP_ANIMS.has(anim.name) && hipsNetXZ > 0.015) {
      fail(`Loop animation "${anim.name}" hips net XZ drift ${hipsNetXZ.toFixed(4)}m > 0.015m`);
    }

    // Sample FK across clip to verify shoe sole heights, seamless looping, and stomp profile
    const samples = 60;
    let minSoleL = Infinity, maxSoleL = -Infinity;
    let minSoleR = Infinity, maxSoleR = -Infinity;
    let peakSoleRT = 0;
    let minHipsDy = Infinity;
    let soleRAt056 = null;
    let soleRAt100 = null;
    let startFootL = null, endFootL = null;
    let startFootR = null, endFootR = null;

    for (let s = 0; s <= samples; s++) {
      const u = s / samples;
      const t = u * duration;
      const overrides = new Map();
      for (const ch of decoded) {
        let ov = overrides.get(ch.node);
        if (!ov) {
          ov = {};
          overrides.set(ch.node, ov);
        }
        ov[ch.path] = sampleChannel(ch.times, ch.values, ch.numComp, ch.interpolation, t);
      }
      const wm = computeWorldMatrices(gltf, overrides);
      const skinMatL = mat4Mul(wm[footLIdx], ibmFootL);
      const skinMatR = mat4Mul(wm[footRIdx], ibmFootR);

      let frameMinL = Infinity;
      for (const v of shoeVertsL) {
        const y = skinMatL[1] * v[0] + skinMatL[5] * v[1] + skinMatL[9] * v[2] + skinMatL[13];
        if (y < frameMinL) frameMinL = y;
      }
      let frameMinR = Infinity;
      for (const v of shoeVertsR) {
        const y = skinMatR[1] * v[0] + skinMatR[5] * v[1] + skinMatR[9] * v[2] + skinMatR[13];
        if (y < frameMinR) frameMinR = y;
      }

      if (frameMinL < minSoleL) minSoleL = frameMinL;
      if (frameMinL > maxSoleL) maxSoleL = frameMinL;
      if (frameMinR < minSoleR) minSoleR = frameMinR;
      if (frameMinR > maxSoleR) {
        maxSoleR = frameMinR;
        peakSoleRT = u;
      }

      const hipsDy = wm[hipsIdx][13] - restHipsY;
      if (hipsDy < minHipsDy) minHipsDy = hipsDy;

      if (Math.abs(u - 0.56) < 0.012) soleRAt056 = frameMinR;
      if (s === 0) {
        startFootL = [wm[footLIdx][12], wm[footLIdx][13], wm[footLIdx][14]];
        startFootR = [wm[footRIdx][12], wm[footRIdx][13], wm[footRIdx][14]];
      }
      if (s === samples) {
        soleRAt100 = frameMinR;
        endFootL = [wm[footLIdx][12], wm[footLIdx][13], wm[footLIdx][14]];
        endFootR = [wm[footRIdx][12], wm[footRIdx][13], wm[footRIdx][14]];
      }
    }

    const loopGapL = Math.hypot(endFootL[0] - startFootL[0], endFootL[1] - startFootL[1], endFootL[2] - startFootL[2]);
    const loopGapR = Math.hypot(endFootR[0] - startFootR[0], endFootR[1] - startFootR[1], endFootR[2] - startFootR[2]);
    if (LOOP_ANIMS.has(anim.name) && (loopGapL > 0.005 || loopGapR > 0.005)) {
      fail(`Loop animation "${anim.name}" not seamless (loopGap L=${loopGapL.toFixed(4)}m, R=${loopGapR.toFixed(4)}m)`);
    }

    if (anim.name === 'idle') {
      if (minSoleL < -0.006 || maxSoleL > 0.008 || minSoleR < -0.006 || maxSoleR > 0.008) {
        fail(`Animation "idle" feet do not stay planted on z=0 (L=[${minSoleL.toFixed(4)}, ${maxSoleL.toFixed(4)}], R=[${minSoleR.toFixed(4)}, ${maxSoleR.toFixed(4)}])`);
      }
    }
    if (anim.name === 'walk') {
      if (Math.min(minSoleL, minSoleR) < -0.025) {
        fail(`Animation "walk" shoe penetrates floor too deeply: minSole=${Math.min(minSoleL, minSoleR).toFixed(4)}m`);
      }
    }
    if (anim.name === 'stomp') {
      if (maxSoleR < 0.15 || maxSoleR > 0.22) {
        fail(`Animation "stomp" right shoe peak lift ${maxSoleR.toFixed(4)}m outside expected [0.15, 0.22]m`);
      }
      if (peakSoleRT < 0.25 || peakSoleRT > 0.44) {
        fail(`Animation "stomp" peak lift timing t=${peakSoleRT.toFixed(3)} outside expected [0.25, 0.44]`);
      }
      if (soleRAt056 === null || Math.abs(soleRAt056) > 0.015) {
        fail(`Animation "stomp" right shoe not back on floor by t=0.56 (soleR=${soleRAt056?.toFixed(4)}m)`);
      }
      if (soleRAt100 === null || Math.abs(soleRAt100) > 0.006) {
        fail(`Animation "stomp" right shoe not settled at rest by t=1.0 (soleR=${soleRAt100?.toFixed(4)}m)`);
      }
      if (minSoleL < -0.010 || maxSoleL > 0.015) {
        fail(`Animation "stomp" supporting left shoe drifted off ground: [${minSoleL.toFixed(4)}, ${maxSoleL.toFixed(4)}]m`);
      }
      if (minHipsDy > -0.005) {
        fail(`Animation "stomp" missing subtle hips impact shock dip (minHipsDy=${minHipsDy.toFixed(4)}m)`);
      }
    }

    animReports.push({
      name: anim.name,
      durationSec: Number(duration.toFixed(3)),
      channels: (anim.channels ?? []).length,
      rootMaxXZ: Number(rootMaxXZ.toFixed(4)),
      hipsNetXZ: Number(hipsNetXZ.toFixed(4)),
      soleYRangeL: [Number(minSoleL.toFixed(4)), Number(maxSoleL.toFixed(4))],
      soleYRangeR: [Number(minSoleR.toFixed(4)), Number(maxSoleR.toFixed(4))],
      ...(anim.name === 'stomp'
        ? {
            peakLiftRM: Number(maxSoleR.toFixed(4)),
            peakLiftNormT: Number(peakSoleRT.toFixed(3)),
            soleRAt056M: soleRAt056 !== null ? Number(soleRAt056.toFixed(4)) : null,
            minHipsShockM: Number(minHipsDy.toFixed(4)),
          }
        : {}),
      loopGapM: Number(Math.max(loopGapL, loopGapR).toFixed(5)),
    });
  }

  const report = {
    passed: failures.length === 0,
    file: path.relative(ROOT, FP_LEGS_GLB),
    sizeBytes,
    sizeKiB,
    triangles: totalTriangles,
    meshStats,
    boneCount: boneNames.length,
    boneNames,
    skinning: {
      totalSkinnedVertices,
      maxBoneInfluences,
      unweightedVertices,
      skinnedNodes: Array.from(skinnedNodes),
    },
    textures,
    materials,
    geometry: {
      fullMin: fullMin.map((v) => Number(v.toFixed(4))),
      fullMax: fullMax.map((v) => Number(v.toFixed(4))),
      minYM: Number(minY.toFixed(5)),
      maxYM: Number(maxY.toFixed(4)),
      centerXZ: [Number(centerX.toFixed(4)), Number(centerZ.toFixed(4))],
      footLRestX: Number(footLRestX.toFixed(4)),
      footRRestX: Number(footRRestX.toFixed(4)),
      shoesFacingPlusZ,
      nodeBounds,
    },
    cameras: cameraCount,
    lights: lightCount,
    animationsCount: animations.length,
    animations: animReports,
    failures,
  };

  console.log(JSON.stringify(report, null, 2));
  if (failures.length > 0) {
    console.error(`\nFAILED (${failures.length} issue(s)):`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\nPASS: char_chenmo_fp_legs.glb audit succeeded.');
}

main();
