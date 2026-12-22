"""1990 年代《幸福里 404》六楼 (6F) 4 件专属民俗恐怖 PBR 场景道具套件（Blender 4.5.17 无头脚本）。

依赖 build_floor4_props_90s.py 的程序化贴图 / 几何构建器 / GLB 导出 / 棚拍工具（零 PIL 依赖）。
坐标：Blender 内模型正面朝 -Y、Z 为高度（导出 glTF Y-up 后即 Three.js 正面 +Z），
      normalize_ground_center 保证 minY == 0.000、X/Z 居中。

4 件 6F 专属道具规格（glTF Y-up: W x H x D）：
  1. public/models/prop_603_burnt_stove_90s.glb     (<=1.42 x 1.18 x 0.62) 603 焦黑起火点水泥白瓷砖老灶台
  2. public/models/prop_6f_water_manifold_90s.glb   (<=1.32 x 1.46 x 0.46) 水表控制室多路镀锌水管总排架
  3. public/models/prop_404_burnt_shrine_90s.glb    (<=1.18 x 1.02 x 0.86) 404 室终极焦黑遗物桌（收音机+抄表夹板+红绣花布鞋）
  4. public/models/prop_404_charred_bed_90s.glb     (<=1.96 x 0.84 x 0.92) 404 室过火扭曲钢丝铁架单人床

运行命令（Windows PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor6_props_90s.py"
"""

import json
import math
import os
import struct
import sys
import tempfile

import bmesh  # noqa: F401
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from build_floor4_props_90s import (  # noqa: E402
    TEX,
    MB,
    pbr,
    fbm,
    vnoise,
    mix,
    normal_from_height,
    make_image,
    fill_rect_top,
    draw_line_top,
    draw_circle_top,
    draw_text_5x7,
    gen_peeling_wood,
    gen_rusted_metal,
    gen_crepe_paper,
    gen_burnt_ash,
    gen_cardboard_tex,  # noqa: F401
    clear_scene,
    normalize_ground_center,
    count_tris,
    export_glb_sized,
    inspect_glb_bbox_yup,
    render_asset_panel,
    load_png_rgb,
    parse_cli_args,
)

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor6_props_preview.png")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)


