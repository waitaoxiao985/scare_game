/**
 * @module floorBlueprints
 * Declarative 11x11 grid blueprints for all 7 floors (1F-7F) of 幸福里 4 号楼.
 * Pure data module (zero Three.js / React deps); compiled into geometry and
 * navigation data by `src/utils/buildingLayouts.ts`.
 */
import type { ResidentDoorAnchor } from '../data/storyClues';
import type {
  CardinalDir,
  CompiledSignSpec,
  CompiledWallSpec,
  RoomArchetype,
  SlabMaterialKind,
} from './buildingLayouts';


export interface RoomBlueprint {
  code: string;
  name: string;
  archetype: RoomArchetype;
  floorMaterial: SlabMaterialKind;
  wallTheme: CompiledWallSpec['wallTheme'];
}

export interface DoorBlueprint {
  id: string;
  /** Corridor/outside cell */
  from: [number, number];
  /** Target room/inside cell */
  to: [number, number];
  roomKey: string;
  label: string;
  plaqueCode: string;
  isIron?: boolean;
  lockedByKeyId?: string;
  requiredKeyLabel?: string;
  isDoor404?: boolean;
}

export interface WallMountedBlueprint {
  id: string;
  label: string;
  col: number;
  row: number;
  wall: CardinalDir;
  roomKey?: string;
  readingText?: string;
}

/**
 * A breaker that participates in an ordered chain (4F v5.0: 先副后主).
 * Pulling a breaker whose `requiresBreakerId` has not been pulled yet cuts the whole floor's power
 * (handled by the existing 断电 rules — no new death).
 */
export interface BreakerBlueprint extends WallMountedBlueprint {
  role: 'sub' | 'main';
  /** Id of the breaker that must already be pulled before this one may be pulled. */
  requiresBreakerId?: string;
}

export interface KeyBlueprint {
  id: string;
  label: string;
  description: string;
  col: number;
  row: number;
  offsetX?: number;
  offsetZ?: number;
  roomKey: string;
}

export interface WardrobeBlueprint {
  id: string;
  label: string;
  col: number;
  row: number;
  backWall: CardinalDir;
  roomKey: string;
}

export interface SignBlueprint {
  id: string;
  kind: CompiledSignSpec['kind'];
  text: string;
  subtext?: string;
  col: number;
  row: number;
  wall: CardinalDir;
}

export interface FloorBlueprint {
  floorNumber: number;
  topologyTitle: string;
  topologySubtitle: string;
  openSky?: boolean;
  /** Variable-size grid rows (11x11 default; 13x13 on 2F): '#' solid, '.' corridor, 'S' spawn, 'X' stairwell, 'V' courtyard void, 'A'..'Z' rooms */
  grid: readonly string[];
  spawnYaw: number;
  stairRotY: number;
  /** Which side of the 'X' cell opens into the real stairwell annex bay. */
  stairAnnex: CardinalDir;
  /** Camera yaw once the player has stepped out of the stair door into the corridor. */
  stairExitYaw: number;
  /** Cuts a real unit entrance doorway into the foyer spawn cell's south wall (1F only). */
  entranceDoor?: boolean;
  rooms: Record<string, RoomBlueprint>;
  doors: readonly DoorBlueprint[];
  keys: readonly KeyBlueprint[];
  breaker: WallMountedBlueprint | null;
  /**
   * Optional ordered breaker chain (4F v5.0: 副闸 → 主闸). When present it is the full chain and
   * `breaker` mirrors the LAST entry (the main breaker that unlocks the stairwell) so every
   * single-breaker call site keeps working unchanged.
   */
  breakers?: readonly BreakerBlueprint[];
  /** Max auto-generated ghost peek anchors (default 10; 4F raises it so both rings get anchors). */
  ghostAnchorLimit?: number;
  meters: readonly WallMountedBlueprint[];
  wardrobes: readonly WardrobeBlueprint[];
  batteries: readonly { id: string; label: string; col: number; row: number; dx?: number; dz?: number }[];
  storyNoteCell: { col: number; row: number; roomLabel: string } | null;
  residentDoors: readonly {
    unitSuffix: ResidentDoorAnchor['unitSuffix'];
    col: number;
    row: number;
    wall?: CardinalDir;
  }[];
  signs: readonly SignBlueprint[];
  corridorNames: (col: number, row: number) => string;
}

// ---------- 7 DISTINCT FLOOR BLUEPRINTS (1F–7F) ----------
// Grid is 11 cols (0..10) x 11 rows (0..10), 3.2m per cell (~35.2m x 35.2m)

