"""1990 年代《幸福里 404》五楼 (5F) 5 件专属民俗恐怖 PBR 道具（Blender 4.5.17 无头脚本）。

复用 build_floor4_props_90s.py 的程序化贴图 / 网格合批 / GLB 导出 / 棚拍工具，零 PIL 依赖。
坐标：Blender 正面朝 -Y、Z 为高度；导出 glTF Y-up 后 Three.js 正面 +Z、minY == 0。

运行：
  & "F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe" -b --factory-startup -P "d:\\scare_game\\art-source\\blender\\scripts\\build_floor5_props_90s.py"
"""

import json
import math
import os
import struct
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from build_floor4_props_90s import (  # noqa: E402
    TEX,
    HANZI_STROKES,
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
    draw_strokes_glyph,
    draw_text_5x7,
    gen_peeling_wood,
    gen_rusted_metal,
    gen_crepe_paper,
    gen_burnt_ash,
    gen_portrait_face_tex,
    gen_green_bamboo_tex,
    gen_white_lantern_tex,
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
PREVIEW_OUT = os.path.join(REPO_ROOT, "art-source", "references", "floor5_props_preview.png")
os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)


# =============================================================================
# 1. 5F 专属程序化贴图
# =============================================================================
def gen_glyph_paper_tex(name_prefix, seed, glyph):
    """白宣纸圆心 + 手写黑墨字（用于花圈「奠」）。"""
    n = 256
    rng = np.random.default_rng(seed)
    grain = fbm(n, 18, 18, 4, rng)
    bc = mix(np.array([0.80, 0.77, 0.68], np.float32), np.array([0.93, 0.91, 0.84], np.float32), grain)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    vig = np.clip(np.hypot(xx - 0.5, yy - 0.5) * 1.55, 0.0, 1.0)
    bc *= (1.0 - vig * 0.22)[..., None]
    draw_strokes_glyph(bc, HANZI_STROKES[glyph], 40, 34, 176, [0.035, 0.03, 0.03], thickness=13.0, alpha=0.96)
    # 墨迹飞白
    for _ in range(46):
        x, y = rng.uniform(40, 216), rng.uniform(34, 210)
        bc[int(y) % n, int(x) % n] *= 1.0 + rng.uniform(0.25, 0.9)
    rough = np.full((n, n), 0.93, np.float32)
    return make_image(name_prefix + "_BC", bc), make_image(name_prefix + "_R", rough, data=True)


def gen_pressure_gauge_tex(name_prefix, seed):
    """白色表盘指针压力表（刻度 + 红针 + 玻璃污渍）。"""
    n = 256
    rng = np.random.default_rng(seed)
    grime = fbm(n, 9, 9, 4, rng)
    bc = mix(np.array([0.80, 0.78, 0.70], np.float32), np.array([0.95, 0.94, 0.88], np.float32), grime)
    draw_circle_top(bc, 128, 128, 124, [0.10, 0.10, 0.10], filled=False, thickness=7.0)
    for i in range(13):
        ang = math.radians(225.0 - i * 22.5)
        r0, r1 = (92.0, 114.0) if i % 3 == 0 else (102.0, 114.0)
        draw_line_top(bc, 128 + math.cos(ang) * r0, 128 + math.sin(ang) * r0, 128 + math.cos(ang) * r1, 128 + math.sin(ang) * r1, [0.06, 0.06, 0.06], thickness=4.0 if i % 3 == 0 else 2.0)
    draw_circle_top(bc, 128, 128, 46, [0.62, 0.10, 0.08], filled=False, thickness=5.0)
    draw_line_top(bc, 128, 128, 82, 186, [0.72, 0.08, 0.06], thickness=5.0)
    draw_circle_top(bc, 128, 128, 11, [0.08, 0.08, 0.08])
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    bc *= (1.0 - np.clip(np.hypot(xx - 0.5, yy - 0.5) * 1.5, 0, 1) * 0.28)[..., None]
    rough = np.clip(0.18 + grime * 0.22, 0.0, 1.0).astype(np.float32)
    return make_image(name_prefix + "_BC", bc), make_image(name_prefix + "_R", rough, data=True)


def gen_embroidery_tex(name_prefix, seed, base_col, motif_col):
    """暗红/月白刺绣水袖布（盘扣纹 + 云纹 + 金线）。"""
    n = 256
    rng = np.random.default_rng(seed)
    cloth = fbm(n, 40, 40, 3, rng)
    bc = mix(np.array(base_col, np.float32) * 0.72, np.array(base_col, np.float32) * 1.12, cloth)
    for cx in (52, 128, 204):
        for cy in (64, 128, 192):
            draw_circle_top(bc, cx, cy, 17, motif_col, filled=False, thickness=4.0)
            draw_circle_top(bc, cx, cy, 6, [0.70, 0.56, 0.22], filled=True)
            draw_line_top(bc, cx - 22, cy + 22, cx + 22, cy - 22, [0.70, 0.56, 0.22], thickness=2.0, alpha=0.8)
    h = cloth
    nrm = normal_from_height(h, 0.9)
    rough = np.clip(0.78 + cloth * 0.16, 0.0, 1.0).astype(np.float32)
    return make_image(name_prefix + "_BC", bc), make_image(name_prefix + "_R", rough, data=True), make_image(name_prefix + "_N", nrm, data=True)


def finish(mb, name, scale=(1.0, 1.0, 1.0)):
    obj = mb.finish(name)
    if scale != (1.0, 1.0, 1.0):
        for v in obj.data.vertices:
            v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
        obj.data.update()
    normalize_ground_center([obj])
    return [obj]