# =============================================================================
# 1. 6F 专属程序化 PBR 贴图生成（零 PIL 依赖）
# =============================================================================
def gen_scorched_tile_tex(name_prefix, seed):
    """603 水泥白瓷砖：白釉砖面 + 灰缝 + 烟熏放射焦痕 + 细裂纹。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 26, 26, 4, rng)
    tile = np.array([0.74, 0.73, 0.68], np.float32) * (0.86 + 0.20 * f1)[..., None]
    # 4x4 砖缝
    gx = np.abs(((xx * 4.0) % 1.0) - 0.5)
    gy = np.abs(((yy * 4.0) % 1.0) - 0.5)
    grout = np.clip((np.maximum(gx, gy) - 0.468) * 42.0, 0.0, 1.0)
    tile = mix(tile, np.array([0.30, 0.28, 0.25], np.float32), grout)
    # 烟熏放射焦痕（自中心向外发散）
    ang = np.arctan2(yy - 0.5, xx - 0.5)
    ray = fbm(n, 22, 22, 3, rng) * 0.55 + 0.45 * (np.sin(ang * 9.0 + f1 * 5.0) * 0.5 + 0.5)
    dist = np.hypot(xx - 0.5, yy - 0.5)
    soot = np.clip((0.54 - dist) * 3.1, 0.0, 1.0) * np.clip(ray * 2.1, 0.0, 1.0)
    soot = np.clip(soot + np.clip((f1 - 0.50) * 2.0, 0.0, 0.6) * 0.65, 0.0, 1.0)
    bc = mix(tile, np.array([0.035, 0.032, 0.03], np.float32), np.clip(soot * 0.95, 0.0, 0.96))
    ring = np.clip(1.0 - np.abs(dist - 0.38) * 6.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.30, 0.18, 0.08], np.float32), ring * 0.36 * (0.5 + 0.5 * f2))
    # 细裂纹
    for _ in range(5):
        x, y = rng.uniform(0.12, 0.88, 2)
        for _s in range(12):
            a = rng.uniform(0.0, 2.0 * math.pi)
            ln = rng.uniform(0.03, 0.08)
            x2, y2 = x + math.cos(a) * ln, y + math.sin(a) * ln
            draw_line_top(bc, x * n, y * n, x2 * n, y2 * n, [0.05, 0.045, 0.04], thickness=1.4, alpha=0.70)
            x, y = x2, y2
    h = 0.62 + 0.12 * f2 - grout * 0.35 - soot * 0.10
    r = np.clip(0.30 + 0.16 * f2 + soot * 0.55 + grout * 0.30, 0.22, 0.96)
    nrm = normal_from_height(h, 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_ember_coal_tex(name_prefix, seed):
    """603 未熄余烬：焦黑煤渣 + 暗红炽热裂纹（统一自发光由 pbr emit 给出）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 8, 8, 5, rng)
    f2 = fbm(n, 26, 26, 4, rng)
    coal = mix(np.array([0.03, 0.03, 0.032], np.float32), np.array([0.10, 0.095, 0.09], np.float32), f1 * 0.6 + f2 * 0.4)
    vein = np.clip(1.0 - np.abs(f2 - 0.5) * 9.0, 0.0, 1.0) * np.clip((f1 - 0.35) * 2.4, 0.0, 1.0)
    bc = mix(coal, np.array([0.58, 0.11, 0.03], np.float32), vein * 0.85)
    ash = np.clip((fbm(n, 30, 30, 3, rng) - 0.66) * 4.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.32, 0.31, 0.29], np.float32), ash * 0.45)
    h = 0.40 + 0.40 * f1 + 0.20 * f2
    r = np.clip(0.92 + 0.06 * f2, 0.84, 0.99)
    nrm = normal_from_height(h, 2.5)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_charred_wood_tex(name_prefix, seed, char_amt=0.80):
    """炭化开裂老木：龟裂鳄鱼皮纹焦黑 + 残存暗棕木纹 + 焦灰白边。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    grain = fbm(n, 5, 30, 4, rng)
    fine = fbm(n, 18, 60, 3, rng)
    warp = fbm(n, 6, 6, 3, rng) * 2.2
    c1 = np.abs(np.sin((yy * 22.0 + warp) * math.pi))
    c2 = np.abs(np.sin((xx * 14.0 + warp * 1.4) * math.pi))
    crack = np.clip(1.0 - np.minimum(c1, c2) * 9.0, 0.0, 1.0)
    wood = mix(np.array([0.17, 0.105, 0.06], np.float32), np.array([0.32, 0.21, 0.12], np.float32), grain)
    wood = wood * (0.80 + 0.30 * fine)[..., None]
    char = np.array([0.035, 0.032, 0.03], np.float32) * (0.70 + 0.50 * fine)[..., None]
    amt = np.clip(char_amt + (fbm(n, 7, 7, 4, rng) - 0.5) * 0.7, 0.0, 1.0)
    bc = mix(wood, char, amt)
    bc = mix(bc, np.array([0.012, 0.011, 0.011], np.float32), crack * 0.9)
    ash = np.clip((fbm(n, 30, 30, 3, rng) - 0.66) * 4.0, 0.0, 1.0) * amt
    bc = mix(bc, np.array([0.42, 0.40, 0.38], np.float32), ash * 0.5)
    h = 0.55 + 0.20 * grain + 0.12 * fine - crack * 0.45
    r = np.clip(0.72 + 0.20 * fine - amt * 0.12 + ash * 0.20, 0.50, 0.98)
    nrm = normal_from_height(h, 2.6)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_wet_concrete_tex(name_prefix, seed):
    """水表控制室湿渍混凝土底座 + 白碱霜渍。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 26, 26, 4, rng)
    base = np.array([0.36, 0.36, 0.34], np.float32) * (0.75 + 0.40 * f1)[..., None] * (0.90 + 0.20 * f2)[..., None]
    wet = np.clip((fbm(n, 5, 5, 4, rng) - 0.46) * 2.6, 0.0, 1.0)
    bc = mix(base, np.array([0.13, 0.135, 0.13], np.float32), wet * 0.70)
    alkali = np.clip((fbm(n, 12, 12, 4, rng) - 0.58) * 3.2, 0.0, 1.0) * (0.40 + 0.60 * wet)
    bc = mix(bc, np.array([0.74, 0.74, 0.70], np.float32), alkali * 0.75)
    h = 0.50 + 0.30 * f2 + 0.20 * f1
    r = np.clip(0.62 + 0.20 * f2 - wet * 0.32 + alkali * 0.25, 0.20, 0.95)
    nrm = normal_from_height(h, 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_water_dial_tex(name_prefix, seed):
    """90 年代机械水表白色玻璃刻度表盘（黑刻度 + 红指针 + 字轮框 + 水渍）。"""
    n = 256
    rng = np.random.default_rng(seed)
    bc = np.ones((n, n, 3), np.float32) * np.array([0.86, 0.85, 0.80], np.float32)
    bc = bc * (0.92 + 0.10 * fbm(n, 8, 8, 4, rng))[..., None]
    draw_circle_top(bc, 128, 128, 120, [0.10, 0.10, 0.11], filled=False, thickness=4.0)
    draw_circle_top(bc, 128, 128, 96, [0.10, 0.10, 0.11], filled=False, thickness=2.0)
    for i in range(50):
        a = math.pi * 1.25 - i * (math.pi * 1.5 / 49.0)
        r0 = 96 if i % 5 else 86
        x0, y0 = 128 + math.cos(a) * r0, 128 - math.sin(a) * r0
        x1, y1 = 128 + math.cos(a) * 116, 128 - math.sin(a) * 116
        draw_line_top(bc, x0, y0, x1, y1, [0.09, 0.09, 0.10], thickness=2.4 if i % 5 == 0 else 1.4)
    draw_line_top(bc, 128, 128, 128 + math.cos(2.2) * 92, 128 - math.sin(2.2) * 92, [0.62, 0.08, 0.06], thickness=3.2)
    draw_circle_top(bc, 128, 128, 7, [0.08, 0.08, 0.09], filled=True)
    fill_rect_top(bc, 84, 176, 172, 204, [0.10, 0.10, 0.11])
    for k in range(5):
        fill_rect_top(bc, 88 + k * 16, 180, 100 + k * 16, 200, [0.80, 0.79, 0.74])
    stain = np.clip((fbm(n, 5, 5, 4, rng) - 0.56) * 2.4, 0.0, 1.0)
    bc = mix(bc, np.array([0.55, 0.50, 0.36], np.float32), stain * 0.40)
    r = np.clip(0.16 + stain * 0.40, 0.10, 0.70)
    nrm = normal_from_height(0.5 + 0.1 * stain, 1.2)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_radio_dial_tex(name_prefix, seed):
    """1999 复古戏曲收音机暗红微发光频率刻度窗（刻度线 + 指针 + 频率数字）。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 4, rng)
    base = np.array([0.05, 0.008, 0.008], np.float32) * (0.70 + 0.60 * f1)[..., None]
    glow = np.clip(1.0 - np.abs(yy - 0.5) * 2.4, 0.0, 1.0) * np.clip(1.0 - np.abs(xx - 0.5) * 2.0, 0.0, 1.0)
    bc = base + np.array([0.20, 0.02, 0.012], np.float32) * (glow ** 1.4)[..., None]
    for i in range(31):
        x = 18 + i * 7.3
        h0 = 84 if i % 5 == 0 else 98
        draw_line_top(bc, x, h0, x, 126, [0.80, 0.58, 0.42], thickness=2.0, alpha=0.90)
    draw_line_top(bc, 14, 126, 242, 126, [0.76, 0.48, 0.34], thickness=2.0, alpha=0.80)
    draw_line_top(bc, 150, 66, 150, 190, [0.88, 0.74, 0.58], thickness=3.0)
    draw_text_5x7(bc, "530 800 1200 1600", 18, 140, 2, [0.78, 0.52, 0.36], alpha=0.85)
    # 烟熏玻璃污渍
    soot = np.clip((fbm(n, 5, 5, 4, rng) - 0.58) * 2.4, 0.0, 1.0)
    bc = mix(bc, np.array([0.03, 0.02, 0.02], np.float32), soot * 0.45)
    r = np.clip(0.20 + soot * 0.45, 0.12, 0.75)
    nrm = normal_from_height(0.5 + 0.08 * f1, 1.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_grille_cloth_tex(name_prefix, seed):
    """收音机织物喇叭格栅（米黄编织布 + 烟熏）。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    weave = (np.sin(xx * 1.9) * np.sin(yy * 1.9)) * 0.5 + 0.5
    f1 = fbm(n, 6, 6, 4, rng)
    bc = np.array([0.34, 0.30, 0.22], np.float32) * (0.62 + 0.40 * weave)[..., None] * (0.85 + 0.25 * f1)[..., None]
    soot = np.clip((f1 - 0.44) * 2.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.06, 0.055, 0.05], np.float32), soot * 0.62)
    for k in range(6):
        fill_rect_top(bc, 0, 20 + k * 40, n, 24 + k * 40, [0.16, 0.13, 0.09], alpha=0.60)
    for k in range(8):
        fill_rect_top(bc, 14 + k * 32, 0, 18 + k * 32, n, [0.16, 0.13, 0.09], alpha=0.45)
    h = 0.40 + 0.50 * weave
    r = np.clip(0.90 + 0.06 * f1, 0.80, 0.98)
    nrm = normal_from_height(h, 2.2)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_paper_seal_tex(name_prefix, seed):
    """烧焦泛黄带红印章的抄表纸页（表格线 + 红色圆章 + 四周焦边）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 30, 30, 3, rng)
    paper = np.array([0.80, 0.72, 0.50], np.float32) * (0.84 + 0.22 * f1)[..., None]
    stain = np.clip((fbm(n, 4, 4, 4, rng) - 0.50) * 2.2, 0.0, 1.0)
    paper = mix(paper, np.array([0.56, 0.42, 0.20], np.float32), stain * 0.50)
    for y in range(60, 460, 40):
        fill_rect_top(paper, 40, y, 470, y + 2, [0.16, 0.18, 0.30], alpha=0.75)
    for x in (40, 130, 250, 370, 470):
        fill_rect_top(paper, x, 60, x + 2, 440, [0.16, 0.18, 0.30], alpha=0.75)
    for k in range(9):
        fill_rect_top(paper, 48 + (k % 3) * 12, 70 + k * 40, 120, 84 + k * 40, [0.10, 0.10, 0.14], alpha=0.45)
    draw_circle_top(paper, 372, 360, 56, [0.72, 0.10, 0.08], filled=False, thickness=7.0, alpha=0.84)
    draw_circle_top(paper, 372, 360, 44, [0.72, 0.10, 0.08], filled=False, thickness=2.0, alpha=0.70)
    draw_text_5x7(paper, "404", 337, 342, 4, [0.72, 0.10, 0.08], alpha=0.82)
    edge = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    brown = np.clip((0.22 - edge + (f1 - 0.5) * 0.10) * 9.0, 0.0, 1.0)
    burn = np.clip((0.13 - edge + (f2 - 0.5) * 0.08) * 14.0, 0.0, 1.0)
    paper = mix(paper, np.array([0.30, 0.18, 0.08], np.float32), brown * 0.80)
    paper = mix(paper, np.array([0.03, 0.028, 0.026], np.float32), burn * 0.95)
    h = 0.55 + 0.12 * f2 - burn * 0.20
    r = np.clip(0.86 + 0.08 * f2, 0.70, 0.98)
    nrm = normal_from_height(h, 1.8)
    return (
        make_image(f"T_{name_prefix}_BC", paper),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_shoe_embroidery_tex(name_prefix, seed):
    """90 年代暗红绣花布鞋鞋面：暗红斜纹布 + 金粉丝线花饰 + 绿叶。"""
    n = 256
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    weave = (np.sin((xx + yy) * 0.9) * 0.5 + 0.5)
    f1 = fbm(n, 6, 6, 4, rng)
    cloth = np.array([0.34, 0.05, 0.05], np.float32) * (0.78 + 0.26 * weave)[..., None] * (0.85 + 0.25 * f1)[..., None]
    for k in range(6):
        a = k * math.pi / 3.0
        draw_circle_top(cloth, 128 + math.cos(a) * 30, 128 + math.sin(a) * 30, 19, [0.80, 0.56, 0.18], filled=True, alpha=0.90)
    draw_circle_top(cloth, 128, 128, 15, [0.86, 0.30, 0.34], filled=True)
    draw_circle_top(cloth, 128, 128, 6, [0.93, 0.82, 0.42], filled=True)
    for k in range(4):
        a = k * math.pi / 2.0 + 0.5
        x0, y0 = 128 + math.cos(a) * 52, 128 + math.sin(a) * 52
        x1, y1 = 128 + math.cos(a) * 84, 128 + math.sin(a) * 84
        draw_line_top(cloth, x0, y0, x1, y1, [0.16, 0.36, 0.20], thickness=7.0, alpha=0.85)
    soot = np.clip((fbm(n, 5, 5, 4, rng) - 0.58) * 2.4, 0.0, 1.0)
    cloth = mix(cloth, np.array([0.05, 0.03, 0.03], np.float32), soot * 0.45)
    h = 0.45 + 0.35 * weave
    r = np.clip(0.84 + 0.08 * f1, 0.74, 0.96)
    nrm = normal_from_height(h, 1.8)
    return (
        make_image(f"T_{name_prefix}_BC", cloth),
        make_image(f"T_{name_prefix}_R", r, data=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True),
    )


def gen_charred_mattress_tex(name_prefix, seed):
    """塌陷炭化棕榈床垫：焦黑棕丝编织 + 两处焦坑露出灰白烧残棉絮。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 28, 28, 4, rng)
    fiber = (np.sin(xx * 140.0 + f1 * 4.0) * 0.5 + 0.5) * (np.sin(yy * 90.0 + f2 * 2.0) * 0.5 + 0.5)
    palm = np.array([0.30, 0.22, 0.13], np.float32) * (0.60 + 0.50 * fiber)[..., None]
    char = np.array([0.04, 0.036, 0.034], np.float32) * (0.70 + 0.50 * f2)[..., None]
    amt = np.clip(0.62 + (fbm(n, 5, 5, 4, rng) - 0.5) * 1.1, 0.0, 1.0)
    bc = mix(palm, char, amt)
    pits = [(0.72, 0.56, 0.16), (0.28, 0.42, 0.13)]
    pit_mask = np.zeros((n, n), np.float32)
    rim_mask = np.zeros((n, n), np.float32)
    for px, py, pr in pits:
        d = np.hypot(xx - px, yy - py)
        pit_mask = np.maximum(pit_mask, np.clip((pr - d) * 9.0, 0.0, 1.0))
        rim_mask = np.maximum(rim_mask, np.clip(1.0 - np.abs(d - pr) * 14.0, 0.0, 1.0))
    cotton = np.array([0.66, 0.64, 0.60], np.float32) * (0.75 + 0.40 * f2)[..., None]
    bc = mix(bc, np.array([0.015, 0.014, 0.014], np.float32), rim_mask * 0.85)
    bc = mix(bc, cotton, pit_mask * np.clip(0.50 + 0.65 * f2, 0.0, 1.0))
    h = 0.45 + 0.35 * fiber + 0.10 * f2 - pit_mask * 0.25
    r = np.clip(0.90 + 0.06 * f2, 0.82, 0.98)
    nrm = normal_from_height(h, 2.4)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


