"""1990 年代《幸福里 404》七楼 (7F) 5 件专属 PBR 场景道具套件（Blender 4.5.17 无头脚本）。

依赖 build_floor4_props_90s.py 的程序化贴图 / 几何构建器 / GLB 导出 / 棚拍工具（零 PIL 依赖）。
坐标：Blender 内模型正面朝 -Y、Z 为高度（导出 glTF Y-up 后即 Three.js 正面 +Z），
      normalize_ground_center 保证 minY == 0.000、X/Z 居中。

5 件 7F 专属道具规格（glTF Y-up: W x H x D）：
  1. public/models/prop_7f_water_tank_pump_90s.glb   (<=1.52 x 1.88 x 0.96) 电梯水箱机房锈蚀镀锌铆钉高位水箱+增压水泵+锈红手轮阀门
  2. public/models/prop_7f_drying_rack_90s.glb       (<=1.56 x 1.76 x 0.54) 7F 旧物晾晒棚锈铁管/毛竹晾衣架+湿透深蓝工装外套+雨渍旧白被单
  3. public/models/prop_7f_master_console_90s.glb    (<=1.58 x 1.32 x 0.66) 终局总配电室灰绿烤漆斜面板高压配电控制台（英雄道具）
  4. public/models/prop_7f_roof_ac_unit_90s.glb      (<=1.12 x 1.18 x 0.86) 屋面水泥砂浆排风烟道墩+镀锌百叶防雨风帽+黑色橡胶电缆圈
  5. public/models/prop_7f_roof_antenna_junk_90s.glb (<=0.96 x 1.95 x 0.74) 歪斜鱼骨电视天线架+开裂水泥配重墩+掉瓷搪瓷盆+红砖

运行命令（Windows PowerShell）：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor7_props_90s.py"
"""

import json
import math
import os
import struct
import sys
import tempfile

import bmesh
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
    gen_cardboard_tex,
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
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor7_props_preview.png")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)


