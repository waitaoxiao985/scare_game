export interface DistrictRect {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  kind: 'building' | 'wall' | 'prop' | 'maze_wall';
  blocksSight: boolean;
  blocksMovement: boolean;
  zoneId?: string;
  label?: string;
}

export interface DistrictRoad {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  axis: 'x' | 'z' | 'plaza';
}

export interface DistrictZone {
  id: string;
  name: string;
  ring: number;
  centerX: number;
  centerZ: number;
  halfW: number;
  halfD: number;
  theme: string;
  color: string;
}

export interface DistrictAnchor {
  id: string;
  zoneId: string;
  label: string;
  x: number;
  z: number;
}

export interface DistrictSpawnPoint {
  x: number;
  z: number;
  yaw: number;
  zoneId: string;
}

export interface DistrictMap {
  playerCount: number;
  ringCount: number;
  mapSize: number;
  mapHalfSize: number;
  zones: DistrictZone[];
  roads: DistrictRoad[];
  obstacles: DistrictRect[];
  sealAnchors: DistrictAnchor[];
  phoneBooths: DistrictAnchor[];
  streetLampAnchors: DistrictAnchor[];
  humanSpawns: DistrictSpawnPoint[];
  ghostSpawns: DistrictSpawnPoint[];
  patrolAnchors: DistrictAnchor[];
  busStop: { x: number; z: number; zoneId: string; label: string };
}

/**
 * 计算人数对应的地图扩环数量：
 * - N <= 8: 1 环 (80×80m, [-40, 40])
 * - 9 <= N <= 20: 2 环 (112×112m, [-56, 56])
 * - 21 <= N <= 36: 3 环 (144×144m, [-72, 72])
 * - N > 36: 每增加 24 人外扩一环 (+32m 边长)
 */
export function computeRingCountForPlayers(playerCount: number): number {
  const n = Math.max(1, Math.floor(playerCount));
  if (n <= 8) return 1;
  if (n <= 20) return 2;
  if (n <= 36) return 3;
  return 3 + Math.ceil((n - 36) / 24);
}

export function computeMapSizeForRings(ringCount: number): number {
  return 80 + Math.max(0, ringCount - 1) * 32;
}

function addBuildingBlock(
  obstacles: DistrictRect[],
  id: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  zoneId: string,
  label: string,
): void {
  obstacles.push({
    id,
    x,
    z,
    width,
    depth,
    height,
    kind: 'building',
    blocksSight: true,
    blocksMovement: true,
    zoneId,
    label,
  });
}

function addPerimeterWalls(
  obstacles: DistrictRect[],
  half: number,
  ringCount: number,
): void {
  const t = 1.6;
  const h = 3.8;
  const len = half * 2 + t * 2;
  const tag = `r${ringCount}`;
  obstacles.push(
    {
      id: `perim-n-${tag}`,
      x: 0,
      z: -half - t / 2,
      width: len,
      depth: t,
      height: h,
      kind: 'wall',
      blocksSight: true,
      blocksMovement: true,
      label: '拆迁围挡·北',
    },
    {
      id: `perim-s-${tag}`,
      x: 0,
      z: half + t / 2,
      width: len,
      depth: t,
      height: h,
      kind: 'wall',
      blocksSight: true,
      blocksMovement: true,
      label: '拆迁围挡·南',
    },
    {
      id: `perim-w-${tag}`,
      x: -half - t / 2,
      z: 0,
      width: t,
      depth: len,
      height: h,
      kind: 'wall',
      blocksSight: true,
      blocksMovement: true,
      label: '拆迁围挡·西',
    },
    {
      id: `perim-e-${tag}`,
      x: half + t / 2,
      z: 0,
      width: t,
      depth: len,
      height: h,
      kind: 'wall',
      blocksSight: true,
      blocksMovement: true,
      label: '拆迁围挡·东',
    },
  );
}