# =============================================================================
# 2. 几何辅助：变形网格板（用于塌陷床垫）与旋转点变换
# =============================================================================
def grid_slab(mb, x0, x1, y0, y1, nx, ny, z_top_fn, thick, mat, zbot_min=None):
    """生成带厚度、可按函数起伏的封闭网格板（MB 缺省盒体无法做塌陷形变）。"""
    bm = mb.bm
    mb.nbox += 1
    bid = mb.nbox
    mi = mb.mi(mat)

    def zb(x, y, zt):
        v = zt - thick
        return max(zbot_min, v) if zbot_min is not None else v

    top, bot = [], []
    for j in range(ny + 1):
        y = y0 + (y1 - y0) * j / ny
        rt, rb = [], []
        for i in range(nx + 1):
            x = x0 + (x1 - x0) * i / nx
            zt = z_top_fn(x, y)
            rt.append(bm.verts.new((x, y, zt)))
            rb.append(bm.verts.new((x, y, zb(x, y, zt))))
        top.append(rt)
        bot.append(rb)
    faces = []
    for j in range(ny):
        for i in range(nx):
            faces.append((bm.faces.new([top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i]]), True))
            faces.append((bm.faces.new([bot[j][i], bot[j + 1][i], bot[j + 1][i + 1], bot[j][i + 1]]), False))
    for i in range(nx):
        faces.append((bm.faces.new([top[0][i], bot[0][i], bot[0][i + 1], top[0][i + 1]]), False))
        faces.append((bm.faces.new([top[ny][i + 1], bot[ny][i + 1], bot[ny][i], top[ny][i]]), False))
    for j in range(ny):
        faces.append((bm.faces.new([top[j + 1][0], bot[j + 1][0], bot[j][0], top[j][0]]), False))
        faces.append((bm.faces.new([top[j][nx], bot[j][nx], bot[j + 1][nx], top[j + 1][nx]]), False))
    for f, smooth in faces:
        f.material_index = mi
        f[mb.lbox] = bid
        f.smooth = smooth
    return bid


def xform(points, pivot, rot):
    """绕 pivot 按 Euler(rot) 旋转一组点。"""
    R = Euler(rot, "XYZ").to_matrix()
    pv = Vector(pivot)
    return [tuple(pv + R @ (Vector(p) - pv)) for p in points]


