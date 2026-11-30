import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CompiledFloorData } from '../utils/buildingLayouts';
import {
  applyParticleShockwave,
  applyPendulumShockwave,
  createFloorParticlePool,
  createPendulumState,
  generateFloorEnvDetails,
  stepFloorParticles,
  stepPendulumSprings,
  type FloorEnvDetailLayout,
  type FloorParticlePool,
  type PendulumSpringState,
} from '../utils/environmentDynamics';

export interface LampSyncTarget {
  id: string;
  x: number;
  z: number;
  rig: {
    group: THREE.Group;
  };
}

export interface FloorEnvironmentRig {
  group: THREE.Group;
  details: FloorEnvDetailLayout;
  totalParticleCount: number;
  cableCount: number;
  pipeCount: number;
  cobwebCount: number;
  triggerStomp: (originX: number, originZ: number, strength?: number) => number;
  update: (
    elapsed: number,
    dt: number,
    playerX: number,
    playerZ: number,
    playerVx: number,
    playerVz: number,
    cameraYaw: number
  ) => void;
  syncLamps: (lamps: readonly LampSyncTarget[]) => ReadonlyMap<string, { dx: number; dz: number }>;
  dispose: () => void;
}

// Module-scope reusable scratch objects (zero GC allocations per frame)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _emberHot = new THREE.Color(0xff7e24);
const _emberDeep = new THREE.Color(0xc9260c);
const _smokeBase = new THREE.Color(0x9bb8c2);
const _splashBase = new THREE.Color(0x6e838e);
const _dripRippleBase = new THREE.Color(0x94bac4);
const _bakeMat = new THREE.Matrix4();
const _bakePos = new THREE.Vector3();
const _bakeQuat = new THREE.Quaternion();
const _bakeScale = new THREE.Vector3(1, 1, 1);
const _bakeEuler = new THREE.Euler();

function normalizeForMerge(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  if (matrix) nonIndexed.applyMatrix4(matrix);
  for (const name of Object.keys(nonIndexed.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
      nonIndexed.deleteAttribute(name);
    }
  }
  return nonIndexed;
}

// ================= PROCEDURAL FOLKLORE CANVAS TEXTURES =================

function createCobwebTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const ox = size * 0.5;
    const oy = 14;
    const rays = 11;
    const maxR = size * 0.88;

    // Fine dusty silk radial spokes
    ctx.strokeStyle = 'rgba(214, 212, 198, 0.52)';
    ctx.lineWidth = 1.1;
    const rayAngles: number[] = [];
    for (let i = 0; i < rays; i++) {
      const t = i / (rays - 1);
      const angle = 0.24 + t * (Math.PI - 0.48);
      rayAngles.push(angle);
      const len = maxR * (0.72 + Math.sin(i * 2.1) * 0.16);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(angle) * len, oy + Math.sin(angle) * len);
      ctx.stroke();
    }

    // Sagging concentric silk catenary arcs
    const rings = 9;
    for (let r = 1; r <= rings; r++) {
      const frac = r / (rings + 0.6);
      const radius = maxR * 0.14 + maxR * 0.68 * Math.pow(frac, 1.12);
      ctx.strokeStyle = `rgba(208, 206, 190, ${0.44 - frac * 0.22})`;
      ctx.lineWidth = r % 3 === 0 ? 1.15 : 0.78;
      ctx.beginPath();
      for (let i = 0; i < rayAngles.length - 1; i++) {
        const a1 = rayAngles[i];
        const a2 = rayAngles[i + 1];
        const r1 = radius * (0.94 + Math.sin(r * 3.1 + i * 1.7) * 0.06);
        const r2 = radius * (0.94 + Math.sin(r * 3.1 + (i + 1) * 1.7) * 0.06);
        const x1 = ox + Math.cos(a1) * r1;
        const y1 = oy + Math.sin(a1) * r1;
        const x2 = ox + Math.cos(a2) * r2;
        const y2 = oy + Math.sin(a2) * r2;
        const midX = (x1 + x2) * 0.5;
        const midY = (y1 + y2) * 0.5 + 4.5 * frac;
        if (i === 0) ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(midX, midY, x2, y2);
      }
      ctx.stroke();
    }

    // Subtle trapped dust motes on upper strands
    ctx.fillStyle = 'rgba(196, 192, 174, 0.36)';
    for (let d = 0; d < 28; d++) {
      const a = 0.35 + ((d * 73) % 100) / 100 * (Math.PI - 0.7);
      const rad = 26 + ((d * 47) % 150);
      ctx.beginPath();
      ctx.arc(ox + Math.cos(a) * rad, oy + Math.sin(a) * rad, 1.1 + (d % 3) * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createJossPaperTexture(maxAnisotropy: number, isWindyScrap: boolean): THREE.CanvasTexture {
  const w = 128;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // Slightly ragged hand-cut coarse yellow-straw paper rectangle
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(10, 12);
    ctx.lineTo(w - 12, 9);
    ctx.lineTo(w - 8, h - 13);
    ctx.lineTo(13, h - 10);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (isWindyScrap) {
      grad.addColorStop(0, '#cfc8b0');
      grad.addColorStop(0.5, '#b6ae93');
      grad.addColorStop(1, '#988f76');
    } else {
      grad.addColorStop(0, '#d9be6c');
      grad.addColorStop(0.55, '#c7a450');
      grad.addColorStop(1, '#a98237');
    }
    ctx.fillStyle = grad;
    ctx.fill();

    // Coarse paper straw fibers
    ctx.strokeStyle = isWindyScrap ? 'rgba(84, 78, 64, 0.22)' : 'rgba(116, 82, 26, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 42; i++) {
      const fx = 14 + ((i * 37) % (w - 28));
      const fy = 14 + ((i * 53) % (h - 28));
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + ((i % 2 === 0 ? 1 : -1) * (5 + (i % 7))), fy + 3);
      ctx.stroke();
    }

    if (!isWindyScrap) {
      // Traditional stamped inner rectangular ritual border & punched copper-coin slots
      ctx.strokeStyle = 'rgba(138, 42, 24, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 26, w - 48, h - 52);

      // Three punched dark-edged coin/square holes characteristic of Chinese 纸钱
      ctx.fillStyle = 'rgba(32, 22, 12, 0.72)';
      const holeY = [46, 80, 114];
      for (const cy of holeY) {
        ctx.fillRect(w * 0.5 - 9, cy - 9, 18, 18);
        ctx.strokeStyle = 'rgba(232, 206, 126, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(w * 0.5 - 9, cy - 9, 18, 18);
      }
    } else {
      // Faint 1999 newsprint lines on rooftop windblown paper scraps
      ctx.fillStyle = 'rgba(56, 52, 46, 0.36)';
      for (let row = 0; row < 7; row++) {
        ctx.fillRect(22, 28 + row * 16, w - 44 - (row % 3) * 14, 4);
      }
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSmokePuffTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const blobs = [
      { x: 64, y: 64, r: 52, a: 0.45 },
      { x: 52, y: 56, r: 34, a: 0.32 },
      { x: 76, y: 70, r: 30, a: 0.28 },
      { x: 60, y: 76, r: 28, a: 0.24 },
    ];
    for (const b of blobs) {
      const g = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(218, 232, 238, ${b.a})`);
      g.addColorStop(0.55, `rgba(176, 198, 206, ${b.a * 0.42})`);
      g.addColorStop(1, 'rgba(150, 175, 185, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSplashRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Outer primary splash ring
    const g1 = ctx.createRadialGradient(cx, cy, size * 0.3, cx, cy, size * 0.48);
    g1.addColorStop(0, 'rgba(200, 232, 245, 0)');
    g1.addColorStop(0.45, 'rgba(218, 242, 255, 0.85)');
    g1.addColorStop(0.68, 'rgba(175, 214, 232, 0.45)');
    g1.addColorStop(1, 'rgba(175, 214, 232, 0)');
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Inner secondary ripple ring
    ctx.strokeStyle = 'rgba(210, 236, 248, 0.48)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// ================= FLOOR ENVIRONMENT RIG FACTORY =================

interface DynamicCableBinding {
  pivot: THREE.Group;
  spring: PendulumSpringState;
}

export function createFloorEnvironmentRig(
  floorData: CompiledFloorData,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): FloorEnvironmentRig {
  const group = new THREE.Group();
  const details = generateFloorEnvDetails(floorData);
  const pool: FloorParticlePool = createFloorParticlePool(floorData, details);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  // 1. Cast-iron water / heating pipes (merged into 1 static mesh)
  if (details.pipes.length > 0) {
    const pipeGeos: THREE.BufferGeometry[] = [];
    for (const p of details.pipes) {
      const curve = new THREE.LineCurve3(
        new THREE.Vector3(p.startX, p.startY, p.startZ),
        new THREE.Vector3(p.endX, p.endY, p.endZ)
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 4, p.radius, 6, false);
      pipeGeos.push(normalizeForMerge(tubeGeo));

      // Pipe mounting bracket collars
      const isAlongX = Math.abs(p.endX - p.startX) >= Math.abs(p.endZ - p.startZ);
      for (const cp of p.clampPositions) {
        const collarGeo = new THREE.CylinderGeometry(p.radius * 1.42, p.radius * 1.42, 0.055, 7);
        _bakeEuler.set(isAlongX ? 0 : Math.PI / 2, 0, isAlongX ? Math.PI / 2 : 0);
        _bakeQuat.setFromEuler(_bakeEuler);
        _bakePos.set(cp.x, cp.y, cp.z);
        _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
        pipeGeos.push(normalizeForMerge(collarGeo, _bakeMat));
      }
    }

    const mergedPipes = mergeGeometries(pipeGeos, false);
    for (const g of pipeGeos) g.dispose();
    if (mergedPipes) {
      mergedPipes.computeBoundingSphere();
      const pipeMat = new THREE.MeshStandardMaterial({
        color: 0x354439,
        roughness: 0.72,
        metalness: 0.42,
      });
      ownedGeos.push(mergedPipes);
      ownedMats.push(pipeMat);
      const pipeMesh = new THREE.Mesh(mergedPipes, pipeMat);
      pipeMesh.castShadow = false;
      pipeMesh.receiveShadow = true;
      group.add(pipeMesh);
    }
  }

  // 2. Overhead power cables (static spans merged into 1 mesh; swaying spans in pendulum pivots + ceramic insulators)
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1e221d,
    roughness: 0.78,
    metalness: 0.12,
  });
  ownedMats.push(cableMat);

  const staticCableGeos: THREE.BufferGeometry[] = [];
  const insulatorGeos: THREE.BufferGeometry[] = [];
  const dynamicCables: DynamicCableBinding[] = [];
  const cableSprings: PendulumSpringState[] = [];

  for (const c of details.cables) {
    // Weathered 1999 ceramic porcelain insulator stems mounted flush against the ceiling slab
    const endpoints = [
      { x: c.startX, y: c.startY + 0.032, z: c.startZ },
      { x: c.endX, y: c.endY + 0.032, z: c.endZ },
    ];
    for (const ep of endpoints) {
      const knob = new THREE.CylinderGeometry(0.022, 0.015, 0.068, 6);
      _bakeQuat.identity();
      _bakePos.set(ep.x, ep.y, ep.z);
      _bakeMat.compose(_bakePos, _bakeQuat, _bakeScale);
      insulatorGeos.push(normalizeForMerge(knob, _bakeMat));
    }

    if (!c.sways) {
      const midX = (c.startX + c.endX) * 0.5;
      const midZ = (c.startZ + c.endZ) * 0.5;
      const q1X = c.startX + (c.endX - c.startX) * 0.25;
      const q1Z = c.startZ + (c.endZ - c.startZ) * 0.25;
      const q3X = c.startX + (c.endX - c.startX) * 0.75;
      const q3Z = c.startZ + (c.endZ - c.startZ) * 0.75;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(c.startX, c.startY, c.startZ),
        new THREE.Vector3(q1X, c.startY - c.sag * 0.74, q1Z),
        new THREE.Vector3(midX, c.startY - c.sag, midZ),
        new THREE.Vector3(q3X, c.endY - c.sag * 0.74, q3Z),
        new THREE.Vector3(c.endX, c.endY, c.endZ),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, isSoftwareGl ? 8 : 12, 0.015, 5, false);
      staticCableGeos.push(normalizeForMerge(tubeGeo));
    } else {
      const half = c.spanLength * 0.5;
      const localCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-half, 0, 0),
        new THREE.Vector3(-half * 0.5, -c.sag * 0.75, 0),
        new THREE.Vector3(0, -c.sag, 0),
        new THREE.Vector3(half * 0.5, -c.sag * 0.75, 0),
        new THREE.Vector3(half, 0, 0),
      ]);
      const dynGeo = new THREE.TubeGeometry(localCurve, isSoftwareGl ? 8 : 12, 0.016, 5, false);
      ownedGeos.push(dynGeo);
      const pivot = new THREE.Group();
      pivot.position.set(c.midX, c.startY, c.midZ);
      pivot.rotation.y = c.axisAngleY;
      const cableMesh = new THREE.Mesh(dynGeo, cableMat);
      cableMesh.castShadow = false;
      cableMesh.receiveShadow = false;
      pivot.add(cableMesh);
      group.add(pivot);

      const spring = createPendulumState(c.id, c.midX, c.midZ, c.phaseOffset, {
        stiffness: 19.5,
        damping: 1.9,
        maxAngle: 0.42,
      });
      cableSprings.push(spring);
      dynamicCables.push({ pivot, spring });
    }
  }

  if (staticCableGeos.length > 0) {
    const mergedCables = mergeGeometries(staticCableGeos, false);
    for (const g of staticCableGeos) g.dispose();
    if (mergedCables) {
      mergedCables.computeBoundingSphere();
      ownedGeos.push(mergedCables);
      const staticCableMesh = new THREE.Mesh(mergedCables, cableMat);
      staticCableMesh.castShadow = false;
      staticCableMesh.receiveShadow = false;
      group.add(staticCableMesh);
    }
  }

  if (insulatorGeos.length > 0) {
    const mergedIns = mergeGeometries(insulatorGeos, false);
    for (const g of insulatorGeos) g.dispose();
    if (mergedIns) {
      mergedIns.computeBoundingSphere();
      const insMat = new THREE.MeshStandardMaterial({
        color: 0x6b685c,
        roughness: 0.62,
        metalness: 0.08,
      });
      ownedGeos.push(mergedIns);
      ownedMats.push(insMat);
      const insMesh = new THREE.Mesh(mergedIns, insMat);
      group.add(insMesh);
    }
  }

  // 3. Restrained L-corner high ceiling cobwebs
  if (details.cobwebs.length > 0) {
    const cobwebTex = createCobwebTexture(maxAnisotropy);
    ownedTexs.push(cobwebTex);
    const cobwebMat = new THREE.MeshStandardMaterial({
      map: cobwebTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.96,
      metalness: 0,
    });
    ownedMats.push(cobwebMat);
    const cobwebGeo = new THREE.PlaneGeometry(1, 1);
    ownedGeos.push(cobwebGeo);

    for (const cw of details.cobwebs) {
      const m = new THREE.Mesh(cobwebGeo, cobwebMat);
      m.position.set(cw.x, cw.y, cw.z);
      m.rotation.order = 'YXZ';
      m.rotation.y = cw.rotY;
      m.rotation.x = 0.24;
      m.scale.set(cw.size, cw.size, 1);
      m.renderOrder = 2;
      group.add(m);
    }
  }

  // 4. Lamp pendulum spring states (synced to floorData.lamps)
  const lampSprings: PendulumSpringState[] = floorData.lamps.map((l, idx) =>
    createPendulumState(l.id, l.x, l.z, idx * 1.37 + floorData.floorNumber * 0.7, {
      stiffness: 14.2,
      damping: 1.45,
      maxAngle: 0.46,
    })
  );
  const lampSpringById = new Map<string, PendulumSpringState>();
  for (const ls of lampSprings) lampSpringById.set(ls.id, ls);
  const lampOffsetMap = new Map<string, { dx: number; dz: number }>();

  // 5. Per-Floor InstancedMesh Folklore Particle Layers
  let mothsMesh: THREE.InstancedMesh | null = null;
  if (pool.moths.length > 0) {
    const geo = new THREE.PlaneGeometry(1, 0.65);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd9cfaf,
      emissive: 0x3b311c,
      emissiveIntensity: 0.85,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    mothsMesh = new THREE.InstancedMesh(geo, mat, pool.moths.length);
    mothsMesh.frustumCulled = false;
    group.add(mothsMesh);
  }

  let dripDropsMesh: THREE.InstancedMesh | null = null;
  let dripRipplesMesh: THREE.InstancedMesh | null = null;
  let splashTex: THREE.CanvasTexture | null = null;

  const ensureSplashTex = () => {
    if (!splashTex) {
      splashTex = createSplashRingTexture(maxAnisotropy);
      ownedTexs.push(splashTex);
    }
    return splashTex;
  };

  if (pool.drips.length > 0) {
    const dropGeo = new THREE.SphereGeometry(0.012, 5, 5);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0xaad4e6,
      emissive: 0x26414f,
      emissiveIntensity: 0.5,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      opacity: 0.82,
    });
    ownedGeos.push(dropGeo);
    ownedMats.push(dropMat);
    dripDropsMesh = new THREE.InstancedMesh(dropGeo, dropMat, pool.drips.length);
    dripDropsMesh.frustumCulled = false;
    group.add(dripDropsMesh);

    const ripGeo = new THREE.PlaneGeometry(1, 1);
    const ripMat = new THREE.MeshBasicMaterial({
      map: ensureSplashTex(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedGeos.push(ripGeo);
    ownedMats.push(ripMat);
    dripRipplesMesh = new THREE.InstancedMesh(ripGeo, ripMat, pool.drips.length);
    dripRipplesMesh.frustumCulled = false;
    dripRipplesMesh.renderOrder = 3;
    group.add(dripRipplesMesh);
  }

  let splashesMesh: THREE.InstancedMesh | null = null;
  if (pool.splashes.length > 0) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: ensureSplashTex(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    splashesMesh = new THREE.InstancedMesh(geo, mat, pool.splashes.length);
    splashesMesh.frustumCulled = false;
    splashesMesh.renderOrder = 3;
    group.add(splashesMesh);
  }

  let flakesMesh: THREE.InstancedMesh | null = null;
  if (pool.flakes.length > 0) {
    const geo = new THREE.PlaneGeometry(1, 0.72);
    const mat = new THREE.MeshStandardMaterial({
      color: pool.profile.flakeTintHex,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    flakesMesh = new THREE.InstancedMesh(geo, mat, pool.flakes.length);
    flakesMesh.frustumCulled = false;
    for (let i = 0; i < pool.flakes.length; i++) {
      const shade = 0.82 + ((i * 29) % 10) * 0.032;
      _color.setHex(pool.profile.flakeTintHex).multiplyScalar(shade);
      flakesMesh.setColorAt(i, _color);
    }
    if (flakesMesh.instanceColor) flakesMesh.instanceColor.needsUpdate = true;
    group.add(flakesMesh);
  }

  let jossPaperMesh: THREE.InstancedMesh | null = null;
  if (pool.jossPapers.length > 0) {
    const jossTex = createJossPaperTexture(maxAnisotropy, pool.profile.jossPaperWindy);
    ownedTexs.push(jossTex);
    const geo = new THREE.PlaneGeometry(1, 1.25);
    const mat = new THREE.MeshStandardMaterial({
      map: jossTex,
      alphaTest: 0.14,
      roughness: 0.92,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    jossPaperMesh = new THREE.InstancedMesh(geo, mat, pool.jossPapers.length);
    jossPaperMesh.frustumCulled = false;
    for (let i = 0; i < pool.jossPapers.length; i++) {
      const shade = 0.86 + ((i * 19) % 10) * 0.026;
      _color.setRGB(shade, shade * 0.98, shade * 0.92);
      jossPaperMesh.setColorAt(i, _color);
    }
    if (jossPaperMesh.instanceColor) jossPaperMesh.instanceColor.needsUpdate = true;
    group.add(jossPaperMesh);
  }

  let smokeMesh: THREE.InstancedMesh | null = null;
  if (pool.smokePuffs.length > 0) {
    const smokeTex = createSmokePuffTexture(maxAnisotropy);
    ownedTexs.push(smokeTex);
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: smokeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    smokeMesh = new THREE.InstancedMesh(geo, mat, pool.smokePuffs.length);
    smokeMesh.frustumCulled = false;
    smokeMesh.renderOrder = 4;
    group.add(smokeMesh);
  }

  let embersMesh: THREE.InstancedMesh | null = null;
  if (pool.embers.length > 0) {
    const geo = new THREE.OctahedronGeometry(0.55, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    ownedGeos.push(geo);
    ownedMats.push(mat);
    embersMesh = new THREE.InstancedMesh(geo, mat, pool.embers.length);
    embersMesh.frustumCulled = false;
    embersMesh.renderOrder = 4;
    group.add(embersMesh);
  }

  const updateInstances = (elapsed: number, cameraYaw: number) => {
    // 1. Moths
    if (mothsMesh) {
      for (let i = 0; i < pool.moths.length; i++) {
        const m = pool.moths[i];
        _dummy.position.set(m.x, m.y, m.z);
        const wingFlap = 0.28 + Math.abs(Math.sin(m.wingPhase)) * 0.95;
        _dummy.rotation.set(0.35, -m.phase + Math.PI / 2, Math.sin(m.wingPhase) * 0.45);
        _dummy.scale.set(m.scale, m.scale * wingFlap, m.scale);
        _dummy.updateMatrix();
        mothsMesh.setMatrixAt(i, _dummy.matrix);
      }
      mothsMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Water drips & floor ripple rings
    if (dripDropsMesh && dripRipplesMesh) {
      for (let i = 0; i < pool.drips.length; i++) {
        const d = pool.drips[i];
        if (!d.activeSplash && d.waitTimer <= 0) {
          _dummy.position.set(d.sourceX, d.y, d.sourceZ);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, 2.2, 1);
        } else {
          _dummy.position.set(d.sourceX, -10, d.sourceZ);
          _dummy.scale.set(0.0001, 0.0001, 0.0001);
        }
        _dummy.updateMatrix();
        dripDropsMesh.setMatrixAt(i, _dummy.matrix);

        if (d.activeSplash) {
          const t = Math.min(1, d.splashTimer / Math.max(0.05, d.splashDuration));
          const rad = 0.06 + t * 0.28;
          _dummy.position.set(d.sourceX, 0.015, d.sourceZ);
          _dummy.rotation.set(-Math.PI / 2, 0, 0);
          _dummy.scale.set(rad, rad, 1);
          _dummy.updateMatrix();
          dripRipplesMesh.setMatrixAt(i, _dummy.matrix);
          _color.copy(_dripRippleBase).multiplyScalar(Math.max(0, (1 - t) * 0.85));
          dripRipplesMesh.setColorAt(i, _color);
        } else {
          _dummy.position.set(d.sourceX, -10, d.sourceZ);
          _dummy.scale.set(0.0001, 0.0001, 0.0001);
          _dummy.updateMatrix();
          dripRipplesMesh.setMatrixAt(i, _dummy.matrix);
          _color.setRGB(0, 0, 0);
          dripRipplesMesh.setColorAt(i, _color);
        }
      }
      dripDropsMesh.instanceMatrix.needsUpdate = true;
      dripRipplesMesh.instanceMatrix.needsUpdate = true;
      if (dripRipplesMesh.instanceColor) dripRipplesMesh.instanceColor.needsUpdate = true;
    }

    // 3. Rain splash rings (3F Courtyard & 7F Rooftop)
    if (splashesMesh) {
      for (let i = 0; i < pool.splashes.length; i++) {
        const sp = pool.splashes[i];
        const t = Math.min(1, sp.age / Math.max(0.05, sp.life));
        const rad = 0.05 + t * sp.maxScale;
        _dummy.position.set(sp.x, 0.016, sp.z);
        _dummy.rotation.set(-Math.PI / 2, 0, i * 0.7);
        _dummy.scale.set(rad, rad, 1);
        _dummy.updateMatrix();
        splashesMesh.setMatrixAt(i, _dummy.matrix);
        const alphaFade = Math.sin(t * Math.PI) * (1 - t * 0.45);
        _color.copy(_splashBase).multiplyScalar(Math.max(0, alphaFade * 0.45));
        splashesMesh.setColorAt(i, _color);
      }
      splashesMesh.instanceMatrix.needsUpdate = true;
      if (splashesMesh.instanceColor) splashesMesh.instanceColor.needsUpdate = true;
    }

    // 4. Flakes (3F damp / 4F plaster / 6F burnt ash)
    if (flakesMesh) {
      for (let i = 0; i < pool.flakes.length; i++) {
        const f = pool.flakes[i];
        _dummy.position.set(f.x, f.y, f.z);
        _dummy.rotation.set(f.rx, f.ry, f.rz);
        _dummy.scale.set(f.scale, f.scale, f.scale);
        _dummy.updateMatrix();
        flakesMesh.setMatrixAt(i, _dummy.matrix);
      }
      flakesMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Joss Paper Money (5F) / Windblown Scraps (7F)
    if (jossPaperMesh) {
      for (let i = 0; i < pool.jossPapers.length; i++) {
        const p = pool.jossPapers[i];
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(p.rx, p.ry, p.rz);
        _dummy.scale.set(p.scale, p.scale, p.scale);
        _dummy.updateMatrix();
        jossPaperMesh.setMatrixAt(i, _dummy.matrix);
      }
      jossPaperMesh.instanceMatrix.needsUpdate = true;
    }

    // 6. Incense Smoke Puffs (5F)
    if (smokeMesh) {
      for (let i = 0; i < pool.smokePuffs.length; i++) {
        const s = pool.smokePuffs[i];
        _dummy.position.set(s.x, s.y, s.z);
        _dummy.rotation.set(0, cameraYaw, s.swirlPhase + elapsed * 0.18);
        _dummy.scale.set(s.scale, s.scale, 1);
        _dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, _dummy.matrix);
        _color.copy(_smokeBase).multiplyScalar(s.opacity * 0.72);
        smokeMesh.setColorAt(i, _color);
      }
      smokeMesh.instanceMatrix.needsUpdate = true;
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
    }

    // 7. Glowing Burnt Embers (6F)
    if (embersMesh) {
      for (let i = 0; i < pool.embers.length; i++) {
        const e = pool.embers[i];
        const glow = 0.55 + 0.45 * Math.sin(elapsed * 5.2 + e.phase);
        const s = e.scale * (0.82 + glow * 0.42);
        _dummy.position.set(e.x, e.y, e.z);
        _dummy.rotation.set(elapsed + e.phase, elapsed * 1.4, e.phase);
        _dummy.scale.set(s, s * 1.35, s);
        _dummy.updateMatrix();
        embersMesh.setMatrixAt(i, _dummy.matrix);
        _color.copy(_emberDeep).lerp(_emberHot, glow).multiplyScalar(0.9 + glow * 0.55);
        embersMesh.setColorAt(i, _color);
      }
      embersMesh.instanceMatrix.needsUpdate = true;
      if (embersMesh.instanceColor) embersMesh.instanceColor.needsUpdate = true;
    }
  };

  // Seed initial matrices so frame 0 renders properly
  updateInstances(0, floorData.spawn.yaw);

  return {
    group,
    details,
    totalParticleCount: pool.totalInstanceCount,
    cableCount: details.cables.length,
    pipeCount: details.pipes.length,
    cobwebCount: details.cobwebs.length,
    triggerStomp: (originX: number, originZ: number, strength = 1.0) => {
      const a = applyPendulumShockwave(lampSprings, originX, originZ, strength, 13.0);
      const b = applyPendulumShockwave(cableSprings, originX, originZ, strength * 1.15, 11.5);
      const c = applyParticleShockwave(pool, originX, originZ, strength, 9.0);
      return a + b + c;
    },
    update: (
      elapsed: number,
      dt: number,
      playerX: number,
      playerZ: number,
      playerVx: number,
      playerVz: number,
      cameraYaw: number
    ) => {
      const speed = Math.hypot(playerVx, playerVz);
      const wind = pool.profile.windBaseStrength;

      stepPendulumSprings(lampSprings, elapsed, dt, wind, playerX, playerZ, speed);
      stepPendulumSprings(cableSprings, elapsed, dt, wind * 1.15, playerX, playerZ, speed);

      // Apply cable pendulum sway laterally around each span's local X axis
      for (let i = 0; i < dynamicCables.length; i++) {
        const dc = dynamicCables[i];
        dc.pivot.rotation.x = dc.spring.angleZ * 1.15 + dc.spring.angleX * 0.45;
      }

      stepFloorParticles(pool, dt, elapsed, playerX, playerZ, playerVx, playerVz);
      updateInstances(elapsed, cameraYaw);
    },
    syncLamps: (lamps: readonly LampSyncTarget[]) => {
      lampOffsetMap.clear();
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        const st = lampSpringById.get(l.id);
        if (!st) continue;
        l.rig.group.rotation.x = st.angleX;
        l.rig.group.rotation.z = st.angleZ;
        lampOffsetMap.set(l.id, {
          dx: Math.sin(st.angleZ) * 0.34,
          dz: -Math.sin(st.angleX) * 0.34,
        });
      }
      return lampOffsetMap;
    },
    dispose: () => {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
      group.clear();
      lampOffsetMap.clear();
    },
  };
}
