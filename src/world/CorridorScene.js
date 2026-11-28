import * as THREE from 'three';
import { DynamicMeterTexture } from '../textures/ProceduralTextures.js';

// ============================================================================
// 幸福里 404 · CorridorScene
// Step 2: 完整一梯四户筒子楼走廊模块
// --------------------------------------------------------------
// 组装：01~04 四户双层门（铁栅防盗门 + 暗红木门）、走廊中央可开合铁皮电表箱
// （内置 4 块 DynamicMeterTexture 动态机械电表）、红纸公告栏 / 安全用电宣传画 /
// 楼层号喷漆，以及走廊两端的上行 / 下行折返楼梯。
// 预留 setAnomaly(id) 接口切换第 5 章全部 12 种视觉异常。
// ============================================================================

export const CORRIDOR_META = Object.freeze({
  width: 2.6,
  height: 2.75,
  wainscotHeight: 1.2,
  zMin: -5.4,
  zMax: 4.4,
  stairReach: 1.4,
  stairHalfWidth: 0.96,
  playerHeight: 1.56,
  playerRadius: 0.36,
});

/** 停电层唯一亮红灯的户号（守则五核验目标，先固定为 02） */
export const METER_LED_UNIT = '02';

/**
 * 12 种异常通用元数据（供 main.js HUD / toast 使用）
 * light: 建议灯光模式（10 血色 → 'red'，12 停电 → 'blackout'）
 */
export const ANOMALY_DEFS = [
  { id: 1,  label: '[1] 正常层',       danger: false, light: null,   toast: '正常层：春联、猫眼、公告栏、宣传画与电表均正常' },
  { id: 2,  label: '[2] 白事挽联',     danger: true,  light: null,   toast: 'X04 门联变惨白纸黑字挽联，门心“福”变“奠”并渗血' },
  { id: 3,  label: '[3] 猫眼反窥',     danger: true,  light: null,   toast: '凑近 X01，黄铜猫眼惊现惨白眼珠死死盯着你' },
  { id: 4,  label: '[4] 404门缝鬼手',  danger: true,  light: null,   toast: 'X04 双层门虚掩一条黑缝，青灰色手指扣住铁门框' },
  { id: 5,  label: '[5] 宣传画烧焦',   danger: true,  light: null,   toast: '“安全用电”宣传画一家三口脸变成焦黑空洞' },
  { id: 6,  label: '[6] 血手印鬼打墙', danger: true,  light: null,   toast: '墙裙爬满焦黑小孩手印，楼层号异变为 444F' },
  { id: 7,  label: '[7] 偷电狂转电弧', danger: true,  light: null,   toast: '拉开电表箱：03 户铝盘疯转、读数 0404.4、青白电弧！' },
  { id: 8,  label: '[8] 阴间倒转渗灰', danger: true,  light: null,   toast: '四表玻璃布满纸灰倒转，箱内多出一行红笔字' },
  { id: 9,  label: '[9] 黑印假通知',   danger: true,  light: null,   toast: '公告栏贴出盖黑方印的伪造《补充通知》' },
  { id: 10, label: '[10] 血色声控灯',  danger: true,  light: 'red',     toast: '白炽灯爆成血红血光，墙上浮现长影（守则三）' },
  { id: 11, label: '[11] 夜半旦角戏',  danger: true,  light: null,   toast: '京剧收音机响起，地面掠过暗红戏服裙摆（守则四）' },
  { id: 12, label: '[12] 拉闸停电',    danger: true,  light: 'blackout', toast: `整层停电，仅 ${METER_LED_UNIT} 户电表亮红灯（守则五）` },
  { id: 13, label: '[13] 回煞绣花鞋',  danger: true,  light: null,   toast: 'X04 门垫凭空多出一双红绣花鞋，走到表箱再回头，鞋尖已正对着你' },
];

// ============================================================================
// Local Helpers
// ============================================================================

/** 缩放 PlaneGeometry 的 UV，保持共享像素贴图的点阵密度恒定（不动共享 repeat） */
function scaleGeometryUVs(geometry, repeatX, repeatY) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repeatX, uv.getY(i) * repeatY);
  }
  uv.needsUpdate = true;
  return geometry;
}

/** 程序化小尺寸 Canvas 像素纹理（本模块自产，不触碰 textures 模块） */
function makeCanvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// CorridorScene
// ============================================================================

export class CorridorScene {
  constructor({ scene, textures, floorNumber = 4 }) {
    const M = CORRIDOR_META;
    this.scene = scene;
    this.textures = textures;
    this.floorNumber = floorNumber;

    /** 异常 / 灯光内核状态 */
    this.anomalyId = 1;
    this._lightMode = 'yellow'; // 仅用于电表 LED 联动（权威值在 LightingSystem）
    this.meterBoxOpen = false;
    this.meterDoorAngle = 0;
    // 停电层唯一亮红灯的户号（Step 4 由 AnomalyManager 随机指定，默认兼容常量）
    this._meterLedUnit = METER_LED_UNIT;
    // 回煞绣花鞋（异常 13）：玩家走到电表箱前/开箱后鞋尖悄然转向玩家
    this._shoesTurned = false;

    // 便捷 meta（供 LightingSystem / PlayerController 读取）
    this.width = M.width;
    this.height = M.height;
    this.wainscotHeight = M.wainscotHeight;
    this.playerHeight = M.playerHeight;
    this.playerRadius = M.playerRadius;

    this._res = []; // 本模块创建的几何体 / 材质 / 自产纹理，统一回收
    this._meters = [];
    this._doors = new Map();

    this.root = new THREE.Group();
    scene.add(this.root);

    this._buildMaterials();
    this._buildRoom();
    this._buildDoors();
    this._buildWallDecor();
    this._buildMeterBox();
    this._buildStairwells();
    this._buildAnomalyProps();
  }

  // --------------------------------------------------------------------------
  // Resource tracking
  // --------------------------------------------------------------------------

  _mat(init) {
    const m = new THREE.MeshStandardMaterial(init);
    this._res.push(m);
    return m;
  }

  _geo(factory) {
    const g = factory();
    this._res.push(g);
    return g;
  }

  _add(mesh) {
    this.root.add(mesh);
    return mesh;
  }

  // --------------------------------------------------------------------------
  // Shared materials
  // --------------------------------------------------------------------------