def finish(mb, name):
    obj = mb.finish(name)
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 3. 道具 1: 603 焦黑起火点水泥白瓷砖老灶台
# =============================================================================
def build_603_burnt_stove(blockout=False):
    tbc, tr, tn = gen_scorched_tile_tex("603_ScorchedTile", 6031)
    m_tile = pbr("MAT_603_ScorchedTile", rough=0.55, bc=tbc, rimg=tr, nimg=tn, nstrength=0.85)
    ibc, ir, inrm = gen_rusted_metal("603_CastIron", 6032, (0.13, 0.12, 0.12), rust_amt=0.62)
    m_iron = pbr("MAT_603_CastIron", rough=0.80, metal=0.55, bc=ibc, rimg=ir, nimg=inrm, nstrength=0.95)
    cbc, cr, cnrm = gen_charred_wood_tex("603_CharredTrough", 6033, char_amt=0.86)
    m_char = pbr("MAT_603_CharredWood", rough=0.88, bc=cbc, rimg=cr, nimg=cnrm, nstrength=1.0)
    ebc, er, enrm = gen_ember_coal_tex("603_Ember", 6034)
    m_ember = pbr(
        "MAT_603_BurntEmber",
        rough=0.95,
        bc=ebc,
        rimg=er,
        nimg=enrm,
        nstrength=0.90,
        emit=(0.85, 0.20, 0.05),
        emit_str=0.8,
    )
    m_cement = pbr("MAT_603_SootCement", (0.10, 0.095, 0.09), rough=0.92)
    m_soot = pbr("MAT_603_SootBlack", (0.02, 0.019, 0.018), rough=0.95)
    m_alu = pbr("MAT_603_SootAlu", (0.05, 0.05, 0.055), rough=0.62, metal=0.55)
    m_porcelain = pbr("MAT_603_Porcelain", (0.72, 0.70, 0.64), rough=0.35)
    m_coal = pbr("MAT_603_Briquette", (0.06, 0.06, 0.065), rough=0.94)

    rng = np.random.default_rng(6031)
    mb = MB([])

    # 水泥底台
    mb.box(-0.68, 0.68, -0.28, 0.28, 0.0, 0.09, m_cement)
    # 白瓷砖灶台主体（正面留出灶膛口）
    mb.box(-0.06, 0.66, -0.24, 0.24, 0.09, 0.20, m_tile)
    mb.box(-0.06, 0.66, -0.24, 0.24, 0.52, 0.74, m_tile)
    mb.box(-0.06, 0.14, -0.24, 0.24, 0.20, 0.52, m_tile)
    mb.box(0.44, 0.66, -0.24, 0.24, 0.20, 0.52, m_tile)
    mb.box(0.14, 0.44, 0.10, 0.24, 0.20, 0.52, m_tile)
    # 灶膛内壁熏黑
    mb.box(0.14, 0.44, 0.085, 0.10, 0.20, 0.52, m_soot)
    mb.box(0.14, 0.44, -0.235, 0.10, 0.20, 0.212, m_soot)
    mb.box(0.14, 0.44, -0.235, 0.10, 0.508, 0.52, m_soot)
    mb.box(0.14, 0.152, -0.235, 0.10, 0.20, 0.52, m_soot)
    mb.box(0.428, 0.44, -0.235, 0.10, 0.20, 0.52, m_soot)
    # 灶膛口铸铁框
    for x0, x1, z0, z1 in [
        (0.10, 0.48, 0.50, 0.545),
        (0.10, 0.48, 0.175, 0.22),
        (0.10, 0.145, 0.175, 0.545),
        (0.435, 0.48, 0.175, 0.545),
    ]:
        mb.box(x0, x1, -0.258, -0.24, z0, z1, m_iron)
    # 灶膛内未熄余烬堆（黑煤渣垫底 + 煤缝间暗红余烬）
    mb.icosphere((0.29, -0.06, 0.225), 0.115, m_coal, subdiv=2, scale=(1.15, 1.30, 0.40), jitter=0.18, rng=rng)
    for cx, cy, cz, rr in [
        (0.22, -0.16, 0.245, 0.034),
        (0.36, -0.14, 0.242, 0.036),
        (0.30, -0.03, 0.258, 0.032),
        (0.25, -0.21, 0.236, 0.028),
        (0.34, -0.20, 0.234, 0.030),
        (0.19, -0.06, 0.250, 0.030),
        (0.39, -0.05, 0.248, 0.030),
    ]:
        mb.icosphere((cx, cy, cz), rr, m_ember, subdiv=1, jitter=0.30, rng=rng)
    for cx, cy, cz, rr in [
        (0.27, -0.11, 0.252, 0.046),
        (0.32, -0.16, 0.246, 0.042),
        (0.22, -0.09, 0.248, 0.040),
        (0.37, -0.10, 0.246, 0.042),
    ]:
        mb.icosphere((cx, cy, cz), rr, m_coal, subdiv=1, jitter=0.28, rng=rng)
    # 台面压顶 + 灶圈
    mb.box(-0.10, 0.69, -0.27, 0.27, 0.74, 0.80, m_cement)
    mb.cyl((0.30, 0.02, 0.806), "z", 0.16, 0.012, m_iron, segs=16)

    # 左侧塌陷生锈铸铁蜂窝煤炉膛
    tilt = (math.radians(15.0), math.radians(-9.0), 0.0)
    Rm = Euler(tilt, "XYZ").to_matrix()
    c_st = Vector((-0.40, 0.01, 0.30))
    mb.cyl(c_st, Rm.to_4x4(), 0.19, 0.40, m_iron, segs=16)
    top_c = c_st + Rm @ Vector((0.0, 0.0, 0.20))
    mb.cyl(top_c, Rm.to_4x4(), 0.205, 0.028, m_iron, segs=16)
    top_e = top_c + Rm @ Vector((0.0, 0.0, 0.012))
    mb.sphere(top_e, 0.155, m_coal, u_segs=12, v_segs=6, scale=(1.0, 1.0, 0.16), rot=tilt, jitter=0.05, rng=rng)
    for k in range(6):
        a = k * 2.0 * math.pi / 6.0 + 0.4
        p = top_e + Rm @ Vector((0.085 * math.cos(a), 0.085 * math.sin(a), 0.016))
        mb.icosphere(tuple(p), 0.030, m_ember, subdiv=1, jitter=0.30, rng=rng)
    for k in range(5):
        a = k * 2.0 * math.pi / 5.0 + 0.9
        p = top_e + Rm @ Vector((0.050 * math.cos(a), 0.050 * math.sin(a), 0.022))
        mb.icosphere(tuple(p), 0.036, m_coal, subdiv=1, jitter=0.28, rng=rng)
    mb.icosphere(tuple(top_e + Rm @ Vector((0.0, 0.0, 0.030))), 0.030, m_ember, subdiv=1, jitter=0.30, rng=rng)
    # 崩落的炉门与炉箍
    mb.box(-0.60, -0.38, -0.245, -0.225, 0.095, 0.30, m_iron, rot=(math.radians(-62.0), 0.0, math.radians(12.0)), pivot=(-0.49, -0.235, 0.10))
    hoop = [(-0.40 + 0.205 * math.cos(a), 0.02 + 0.205 * math.sin(a), 0.10) for a in np.linspace(0.35, 4.55, 10)]
    mb.tube_path(hoop, 0.012, m_iron, segs=6)
    # 散落蜂窝煤
    mb.cyl((-0.61, -0.19, 0.128), "z", 0.058, 0.075, m_coal, segs=12)
    mb.cyl((-0.50, 0.21, 0.125), "x", 0.058, 0.075, m_coal, segs=12)

    # 斜扣熏黑铝锅
    R_pot = Euler((math.radians(-9.0), math.radians(8.0), 0.0), "XYZ").to_matrix()
    pot_prof = [
        (0.112, 0.0),
        (0.124, 0.012),
        (0.134, 0.105),
        (0.142, 0.115),
        (0.142, 0.124),
        (0.128, 0.124),
        (0.121, 0.022),
        (0.02, 0.022),
    ]
    mb.lathe((0.30, 0.02, 0.812), pot_prof, m_alu, segs=16, axis=R_pot, cap_bot=True, cap_top=True)
    # 焦化汤勺
    mb.sphere((0.33, 0.03, 0.862), 0.045, m_alu, u_segs=12, v_segs=8, scale=(1.0, 1.0, 0.55))
    mb.tube_path([(0.33, 0.03, 0.868), (0.26, -0.01, 0.900), (0.17, -0.08, 0.945), (0.08, -0.14, 0.975)], 0.008, m_alu, segs=6)

    # 后背墙烧熔碳化的旧木电线槽板
    mb.box(0.00, 0.64, 0.238, 0.266, 0.80, 1.12, m_char)
    mb.box(-0.07, 0.05, 0.240, 0.264, 0.84, 1.08, m_char, rot=(0.0, math.radians(-16.0), 0.0), pivot=(0.0, 0.25, 0.86))
    mb.icosphere((0.02, 0.252, 0.87), 0.07, m_soot, subdiv=1, scale=(1.4, 0.35, 1.0), jitter=0.30, rng=rng)
    for ix in (0.14, 0.34, 0.54):
        mb.cyl((ix, 0.226, 1.03), "y", 0.022, 0.026, m_porcelain, segs=10)
    mb.cyl((0.32, 0.220, 1.085), "x", 0.017, 0.60, m_iron, segs=8)
    # 垂坠焦黑扭曲电线束
    for k in range(3):
        pts = []
        for i in range(9):
            t = i / 8.0
            ang = t * 8.0 + k * 2.094
            pts.append(
                (
                    0.16 + 0.012 * math.cos(ang) + 0.16 * t,
                    0.205 - 0.07 * t + 0.012 * math.sin(ang),
                    1.02 - 0.20 * t - 0.06 * math.sin(t * math.pi),
                )
            )
        mb.tube_path(pts, 0.006, m_soot, segs=6)
    mb.tube_path([(-0.02, 0.236, 1.02), (-0.05, 0.222, 0.95), (-0.04, 0.212, 0.88), (-0.01, 0.200, 0.83)], 0.007, m_soot, segs=6)
    return finish(mb, "prop_603_burnt_stove_90s")