# =============================================================================
# 2. 道具 1: 501 设灵堂供桌
# =============================================================================
def build_501_mourning_altar(blockout=False):
    wbc, wr, wnrm = gen_peeling_wood("501_AltarWood", 5011, (0.10, 0.065, 0.04), (0.22, 0.14, 0.08), (0.30, 0.22, 0.13), peel_amt=0.30)
    m_wood = pbr("MAT_501_AltarWood", rough=0.80, bc=wbc, rimg=wr, nimg=wnrm)
    cbc, cr, cnrm = gen_crepe_paper("501_MourningCloth", 5012, (0.86, 0.84, 0.74), grime_amt=0.42)
    m_cloth = pbr("MAT_501_MourningCloth", rough=0.94, bc=cbc, rimg=cr, nimg=cnrm)
    pbc, pr = gen_portrait_face_tex("501_Portrait", 5013)
    m_portrait = pbr("MAT_501_Portrait", rough=0.30, bc=pbc, rimg=pr)
    m_black = pbr("MAT_501_BlackLacquer", (0.018, 0.016, 0.016), rough=0.42)
    m_brass = pbr("MAT_501_Brass", (0.52, 0.36, 0.12), rough=0.44, metal=0.86)
    abc, ar, anrm, aem = gen_burnt_ash("501_IncenseAsh", 5014, with_embers=True)
    m_ash = pbr("MAT_501_IncenseAsh", rough=0.96, bc=abc, rimg=ar, nimg=anrm, nstrength=0.9, emit_img=aem, emit_str=0.55)
    m_wax = pbr("MAT_501_CandleWax", (0.90, 0.87, 0.78), rough=0.58)
    m_flame = pbr("MAT_501_CandleFlame", (1.0, 0.62, 0.20), rough=0.5, emit=(1.0, 0.52, 0.14), emit_str=2.2)
    m_incense = pbr("MAT_501_Incense", (0.42, 0.16, 0.10), rough=0.9)
    jbc, jr, jnrm = gen_crepe_paper("501_JossPaper", 5015, (0.80, 0.69, 0.36), grime_amt=0.5)
    m_joss = pbr("MAT_501_JossPaper", rough=0.92, bc=jbc, rimg=jr, nimg=jnrm)
    m_foil = pbr("MAT_501_TinFoil", (0.74, 0.72, 0.66), rough=0.30, metal=0.9)

    mb = MB([m_wood, m_cloth, m_portrait, m_black, m_brass, m_ash, m_wax, m_flame, m_incense, m_joss, m_foil], uv_scale=1.5)
    # 供桌：桌面 + 望板 + 四腿 + 横枨
    mb.box(-0.70, 0.70, -0.30, 0.30, 0.80, 0.86, m_wood, bevel=0.008)
    mb.box(-0.66, 0.66, -0.26, 0.26, 0.70, 0.80, m_wood)
    for sx in (-0.62, 0.62):
        for sy in (-0.24, 0.24):
            mb.box(sx - 0.04, sx + 0.04, sy - 0.04, sy + 0.04, 0.0, 0.72, m_wood, bevel=0.006)
    for sy in (-0.24, 0.24):
        mb.box(-0.62, 0.62, sy - 0.022, sy + 0.022, 0.16, 0.22, m_wood)
    for sx in (-0.62, 0.62):
        mb.box(sx - 0.022, sx + 0.022, -0.24, 0.24, 0.30, 0.36, m_wood)
    # 垂地素白孝幛：顶面 + 前后垂褶
    mb.box(-0.68, 0.68, -0.305, 0.305, 0.862, 0.872, m_cloth)
    rng = np.random.default_rng(5016)
    for i in range(17):
        x0 = -0.68 + i * 0.08
        dy = -0.335 - (0.012 if i % 2 == 0 else 0.0) - rng.uniform(0.0, 0.008)
        mb.box(x0, x0 + 0.082, dy, dy + 0.018, 0.03, 0.868, m_cloth, rot=(0.0, rng.uniform(-0.012, 0.012), 0.0), pivot=(x0 + 0.04, dy, 0.868))
    for i in range(15):
        x0 = -0.66 + i * 0.088
        mb.box(x0, x0 + 0.09, 0.305, 0.322, 0.05, 0.868, m_cloth)
    # 遗像：深木底座 + 黑漆框 + 烟熏玻璃
    mb.box(-0.20, 0.20, 0.10, 0.24, 0.872, 0.94, m_wood, bevel=0.006)
    mb.box(-0.19, 0.19, 0.135, 0.185, 0.94, 1.40, m_black, bevel=0.006)
    mb.decal_quad((-0.155, 0.132, 0.985), (0.155, 0.132, 0.985), (0.155, 0.132, 1.365), (-0.155, 0.132, 1.365), m_portrait)
    # 牌位
    mb.box(-0.075, 0.075, -0.02, 0.06, 0.872, 0.905, m_wood, bevel=0.004)
    mb.box(-0.055, 0.055, -0.012, 0.05, 0.905, 1.075, m_black, bevel=0.006)
    # 铜三足香炉 + 炉灰 + 三支香
    mb.lathe((0.0, -0.10, 0.872), [(0.070, 0.045), (0.105, 0.075), (0.112, 0.125), (0.090, 0.160), (0.102, 0.178)], m_brass, segs=18)
    for a in (0.4, 2.5, 4.6):
        mb.cyl((math.cos(a) * 0.065, -0.10 + math.sin(a) * 0.065, 0.895), "z", 0.012, 0.05, m_brass, segs=8)
    mb.cyl((0.0, -0.10, 1.035), "z", 0.088, 0.012, m_ash, segs=16)
    for dx, tilt in ((-0.028, 0.05), (0.0, 0.0), (0.028, -0.05)):
        mb.cyl((dx, -0.10, 1.135), "z", 0.004, 0.20, m_incense, segs=6, rot_euler=(0.0, tilt, 0.0))
    # 烛台 + 滴泪白蜡烛 + 暖橘烛焰
    for sx in (-0.36, 0.36):
        mb.lathe((sx, -0.12, 0.872), [(0.058, 0.0), (0.060, 0.014), (0.022, 0.030), (0.016, 0.150), (0.046, 0.165), (0.046, 0.178)], m_brass, segs=14)
        mb.cyl((sx, -0.12, 1.150), "z", 0.020, 0.20, m_wax, segs=10)
        mb.sphere((sx, -0.12, 1.160), 0.026, m_wax, u_segs=8, v_segs=6, scale=(1.0, 1.25, 0.5))
        mb.sphere((sx + 0.016, -0.132, 1.105), 0.009, m_wax, u_segs=6, v_segs=4, scale=(0.8, 0.8, 2.4))
        mb.sphere((sx - 0.012, -0.128, 1.085), 0.008, m_wax, u_segs=6, v_segs=4, scale=(0.8, 0.8, 2.8))
        mb.sphere((sx, -0.12, 1.292), 0.020, m_flame, u_segs=8, v_segs=6, scale=(0.72, 0.72, 1.9))
    # 左侧黄草纸沓 + 锡箔纸斗
    for i in range(5):
        mb.box(-0.63 + i * 0.006, -0.47 + i * 0.006, -0.20 + i * 0.004, -0.03 + i * 0.004, 0.872 + i * 0.008, 0.880 + i * 0.008, m_joss, rot=(0.0, 0.0, 0.04 * (i - 2)), pivot=(-0.55, -0.11, 0.89))
    mb.lathe((-0.555, 0.02, 0.872), [(0.060, 0.0), (0.085, 0.012), (0.118, 0.100), (0.124, 0.118)], m_foil, segs=12)
    return finish(mb, "prop_501_mourning_altar_90s", scale=(1.0, 0.93, 1.0))


