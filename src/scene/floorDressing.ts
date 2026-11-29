import * as THREE from 'three';
import type { CorridorTextureSet } from './corridorTextures';
import type { FloorDressingId } from './floorTheme';
import type { Aabb2D } from '../utils/floorLayout';

/**
 * 楼层程序化装饰组（Floor Dressing）
 * ------------------------------------------------------------------
 * 全部由几何体 + Canvas 程序化贴图生成，零外部资产。
 * 每个装饰组返回 `update()`，供主渲染循环驱动摆动 / 涟漪 / 雨滴 / 香火。
 */

export interface DressingRig {
  group: THREE.Group;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

interface DressingPlacement {
  kind: 'laundry' | 'stove' | 'vat' | 'altar' | 'drip' | 'footprints' | 'watertank' | 'antenna';
  x: number;
  z: number;
  rotY?: number;
  /** 沿墙长度（晾衣绳 / 白布） */
  span?: number;
}

/** 装饰物的实体占地（米）。晾衣绳 / 漏水 / 脚印是空中或贴地装饰，不占位。 */
const DRESSING_FOOTPRINT: Partial<Record<DressingPlacement['kind'], { hw: number; hd: number }>> = {
  stove: { hw: 0.34, hd: 0.34 },
  vat: { hw: 0.4, hd: 0.4 },
  altar: { hw: 0.52, hd: 0.32 },
  watertank: { hw: 0.95, hd: 0.95 },
  antenna: { hw: 0.3, hd: 0.3 },
};

/**
 * 装饰放置表。全部贴着墙根或横跨走廊顶部，刻意避开 OBSTACLE_COLLIDERS、
 * 电表交互点与电池拾取点，保证纯装饰、不改变既有碰撞与玩法。
 */
export const DRESSING_PLACEMENTS: Record<FloorDressingId, readonly DressingPlacement[]> = {
  daily: [
    { kind: 'laundry', x: 0, z: -9.4, span: 4.2 },
    { kind: 'stove', x: -1.92, z: -13.9, rotY: Math.PI / 2 },
    { kind: 'vat', x: 1.78, z: -3.6, rotY: -Math.PI / 2 },
    { kind: 'laundry', x: -6.0, z: -1.0, rotY: Math.PI / 2, span: 3.2 },
    { kind: 'stove', x: 8.9, z: -1.4, rotY: -Math.PI / 2 },
    { kind: 'vat', x: -9.02, z: -10.6, rotY: Math.PI / 2 },
  ],
  damp: [
    { kind: 'drip', x: 0.35, z: -6.1 },
    { kind: 'drip', x: -6.3, z: -1.0 },
    { kind: 'drip', x: 6.4, z: -13.6 },
    { kind: 'footprints', x: 0, z: -10.6 },
    { kind: 'vat', x: -1.85, z: -14.9, rotY: Math.PI / 2 },
    { kind: 'vat', x: 9.0, z: -13.0, rotY: -Math.PI / 2 },
    { kind: 'stove', x: -9.0, z: -14.8, rotY: Math.PI / 2 },
  ],
  mourning: [
    { kind: 'altar', x: -1.85, z: -15.4, rotY: Math.PI / 2 },
    { kind: 'altar', x: 1.9, z: -4.4, rotY: -Math.PI / 2 },
    { kind: 'altar', x: -8.2, z: -11.4, rotY: 0 },
    { kind: 'laundry', x: 0, z: -14.8, span: 4.2 },
    { kind: 'footprints', x: 0, z: -7.4 },
    { kind: 'vat', x: 9.0, z: -11.0, rotY: -Math.PI / 2 },
  ],
  rooftop: [
    { kind: 'watertank', x: 7.9, z: -13.9 },
    { kind: 'antenna', x: -8.2, z: -13.2 },
    { kind: 'antenna', x: 2.0, z: -19.0 },
    { kind: 'laundry', x: 0, z: -4.4, span: 4.2 },
    { kind: 'laundry', x: -6.2, z: -10.5, rotY: Math.PI / 2, span: 3.2 },
    { kind: 'vat', x: -1.95, z: 5.6, rotY: Math.PI / 2 },
    { kind: 'stove', x: 1.9, z: -16.4, rotY: -Math.PI / 2 },
  ],
};

/**
 * 本层装饰物的实体碰撞体。只有真正落地的家具（煤炉/水缸/香案/水箱/天线）
 * 会生成 AABB，晾衣绳、漏水、脚印等空中或贴地装饰不参与碰撞。
 */
export function buildDressingColliders(dressing: FloorDressingId): Aabb2D[] {
  const colliders: Aabb2D[] = [];
  for (const p of DRESSING_PLACEMENTS[dressing]) {
    const fp = DRESSING_FOOTPRINT[p.kind];
    if (!fp) continue;
    const swap = Math.abs(Math.sin(p.rotY ?? 0)) > 0.5;
    const hw = swap ? fp.hd : fp.hw;
    const hd = swap ? fp.hw : fp.hd;
    colliders.push({
      id: `dress-${dressing}-${p.kind}-${p.x.toFixed(2)}-${p.z.toFixed(2)}`,
      minX: p.x - hw,
      maxX: p.x + hw,
      minZ: p.z - hd,
      maxZ: p.z + hd,
    });
  }
  return colliders;
}

/**
 * 释放一棵装饰子树的几何与材质（装饰组内部的材质都是独占的，可安全整体释放）。
 */
function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.dispose();
    const mat = obj.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat.dispose();
  });
}