# =============================================================================
# 4. 道具 2: 水表控制室 90 年代多路镀锌水管总排架
# =============================================================================
def build_6f_water_manifold(blockout=False):
    cbc, cr, cnrm = gen_wet_concrete_tex("6F_WetConcrete", 6041)
    m_conc = pbr("MAT_6F_WetConcrete", rough=0.70, bc=cbc, rimg=cr, nimg=cnrm, nstrength=0.90)
    gbc, gr, gnrm = gen_rusted_metal("6F_GalvPipe", 6042, (0.46, 0.48, 0.47), rust_col=(0.30, 0.16, 0.08), rust_amt=0.30)
    m_galv = pbr("MAT_6F_GalvPipe", rough=0.52, metal=0.72, bc=gbc, rimg=gr, nimg=gnrm, nstrength=0.70)
    dbc, dr, dnrm = gen_water_dial_tex("6F_MeterDial", 6043)
    m_dial = pbr("MAT_6F_MeterDial", rough=0.18, bc=dbc, rimg=dr, nimg=dnrm, nstrength=0.40)
    m_cast = pbr("MAT_6F_MeterCast", (0.22, 0.30, 0.38), rough=0.55, metal=0.55)
    m_brass = pbr("MAT_6F_BrassValve", (0.58, 0.42, 0.16), rough=0.42, metal=0.88)
    m_red = pbr("MAT_6F_ValveRed", (0.27, 0.035, 0.03), rough=0.78)
    m_water = pbr("MAT_6F_StandingWater", (0.05, 0.055, 0.05), rough=0.08)
    m_alkali = pbr("MAT_6F_AlkaliCrust", (0.52, 0.51, 0.46), rough=0.92)

    rng = np.random.default_rng(6041)
    mb = MB([])
    # 湿渍混凝土底座 + 积水
    mb.box(-0.64, 0.64, -0.20, 0.20, 0.0, 0.12, m_conc)
    mb.box(-0.61, 0.61, -0.18, 0.17, 0.12, 0.127, m_water)
    # 贴背角钢支架
    for sx in (-1.0, 1.0):
        mb.box(sx * 0.58 - 0.022, sx * 0.58 + 0.022, 0.10, 0.165, 0.12, 1.40, m_galv)
    for zb in (0.44, 0.86, 1.28):
        mb.box(-0.60, 0.60, 0.05, 0.16, zb - 0.018, zb + 0.018, m_galv)
    # 上下两道镀锌横管 + 法兰
    for zb in (0.44, 1.28):
        mb.cyl((0.0, 0.02, zb), "x", 0.042, 1.24, m_galv, segs=14)
        for sx in (-1.0, 1.0):
            mb.cyl((sx * 0.60, 0.02, zb), "x", 0.066, 0.032, m_galv, segs=12)
    # 4 路竖向分支进出水管 + 机械水表 + 截止阀
    for x in (-0.42, -0.14, 0.14, 0.42):
        mb.cyl((x, 0.02, 0.86), "z", 0.026, 0.84, m_galv, segs=10)
        mb.cyl((x, 0.02, 0.28), "z", 0.026, 0.32, m_galv, segs=10)
        mb.cyl((x, 0.02, 0.50), "z", 0.038, 0.036, m_galv, segs=6)
        mb.cyl((x, 0.02, 1.22), "z", 0.038, 0.036, m_galv, segs=6)
        # 蓝灰铸铁壳水表 + 白色玻璃刻度表盘
        mb.cyl((x, 0.02, 0.86), "z", 0.052, 0.13, m_cast, segs=12)
        mb.cyl((x, -0.035, 0.86), "y", 0.058, 0.07, m_cast, segs=14)
        mb.disc_uv((x, -0.0715, 0.86), 0.050, m_dial, segs=18, axis="-y")
        # 铜质阀体 + 红漆手轮
        mb.sphere((x, 0.02, 0.60), 0.046, m_brass, u_segs=12, v_segs=8)
        mb.cyl((x, -0.025, 0.60), "y", 0.026, 0.06, m_brass, segs=10)
        mb.cyl((x, -0.060, 0.60), "y", 0.062, 0.014, m_red, segs=14)
        mb.cyl((x, -0.072, 0.60), "y", 0.018, 0.022, m_red, segs=8)
        # 底部积水碱渍
        mb.icosphere((x, 0.02, 0.135), 0.065, m_alkali, subdiv=1, scale=(1.25, 1.25, 0.22), jitter=0.30, rng=rng)
    return finish(mb, "prop_6f_water_manifold_90s")