# =============================================================================
# 3. 道具 2: 501 三脚青竹篾花圈
# =============================================================================
def build_501_funeral_wreath(blockout=False):
    gbc, gr, gnrm = gen_green_bamboo_tex("501_WreathBamboo", 5021)
    m_bamboo = pbr("MAT_501_WreathBamboo", rough=0.74, bc=gbc, rimg=gr, nimg=gnrm)
    wbc, wr, wnrm = gen_crepe_paper("501_WreathWhite", 5022, (0.90, 0.89, 0.82), grime_amt=0.34)
    m_white = pbr("MAT_501_WreathWhite", rough=0.92, bc=wbc, rimg=wr, nimg=wnrm)
    ybc, yr, ynrm = gen_crepe_paper("501_WreathYellow", 5023, (0.90, 0.82, 0.48), grime_amt=0.30)
    m_yellow = pbr("MAT_501_WreathYellow", rough=0.92, bc=ybc, rimg=yr, nimg=ynrm)
    dbc, dr = gen_glyph_paper_tex("501_WreathDian", 5024, "奠")
    m_dian = pbr("MAT_501_WreathDian", rough=0.93, bc=dbc, rimg=dr)
    m_dark = pbr("MAT_501_WreathTwine", (0.16, 0.12, 0.07), rough=0.9)

    mb = MB([m_bamboo, m_white, m_yellow, m_dian, m_dark], uv_scale=1.7)
    tilt = math.radians(10.0)
    zc, yc = 1.02, 0.0

    def tp(x, y, z):
        dz = z - zc
        return (x, y + dz * math.sin(tilt), zc + dz * math.cos(tilt))

    # 三脚支架（两前脚 + 一后撑）
    mb.tube_path([(-0.30, -0.16, 0.0), (-0.20, -0.05, 0.62), (-0.05, 0.03, 1.02)], 0.017, m_bamboo, segs=8)
    mb.tube_path([(0.30, -0.16, 0.0), (0.20, -0.05, 0.62), (0.05, 0.03, 1.02)], 0.017, m_bamboo, segs=8)
    mb.tube_path([(0.0, 0.30, 0.0), (0.0, 0.14, 0.58), (0.0, 0.05, 0.98)], 0.017, m_bamboo, segs=8)
    mb.tube_path([(-0.25, -0.10, 0.34), (0.25, -0.10, 0.34)], 0.012, m_bamboo, segs=6)
    mb.tube_path([(-0.22, -0.06, 0.56), (0.0, 0.16, 0.50)], 0.010, m_bamboo, segs=6)
    mb.tube_path([(0.22, -0.06, 0.56), (0.0, 0.16, 0.50)], 0.010, m_bamboo, segs=6)
    # 篾圈骨架
    ring_pts = []
    for i in range(25):
        a = 2 * math.pi * i / 24
        ring_pts.append(tp(math.cos(a) * 0.30, 0.0, zc + math.sin(a) * 0.30))
    mb.tube_path(ring_pts, 0.012, m_bamboo, segs=6, cap_ends=False)
    # 立体菊花簇：内外双环错落
    rng = np.random.default_rng(5025)
    for ring_r, count, rad in ((0.30, 20, 0.078), (0.215, 13, 0.066)):
        for i in range(count):
            a = 2 * math.pi * (i + rng.uniform(-0.22, 0.22)) / count
            c = tp(math.cos(a) * ring_r, -0.050 + rng.uniform(-0.022, 0.018), zc + math.sin(a) * ring_r)
            mat = m_yellow if (i % 4 == 1) else m_white
            mb.icosphere(c, rad * rng.uniform(0.86, 1.14), mat, subdiv=1, scale=(1.0, 0.62, 1.0), jitter=0.26, rng=rng)
    # 白宣纸圆心 + 手写「奠」
    mb.disc_uv(tp(0.0, -0.098, zc), 0.155, m_dian, segs=28, axis="-y", flip=True)
    # 两条略微飘偏的素白挽联飘带
    for sx, sway in ((-0.13, -0.05), (0.13, 0.06)):
        pts = []
        for k in range(7):
            t = k / 6.0
            pts.append((sx + sway * t * t + 0.012 * math.sin(t * 5.0), -0.105 - 0.02 * math.sin(t * 3.1), 0.70 - 0.58 * t))
        for k in range(len(pts) - 1):
            p0, p1 = Vector(pts[k]), Vector(pts[k + 1])
            mb.tube_path([p0, p1], 0.034, m_white, segs=4, cap_ends=False)
    mb.sphere((0.0, -0.105, 0.70), 0.03, m_dark, u_segs=6, v_segs=4, scale=(2.4, 0.6, 0.5))
    return finish(mb, "prop_501_funeral_wreath_90s", scale=(1.0, 0.94, 1.0))