const EXTRA_ANNEX_NAMES = [
  '旧印刷厂',
  '棉纺家属院',
  '防空洞口',
  '粮油转运站',
  '修车大棚',
  '废煤气罐区',
  '老澡堂院',
  '货运天桥下',
  '砖窑塌棚',
  '水泵房',
  '棚户连巷',
  '夜班值班室',
] as const;

/**
 * 构建 1999 幸福里拆迁夜城开放大沙盘（纯几何真相源）。
 */
export function buildDistrictMap(playerCount = 8): DistrictMap {
  const safePlayers = Math.max(1, Math.floor(playerCount));
  const ringCount = computeRingCountForPlayers(safePlayers);
  const mapSize = computeMapSizeForRings(ringCount);
  const mapHalfSize = mapSize / 2;

  const zones: DistrictZone[] = [
    {
      id: 'courtyard_b4',
      name: '4号楼院落',
      ring: 1,
      centerX: 0,
      centerZ: 0,
      halfW: 13,
      halfD: 13,
      theme: 'courtyard',
      color: '#4b5563',
    },
    {
      id: 'substation',
      name: '国营变电站',
      ring: 1,
      centerX: -24,
      centerZ: -20,
      halfW: 12,
      halfD: 12,
      theme: 'industrial',
      color: '#ca8a04',
    },
    {
      id: 'supply_market',
      name: '供销社菜市场',
      ring: 1,
      centerX: 24,
      centerZ: -20,
      halfW: 12,
      halfD: 12,
      theme: 'market',
      color: '#0f766e',
    },
    {
      id: 'water_tower_coal',
      name: '水塔煤场',
      ring: 1,
      centerX: -24,
      centerZ: 20,
      halfW: 12,
      halfD: 12,
      theme: 'coal',
      color: '#374151',
    },
    {
      id: 'bus_stop_0555',
      name: '05:55末班公交站',
      ring: 1,
      centerX: 20,
      centerZ: 24,
      halfW: 14,
      halfD: 10,
      theme: 'transit',
      color: '#7c2d12',
    },
  ];

  const roads: DistrictRoad[] = [
    { id: 'road-main-ew', x: 0, z: 0, width: mapSize - 2, depth: 8, axis: 'x' },
    { id: 'road-main-ns', x: 0, z: 0, width: 8, depth: mapSize - 2, axis: 'z' },
    { id: 'plaza-b4', x: 0, z: 0, width: 22, depth: 22, axis: 'plaza' },
  ];

  const obstacles: DistrictRect[] = [];
  const sealAnchors: DistrictAnchor[] = [];
  const phoneBooths: DistrictAnchor[] = [];
  const streetLampAnchors: DistrictAnchor[] = [];
  const patrolAnchors: DistrictAnchor[] = [];

  // ── 1 环：核心 80×80m（[-40, 40]）──────────────────────────────
  // 4 号楼院落（中心：L 型墙体与旧楼体留出宽敞逃生走廊）
  addBuildingBlock(obstacles, 'b4-tower-n', 0, -9.5, 11, 3.6, 10.5, 'courtyard_b4', '4号楼北单元');
  addBuildingBlock(obstacles, 'b4-kiosk', -8.5, 6.5, 3.6, 3.6, 7.2, 'courtyard_b4', '传达室');
  addBuildingBlock(obstacles, 'b4-shed', 8.5, 6.5, 4.2, 2.8, 6.5, 'courtyard_b4', '旧车棚');

  // 国营变电站 (NW)
  addBuildingBlock(obstacles, 'sub-main', -26, -24, 9.5, 5.2, 9.6, 'substation', '变压器主房');
  addBuildingBlock(obstacles, 'sub-wall-w', -33, -17, 2.2, 8.5, 7.4, 'substation', '变电站西墙');
  addBuildingBlock(obstacles, 'sub-rack', -18, -14, 5.0, 2.0, 6.8, 'substation', '配电柜排');

  // 供销社菜市场 (NE)
  addBuildingBlock(obstacles, 'mkt-hall', 26, -24, 10.5, 5.0, 9.2, 'supply_market', '供销社正厅');
  addBuildingBlock(obstacles, 'mkt-stall-a', 19, -15, 5.5, 2.2, 6.8, 'supply_market', '菜摊长棚');
  addBuildingBlock(obstacles, 'mkt-stall-b', 31, -14, 4.4, 2.4, 7.0, 'supply_market', '肉铺冷柜');

  // 水塔煤场 (SW)
  addBuildingBlock(obstacles, 'coal-tower', -25, 23, 5.2, 5.2, 10.5, 'water_tower_coal', '混凝土水塔');
  addBuildingBlock(obstacles, 'coal-bunker', -16, 16, 4.8, 3.0, 6.6, 'water_tower_coal', '煤堆矮墙');
  addBuildingBlock(obstacles, 'coal-shed', -33, 18, 3.0, 7.5, 7.6, 'water_tower_coal', '煤场工具房');

  // 05:55 末班公交站 (SE)
  addBuildingBlock(obstacles, 'bus-shelter', 23, 27, 9.0, 2.4, 7.4, 'bus_stop_0555', '末班候车亭');
  addBuildingBlock(obstacles, 'bus-wreck', 15, 20, 6.6, 2.8, 6.8, 'bus_stop_0555', '报废中巴');
  addBuildingBlock(obstacles, 'bus-sign-wall', 31, 18, 3.2, 5.2, 7.2, 'bus_stop_0555', '站台广告墙');

  sealAnchors.push(
    { id: 'seal-b4-yard', zoneId: 'courtyard_b4', label: '4号楼总表井', x: 0, z: 3.5 },
    { id: 'seal-substation', zoneId: 'substation', label: '变电站闸箱', x: -21, z: -18.5 },
    { id: 'seal-market', zoneId: 'supply_market', label: '供销社账柜', x: 25, z: -18 },
    { id: 'seal-coal', zoneId: 'water_tower_coal', label: '水塔阀门井', x: -20.5, z: 22.5 },
    { id: 'seal-bus', zoneId: 'bus_stop_0555', label: '末班站牌碑', x: 23, z: 22.5 },
  );

  phoneBooths.push(
    { id: 'phone-b4', zoneId: 'courtyard_b4', label: '院口公用电话亭', x: -6.2, z: -2.0 },
    { id: 'phone-market', zoneId: 'supply_market', label: '菜场电话亭', x: 14.2, z: -22.5 },
    { id: 'phone-coal', zoneId: 'water_tower_coal', label: '煤场电话亭', x: -13.5, z: 26.0 },
    { id: 'phone-bus', zoneId: 'bus_stop_0555', label: '公交站电话亭', x: 29.0, z: 26.5 },
  );

  streetLampAnchors.push(
    { id: 'lamp-center-w', zoneId: 'courtyard_b4', label: '西路灯', x: -10, z: 0 },
    { id: 'lamp-center-e', zoneId: 'courtyard_b4', label: '东路灯', x: 10, z: 0 },
    { id: 'lamp-center-n', zoneId: 'courtyard_b4', label: '北路灯', x: 0, z: -16 },
    { id: 'lamp-center-s', zoneId: 'courtyard_b4', label: '南路灯', x: 0, z: 16 },
    { id: 'lamp-sub', zoneId: 'substation', label: '变电站路灯', x: -24, z: -10 },
    { id: 'lamp-mkt', zoneId: 'supply_market', label: '菜市场路灯', x: 24, z: -10 },
    { id: 'lamp-coal', zoneId: 'water_tower_coal', label: '煤场路灯', x: -24, z: 10 },
    { id: 'lamp-bus', zoneId: 'bus_stop_0555', label: '站台路灯', x: 24, z: 10 },
  );

  patrolAnchors.push(
    { id: 'patrol-0', zoneId: 'courtyard_b4', label: '院中', x: 0, z: 0 },
    { id: 'patrol-1', zoneId: 'substation', label: '变电站口', x: -22, z: -10 },
    { id: 'patrol-2', zoneId: 'supply_market', label: '供销社口', x: 22, z: -10 },
    { id: 'patrol-3', zoneId: 'water_tower_coal', label: '水塔北侧', x: -24, z: 11 },
    { id: 'patrol-4', zoneId: 'bus_stop_0555', label: '末班站前', x: 22, z: 12 },
  );

  // ── 2 环：112×112m（N >= 9 解锁）───────────────────────────────
  if (ringCount >= 2) {
    roads.push(
      { id: 'ring2-n', x: 0, z: -48, width: 100, depth: 6, axis: 'x' },
      { id: 'ring2-s', x: 0, z: 48, width: 100, depth: 6, axis: 'x' },
      { id: 'ring2-w', x: -48, z: 0, width: 6, depth: 100, axis: 'z' },
      { id: 'ring2-e', x: 48, z: 0, width: 6, depth: 100, axis: 'z' },
    );

    zones.push(
      {
        id: 'scrapyard',
        name: '废品站',
        ring: 2,
        centerX: -46,
        centerZ: -28,
        halfW: 9,
        halfD: 12,
        theme: 'scrap',
        color: '#57534e',
      },
      {
        id: 'red_brick_alley',
        name: '红砖巷',
        ring: 2,
        centerX: 46,
        centerZ: 0,
        halfW: 9,
        halfD: 18,
        theme: 'alley',
        color: '#9a3412',
      },
      {
        id: 'cinema_ruins',
        name: '电影院废墟',
        ring: 2,
        centerX: 0,
        centerZ: -46,
        halfW: 16,
        halfD: 8,
        theme: 'ruins',
        color: '#581c87',
      },
    );

    addBuildingBlock(obstacles, 'scrap-press', -47, -30, 6.5, 5.0, 7.8, 'scrapyard', '废铁压块堆');
    addBuildingBlock(obstacles, 'scrap-office', -47, -18, 4.2, 6.0, 7.4, 'scrapyard', '废品磅房');
    addBuildingBlock(obstacles, 'alley-wall-n', 46, -12, 3.2, 10.5, 8.2, 'red_brick_alley', '红砖北墙');
    addBuildingBlock(obstacles, 'alley-wall-s', 46, 12, 3.2, 10.5, 8.2, 'red_brick_alley', '红砖南墙');
    addBuildingBlock(obstacles, 'cinema-hall', 0, -48, 16, 5.5, 10.2, 'cinema_ruins', '红星影院残壁');
    addBuildingBlock(obstacles, 'cinema-booth', -14, -44, 4.0, 3.6, 7.2, 'cinema_ruins', '旧售票亭');

    sealAnchors.push(
      { id: 'seal-scrapyard', zoneId: 'scrapyard', label: '废品地磅印', x: -42, z: -24 },
      { id: 'seal-alley', zoneId: 'red_brick_alley', label: '红砖巷门牌', x: 42.5, z: 0 },
      { id: 'seal-cinema', zoneId: 'cinema_ruins', label: '影院放映碑', x: 10, z: -43 },
    );

    phoneBooths.push(
      { id: 'phone-scrap', zoneId: 'scrapyard', label: '废品站电话亭', x: -42, z: -36 },
      { id: 'phone-cinema', zoneId: 'cinema_ruins', label: '影院口电话亭', x: 16, z: -43 },
    );

    patrolAnchors.push(
      { id: 'patrol-scrap', zoneId: 'scrapyard', label: '废品站', x: -42, z: -22 },
      { id: 'patrol-alley', zoneId: 'red_brick_alley', label: '红砖巷', x: 41, z: 0 },
      { id: 'patrol-cinema', zoneId: 'cinema_ruins', label: '电影院废墟', x: 0, z: -42 },
    );
  }

  // ── 3 环：144×144m（N >= 21 解锁）──────────────────────────────
  if (ringCount >= 3) {
    roads.push(
      { id: 'ring3-n', x: 0, z: -64, width: 132, depth: 6, axis: 'x' },
      { id: 'ring3-s', x: 0, z: 64, width: 132, depth: 6, axis: 'x' },
      { id: 'ring3-w', x: -64, z: 0, width: 6, depth: 132, axis: 'z' },
      { id: 'ring3-e', x: 64, z: 0, width: 6, depth: 132, axis: 'z' },
    );

    zones.push(
      {
        id: 'boiler_house',
        name: '锅炉房',
        ring: 3,
        centerX: -62,
        centerZ: 28,
        halfW: 9,
        halfD: 14,
        theme: 'boiler',
        color: '#7c2d12',
      },
      {
        id: 'rail_freight_yard',
        name: '铁道货场',
        ring: 3,
        centerX: 60,
        centerZ: 34,
        halfW: 11,
        halfD: 16,
        theme: 'rail',
        color: '#334155',
      },
    );

    addBuildingBlock(obstacles, 'boiler-main', -64, 28, 7.2, 11, 9.8, 'boiler_house', '锅炉主车间');
    addBuildingBlock(obstacles, 'boiler-chimney', -56, 38, 4.0, 4.0, 10.5, 'boiler_house', '红砖烟囱');
    addBuildingBlock(obstacles, 'rail-car-a', 61, 22, 4.2, 11.5, 7.2, 'rail_freight_yard', '货运车厢甲');
    addBuildingBlock(obstacles, 'rail-car-b', 61, 42, 4.2, 11.5, 7.2, 'rail_freight_yard', '货运车厢乙');
    addBuildingBlock(obstacles, 'rail-depot', 52, 54, 10.0, 4.2, 8.6, 'rail_freight_yard', '货场调度棚');

    sealAnchors.push(
      { id: 'seal-boiler', zoneId: 'boiler_house', label: '锅炉压力阀', x: -57, z: 24 },
      { id: 'seal-rail', zoneId: 'rail_freight_yard', label: '铁道道岔印', x: 54, z: 32 },
    );

    phoneBooths.push(
      { id: 'phone-boiler', zoneId: 'boiler_house', label: '锅炉房电话亭', x: -56, z: 18 },
      { id: 'phone-rail', zoneId: 'rail_freight_yard', label: '货场调度亭', x: 52, z: 46 },
    );

    patrolAnchors.push(
      { id: 'patrol-boiler', zoneId: 'boiler_house', label: '锅炉房', x: -56, z: 28 },
      { id: 'patrol-rail', zoneId: 'rail_freight_yard', label: '铁道货场', x: 54, z: 32 },
    );
  }

  // ── 4 环及以上：按人数持续外扩街区（支持 40 / 100+ 任意规模）────────
  for (let r = 4; r <= ringCount; r++) {
    const ringSize = computeMapSizeForRings(r);
    const ringHalf = ringSize / 2;
    const laneOffset = ringHalf - 8;
    roads.push(
      { id: `ring${r}-n`, x: 0, z: -laneOffset, width: ringSize - 12, depth: 6, axis: 'x' },
      { id: `ring${r}-s`, x: 0, z: laneOffset, width: ringSize - 12, depth: 6, axis: 'x' },
      { id: `ring${r}-w`, x: -laneOffset, z: 0, width: 6, depth: ringSize - 12, axis: 'z' },
      { id: `ring${r}-e`, x: laneOffset, z: 0, width: 6, depth: ringSize - 12, axis: 'z' },
    );

    const sectors = [
      { cx: -laneOffset * 0.55, cz: -laneOffset, dir: 'n1' },
      { cx: laneOffset * 0.55, cz: -laneOffset, dir: 'n2' },
      { cx: -laneOffset * 0.55, cz: laneOffset, dir: 's1' },
      { cx: laneOffset * 0.55, cz: laneOffset, dir: 's2' },
    ];
    for (let s = 0; s < sectors.length; s++) {
      const sec = sectors[s];
      const nameIdx = ((r - 4) * sectors.length + s) % EXTRA_ANNEX_NAMES.length;
      const zoneId = `annex_r${r}_${sec.dir}`;
      const label = `${EXTRA_ANNEX_NAMES[nameIdx]}(${r}环)`;
      zones.push({
        id: zoneId,
        name: label,
        ring: r,
        centerX: sec.cx,
        centerZ: sec.cz,
        halfW: 12,
        halfD: 8,
        theme: 'annex',
        color: '#475569',
      });
      const wallZ = sec.cz < 0 ? sec.cz - 4.5 : sec.cz + 4.5;
      addBuildingBlock(
        obstacles,
        `annex-bldg-${r}-${s}`,
        sec.cx,
        wallZ,
        9.5,
        3.6,
        8.5,
        zoneId,
        label,
      );
      sealAnchors.push({
        id: `seal-r${r}-${s}`,
        zoneId,
        label: `${EXTRA_ANNEX_NAMES[nameIdx]}符桩`,
        x: sec.cx,
        z: sec.cz < 0 ? sec.cz + 2.8 : sec.cz - 2.8,
      });
      if (s % 2 === 0) {
        phoneBooths.push({
          id: `phone-r${r}-${s}`,
          zoneId,
          label: `${EXTRA_ANNEX_NAMES[nameIdx]}电话亭`,
          x: sec.cx + 7.5,
          z: sec.cz < 0 ? sec.cz + 2.4 : sec.cz - 2.4,
        });
      }
      patrolAnchors.push({
        id: `patrol-r${r}-${s}`,
        zoneId,
        label,
        x: sec.cx,
        z: sec.cz,
      });
    }
  }

  addPerimeterWalls(obstacles, mapHalfSize, ringCount);

  // 生成充足的无碰撞出生点（活人围绕 4 号楼院落与主干道，鬼偏外环暗角）
  const humanSpawns: DistrictSpawnPoint[] = [];
  const spawnCount = Math.max(16, safePlayers + 4);
  for (let i = 0; i < spawnCount; i++) {
    const angle = (i / spawnCount) * Math.PI * 2;
    const radius = 5.5 + (i % 3) * 1.9;
    const rawX = Math.cos(angle) * radius;
    const rawZ = Math.sin(angle) * radius + 1.5;
    const res = resolveCircleObstacles(rawX, rawZ, 0.55, obstacles, mapHalfSize);
    humanSpawns.push({
      x: res.x,
      z: res.z,
      yaw: Math.atan2(-res.x, -res.z),
      zoneId: 'courtyard_b4',
    });
  }

  const ghostSpawns: DistrictSpawnPoint[] = [];
  const ghostSpawnRing = Math.min(mapHalfSize - 10, 28 + (ringCount - 1) * 12);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.35;
    const rawX = Math.cos(angle) * ghostSpawnRing;
    const rawZ = Math.sin(angle) * ghostSpawnRing;
    const res = resolveCircleObstacles(rawX, rawZ, 0.65, obstacles, mapHalfSize);
    ghostSpawns.push({
      x: res.x,
      z: res.z,
      yaw: Math.atan2(-res.x, -res.z),
      zoneId: findZoneIdAt(res.x, res.z, zones),
    });
  }

  return {
    playerCount: safePlayers,
    ringCount,
    mapSize,
    mapHalfSize,
    zones,
    roads,
    obstacles,
    sealAnchors,
    phoneBooths,
    streetLampAnchors,
    humanSpawns,
    ghostSpawns,
    patrolAnchors,
    busStop: {
      x: 23,
      z: 24.5,
      zoneId: 'bus_stop_0555',
      label: '05:55末班公交站',
    },
  };
}