# =============================================================================
# 5. 道具 3: 404 室终极焦黑遗物桌（收音机 + 抄表夹板 + 红绣花布鞋）
# =============================================================================
def build_404_burnt_shrine(blockout=False):
    wbc, wr, wnrm = gen_charred_wood_tex("404_ShrineWood", 4051, char_amt=0.80)
    m_wood = pbr("MAT_404_CharredWood", rough=0.88, bc=wbc, rimg=wr, nimg=wnrm, nstrength=1.0)
    rbc, rr, rnrm = gen_peeling_wood("404_RadioCase", 4052, (0.13, 0.07, 0.03), (0.24, 0.13, 0.06), (0.34, 0.22, 0.12), peel_amt=0.24, damp_bot=False)
    m_case = pbr("MAT_404_RadioCase", rough=0.55, bc=rbc, rimg=rr, nimg=rnrm, nstrength=0.60)
    gbc, gr, gnrm = gen_grille_cloth_tex("404_RadioGrille", 4053)
    m_grille = pbr("MAT_404_RadioGrille", rough=0.92, bc=gbc, rimg=gr, nimg=gnrm, nstrength=0.90)
    dbc, dr, dnrm = gen_radio_dial_tex("404_RadioDial", 4054)
    m_dial = pbr(
        "MAT_404_RadioDial",
        rough=0.22,
        bc=dbc,
        rimg=dr,
        nimg=dnrm,
        nstrength=0.30,
        emit=(0.88, 0.16, 0.10),
        emit_str=1.35,
    )
    pbc, pr, pnrm = gen_paper_seal_tex("404_MeterPaper", 4055)
    m_paper = pbr("MAT_404_MeterPaper", rough=0.88, bc=pbc, rimg=pr, nimg=pnrm, nstrength=0.70)
    sbc, sr, snrm = gen_shoe_embroidery_tex("404_RedShoes", 4056)
    m_shoe = pbr("MAT_404_RedShoes", rough=0.86, bc=sbc, rimg=sr, nimg=snrm, nstrength=0.80)
    m_sole = pbr("MAT_404_ShoeSole", (0.80, 0.78, 0.72), rough=0.82)
    m_metal = pbr("MAT_404_Chrome", (0.62, 0.62, 0.60), rough=0.32, metal=0.92)
    m_soot = pbr("MAT_404_SootBlack", (0.02, 0.019, 0.018), rough=0.95)
    abc, ar, anrm, _aem = gen_burnt_ash("404_TableAsh", 4057, with_embers=False)
    m_ash = pbr("MAT_404_TableAsh", rough=0.96, bc=abc, rimg=ar, nimg=anrm, nstrength=0.90)

    rng = np.random.default_rng(4051)
    mb = MB([])

    # 炭化开裂老木方桌：桌面 + 桌枨 + 四腿
    mb.box(-0.53, 0.53, -0.22, 0.34, 0.68, 0.72, m_wood)
    mb.box(-0.48, 0.48, -0.19, -0.16, 0.56, 0.68, m_wood)
    mb.box(-0.48, 0.48, 0.28, 0.31, 0.56, 0.68, m_wood)
    mb.box(-0.50, -0.47, -0.16, 0.28, 0.56, 0.68, m_wood)
    mb.box(0.47, 0.50, -0.16, 0.28, 0.56, 0.68, m_wood)
    for lx, ly in [(-0.50, -0.20), (0.445, -0.20), (-0.50, 0.265), (0.445, 0.265)]:
        mb.box(lx, lx + 0.055, ly, ly + 0.055, 0.0, 0.68, m_wood)
    mb.box(-0.445, 0.445, -0.185, -0.16, 0.14, 0.175, m_wood)
    mb.box(-0.445, 0.445, 0.275, 0.30, 0.14, 0.175, m_wood)
    mb.box(-0.485, -0.46, -0.145, 0.265, 0.20, 0.235, m_wood)
    mb.box(0.46, 0.485, -0.145, 0.265, 0.20, 0.235, m_wood)
    # 焦边剥落桌角 + 掉落焦块
    mb.box(0.44, 0.56, -0.26, -0.14, 0.675, 0.725, m_soot, rot=(0.0, 0.0, math.radians(45.0)), pivot=(0.50, -0.19, 0.70))
    mb.box(0.50, 0.58, -0.30, -0.24, 0.0, 0.03, m_soot, rot=(0.0, 0.0, math.radians(24.0)), pivot=(0.54, -0.27, 0.0))

    # 1999 复古戏曲木壳收音机（桌面左侧）
    mb.box(-0.47, -0.15, 0.02, 0.17, 0.72, 0.925, m_case)
    mb.box(-0.455, -0.165, 0.012, 0.02, 0.735, 0.91, m_case)
    mb.decal_quad((-0.45, 0.0115, 0.745), (-0.29, 0.0115, 0.745), (-0.29, 0.0115, 0.905), (-0.45, 0.0115, 0.905), m_grille)
    mb.decal_quad((-0.275, 0.0115, 0.835), (-0.175, 0.0115, 0.835), (-0.175, 0.0115, 0.900), (-0.275, 0.0115, 0.900), m_dial)
    mb.cyl((-0.245, 0.006, 0.775), "y", 0.022, 0.022, m_metal, segs=12)
    mb.cyl((-0.195, 0.006, 0.775), "y", 0.016, 0.022, m_metal, segs=10)
    mb.box(-0.36, -0.26, 0.09, 0.11, 0.925, 0.94, m_case)
    mb.cyl((-0.44, 0.15, 0.930), "z", 0.012, 0.012, m_metal, segs=8)
    mb.tube_path([(-0.44, 0.15, 0.932), (-0.36, 0.16, 0.975), (-0.26, 0.17, 1.005)], 0.004, m_metal, segs=6)

    # 焦边老木抄表夹板（桌面右侧）+ 烧焦泛黄红印章纸页
    clip_rot = (0.0, 0.0, math.radians(-7.0))
    clip_piv = (0.22, 0.01, 0.72)
    mb.box(0.08, 0.36, -0.17, 0.19, 0.72, 0.735, m_wood, rot=clip_rot, pivot=clip_piv)
    bl, br, tr_, tl = xform([(0.10, -0.15, 0.7365), (0.34, -0.15, 0.7365), (0.34, 0.16, 0.7365), (0.10, 0.16, 0.7365)], clip_piv, clip_rot)
    mb.decal_quad(bl, br, tr_, tl, m_paper)
    mb.box(0.17, 0.27, 0.15, 0.19, 0.736, 0.752, m_metal, rot=clip_rot, pivot=clip_piv)

    # 桌面残灰与焦纸屑
    mb.icosphere((-0.02, 0.07, 0.726), 0.075, m_ash, subdiv=1, scale=(1.4, 1.2, 0.28), jitter=0.25, rng=rng)
    mb.box(-0.09, -0.03, -0.10, -0.05, 0.721, 0.724, m_soot, rot=(0.0, 0.0, math.radians(33.0)), pivot=(-0.06, -0.08, 0.72))

    # 桌前地面齐整摆放的 90 年代暗红绣花布鞋（鞋尖朝向门口 -Y）
    def shoe(cx, cy, rotz):
        ca, sa = math.cos(rotz), math.sin(rotz)

        def P(dx, dy, dz):
            return (cx + dx * ca - dy * sa, cy + dx * sa + dy * ca, dz)

        mb.sphere(P(0.0, 0.0, 0.012), 1.0, m_sole, u_segs=12, v_segs=6, scale=(0.046, 0.118, 0.012), rot=(0.0, 0.0, rotz))
        mb.sphere(P(0.0, 0.005, 0.030), 1.0, m_shoe, u_segs=12, v_segs=8, scale=(0.044, 0.108, 0.030), rot=(0.0, 0.0, rotz))
        mb.sphere(P(0.0, -0.105, 0.034), 1.0, m_shoe, u_segs=10, v_segs=6, scale=(0.030, 0.030, 0.022), rot=(0.0, 0.0, rotz))
        mb.sphere(P(0.0, 0.035, 0.052), 1.0, m_soot, u_segs=10, v_segs=6, scale=(0.032, 0.055, 0.010), rot=(0.0, 0.0, rotz))

    shoe(0.06, -0.385, math.radians(5.0))
    shoe(0.17, -0.355, math.radians(-8.0))
    return finish(mb, "prop_404_burnt_shrine_90s")