# =============================================================================
# 4. 道具 3: 505 戏班樟木大衣箱
# =============================================================================
def build_505_opera_trunk(blockout=False):
    wbc, wr, wnrm = gen_peeling_wood("505_TrunkWood", 5051, (0.20, 0.035, 0.03), (0.36, 0.07, 0.05), (0.40, 0.28, 0.16), peel_amt=0.44)
    m_wood = pbr("MAT_505_TrunkWood", rough=0.76, bc=wbc, rimg=wr, nimg=wnrm)
    m_frame = pbr("MAT_505_TrunkFrame", (0.10, 0.045, 0.03), rough=0.68)
    m_brass = pbr("MAT_505_Brass", (0.55, 0.40, 0.14), rough=0.42, metal=0.88)
    m_iron = pbr("MAT_505_Iron", (0.11, 0.10, 0.10), rough=0.66, metal=0.72)
    rbc, rr, rnrm = gen_embroidery_tex("505_RedSleeve", 5052, (0.42, 0.05, 0.05), [0.86, 0.84, 0.78])
    m_red = pbr("MAT_505_RedSleeve", rough=0.86, bc=rbc, rimg=rr, nimg=rnrm)
    bbc, br, bnrm = gen_embroidery_tex("505_MoonSleeve", 5053, (0.78, 0.80, 0.82), [0.52, 0.10, 0.10])
    m_moon = pbr("MAT_505_MoonSleeve", rough=0.86, bc=bbc, rimg=br, nimg=bnrm)
    m_lacquer = pbr("MAT_505_HeadBox", (0.05, 0.02, 0.02), rough=0.34)
    m_gold = pbr("MAT_505_GoldTrim", (0.66, 0.50, 0.18), rough=0.40, metal=0.85)
    m_dark = pbr("MAT_505_InnerDark", (0.015, 0.012, 0.012), rough=0.95)

    mb = MB([m_wood, m_frame, m_brass, m_iron, m_red, m_moon, m_lacquer, m_gold, m_dark], uv_scale=1.6)
    W, D, H = 1.02, 0.47, 0.42
    # 箱体（五面 + 内腔暗底）
    mb.box(-W / 2, W / 2, -D / 2, D / 2, 0.0, 0.045, m_frame)
    for sx in (-1, 1):
        mb.box(sx * (W / 2 - 0.03) - 0.03, sx * (W / 2 - 0.03) + 0.03, -D / 2, D / 2, 0.045, H, m_wood)
    mb.box(-W / 2 + 0.06, W / 2 - 0.06, D / 2 - 0.03, D / 2, 0.045, H, m_wood)
    mb.box(-W / 2 + 0.06, W / 2 - 0.06, -D / 2, -D / 2 + 0.03, 0.045, H, m_wood)
    mb.box(-W / 2 + 0.06, W / 2 - 0.06, -D / 2 + 0.03, D / 2 - 0.03, 0.045, 0.075, m_dark)
    # 木框包边
    for z0, z1 in ((0.045, 0.105), (H - 0.06, H)):
        mb.box(-W / 2 - 0.006, W / 2 + 0.006, -D / 2 - 0.006, -D / 2 + 0.02, z0, z1, m_frame)
        mb.box(-W / 2 - 0.006, W / 2 + 0.006, D / 2 - 0.02, D / 2 + 0.006, z0, z1, m_frame)
        for sx in (-1, 1):
            mb.box(sx * W / 2 - 0.02, sx * W / 2 + 0.02, -D / 2, D / 2, z0, z1, m_frame)
    # 8 角黄铜包角
    for sx in (-1, 1):
        for sy in (-1, 1):
            for zc in (0.085, H - 0.04):
                mb.box(sx * (W / 2 - 0.03) - 0.042, sx * (W / 2 - 0.03) + 0.042, sy * (D / 2 - 0.03) - 0.042, sy * (D / 2 - 0.03) + 0.042, zc - 0.04, zc + 0.04, m_brass, bevel=0.006)
    # 正面铜锁扣舌片 + 两侧铁环提手
    mb.box(-0.055, 0.055, -D / 2 - 0.014, -D / 2, H - 0.13, H - 0.02, m_brass, bevel=0.004)
    mb.cyl((0.0, -D / 2 - 0.018, H - 0.055), "y", 0.014, 0.016, m_iron, segs=8)
    mb.box(-0.022, 0.022, -D / 2 - 0.026, -D / 2 - 0.012, H - 0.20, H - 0.10, m_brass)
    for sx in (-1, 1):
        mb.box(sx * (W / 2 + 0.004), sx * (W / 2 + 0.018), -0.07, 0.07, 0.30, 0.36, m_iron)
        ring = [(sx * (W / 2 + 0.024), math.cos(a) * 0.055, 0.255 + math.sin(a) * 0.055) for a in np.linspace(0, 2 * math.pi, 13)]
        mb.tube_path(ring, 0.008, m_iron, segs=6, cap_ends=False)
    # 箱盖绕后铰链半掀 36°
    ang = math.radians(36.0)
    hinge = (0.0, D / 2, H)
    mb.box(-W / 2, W / 2, -D / 2, D / 2, H, H + 0.06, m_wood, rot=(-ang, 0.0, 0.0), pivot=hinge, bevel=0.006)
    mb.box(-W / 2 - 0.006, W / 2 + 0.006, -D / 2 - 0.006, D / 2 + 0.006, H + 0.058, H + 0.07, m_frame, rot=(-ang, 0.0, 0.0), pivot=hinge)
    for sx in (-0.36, 0.36):
        mb.cyl((sx, D / 2 + 0.004, H), "x", 0.016, 0.09, m_brass, segs=8)
    # 箱内堆叠水袖布褶（垂搭出箱沿）
    rng = np.random.default_rng(5054)
    for i in range(9):
        x = -0.40 + i * 0.10 + rng.uniform(-0.02, 0.02)
        mat = m_red if i % 3 != 1 else m_moon
        mb.sphere((x, -0.03 + rng.uniform(-0.06, 0.05), H - 0.035 + rng.uniform(0.0, 0.05)), 0.095, mat, u_segs=9, v_segs=6, scale=(1.05, 1.45, 0.48), jitter=0.16, rng=rng)
    mb.sphere((-0.20, -D / 2 + 0.02, H - 0.02), 0.085, m_red, u_segs=8, v_segs=6, scale=(1.5, 0.55, 1.9), jitter=0.14, rng=rng)
    mb.sphere((0.16, -D / 2 + 0.015, H - 0.03), 0.080, m_moon, u_segs=8, v_segs=6, scale=(1.7, 0.50, 1.7), jitter=0.14, rng=rng)
    for x, mat in ((-0.34, m_moon), (-0.02, m_red), (0.34, m_red)):
        mb.box(x - 0.085, x + 0.085, -D / 2 - 0.035, -D / 2 + 0.02, H - 0.20, H - 0.01, mat, rot=(0.10, 0.0, rng.uniform(-0.12, 0.12)), pivot=(x, -D / 2, H))
    # 漆木戏曲头面盒
    mb.box(0.24, 0.46, -0.12, 0.10, H + 0.02, H + 0.12, m_lacquer, bevel=0.008, rot=(0.0, 0.0, -0.16), pivot=(0.35, 0.0, H + 0.07))
    mb.box(0.235, 0.465, -0.125, 0.105, H + 0.118, H + 0.128, m_gold, rot=(0.0, 0.0, -0.16), pivot=(0.35, 0.0, H + 0.07))
    mb.sphere((0.35, -0.13, H + 0.07), 0.016, m_gold, u_segs=6, v_segs=4)
    return finish(mb, "prop_505_opera_trunk_90s", scale=(0.97, 1.0, 1.0))