export function findZoneIdAt(
  x: number,
  z: number,
  zones: readonly DistrictZone[],
): string {
  let bestId = 'courtyard_b4';
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < zones.length; i++) {
    const zn = zones[i];
    if (
      Math.abs(x - zn.centerX) <= zn.halfW &&
      Math.abs(z - zn.centerZ) <= zn.halfD
    ) {
      return zn.id;
    }
    const dx = x - zn.centerX;
    const dz = z - zn.centerZ;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestId = zn.id;
    }
  }
  return bestId;
}

/**
 * 圆形实体对矩形 AABB 障碍集合的最小推出碰撞解算。
 */
export function resolveCircleObstacles(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly DistrictRect[],
  mapHalfSize?: number,
): { x: number; z: number; collided: boolean } {
  let cx = x;
  let cz = z;
  let collided = false;

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (!ob.blocksMovement) continue;
      const hw = ob.width * 0.5;
      const hd = ob.depth * 0.5;
      const closestX = Math.max(ob.x - hw, Math.min(cx, ob.x + hw));
      const closestZ = Math.max(ob.z - hd, Math.min(cz, ob.z + hd));
      const dx = cx - closestX;
      const dz = cz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        collided = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          // 圆心已在矩形内部：按最短轴推出
          const left = cx - (ob.x - hw);
          const right = ob.x + hw - cx;
          const top = cz - (ob.z - hd);
          const bottom = ob.z + hd - cz;
          const minPen = Math.min(left, right, top, bottom);
          if (minPen === left) cx = ob.x - hw - radius;
          else if (minPen === right) cx = ob.x + hw + radius;
          else if (minPen === top) cz = ob.z - hd - radius;
          else cz = ob.z + hd + radius;
        }
      }
    }
  }

  if (typeof mapHalfSize === 'number' && mapHalfSize > radius) {
    const limit = mapHalfSize - radius;
    if (cx < -limit) {
      cx = -limit;
      collided = true;
    } else if (cx > limit) {
      cx = limit;
      collided = true;
    }
    if (cz < -limit) {
      cz = -limit;
      collided = true;
    } else if (cz > limit) {
      cz = limit;
      collided = true;
    }
  }

  return { x: cx, z: cz, collided };
}