# =============================================================================
# 6. 道具 4: 404 室过火扭曲熏黑钢丝铁架单人床
# =============================================================================
def build_404_charred_bed(blockout=False):
    ibc, ir, inrm = gen_rusted_metal("404_BedFrame", 4061, (0.16, 0.17, 0.18), rust_amt=0.58)
    m_frame = pbr("MAT_404_BedFrame", rough=0.78, metal=0.60, bc=ibc, rimg=ir, nimg=inrm, nstrength=0.90)
    mbc, mr, mnrm = gen_charred_mattress_tex("404_Mattress", 4062)
    m_matt = pbr("MAT_404_CharredMattress", rough=0.94, bc=mbc, rimg=mr, nimg=mnrm, nstrength=1.0)
    cbc, cr, cnrm = gen_crepe_paper("404_CharredRag", 4063, (0.13, 0.11, 0.10), grime_amt=0.55, wrinkle=True)
    m_rag = pbr("MAT_404_CharredRag", rough=0.95, bc=cbc, rimg=cr, nimg=cnrm, nstrength=0.90)
    m_cotton = pbr("MAT_404_BurntCotton", (0.34, 0.32, 0.30), rough=0.96)
    m_soot = pbr("MAT_404_BedSoot", (0.02, 0.019, 0.018), rough=0.95)

    rng = np.random.default_rng(4061)
    mb = MB([])

    # 床头弯管栏杆（略向内塌斜）
    head = [
        (-0.90, -0.40, 0.0),
        (-0.90, -0.40, 0.30),
        (-0.885, -0.40, 0.55),
        (-0.86, -0.30, 0.72),
        (-0.845, -0.10, 0.80),
        (-0.845, 0.10, 0.80),
        (-0.86, 0.30, 0.72),
        (-0.885, 0.40, 0.55),
        (-0.90, 0.40, 0.30),
        (-0.90, 0.40, 0.0),
    ]
    mb.tube_path(head, 0.020, m_frame, segs=8)
    # 床尾弯管栏杆（更向内塌斜）
    foot = [
        (0.90, -0.40, 0.0),
        (0.90, -0.40, 0.28),
        (0.88, -0.40, 0.42),
        (0.845, -0.30, 0.55),
        (0.83, -0.10, 0.60),
        (0.83, 0.10, 0.60),
        (0.845, 0.30, 0.55),
        (0.88, 0.40, 0.42),
        (0.90, 0.40, 0.28),
        (0.90, 0.40, 0.0),
    ]
    mb.tube_path(foot, 0.020, m_frame, segs=8)
    # 床头 / 床尾横档与竖栏
    mb.tube_path([(-0.90, -0.40, 0.30), (-0.90, 0.40, 0.30)], 0.014, m_frame, segs=6)
    mb.tube_path([(0.90, -0.40, 0.28), (0.90, 0.40, 0.28)], 0.014, m_frame, segs=6)
    for by, top_x, top_z in [(-0.20, -0.852, 0.775), (0.0, -0.845, 0.80), (0.20, -0.852, 0.775)]:
        mb.tube_path([(-0.90, by, 0.30), (top_x, by, top_z)], 0.010, m_frame, segs=6)
    for by, top_x, top_z in [(-0.20, 0.838, 0.585), (0.0, 0.83, 0.60), (0.20, 0.838, 0.585)]:
        mb.tube_path([(0.90, by, 0.28), (top_x, by, top_z)], 0.010, m_frame, segs=6)
    # 床框侧梁 + 横向撑条 + 钢丝网
    for sy in (-1.0, 1.0):
        mb.tube_path([(-0.90, sy * 0.40, 0.30), (0.90, sy * 0.40, 0.28)], 0.016, m_frame, segs=6)
    for sx in (-0.60, -0.30, 0.0, 0.30, 0.60):
        mb.box(sx - 0.03, sx + 0.03, -0.40, 0.40, 0.282, 0.298, m_frame)
    for wy in (-0.20, 0.0, 0.20):
        mb.box(-0.88, 0.88, wy - 0.004, wy + 0.004, 0.298, 0.304, m_frame)

    # 塌陷炭化棕榈床垫（中部下陷 + 两处焦坑）
    def matt_top(x, y):
        z = 0.405
        z -= 0.055 * math.exp(-((x - 0.05) / 0.55) ** 2) * math.exp(-(y / 0.42) ** 2)
        z -= 0.085 * math.exp(-((x - 0.42) / 0.20) ** 2 - ((y - 0.06) / 0.22) ** 2)
        z -= 0.060 * math.exp(-((x + 0.34) / 0.18) ** 2 - ((y + 0.10) / 0.20) ** 2)
        z += 0.018 * (abs(x) / 0.86) ** 3
        return z

    grid_slab(mb, -0.86, 0.86, -0.38, 0.38, 12, 6, matt_top, 0.10, m_matt, zbot_min=0.30)
    for px, py, pr in [(0.42, 0.06, 0.11), (-0.34, -0.10, 0.09)]:
        zt = matt_top(px, py)
        mb.icosphere((px, py, zt - 0.010), pr * 1.45, m_soot, subdiv=2, scale=(1.15, 1.0, 0.14), jitter=0.30, rng=rng)
        mb.icosphere((px, py, zt + 0.006), pr * 0.62, m_cotton, subdiv=2, scale=(1.2, 1.0, 0.55), jitter=0.55, rng=rng)
        for k in range(5):
            a = k * 1.7 + px * 3.0
            mb.icosphere(
                (px + pr * 0.62 * math.cos(a), py + pr * 0.55 * math.sin(a), zt + 0.010),
                pr * 0.34,
                m_cotton,
                subdiv=1,
                scale=(1.25, 1.0, 0.40),
                jitter=0.45,
                rng=rng,
            )

    # 床脚搭落的一角焦黑碎布
    mb.box(0.56, 0.86, 0.02, 0.34, 0.408, 0.418, m_rag, rot=(0.0, math.radians(-2.0), math.radians(8.0)), pivot=(0.71, 0.18, 0.41))
    mb.box(0.84, 0.925, 0.05, 0.31, 0.370, 0.380, m_rag, rot=(0.0, math.radians(38.0), 0.0), pivot=(0.86, 0.18, 0.40))
    mb.box(0.905, 0.913, 0.08, 0.28, 0.12, 0.36, m_rag, rot=(0.0, math.radians(-4.0), 0.0), pivot=(0.91, 0.18, 0.36))
    return finish(mb, "prop_404_charred_bed_90s")