# =============================================================================
# 5. 道具 4: 505 无头空袖戏袍衣架
# =============================================================================
def build_505_costume_rack(blockout=False):
    wbc, wr, wnrm = gen_peeling_wood("505_RackWood", 5061, (0.10, 0.06, 0.035), (0.22, 0.13, 0.075), (0.30, 0.22, 0.14), peel_amt=0.26)
    m_wood = pbr("MAT_505_RackWood", rough=0.78, bc=wbc, rimg=wr, nimg=wnrm)
    rbc, rr, rnrm = gen_crepe_paper("505_RobeWhite", 5062, (0.87, 0.85, 0.76), grime_amt=0.40)
    m_robe = pbr("MAT_505_RobeWhite", rough=0.90, bc=rbc, rimg=rr, nimg=rnrm)
    tbc, tr, tnrm = gen_crepe_paper("505_RobeTrim", 5063, (0.40, 0.05, 0.05), accent_col=(0.72, 0.58, 0.24), grime_amt=0.26)
    m_trim = pbr("MAT_505_RobeTrim", rough=0.86, bc=tbc, rimg=tr, nimg=tnrm)
    m_cavity = pbr("MAT_505_NeckCavity", (0.010, 0.008, 0.008), rough=0.98)
    m_iron = pbr("MAT_505_RackHook", (0.14, 0.13, 0.12), rough=0.6, metal=0.8)

    mb = MB([m_wood, m_robe, m_trim, m_cavity, m_iron], uv_scale=1.5)
    # 工字底座 + 双立柱 + 顶横梁
    for sy in (-0.19, 0.19):
        mb.box(-0.42, 0.42, sy - 0.035, sy + 0.035, 0.0, 0.06, m_wood, bevel=0.008)
    for sx in (-0.40, 0.40):
        mb.box(sx - 0.035, sx + 0.035, -0.20, 0.20, 0.0, 0.06, m_wood, bevel=0.006)
        mb.box(sx - 0.026, sx + 0.026, -0.026, 0.026, 0.05, 1.70, m_wood, bevel=0.005)
        mb.box(sx - 0.045, sx + 0.045, -0.045, 0.045, 0.05, 0.10, m_wood)
    mb.box(-0.46, 0.46, -0.03, 0.03, 1.68, 1.74, m_wood, bevel=0.008)
    mb.box(-0.40, 0.40, -0.02, 0.02, 1.58, 1.63, m_wood)
    # 斜肩木衣架 + 铁钩
    mb.tube_path([(-0.24, 0.0, 1.46), (0.0, 0.0, 1.60), (0.24, 0.0, 1.46)], 0.016, m_wood, segs=6)
    mb.tube_path([(0.0, 0.0, 1.60), (0.0, 0.0, 1.67), (0.0, -0.035, 1.70), (0.0, -0.06, 1.66)], 0.007, m_iron, segs=6)
    # 无头空袖戏袍躯干（领口深黑空腔）
    mb.lathe((0.0, 0.0, 0.0), [(0.245, 0.06), (0.235, 0.14), (0.205, 0.55), (0.185, 0.95), (0.200, 1.25), (0.215, 1.40), (0.150, 1.49), (0.085, 1.535)], m_robe, segs=20)
    mb.cyl((0.0, 0.0, 1.535), "z", 0.083, 0.006, m_cavity, segs=16)
    mb.lathe((0.0, 0.0, 0.0), [(0.092, 1.50), (0.100, 1.535), (0.088, 1.56)], m_trim, segs=16, cap_bot=False, cap_top=False)
    # 暗红镶边：前襟 + 下摆 + 腰饰
    mb.box(-0.035, 0.035, -0.238, -0.205, 0.10, 1.46, m_trim)
    mb.lathe((0.0, 0.0, 0.0), [(0.250, 0.06), (0.246, 0.15)], m_trim, segs=20, cap_bot=False, cap_top=False)
    mb.lathe((0.0, 0.0, 0.0), [(0.192, 0.93), (0.196, 0.99)], m_trim, segs=20, cap_bot=False, cap_top=False)
    # 底部褶皱微翘离地 0.06m
    rng = np.random.default_rng(5064)
    for i in range(14):
        a = 2 * math.pi * i / 14
        r = 0.255 + rng.uniform(-0.012, 0.012)
        mb.sphere((math.cos(a) * r, math.sin(a) * r * 0.92, 0.085 + rng.uniform(0.0, 0.02)), 0.055, m_robe, u_segs=7, v_segs=5, scale=(0.72, 0.72, 1.25), jitter=0.18, rng=rng)
    # 双侧超长垂地空水袖（自然略微前摆）
    for sx in (-1, 1):
        pts = [
            (sx * 0.20, 0.0, 1.42),
            (sx * 0.33, -0.015, 1.30),
            (sx * 0.385, -0.045, 1.02),
            (sx * 0.395, -0.085, 0.62),
            (sx * 0.375, -0.135, 0.26),
            (sx * 0.335, -0.175, 0.075),
        ]
        mb.tube_path(pts, 0.062, m_robe, segs=10)
        mb.tube_path([pts[-2], pts[-1]], 0.070, m_trim, segs=10)
        mb.sphere((sx * 0.335, -0.180, 0.085), 0.072, m_trim, u_segs=8, v_segs=6, scale=(1.0, 1.15, 0.42))
        # 袖口空腔
        mb.cyl((sx * 0.335, -0.178, 0.058), "z", 0.050, 0.008, m_cavity, segs=10)
    return finish(mb, "prop_505_costume_rack_90s", scale=(1.0, 0.80, 1.0))