export const FLOOR_BLUEPRINTS: readonly FloorBlueprint[] = [
  // ================= 1F: 1990年代国企家属院一字筒子楼 (5 功能空间 / 6 房间单元含 101 两进套间) =================
  {
    floorNumber: 1,
    topologyTitle: '一字筒子主长廊',
    topologySubtitle: '南大门门厅与老周传达室、28.8m 筒子主廊、101 两进堂屋、南北通门水房与后院单车穿廊',
    spawnYaw: 0,
    stairRotY: Math.PI / 2,
    stairAnnex: 'E',
    stairExitYaw: 0,
    entranceDoor: true,
    grid: [
      '###########',
      '###########',
      '#.........#',
      '#.FFDDEE#.#',
      '#.BBDDEE#X#',
      '#.........#',
      '#CCAA.#####',
      '#CCAAS#####',
      '###########',
      '###########',
      '###########',
    ],
    rooms: {
      A: {
        code: '传达室',
        name: '老周传达室',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '101 堂屋',
        name: '101 中式堂屋（外厅）',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      F: {
        code: '101 里屋',
        name: '101 里屋卧室',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '102',
        name: '102 搬迁杂物间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      D: {
        code: '公共水房',
        name: '一层公共水房',
        archetype: 'bathroom',
        floorMaterial: 'room_tile',
        wallTheme: 'concrete',
      },
      E: {
        code: '工具房',
        name: '物业工具房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-1f-duty',
        from: [5, 6],
        to: [4, 6],
        roomKey: 'A',
        label: '老周传达室门',
        plaqueCode: '传达室',
      },
      {
        id: 'door-1f-101',
        from: [3, 5],
        to: [3, 4],
        roomKey: 'B',
        label: '101 中式堂屋木门',
        plaqueCode: '101 室',
      },
      {
        id: 'door-1f-101-inner',
        from: [2, 4],
        to: [2, 3],
        roomKey: 'F',
        label: '101 里屋卧室门',
        plaqueCode: '里屋',
      },
      {
        id: 'door-1f-102',
        from: [2, 5],
        to: [2, 6],
        roomKey: 'C',
        label: '102 杂物间木门',
        plaqueCode: '102 室',
      },
      {
        id: 'door-1f-wash-s',
        from: [4, 5],
        to: [4, 4],
        roomKey: 'D',
        label: '一层公共水房南门',
        plaqueCode: '公共水房',
      },
      {
        id: 'door-1f-wash-n',
        from: [5, 2],
        to: [5, 3],
        roomKey: 'D',
        label: '公共水房后门',
        plaqueCode: '水房后门',
      },
      {
        id: 'door-1f-tool',
        from: [6, 5],
        to: [6, 4],
        roomKey: 'E',
        label: '物业工具房铁门',
        plaqueCode: '工具房',
        isIron: true,
        lockedByKeyId: 'key-1f-tool',
        requiredKeyLabel: '物业工具房黄铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-1f-tool',
        label: '物业工具房黄铜钥匙',
        description: '挂在 102 搬迁杂物间墙角旧货架旁，缠着「工具房」红胶布',
        col: 1,
        row: 7,
        roomKey: 'C',
      },
    ],
    breaker: null,
    meters: [
      {
        id: 'meter-1f-foyer',
        label: '1F 门厅主电表箱',
        col: 5,
        row: 6,
        wall: 'E',
        readingText: '0101.2 kWh · 铝盘缓慢正转',
      },
      {
        id: 'meter-1f-102',
        label: '101 里屋室内分表',
        col: 2,
        row: 3,
        wall: 'W',
        roomKey: 'F',
        readingText: '0102.6 kWh · 室内分表平稳运转',
      },
      {
        id: 'meter-1f-west',
        label: '西连廊拐角分表箱',
        col: 1,
        row: 4,
        wall: 'W',
        readingText: '0104.0 kWh · 墙角返潮微鸣',
      },
      {
        id: 'meter-1f-tool',
        label: '物业工具房总分表',
        col: 7,
        row: 3,
        wall: 'E',
        roomKey: 'E',
        readingText: '0108.4 kWh · 工具房总闸回路正常',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-1f-duty', label: '传达室旧木衣柜', col: 3, row: 7, backWall: 'S', roomKey: 'A' },
      { id: 'wardrobe-1f-102', label: '101 里屋双门大衣柜', col: 3, row: 3, backWall: 'N', roomKey: 'F' },
      { id: 'wardrobe-1f-101', label: '102 铁皮储物柜', col: 2, row: 7, backWall: 'S', roomKey: 'C' },
      { id: 'wardrobe-1f-corridor', label: '后院穿廊储物铁柜', col: 7, row: 2, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-1f-1', label: '门厅信报箱下电池', col: 5, row: 7, dx: -0.55, dz: -0.4 },
      { id: 'bat-1f-2', label: '传达室旧桌旁电池', col: 4, row: 7, dx: -0.25, dz: -0.35 },
      { id: 'bat-1f-3', label: '西连廊墙角电池', col: 1, row: 3, dx: 0.25, dz: 0.2 },
      { id: 'bat-1f-4', label: '101 里屋床尾电池', col: 2, row: 3, dx: 0.55, dz: 0.55 },
      { id: 'bat-1f-5', label: '公共水房墙角电池', col: 4, row: 3, dx: -0.35, dz: -0.35 },
      { id: 'bat-1f-6', label: '工具房货架电池', col: 6, row: 3, dx: -0.35, dz: 0.35 },
    ],
    storyNoteCell: { col: 3, row: 6, roomLabel: '老周传达室' },
    residentDoors: [
      { unitSuffix: '03', col: 6, row: 5, wall: 'S' },
      { unitSuffix: '04', col: 7, row: 5, wall: 'S' },
      { unitSuffix: '05', col: 8, row: 5, wall: 'S' },
      { unitSuffix: '06', col: 8, row: 5, wall: 'N' },
    ],
    signs: [
      { id: 'sign-1f-entry', kind: 'floor_stencil', text: '1F 幸福里四号楼', subtext: '南门厅 · 查验本层四处电表', col: 5, row: 7, wall: 'W' },
      { id: 'sign-1f-mid', kind: 'directional', text: '← 101 堂屋 · 102 · 西连廊', subtext: '水房 · 工具房 · 楼梯间 →', col: 5, row: 5, wall: 'N' },
      { id: 'sign-1f-rear', kind: 'directional', text: '← 西连廊 · 后院单车穿廊', subtext: '水房后门 · 东端楼梯 →', col: 4, row: 2, wall: 'N' },
      { id: 'sign-1f-exit', kind: 'exit_lightbox', text: '安全出口 · 2F 楼梯', subtext: 'EXIT', col: 9, row: 5, wall: 'E' },
    ],
    corridorNames: (c, r) => {
      if (r >= 6 && c === 5) return '1F 单元门厅';
      if (r <= 2) return '1F 北侧后院单车穿廊';
      if (c <= 1) return '1F 西连廊';
      if (c >= 9) return r <= 4 ? '1F 东端楼梯间' : '1F 东段主廊';
      return '1F 筒子主长廊';
    },
  },

  // ================= 2F: 13x13 错落多环筒子楼 (8 间可进入实景房 · 201 两进套间 / 203 豆腐坊 / 202 双门裁缝间 / 204 书房 / 205 双门澡堂 / 配电间) =================
  {
    floorNumber: 2,
    topologyTitle: '错落多环老筒子楼',
    topologySubtitle: '13x13 八房多环穿堂，寻 201 配电钥匙与 202 后厨钥匙，彻查 203 偷电大灶并拉闸',
    spawnYaw: 0,
    stairRotY: Math.PI,
    stairAnnex: 'E',
    stairExitYaw: Math.PI / 2,
    grid: [
      '#############',
      '#......#....#',
      '#.CCDD...HH.#',
      '#.CCDD#.#HH.#',
      '#.#.........#',
      '#....EE#.FF.#',
      '#.BB.EE..FF.#',
      '#.BB#...#...#',
      '#.AA..#.GGG.#',
      '#.AA.#..GGG.#',
      '#......#....#',
      '#####.S..#.X#',
      '#############',
    ],
    rooms: {
      A: {
        code: '201 客厅',
        name: '201 潮湿客厅',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '201 里屋',
        name: '201 里屋卧室',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '203 前堂',
        name: '203 豆腐坊前堂',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'plaster',
      },
      D: {
        code: '203 厨房',
        name: '203 偷电大灶厨房',
        archetype: 'kitchen',
        floorMaterial: 'room_tile',
        wallTheme: 'tile',
      },
      E: {
        code: '202 裁缝间',
        name: '202 裁缝杂物间',
        archetype: 'storage',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      F: {
        code: '204 书房',
        name: '204 漏水旧书房',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      G: {
        code: '205 澡堂',
        name: '205 废弃公共澡堂',
        archetype: 'bathroom',
        floorMaterial: 'room_tile',
        wallTheme: 'tile',
      },
      H: {
        code: '配电间',
        name: '二楼配电间',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-2f-201',
        from: [2, 10],
        to: [2, 9],
        roomKey: 'A',
        label: '201 潮湿客厅木门',
        plaqueCode: '201 室',
      },
      {
        id: 'door-2f-201-inner',
        from: [3, 8],
        to: [3, 7],
        roomKey: 'B',
        label: '201 里屋隔断木门',
        plaqueCode: '201 里屋',
      },
      {
        id: 'door-2f-203-front',
        from: [1, 2],
        to: [2, 2],
        roomKey: 'C',
        label: '203 豆腐坊前门',
        plaqueCode: '203 豆腐坊',
      },
      {
        id: 'door-2f-203',
        from: [3, 2],
        to: [4, 2],
        roomKey: 'D',
        label: '203 偷电后厨锁门',
        plaqueCode: '203 厨房',
        lockedByKeyId: 'key-2f-203',
        requiredKeyLabel: '203 豆腐坊后厨钥匙',
      },
      {
        id: 'door-2f-202-w',
        from: [4, 5],
        to: [5, 5],
        roomKey: 'E',
        label: '202 裁缝间西木门',
        plaqueCode: '202 裁缝间',
      },
      {
        id: 'door-2f-202-e',
        from: [7, 6],
        to: [6, 6],
        roomKey: 'E',
        label: '202 裁缝间东木门',
        plaqueCode: '202 杂物间',
      },
      {
        id: 'door-2f-204',
        from: [8, 6],
        to: [9, 6],
        roomKey: 'F',
        label: '204 旧书房木门',
        plaqueCode: '204 书房',
      },
      {
        id: 'door-2f-205-w',
        from: [7, 8],
        to: [8, 8],
        roomKey: 'G',
        label: '205 公共澡堂西门',
        plaqueCode: '205 澡堂',
      },
      {
        id: 'door-2f-205-e',
        from: [11, 9],
        to: [10, 9],
        roomKey: 'G',
        label: '205 公共澡堂东门',
        plaqueCode: '205 后门',
      },
      {
        id: 'door-2f-elec',
        from: [11, 2],
        to: [10, 2],
        roomKey: 'H',
        label: '二楼配电间铁门',
        plaqueCode: '2F 配电间',
        isIron: true,
        lockedByKeyId: 'key-2f-elec',
        requiredKeyLabel: '二楼配电间铁钥匙',
      },
    ],
    keys: [
      {
        id: 'key-2f-elec',
        label: '二楼配电间铁钥匙',
        description: '藏在 201 潮湿起居室老电视柜旁',
        col: 3,
        row: 9,
        offsetX: 0.35,
        offsetZ: 0.25,
        roomKey: 'A',
      },
      {
        id: 'key-2f-203',
        label: '203 豆腐坊后厨钥匙',
        description: '藏在 202 裁缝杂物间缝纫机旁',
        col: 6,
        row: 5,
        offsetX: 0.25,
        offsetZ: -0.25,
        roomKey: 'E',
      },
    ],
    breaker: {
      id: 'breaker-2f',
      label: '2F 配电间总闸刀',
      col: 9,
      row: 2,
      wall: 'W',
      roomKey: 'H',
    },
    meters: [
      {
        id: 'meter-2f-203',
        label: '203 厨房私改电表箱',
        col: 5,
        row: 3,
        wall: 'E',
        roomKey: 'D',
        readingText: '0404.4 kWh · 铝盘高频嘶鸣冒火花',
      },
      {
        id: 'meter-2f-elec',
        label: '二楼配电间总分表',
        col: 9,
        row: 3,
        wall: 'S',
        roomKey: 'H',
        readingText: '0208.1 kWh · 二楼支路主计量表',
      },
      {
        id: 'meter-2f-north',
        label: '北外环廊水电表箱',
        col: 4,
        row: 1,
        wall: 'N',
        readingText: '0204.5 kWh · 潮湿外壳渗绿锈',
      },
      {
        id: 'meter-2f-205',
        label: '205 澡堂墙内分表',
        col: 9,
        row: 8,
        wall: 'N',
        roomKey: 'G',
        readingText: '0205.0 kWh · 水汽凝结滴滴答答',
      },
      {
        id: 'meter-2f-204',
        label: '204 书房漏水分表',
        col: 10,
        row: 6,
        wall: 'E',
        roomKey: 'F',
        readingText: '0204.2 kWh · 墙皮鼓包渗着黄水',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-2f-201b', label: '201 里屋旧大衣柜', col: 2, row: 6, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-2f-203', label: '203 厨房高立橱柜', col: 4, row: 3, backWall: 'S', roomKey: 'D' },
      { id: 'wardrobe-2f-204', label: '204 书房立式书橱', col: 10, row: 5, backWall: 'N', roomKey: 'F' },
      { id: 'wardrobe-2f-205', label: '205 澡堂更衣铁柜', col: 8, row: 9, backWall: 'S', roomKey: 'G' },
      { id: 'wardrobe-2f-corridor', label: '2F 中廊储物铁柜', col: 7, row: 4, backWall: 'S', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-2f-1', label: '西南环廊拐角电池', col: 1, row: 10 },
      { id: 'bat-2f-2', label: '201 里屋床角电池', col: 2, row: 7 },
      { id: 'bat-2f-3', label: '西廊折角电池', col: 1, row: 5 },
      { id: 'bat-2f-4', label: '203 豆腐坊磨盘旁电池', col: 2, row: 3 },
      { id: 'bat-2f-5', label: '北外环廊暗角电池', col: 6, row: 1 },
      { id: 'bat-2f-6', label: '东廊配电间外电池', col: 11, row: 4 },
      { id: 'bat-2f-7', label: '204 旧书房桌脚电池', col: 9, row: 5 },
      { id: 'bat-2f-8', label: '205 公共澡堂长凳电池', col: 9, row: 9 },
    ],
    storyNoteCell: { col: 5, row: 2, roomLabel: '203 偷电改线厨房' },
    residentDoors: [
      { unitSuffix: '01', col: 1, row: 8, wall: 'W' },
      { unitSuffix: '02', col: 1, row: 4, wall: 'W' },
      { unitSuffix: '04', col: 9, row: 1, wall: 'N' },
      { unitSuffix: '06', col: 11, row: 6, wall: 'E' },
      { unitSuffix: '07', col: 5, row: 10, wall: 'N' },
    ],
    signs: [
      { id: 'sign-2f-entry', kind: 'floor_stencil', text: '2F 潮湿抄表层', subtext: '寻201配电钥匙与202后厨钥匙', col: 6, row: 11, wall: 'S' },
      { id: 'sign-2f-hub', kind: 'directional', text: '← 201 客厅 · 202 裁缝间 ↑', subtext: '205 公共澡堂 →', col: 6, row: 9, wall: 'N' },
      { id: 'sign-2f-west', kind: 'directional', text: '↑ 203 豆腐坊 · 北外环廊', subtext: '← 201 套间 · 202 →', col: 1, row: 6, wall: 'W' },
      { id: 'sign-2f-north', kind: 'directional', text: '← 203 豆腐坊', subtext: '二楼配电间 →', col: 6, row: 1, wall: 'E' },
      { id: 'sign-2f-center', kind: 'floor_stencil', text: '2F 中央穿堂', subtext: '202 双门通道 · 204 书房 →', col: 7, row: 6, wall: 'N' },
      { id: 'sign-2f-east', kind: 'directional', text: '↑ 二楼配电间', subtext: '205 澡堂 · 3F 楼梯 ↓', col: 11, row: 4, wall: 'E' },
      { id: 'sign-2f-exit', kind: 'exit_lightbox', text: '安全出口 · 3F 楼梯', subtext: '需配电间拉闸通电', col: 10, row: 11, wall: 'S' },
    ],
    corridorNames: (c, r) => {
      if (r === 1) return '2F 北外环廊';
      if (r >= 10) return c >= 10 ? '2F 东南楼梯间' : '2F 南主穿堂';
      if (c === 1) return '2F 西外环廊';
      if (c === 11) return '2F 东外环廊';
      if (r === 4) return '2F 北中穿堂';
      return '2F 中央折角廊';
    },
  },

  // ================= 3F: 四合天井围廊·中空漏雨黑井 (4 rooms) =================
  {
    floorNumber: 3,
    topologyTitle: '四合天井围廊',
    topologySubtitle: '中空漏雨黑天井四周回廊，全层断电需寻钥匙进总配电房拉闸',
    spawnYaw: 0,
    stairRotY: -Math.PI / 2,
    stairAnnex: 'N',
    stairExitYaw: -Math.PI / 2,
    grid: [
      '###########',
      '#BB.....CC#',
      '#BB.....CC#',
      '###.....###',
      '##..VVV..##',
      '#X..VVV..##',
      '##..VVV..##',
      '###.....###',
      '#AA.....DD#',
      '#AA..S..DD#',
      '###########',
    ],
    rooms: {
      A: {
        code: '301',
        name: '301 暗室卧室',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '303',
        name: '303 断电户套间',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '总配电',
        name: '三楼总配电房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      D: {
        code: '储煤间',
        name: '三楼储煤间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-3f-301',
        from: [3, 8],
        to: [2, 8],
        roomKey: 'A',
        label: '301 暗室卧室门',
        plaqueCode: '301 卧室',
      },
      {
        id: 'door-3f-303',
        from: [3, 2],
        to: [2, 2],
        roomKey: 'B',
        label: '303 断电户套间门',
        plaqueCode: '303 室',
      },
      {
        id: 'door-3f-elec',
        from: [7, 2],
        to: [8, 2],
        roomKey: 'C',
        label: '三楼总配电房铁门',
        plaqueCode: '3F 总配电房',
        isIron: true,
        lockedByKeyId: 'key-3f-elec',
        requiredKeyLabel: '三楼总配电房铜钥匙',
      },
      {
        id: 'door-3f-coal',
        from: [7, 8],
        to: [8, 8],
        roomKey: 'D',
        label: '储煤间木门',
        plaqueCode: '储煤间',
      },
    ],
    keys: [
      {
        id: 'key-3f-elec',
        label: '三楼总配电房铜钥匙',
        description: '压在 301 卧室床头柜旧台历下面',
        col: 1,
        row: 9,
        roomKey: 'A',
      },
    ],
    breaker: {
      id: 'breaker-3f',
      label: '3F 总配电房高压闸刀',
      col: 9,
      row: 1,
      wall: 'N',
      roomKey: 'C',
    },
    meters: [
      {
        id: 'meter-3f-elec',
        label: '总配电房断电主表',
        col: 9,
        row: 2,
        wall: 'E',
        roomKey: 'C',
        readingText: '0000.0 kWh · 唯独 303 红灯亮着',
      },
      {
        id: 'meter-3f-303',
        label: '303 套间室内暗表',
        col: 1,
        row: 1,
        wall: 'W',
        roomKey: 'B',
        readingText: '0303.9 kWh · 表罩内侧积满焦灰',
      },
      {
        id: 'meter-3f-east',
        label: '天井东回廊分表',
        col: 8,
        row: 5,
        wall: 'E',
        readingText: '0305.4 kWh · 断电静止无声',
      },
      {
        id: 'meter-3f-coal',
        label: '储煤间墙角旧电表',
        col: 9,
        row: 9,
        wall: 'S',
        roomKey: 'D',
        readingText: '0307.1 kWh · 煤灰蒙盖表盘',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-3f-301', label: '301 卧室老衣柜', col: 1, row: 8, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-3f-303', label: '303 客厅立柜', col: 2, row: 1, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-3f-coal', label: '储煤间铁皮柜', col: 9, row: 8, backWall: 'N', roomKey: 'D' },
      { id: 'wardrobe-3f-corridor', label: '3F 西廊储物铁柜', col: 2, row: 6, backWall: 'W', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-3f-1', label: '天井南回廊电池', col: 4, row: 8 },
      { id: 'bat-3f-2', label: '301 卧室桌角电池', col: 2, row: 9 },
      { id: 'bat-3f-3', label: '天井西栏杆旁电池', col: 2, row: 4 },
      { id: 'bat-3f-4', label: '天井北回廊电池', col: 5, row: 1 },
      { id: 'bat-3f-5', label: '天井东栏杆旁电池', col: 8, row: 6 },
      { id: 'bat-3f-6', label: '储煤间煤堆旁电池', col: 8, row: 9 },
    ],
    storyNoteCell: { col: 1, row: 2, roomLabel: '303 断电户套间' },
    residentDoors: [
      { unitSuffix: '01', col: 3, row: 8 },
      { unitSuffix: '03', col: 3, row: 2 },
    ],
    signs: [
      { id: 'sign-3f-entry', kind: 'floor_stencil', text: '3F 断电层 · 中空天井', subtext: '全层拉闸 · 301寻钥匙进总配电房', col: 5, row: 9, wall: 'S' },
      { id: 'sign-3f-n', kind: 'directional', text: '← 303 断电套间', subtext: '三楼总配电房 →', col: 5, row: 1, wall: 'N' },
      { id: 'sign-3f-e', kind: 'directional', text: '↑ 总配电房', subtext: '储煤间 ↓', col: 8, row: 4, wall: 'E' },
      { id: 'sign-3f-exit', kind: 'exit_lightbox', text: '安全出口 · 4F 楼梯', subtext: '拉闸后开启', col: 1, row: 5, wall: 'W' },
    ],
    corridorNames: (c, r) => {
      if (r <= 3) return '3F 天井北围廊';
      if (r >= 7) return '3F 天井南围廊';
      if (c <= 3) return c === 1 ? '3F 西翼楼梯间' : '3F 天井西围廊';
      return '3F 天井东围廊';
    },
  },

  // ================= 4F: 13×13 双环套 S 形迷宫 (7 rooms / 6 电表 / 双钥匙链 / 先副后主双闸) =================
  {
    floorNumber: 4,
    topologyTitle: '双环套 S 形迷宫',
    topologySubtitle: '13×13 七房双环迷宫，双钥匙链 + 先副后主双闸',
    // 规格给的是 spawnYaw: 0（面北）—— 但出生格 (8,11) 正北的 (8,10) 是实墙，开局面壁 1.6m。
    // 改成面西（朝南廊与 401/402 方向），网格一字不动。
    spawnYaw: Math.PI / 2,
    stairRotY: Math.PI,
    stairAnnex: 'W',
    stairExitYaw: -Math.PI / 2,
    // 17 = 本层全部拐角锚点：北环 row1/row3/row5 + 南环 row8 + 中廊交叉口 (3,9)/(5,11)，
    // 女鬼南北两条环线都能现身，不会只押一条线
    ghostAnchorLimit: 17,
    grid: [
      '#############',
      '#X..#EE...FF#',
      '###.#EE.#.FF#',
      '#...........#',
      '#.#.#.###.###',
      '#.........###',
      '#.#.#.###.GG#',
      '#CC.#.###.GG#',
      '#CC.......###',
      '#...#.###.###',
      '#AABB.###.DD#',
      '#AABB...S.DD#',
      '#############',
    ],
    rooms: {
      A: {
        code: '401外厅',
        name: '401 烧纸客厅',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '401里屋',
        name: '401 烧纸里屋',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '402',
        name: '402 堆煤储物间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      D: {
        code: '403',
        name: '403 断电套间',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      E: {
        code: '弱电井',
        name: '弱电井机房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      F: {
        code: '观察室',
        name: '404 门前观察室',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      G: {
        code: '405',
        name: '405 纸扎间',
        archetype: 'storage',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
    },
    doors: [
      {
        id: 'door-4f-401-out',
        from: [1, 9],
        to: [1, 10],
        roomKey: 'A',
        label: '401 烧纸客厅门',
        plaqueCode: '401 室',
      },
      {
        id: 'door-4f-401-inner',
        from: [3, 9],
        to: [3, 10],
        roomKey: 'B',
        label: '401 里屋锁门',
        plaqueCode: '401 里屋',
        lockedByKeyId: 'key-4f-inner',
        requiredKeyLabel: '401 里屋钥匙',
      },
      {
        id: 'door-4f-402',
        from: [3, 8],
        to: [2, 8],
        roomKey: 'C',
        label: '402 储物间木门',
        plaqueCode: '402 储物间',
      },
      {
        id: 'door-4f-403',
        from: [9, 10],
        to: [10, 10],
        roomKey: 'D',
        label: '403 断电套间门',
        plaqueCode: '403 室',
      },
      {
        id: 'door-4f-weak',
        from: [5, 3],
        to: [5, 2],
        roomKey: 'E',
        label: '弱电井机房铁门',
        plaqueCode: '弱电机房',
        isIron: true,
        lockedByKeyId: 'key-4f-weak',
        requiredKeyLabel: '弱电井机房钥匙',
      },
      {
        id: 'door-4f-obs',
        from: [10, 3],
        to: [10, 2],
        roomKey: 'F',
        label: '404 观察室木门',
        plaqueCode: '观察室',
      },
      {
        id: 'door-4f-paper',
        from: [9, 6],
        to: [10, 6],
        roomKey: 'G',
        label: '405 纸扎间木门',
        plaqueCode: '405 纸扎间',
      },
    ],
    keys: [
      {
        id: 'key-4f-weak',
        label: '弱电井机房钥匙',
        description: '塞在 402 堆煤储物间蜂窝煤箱缝隙里',
        col: 2,
        row: 7,
        roomKey: 'C',
      },
      {
        id: 'key-4f-inner',
        label: '401 里屋钥匙',
        description: '405 纸扎间纸人手里攥着',
        col: 10,
        row: 6,
        roomKey: 'G',
      },
    ],
    // 先副后主：403 副闸 → 弱电机房主闸。`breaker` 镜像链条最后一环（主闸），供单闸调用点继续使用。
    breaker: {
      id: 'breaker-4f-main',
      label: '4F 弱电机房主闸',
      col: 5,
      row: 1,
      wall: 'N',
      roomKey: 'E',
    },
    breakers: [
      {
        id: 'breaker-4f-sub',
        label: '4F 403 副闸',
        col: 11,
        row: 11,
        wall: 'S',
        roomKey: 'D',
        role: 'sub',
      },
      {
        id: 'breaker-4f-main',
        label: '4F 弱电机房主闸',
        col: 5,
        row: 1,
        wall: 'N',
        roomKey: 'E',
        role: 'main',
        requiresBreakerId: 'breaker-4f-sub',
      },
    ],
    meters: [
      {
        id: 'meter-4f-401-out',
        label: '401 客厅内墙电表',
        col: 2,
        row: 10,
        wall: 'E',
        roomKey: 'A',
        readingText: '0401.6 kWh · 纸灰落满表盖',
      },
      {
        id: 'meter-4f-401-inner',
        label: '401 里屋暗表',
        col: 4,
        row: 11,
        wall: 'S',
        roomKey: 'B',
        readingText: '0401.9 kWh · 铝盘倒转',
      },
      {
        id: 'meter-4f-402',
        label: '402 储物间电表',
        col: 1,
        row: 8,
        wall: 'W',
        roomKey: 'C',
        readingText: '0402.8 kWh · 潮湿微响',
      },
      {
        // 规格给的是 (10,10) 墙 W —— 那一面正是 403 房门的门洞（门 from [9,10] to [10,10]），
        // 挂上去会浮在门洞正中。改挂同一间 403 的 (10,11) 南墙，其余字段不变。
        id: 'meter-4f-403',
        label: '403 断电套间电表',
        col: 10,
        row: 11,
        wall: 'S',
        roomKey: 'D',
        readingText: '0403.3 kWh · 唯一红灯亮着',
      },
      {
        id: 'meter-4f-obs',
        label: '观察室窗边分表',
        col: 11,
        row: 1,
        wall: 'N',
        roomKey: 'F',
        readingText: '0404.4 kWh · 铝盘失控倒转',
      },
      {
        id: 'meter-4f-weak',
        label: '弱电机房总电表箱',
        col: 6,
        row: 1,
        wall: 'N',
        roomKey: 'E',
        readingText: '0404.4 kWh · 蓝白电弧爆响',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-4f-401-out', label: '401 客厅立式衣柜', col: 1, row: 11, backWall: 'S', roomKey: 'A' },
      { id: 'wardrobe-4f-402', label: '402 储物间大柜', col: 1, row: 7, backWall: 'N', roomKey: 'C' },
      { id: 'wardrobe-4f-403', label: '403 套间立柜', col: 11, row: 10, backWall: 'E', roomKey: 'D' },
      {
        // 规格给的是 (10,2) 背墙 E —— 观察室占 cols 10-11，(10,2) 的东侧是同房间的 (11,2)，没有墙。
        // 改挂同一间观察室的 (11,2) 东墙（外墙），其余字段不变。
        id: 'wardrobe-4f-obs',
        label: '观察室档案铁柜',
        col: 11,
        row: 2,
        backWall: 'E',
        roomKey: 'F',
      },
      { id: 'wardrobe-4f-corridor-mid', label: '4F 中廊储物铁柜', col: 2, row: 5, backWall: 'N', roomKey: '' },
      {
        // 规格给的是 (9,8) 背墙 N —— (9,7) 是走廊格，北侧没有墙。改挂同一格的东墙（(10,8) 是实墙）。
        id: 'wardrobe-4f-corridor-east',
        label: '4F 东廊储物铁柜',
        col: 9,
        row: 8,
        backWall: 'E',
        roomKey: '',
      },
    ],
    batteries: [
      { id: 'bat-4f-1', label: '北廊电池', col: 7, row: 3 },
      { id: 'bat-4f-2', label: '中廊西电池', col: 1, row: 5 },
      { id: 'bat-4f-3', label: '401 里屋电池', col: 3, row: 11, dx: 0.35, dz: -0.2 },
      { id: 'bat-4f-4', label: '中廊电池', col: 5, row: 9 },
      { id: 'bat-4f-5', label: '东廊电池', col: 9, row: 5 },
      { id: 'bat-4f-6', label: '南廊电池', col: 8, row: 8 },
      { id: 'bat-4f-7', label: '出生点电池', col: 6, row: 11 },
      { id: 'bat-4f-8', label: '北廊东电池', col: 11, row: 3 },
    ],
    storyNoteCell: { col: 1, row: 8, roomLabel: '402 堆煤储物间' },
    residentDoors: [
      { unitSuffix: '03', col: 9, row: 10 },
      { unitSuffix: '04', col: 10, row: 3, wall: 'S' },
    ],
    signs: [
      {
        id: 'sign-4f-entry',
        kind: 'floor_stencil',
        text: '4F 双环迷宫层',
        subtext: '13×13 七房 · 双钥匙链 · 先副后主',
        col: 8,
        row: 11,
        wall: 'S',
      },
      {
        // 规格给的是 (5,8) 墙 N —— (5,7) 是走廊格，北侧没有墙。改挂同一排的 (4,8) 北墙（(4,7) 是实墙）。
        id: 'sign-4f-s',
        kind: 'directional',
        text: '← 401 烧纸客厅 · 402 储物间',
        subtext: '北折通道 ↑',
        col: 4,
        row: 8,
        wall: 'N',
      },
      {
        // 规格给的是 (5,3) 墙 S —— (5,4) 是走廊格，南侧没有墙。改挂同一排的 (4,3) 南墙（(4,4) 是实墙）。
        id: 'sign-4f-n',
        kind: 'directional',
        text: '← 5F 楼梯间 · 弱电机房 ↑',
        subtext: '404 观察室 →',
        col: 4,
        row: 3,
        wall: 'S',
      },
      {
        id: 'sign-4f-exit',
        kind: 'exit_lightbox',
        text: '安全出口 · 5F 楼梯',
        subtext: '拉主闸后开启',
        col: 2,
        row: 1,
        wall: 'N',
      },
    ],
    corridorNames: (c, r) => {
      if (r >= 10) return '4F 南折返廊';
      if (r >= 6) return '4F 中段双环廊';
      if (r <= 2 && c <= 3) return '4F 西北楼梯间';
      return '4F 北折返廊';
    },
  },

  // ================= 5F: 中轴灵堂 + 左右对称翼环廊 (4 rooms) =================
  {
    floorNumber: 5,
    topologyTitle: '中轴灵堂双翼环廊',
    topologySubtitle: '白布灵堂居中，东西对称回廊暗藏戏服库与水泵房',
    spawnYaw: 0,
    stairRotY: 0,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#....X....#',
      '#.BB.#.DD.#',
      '#.BB.#.DD.#',
      '#...AAA...#',
      '#.#.AAA.#.#',
      '#.#.AAA.#.#',
      '#.CC...CC.#',
      '#.#.....#.#',
      '#....S....#',
      '###########',
    ],
    rooms: {
      A: {
        code: '灵堂',
        name: '501 设灵堂屋',
        archetype: 'mourning_hall',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '502',
        name: '502 守夜偏房',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '505',
        name: '505 戏服储藏室',
        archetype: 'storage',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      D: {
        code: '水泵房',
        name: '消防水泵房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-5f-hall-s',
        from: [5, 7],
        to: [5, 6],
        roomKey: 'A',
        label: '501 灵堂正门',
        plaqueCode: '501 灵堂',
      },
      {
        id: 'door-5f-502',
        from: [1, 2],
        to: [2, 2],
        roomKey: 'B',
        label: '502 守夜偏房门',
        plaqueCode: '502 偏房',
      },
      {
        id: 'door-5f-505w',
        from: [1, 7],
        to: [2, 7],
        roomKey: 'C',
        label: '505 戏服库西门',
        plaqueCode: '505 戏服库',
      },
      {
        id: 'door-5f-505e',
        from: [9, 7],
        to: [8, 7],
        roomKey: 'C',
        label: '505 戏服库东门',
        plaqueCode: '505 东库',
      },
      {
        id: 'door-5f-pump',
        from: [9, 2],
        to: [8, 2],
        roomKey: 'D',
        label: '消防水泵房铁门',
        plaqueCode: '消防泵房',
        isIron: true,
        lockedByKeyId: 'key-5f-pump',
        requiredKeyLabel: '消防水泵房铁钥匙',
      },
    ],
    keys: [
      {
        id: 'key-5f-pump',
        label: '消防水泵房铁钥匙',
        description: '压在 502 守夜偏房折凳上，沾着白色纸灰',
        col: 3,
        row: 3,
        roomKey: 'B',
      },
    ],
    breaker: {
      id: 'breaker-5f',
      label: '5F 水泵房总配电闸',
      col: 7,
      row: 2,
      wall: 'W',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-5f-hall',
        label: '501 灵堂香案侧电表',
        col: 6,
        row: 4,
        wall: 'N',
        roomKey: 'A',
        readingText: '0404.0 kWh · 铝盘倒转渗满白灰',
      },
      {
        id: 'meter-5f-505',
        label: '505 戏服库内墙分表',
        col: 3,
        row: 7,
        wall: 'S',
        roomKey: 'C',
        readingText: '0505.2 kWh · 隐约传出胡琴弦音',
      },
      {
        id: 'meter-5f-pump',
        label: '消防水泵房高压表',
        col: 7,
        row: 3,
        wall: 'S',
        roomKey: 'D',
        readingText: '0404.4 kWh · 泵房表盘狂转爆弧',
      },
      {
        id: 'meter-5f-west',
        label: '西翼白事长廊分表',
        col: 1,
        row: 5,
        wall: 'W',
        readingText: '0502.4 kWh · 正常慢转',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-5f-502', label: '502 偏房老木衣柜', col: 3, row: 2, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-5f-hall', label: '灵堂角落供品大柜', col: 4, row: 4, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-5f-505', label: '505 戏班大衣箱柜', col: 7, row: 7, backWall: 'S', roomKey: 'C' },
      { id: 'wardrobe-5f-corridor', label: '5F 东廊储物铁柜', col: 9, row: 4, backWall: 'E', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-5f-1', label: '南门厅白灯下电池', col: 3, row: 9 },
      { id: 'bat-5f-2', label: '501 灵堂供桌下电池', col: 5, row: 5 },
      { id: 'bat-5f-3', label: '西翼环廊电池', col: 1, row: 4 },
      { id: 'bat-5f-4', label: '东翼环廊电池', col: 9, row: 5 },
      { id: 'bat-5f-5', label: '北楼梯口电池', col: 4, row: 1 },
      { id: 'bat-5f-6', label: '505 东库戏箱电池', col: 8, row: 7 },
    ],
    storyNoteCell: { col: 4, row: 6, roomLabel: '501 设灵堂屋' },
    residentDoors: [
      { unitSuffix: '01', col: 5, row: 7 },
      { unitSuffix: '02', col: 1, row: 2 },
      { unitSuffix: '05', col: 1, row: 7 },
    ],
    signs: [
      { id: 'sign-5f-entry', kind: 'floor_stencil', text: '5F 白事层 · 中轴灵堂', subtext: '切勿轻信黑章补充通知', col: 5, row: 9, wall: 'S' },
      { id: 'sign-5f-mid', kind: 'directional', text: '← 西翼 502 偏房', subtext: '东翼消防泵房 →', col: 4, row: 7, wall: 'N' },
      { id: 'sign-5f-exit', kind: 'exit_lightbox', text: '安全出口 · 6F 404回廊', subtext: '需泵房拉闸', col: 3, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 1) return '5F 北翼楼梯间';
      if (r >= 9) return '5F 南白事门厅';
      if (c <= 2) return '5F 西翼白事环廊';
      if (c >= 8) return '5F 东翼白事环廊';
      return '5F 灵堂外环';
    },
  },

  // ================= 6F: 8 字错位双环回廊 + 可进入 404 室内部 (5 rooms) =================
  {
    floorNumber: 6,
    topologyTitle: '8 字错位双环 · 404 室开放',
    topologySubtitle: '五间可进房间与终极 404 室内部，寻焦黑铜钥匙推开 404 铁门',
    spawnYaw: Math.PI / 2,
    stairRotY: -Math.PI / 2,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#...EEE..X#',
      '#.#.EEE.#.#',
      '#.#.....#.#',
      '#.CC.#.DD.#',
      '#....#....#',
      '#.AA.#.BB.#',
      '#.#.....#.#',
      '#.#.###.#.#',
      '#....S....#',
      '###########',
    ],
    rooms: {
      A: {
        code: '留宿间',
        name: '老周留宿间',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '601',
        name: '601 猫眼暗间',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '603',
        name: '603 焦黑起火点',
        archetype: 'kitchen',
        floorMaterial: 'room_burnt',
        wallTheme: 'burnt',
      },
      D: {
        code: '水表室',
        name: '水表控制室',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      E: {
        code: '404',
        name: '404 室内部',
        archetype: 'room_404',
        floorMaterial: 'room_burnt',
        wallTheme: 'burnt',
      },
    },
    doors: [
      {
        id: 'door-6f-zhou',
        from: [3, 7],
        to: [3, 6],
        roomKey: 'A',
        label: '老周留宿间门',
        plaqueCode: '留宿间',
      },
      {
        id: 'door-6f-601',
        from: [7, 7],
        to: [7, 6],
        roomKey: 'B',
        label: '601 猫眼暗间门',
        plaqueCode: '601 室',
      },
      {
        id: 'door-6f-603',
        from: [3, 5],
        to: [3, 4],
        roomKey: 'C',
        label: '603 焦黑厨房门',
        plaqueCode: '603 起火点',
      },
      {
        id: 'door-6f-water',
        from: [7, 5],
        to: [7, 4],
        roomKey: 'D',
        label: '水表控制室铁门',
        plaqueCode: '水表控制室',
        isIron: true,
      },
      {
        id: 'door-6f-404',
        from: [5, 3],
        to: [5, 2],
        roomKey: 'E',
        label: '404 室防盗铁门',
        plaqueCode: '404 室',
        isIron: true,
        isDoor404: true,
        lockedByKeyId: 'key-6f-404',
        requiredKeyLabel: '焦黑 404 铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-6f-404',
        label: '焦黑 404 铜钥匙',
        description: '在 603 焦黑起火点烧熔的电线槽下发现，齿纹焦黑',
        col: 2,
        row: 4,
        roomKey: 'C',
      },
    ],
    breaker: {
      id: 'breaker-6f',
      label: '6F 水表控制室总闸',
      col: 8,
      row: 4,
      wall: 'E',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-6f-601',
        label: '601 猫眼暗间分表',
        col: 8,
        row: 6,
        wall: 'E',
        roomKey: 'B',
        readingText: '0000.0 kWh · 仅 601 红灯刺眼',
      },
      {
        id: 'meter-6f-603',
        label: '603 起火点狂转电表',
        col: 2,
        row: 4,
        wall: 'W',
        roomKey: 'C',
        readingText: '0404.4 kWh · 焦黑铜线直冒电弧',
      },
      {
        id: 'meter-6f-water',
        label: '水表控制室总分表',
        col: 7,
        row: 4,
        wall: 'N',
        roomKey: 'D',
        readingText: '0606.8 kWh · 正常平稳运转',
      },
      {
        id: 'meter-6f-404',
        label: '404 室内部总电表箱',
        col: 5,
        row: 1,
        wall: 'N',
        roomKey: 'E',
        readingText: '0404.0 kWh · 倒转渗灰，箱门内侧写满"老周"',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-6f-zhou', label: '留宿间老木衣柜', col: 2, row: 6, backWall: 'W', roomKey: 'A' },
      { id: 'wardrobe-6f-601', label: '601 暗间高衣柜', col: 8, row: 6, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-6f-404', label: '404 室焦黑大衣柜', col: 4, row: 1, backWall: 'W', roomKey: 'E' },
      { id: 'wardrobe-6f-corridor', label: '6F 404 廊储物铁柜', col: 6, row: 3, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-6f-1', label: '南环廊转角电池', col: 1, row: 9 },
      { id: 'bat-6f-2', label: '老周留宿间床底电池', col: 3, row: 6 },
      { id: 'bat-6f-3', label: '西环北段电池', col: 1, row: 3 },
      { id: 'bat-6f-4', label: '404 门前血灯下电池', col: 4, row: 3 },
      { id: 'bat-6f-5', label: '东环廊管道下电池', col: 9, row: 5 },
      { id: 'bat-6f-6', label: '404 室内收音机旁电池', col: 6, row: 2 },
    ],
    storyNoteCell: { col: 2, row: 6, roomLabel: '老周留宿间' },
    residentDoors: [
      { unitSuffix: '01', col: 7, row: 7 },
      { unitSuffix: '404', col: 5, row: 3 },
    ],
    signs: [
      { id: 'sign-6f-entry', kind: 'floor_stencil', text: '6F 404 错位双环', subtext: '603 寻焦黑钥匙 · 推开 404 铁门', col: 5, row: 9, wall: 'S' },
      { id: 'sign-6f-w', kind: 'directional', text: '↑ 603 起火点 · 404 室', subtext: '老周留宿间 →', col: 1, row: 5, wall: 'W' },
      { id: 'sign-6f-e', kind: 'directional', text: '↑ 7F 天台楼梯 · 水表室', subtext: '← 601 猫眼暗间', col: 9, row: 5, wall: 'E' },
      { id: 'sign-6f-exit', kind: 'exit_lightbox', text: '安全出口 · 7F 天台', subtext: '拉闸且查完 404', col: 8, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 1 && c >= 8) return '6F 东北天台楼梯间';
      if (r <= 3 && c >= 3 && c <= 7) return '6F 404 门前血光廊';
      if (r >= 9) return '6F 南环入口廊';
      if (c <= 2) return '6F 西环廊';
      if (c >= 8) return '6F 东环廊';
      return '6F 中央错位穿廊';
    },
  },

  // ================= 7F: 露天错落屋面 + 独立屋面机房群 (3 rooftop rooms) =================
  {
    floorNumber: 7,
    topologyTitle: '露天屋面与机房群',
    topologySubtitle: '冷雨夜空下的混凝土屋面与三座独立机房，拉通总闸核对顶层总表',
    openSky: true,
    spawnYaw: 0,
    stairRotY: 0,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#.CCC..X..#',
      '#.CCC.....#',
      '#.........#',
      '#.AA...BB.#',
      '#.AA...BB.#',
      '#.........#',
      '##.......##',
      '###.....###',
      '####.S.####',
      '###########',
    ],
    rooms: {
      A: {
        code: '水箱房',
        name: '电梯水箱机房',
        archetype: 'rooftop_pump',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      B: {
        code: '晾晒棚',
        name: '旧物晾晒棚',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      C: {
        code: '总电房',
        name: '天台总配电室',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-7f-tank',
        from: [4, 5],
        to: [3, 5],
        roomKey: 'A',
        label: '电梯水箱机房铁门',
        plaqueCode: '水箱机房',
        isIron: true,
      },
      {
        id: 'door-7f-shed',
        from: [6, 5],
        to: [7, 5],
        roomKey: 'B',
        label: '旧物晾晒棚门',
        plaqueCode: '晾晒棚',
      },
      {
        id: 'door-7f-master',
        from: [3, 3],
        to: [3, 2],
        roomKey: 'C',
        label: '天台总配电室铁门',
        plaqueCode: '总配电室',
        isIron: true,
        lockedByKeyId: 'key-7f-master',
        requiredKeyLabel: '天台总配电室铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-7f-master',
        label: '天台总配电室铜钥匙',
        description: '挂在电梯水箱机房锈蚀阀门旁边',
        col: 2,
        row: 4,
        roomKey: 'A',
      },
    ],
    breaker: {
      id: 'breaker-7f',
      label: '全楼 7F 顶层总配电闸',
      col: 2,
      row: 1,
      wall: 'W',
      roomKey: 'C',
    },
    meters: [
      {
        id: 'meter-7f-tank',
        label: '水箱机房水泵电表',
        col: 2,
        row: 5,
        wall: 'W',
        roomKey: 'A',
        readingText: '0701.5 kWh · 水泵嗡鸣正常',
      },
      {
        id: 'meter-7f-shed',
        label: '旧物棚照明分表',
        col: 8,
        row: 4,
        wall: 'E',
        roomKey: 'B',
        readingText: '0702.0 kWh · 雨丝浸湿表框',
      },
      {
        id: 'meter-7f-master',
        label: '四〇四 · 全楼总表',
        col: 4,
        row: 1,
        wall: 'E',
        roomKey: 'C',
        readingText: '0404.0 kWh · 倒转，三个月没停过',
      },
      {
        id: 'meter-7f-east',
        label: '东女儿墙防水总表箱',
        col: 9,
        row: 2,
        wall: 'E',
        readingText: '0709.9 kWh · 雨水顺铁盒下淌',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-7f-tank', label: '水箱房检修铁柜', col: 3, row: 4, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-7f-shed', label: '晾晒棚旧木柜', col: 8, row: 5, backWall: 'S', roomKey: 'B' },
      { id: 'wardrobe-7f-corridor', label: '7F 屋面防雨储物铁柜', col: 5, row: 2, backWall: 'W', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-7f-1', label: '天台入口雨地电池', col: 5, row: 8 },
      { id: 'bat-7f-2', label: '水箱机房门口电池', col: 4, row: 6 },
      { id: 'bat-7f-3', label: '晾晒棚角落电池', col: 7, row: 4 },
      { id: 'bat-7f-4', label: '总配电室外雨池电池', col: 5, row: 3 },
    ],
    storyNoteCell: null,
    residentDoors: [{ unitSuffix: '404', col: 7, row: 1 }],
    signs: [
      { id: 'sign-7f-entry', kind: 'floor_stencil', text: '7F 顶层露天屋面', subtext: '水箱房寻钥匙 · 全楼总闸在总配电室', col: 5, row: 9, wall: 'S' },
      { id: 'sign-7f-exit', kind: 'exit_lightbox', text: '天台总表核结出口', subtext: 'FINISH PATROL', col: 9, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 2 && c >= 6) return '7F 天台出口屋面';
      if (r >= 8) return '7F 天台入口平台';
      if (c <= 4) return '7F 西侧雨夜屋面';
      return '7F 东侧雨夜屋面';
    },
  },
];