# =============================================================================
# 7. 导出 / 校验 / 2x2 棚拍合成
# =============================================================================
def read_glb_json(path):
    with open(path, "rb") as f:
        magic, _ver, _length = struct.unpack("<III", f.read(12))
        assert magic == 0x46546C67, f"{path}: not a GLB"
        clen, ctype = struct.unpack("<II", f.read(8))
        assert ctype == 0x4E4F534A, f"{path}: first chunk is not JSON"
        return json.loads(f.read(clen).decode("utf-8"))


def stamp_panel(img, name, dims_txt):
    w = img.shape[1]
    h = img.shape[0]
    fill_rect_top(img, 0, 0, w, 30, [0.02, 0.02, 0.025], alpha=0.74)
    draw_text_5x7(img, name, 8, 8, 2, [0.94, 0.92, 0.84])
    fill_rect_top(img, 0, h - 32, w, h, [0.02, 0.02, 0.025], alpha=0.74)
    draw_text_5x7(img, dims_txt, 8, h - 22, 2, [0.86, 0.84, 0.76])


def main():
    args = parse_cli_args()
    if args["blockout"]:
        print("NOTE: build_floor6_props_90s.py 仅支持终版 PBR 导出，忽略 --blockout")

    specs = [
        (
            "prop_603_burnt_stove_90s",
            "1 603 BURNT STOVE",
            build_603_burnt_stove,
            (1.42, 1.18, 0.62),
            dict(cam_loc=(1.25, -2.35, 1.25), target=(0.0, 0.0, 0.52), floor_z=0.0, wall_y=0.34, key_e=280.0),
        ),
        (
            "prop_6f_water_manifold_90s",
            "2 6F WATER MANIFOLD",
            build_6f_water_manifold,
            (1.32, 1.46, 0.46),
            dict(cam_loc=(1.05, -2.55, 1.30), target=(0.0, 0.0, 0.70), floor_z=0.0, wall_y=0.26, key_e=280.0),
        ),
        (
            "prop_404_burnt_shrine_90s",
            "3 404 BURNT SHRINE",
            build_404_burnt_shrine,
            (1.18, 1.02, 0.86),
            dict(cam_loc=(1.15, -2.10, 1.25), target=(0.0, 0.0, 0.46), floor_z=0.0, wall_y=0.48, key_e=290.0),
        ),
        (
            "prop_404_charred_bed_90s",
            "4 404 CHARRED BED",
            build_404_charred_bed,
            (1.96, 0.84, 0.92),
            dict(cam_loc=(1.75, -2.35, 1.35), target=(0.0, 0.0, 0.34), floor_z=0.0, wall_y=0.50, key_e=280.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f6_")
    panel_paths, reports = [], []
    for prop_name, label, builder, max_dims, cam_cfg in specs:
        clear_scene()
        objs = builder()
        tris = count_tris(objs)
        glb_name = f"{prop_name}.glb"
        out_glb = os.path.join(MODELS_DIR, glb_name)
        size_b, jpeg_q = export_glb_sized(objs, out_glb, max_kb=430, min_q=50)
        vmin, vmax, vsize = inspect_glb_bbox_yup(out_glb)
        assert abs(vmin[1]) < 0.002, f"{glb_name}: minY must be 0.0, got {vmin[1]}"
        assert abs(vmin[0] + vmax[0]) < 0.003, f"{glb_name}: X not centered ({vmin[0]}..{vmax[0]})"
        assert abs(vmin[2] + vmax[2]) < 0.003, f"{glb_name}: Z not centered ({vmin[2]}..{vmax[2]})"
        assert vsize[0] <= max_dims[0] + 0.002, f"{glb_name}: W={vsize[0]:.3f} > {max_dims[0]}"
        assert vsize[1] <= max_dims[1] + 0.002, f"{glb_name}: H={vsize[1]:.3f} > {max_dims[1]}"
        assert vsize[2] <= max_dims[2] + 0.002, f"{glb_name}: D={vsize[2]:.3f} > {max_dims[2]}"
        assert size_b < 460800, f"{glb_name}: size {size_b}B exceeds 450KB"
        reports.append((glb_name, label, tris, size_b, jpeg_q, vmin, vmax, vsize))
        print(
            f"GLB_OK {glb_name} | size={size_b / 1024:.1f}KB ({size_b}B) | tris={tris} | q={jpeg_q} "
            f"| ThreeJS_size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | minY={vmin[1]:.3f}"
        )
        p_png = os.path.join(tmp_dir, f"{prop_name}.png")
        render_asset_panel(p_png, **cam_cfg)
        panel_paths.append(p_png)

    # 材质名硬校验（glTF JSON）
    must_have = {
        "prop_603_burnt_stove_90s.glb": ["MAT_603_BurntEmber"],
        "prop_404_burnt_shrine_90s.glb": ["MAT_404_RadioDial", "MAT_404_RedShoes"],
    }
    for glb_name, mats in must_have.items():
        js = read_glb_json(os.path.join(MODELS_DIR, glb_name))
        names = {m.get("name") for m in js.get("materials", [])}
        for mn in mats:
            assert mn in names, f"{glb_name}: missing material {mn}"
        print(f"MAT_OK {glb_name} | materials={sorted(names)}")

    # 2x2 棚拍合成（每格 640x480，标注名称 / 尺寸 / KB / 面数）
    imgs = []
    for (glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize), p_png in zip(reports, panel_paths):
        img = load_png_rgb(p_png)
        dims_txt = f"W{vsize[0]:.2f} H{vsize[1]:.2f} D{vsize[2]:.2f}  {size_b // 1024}KB  TRIS {tris}"
        stamp_panel(img, label, dims_txt)
        imgs.append(img)
    top_row = np.concatenate([imgs[0], imgs[1]], axis=1)
    bot_row = np.concatenate([imgs[2], imgs[3]], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    h, w = comp.shape[:2]
    out = bpy.data.images.new("floor6_props_preview", w, h, alpha=False)
    rgba = np.concatenate([np.clip(comp, 0.0, 1.0).astype(np.float32), np.ones((h, w, 1), np.float32)], axis=-1)
    out.pixels.foreach_set(rgba.ravel())
    out.update()
    out.filepath_raw = PREVIEW_OUT
    out.file_format = "PNG"
    out.save()
    print(f"PREVIEW_OK {PREVIEW_OUT} | {w}x{h}")

    # 末尾终检：4 件 GLB 体积 / minY / 居中 / 材质名
    for glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize in reports:
        p = os.path.join(MODELS_DIR, glb_name)
        js = read_glb_json(p)
        vmin, vmax, vsize2 = inspect_glb_bbox_yup(p)
        assert os.path.getsize(p) < 460800, f"{glb_name}: >=450KB"
        assert abs(vmin[1]) < 0.002, f"{glb_name}: minY={vmin[1]}"
        assert len(js.get("materials", [])) > 0, f"{glb_name}: no materials"
        print(f"FINAL_OK {glb_name} | {size_b / 1024:.1f}KB | tris={tris} | minY={vmin[1]:.3f} | mats={len(js['materials'])}")
    print("ALL_FLOOR6_PROPS_OK")


if __name__ == "__main__":
    main()