# =============================================================================
# 6. 道具 5: 5F 铸铁消防离心水泵机组
# =============================================================================
def build_5f_fire_pump(blockout=False):
    sbc, sr, snrm = gen_rusted_metal("5F_PumpSteel", 5071, (0.20, 0.21, 0.21), rust_amt=0.60)
    m_steel = pbr("MAT_5F_PumpSteel", rough=0.76, metal=0.66, bc=sbc, rimg=sr, nimg=snrm, nstrength=0.95)
    gbc, gr, gnrm = gen_rusted_metal("5F_PumpGreen", 5072, (0.14, 0.24, 0.14), rust_amt=0.50)
    m_green = pbr("MAT_5F_PumpGreen", rough=0.70, metal=0.48, bc=gbc, rimg=gr, nimg=gnrm, nstrength=0.9)
    zbc, zr, znrm = gen_rusted_metal("5F_PumpZinc", 5073, (0.50, 0.52, 0.52), rust_amt=0.34, streaks=False)
    m_zinc = pbr("MAT_5F_PumpZinc", rough=0.52, metal=0.80, bc=zbc, rimg=zr, nimg=znrm)
    rbc, rr, rnrm = gen_rusted_metal("5F_PumpRed", 5074, (0.56, 0.07, 0.05), rust_amt=0.46)
    m_red = pbr("MAT_5F_PumpRedValve", rough=0.66, metal=0.50, bc=rbc, rimg=rr, nimg=rnrm)
    pbc, pr = gen_pressure_gauge_tex("5F_PumpGauge", 5075)
    m_gauge = pbr("MAT_5F_PumpGauge", rough=0.20, bc=pbc, rimg=pr)
    m_bolt = pbr("MAT_5F_PumpBolt", (0.24, 0.22, 0.20), rough=0.55, metal=0.85)
    m_dark = pbr("MAT_5F_PumpCavity", (0.02, 0.02, 0.02), rough=0.95)

    mb = MB([m_steel, m_green, m_zinc, m_red, m_gauge, m_bolt, m_dark], uv_scale=1.7)
    # 灰锈槽钢底座
    for sy in (-0.24, 0.24):
        mb.box(-0.58, 0.58, sy - 0.035, sy + 0.035, 0.0, 0.09, m_steel, bevel=0.006)
    for sx in (-0.52, -0.18, 0.18, 0.52):
        mb.box(sx - 0.035, sx + 0.035, -0.24, 0.24, 0.02, 0.085, m_steel)
    mb.box(-0.56, 0.56, -0.21, 0.21, 0.085, 0.105, m_steel)
    # 军绿异步电机（轴向 X）+ 散热肋片 + 接线盒 + 风扇罩
    ex, ez, er = -0.26, 0.33, 0.185
    mb.cyl((ex, 0.0, ez), "x", er, 0.46, m_green, segs=20)
    for i in range(9):
        mb.cyl((ex - 0.20 + i * 0.05, 0.0, ez), "x", er + 0.022, 0.012, m_green, segs=20)
    mb.cyl((ex - 0.285, 0.0, ez), "x", er + 0.006, 0.11, m_steel, segs=20)
    mb.cyl((ex - 0.343, 0.0, ez), "x", er * 0.55, 0.012, m_dark, segs=16)
    mb.box(ex - 0.09, ex + 0.07, -0.07, 0.07, ez + er - 0.01, ez + er + 0.085, m_green, bevel=0.008)
    mb.cyl((ex - 0.01, -0.075, ez + er + 0.04), "y", 0.022, 0.03, m_steel, segs=10)
    for sy in (-0.14, 0.14):
        mb.box(ex - 0.19, ex + 0.19, sy - 0.03, sy + 0.03, 0.105, 0.16, m_green)
    # 联轴器护罩
    mb.cyl((0.075, 0.0, ez), "x", 0.105, 0.16, m_steel, segs=16)
    mb.box(0.00, 0.15, -0.12, 0.12, 0.105, ez, m_steel)
    # 蜗壳铸铁水泵头
    px, pz = 0.36, 0.33
    mb.cyl((px, 0.0, pz), "x", 0.20, 0.16, m_steel, segs=22)
    mb.cyl((px - 0.10, 0.0, pz), "x", 0.085, 0.06, m_steel, segs=14)
    mb.cyl((px + 0.09, 0.0, pz), "x", 0.125, 0.03, m_steel, segs=18)
    mb.cyl((px + 0.108, 0.0, pz), "x", 0.045, 0.012, m_dark, segs=12)
    mb.box(px - 0.07, px + 0.07, -0.15, 0.15, 0.105, 0.20, m_steel)
    # 向上法兰镀锌钢管 + 螺栓
    mb.cyl((px, 0.0, pz + 0.27), "z", 0.062, 0.26, m_zinc, segs=14)
    mb.cyl((px, 0.0, pz + 0.395), "z", 0.105, 0.022, m_zinc, segs=16)
    for i in range(8):
        a = 2 * math.pi * i / 8
        mb.cyl((px + math.cos(a) * 0.086, math.sin(a) * 0.086, pz + 0.412), "z", 0.011, 0.014, m_bolt, segs=6)
    # 向侧法兰镀锌钢管
    mb.cyl((px, -0.22, pz), "y", 0.058, 0.20, m_zinc, segs=14)
    mb.cyl((px, -0.325, pz), "y", 0.100, 0.022, m_zinc, segs=16)
    for i in range(8):
        a = 2 * math.pi * i / 8
        mb.cyl((px + math.cos(a) * 0.082, -0.342, pz + math.sin(a) * 0.082), "y", 0.011, 0.014, m_bolt, segs=6)
    # 锈红十字手轮闸阀
    vx, vy, vz = px, -0.15, pz + 0.15
    mb.cyl((vx, vy, vz), "z", 0.050, 0.20, m_red, segs=12)
    mb.cyl((vx, vy, vz + 0.14), "z", 0.012, 0.10, m_bolt, segs=8)
    wheel = [(vx + math.cos(a) * 0.105, vy + math.sin(a) * 0.105, vz + 0.19) for a in np.linspace(0, 2 * math.pi, 17)]
    mb.tube_path(wheel, 0.011, m_red, segs=6, cap_ends=False)
    for a in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        mb.tube_path([(vx, vy, vz + 0.19), (vx + math.cos(a) * 0.105, vy + math.sin(a) * 0.105, vz + 0.19)], 0.008, m_red, segs=6)
    mb.sphere((vx, vy, vz + 0.19), 0.022, m_red, u_segs=8, v_segs=6)
    # 白色表盘指针压力表
    gx, gy, gz = px - 0.16, -0.20, pz + 0.20
    mb.cyl((gx, gy, gz - 0.07), "z", 0.012, 0.14, m_bolt, segs=8)
    mb.cyl((gx, gy + 0.012, gz), "y", 0.070, 0.034, m_steel, segs=18)
    mb.disc_uv((gx, gy - 0.008, gz), 0.062, m_gauge, segs=20, axis="-y", flip=True)
    return finish(mb, "prop_5f_fire_pump_90s")