  _buildMaterials() {
    const t = this.textures;
    this.matFloor = this._mat({ map: t.floorTerrazzo, roughness: 0.88, metalness: 0.04 });
    this.matCeiling = this._mat({ map: t.ceilingPlaster, roughness: 0.96, metalness: 0 });
    this.matWallLower = this._mat({ map: t.wallLowerGreen, roughness: 0.62, metalness: 0.08 });
    this.matWallUpper = this._mat({ map: t.wallUpper, roughness: 0.94, metalness: 0 });
    this.matWallAds = this._mat({ map: t.wallWithAds, roughness: 0.92, metalness: 0 });
    this.matDarkTrim = this._mat({ color: 0x1c1916, roughness: 0.85, metalness: 0.2 });
    this.matConduit = this._mat({ color: 0x181c1a, roughness: 0.72, metalness: 0.45 });
    this.matRustyGreen = this._mat({ color: 0x263b2d, roughness: 0.78, metalness: 0.35 });
    this.matStairConcrete = this._mat({ color: 0x2a2e2c, roughness: 0.95 });
    this.matStairRail = this._mat({ color: 0x24211e, roughness: 0.7, metalness: 0.3 });
    this.matIronGate = this._mat({
      map: t.ironGateDoor,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.68,
      metalness: 0.52,
    });
  }

  // --------------------------------------------------------------------------
  // Room shell: floor / ceiling / side walls / end caps / conduits
  // --------------------------------------------------------------------------

  _buildRoom() {
    const M = CORRIDOR_META;
    const corridorLength = M.zMax - M.zMin;
    const corridorCenterZ = (M.zMax + M.zMin) * 0.5;
    const halfW = M.width * 0.5;
    const upperH = M.height - M.wainscotHeight;

    // Floor
    const floorGeo = this._geo(() =>
      scaleGeometryUVs(
        new THREE.PlaneGeometry(M.width, corridorLength),
        M.width / 1.15,
        corridorLength / 1.15
      )
    );
    const floor = new THREE.Mesh(floorGeo, this.matFloor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, corridorCenterZ);
    this._add(floor);

    // Ceiling
    const ceilingGeo = this._geo(() =>
      scaleGeometryUVs(
        new THREE.PlaneGeometry(M.width, corridorLength),
        M.width / 1.25,
        corridorLength / 1.25
      )
    );
    const ceiling = new THREE.Mesh(ceilingGeo, this.matCeiling);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, M.height, corridorCenterZ);
    this._add(ceiling);

    // Side walls (lower green wainscot + upper aged plaster)
    const addSideWall = (sideSign) => {
      const xPos = sideSign * halfW;
      const rotY = sideSign < 0 ? Math.PI / 2 : -Math.PI / 2;

      const lowerGeo = this._geo(() =>
        scaleGeometryUVs(
          new THREE.PlaneGeometry(corridorLength, M.wainscotHeight),
          corridorLength / 1.2,
          1
        )
      );
      const lower = new THREE.Mesh(lowerGeo, this.matWallLower);
      lower.position.set(xPos, M.wainscotHeight * 0.5, corridorCenterZ);
      lower.rotation.y = rotY;
      this._add(lower);

      const upperGeo = this._geo(() =>
        scaleGeometryUVs(
          new THREE.PlaneGeometry(corridorLength, upperH),
          corridorLength / 1.4,
          upperH / 1.4
        )
      );
      const upper = new THREE.Mesh(upperGeo, this.matWallUpper);
      upper.position.set(xPos, M.wainscotHeight + upperH * 0.5, corridorCenterZ);
      upper.rotation.y = rotY;
      this._add(upper);

      const baseGeo = this._geo(() => new THREE.BoxGeometry(0.03, 0.08, corridorLength));
      const base = new THREE.Mesh(baseGeo, this.matDarkTrim);
      base.position.set(xPos - sideSign * 0.015, 0.04, corridorCenterZ);
      this._add(base);
    };
    addSideWall(-1);
    addSideWall(1);

    // 1999 wall sticker ad patches on upper plaster
    const adGeo = this._geo(() => new THREE.PlaneGeometry(1.35, 1.35));
    const adLeft = new THREE.Mesh(adGeo, this.matWallAds);
    adLeft.position.set(-halfW + 0.005, M.wainscotHeight + 0.72, 0.9);
    adLeft.rotation.y = Math.PI / 2;
    this._add(adLeft);

    const adRight = new THREE.Mesh(adGeo, this.matWallAds);
    adRight.position.set(halfW - 0.005, M.wainscotHeight + 0.72, 3.4);
    adRight.rotation.y = -Math.PI / 2;
    this._add(adRight);

    // Exposed ceiling conduits
    const mainConduitGeo = this._geo(() =>
      new THREE.CylinderGeometry(0.02, 0.02, corridorLength, 6)
    );
    const conduitL = new THREE.Mesh(mainConduitGeo, this.matConduit);
    conduitL.rotation.x = Math.PI / 2;
    conduitL.position.set(-0.48, M.height - 0.035, corridorCenterZ);
    this._add(conduitL);

    const conduitR = new THREE.Mesh(mainConduitGeo, this.matConduit);
    conduitR.rotation.x = Math.PI / 2;
    conduitR.position.set(halfW - 0.08, M.height - 0.05, corridorCenterZ);
    this._add(conduitR);