/**
 * 线段对单个轴对齐矩形 AABB 的 Liang-Barsky / slab 相交检测。
 * 返回相交参数 tMin ∈ [0, 1]，未相交返回 null。
 */
function intersectSegmentRect(
  x1: number,
  z1: number,
  dx: number,
  dz: number,
  rect: DistrictRect,
): number | null {
  const minX = rect.x - rect.width * 0.5;
  const maxX = rect.x + rect.width * 0.5;
  const minZ = rect.z - rect.depth * 0.5;
  const maxZ = rect.z + rect.depth * 0.5;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < minX || x1 > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - x1) * inv;
    let t2 = (maxX - x1) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (z1 < minZ || z1 > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - z1) * inv;
    let t2 = (maxZ - z1) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

/**
 * 判断两点连线是否被阻挡视线的墙体/建筑/迷墙遮挡。
 * 复用给：2D 射线扇形视野、空间语音隔墙低通衰减、AI 视线判定。
 */
export function isSegmentBlockedByWalls(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  obstacles: readonly DistrictRect[],
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  if (dx * dx + dz * dz < 1e-6) return false;
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob.blocksSight) continue;
    const hit = intersectSegmentRect(x1, z1, dx, dz, ob);
    if (hit !== null && hit > 0.01 && hit < 0.99) {
      return true;
    }
  }
  return false;
}

/**
 * 射线投射返回最近挡光障碍距离（供 Darkwood 风格 2D 射线视野锥使用）。
 */
export function raycastObstacles(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  obstacles: readonly DistrictRect[],
): number {
  const ex = dx * maxDist;
  const ez = dz * maxDist;
  let bestT = 1;
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    if (!ob.blocksSight) continue;
    const hit = intersectSegmentRect(ox, oz, ex, ez, ob);
    if (hit !== null && hit < bestT) {
      bestT = hit;
    }
  }
  return bestT * maxDist;
}