# =============================================================================
# 7. 导出 / 校验 / 3x2 棚拍合成
# =============================================================================
def read_glb_json(path):
    with open(path, "rb") as f:
        magic, _ver, _length = struct.unpack("<III", f.read(12))
        assert magic == 0x46546C67, f"{path}: not a GLB"
        clen, ctype = struct.unpack("<II", f.read(8))
        assert ctype == 0x4E4F534A, f"{path}: first chunk is not JSON"
        return json.loads(f.read(clen).decode("utf-8"))


def main():
    args = parse_cli_args()
    blockout = args["blockout"]
    specs = [
        ("prop_501_mourning_altar_90s", "1 501 MOURNING ALTAR", build_501_mourning_altar, (1.48, 1.42, 0.64), dict(cam_loc=(1.35, -2.55, 1.35), target=(0.0, 0.0, 0.70), floor_z=0.0, wall_y=0.50, key_e=290.0)),
        ("prop_501_funeral_wreath_90s", "2 501 FUNERAL WREATH", build_501_funeral_wreath, (0.86, 1.52, 0.48), dict(cam_loc=(0.95, -2.30, 1.20), target=(0.0, 0.0, 0.76), floor_z=0.0, wall_y=0.40, key_e=280.0)),
        ("prop_505_opera_trunk_90s", "3 505 OPERA TRUNK", build_505_opera_trunk, (1.08, 0.76, 0.58), dict(cam_loc=(1.10, -1.70, 1.05), target=(0.0, 0.0, 0.34), floor_z=0.0, wall_y=0.45, key_e=270.0)),
        ("prop_505_costume_rack_90s", "4 505 COSTUME RACK", build_505_costume_rack, (0.96, 1.78, 0.44), dict(cam_loc=(1.05, -2.75, 1.25), target=(0.0, 0.0, 0.88), floor_z=0.0, wall_y=0.35, key_e=290.0)),
        ("prop_5f_fire_pump_90s", "5 5F FIRE PUMP", build_5f_fire_pump, (1.24, 1.12, 0.66), dict(cam_loc=(1.20, -1.90, 1.05), target=(0.0, 0.0, 0.42), floor_z=0.0, wall_y=0.50, key_e=280.0)),
    ]

    tmp_dir = tempfile.mkdtemp(prefix="xingfuli_f5_")
    panel_paths, reports = [], []
    for prop_name, label, builder, max_dims, cam_cfg in specs:
        clear_scene()
        objs = builder(blockout=blockout)
        tris = count_tris(objs)
        glb_name = f"{prop_name}.glb"
        out_glb = os.path.join(tmp_dir if blockout else MODELS_DIR, glb_name)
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
        print(f"GLB_OK {glb_name} | size={size_b / 1024:.1f}KB ({size_b}B) | tris={tris} | q={jpeg_q} | ThreeJS_size=({vsize[0]:.3f}, {vsize[1]:.3f}, {vsize[2]:.3f}) | minY={vmin[1]:.3f}")
        p_png = os.path.join(tmp_dir, f"{prop_name}.png")
        render_asset_panel(p_png, **cam_cfg)
        panel_paths.append(p_png)

    # 材质名硬校验（glTF JSON）
    altar_glb = os.path.join(tmp_dir if blockout else MODELS_DIR, "prop_501_mourning_altar_90s.glb")
    altar_mats = {m.get("name") for m in read_glb_json(altar_glb).get("materials", [])}
    for required in ("MAT_501_CandleFlame", "MAT_501_IncenseAsh"):
        assert required in altar_mats, f"missing material {required} in altar GLB (got {sorted(altar_mats)})"
    print("MATERIAL_OK MAT_501_CandleFlame MAT_501_IncenseAsh")

    # 合成 3x2 棚拍验收图（1920 x 960），第 6 格为暗底汇总面板
    clear_scene()
    imgs = [load_png_rgb(p) for p in panel_paths]
    for img_arr, (_glb_name, label, tris, size_b, _q, _vmin, _vmax, vsize) in zip(imgs, reports):
        fill_rect_top(img_arr, 8, 8, 16 + len(label) * 14, 36, [0.05, 0.055, 0.065], alpha=0.82)
        draw_text_5x7(img_arr, label, 14, 15, 2.2, [0.96, 0.90, 0.68], spacing=1)
        dim_txt = f"{vsize[0]:.2f}X{vsize[1]:.2f}X{vsize[2]:.2f}M | {size_b/1024:.0f}KB | {tris}T"
        fill_rect_top(img_arr, 8, 444, 16 + len(dim_txt) * 11, 470, [0.05, 0.055, 0.065], alpha=0.82)
        draw_text_5x7(img_arr, dim_txt, 14, 451, 1.8, [0.68, 0.88, 0.78], spacing=1)

    info = np.zeros((480, 640, 3), np.float32)
    info[:] = np.array([0.035, 0.04, 0.05], np.float32)
    draw_text_5x7(info, "5F 90S PROPS", 28, 34, 3.4, [0.96, 0.90, 0.68], spacing=1)
    draw_line_top(info, 28, 62, 612, 62, [0.55, 0.48, 0.28], thickness=2.0)
    for i, (glb_name, _label, tris, size_b, _q, _vmin, _vmax, vsize) in enumerate(reports):
        y = 92 + i * 68
        short = glb_name.replace("prop_", "").replace("_90s.glb", "").upper()
        draw_text_5x7(info, f"{i + 1} {short}", 28, y, 2.0, [0.86, 0.84, 0.76], spacing=1)
        draw_text_5x7(info, f"{vsize[0]:.2f}X{vsize[1]:.2f}X{vsize[2]:.2f}M  {size_b/1024:.0f}KB  {tris}T", 28, y + 26, 1.7, [0.62, 0.86, 0.74], spacing=1)
    draw_text_5x7(info, "ALL MINY=0  ALL <450KB  OK", 28, 444, 1.8, [0.94, 0.62, 0.30], spacing=1)
    imgs.append(info)

    top_row = np.concatenate([imgs[0], imgs[1], imgs[2]], axis=1)
    bot_row = np.concatenate([imgs[3], imgs[4], imgs[5]], axis=1)
    comp = np.concatenate([bot_row, top_row], axis=0)
    comp[478:482, :, :] = 0.05
    for cx in (640, 1280):
        comp[:, cx - 2 : cx + 2, :] = 0.05

    H, W = comp.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(comp, 0.0, 1.0)
    out_img = bpy.data.images.new("Floor5PropsPreview3x2", width=W, height=H, alpha=False)
    out_img.pixels.foreach_set(rgba.ravel())
    out_img.filepath_raw = PREVIEW_OUT
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    print(f"PREVIEW_3X2_SAVED={PREVIEW_OUT}")
    print("SUMMARY_BEGIN")
    for glb_name, _label, tris, size_b, _q, _vmin, _vmax, vsize in reports:
        print(f"SUMMARY {glb_name} | {vsize[0]:.3f} x {vsize[1]:.3f} x {vsize[2]:.3f} m | {size_b / 1024:.1f} KB | {tris} tris")
    print("SUMMARY_END")


if __name__ == "__main__":
    main()