# =============================================================================
# 1. 7F 专属程序化贴图（纯 NumPy，零 PIL）
# =============================================================================
def gen_dial_tex(name_prefix, seed, needle_deg=30.0, unit="V"):
    """配电室老式圆白指针表盘（黑胶木边框 + 泛黄刻度盘 + 指针）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 6, 6, 4, rng)
    f2 = fbm(n, 30, 30, 3, rng)
    bc = np.zeros((n, n, 3), np.float32)
    bc[:] = np.array([0.035, 0.035, 0.035], np.float32) * (0.8 + 0.5 * f1)[..., None]
    c = n * 0.5
    draw_circle_top(bc, c, c, n * 0.46, [0.02, 0.02, 0.02])
    face = np.array([0.84, 0.81, 0.70], np.float32) * (0.90 + 0.14 * f1)[..., None]
    face = mix(face, np.array([0.62, 0.55, 0.38], np.float32), np.clip((f2 - 0.62) * 2.4, 0.0, 0.5))
    # 泛黄表盘圆面
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    d = np.hypot(xx - c, (n - 1) - yy - c)
    mask = d <= n * 0.40
    bc[mask] = face[mask]
    # 刻度弧（-60°..+60°，0° 朝上）
    for k in range(13):
        a = math.radians(-60.0 + k * 10.0)
        r0 = n * (0.30 if k % 3 else 0.26)
        r1 = n * 0.37
        x0, y0 = c + math.sin(a) * r0, c + math.cos(a) * r0
        x1, y1 = c + math.sin(a) * r1, c + math.cos(a) * r1
        draw_line_top(bc, x0, y0, x1, y1, [0.08, 0.07, 0.06], thickness=3.0 if k % 3 else 5.0)
    # 红色警戒弧
    for k in range(4):
        a = math.radians(30.0 + k * 10.0)
        x0, y0 = c + math.sin(a) * n * 0.385, c + math.cos(a) * n * 0.385
        a2 = math.radians(40.0 + k * 10.0)
        x1, y1 = c + math.sin(a2) * n * 0.385, c + math.cos(a2) * n * 0.385
        draw_line_top(bc, x0, y0, x1, y1, [0.62, 0.10, 0.06], thickness=6.0)
    # 指针
    an = math.radians(needle_deg)
    draw_line_top(
        bc,
        c - math.sin(an) * n * 0.06,
        c - math.cos(an) * n * 0.06,
        c + math.sin(an) * n * 0.33,
        c + math.cos(an) * n * 0.33,
        [0.07, 0.06, 0.05],
        thickness=5.0,
    )
    draw_circle_top(bc, c, c, n * 0.035, [0.05, 0.05, 0.05])
    draw_text_5x7(bc, unit, int(c - n * 0.04), int(c + n * 0.16), 4, [0.10, 0.09, 0.08])
    # 玻璃反光带
    glass = np.clip((xx * 0.6 + (n - 1 - yy) * 0.8) / n - 0.52, 0.0, 1.0) * mask
    bc = mix(bc, np.array([0.92, 0.94, 0.96], np.float32), np.clip(glass * 0.22, 0.0, 0.2))
    h = 0.5 + 0.25 * f2 * (~mask) + 0.05 * f1
    r = np.where(mask, 0.18 + 0.10 * f2, 0.55 + 0.20 * f1).astype(np.float32)
    nrm = normal_from_height(h.astype(np.float32), 1.4)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_blueprint_tex(name_prefix, seed):
    """台面摊开的泛黄手绘楼层电路蓝图（蓝格线 + 深蓝走线 + 红铅笔圈注）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 5, 5, 4, rng)
    f2 = fbm(n, 28, 28, 3, rng)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    paper = np.array([0.80, 0.73, 0.52], np.float32) * (0.86 + 0.20 * f1)[..., None]
    # 受潮水渍与折痕
    stain = np.clip((f1 - 0.55) * 2.6, 0.0, 1.0)
    paper = mix(paper, np.array([0.52, 0.42, 0.24], np.float32), stain * 0.45)
    crease = np.clip(1.0 - np.abs(xx - 0.5) * 60.0, 0.0, 1.0) + np.clip(1.0 - np.abs(yy - 0.48) * 60.0, 0.0, 1.0)
    paper = mix(paper, np.array([0.42, 0.34, 0.20], np.float32), np.clip(crease, 0.0, 1.0) * 0.35)
    bc = paper.copy()
    # 蓝格线
    for k in range(1, 12):
        p = k * n / 12.0
        draw_line_top(bc, p, 0, p, n, [0.16, 0.26, 0.52], thickness=1.6, alpha=0.45)
        draw_line_top(bc, 0, p, n, p, [0.16, 0.26, 0.52], thickness=1.6, alpha=0.45)
    # 楼层轮廓与电路线
    draw_line_top(bc, n * 0.10, n * 0.14, n * 0.90, n * 0.14, [0.08, 0.14, 0.36], thickness=4.0)
    draw_line_top(bc, n * 0.90, n * 0.14, n * 0.90, n * 0.86, [0.08, 0.14, 0.36], thickness=4.0)
    draw_line_top(bc, n * 0.90, n * 0.86, n * 0.10, n * 0.86, [0.08, 0.14, 0.36], thickness=4.0)
    draw_line_top(bc, n * 0.10, n * 0.86, n * 0.10, n * 0.14, [0.08, 0.14, 0.36], thickness=4.0)
    for k in range(5):
        x = n * (0.24 + 0.13 * k)
        draw_line_top(bc, x, n * 0.14, x, n * 0.86, [0.08, 0.14, 0.36], thickness=2.4, alpha=0.8)
    for k in range(3):
        y = n * (0.34 + 0.18 * k)
        draw_line_top(bc, n * 0.10, y, n * 0.90, y, [0.08, 0.14, 0.36], thickness=2.4, alpha=0.8)
    # 主干母线（加粗）
    draw_line_top(bc, n * 0.16, n * 0.50, n * 0.84, n * 0.50, [0.05, 0.09, 0.30], thickness=6.0)
    for k in range(4):
        x = n * (0.30 + 0.14 * k)
        draw_line_top(bc, x, n * 0.50, x, n * (0.30 + 0.06 * (k % 2)), [0.05, 0.09, 0.30], thickness=4.0)
    # 红铅笔圈注 404
    draw_circle_top(bc, n * 0.72, n * 0.62, n * 0.085, [0.66, 0.12, 0.08], filled=False, thickness=5.0)
    draw_line_top(bc, n * 0.72, n * 0.62, n * 0.60, n * 0.92, [0.66, 0.12, 0.08], thickness=3.0)
    draw_line_top(bc, n * 0.18, n * 0.24, n * 0.34, n * 0.30, [0.66, 0.12, 0.08], thickness=3.0)
    h = 0.5 + 0.20 * f2 - np.clip(crease, 0.0, 1.0) * 0.25
    r = np.clip(0.72 + 0.16 * f2 + stain * 0.10, 0.5, 0.96)
    nrm = normal_from_height(h.astype(np.float32), 1.5)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_cloth_tex(name_prefix, seed, base_col, stain_col, stain_amt=0.35, wet=0.55, folds=5.0):
    """潮湿旧布料：织纹 + 竖向褶皱 + 雨渍/霉斑 + 下摆湿暗（双面共用）。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 5, 5, 4, rng)
    f2 = fbm(n, 40, 40, 3, rng)
    weave = 0.5 + 0.5 * np.sin(xx * n * 0.9) * np.sin(yy * n * 0.9)
    base = np.array(base_col, np.float32) * (0.78 + 0.26 * f1)[..., None] * (0.92 + 0.10 * weave)[..., None]
    fold = 0.5 + 0.5 * np.sin(xx * folds * 2.0 * math.pi + f1 * 3.0)
    base = base * (0.74 + 0.34 * fold)[..., None]
    stain = np.clip((fbm(n, 9, 9, 4, rng) - (1.0 - stain_amt)) * 3.2, 0.0, 1.0)
    bc = mix(base, np.array(stain_col, np.float32), stain * 0.62)
    # 下摆（v 小 = 贴地一侧）吸水湿暗
    damp = np.clip((wet * 0.75 - yy) * 2.6, 0.0, 1.0) * (0.55 + 0.6 * f1)
    bc = mix(bc, bc * 0.42, np.clip(damp, 0.0, 0.85))
    h = 0.45 + 0.28 * fold + 0.10 * weave + 0.10 * f2
    r = np.clip(0.80 + 0.12 * f2 - damp * 0.30, 0.35, 0.97)
    nrm = normal_from_height(h.astype(np.float32), 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_moss_concrete_tex(name_prefix, seed):
    """屋面水泥砂浆：灰浆 + 雨渍流挂 + 底边青苔。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 6, 6, 5, rng)
    f2 = fbm(n, 34, 34, 4, rng)
    streak = fbm(n, 26, 3, 4, rng)
    cem = np.array([0.42, 0.41, 0.38], np.float32) * (0.74 + 0.36 * f1)[..., None] * (0.88 + 0.20 * f2)[..., None]
    rain = np.clip((streak - 0.52) * 2.4, 0.0, 1.0) * np.clip((yy - 0.25) * 1.6, 0.0, 1.0)
    cem = mix(cem, np.array([0.13, 0.13, 0.12], np.float32), rain * 0.60)
    moss = np.clip((0.30 - yy) * 3.0, 0.0, 1.0) * np.clip(0.15 + 1.1 * f1, 0.0, 1.0)
    moss = np.clip(moss + np.clip((fbm(n, 12, 12, 4, rng) - 0.72) * 4.0, 0.0, 0.6) * 0.5, 0.0, 1.0)
    bc = mix(cem, np.array([0.10, 0.16, 0.07], np.float32), np.clip(moss, 0.0, 0.9))
    h = 0.5 + 0.22 * f2 + 0.16 * f1 + moss * 0.16
    r = np.clip(0.86 + 0.10 * f2 - rain * 0.18 + moss * 0.06, 0.4, 0.98)
    nrm = normal_from_height(h.astype(np.float32), 2.0)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_enamel_tex(name_prefix, seed):
    """掉瓷白搪瓷：白釉 + 崩瓷露黑铁锈点。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 6, 6, 4, rng)
    f2 = fbm(n, 26, 26, 4, rng)
    white = np.array([0.80, 0.81, 0.78], np.float32) * (0.84 + 0.22 * f1)[..., None]
    chip = np.clip((fbm(n, 14, 14, 4, rng) - 0.68) * 6.0, 0.0, 1.0)
    rust = np.array([0.20, 0.10, 0.05], np.float32) * (0.7 + 0.6 * f2)[..., None]
    bc = mix(white, rust, chip)
    ring = np.clip((fbm(n, 30, 30, 3, rng) - 0.55) * 3.0, 0.0, 1.0) * np.clip((f1 - 0.4) * 2.0, 0.0, 1.0)
    bc = mix(bc, np.array([0.55, 0.50, 0.40], np.float32), ring * 0.30)
    h = 0.6 + 0.10 * f2 - chip * 0.35
    r = np.clip(0.22 + 0.14 * f2 + chip * 0.60, 0.12, 0.96)
    nrm = normal_from_height(h.astype(np.float32), 1.8)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_brick_tex(name_prefix, seed):
    """90 年代红砖：砖红 + 颗粒 + 灰缝残迹。"""
    n = TEX
    rng = np.random.default_rng(seed)
    f1 = fbm(n, 6, 6, 4, rng)
    f2 = fbm(n, 40, 40, 3, rng)
    col = np.array([0.44, 0.17, 0.11], np.float32) * (0.72 + 0.44 * f1)[..., None] * (0.86 + 0.24 * f2)[..., None]
    soot = np.clip((fbm(n, 10, 10, 4, rng) - 0.6) * 3.0, 0.0, 1.0)
    bc = mix(col, np.array([0.10, 0.08, 0.07], np.float32), soot * 0.45)
    h = 0.5 + 0.28 * f2 + 0.12 * f1
    r = np.clip(0.88 + 0.08 * f2, 0.6, 0.98)
    nrm = normal_from_height(h.astype(np.float32), 2.2)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


def gen_bamboo_tex(name_prefix, seed):
    """旧毛竹：竹黄绿 + 竹节 + 霉斑。"""
    n = TEX
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    f1 = fbm(n, 5, 5, 4, rng)
    f2 = fbm(n, 30, 30, 3, rng)
    fibre = fbm(n, 3, 60, 3, rng)
    col = np.array([0.46, 0.40, 0.22], np.float32) * (0.74 + 0.34 * fibre)[..., None]
    node = np.clip(1.0 - np.abs(((yy * 3.0) % 1.0) - 0.5) * 26.0, 0.0, 1.0)
    col = mix(col, np.array([0.16, 0.13, 0.07], np.float32), node * 0.85)
    mold = np.clip((f1 - 0.60) * 3.0, 0.0, 1.0)
    bc = mix(col, np.array([0.11, 0.12, 0.09], np.float32), mold * 0.50)
    h = 0.5 + 0.16 * fibre + 0.10 * f2 - node * 0.3
    r = np.clip(0.55 + 0.2 * f2 + mold * 0.2, 0.3, 0.96)
    nrm = normal_from_height(h.astype(np.float32), 1.8)
    return (
        make_image(f"T_{name_prefix}_BC", bc),
        make_image(f"T_{name_prefix}_R", r, data=True, half=True),
        make_image(f"T_{name_prefix}_N", nrm, data=True, half=True),
    )


# =============================================================================
# 2. 几何辅助：YZ 截面棱柱 / 变形布料薄板 / 环路径
# =============================================================================
def prism_x(mb, x0, x1, poly_yz, mat):
    """把 YZ 平面上的凸多边形沿 X 挤出成封闭棱柱（法线交给 finish() 重算）。"""
    bm = mb.bm
    mb.nbox += 1
    bid = mb.nbox
    mi = mb.mi(mat)
    a = [bm.verts.new((x0, y, z)) for (y, z) in poly_yz]
    b = [bm.verts.new((x1, y, z)) for (y, z) in poly_yz]
    n = len(poly_yz)
    faces = [bm.faces.new(a), bm.faces.new(list(reversed(b)))]
    for i in range(n):
        j = (i + 1) % n
        faces.append(bm.faces.new([a[i], a[j], b[j], b[i]]))
    for f in faces:
        f.material_index = mi
        f[mb.lbox] = bid
        f.smooth = False
    return bid


def cloth_slab(mb, x0, x1, z0, z1, nx, nz, yfn, thick, mat, xf=None):
    """XZ 平面内的双面变形薄板（y = yfn(x,z) 为中面），UV 一次性铺满整块布。"""
    bm = mb.bm
    mb.nbox += 1
    bid = mb.nbox
    mi = mb.mi(mat)
    front, back = [], []
    for j in range(nz + 1):
        z = z0 + (z1 - z0) * j / nz
        rf, rb = [], []
        for i in range(nx + 1):
            x = x0 + (x1 - x0) * i / nx
            y = yfn(x, z)
            pf = Vector((x, y - thick * 0.5, z))
            pb = Vector((x, y + thick * 0.5, z))
            if xf is not None:
                pf, pb = xf(pf), xf(pb)
            rf.append(bm.verts.new(pf))
            rb.append(bm.verts.new(pb))
        front.append(rf)
        back.append(rb)
    faces = []
    for j in range(nz):
        for i in range(nx):
            faces.append(bm.faces.new([front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]]))
            faces.append(bm.faces.new([back[j][i], back[j + 1][i], back[j + 1][i + 1], back[j][i + 1]]))
    for i in range(nx):
        faces.append(bm.faces.new([front[0][i], back[0][i], back[0][i + 1], front[0][i + 1]]))
        faces.append(bm.faces.new([front[nz][i + 1], back[nz][i + 1], back[nz][i], front[nz][i]]))
    for j in range(nz):
        faces.append(bm.faces.new([front[j + 1][0], back[j + 1][0], back[j][0], front[j][0]]))
        faces.append(bm.faces.new([front[j][nx], back[j][nx], back[j + 1][nx], front[j + 1][nx]]))
    for f in faces:
        f.material_index = mi
        f[mb.lbox] = bid
        f.smooth = True
    mb.fits[bid] = ((x0, x1, -1.0, 1.0, z0, z1), (0.0, 1.0, 0.0, 1.0))
    return bid


def ring_pts(center, radius, n=12, plane="xz", phase=0.0, squash=1.0):
    cx, cy, cz = center
    pts = []
    for k in range(n + 1):
        a = phase + 2.0 * math.pi * k / n
        ca, sa = math.cos(a) * radius, math.sin(a) * radius * squash
        if plane == "xz":
            pts.append((cx + ca, cy, cz + sa))
        elif plane == "xy":
            pts.append((cx + ca, cy + sa, cz))
        else:
            pts.append((cx, cy + ca, cz + sa))
    return pts


def finish(mb, name):
    obj = mb.finish(name)
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 3. 道具 1: 7F 电梯水箱机房 锈蚀镀锌铆钉高位水箱 + 增压水泵 + 锈红手轮阀门
# =============================================================================
def build_7f_water_tank_pump(blockout=False):
    gbc, gr, gn = gen_rusted_metal("7F_GalvTank", 7011, (0.42, 0.45, 0.46), rust_amt=0.52)
    m_galv = pbr("MAT_7F_GalvTank", rough=0.62, metal=0.55, bc=gbc, rimg=gr, nimg=gn, nstrength=0.95)
    sbc, sr, sn = gen_rusted_metal("7F_RustSteel", 7012, (0.20, 0.21, 0.22), rust_amt=0.72)
    m_steel = pbr("MAT_7F_RustSteel", rough=0.78, metal=0.50, bc=sbc, rimg=sr, nimg=sn, nstrength=1.0)
    vbc, vr, vn = gen_rusted_metal("7F_ValveRed", 7013, (0.48, 0.10, 0.06), rust_amt=0.46)
    m_valve = pbr("MAT_7F_ValveRed", rough=0.60, metal=0.35, bc=vbc, rimg=vr, nimg=vn, nstrength=0.9)
    pbc, pr, pn = gen_rusted_metal("7F_PumpIron", 7014, (0.16, 0.22, 0.24), rust_amt=0.55)
    m_pump = pbr("MAT_7F_PumpIron", rough=0.70, metal=0.45, bc=pbc, rimg=pr, nimg=pn, nstrength=0.9)
    m_glass = pbr("MAT_7F_LevelGlass", (0.46, 0.58, 0.56), rough=0.10, alpha=0.55)
    m_water = pbr("MAT_7F_LevelWater", (0.10, 0.22, 0.24), rough=0.15)
    m_dark = pbr("MAT_7F_TankShadow", (0.03, 0.03, 0.035), rough=0.95)

    mb = MB([])

    # 槽钢高架底座
    mb.box(-0.68, 0.68, -0.30, -0.22, 0.0, 0.10, m_steel, bevel=0.006)
    mb.box(-0.68, 0.68, 0.22, 0.30, 0.0, 0.10, m_steel, bevel=0.006)
    mb.box(-0.62, -0.54, -0.22, 0.22, 0.02, 0.09, m_steel)
    mb.box(0.54, 0.62, -0.22, 0.22, 0.02, 0.09, m_steel)
    mb.box(-0.06, 0.06, -0.22, 0.22, 0.02, 0.09, m_steel)
    # 四根角钢立柱 + 斜撑
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            mb.box(sx * 0.60 - 0.03, sx * 0.60 + 0.03, sy * 0.26 - 0.03, sy * 0.26 + 0.03, 0.10, 0.64, m_steel)
        mb.tube_path([(sx * 0.60, -0.26, 0.14), (sx * 0.60, 0.26, 0.60)], 0.014, m_steel, segs=6)
    mb.box(-0.66, 0.66, -0.30, 0.30, 0.62, 0.66, m_steel)

    # 铆钉铁皮方水箱
    mb.box(-0.66, 0.66, -0.36, 0.36, 0.66, 1.72, m_galv, bevel=0.012)
    mb.box(-0.68, 0.68, -0.38, 0.38, 1.72, 1.75, m_steel)
    # 加强筋（竖向）+ 铆钉
    for k in range(5):
        x = -0.52 + 0.26 * k
        mb.box(x - 0.022, x + 0.022, -0.375, -0.36, 0.70, 1.70, m_galv)
        mb.box(x - 0.022, x + 0.022, 0.36, 0.375, 0.70, 1.70, m_galv)
        for j in range(6):
            z = 0.80 + 0.16 * j
            mb.cyl((x, -0.378, z), "y", 0.012, 0.012, m_steel, segs=6)
            mb.cyl((x, 0.378, z), "y", 0.012, 0.012, m_steel, segs=6)
    # 横向腰箍
    mb.box(-0.67, 0.67, -0.372, -0.36, 1.18, 1.24, m_steel)
    mb.box(-0.67, 0.67, 0.36, 0.372, 1.18, 1.24, m_steel)
    # 顶检修人孔盖
    mb.cyl((0.22, 0.0, 1.78), "z", 0.17, 0.07, m_steel, segs=16)
    mb.cyl((0.22, 0.0, 1.825), "z", 0.19, 0.03, m_galv, segs=16)
    mb.box(0.14, 0.30, -0.015, 0.015, 1.835, 1.855, m_valve)
    # 侧竖向玻璃水位管
    mb.box(0.66, 0.74, -0.24, -0.16, 0.84, 0.88, m_steel)
    mb.box(0.66, 0.74, -0.24, -0.16, 1.52, 1.56, m_steel)
    mb.cyl((0.70, -0.20, 1.20), "z", 0.026, 0.68, m_glass, segs=10)
    mb.cyl((0.70, -0.20, 1.02), "z", 0.018, 0.34, m_water, segs=8)
    # 水箱底部出水短管
    mb.cyl((0.20, 0.0, 0.60), "z", 0.055, 0.14, m_steel, segs=10)

    # 增压水泵机组
    mb.box(-0.52, 0.28, -0.14, 0.14, 0.09, 0.13, m_steel)
    mb.cyl((-0.30, 0.0, 0.30), "x", 0.14, 0.40, m_pump, segs=14)
    mb.cyl((-0.30, 0.0, 0.30), "x", 0.155, 0.06, m_steel, segs=14)
    mb.cyl((-0.52, 0.0, 0.30), "x", 0.09, 0.06, m_steel, segs=12)
    mb.box(-0.44, -0.16, -0.09, 0.09, 0.13, 0.20, m_steel)
    mb.cyl((-0.04, 0.0, 0.30), "x", 0.06, 0.14, m_steel, segs=10)
    mb.cyl((0.10, 0.0, 0.30), "x", 0.13, 0.20, m_pump, segs=14)
    mb.cyl((0.21, 0.0, 0.30), "x", 0.09, 0.04, m_steel, segs=12)
    # 进出水弯管
    mb.tube_path(
        [(0.20, 0.0, 0.56), (0.20, 0.0, 0.46), (0.14, -0.10, 0.40), (0.10, -0.14, 0.34), (0.10, 0.0, 0.30)],
        0.05,
        m_steel,
        segs=8,
    )
    mb.tube_path(
        [(0.21, 0.0, 0.30), (0.34, 0.0, 0.30), (0.42, -0.08, 0.30), (0.42, -0.24, 0.30), (0.42, -0.34, 0.30)],
        0.05,
        m_steel,
        segs=8,
    )
    mb.tube_path(
        [(0.42, -0.34, 0.30), (0.42, -0.42, 0.30), (0.42, -0.44, 0.42), (0.42, -0.44, 0.62), (0.42, -0.44, 0.70)],
        0.05,
        m_steel,
        segs=8,
    )
    # 锈红手轮阀门（7F 钥匙挂点）
    mb.box(0.36, 0.48, -0.38, -0.30, 0.24, 0.36, m_steel, bevel=0.006)
    mb.cyl((0.42, -0.44, 0.30), "y", 0.016, 0.14, m_steel, segs=8)
    mb.tube_path(ring_pts((0.42, -0.50, 0.30), 0.095, n=14, plane="xz"), 0.013, m_valve, segs=6)
    for k in range(3):
        a = math.radians(30.0 + 120.0 * k)
        mb.tube_path(
            [(0.42, -0.50, 0.30), (0.42 + math.cos(a) * 0.095, -0.50, 0.30 + math.sin(a) * 0.095)],
            0.009,
            m_valve,
            segs=5,
        )
    mb.cyl((0.42, -0.505, 0.30), "y", 0.026, 0.02, m_valve, segs=8)
    # 机座阴影垫
    mb.box(-0.56, 0.30, -0.16, 0.16, 0.0, 0.09, m_dark)

    return finish(mb, "prop_7f_water_tank_pump_90s")


# =============================================================================
# 4. 道具 2: 7F 旧物晾晒棚 锈铁管/毛竹晾衣架 + 湿工装外套 + 雨渍旧白被单
# =============================================================================
def build_7f_drying_rack(blockout=False):
    tbc, tr, tn = gen_rusted_metal("7F_RackPipe", 7021, (0.30, 0.20, 0.15), rust_amt=0.78)
    m_pipe = pbr("MAT_7F_RackPipe", rough=0.80, metal=0.45, bc=tbc, rimg=tr, nimg=tn, nstrength=1.0)
    bbc, br_, bn = gen_bamboo_tex("7F_RackBamboo", 7022)
    m_bamboo = pbr("MAT_7F_RackBamboo", rough=0.62, bc=bbc, rimg=br_, nimg=bn, nstrength=0.9)
    jbc, jr, jn = gen_cloth_tex(
        "7F_WetJacket", 7023, (0.10, 0.15, 0.28), (0.05, 0.06, 0.10), stain_amt=0.42, wet=0.62, folds=4.0
    )
    m_jacket = pbr("MAT_7F_WetJacket", rough=0.72, bc=jbc, rimg=jr, nimg=jn, nstrength=0.95)
    sbc, sr, sn = gen_cloth_tex(
        "7F_DampSheet", 7024, (0.72, 0.72, 0.68), (0.34, 0.36, 0.33), stain_amt=0.50, wet=0.58, folds=6.0
    )
    m_sheet = pbr("MAT_7F_DampSheet", rough=0.80, bc=sbc, rimg=sr, nimg=sn, nstrength=0.90)
    m_peg = pbr("MAT_7F_WoodPeg", (0.40, 0.30, 0.18), rough=0.82)
    m_button = pbr("MAT_7F_JacketButton", (0.06, 0.06, 0.07), rough=0.55)

    mb = MB([])
    top_z = 1.60
    # 双侧 A 字撑脚
    for sx in (-1.0, 1.0):
        x = sx * 0.72
        mb.tube_path([(x, -0.22, 0.0), (x, -0.02, top_z)], 0.018, m_pipe, segs=7)
        mb.tube_path([(x, 0.22, 0.0), (x, 0.02, top_z)], 0.018, m_pipe, segs=7)
        mb.tube_path([(x, -0.164, 0.45), (x, 0.164, 0.45)], 0.014, m_pipe, segs=6)
        mb.box(x - 0.03, x + 0.03, -0.03, 0.03, top_z - 0.02, top_z + 0.03, m_pipe)
    # 顶横杆（锈铁管）+ 底部毛竹横撑
    mb.tube_path([(-0.74, 0.0, top_z + 0.02), (0.74, 0.0, top_z + 0.02)], 0.020, m_pipe, segs=8)
    mb.tube_path([(-0.74, -0.164, 0.45), (0.74, -0.164, 0.45)], 0.022, m_bamboo, segs=8)
    mb.tube_path([(-0.74, 0.164, 0.45), (0.74, 0.164, 0.45)], 0.022, m_bamboo, segs=8)

    # 湿透深蓝工装外套（空袖低垂略歪）
    def jy(x, z):
        return 0.030 * math.sin(x * 15.0) + 0.018 * math.sin(z * 6.0 + x * 4.0)

    cloth_slab(mb, -0.56, -0.16, 0.60, 1.575, 8, 12, jy, 0.030, m_jacket)
    # 衣领
    mb.box(-0.50, -0.22, -0.03, 0.03, 1.565, 1.615, m_jacket, bevel=0.008)
    # 门襟与纽扣
    mb.box(-0.372, -0.348, -0.052, -0.030, 0.66, 1.55, m_jacket)
    for k in range(5):
        mb.cyl((-0.36, -0.056, 0.78 + 0.17 * k), "y", 0.011, 0.008, m_button, segs=8)

    def make_sleeve_xf(pivot, ang):
        R = Euler((0.0, ang, 0.0), "XYZ").to_matrix()
        pv = Vector(pivot)

        def xf(p):
            return pv + R @ (Vector(p) - pv)

        return xf

    cloth_slab(
        mb, -0.62, -0.50, 0.74, 1.53, 3, 8, lambda x, z: jy(x, z) - 0.012, 0.028, m_jacket,
        xf=make_sleeve_xf((-0.56, 0.0, 1.53), 0.15),
    )
    cloth_slab(
        mb, -0.22, -0.10, 0.80, 1.53, 3, 8, lambda x, z: jy(x, z) + 0.012, 0.028, m_jacket,
        xf=make_sleeve_xf((-0.16, 0.0, 1.53), -0.11),
    )

    # 潮湿发灰带雨渍褶皱的旧白被单（双面）
    def sy(x, z):
        return 0.045 * math.sin(x * 9.0) + 0.024 * math.sin(x * 23.0 + z * 2.0)

    cloth_slab(mb, 0.04, 0.68, 0.32, 1.60, 12, 14, sy, 0.008, m_sheet)

    # 木夹子
    for x in (-0.50, -0.24, 0.10, 0.62):
        mb.box(x - 0.012, x + 0.012, -0.014, 0.014, top_z - 0.02, top_z + 0.06, m_peg)

    return finish(mb, "prop_7f_drying_rack_90s")


# =============================================================================
# 5. 道具 3: 7F 终局总配电室 灰绿烤漆斜面板高压配电控制台（英雄道具）
# =============================================================================
SLOPE_Y0, SLOPE_Z0 = -0.14, 0.745
SLOPE_DY, SLOPE_DZ = 0.24, 0.34
SLOPE_LEN = math.hypot(SLOPE_DY, SLOPE_DZ)
SLOPE_D = (0.0, SLOPE_DY / SLOPE_LEN, SLOPE_DZ / SLOPE_LEN)          # 沿斜面向上
SLOPE_N = (0.0, -SLOPE_DZ / SLOPE_LEN, SLOPE_DY / SLOPE_LEN)         # 斜面外法线（朝前上）


def sp(x, t, lift=0.0):
    """斜面板表面点：t 为沿斜面 0..1，lift 为沿外法线抬升。"""
    return (
        x,
        SLOPE_Y0 + SLOPE_DY * t + SLOPE_N[1] * lift,
        SLOPE_Z0 + SLOPE_DZ * t + SLOPE_N[2] * lift,
    )


def slope_quad(mb, cx, ct, hs, lift, mat, uv=(0.0, 1.0, 0.0, 1.0)):
    c = Vector(sp(cx, ct, lift))
    ax = Vector((1.0, 0.0, 0.0))
    d = Vector(SLOPE_D)
    return mb.decal_quad(c - ax * hs - d * hs, c + ax * hs - d * hs, c + ax * hs + d * hs, c - ax * hs + d * hs, mat, uv=uv)


def build_7f_master_console(blockout=False):
    cbc, cr, cn = gen_rusted_metal("7F_ConsolePaint", 7031, (0.20, 0.27, 0.22), rust_amt=0.20)
    m_paint = pbr("MAT_7F_ConsolePaint", rough=0.52, metal=0.25, bc=cbc, rimg=cr, nimg=cn, nstrength=0.70)
    dbc, dr, dn = gen_rusted_metal("7F_ConsoleDoor", 7032, (0.17, 0.23, 0.19), rust_amt=0.30)
    m_door = pbr("MAT_7F_ConsoleDoor", rough=0.58, metal=0.25, bc=dbc, rimg=dr, nimg=dn, nstrength=0.75)
    m_louver = pbr("MAT_7F_ConsoleLouver", (0.03, 0.035, 0.03), rough=0.85)
    m_bakelite = pbr("MAT_7F_Bakelite", (0.035, 0.032, 0.03), rough=0.32)
    m_chrome = pbr("MAT_7F_ConsoleChrome", (0.62, 0.62, 0.58), rough=0.30, metal=0.85)
    m_alarm = pbr("MAT_7F_ConsoleAlarm", (0.85, 0.10, 0.06), rough=0.25, emit=(1.0, 0.14, 0.08), emit_str=2.0)
    m_amber = pbr("MAT_7F_ConsoleAmber", (0.85, 0.50, 0.08), rough=0.25, emit=(1.0, 0.55, 0.10), emit_str=1.4)
    m_pencil = pbr("MAT_7F_RedPencil", (0.62, 0.10, 0.08), rough=0.55)
    m_plinth = pbr("MAT_7F_ConsolePlinth", (0.07, 0.07, 0.07), rough=0.90)

    mb = MB([])
    # 底座踢脚 + 双开门钢柜
    mb.box(-0.72, 0.72, -0.22, 0.22, 0.0, 0.06, m_plinth)
    mb.box(-0.74, 0.74, -0.24, 0.24, 0.06, 0.70, m_paint)
    for sx in (-1.0, 1.0):
        x0, x1 = (0.03, 0.70) if sx > 0 else (-0.70, -0.03)
        mb.box(x0, x1, -0.256, -0.24, 0.09, 0.66, m_door)
        # 百叶散热孔
        for k in range(6):
            z = 0.16 + 0.055 * k
            mb.box(x0 + 0.08, x1 - 0.08, -0.262, -0.254, z, z + 0.022, m_louver)
        # 门把手
        hx = x0 + 0.05 if sx > 0 else x1 - 0.05
        mb.cyl((hx, -0.268, 0.40), "z", 0.012, 0.10, m_chrome, segs=8)
    # 台面（前沿挑出，供摊蓝图）
    mb.box(-0.76, 0.76, -0.34, 0.24, 0.70, 0.745, m_paint, bevel=0.004)
    # 斜面板楔形体 + 后部箱体
    prism_x(mb, -0.74, 0.74, [(SLOPE_Y0, SLOPE_Z0), (0.10, SLOPE_Z0), (0.10, SLOPE_Z0 + SLOPE_DZ)], m_paint)
    mb.box(-0.74, 0.74, 0.10, 0.24, 0.745, 1.22, m_paint)
    mb.box(-0.76, 0.76, 0.08, 0.25, 1.22, 1.25, m_door)
    # 斜面两侧包边
    for sx in (-1.0, 1.0):
        mb.box(sx * 0.745 - 0.012, sx * 0.745 + 0.012, 0.10, 0.24, 0.745, 1.22, m_door)

    # 3 只圆白指针电压/电流表盘
    dial_specs = [(-0.52, 7033, 18.0, "V"), (-0.22, 7034, -34.0, "A"), (0.08, 7035, 52.0, "V")]
    for cx, seed, ang, unit in dial_specs:
        dbc2, dr2, dn2 = gen_dial_tex(f"7F_Dial{seed}", seed, needle_deg=ang, unit=unit)
        m_dial = pbr(f"MAT_7F_Dial{seed}", rough=0.22, bc=dbc2, rimg=dr2, nimg=dn2, nstrength=0.5)
        slope_quad(mb, cx, 0.62, 0.078, 0.004, m_dial)
        c = Vector(sp(cx, 0.62, 0.006))
        ax, d = Vector((1.0, 0.0, 0.0)), Vector(SLOPE_D)
        pts = []
        for k in range(15):
            a = 2.0 * math.pi * k / 14
            pts.append(tuple(c + ax * (math.cos(a) * 0.080) + d * (math.sin(a) * 0.080)))
        mb.tube_path(pts, 0.007, m_chrome, segs=5, cap_ends=False)

    # 4 个黑胶木拨动/旋转手柄
    for cx in (-0.50, -0.26):
        mb.tube_path([sp(cx, 0.24, 0.0), sp(cx, 0.24, 0.030)], 0.036, m_bakelite, segs=12)
        mb.tube_path([sp(cx, 0.24, 0.030), sp(cx + 0.022, 0.24, 0.036)], 0.007, m_chrome, segs=5)
    for cx, tilt in ((-0.02, 0.03), (0.22, -0.02)):
        mb.tube_path([sp(cx, 0.24, 0.0), sp(cx, 0.24, 0.012)], 0.024, m_bakelite, segs=10)
        mb.tube_path([sp(cx, 0.24, 0.012), sp(cx + tilt, 0.24, 0.062)], 0.009, m_bakelite, segs=6)

    # 2 枚故障指示灯罩（红 / 琥珀）
    mb.tube_path([sp(0.44, 0.62, 0.0), sp(0.44, 0.62, 0.018)], 0.030, m_chrome, segs=12)
    mb.sphere(sp(0.44, 0.62, 0.022), 0.028, m_alarm, u_segs=10, v_segs=6)
    mb.tube_path([sp(0.60, 0.62, 0.0), sp(0.60, 0.62, 0.018)], 0.030, m_chrome, segs=12)
    mb.sphere(sp(0.60, 0.62, 0.022), 0.028, m_amber, u_segs=10, v_segs=6)
    # 铭牌
    slope_quad(mb, 0.52, 0.26, 0.050, 0.003, m_chrome)

    # 台面摊开的泛黄手绘楼层电路蓝图 + 红色铅笔
    pbc, pr_, pn = gen_blueprint_tex("7F_Blueprint", 7036)
    m_paper = pbr("MAT_7F_Blueprint", rough=0.85, bc=pbc, rimg=pr_, nimg=pn, nstrength=0.6)
    cz = 0.7465
    cx0, cy0 = -0.42, -0.245
    ang = 0.10
    ca, sa = math.cos(ang), math.sin(ang)

    def rot_pt(px, py):
        dx, dy = px - cx0, py - cy0
        return (cx0 + dx * ca - dy * sa, cy0 + dx * sa + dy * ca)

    corners = [rot_pt(-0.63, -0.325), rot_pt(-0.21, -0.325), rot_pt(-0.21, -0.165), rot_pt(-0.63, -0.165)]
    mb.decal_quad(
        (corners[0][0], corners[0][1], cz),
        (corners[1][0], corners[1][1], cz),
        (corners[2][0], corners[2][1], cz),
        (corners[3][0], corners[3][1], cz),
        m_paper,
    )
    mb.tube_path([(-0.12, -0.30, 0.754), (0.06, -0.20, 0.754)], 0.006, m_pencil, segs=6)
    mb.tube_path([(0.06, -0.20, 0.754), (0.075, -0.19, 0.754)], 0.003, m_chrome, segs=5)

    return finish(mb, "prop_7f_master_console_90s")


# =============================================================================
# 6. 道具 4: 7F 屋面水泥砂浆排风烟道墩 + 镀锌百叶防雨风帽 + 黑色橡胶电缆圈
# =============================================================================
def build_7f_roof_ac_unit(blockout=False):
    cbc, cr, cn = gen_moss_concrete_tex("7F_DuctCement", 7041)
    m_cement = pbr("MAT_7F_DuctCement", rough=0.90, bc=cbc, rimg=cr, nimg=cn, nstrength=1.0)
    gbc, gr, gn = gen_rusted_metal("7F_LouverGalv", 7042, (0.40, 0.43, 0.44), rust_amt=0.60)
    m_galv = pbr("MAT_7F_LouverGalv", rough=0.66, metal=0.50, bc=gbc, rimg=gr, nimg=gn, nstrength=0.95)
    sbc, sr, sn = gen_rusted_metal("7F_AngleIron", 7043, (0.18, 0.18, 0.19), rust_amt=0.75)
    m_angle = pbr("MAT_7F_AngleIron", rough=0.80, metal=0.45, bc=sbc, rimg=sr, nimg=sn, nstrength=1.0)
    m_rubber = pbr("MAT_7F_RubberCable", (0.028, 0.028, 0.03), rough=0.62)
    m_dark = pbr("MAT_7F_DuctVoid", (0.02, 0.02, 0.022), rough=0.95)

    mb = MB([])
    # 水泥砂浆烟道墩（带雨渍青苔底边；UV 一次铺满，青苔落在墩脚）
    mb.box(-0.50, 0.28, -0.34, 0.34, 0.0, 0.60, m_cement, bevel=0.010, fit=(0.0, 1.0, 0.0, 1.0))
    mb.box(-0.46, 0.24, -0.30, 0.30, 0.60, 0.64, m_cement, fit=(0.0, 1.0, 0.45, 0.75))
    mb.box(-0.40, 0.18, -0.26, 0.26, 0.64, 0.86, m_cement, fit=(0.0, 1.0, 0.40, 1.0))
    mb.box(-0.38, 0.16, -0.24, 0.24, 0.84, 0.865, m_dark)
    # 四根角铁支架
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            x = -0.11 + sx * 0.40
            y = sy * 0.30
            mb.box(x - 0.022, x + 0.022, y - 0.006, y + 0.006, 0.64, 0.88, m_angle)
            mb.box(x - 0.006, x + 0.006, y - 0.022, y + 0.022, 0.64, 0.88, m_angle)
            mb.tube_path([(x, y, 0.66), (-0.11 + sx * 0.20, sy * 0.16, 0.86)], 0.010, m_angle, segs=5)
    # 镀锌百叶防雨风帽
    mb.box(-0.53, 0.31, -0.37, 0.37, 0.88, 0.90, m_galv)
    for k in range(6):
        z = 0.915 + 0.036 * k
        mb.box(-0.52, 0.30, -0.36, -0.345, z, z + 0.012, m_galv, rot=(0.55, 0.0, 0.0))
        mb.box(-0.52, 0.30, 0.345, 0.36, z, z + 0.012, m_galv, rot=(-0.55, 0.0, 0.0))
        mb.box(-0.52, -0.505, -0.345, 0.345, z, z + 0.012, m_galv, rot=(0.0, 0.55, 0.0))
        mb.box(0.285, 0.30, -0.345, 0.345, z, z + 0.012, m_galv, rot=(0.0, -0.55, 0.0))
    mb.box(-0.49, 0.27, -0.33, 0.33, 0.90, 1.11, m_dark)
    mb.box(-0.54, 0.32, -0.38, 0.38, 1.11, 1.145, m_galv, bevel=0.006)
    mb.box(-0.30, 0.08, -0.12, 0.12, 1.145, 1.165, m_galv)
    # 旁侧盘绕的老旧黑色橡胶电缆圈
    for k in range(3):
        pts = ring_pts(
            (0.42 + 0.006 * k, 0.0, 0.022 + 0.030 * k),
            0.118 - 0.006 * k,
            n=16,
            plane="xy",
            phase=0.4 * k,
            squash=0.96,
        )
        mb.tube_path(pts, 0.016, m_rubber, segs=6)
    mb.tube_path([(0.42, 0.11, 0.03), (0.50, 0.24, 0.02), (0.46, 0.33, 0.018)], 0.015, m_rubber, segs=6)

    return finish(mb, "prop_7f_roof_ac_unit_90s")


# =============================================================================
# 7. 道具 5: 7F 天台歪斜鱼骨电视天线架 + 开裂水泥配重墩 + 掉瓷搪瓷盆 + 红砖
# =============================================================================
def build_7f_roof_antenna_junk(blockout=False):
    cbc, cr, cn = gen_moss_concrete_tex("7F_AntennaBase", 7051)
    m_cement = pbr("MAT_7F_AntennaBase", rough=0.92, bc=cbc, rimg=cr, nimg=cn, nstrength=1.0)
    rbc, rr, rn = gen_rusted_metal("7F_AntennaRust", 7052, (0.24, 0.17, 0.13), rust_amt=0.80)
    m_rust = pbr("MAT_7F_AntennaRust", rough=0.82, metal=0.45, bc=rbc, rimg=rr, nimg=rn, nstrength=1.0)
    m_alu = pbr("MAT_7F_AntennaAlu", (0.58, 0.60, 0.62), rough=0.42, metal=0.80)
    ebc, er, en = gen_enamel_tex("7F_EnamelBasin", 7053)
    m_enamel = pbr("MAT_7F_EnamelBasin", rough=0.35, bc=ebc, rimg=er, nimg=en, nstrength=0.8)
    m_blue = pbr("MAT_7F_EnamelBlueRim", (0.10, 0.20, 0.42), rough=0.38)
    bbc, br_, bn = gen_brick_tex("7F_RedBrick", 7054)
    m_brick = pbr("MAT_7F_RedBrick", rough=0.90, bc=bbc, rimg=br_, nimg=bn, nstrength=1.0)

    mb = MB([])
    # 开裂水泥配重墩（两半错位）
    mb.box(-0.28, -0.01, -0.20, 0.22, 0.0, 0.21, m_cement, bevel=0.008, fit=(0.0, 1.0, 0.0, 1.0))
    mb.box(0.01, 0.28, -0.22, 0.20, 0.0, 0.19, m_cement, bevel=0.008, rot=(0.0, 0.0, 0.05), fit=(0.0, 1.0, 0.0, 1.0))
    mb.box(-0.06, 0.02, -0.21, 0.21, 0.0, 0.06, m_cement, fit=(0.0, 1.0, 0.45, 0.75))

    tilt = Euler((0.03, 0.14, 0.0), "XYZ").to_matrix()
    piv = Vector((0.0, 0.0, 0.20))

    def tp(p):
        return tuple(piv + tilt @ (Vector(p) - piv))

    # 锈铁杆（略向一侧倾斜）+ 斜拉撑
    mb.tube_path([tp((0.0, 0.0, 0.16)), tp((0.0, 0.0, 1.86))], 0.022, m_rust, segs=8)
    mb.tube_path([tp((-0.20, 0.06, 0.20)), tp((0.0, 0.0, 1.10))], 0.012, m_rust, segs=6)
    mb.tube_path([tp((0.18, -0.10, 0.20)), tp((0.0, 0.0, 0.80))], 0.012, m_rust, segs=6)
    mb.box(-0.05, 0.05, -0.05, 0.05, 0.18, 0.24, m_rust)
    # 鱼骨振子天线：横担 + 多根铝合金振子
    boom_z = 1.74
    mb.tube_path([tp((-0.40, 0.0, boom_z)), tp((0.40, 0.0, boom_z))], 0.014, m_alu, segs=6)
    mb.tube_path([tp((0.0, 0.0, boom_z - 0.16)), tp((0.0, 0.0, boom_z))], 0.012, m_rust, segs=6)
    for k in range(9):
        x = -0.36 + 0.09 * k
        hl = 0.26 - 0.022 * k
        mb.tube_path([tp((x, -hl, boom_z)), tp((x, hl, boom_z))], 0.007, m_alu, segs=5)
    # 馈线
    mb.tube_path(
        [tp((0.10, 0.02, boom_z)), tp((0.02, 0.05, 1.40)), tp((-0.02, 0.06, 0.70)), (0.04, 0.10, 0.22)],
        0.008,
        m_rust,
        segs=5,
    )

    # 倒扣的掉瓷白蓝旧搪瓷盆
    bx, by = 0.20, -0.24
    mb.lathe(
        (bx, by, 0.0),
        [(0.205, 0.0), (0.205, 0.014), (0.186, 0.032), (0.150, 0.100), (0.112, 0.145), (0.0, 0.152)],
        m_enamel,
        segs=20,
        axis="z",
        cap_bot=True,
        cap_top=True,
    )
    mb.tube_path(ring_pts((bx, by, 0.012), 0.207, n=20, plane="xy"), 0.010, m_blue, segs=5, cap_ends=False)
    mb.cyl((bx, by, 0.152), "z", 0.02, 0.012, m_blue, segs=8)
    # 两块红砖
    mb.box(-0.34, -0.20, -0.36, -0.30, 0.0, 0.055, m_brick, rot=(0.0, 0.0, 0.18))
    mb.box(-0.16, -0.02, -0.40, -0.34, 0.0, 0.055, m_brick, rot=(0.0, 0.0, -0.10))
    mb.box(-0.30, -0.16, -0.385, -0.325, 0.055, 0.11, m_brick, rot=(0.0, 0.0, 0.42))

    return finish(mb, "prop_7f_roof_antenna_junk_90s")


# =============================================================================
# 8. 导出 / 校验 / 3x2 棚拍合成（第 6 格为暗底汇总信息面板）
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


def summary_panel(reports):
    img = np.zeros((480, 640, 3), np.float32)
    img[:] = np.array([0.035, 0.04, 0.045], np.float32)
    draw_text_5x7(img, "7F PROPS 90S", 20, 20, 4, [0.94, 0.92, 0.84])
    draw_text_5x7(img, "ALL UNDER 450KB", 20, 64, 2, [0.55, 0.80, 0.55])
    y = 104
    for glb_name, _label, tris, size_b, _q, _vmin, _vmax, vsize in reports:
        short = glb_name.replace("prop_7f_", "").replace("_90s.glb", "").upper()
        draw_text_5x7(img, short, 20, y, 2, [0.88, 0.86, 0.78])
        txt = f"W{vsize[0]:.2f} H{vsize[1]:.2f} D{vsize[2]:.2f}  {size_b // 1024}KB  T{tris}"
        draw_text_5x7(img, txt, 20, y + 18, 2, [0.66, 0.72, 0.78])
        y += 62
    draw_text_5x7(img, "MINY 0.000  CENTERED", 20, 448, 2, [0.55, 0.80, 0.55])
    return img


def main():
    args = parse_cli_args()
    if args["blockout"]:
        print("NOTE: build_floor7_props_90s.py 仅支持终版 PBR 导出，忽略 --blockout")

    specs = [
        (
            "prop_7f_water_tank_pump_90s",
            "1 7F WATER TANK PUMP",
            build_7f_water_tank_pump,
            (1.52, 1.88, 0.96),
            dict(cam_loc=(1.70, -3.20, 1.65), target=(0.0, 0.0, 0.90), floor_z=0.0, wall_y=0.42, key_e=290.0),
        ),
        (
            "prop_7f_drying_rack_90s",
            "2 7F DRYING RACK",
            build_7f_drying_rack,
            (1.56, 1.76, 0.54),
            dict(cam_loc=(1.35, -2.75, 1.35), target=(0.0, 0.0, 0.85), floor_z=0.0, wall_y=0.30, key_e=290.0),
        ),
        (
            "prop_7f_master_console_90s",
            "3 7F MASTER CONSOLE",
            build_7f_master_console,
            (1.58, 1.32, 0.66),
            dict(cam_loc=(1.30, -2.25, 1.55), target=(0.0, 0.0, 0.60), floor_z=0.0, wall_y=0.32, key_e=300.0),
        ),
        (
            "prop_7f_roof_ac_unit_90s",
            "4 7F ROOF AC UNIT",
            build_7f_roof_ac_unit,
            (1.12, 1.18, 0.86),
            dict(cam_loc=(1.25, -2.35, 1.30), target=(0.0, 0.0, 0.52), floor_z=0.0, wall_y=0.46, key_e=290.0),
        ),
        (
            "prop_7f_roof_antenna_junk_90s",
            "5 7F ROOF ANTENNA",
            build_7f_roof_antenna_junk,
            (0.96, 1.95, 0.74),
            dict(cam_loc=(1.75, -3.85, 1.60), target=(0.0, 0.0, 0.95), floor_z=0.0, wall_y=0.40, key_e=290.0),
        ),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f7_")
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
        "prop_7f_master_console_90s.glb": ["MAT_7F_ConsoleAlarm"],
    }
    for glb_name, mats in must_have.items():
        js = read_glb_json(os.path.join(MODELS_DIR, glb_name))
        names = {m.get("name") for m in js.get("materials", [])}
        for mn in mats:
            assert mn in names, f"{glb_name}: missing material {mn}"
        print(f"MAT_OK {glb_name} | materials={sorted(names)}")

    # 3x2 棚拍合成（每格 640x480，标注名称 / 尺寸 / KB / 面数；第 6 格为汇总面板）
    imgs = []
    for (glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize), p_png in zip(reports, panel_paths):
        img = load_png_rgb(p_png)
        dims_txt = f"W{vsize[0]:.2f} H{vsize[1]:.2f} D{vsize[2]:.2f}  {size_b // 1024}KB  TRIS {tris}"
        stamp_panel(img, label, dims_txt)
        imgs.append(img)
    imgs.append(summary_panel(reports))
    top_row = np.concatenate([imgs[0], imgs[1], imgs[2]], axis=1)
    bot_row = np.concatenate([imgs[3], imgs[4], imgs[5]], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    h, w = comp.shape[:2]
    out = bpy.data.images.new("floor7_props_preview", w, h, alpha=False)
    rgba = np.concatenate([np.clip(comp, 0.0, 1.0).astype(np.float32), np.ones((h, w, 1), np.float32)], axis=-1)
    out.pixels.foreach_set(rgba.ravel())
    out.update()
    out.filepath_raw = PREVIEW_OUT
    out.file_format = "PNG"
    out.save()
    print(f"PREVIEW_OK {PREVIEW_OUT} | {w}x{h}")

    # 末尾终检：5 件 GLB 体积 / minY / 居中 / 材质名
    for glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize in reports:
        p = os.path.join(MODELS_DIR, glb_name)
        js = read_glb_json(p)
        vmin, vmax, vsize2 = inspect_glb_bbox_yup(p)
        assert os.path.getsize(p) < 460800, f"{glb_name}: >=450KB"
        assert abs(vmin[1]) < 0.002, f"{glb_name}: minY != 0"
        assert abs(vmin[0] + vmax[0]) < 0.003, f"{glb_name}: X not centered"
        assert abs(vmin[2] + vmax[2]) < 0.003, f"{glb_name}: Z not centered"
        print(f"FINAL_OK {glb_name} | {os.path.getsize(p) / 1024:.1f}KB | minY={vmin[1]:.3f}")

    js = read_glb_json(os.path.join(MODELS_DIR, "prop_7f_master_console_90s.glb"))
    names = {m.get("name") for m in js.get("materials", [])}
    assert "MAT_7F_ConsoleAlarm" in names, "prop_7f_master_console_90s.glb: MAT_7F_ConsoleAlarm missing"
    alarm = next(m for m in js["materials"] if m.get("name") == "MAT_7F_ConsoleAlarm")
    print(f"FINAL_MAT_OK MAT_7F_ConsoleAlarm | emissive={alarm.get('emissiveFactor')} | strength={alarm.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength')}")
    print("FLOOR7_PROPS_ALL_OK")


if __name__ == "__main__":
    main()