    const dropConduitGeo = this._geo(() =>
      new THREE.CylinderGeometry(0.018, 0.018, 0.92, 6)
    );
    const drop1 = new THREE.Mesh(dropConduitGeo, this.matConduit);
    drop1.position.set(halfW - 0.05, 2.29, -0.45);
    const drop2 = new THREE.Mesh(dropConduitGeo, this.matConduit);
    drop2.position.set(halfW - 0.05, 2.29, -0.65);
    this._add(drop1);
    this._add(drop2);
  }

  // --------------------------------------------------------------------------
  // Apartment doors (01 ~ 04, both side walls)
  // --------------------------------------------------------------------------

  _buildDoors() {
    const M = CORRIDOR_META;
    const halfW = M.width * 0.5;

    const doorLayout = [
      // GDD 第三章布局：下行入口端(低z)为 01/02 前段，上行出口端(高z)为 03/04 后段
      { unitCode: '01', wallSign: -1, zCenter: -2.35 }, // Left · entry section
      { unitCode: '02', wallSign: +1, zCenter: -2.35 }, // Right · entry section
      { unitCode: '03', wallSign: -1, zCenter: 2.35 }, // Left · exit section
      { unitCode: '04', wallSign: +1, zCenter: 2.35 }, // Right · exit section (404)
    ];

    const doorW = 1.04;
    const doorH = 2.08;

    const doormatMat = this._mat({ color: 0x3b2c25, roughness: 0.98 });

    for (const spec of doorLayout) {
      const group = new THREE.Group();
      group.position.set(spec.wallSign * halfW, 0, spec.zCenter);
      group.rotation.y = (-spec.wallSign * Math.PI) / 2;

      // Inner wooden door material unique per door (anomalies swap independently)
      const woodMat = this._mat({
        map: this.textures.woodDoorNormal,
        roughness: 0.78,
        metalness: 0.06,
      });

      // Timber / concrete outer frame
      const jambGeo = this._geo(() => new THREE.BoxGeometry(0.08, doorH + 0.08, 0.11));
      const headerGeo = this._geo(() => new THREE.BoxGeometry(doorW + 0.18, 0.09, 0.11));
      const jambL = new THREE.Mesh(jambGeo, this.matDarkTrim);
      jambL.position.set(-doorW * 0.5 - 0.04, doorH * 0.5 + 0.02, 0.04);
      const jambR = new THREE.Mesh(jambGeo, this.matDarkTrim);
      jambR.position.set(doorW * 0.5 + 0.04, doorH * 0.5 + 0.02, 0.04);
      const header = new THREE.Mesh(headerGeo, this.matDarkTrim);
      header.position.set(0, doorH + 0.05, 0.04);
      group.add(jambL, jambR, header);

      // Swing group (wood + iron) — can be pivoted for the 404 door-crack anomaly
      const swing = new THREE.Group();
      swing.position.set(-doorW * 0.5, 0, 0.03); // hinge on the far edge
      swing.userData.target = 0;

      const swingGrip = new THREE.Group();
      swingGrip.position.set(doorW * 0.5, 0, 0);

      const woodGeo = this._geo(() => new THREE.PlaneGeometry(doorW, doorH));
      const woodMesh = new THREE.Mesh(woodGeo, woodMat);
      woodMesh.position.set(0, doorH * 0.5, -0.015);
      swingGrip.add(woodMesh);

      const ironGeo = this._geo(() => new THREE.PlaneGeometry(doorW, doorH));
      const ironMesh = new THREE.Mesh(ironGeo, this.matIronGate);
      ironMesh.position.set(0, doorH * 0.5, 0.042);
      swingGrip.add(ironMesh);

      swing.add(swingGrip);
      group.add(swing);

      // Worn doormat
      const matGeo = this._geo(() => new THREE.BoxGeometry(0.76, 0.016, 0.44));
      const doormat = new THREE.Mesh(matGeo, doormatMat);
      doormat.position.set(0, 0.008, 0.34);
      group.add(doormat);

      // Green iron milk box
      const milkBoxGeo = this._geo(() => new THREE.BoxGeometry(0.2, 0.28, 0.13));
      const milkBox = new THREE.Mesh(milkBoxGeo, this.matRustyGreen);
      milkBox.position.set(doorW * 0.5 + 0.22, 1.38, 0.068);
      group.add(milkBox);

      // Unit doorplate above lintel (1999 blue enamel plate with live floor+unit text, e.g. 404)
      const plaqueGeo = this._geo(() => new THREE.BoxGeometry(0.26, 0.12, 0.02));
      const plaqueMat = this._mat({
        color: spec.unitCode === '04' ? 0x1d345c : 0x1a2e52,
        roughness: 0.55,
        metalness: 0.25,
      });
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaque.position.set(0, doorH + 0.16, 0.02);
      group.add(plaque);

      const plaqueCanvas = document.createElement('canvas');
      plaqueCanvas.width = 64;
      plaqueCanvas.height = 32;
      const plaqueCtx = plaqueCanvas.getContext('2d');
      const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
      plaqueTex.magFilter = THREE.NearestFilter;
      plaqueTex.minFilter = THREE.NearestFilter;
      plaqueTex.generateMipmaps = false;
      plaqueTex.colorSpace = THREE.SRGBColorSpace;
      this._res.push(plaqueTex);
      this._drawDoorPlaque(plaqueCtx, plaqueTex, `${this.floorNumber}${spec.unitCode}`);

      const plaqueFace = new THREE.Mesh(
        this._geo(() => new THREE.PlaneGeometry(0.24, 0.11)),
        this._mat({
          map: plaqueTex,
          emissive: new THREE.Color(0x2a4672),
          emissiveMap: plaqueTex,
          emissiveIntensity: 0.14,
          roughness: 0.48,
          metalness: 0.15,
        })
      );
      plaqueFace.position.set(0, doorH + 0.16, 0.032);
      group.add(plaqueFace);

      this.root.add(group);
      this._doors.set(spec.unitCode, {
        ...spec,
        group,
        swing,
        woodMat,
        woodMesh,
        ironMesh,
        plaqueCtx,
        plaqueTex,
        doorW,
        doorH,
      });
    }

    // 02 户门口堆蜂窝煤 + 废纸（当年堵死逃生梯的年代感细节）
    const coalMat = this._mat({ color: 0x2c2a27, roughness: 0.95 });
    const coalPositions = [
      { x: halfW - 0.14, z: -1.22 },
      { x: halfW - 0.24, z: -1.3 },
      { x: halfW - 0.18, z: -1.4 },
      { x: halfW - 0.1, z: -1.22 },
      { x: halfW - 0.12, z: -1.32 },
    ];
    coalPositions.forEach((p, i) => {
      const size = 0.13 + (i % 3) * 0.02;
      const coalGeo = this._geo(() => new THREE.BoxGeometry(size, size * 0.75, size));
      const coal = new THREE.Mesh(coalGeo, coalMat);
      coal.position.set(p.x, size * 0.35, p.z);
      coal.rotation.y = i * 0.6;
      this._add(coal);
    });
  }

  // --------------------------------------------------------------------------
  // Wall decor: floor stencil + notice board + propaganda poster
  // --------------------------------------------------------------------------

  _buildWallDecor() {
    const M = CORRIDOR_META;
    const halfW = M.width * 0.5;

    // Floor number spray-paint stencil (near the down-stair entry landing)
    this.floorSignMat = this._mat({
      map: this.textures.floorSign(this.floorNumber, false),
      transparent: true,
      alphaTest: 0.25,
      roughness: 0.92,
    });
    const floorSignGeo = this._geo(() => new THREE.PlaneGeometry(0.68, 0.68));
    const floorSign = new THREE.Mesh(floorSignGeo, this.floorSignMat);
    floorSign.position.set(halfW - 0.012, 1.72, -4.55);
    floorSign.rotation.y = -Math.PI / 2;
    this._add(floorSign);

    // Red-paper notice board (right wall · center area)
    this.noticeMat = this._mat({
      map: this.textures.noticeNormal,
      roughness: 0.88,
      metalness: 0.02,
    });
    const noticeFrame = new THREE.Mesh(
      this._geo(() => new THREE.BoxGeometry(0.03, 0.72, 0.64)),
      this.matDarkTrim
    );
    noticeFrame.position.set(halfW - 0.015, 1.54, 0.88);
    this._add(noticeFrame);

    const noticeMesh = new THREE.Mesh(
      this._geo(() => new THREE.PlaneGeometry(0.58, 0.64)),
      this.noticeMat
    );
    noticeMesh.position.set(halfW - 0.032, 1.54, 0.88);
    noticeMesh.rotation.y = -Math.PI / 2;
    this._add(noticeMesh);
    this.noticeMesh = noticeMesh; // 供 PlayerController 射线聚焦

    // "安全用电模范家庭" retro propaganda poster beside the central meter box
    this.posterMat = this._mat({
      map: this.textures.posterNormal,
      roughness: 0.86,
      metalness: 0.02,
    });
    const posterMesh = new THREE.Mesh(
      this._geo(() => new THREE.PlaneGeometry(0.64, 0.82)),
      this.posterMat
    );
    posterMesh.position.set(halfW - 0.01, 1.58, -0.78);
    posterMesh.rotation.y = -Math.PI / 2;
    this._add(posterMesh);
    this.posterMesh = posterMesh; // 供 PlayerController 射线聚焦
  }

  // --------------------------------------------------------------------------
  // Central openable metal meter box (4 live DynamicMeterTexture units)
  // --------------------------------------------------------------------------

  _buildMeterBox() {
    const M = CORRIDOR_META;
    const halfW = M.width * 0.5;

    const box = new THREE.Group();
    box.position.set(halfW - 0.08, 1.48, 0.02);
    box.rotation.y = -Math.PI / 2; // local +Z faces inward into corridor (-X world)

    const boxW = 0.88;
    const boxH = 0.78;
    const boxD = 0.16;

    const matCabinetSteel = this._mat({ color: 0x3b4942, roughness: 0.68, metalness: 0.48 });
    const matCabinetInterior = this._mat({ color: 0x181e1b, roughness: 0.88, metalness: 0.28 });

    const cabBack = new THREE.Mesh(
      this._geo(() => new THREE.BoxGeometry(boxW, boxH, 0.02)),
      matCabinetInterior
    );
    cabBack.position.set(0, 0, -boxD * 0.5 + 0.01);
    box.add(cabBack);

    const cabTop = new THREE.Mesh(this._geo(() => new THREE.BoxGeometry(boxW, 0.03, boxD)), matCabinetSteel);
    cabTop.position.set(0, boxH * 0.5 - 0.015, 0);
    const cabBottom = new THREE.Mesh(this._geo(() => new THREE.BoxGeometry(boxW, 0.03, boxD)), matCabinetSteel);
    cabBottom.position.set(0, -boxH * 0.5 + 0.015, 0);
    const cabLeft = new THREE.Mesh(this._geo(() => new THREE.BoxGeometry(0.03, boxH, boxD)), matCabinetSteel);
    cabLeft.position.set(-boxW * 0.5 + 0.015, 0, 0);
    const cabRight = new THREE.Mesh(this._geo(() => new THREE.BoxGeometry(0.03, boxH, boxD)), matCabinetSteel);
    cabRight.position.set(boxW * 0.5 - 0.015, 0, 0);
    box.add(cabTop, cabBottom, cabLeft, cabRight);

    // 4 live spinning dynamic meters (01 ~ 04)
    const meterSpecs = [
      { unitLabel: '01', initialReading: 1042.5, x: -0.2, y: 0.17 },
      { unitLabel: '02', initialReading: 2387.1, x: 0.2, y: 0.17 },
      { unitLabel: '03', initialReading: 4196.8, x: -0.2, y: -0.17 },
      { unitLabel: '04', initialReading: 404.0, x: 0.2, y: -0.17 },
    ];

    for (const spec of meterSpecs) {
      const dynamicTex = new DynamicMeterTexture({
        unitLabel: spec.unitLabel,
        mode: 'normal',
        initialReading: spec.initialReading,
      });

      const bodyGeo = this._geo(() => new THREE.BoxGeometry(0.32, 0.3, 0.075));
      const bodyMat = this._mat({ color: 0x16171a, roughness: 0.55, metalness: 0.15 });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.set(spec.x, spec.y, -0.02);
      box.add(body);

      const faceGeo = this._geo(() => new THREE.PlaneGeometry(0.305, 0.285));
      const faceMat = this._mat({
        map: dynamicTex.texture,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: dynamicTex.texture,
        emissiveIntensity: 0.16,
        roughness: 0.45,
        metalness: 0.08,
      });
      const face = new THREE.Mesh(faceGeo, faceMat);
      face.position.set(spec.x, spec.y, 0.019);
      box.add(face);

      this._meters.push({ unitLabel: spec.unitLabel, dynamicTex, faceMat, x: spec.x, y: spec.y });
    }

    // Subtle point light inside the box (03 fast-spark cyan / blackout red LED)
    this.meterSparkLight = new THREE.PointLight(0x55d8ff, 0, 2.2, 2.0);
    this.meterSparkLight.position.set(-0.2, -0.17, 0.18);
    box.add(this.meterSparkLight);

    // Red scrawl note on the inside of the meter box door (anomaly 8 "老周已经签过名了，轮到你了")
    const noteTex = makeCanvasTexture(160, 64, (ctx, w, h) => {
      ctx.fillStyle = '#24100c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#a4231c';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(6 + i * 26, 6 + (i % 3) * 8);
        ctx.lineTo(150 + ((i * 7) % 10), h - 4 - (i % 2) * 6);
        ctx.stroke();
      }
      ctx.fillStyle = '#ff4b3d';
      ctx.font = 'bold 13px SimSun, Serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('老周已经签过名了', w / 2, 20);
      ctx.fillText('轮到你了', w / 2, 42);
    });
    this.noteTex = noteTex;
    this._res.push(noteTex);
    this.redNoteMat = this._mat({
      map: noteTex,
      transparent: true,
      alphaTest: 0.3,
      emissive: new THREE.Color(0x552222),
      emissiveIntensity: 0.35,
      roughness: 0.92,
    });
    this.redNote = new THREE.Mesh(
      this._geo(() => new THREE.PlaneGeometry(0.62, 0.24)),
      this.redNoteMat
    );
    this.redNote.visible = false;

    // Hinged metal exterior door (hinged on right edge so it swings away from player)
    const meterDoorPivot = new THREE.Group();
    meterDoorPivot.position.set(boxW * 0.5, 0, boxD * 0.5);
    box.add(meterDoorPivot);

    const doorFrontMat = this._mat({
      map: this.textures.meterBoxExterior,
      roughness: 0.62,
      metalness: 0.45,
    });
    const doorInsideMat = this._mat({ color: 0x26312b, roughness: 0.78, metalness: 0.35 });

    const meterDoorMesh = new THREE.Mesh(
      this._geo(() => new THREE.BoxGeometry(boxW, boxH, 0.022)),
      [
        matCabinetSteel,
        matCabinetSteel,
        matCabinetSteel,
        matCabinetSteel,
        doorFrontMat,
        doorInsideMat,
      ]
    );
    meterDoorMesh.position.set(-boxW * 0.5, 0, 0.011);
    meterDoorPivot.add(meterDoorMesh);

    // Mounted on the inside face of the steel box door (z=0.0 -> -0.002 facing -Z)
    this.redNote.position.set(-boxW * 0.5, 0.04, -0.002);
    this.redNote.rotation.y = Math.PI;
    this.redNote.rotation.z = 0.04;
    meterDoorPivot.add(this.redNote);

    this.root.add(box);
    this.meterBox = { box, meterDoorPivot, meterDoorMesh, boxW, boxH, boxD };
  }

  // --------------------------------------------------------------------------
  // Folding stairwells at both ends (down = 入口 / up = 出口)
  // --------------------------------------------------------------------------

  _buildStairwells() {
    const M = CORRIDOR_META;
    const stairMat = this.matStairConcrete;

    // Build a portal opening in the end wall + stairhall + stair flight
    const buildStair = (endSign) => {
      const zBase = endSign < 0 ? M.zMin : M.zMax; // corridor end plane
      const zEnd = zBase + endSign * M.stairReach; // far back of stairhall
      const isUp = endSign > 0;

      // --- Portal frame (real opening through the end wall) ---
      const threshold = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(M.width, 0.12, 0.14)),
        this.matDarkTrim
      );
      threshold.position.set(0, 0.06, zBase - endSign * 0.03);
      this._add(threshold);

      const postGeo = this._geo(() => new THREE.BoxGeometry(0.3, 2.3, 0.14));
      const postL = new THREE.Mesh(postGeo, this.matDarkTrim);
      postL.position.set(-0.9, 1.18, zBase - endSign * 0.03);
      const postR = new THREE.Mesh(postGeo, this.matDarkTrim);
      postR.position.set(0.9, 1.18, zBase - endSign * 0.03);
      this._add(postL, postR);

      const lintel = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(M.width, 0.2, 0.16)),
        this.matDarkTrim
      );
      lintel.position.set(0, 2.34, zBase - endSign * 0.03);
      this._add(lintel);

      const topFill = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(M.width, 0.34, 0.12)),
        this.matWallUpper
      );
      topFill.position.set(0, M.height - 0.17, zBase - endSign * 0.03);
      this._add(topFill);

      // Wainscot strips flanking the portal
      const sideWainGeo = this._geo(() => new THREE.BoxGeometry(0.42, M.wainscotHeight, 0.1));
      for (const sx of [-1, 1]) {
        const seg = new THREE.Mesh(sideWainGeo, this.matWallLower);
        seg.position.set(sx * 1.08, M.wainscotHeight * 0.5, zBase - endSign * 0.02);
        this._add(seg);
      }

      // --- Stairhall shell (walls / back / ceiling / landing floor) ---
      const hallWallGeo = this._geo(
        () => new THREE.BoxGeometry(0.12, M.height, M.stairReach)
      );
      for (const sx of [-1, 1]) {
        const wall = new THREE.Mesh(hallWallGeo, this.matWallUpper);
        wall.position.set(sx * M.stairHalfWidth, M.height * 0.5, (zBase + zEnd) * 0.5);
        this._add(wall);
      }

      const backWall = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(M.stairHalfWidth * 2, M.height, 0.1)),
        this.matWallUpper
      );
      backWall.position.set(0, M.height * 0.5, zEnd - endSign * 0.05);
      this._add(backWall);

      const hallCeiling = new THREE.Mesh(
        this._geo(() =>
          new THREE.PlaneGeometry(M.stairHalfWidth * 2, M.stairReach)
        ),
        this.matCeiling
      );
      hallCeiling.rotation.x = Math.PI / 2;
      hallCeiling.rotation.y = endSign > 0 ? 0 : Math.PI;
      hallCeiling.position.set(0, M.height, (zBase + zEnd) * 0.5);
      this._add(hallCeiling);

      const landingFloor = new THREE.Mesh(
        this._geo(() =>
          new THREE.PlaneGeometry(M.stairHalfWidth * 2, M.stairReach)
        ),
        stairMat
      );
      landingFloor.rotation.x = -Math.PI / 2;
      landingFloor.rotation.y = endSign > 0 ? 0 : Math.PI;
      landingFloor.position.set(0, 0, (zBase + zEnd) * 0.5);
      this._add(landingFloor);

      // --- Screw-step folding flight into the stairhall ---
      // 两端折返楼梯连成闭环（P.T. 式非欧几里得），楼梯段向上折叠进门厅，
      // 最后一阶止于门厅背墙之前，避免穿墙 / 陷入地台。
      const treads = 4;
      const treadOffset = 0.2; // 门洞向内的起始偏移
      const treadSpacing = 0.23;
      for (let k = 0; k < treads; k++) {
        const treadY = (k + 1) * 0.17;
        const treadZ = zBase + endSign * (treadOffset + (k + 1) * treadSpacing);

        const tread = new THREE.Mesh(
          this._geo(() => new THREE.BoxGeometry(1.44, 0.05, 0.22)),
          stairMat
        );
        tread.position.set(0, treadY + 0.025, treadZ);
        this._add(tread);

        // riser
        const riser = new THREE.Mesh(
          this._geo(() => new THREE.BoxGeometry(1.44, treadY, 0.03)),
          this.matDarkTrim
        );
        riser.position.set(0, treadY * 0.5, treadZ - endSign * 0.11);
        this._add(riser);
      }

      // Handrail along the stairhall left side
      const rail = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(0.04, 0.05, M.stairReach - 0.3)),
        this.matStairRail
      );
      rail.position.set(-M.stairHalfWidth + 0.1, isUp ? 1.06 : 0.94, (zBase + zEnd) * 0.5);
      this._add(rail);

      // Dim stairwell fixture so only the first steps emerge from the dark
      const stairLight = new THREE.PointLight(0xffc98a, 0.9, 3.2, 1.8);
      stairLight.position.set(0, 1.35, zBase + endSign * 0.55);
      this._add(stairLight);
    };

    buildStair(-1); // 下行折返楼梯（异常退避出口 / 本层入口）
    buildStair(+1); // 上行折返楼梯（正常通关出口）
  }

  // --------------------------------------------------------------------------
  // Anomaly props (hidden by default)
  // --------------------------------------------------------------------------

  _buildAnomalyProps() {
    const M = CORRIDOR_META;
    const halfW = M.width * 0.5;

    // ---- A13 · 回煞红绣花鞋 (on X04 doormat; starts facing door, turns to player at meter box) ----
    this.shoesGroup = new THREE.Group();
    this.shoesGroup.position.set(halfW - 0.33, 0.016, 2.32);
    this.shoesGroup.visible = false;

    const shoeRed = this._mat({ color: 0xb3202a, roughness: 0.62, metalness: 0.05 });
    const shoeSole = this._mat({ color: 0xd9d3c4, roughness: 0.92 });
    const shoeDot = this._mat({ color: 0xe8c34a, roughness: 0.5 });
    const buildShoe = (sideX) => {
      const shoe = new THREE.Group();
      shoe.position.x = sideX;

      const sole = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(0.11, 0.025, 0.3)),
        shoeSole
      );
      sole.position.y = 0.015;
      shoe.add(sole);

      const heel = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(0.1, 0.09, 0.1)),
        shoeRed
      );
      heel.position.set(0, 0.062, 0.08);
      shoe.add(heel);

      const vamp = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(0.1, 0.065, 0.17)),
        shoeRed
      );
      vamp.position.set(0, 0.075, -0.12);
      shoe.add(vamp);

      const toe = new THREE.Mesh(
        this._geo(() => new THREE.BoxGeometry(0.09, 0.045, 0.06)),
        shoeRed
      );
      toe.position.set(0, 0.052, -0.225);
      shoe.add(toe);

      // Embroidery dots
      const dotGeo = this._geo(() => new THREE.BoxGeometry(0.016, 0.016, 0.016));
      for (let i = 0; i < 3; i++) {
        const dot = new THREE.Mesh(dotGeo, shoeDot);
        dot.position.set(((i - 1) * 0.026), 0.105, -0.1 + i * 0.02);
        shoe.add(dot);
      }
      return shoe;
    };
    this.shoesGroup.add(buildShoe(-0.055));
    this.shoesGroup.add(buildShoe(0.055));
    this._add(this.shoesGroup);

    // ---- A4 · 404 门缝鬼手 (X04 door ajar + 8 gray fingers gripping the seam) ----
    this.ghostHands = new THREE.Group();
    this.ghostHands.visible = false;

    const crack = new THREE.Mesh(
      this._geo(() => new THREE.BoxGeometry(0.02, 1.95, 0.12)),
      new THREE.MeshBasicMaterial({ color: 0x010302 })
    );
    this._res.push(crack.material);
    crack.position.set(halfW - 0.085, 1.05, 2.72);
    this.ghostHands.add(crack);

    const fingerMat = this._mat({ color: 0x9a9490, roughness: 0.85 });
    const fingerGeo = this._geo(() => new THREE.BoxGeometry(0.15, 0.034, 0.07));
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 4; i++) {
        const finger = new THREE.Mesh(fingerGeo, fingerMat);
        finger.position.set(halfW - 0.03 - (i % 2) * 0.09, 0.62 + row * 0.36, 2.72 + i * 0.045);
        finger.rotation.z = 0.1 + (i % 2) * 0.16;
        this.ghostHands.add(finger);
      }
    }
    this._add(this.ghostHands);

    // ---- A6 · 墙裙血手印 ---- 
    this.handprintGroup = new THREE.Group();
    this.handprintGroup.visible = false;

    const handTex = makeCanvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#571313';
      // palm
      ctx.fillRect(28, 26, 14, 20);
      // fingers
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(27 + i * 3, 10 + (i % 2) * 2, 3, 18);
      }
      ctx.fillStyle = '#3d0a0a';
      ctx.fillRect(30, 44, 8, 6);
    });
    this._res.push(handTex);
    const handMat = this._mat({
      map: handTex,
      transparent: true,
      alphaTest: 0.3,
      roughness: 0.9,
    });

    const handPositions = [
      { wx: -halfW + 0.012, wy: 0.62, wz: 1.2, rotY: Math.PI / 2 },
      { wx: halfW - 0.012, wy: 0.92, wz: -1.9, rotY: -Math.PI / 2 },
      { wx: halfW - 0.012, wy: 0.5, wz: 1.62, rotY: -Math.PI / 2 },
      { wx: -halfW + 0.012, wy: 0.78, wz: -3.1, rotY: Math.PI / 2 },
    ];
    for (const hp of handPositions) {
      const p = new THREE.Mesh(
        this._geo(() => new THREE.PlaneGeometry(0.22, 0.24)),
        handMat
      );
      p.position.set(hp.wx, hp.wy, hp.wz);
      p.rotation.y = hp.rotY;
      this.handprintGroup.add(p);
    }
    this._add(this.handprintGroup);

    // ---- A11 · 地面暗红戏服裙摆 ----
    this.skirt = new THREE.Mesh(
      this._geo(() => new THREE.PlaneGeometry(1.7, 0.16)),
      this._mat({
        color: 0x5a1016,
        emissive: new THREE.Color(0x3a060a),
        emissiveIntensity: 0.5,
        roughness: 0.6,
        side: THREE.DoubleSide,
      })
    );
    this.skirt.rotation.x = Math.PI / 2;
    this.skirt.position.set(0, 0.04, 2.6);
    this.skirt.visible = false;
    this._add(this.skirt);
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  getPlayerBounds() {
    const M = CORRIDOR_META;
    const r = M.playerRadius;
    return {
      minX: -M.width * 0.5 + r,
      maxX: M.width * 0.5 - r,
      minZ: M.zMin - M.stairReach + r,
      maxZ: M.zMax + M.stairReach - r,
      corridorZMin: M.zMin,
      corridorZMax: M.zMax,
      stairMinX: -(M.stairHalfWidth - r),
      stairMaxX: M.stairHalfWidth - r,
    };
  }

  /** 静态碰撞 AABB（楼梯口门柱、门口墙裙、楼梯间侧墙），供 Step 3 PlayerController 复用 */
  getObstacles() {
    const M = CORRIDOR_META;

    const obstacles = [];
    const push = (cx, cz, w, d) => {
      obstacles.push({ minX: cx - w * 0.5, maxX: cx + w * 0.5, minZ: cz - d * 0.5, maxZ: cz + d * 0.5 });
    };

    for (const endSign of [-1, 1]) {
      const zBase = endSign < 0 ? M.zMin : M.zMax;
      // 楼梯口门柱（左右各一）
      push(-0.9, zBase - endSign * 0.03, 0.3, 0.14);
      push(0.9, zBase - endSign * 0.03, 0.3, 0.14);
      // 门洞两侧墙裙短段
      push(-1.08, zBase - endSign * 0.02, 0.42, 0.1);
      push(1.08, zBase - endSign * 0.02, 0.42, 0.1);
      // 楼梯间侧墙
      const hallCenterZ = zBase + (endSign * M.stairReach) / 2;
      push(-(M.stairHalfWidth + 0.06), hallCenterZ, 0.12, M.stairReach);
      push(M.stairHalfWidth + 0.06, hallCenterZ, 0.12, M.stairReach);
    }

    return obstacles;
  }

  /**
   * 供 PlayerController 射线交互（只读，不修改任何状态）。
   * 返回中央电表箱与 01~04 四扇门的瞄准目标描述：
   * {
   *   meterBox: { mesh, center: Vector3, halfW, halfH },
   *   doors: Map<unitCode => { mesh, center: Vector3, halfW, halfH }>
   * }
   */
  getInteractables() {
    const doors = {};
    for (const [unitCode, door] of this._doors) {
      // 用最外层铁栅防盗门作为射线命中代理（面向走廊一侧在前）
      doors[unitCode] = {
        mesh: door.ironMesh,
        center: new THREE.Vector3(
          door.group.position.x,
          door.doorH * 0.5,
          door.group.position.z
        ),
        halfW: door.doorW * 0.5,
        halfH: door.doorH * 0.5,
      };
    }

    const m = this.meterBox;
    return {
      meterBox: {
        mesh: m.meterDoorMesh,
        group: m.box, // 整个电表箱外壳组（含内部电表），供递归射线命中
        center: new THREE.Vector3(m.box.position.x, m.box.position.y, m.box.position.z),
        halfW: m.boxW * 0.5,
        halfH: m.boxH * 0.5,
      },
      doors,
    };
  }

  get anomaly() {
    return this.anomalyId;
  }

  get lightMode() {
    return this._lightMode;
  }

  isMeterBoxOpen() {
    return this.meterBoxOpen;
  }

  getMeterLedUnit() {
    return this._meterLedUnit;
  }

  /**
   * Step 4：随机指定停电层唯一亮红灯的户号（守则五核验目标）。
   * 传入 '01'~'04' 之外的值时回落到默认常量，保证向后兼容。
   * @param {string} unitLabel
   * @returns {string} 实际生效的户号
   */
  setMeterLedUnit(unitLabel) {
    const valid = this._meters.some((m) => m.unitLabel === unitLabel);
    this._meterLedUnit = valid ? unitLabel : METER_LED_UNIT;
    this._recomputeMeterModes();
    return this._meterLedUnit;
  }

  /** 绘制 1999 蓝底白字搪瓷门牌（如 101..404..704），方便停电层打手电辨认户号 */
  _drawDoorPlaque(ctx, tex, label) {
    if (!ctx) return;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.fillStyle = '#18315c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d4d9cf';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#eceee4';
    ctx.font = 'bold 18px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 1);
    tex.needsUpdate = true;
  }

  /** 设置楼层号（默认异常擦除时调用；corrupted 参考 textures.floorSign 支持值） */
  setFloorNumber(floorNumber, { corrupted = false } = {}) {
    this.floorNumber = floorNumber;
    this.floorSignMat.map = this.textures.floorSign(floorNumber, corrupted);
    this.floorSignMat.needsUpdate = true;
    for (const [unitCode, door] of this._doors) {
      if (door.plaqueCtx && door.plaqueTex) {
        this._drawDoorPlaque(door.plaqueCtx, door.plaqueTex, `${floorNumber}${unitCode}`);
      }
    }
  }

  /** 供 LightingSystem 联动：停电时电表红 LED / 熄灭覆盖 */
  setLightMode(lightMode) {
    this._lightMode = lightMode;
    this._recomputeMeterModes();
  }

  toggleMeterBox() {
    this.meterBoxOpen = !this.meterBoxOpen;
    this.redNote.visible = this.meterBoxOpen && this.anomalyId === 8;
    return this.meterBoxOpen;
  }

  setMeterBoxOpen(open) {
    if (this.meterBoxOpen !== open) return this.toggleMeterBox();
    return this.meterBoxOpen;
  }

  /**
   * 切换 12 种视觉异常（对应 GAME_DESIGN.md 第 5 章列表）。
   * @returns {{ light?: 'red'|'blackout' }} 建议联动切换的灯光模式
   */
  setAnomaly(id) {
    const def = ANOMALY_DEFS.find((d) => d.id === id);
    if (!def) return {};
    this.anomalyId = id;
    this._resetAnomalies();

    const doors = this._doors;

    switch (id) {
      case 2: // 白事挽联 → X04
        doors.get('04').woodMat.map = this.textures.woodDoorWhiteAnomaly;
        break;
      case 3: // 猫眼反窥 → X01
        doors.get('01').woodMat.map = this.textures.woodDoorPeepholeAnomaly;
        break;
      case 4: // 404 门缝鬼手 → X04
        doors.get('04').swing.userData.target = -0.24;
        this.ghostHands.visible = true;
        break;
      case 5: // 宣传画烧焦
        this.posterMat.map = this.textures.posterBurnedAnomaly;
        break;
      case 6: // 血手印 + 楼层异变 444F / 死
        this.handprintGroup.visible = true;
        this.floorSignMat.map = this.textures.floorSign(
          this.floorNumber,
          this.floorNumber >= 5 ? '死' : '444F'
        );
        this.floorSignMat.needsUpdate = true;
        break;
      case 8: // 阴间倒转渗灰（红笔字条在开箱时显示）
        this.redNote.visible = this.meterBoxOpen;
        break;
      case 9: // 黑印假通知
        this.noticeMat.map = this.textures.noticeFakeBlackStamp;
        break;
      case 11: // 夜半旦角戏腔（地面裙摆）
        this.skirt.visible = true;
        break;
      case 13: // 回煞绣花鞋 → X04 门垫（初看鞋尖朝门内，走到电表箱再回头转向玩家）
        this.shoesGroup.visible = true;
        this._shoesTurned = false;
        this.shoesGroup.rotation.y = -Math.PI / 2;
        break;
      default:
        break;
    }

    // 异常自身隐含的灯光模式建议（10 血色 / 12 停电）
    const light = def.light || null;
    if (light) this._lightMode = light;
    else if (this._lightMode === 'blackout') this._lightMode = 'yellow';

    // 电表模式由异常号 + 灯光模式共同决定（7=03疯转 / 8=全倒转 / 12=红LED）
    this._recomputeMeterModes();

    return { light };
  }

  /** 每帧推进动效：电表转盘、门缝开合、绣花鞋朝向、裙摆漂移、电表箱电光 */
  update(dt, now, { playerX, playerZ } = {}) {
    for (const unit of this._meters) {
      unit.dynamicTex.update(dt);
    }

    // Smooth meter box door swing
    const targetAngle = this.meterBoxOpen ? 2.04 : 0;
    this.meterDoorAngle += (targetAngle - this.meterDoorAngle) * Math.min(1, dt * 8.5);
    this.meterBox.meterDoorPivot.rotation.y = this.meterDoorAngle;

    // Door crack swing (anomaly 4)
    for (const door of this._doors.values()) {
      const target = door.swing.userData.target || 0;
      const cur = door.swing.rotation.y;
      door.swing.rotation.y = cur + (target - cur) * Math.min(1, dt * 6);
    }

    // Red embroidered shoes (anomaly 13): start pointing into 04 door; once player
    // reaches the central meter box area or opens the box, silently turn to face player.
    if (this.shoesGroup.visible && playerX !== undefined && playerZ !== undefined) {
      if (!this._shoesTurned && (playerZ >= -0.35 || this.meterBoxOpen)) {
        this._shoesTurned = true;
      }
      if (this._shoesTurned) {
        const dx = playerX - this.shoesGroup.position.x;
        const dz = playerZ - this.shoesGroup.position.z;
        const len = Math.hypot(dx, dz) || 1;
        // local -Z is the toe direction → derive world yaw to aim at the player
        this.shoesGroup.rotation.y = Math.atan2(-(dx / len), -(dz / len));
      } else {
        this.shoesGroup.rotation.y = -Math.PI / 2;
      }
    }

    // Dark red skirt hem sweeps the floor during anomaly 11
    if (this.skirt.visible) {
      const t = (now * 0.000068) % 1;
      this.skirt.position.z = -1.6 + t * 5.4;
      this.skirt.material.emissiveIntensity = 0.5 + 0.22 * Math.sin(now * 0.008);
    }

    // Meter box interior effect lights
    const open = this.meterBoxOpen;
    if (this.anomalyId === 7 && open) {
      this.meterSparkLight.color.setHex(0x6be0ff);
      this.meterSparkLight.position.set(-0.2, -0.17, 0.18);
      this.meterSparkLight.intensity = Math.random() > 0.35 ? 1.8 + Math.random() * 2.4 : 0.15;
    } else if (this._lightMode === 'blackout' && open) {
      const led = this._meters.find((m) => m.unitLabel === this._meterLedUnit);
      this.meterSparkLight.color.setHex(0xff2026);
      this.meterSparkLight.position.set(led ? led.x : 0.2, led ? led.y : 0.17, 0.16);
      this.meterSparkLight.intensity = 0.48 + Math.sin(now * 0.005) * 0.08;
    } else {
      this.meterSparkLight.intensity = 0;
    }
  }

  // ==========================================================================
  // Internal
  // ==========================================================================

  _resetAnomalies() {
    const doors = this._doors;
    for (const door of doors.values()) {
      door.woodMat.map = this.textures.woodDoorNormal;
      door.swing.userData.target = 0;
    }
    this.noticeMat.map = this.textures.noticeNormal;
    this.posterMat.map = this.textures.posterNormal;
    this.floorSignMat.map = this.textures.floorSign(this.floorNumber, false);
    this.floorSignMat.needsUpdate = true;

    this.shoesGroup.visible = false;
    this._shoesTurned = false;
    this.shoesGroup.rotation.y = -Math.PI / 2;
    this.ghostHands.visible = false;
    this.handprintGroup.visible = false;
    this.skirt.visible = false;
    this.redNote.visible = false;

    for (const door of doors.values()) door.woodMat.needsUpdate = true;
    this.noticeMat.needsUpdate = true;
    this.posterMat.needsUpdate = true;
  }

  _recomputeMeterModes() {
    const isBlackout = this._lightMode === 'blackout';
    for (const unit of this._meters) {
      let mode = 'normal';
      let emis = 0.16;

      if (this.anomalyId === 7 && unit.unitLabel === '03') {
        mode = 'fast_spark';
        emis = 0.62;
      } else if (this.anomalyId === 8) {
        mode = 'reverse_ash';
        emis = 0.14;
      } else if (isBlackout) {
        if (unit.unitLabel === this._meterLedUnit) {
          mode = 'blackout_red';
          emis = 0.78;
        } else {
          mode = 'blackout_off';
          emis = 0.1;
        }
      }

      unit.dynamicTex.setMode(mode);
      unit.faceMat.emissiveIntensity = emis;
    }
  }

  dispose() {
    for (const unit of this._meters) {
      unit.dynamicTex.dispose();
    }
    for (const res of this._res) {
      if (res && typeof res.dispose === 'function') {
        try {
          res.dispose();
        } catch {
          // ignore
        }
      }
    }
    this.root.clear();
    this.scene.remove(this.root);
  }
}

export default CorridorScene;