function makeContactShadow(textures: CorridorTextureSet, radius: number, opacity = 0.5): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 18), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.014;
  return mesh;
}

/**
 * 晾衣绳：下垂的钢丝绳 + 若干件旧衣物（带顶点风摆 shader）。
 * 7F 天台同样使用，风吹得更凶。
 */
export function createLaundryLineGroup(span = 4.2, windStrength = 1): DressingRig {
  const group = new THREE.Group();
  const half = span / 2;
  // 走廊净高 3.2m：绳子挂在 2.92m，衣物下摆保持 2.0m 以上，
  // 否则会正好垂在玩家视线高度、把整条走廊糊住。
  const ropeHeight = 2.92;
  const ropeSag = 0.16;

  const ropeMat = new THREE.MeshStandardMaterial({
    color: 0x5b5344,
    roughness: 0.86,
    metalness: 0.22,
  });
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x39443c,
    roughness: 0.6,
    metalness: 0.55,
  });

  const ropePts: THREE.Vector3[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = -half + span * t;
    const sag = Math.sin(t * Math.PI) * ropeSag;
    ropePts.push(new THREE.Vector3(x, ropeHeight - sag, 0));
  }
  const rope = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts), 20, 0.008, 5, false),
    ropeMat
  );
  group.add(rope);

  [-half, half].forEach((px) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, ropeHeight, 8), poleMat);
    pole.position.set(px, ropeHeight / 2, 0);
    group.add(pole);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.16), poleMat);
    bracket.position.set(px, ropeHeight - 0.04, 0);
    group.add(bracket);
  });

  // 旧衣物的风摆：共享 uniform 的顶点位移
  const windUniforms = { uTime: { value: 0 }, uWind: { value: windStrength } };
  const clothColors = [0x8f9a86, 0x6f7f86, 0xa89a83, 0x7d6a5e];

  /** 绳子在 x 处的下垂高度，衣物必须挂在这个高度上，否则会浮在绳子上方。 */
  const ropeHeightAt = (x: number) => {
    const t = Math.max(0, Math.min(1, (x + half) / span));
    return ropeHeight - Math.sin(t * Math.PI) * ropeSag;
  };

  const makeCloth = (w: number, h: number, color: number, x: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'floor_laundry_cloth_v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uWind = windUniforms.uWind;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWind;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hang = clamp(0.5 - position.y, 0.0, 1.0);
          // 风摆幅度必须严格小于衣物到墙面的间隙（约 0.1m），否则顶点会穿墙变成大片色块
          float swing = sin(uTime * 1.7 + position.x * 2.4 + position.y * 3.1) * 0.026 * uWind;
          float flap = sin(uTime * 3.1 + position.x * 5.2) * 0.010 * uWind;
          transformed.z += (swing + flap) * hang;
          transformed.x += sin(uTime * 1.1 + position.y * 4.0) * 0.006 * hang * uWind;`
        );
    };

    const geo = new THREE.PlaneGeometry(w, h, 7, 7);
    // 几何层面做垂坠褶皱与破烂下摆，避免看起来像一块硬纸板
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const down = Math.max(0, 0.5 - py / h); // 0 顶部 → 1 下摆
      // 下摆不规则缩短
      const ragged = py < -h * 0.5 + 0.02 ? (Math.sin(px * 26) * 0.5 + 0.5) * h * 0.12 : 0;
      pos.setXYZ(
        i,
        px * (1 - down * 0.06),
        py + ragged,
        Math.sin(px * 12 + py * 6) * 0.012 * down
      );
    }
    geo.computeVertexNormals();

    const topY = ropeHeightAt(x) - 0.01;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, topY - h / 2, 0);
    group.add(mesh);

    const pegMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2a, roughness: 0.8 });
    [-w * 0.36, w * 0.36].forEach((px) => {
      const peg = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.07, 0.016), pegMat);
      peg.position.set(x + px, topY + 0.02, 0.012);
      group.add(peg);
    });
  };

  makeCloth(0.46, 0.72, clothColors[0], -half * 0.52);
  makeCloth(0.36, 0.56, clothColors[1], -half * 0.1);
  makeCloth(0.58, 0.42, clothColors[2], half * 0.32);
  makeCloth(0.3, 0.62, clothColors[3], half * 0.66);

  return {
    group,
    update: (elapsed) => {
      windUniforms.uTime.value = elapsed;
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 1999 蜂窝煤炉：铸铁炉体 + 煤饼堆 + 铝水壶（壶嘴冒白汽）。
 */
export function createCoalStoveGroup(textures: CorridorTextureSet): DressingRig {
  const group = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2a2c28,
    roughness: 0.82,
    metalness: 0.42,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x5b3424,
    roughness: 0.88,
    metalness: 0.24,
  });
  const coalMat = new THREE.MeshStandardMaterial({
    color: 0x1b1b1b,
    roughness: 0.96,
    metalness: 0.06,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x8d2a10,
    emissive: 0xd4491a,
    emissiveIntensity: 1.6,
    roughness: 0.7,
  });
  const kettleMat = new THREE.MeshStandardMaterial({
    color: 0x9aa39c,
    roughness: 0.42,
    metalness: 0.68,
  });

  group.add(makeContactShadow(textures, 0.62, 0.52));

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.5, 16), ironMat);
  body.position.y = 0.25;
  group.add(body);

  const topPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.03, 16), rustMat);
  topPlate.position.y = 0.51;
  group.add(topPlate);

  // 炉膛里的暗红余烬
  const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.02, 12), emberMat);
  ember.position.y = 0.515;
  group.add(ember);

  // 蜂窝煤饼堆
  for (let i = 0; i < 3; i++) {
    const cake = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10), coalMat);
    cake.position.set(0.28, 0.026 + i * 0.052, 0.04);
    cake.rotation.y = i * 0.4;
    group.add(cake);
  }

  // 铝水壶
  const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), kettleMat);
  kettle.scale.set(1, 0.82, 1);
  kettle.position.set(-0.02, 0.62, 0);
  group.add(kettle);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.16, 8), kettleMat);
  spout.position.set(0.12, 0.64, 0);
  spout.rotation.z = -0.7;
  group.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.009, 6, 12, Math.PI), kettleMat);
  handle.position.set(-0.02, 0.72, 0);
  handle.rotation.y = Math.PI / 2;
  group.add(handle);

  // 壶嘴白汽：两片柔和 additive 面片循环上升
  const steamMat = new THREE.MeshBasicMaterial({
    color: 0xd8ded6,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const steam = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.34), steamMat);
  steam.position.set(0.17, 0.86, 0);
  group.add(steam);

  return {
    group,
    update: (elapsed) => {
      emberMat.emissiveIntensity = 1.25 + Math.sin(elapsed * 3.4) * 0.5 + Math.sin(elapsed * 9.1) * 0.18;
      const cycle = (elapsed * 0.42) % 1;
      steamMat.opacity = Math.sin(cycle * Math.PI) * 0.16;
      steam.position.y = 0.78 + cycle * 0.3;
      steam.scale.setScalar(0.7 + cycle * 0.7);
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 老式陶瓷水缸：缸体 + 缸沿 + 水面（带缓慢涟漪）+ 木瓢。
 */
export function createWaterVatGroup(textures: CorridorTextureSet): DressingRig {
  const group = new THREE.Group();

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0x4a4136,
    roughness: 0.62,
    metalness: 0.16,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x6b5c46,
    roughness: 0.55,
    metalness: 0.2,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1b2f30,
    roughness: 0.08,
    metalness: 0.32,
    transparent: true,
    opacity: 0.92,
    envMapIntensity: 2.2,
  });
  const ladleMat = new THREE.MeshStandardMaterial({
    color: 0x6a4d2c,
    roughness: 0.88,
  });

  group.add(makeContactShadow(textures, 0.58, 0.5));

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.3, 0.1),
    new THREE.Vector2(0.34, 0.34),
    new THREE.Vector2(0.33, 0.56),
    new THREE.Vector2(0.29, 0.62),
  ];
  const vat = new THREE.Mesh(new THREE.LatheGeometry(profile, 20), ceramicMat);
  group.add(vat);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.028, 8, 22), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.615;
  group.add(rim);

  const water = new THREE.Mesh(new THREE.CircleGeometry(0.275, 22), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.56;
  group.add(water);

  const ladle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.2), ladleMat);
  ladle.position.set(0.16, 0.62, 0.06);
  ladle.rotation.set(0.1, 0.5, -0.12);
  group.add(ladle);

  const rippleMat = new THREE.MeshBasicMaterial({
    color: 0x9fc4c0,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ripples: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.045, 20), rippleMat.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.563;
    group.add(ring);
    ripples.push(ring);
  }

  // 涟漪只能在水面内扩张：缸内半径 0.275m，环外径 0.045 * scale，
  // 因此 scale 上限约 6（0.27m），且必须随扩张同步淡出。
  const RIPPLE_MAX_SCALE = 5.6;

  return {
    group,
    update: (elapsed) => {
      for (let i = 0; i < ripples.length; i++) {
        const t = (elapsed * 0.32 + i * 0.5) % 1;
        const ring = ripples[i];
        ring.scale.setScalar(1 + t * (RIPPLE_MAX_SCALE - 1));
        const m = ring.material as THREE.MeshBasicMaterial;
        m.opacity = (1 - t) * 0.22;
      }
      waterMat.opacity = 0.88 + Math.sin(elapsed * 0.9) * 0.03;
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 白事香案：矮木案 + 白布 + 香炉（三炷香）+ 纸钱堆 + 长明烛。
 */
export function createMourningAltarGroup(textures: CorridorTextureSet): DressingRig {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x3a2a1d,
    roughness: 0.9,
    metalness: 0.05,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: 0xd8d8cc,
    roughness: 0.95,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0x9d8148,
    roughness: 0.44,
    metalness: 0.72,
  });
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xcfc6a8,
    roughness: 0.94,
  });
  const incenseMat = new THREE.MeshStandardMaterial({
    color: 0x8b4b2a,
    roughness: 0.9,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1e,
    emissive: 0xff5a1e,
    emissiveIntensity: 2.4,
    roughness: 0.5,
  });
  const candleMat = new THREE.MeshStandardMaterial({
    color: 0xe6ddc4,
    roughness: 0.7,
  });
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffc46a,
    emissive: 0xff9a3c,
    emissiveIntensity: 3.2,
    roughness: 0.3,
    transparent: true,
    opacity: 0.9,
  });

  group.add(makeContactShadow(textures, 0.7, 0.55));

  const table = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.42), woodMat);
  table.position.y = 0.62;
  group.add(table);
  [-0.38, 0.38].forEach((lx) => {
    [-0.15, 0.15].forEach((lz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.05), woodMat);
      leg.position.set(lx, 0.3, lz);
      group.add(leg);
    });
  });

  // 垂下的白布
  const drape = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5), clothMat);
  drape.position.set(0, 0.4, 0.215);
  group.add(drape);

  // 香炉
  const censer = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.12, 14), brassMat);
  censer.position.set(0, 0.71, 0);
  group.add(censer);

  // 三炷香 + 香头火光
  const incenseEmbers: THREE.Mesh[] = [];
  [-0.05, 0, 0.05].forEach((ix, i) => {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.26, 5), incenseMat);
    stick.position.set(ix, 0.9, 0);
    stick.rotation.z = (i - 1) * 0.05;
    group.add(stick);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), emberMat);
    tip.position.set(ix + (i - 1) * 0.006, 1.03, 0);
    group.add(tip);
    incenseEmbers.push(tip);
  });

  // 纸钱堆
  for (let i = 0; i < 7; i++) {
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.006, 0.13), paperMat);
    const a = (i / 7) * Math.PI * 2;
    paper.position.set(Math.cos(a) * 0.3 + 0.02, 0.012 + (i % 3) * 0.008, 0.26 + Math.sin(a) * 0.12);
    paper.rotation.y = a;
    paper.rotation.z = (i % 2) * 0.06;
    group.add(paper);
  }

  // 长明烛
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.24, 10), candleMat);
  candle.position.set(-0.3, 0.77, 0.06);
  group.add(candle);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), flameMat);
  flame.scale.set(0.8, 1.7, 0.8);
  flame.position.set(-0.3, 0.91, 0.06);
  group.add(flame);

  return {
    group,
    update: (elapsed) => {
      const flick = 0.8 + Math.sin(elapsed * 11.3) * 0.14 + Math.sin(elapsed * 27.1) * 0.06;
      flameMat.emissiveIntensity = 2.6 * flick;
      flame.scale.set(0.8 * flick, 1.7 * flick, 0.8 * flick);
      for (let i = 0; i < incenseEmbers.length; i++) {
        emberMat.emissiveIntensity = 2.0 + Math.sin(elapsed * 2.1 + i) * 0.5;
      }
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 天花板漏水：水渍 + 铁皮水桶 + 循环坠落的水滴 + 地面涟漪。
 */
export function createDripRig(textures: CorridorTextureSet): DressingRig {
  const group = new THREE.Group();

  const bucketMat = new THREE.MeshStandardMaterial({
    color: 0x3f4a42,
    roughness: 0.7,
    metalness: 0.55,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1a2c2c,
    roughness: 0.06,
    metalness: 0.4,
    transparent: true,
    opacity: 0.9,
    envMapIntensity: 2.4,
  });
  const dropMat = new THREE.MeshBasicMaterial({
    color: 0xb9d4cf,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const stainMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    color: 0x2a332e,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  group.add(makeContactShadow(textures, 0.42, 0.4));

  // 天花板水渍
  const stain = new THREE.Mesh(new THREE.CircleGeometry(0.55, 18), stainMat);
  stain.rotation.x = Math.PI / 2;
  stain.position.y = 3.18;
  group.add(stain);

  // 铁皮水桶
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.28, 14, 1, true), bucketMat);
  bucket.position.y = 0.14;
  group.add(bucket);
  const bucketBottom = new THREE.Mesh(new THREE.CircleGeometry(0.14, 14), bucketMat);
  bucketBottom.rotation.x = -Math.PI / 2;
  bucketBottom.position.y = 0.002;
  group.add(bucketBottom);
  const bucketWater = new THREE.Mesh(new THREE.CircleGeometry(0.155, 14), waterMat);
  bucketWater.rotation.x = -Math.PI / 2;
  bucketWater.position.y = 0.2;
  group.add(bucketWater);

  // 坠落的水滴
  const drops: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), dropMat.clone());
    drop.scale.set(0.7, 1.9, 0.7);
    group.add(drop);
    drops.push(drop);
  }

  // 桶面涟漪
  const ripples: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.02, 0.026, 18),
      new THREE.MeshBasicMaterial({
        color: 0xc2dcd6,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.204;
    group.add(ring);
    ripples.push(ring);
  }

  return {
    group,
    update: (elapsed) => {
      for (let i = 0; i < drops.length; i++) {
        const cycle = (elapsed * 0.55 + i * 0.5) % 1;
        const drop = drops[i];
        drop.position.set(0.02 * Math.sin(i * 3), 3.1 - cycle * 2.86, 0.01 * i);
        drop.visible = cycle < 0.94;
        const mat = drop.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.35 + cycle * 0.5;
      }
      for (let i = 0; i < ripples.length; i++) {
        const t = (elapsed * 0.55 + i * 0.5) % 1;
        const local = (t - 0.06) / 0.94;
        const visible = local >= 0 && local <= 0.35;
        ripples[i].visible = visible;
        if (visible) {
          const k = local / 0.35;
          // 涟漪不得超出铁皮水桶内壁（半径 0.17）
          ripples[i].scale.setScalar(1 + k * 5);
          (ripples[i].material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.4;
        }
      }
      bucketWater.position.y = 0.2 + Math.sin(elapsed * 1.6) * 0.003;
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 一串从走廊深处走来的湿脚印（不是往外走，是往里走）。
 */
export function createWetFootprintTrail(textures: CorridorTextureSet, count = 9): DressingRig {
  const group = new THREE.Group();

  const printMat = new THREE.MeshBasicMaterial({
    color: 0x11181a,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    map: textures.contactShadowMap,
  });

  const prints: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const geo = new THREE.PlaneGeometry(0.15, 0.3);
    const print = new THREE.Mesh(geo, printMat);
    print.rotation.x = -Math.PI / 2;
    print.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.12;
    print.position.set((i % 2 === 0 ? -0.16 : 0.16) + Math.sin(i * 0.7) * 0.05, 0.008, -i * 0.52);
    group.add(print);
    prints.push(print);
  }

  return {
    group,
    update: (elapsed) => {
      // 脚印逐渐「渗出」，像有人刚刚走过
      for (let i = 0; i < prints.length; i++) {
        const phase = (elapsed * 0.12 - i * 0.06) % 1;
        const wet = Math.max(0, Math.min(1, phase * 3));
        (prints[i].material as THREE.MeshBasicMaterial).opacity = 0.12 + wet * 0.4;
      }
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 天台白钢水箱：支架 + 圆柱水箱 + 爬梯 + 溢水管。
 */
export function createRooftopWaterTankGroup(textures: CorridorTextureSet): DressingRig {
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x6d757a,
    roughness: 0.52,
    metalness: 0.66,
  });
  const tankMat = new THREE.MeshStandardMaterial({
    color: 0x8d959a,
    roughness: 0.38,
    metalness: 0.5,
    envMapIntensity: 1.8,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x5e3a26,
    roughness: 0.9,
    metalness: 0.2,
  });

  group.add(makeContactShadow(textures, 1.1, 0.55));

  // 四腿支架
  [-0.55, 0.55].forEach((sx) => {
    [-0.55, 0.55].forEach((sz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.08), steelMat);
      leg.position.set(sx, 0.575, sz);
      group.add(leg);
    });
  });
  const crossA = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.06), steelMat);
  crossA.position.set(0, 0.7, 0.55);
  const crossB = crossA.clone();
  crossB.position.z = -0.55;
  group.add(crossA, crossB);

  // 水箱主体
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 1.15, 20), tankMat);
  tank.position.y = 1.78;
  group.add(tank);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.05, 20), steelMat);
  lid.position.y = 2.36;
  group.add(lid);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.665, 0.022, 6, 24), rustMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.45;
  group.add(band);

  // 溢水管
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 8), rustMat);
  pipe.position.set(0.68, 1.1, 0);
  group.add(pipe);

  // 爬梯
  const ladderX = -0.72;
  [-0.16, 0.16].forEach((lz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.9, 0.04), steelMat);
    rail.position.set(ladderX, 1.2, lz);
    group.add(rail);
  });
  for (let i = 0; i < 7; i++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.028, 0.32), steelMat);
    rung.position.set(ladderX, 0.45 + i * 0.25, 0);
    group.add(rung);
  }

  return {
    group,
    update: () => undefined,
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 屋顶电视天线：立杆 + 横担 + 引向器，末端挂一盏警示红灯（呼吸闪烁）。
 */
export function createRooftopAntennaGroup(): DressingRig {
  const group = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x4c5459,
    roughness: 0.6,
    metalness: 0.72,
  });
  const warnMat = new THREE.MeshStandardMaterial({
    color: 0xd43a24,
    emissive: 0xd43a24,
    emissiveIntensity: 2.6,
    roughness: 0.4,
  });

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 4.4, 10), metalMat);
  mast.position.y = 2.2;
  group.add(mast);

  // 三根横担
  [3.0, 3.5, 3.95].forEach((h, i) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5 - i * 0.26, 0.026, 0.026), metalMat);
    bar.position.set(0, h, 0);
    group.add(bar);
  });

  // 引向器小竖杆
  for (let i = 0; i < 5; i++) {
    const el = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.02), metalMat);
    el.position.set(-0.66 + i * 0.33, 3.5, 0);
    group.add(el);
  }

  const warnLamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), warnMat);
  warnLamp.position.set(0, 4.44, 0);
  group.add(warnLamp);

  // 拉线
  const guyMat = new THREE.MeshBasicMaterial({ color: 0x2b3338, transparent: true, opacity: 0.6 });
  [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].forEach((a) => {
    const len = 2.3;
    const guy = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), guyMat);
    guy.position.set(Math.cos(a) * 0.5, 2.6, Math.sin(a) * 0.5);
    guy.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    group.add(guy);
  });

  return {
    group,
    update: (elapsed) => {
      warnMat.emissiveIntensity = 1.4 + Math.sin(elapsed * 2.4) * 1.3;
    },
    dispose: () => disposeObject3D(group),
  };
}

/**
 * 天台雨幕：跟随相机的 GPU 雨点云（顶点着色器循环下落，零 CPU 更新）。
 */
export interface RainFieldRig {
  points: THREE.Points;
  update: (elapsed: number, cameraX: number, cameraZ: number, intensity: number) => void;
  dispose: () => void;
}

export function createRainField(count = 1400): RainFieldRig {
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 26;
    positions[i * 3 + 1] = Math.random() * 14;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 30;
    speeds[i] = 7 + Math.random() * 9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector2(0, 0) },
      uIntensity: { value: 1 },
      uColor: { value: new THREE.Color(0xa9c6d8) },
    },
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      uniform float uTime;
      uniform vec2 uOrigin;
      uniform float uIntensity;
      varying float vFade;

      void main() {
        vec3 p = position;
        // 循环下落：按各自速度在 14m 高度带内回卷
        float fall = mod(p.y - uTime * aSpeed, 14.0);
        p.y = fall + 0.2;
        p.x += uOrigin.x;
        p.z += uOrigin.y;
        // 细雨斜飘
        p.x += sin(uTime * 0.7 + p.z * 0.15) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // 细长雨丝：近距离也不能变成白色光斑
        gl_PointSize = clamp(15.0 / -mv.z, 1.0, 2.2) * (0.7 + uIntensity * 0.5);
        vFade = smoothstep(0.0, 3.0, fall) * (1.0 - smoothstep(9.0, 14.0, fall)) * uIntensity;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        // 极窄的竖直雨丝，横向快速衰减
        float streak = smoothstep(0.5, 0.06, abs(uv.x) * 9.0) * smoothstep(0.5, 0.0, abs(uv.y));
        if (streak < 0.02) discard;
        gl_FragColor = vec4(uColor, streak * vFade * 0.22);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;

  return {
    points,
    update: (elapsed, cameraX, cameraZ, intensity) => {
      material.uniforms.uTime.value = elapsed;
      material.uniforms.uOrigin.value.set(cameraX, cameraZ);
      material.uniforms.uIntensity.value = Math.max(0, Math.min(1, intensity));
      points.visible = intensity > 0.02;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/**
 * 按主题批量构建本层装饰，返回统一的 update / dispose。
 */
export function buildFloorDressing(
  dressing: FloorDressingId,
  textures: CorridorTextureSet
): DressingRig {
  const group = new THREE.Group();
  const rigs: DressingRig[] = [];

  const add = (rig: DressingRig, x: number, z: number, rotY = 0) => {
    rig.group.position.set(x, 0, z);
    rig.group.rotation.y = rotY;
    group.add(rig.group);
    rigs.push(rig);
  };

  for (const p of DRESSING_PLACEMENTS[dressing]) {
    switch (p.kind) {
      case 'laundry':
        add(createLaundryLineGroup(p.span ?? 4.2, dressing === 'rooftop' ? 2.1 : 1), p.x, p.z, p.rotY ?? 0);
        break;
      case 'stove':
        add(createCoalStoveGroup(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'vat':
        add(createWaterVatGroup(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'altar':
        add(createMourningAltarGroup(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'drip':
        add(createDripRig(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'footprints':
        add(createWetFootprintTrail(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'watertank':
        add(createRooftopWaterTankGroup(textures), p.x, p.z, p.rotY ?? 0);
        break;
      case 'antenna':
        add(createRooftopAntennaGroup(), p.x, p.z, p.rotY ?? 0);
        break;
    }
  }

  return {
    group,
    update: (elapsed, dt) => {
      for (let i = 0; i < rigs.length; i++) rigs[i].update(elapsed, dt);
    },
    dispose: () => {
      for (let i = 0; i < rigs.length; i++) rigs[i].dispose();
    },
  };
}
