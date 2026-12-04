# 游戏资产源目录（art-source）

这里存放**源资产**与可复现的建模/导出脚本，不参与 Vite 构建。
运行时资源仍由脚本导出到 `public/models/`（本目录默认不直接进构建）。

## 目录

```
art-source/
├─ blender/
│  ├─ scenes/      # .blend 源文件（默认不入 git，体积大）
│  └─ scripts/     # build_*.py 可复现脚本（入 git）
├─ textures/       # PBR 源贴图：albedo / normal / roughness / metallic / AO
├─ references/     # 参考图、截图、构图/材质参考
├─ exports/        # 中间导出（glb/fbx，默认不入 git）
└─ README.md
```

## 统一尺寸（与游戏代码对齐）

| 项 | 数值 | 代码来源 |
|---|---|---|
| 网格单元 | 3.2 m × 3.2 m | `CELL_SIZE` |
| 层高 | 3.2 m | `FLOOR_HEIGHT` |
| 门洞 | 1.24 m 宽 × 2.38 m 高 | `DOOR_WIDTH` / `DOOR_HEIGHT` |
| 相机眼高 | 1.56 m | `Corridor3DScene` |
| 玩家碰撞半径 | 0.34 m | `PLAYER_RADIUS` |

坐标约定：Blender 里 **X = 走廊宽、Y = 走廊延伸、Z = 向上**；导出 glTF 时保持默认 `+Y up`，Three.js 侧无需再转轴。
模块原点放在地面中心：`X/Y = 0`，地面顶面 `Z = 0`。

## 命名

- 对象：`COR_` 前缀（走廊模块），如 `COR_Wall_W`、`COR_DoorLeaf`、`COR_MeterBox`。
- 材质：`MAT_` 前缀，如 `MAT_WallPlaster`、`MAT_DoorWood`。
- 集合：`CORRIDOR_MODULE`。

## 第一块：标准走廊模块 blockout

脚本：`blender/scripts/build_corridor_module.py`

包含：地面、天花、两侧墙、门洞 + 门框/门扇、铁皮电表箱、声控灯、沿墙管道、踢脚线。
第一版只做比例与体块（blockout），材质为基础 Principled BSDF 色块，确认后再上 PBR 与细节。

运行方式（Blender 4.5 Scripting 或 MCP）：

```python
exec(compile(open(r"D:/scare_game/art-source/blender/scripts/build_corridor_module.py", encoding="utf-8").read(),
             "build_corridor_module.py", "exec"))
```

产物：
- `blender/scenes/corridor_module_blockout.blend`
- `exports/corridor_module_blockout.glb`（中间导出，暂不接游戏）

## 约定

- `.blend` / `.blend1` / `exports/*.glb` / `exports/*.fbx` 默认不入 git；脚本、源贴图、参考图入 git。
- 每次建模都优先用 `build_*.py` 复现，不手改不可追溯的 .blend。
- 导出给游戏前先在 `references/` 留一张同角度截图，方便回归对比。
