#!/usr/bin/env python3
"""
Headless Blender 4.5.17 + MPFB2 v2.0.18 Anatomical 3D Human & First-Person Hand Builder
for 《幸福里 404：夜间抄表守则》 (Buckshot-Roulette 3D Cinema Pipeline).

Generates 4 fully rigged, subdivided, anatomically realistic .blend files (with ALL textures packed!)
under `d:\\scare_game\\art-source\\opening_cinema\\.cache\\3d_humans\\rigs\\`:
  1. `lin_suqiu_hi.blend`      - 62yo East Asian woman (林素秋), dignified weathered face, low hair bun,
                                  dark plum-floral 1990s blouse & dark trousers, full `default_no_toes` rig.
  2. `lao_zhou_hi.blend`       - 50yo East Asian man (老周), tired lined weathered face + stubble tone,
                                  faded dark-navy cotton utility jacket + dark trousers, full `default_no_toes` rig.
  3. `director_he_hi.blend`    - 45yo East Asian man (何所长), sharp cold bureaucratic face, combed-back hair,
                                  thin 1990s silver-metal rectangular glasses (`kwnet_at_optical_glasses`),
                                  dark charcoal cadre jacket, full `default_no_toes` rig.
  4. `chenmo_fp_hand_hi.blend` - 23yo East Asian male TRUE ANATOMICAL 1st-person forearms + 5-finger hands
                                  (real MPFB2 sculpted palm pads, tendons, knuckles, fingernails, articulated
                                  3-phalanx finger bones + metacarpals, paired with tailored dark-navy cotton
                                  work-jacket sleeves & stitched cuffs — ZERO blocky primitives!).

Also renders a high-contrast 2x2 face + hand macro verification proof (`rigs_contact_proof.png`)
using EEVEE Next so every face, glasses frame, fabric crease, knuckle, and fingernail can be audited.

Run (NO `--factory-startup` so Blender loads the installed MPFB2 extension):
  F:\\Blender\\blender-4.5.17-windows-x64\\blender.exe -b -P build_anatomical_rigs.py
"""

from __future__ import annotations

import importlib
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

ROOT = Path(r"d:\scare_game")
OUT_DIR = ROOT / "art-source" / "opening_cinema" / ".cache" / "3d_humans" / "rigs"
PROOF_DIR = ROOT / "art-source" / "opening_cinema" / ".cache" / "3d_humans" / "proofs"
MPFB_DATA = Path(r"F:\Blender\blender-4.5.17-windows-x64\portable\extensions\.user\user_default\mpfb\data")


def mpfb_import(module_suffix: str, attr: str):
    for mod_name in list(sys.modules.keys()):
        if mod_name.endswith(module_suffix):
            mod = importlib.import_module(mod_name)
            return getattr(mod, attr)
    # Try explicit extension prefix
    full = f"bl_ext.user_default.{module_suffix}"
    mod = importlib.import_module(full)
    return getattr(mod, attr)


HumanService = mpfb_import("mpfb.services.humanservice", "HumanService")
TargetService = mpfb_import("mpfb.services.targetservice", "TargetService")
AssetService = mpfb_import("mpfb.services.assetservice", "AssetService")
ObjectService = mpfb_import("mpfb.services.objectservice", "ObjectService")
MaterialService = mpfb_import("mpfb.services.materialservice", "MaterialService")


def clear_scene() -> None:
    bpy.ops.wm.read_homefile(use_empty=True)
    # Ensure World exists with dark studio backdrop
    world = bpy.data.worlds.new("LookDevWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.015, 0.018, 0.022, 1.0)
        bg.inputs["Strength"].default_value = 0.6


def asset_path(rel: str) -> str:
    p = MPFB_DATA / rel
    if not p.exists():
        raise FileNotFoundError(f"Missing MPFB asset: {p}")
    return str(p)


def tint_material_hsv_or_rgb(
    obj: bpy.types.Object,
    tint_rgb: tuple[float, float, float],
    roughness: float | None = None,
    metallic: float | None = None,
    mix_factor: float = 0.72,
    alpha_clip: bool = False,
    specular_ior: float | None = None,
) -> None:
    """Cleanly recolor Makeskin/Principled materials while keeping original fabric crease/normal/bump textures."""
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue

        base_in = bsdf.inputs["Base Color"]
        if base_in.is_linked:
            src_socket = base_in.links[0].from_socket
            # Insert a Hue/Sat + Multiply/Mix RGB to desaturate noisy blue/stripes & recolor cleanly into 1999 tones
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.inputs["Saturation"].default_value = 0.25
            hsv.inputs["Value"].default_value = 1.05
            nt.links.new(src_socket, hsv.inputs["Color"])

            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MIX"
            mix.inputs["Factor"].default_value = mix_factor
            mix.inputs["B"].default_value = (*tint_rgb, 1.0)
            nt.links.new(hsv.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], base_in)
        else:
            base_in.default_value = (*tint_rgb, 1.0)

        if roughness is not None:
            r_in = bsdf.inputs["Roughness"]
            for lk in list(r_in.links):
                nt.links.remove(lk)
            r_in.default_value = roughness
        if metallic is not None:
            m_in = bsdf.inputs["Metallic"]
            for lk in list(m_in.links):
                nt.links.remove(lk)
            m_in.default_value = metallic
        if specular_ior is not None and "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = specular_ior
        if alpha_clip and hasattr(mat, "blend_method"):
            mat.blend_method = "CLIP"


def tune_glasses_material(obj: bpy.types.Object) -> None:
    """Make Director He's 1990s glasses razor-sharp dark-silver metal frame with ultra-clear subtle specular lenses."""
    # Separate lens vertices from frame vertices using UV/alpha of m_opticals01.png (lenses have lower alpha < 0.7)
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        img_node = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None)
        if not bsdf:
            continue

        # In m_opticals01.png, the frame has alpha ~1.0 (opaque) and lenses have semi-transparent alpha (~0.25-0.55).
        # Drive Metallic/Color/Alpha sharply from Image Alpha via a ColorRamp so the frame is crisp dark silver steel
        # and the lenses are crystal clear with a faint specular glint (NEVER foggy white!)
        if img_node:
            # Frame mask: alpha > 0.72 -> 1.0 (solid metal rim), else 0.0 (clear glass lens)
            ramp_mask = nt.nodes.new("ShaderNodeValToRGB")
            ramp_mask.color_ramp.elements[0].position = 0.65
            ramp_mask.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
            ramp_mask.color_ramp.elements[1].position = 0.80
            ramp_mask.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
            nt.links.new(img_node.outputs["Alpha"], ramp_mask.inputs["Fac"])

            # Base Color: rim = dark gunmetal silver (0.32, 0.34, 0.36), lens = clean dark-tinted glass
            mix_col = nt.nodes.new("ShaderNodeMix")
            mix_col.data_type = "RGBA"
            mix_col.inputs["A"].default_value = (0.78, 0.84, 0.86, 1.0)
            mix_col.inputs["B"].default_value = (0.28, 0.30, 0.33, 1.0)
            nt.links.new(ramp_mask.outputs["Color"], mix_col.inputs["Factor"])
            nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

            # Alpha: rim = 1.0 opaque, lens = 0.08 faint glass reflection
            mix_alpha = nt.nodes.new("ShaderNodeMix")
            mix_alpha.data_type = "FLOAT"
            mix_alpha.inputs["A"].default_value = 0.08
            mix_alpha.inputs["B"].default_value = 1.0
            nt.links.new(ramp_mask.outputs["Color"], mix_alpha.inputs["Factor"])
            nt.links.new(mix_alpha.outputs["Result"], bsdf.inputs["Alpha"])

            # Metallic: rim = 0.92, lens = 0.0
            mix_met = nt.nodes.new("ShaderNodeMix")
            mix_met.data_type = "FLOAT"
            mix_met.inputs["A"].default_value = 0.0
            mix_met.inputs["B"].default_value = 0.92
            nt.links.new(ramp_mask.outputs["Color"], mix_met.inputs["Factor"])
            nt.links.new(mix_met.outputs["Result"], bsdf.inputs["Metallic"])

            # Roughness: rim = 0.22, lens = 0.03
            mix_r = nt.nodes.new("ShaderNodeMix")
            mix_r.data_type = "FLOAT"
            mix_r.inputs["A"].default_value = 0.03
            mix_r.inputs["B"].default_value = 0.22
            nt.links.new(ramp_mask.outputs["Color"], mix_r.inputs["Factor"])
            nt.links.new(mix_r.outputs["Result"], bsdf.inputs["Roughness"])

            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.85
            if hasattr(mat, "surface_render_method"):
                mat.surface_render_method = "BLENDED"
            if hasattr(mat, "blend_method"):
                mat.blend_method = "BLEND"
        else:
            bsdf.inputs["Base Color"].default_value = (0.28, 0.30, 0.33, 1.0)
            bsdf.inputs["Metallic"].default_value = 0.90
            bsdf.inputs["Roughness"].default_value = 0.22


def tune_skin_material(
    basemesh: bpy.types.Object,
    age_roughness: float = 0.56,
    value_scale: float = 0.72,
    bump_strength: float = 0.14,
) -> None:
    """Buckshot-grimy realistic 1999 skin shader: rich natural complexion, subtle pores/wrinkle micro-bump, zero waxiness."""
    for slot in basemesh.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = 0.12
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.006
        if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
            bsdf.inputs["Roughness"].default_value = age_roughness
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.30

        bc = bsdf.inputs["Base Color"]
        if bc.is_linked:
            src = bc.links[0].from_socket
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.inputs["Hue"].default_value = 0.495
            hsv.inputs["Saturation"].default_value = 0.96
            hsv.inputs["Value"].default_value = value_scale
            nt.links.new(src, hsv.inputs["Color"])
            nt.links.new(hsv.outputs["Color"], bc)

        # Add organic fine skin pore + texture micro-bump so faces & knuckles read tactile at 540p & 1080p!
        if not bsdf.inputs["Normal"].is_linked and bump_strength > 0.0:
            tc = nt.nodes.new("ShaderNodeTexCoord")
            n1 = nt.nodes.new("ShaderNodeTexNoise")
            n1.inputs["Scale"].default_value = 260.0
            n1.inputs["Detail"].default_value = 8.0
            n1.inputs["Roughness"].default_value = 0.65
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = bump_strength
            bump.inputs["Distance"].default_value = 0.0018
            nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
            nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def tune_hair_material(
    obj: bpy.types.Object,
    rgb: tuple[float, float, float],
    roughness: float = 0.68,
    alpha_boost: bool = False,
) -> None:
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        bc = bsdf.inputs["Base Color"]
        if bc.is_linked:
            src = bc.links[0].from_socket
            hsv = nt.nodes.new("ShaderNodeHueSaturation")
            hsv.inputs["Saturation"].default_value = 0.08
            hsv.inputs["Value"].default_value = 0.45
            nt.links.new(src, hsv.inputs["Color"])

            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 0.90
            mix.inputs["B"].default_value = (*rgb, 1.0)
            nt.links.new(hsv.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bc)
        else:
            bc.default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.16
        if alpha_boost:
            if bsdf.inputs["Alpha"].is_linked:
                a_src = bsdf.inputs["Alpha"].links[0].from_socket
                math_n = nt.nodes.new("ShaderNodeMath")
                math_n.operation = "POWER"
                math_n.inputs[1].default_value = 0.55
                nt.links.new(a_src, math_n.inputs[0])
                nt.links.new(math_n.outputs["Value"], bsdf.inputs["Alpha"])
            else:
                # 3D mesh eyebrows (mindfront) have solid RGB texture; set solid dark charcoal hair color!
                for lk in list(bc.links):
                    nt.links.remove(lk)
                bc.default_value = (*rgb, 1.0)
                bsdf.inputs["Roughness"].default_value = 0.85


def tune_eyes_dark_asian(eyes_obj: bpy.types.Object) -> None:
    """Dark warm espresso-brown iris suitable for Chinese actors (avoid bright European blue default)."""
    # Natural dark East Asian espresso-brown irises (keep white sclera crisp — DO NOT use global Gamma > 2!)
    for slot in eyes_obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            bsdf.inputs["Roughness"].default_value = 0.04
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.95
            bc = bsdf.inputs["Base Color"]
            if bc.is_linked:
                src = bc.links[0].from_socket
                # Use bright sclera (>0.55 luma) as mask so sclera stays white while iris turns deep dark brown!
                rgb2bw = nt.nodes.new("ShaderNodeRGBToBW")
                nt.links.new(src, rgb2bw.inputs["Color"])
                mask = nt.nodes.new("ShaderNodeValToRGB")
                mask.color_ramp.elements[0].position = 0.42
                mask.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
                mask.color_ramp.elements[1].position = 0.62
                mask.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
                nt.links.new(rgb2bw.outputs["Val"], mask.inputs["Fac"])

                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.inputs["A"].default_value = (0.032, 0.018, 0.012, 1.0)  # Deep warm dark-brown Asian iris
                nt.links.new(mask.outputs["Color"], mix.inputs["Factor"])
                nt.links.new(src, mix.inputs["B"])
                nt.links.new(mix.outputs["Result"], bc)


def apply_subsurf_smooth(obj: bpy.types.Object, levels: int = 1) -> None:
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if levels > 0 and not any(m.type == "SUBSURF" for m in obj.modifiers):
        mod = obj.modifiers.new("SubsurfSmooth", "SUBSURF")
        mod.levels = levels
        mod.render_levels = levels


def build_character_common(
    name_prefix: str,
    macro: dict,
    skin_rel: str,
    eyebrows_rel: str,
    hair_rel: str,
    hair_rgb: tuple[float, float, float],
    clothes_specs: list[tuple[str, tuple[float, float, float], float, float]],
    extra_targets: list[tuple[str, float]] | None = None,
    glasses_rel: str | None = None,
    skin_value_scale: float = 0.72,
    skin_roughness: float = 0.56,
    rig_name: str = "default_no_toes",
) -> tuple[bpy.types.Object, bpy.types.Object]:
    clear_scene()
    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,  # Real-world meters (~1.65-1.76m tall)
        macro_detail_dict=macro,
    )
    basemesh.name = f"{name_prefix}_body"
    TargetService.reapply_macro_details(basemesh)

    # Apply bespoke facial sculpting targets (strip subdir prefix because MPFB searches basenames!)
    if extra_targets:
        for tname, weight in extra_targets:
            tpath = TargetService.target_full_path(tname.split("/")[-1])
            if tpath:
                TargetService.load_target(basemesh, tpath, weight=weight)
        TargetService.reapply_all_details(basemesh)

    # Apply skin shader (MAKESKIN is super clean & reliable in Blender 4.5 EEVEE Next with real 2K skin textures!)
    HumanService.set_character_skin(
        asset_path(skin_rel),
        basemesh,
        skin_type="MAKESKIN",
        material_instances=False,
    )
    tune_skin_material(basemesh, age_roughness=skin_roughness, value_scale=skin_value_scale, bump_strength=0.15)

    # Add anatomical rig BEFORE clothes/bodyparts so MPFB auto-rigs & weight-transfers every mesh!
    rig = HumanService.add_builtin_rig(basemesh, rig_name, import_weights=True)
    rig.name = f"{name_prefix}_rig"

    # Eyes (high-poly)
    eyes = HumanService.add_mhclo_asset(
        asset_path("eyes/high-poly/high-poly.mhclo"),
        basemesh,
        asset_type="Eyes",
        subdiv_levels=0,
        material_type="MAKESKIN",
    )
    eyes.name = f"{name_prefix}_eyes"
    tune_eyes_dark_asian(eyes)

    # Teeth + eyelashes + eyebrows
    teeth = HumanService.add_mhclo_asset(
        asset_path("teeth/teeth_base/teeth_base.mhclo"),
        basemesh,
        asset_type="Teeth",
        subdiv_levels=0,
        material_type="MAKESKIN",
    )
    teeth.name = f"{name_prefix}_teeth"

    lashes = HumanService.add_mhclo_asset(
        asset_path("eyelashes/eyelashes01/eyelashes01.mhclo"),
        basemesh,
        asset_type="Eyelashes",
        subdiv_levels=0,
        material_type="MAKESKIN",
    )
    lashes.name = f"{name_prefix}_eyelashes"
    tune_hair_material(lashes, (0.03, 0.025, 0.02), roughness=0.72, alpha_boost=True)

    # Apply natural dark eyebrow color (separate from silver-gray scalp hair so brows stay dark & defined)
    brows = HumanService.add_mhclo_asset(
        asset_path(eyebrows_rel),
        basemesh,
        asset_type="Eyebrows",
        subdiv_levels=0,
        material_type="MAKESKIN",
    )
    brows.name = f"{name_prefix}_eyebrows"
    brow_rgb = (max(0.015, hair_rgb[0] * 0.38), max(0.014, hair_rgb[1] * 0.36), max(0.014, hair_rgb[2] * 0.36))
    tune_hair_material(brows, brow_rgb, roughness=0.84, alpha_boost=True)

    # Hair
    hair = HumanService.add_mhclo_asset(
        asset_path(hair_rel),
        basemesh,
        asset_type="Hair",
        subdiv_levels=0,
        material_type="MAKESKIN",
    )
    hair.name = f"{name_prefix}_hair"
    tune_hair_material(hair, hair_rgb, roughness=0.70)

    # Clothes
    for idx, (cl_rel, tint_rgb, rough, mix_fac) in enumerate(clothes_specs):
        cl = HumanService.add_mhclo_asset(
            asset_path(cl_rel),
            basemesh,
            asset_type="Clothes",
            subdiv_levels=1,
            material_type="MAKESKIN",
        )
        cl.name = f"{name_prefix}_clothes_{idx:02d}"
        tint_material_hsv_or_rgb(cl, tint_rgb, roughness=rough, mix_factor=mix_fac)

    # Optional glasses
    if glasses_rel:
        gl = HumanService.add_mhclo_asset(
            asset_path(glasses_rel),
            basemesh,
            asset_type="Clothes",
            subdiv_levels=0,
            material_type="MAKESKIN",
        )
        gl.name = f"{name_prefix}_glasses"
        tune_glasses_material(gl)

    # Smooth subdivide body mesh (level 1 = crisp knuckles/eyelids/lips at 540p & 1080p!)
    apply_subsurf_smooth(basemesh, levels=1)

    # Pack all external textures into the .blend so it's 100% self-contained for blender-director
    bpy.ops.file.pack_all()
    return rig, basemesh


def build_lin_suqiu() -> Path:
    macro = TargetService.get_default_macro_info_dict()
    macro.update({
        "gender": 0.0,       # 100% Female
        "age": 0.88,         # ~62yo weathered dignified elderly woman
        "muscle": 0.26,
        "weight": 0.42,
        "height": 0.38,      # ~1.60m
        "proportions": 0.50,
        "cupsize": 0.42,
        "firmness": 0.28,
        "race": {"asian": 0.95, "caucasian": 0.05, "african": 0.0},
    })
    rig, body = build_character_common(
        name_prefix="lin_suqiu",
        macro=macro,
        skin_rel="skins/old_asian_female/old_asian_female.mhmat",
        eyebrows_rel="eyebrows/mindfront_eyebrows_02/mindfront_eyebrows_02.mhclo",
        hair_rel="hair/rehmanpolanski_hair_bun_brown/rehmanpolanski_hair_bun_brown.mhclo",
        hair_rgb=(0.12, 0.115, 0.12),  # Silver-streaked dark charcoal bun
        clothes_specs=[
            # 1990s muted dark plum-burgundy patterned blouse + dark charcoal trousers
            ("clothes/female_elegantsuit01/female_elegantsuit01.mhclo", (0.095, 0.028, 0.044), 0.90, 0.82),
            ("clothes/toigo_wool_pants/toigo_wool_pants.mhclo", (0.032, 0.035, 0.042), 0.92, 0.88),
        ],
        extra_targets=[
            ("head/head-age-incr", 0.55),
            ("mouth/mouth-laugh-lines-in", 0.45),
            ("eyes/l-eye-bag-incr", 0.35),
            ("eyes/r-eye-bag-incr", 0.35),
        ],
        skin_value_scale=0.72,
        skin_roughness=0.60,
    )
    # Trim skirt/hem below mid-hip on female_elegantsuit01 so blouse never clips seated thighs/trousers!
    blouse = bpy.data.objects.get("lin_suqiu_clothes_00")
    if blouse and blouse.type == "MESH":
        bpy.ops.object.select_all(action="DESELECT")
        blouse.select_set(True)
        bpy.context.view_layer.objects.active = blouse
        me = blouse.data
        # In 0.1m scale (~1.60m tall female), mid-hip blouse hem is z ≈ 0.86m (skirt goes down to ~0.48m)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
        for v in me.vertices:
            v.select = v.co.z < 0.855
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.delete(type="VERT")
        bpy.ops.object.mode_set(mode="OBJECT")
        # Remove MPFB Delete mask modifier on body/blouse so dark wool trousers show cleanly beneath the cropped blouse!
        for mod in list(body.modifiers):
            if mod.type == "MASK" and "elegantsuit" in mod.name.lower():
                body.modifiers.remove(mod)
    out = OUT_DIR / "lin_suqiu_hi.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(out))
    print(f"[RIG OK] {out} (verts={len(body.data.vertices)}, bones={len(rig.data.bones)})", flush=True)
    return out


def build_lao_zhou() -> Path:
    macro = TargetService.get_default_macro_info_dict()
    macro.update({
        "gender": 1.0,       # 100% Male
        "age": 0.78,         # ~50yo tired veteran meter reader
        "muscle": 0.48,
        "weight": 0.50,
        "height": 0.52,      # ~1.72m
        "proportions": 0.48,
        "race": {"asian": 0.95, "caucasian": 0.05, "african": 0.0},
    })
    # Replace hair/short01 (puffy beanie-like cap) with sleek natural cropped hair/short04 + salt-and-pepper noise!
    rig, body = build_character_common(
        name_prefix="lao_zhou",
        macro=macro,
        skin_rel="skins/old_asian_male/old_asian_male.mhmat",
        eyebrows_rel="eyebrows/mindfront_eyebrows_09/mindfront_eyebrows_09.mhclo",
        hair_rel="hair/short04/short04.mhclo",
        hair_rgb=(0.065, 0.065, 0.072),  # Natural flat-fitted cropped hair
        clothes_specs=[
            # Faded worn 1990s dark-navy cotton utility jacket (#202C38 linear) + work boots
            ("clothes/male_casualsuit05/male_casualsuit05.mhclo", (0.018, 0.030, 0.048), 0.92, 0.88),
            ("clothes/shoes03/shoes03.mhclo", (0.025, 0.022, 0.020), 0.78, 0.88),
        ],
        extra_targets=[
            ("head/head-age-incr", 0.55),
            ("eyes/l-eye-bag-incr", 0.65),
            ("eyes/r-eye-bag-incr", 0.65),
            ("cheek/l-cheek-bones-incr", 0.35),
            ("cheek/r-cheek-bones-incr", 0.35),
            ("mouth/mouth-angles-down", 0.42),
            ("mouth/mouth-laugh-lines-in", 0.45),
        ],
        skin_value_scale=0.68,
        skin_roughness=0.62,
    )
    # Subtle dark salt-and-pepper tint on Lao Zhou's short04 hair (preserving original strand texture & hairline alpha!)
    h_obj = bpy.data.objects.get("lao_zhou_hair")
    if h_obj and h_obj.type == "MESH":
        for slot in h_obj.material_slots:
            mat = slot.material
            if mat and mat.use_nodes:
                nt = mat.node_tree
                bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if bsdf and bsdf.inputs["Base Color"].is_linked:
                    src = bsdf.inputs["Base Color"].links[0].from_socket
                    tc = nt.nodes.new("ShaderNodeTexCoord")
                    n_sp = nt.nodes.new("ShaderNodeTexNoise")
                    n_sp.inputs["Scale"].default_value = 180.0
                    n_sp.inputs["Detail"].default_value = 6.0
                    ramp = nt.nodes.new("ShaderNodeValToRGB")
                    ramp.color_ramp.elements[0].position = 0.72
                    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
                    ramp.color_ramp.elements[1].position = 0.85
                    ramp.color_ramp.elements[1].color = (0.22, 0.22, 0.22, 1.0)
                    nt.links.new(tc.outputs["Object"], n_sp.inputs["Vector"])
                    nt.links.new(n_sp.outputs["Fac"], ramp.inputs["Fac"])

                    mix = nt.nodes.new("ShaderNodeMix")
                    mix.data_type = "RGBA"
                    mix.blend_type = "ADD"
                    mix.inputs["Factor"].default_value = 0.35
                    nt.links.new(src, mix.inputs["A"])
                    nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
                    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
                    bsdf.inputs["Roughness"].default_value = 0.72
    out = OUT_DIR / "lao_zhou_hi.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(out))
    print(f"[RIG OK] {out} (verts={len(body.data.vertices)}, bones={len(rig.data.bones)})", flush=True)
    return out


def build_director_he() -> Path:
    macro = TargetService.get_default_macro_info_dict()
    macro.update({
        "gender": 1.0,       # 100% Male
        "age": 0.68,         # ~45yo lean sharp composed station chief
        "muscle": 0.42,
        "weight": 0.38,      # Lean sharp jaw/cheekbones
        "height": 0.56,      # ~1.75m
        "proportions": 0.52,
        "race": {"asian": 0.95, "caucasian": 0.05, "african": 0.0},
    })
    rig, body = build_character_common(
        name_prefix="director_he",
        macro=macro,
        skin_rel="skins/middleage_asian_male/middleage_asian_male.mhmat",
        eyebrows_rel="eyebrows/mindfront_eyebrows_06/mindfront_eyebrows_06.mhclo",
        hair_rel="hair/short04/short04.mhclo",
        hair_rgb=(0.03, 0.03, 0.035),  # Neat dark combed-back hair
        clothes_specs=[
            # Crisp dark charcoal-gray 1990s cadre jacket + dress shoes
            ("clothes/male_casualsuit05/male_casualsuit05.mhclo", (0.032, 0.035, 0.040), 0.84, 0.88),
            ("clothes/shoes01/shoes01.mhclo", (0.02, 0.02, 0.022), 0.45, 0.90),
        ],
        extra_targets=[
            ("head/head-age-incr", 0.35),
            ("head/head-rectangular", 0.30),
            ("cheek/l-cheek-bones-incr", 0.42),
            ("cheek/r-cheek-bones-incr", 0.42),
            ("chin/chin-bones-incr", 0.35),
            ("mouth/mouth-angles-down", 0.25),
        ],
        glasses_rel="clothes/kwnet_at_optical_glasses/kwnet_at_optical_glasses.mhclo",
        skin_value_scale=0.72,
        skin_roughness=0.54,
    )
    # Nudge Director He's metal glasses +0.009m higher onto nose bridge (per #62/#64) so frames center squarely over eyes
    gl_obj = bpy.data.objects.get("director_he_glasses")
    if gl_obj and gl_obj.type == "MESH":
        for v in gl_obj.data.vertices:
            v.co.z += 0.009
        gl_obj.data.update()
    out = OUT_DIR / "director_he_hi.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(out))
    print(f"[RIG OK] {out} (verts={len(body.data.vertices)}, bones={len(rig.data.bones)})", flush=True)
    return out


def build_chenmo_fp_hands() -> Path:
    """
    Build Chen Mo's 1st-person anatomical forearms + 5-finger hands + dark-navy cuffed utility sleeves:
      - Uses full MPFB2 23yo East Asian male high-detail basemesh + `male_casualsuit05` jacket sleeves.
      - Keeps ONLY upper-arm, forearm, wrist, and full 5-finger hands (cleanly deletes head/torso/legs
        so there is ZERO camera clipping in 1st-person POV!) while retaining the COMPLETE armature
        (`default_no_toes`) with all 3-phalanx finger bones + metacarpals + wrist + forearm twist bones!
      - Applies Level-2 Subsurf on the hands + subtle procedural knuckle/skin micro-bump so macro
        lamp-switch and flashlight-grip shots look genuinely sculpted and human.
    """
    clear_scene()
    macro = TargetService.get_default_macro_info_dict()
    macro.update({
        "gender": 1.0,
        "age": 0.50,         # ~23yo young adult male
        "muscle": 0.56,      # Defined tendons & knuckles
        "weight": 0.46,      # Lean articulated fingers
        "height": 0.55,
        "proportions": 0.52,
        "race": {"asian": 0.95, "caucasian": 0.05, "african": 0.0},
    })
    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=macro,
    )
    basemesh.name = "chenmo_fp_hands_mesh"
    TargetService.reapply_macro_details(basemesh)

    HumanService.set_character_skin(
        asset_path("skins/young_asian_male/young_asian_male.mhmat"),
        basemesh,
        skin_type="MAKESKIN",
        material_instances=False,
    )
    tune_skin_material(basemesh, age_roughness=0.52, value_scale=0.72, bump_strength=0.14)

    rig = HumanService.add_builtin_rig(basemesh, "default_no_toes", import_weights=True)
    rig.name = "chenmo_fp_rig"

    # Equip 1990s dark-navy heavy cotton utility jacket (`male_casualsuit05`), then trim to sleeves ONLY!
    jacket = HumanService.add_mhclo_asset(
        asset_path("clothes/male_casualsuit05/male_casualsuit05.mhclo"),
        basemesh,
        asset_type="Clothes",
        subdiv_levels=1,
        material_type="MAKESKIN",
    )
    jacket.name = "chenmo_fp_sleeves_mesh"
    # Match char_chenmo_three_view.png dark-navy utility jacket (#202C38 linear ≈ (0.015, 0.026, 0.042))
    tint_material_hsv_or_rgb(jacket, (0.016, 0.028, 0.046), roughness=0.92, mix_factor=0.90)

    # Helper: delete all vertices NOT weighted to arm/forearm/hand/finger bones!
    arm_bone_tokens = (
        "upperarm", "lowerarm", "wrist", "metacarpal", "finger",
    )

    def keep_arm_vertices_only(mesh_obj: bpy.types.Object, include_upper_shoulder: bool = False) -> None:
        keep_vg_indices = set()
        for vg in mesh_obj.vertex_groups:
            n = vg.name.lower()
            if any(tok in n for tok in arm_bone_tokens):
                keep_vg_indices.add(vg.index)
            elif include_upper_shoulder and "clavicle" in n:
                keep_vg_indices.add(vg.index)

        # Ensure mesh is active & enter edit mode to delete non-arm verts
        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj

        # Also remove MPFB Delete mask modifier before culling so hand/wrist verts stay intact
        for mod in list(mesh_obj.modifiers):
            if mod.type == "MASK":
                mesh_obj.modifiers.remove(mod)

        me = mesh_obj.data
        keep_flags = []
        for v in me.vertices:
            w_arm = sum(g.weight for g in v.groups if g.group in keep_vg_indices)
            # Also keep strictly beyond shoulder X (|x| > 0.175m in T-pose) for clean sleeve cutoff
            keep_flags.append(w_arm > 0.15 and abs(v.co.x) > 0.165)

        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
        for idx, k in enumerate(keep_flags):
            me.vertices[idx].select = not k
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.delete(type="VERT")
        bpy.ops.object.mode_set(mode="OBJECT")

    keep_arm_vertices_only(basemesh, include_upper_shoulder=False)
    keep_arm_vertices_only(jacket, include_upper_shoulder=False)

    # Add solid cloth cuff thickness to the sleeves so open wrist cuffs look like real folded heavy cotton!
    solid = jacket.modifiers.new("CuffThickness", "SOLIDIFY")
    solid.thickness = 0.0035
    solid.offset = 1.0
    solid.use_rim = True

    # Smooth Level-2 Subsurf on hands for razor-sharp fingernails, knuckles, palm creases & wrist tendons
    apply_subsurf_smooth(basemesh, levels=2)
    apply_subsurf_smooth(jacket, levels=1)

    # Subtle micro-bump on hand skin for Buckshot-Roulette tactile close-up realism
    for slot in basemesh.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and not bsdf.inputs["Normal"].is_linked:
            texcoord = nt.nodes.new("ShaderNodeTexCoord")
            noise = nt.nodes.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 320.0
            noise.inputs["Detail"].default_value = 6.0
            noise.inputs["Roughness"].default_value = 0.65
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = 0.075
            bump.inputs["Distance"].default_value = 0.0015
            nt.links.new(texcoord.outputs["Object"], noise.inputs["Vector"])
            nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Create a helper natural relaxed-hand pose preset inside the file's pose (right hand curved naturally!)
    # (Leave saved file in clean rest pose so blender-director can keyframe cleanly; test-pose only in proof!)
    bpy.ops.file.pack_all()
    out = OUT_DIR / "chenmo_fp_hand_hi.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out))
    print(
        f"[RIG OK] {out} (hand_verts={len(basemesh.data.vertices)}, "
        f"sleeve_verts={len(jacket.data.vertices)}, bones={len(rig.data.bones)})",
        flush=True,
    )
    return out


def setup_eevee_proof_scene(width: int = 768, height: int = 768) -> None:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.eevee.taa_render_samples = 32
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - High Contrast"
    except Exception:
        pass
    sc.view_settings.exposure = 0.25


def add_dramatic_key_rim_lights(target: Vector, warm_key: bool = True) -> None:
    # Buckshot-Roulette high-contrast 3-point horror lighting: harsh warm tungsten key + cold cyan rim + subtle fill
    def make_area(name: str, loc: Vector, energy: float, color: tuple[float, float, float], size: float):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        direction = target - loc
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lo

    key_col = (1.0, 0.78, 0.52) if warm_key else (0.85, 0.94, 0.88)
    make_area("KeyLight", target + Vector((0.65, -0.85, 0.45)), 48.0, key_col, 0.35)
    make_area("RimLight", target + Vector((-0.75, 0.65, 0.35)), 32.0, (0.42, 0.68, 0.95), 0.40)
    make_area("FillLight", target + Vector((-0.45, -0.95, -0.15)), 5.5, (0.55, 0.62, 0.70), 0.70)


def render_portrait_proof(blend_path: Path, out_png: Path, cam_offset: Vector, look_z: float, warm_key: bool = True) -> None:
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    setup_eevee_proof_scene(768, 768)

    # Slight natural jaw-close & relaxed shoulder drop so mouths aren't slackly open in proof
    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if rig:
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.mode_set(mode="POSE")
        for side, sign in (("L", 1.0), ("R", -1.0)):
            b = rig.pose.bones.get(f"upperarm01.{side}")
            if b:
                b.rotation_mode = "XYZ"
                b.rotation_euler = Euler((0.08, 0.0, sign * 0.58), "XYZ")
            el = rig.pose.bones.get(f"lowerarm01.{side}")
            if el:
                el.rotation_mode = "XYZ"
                el.rotation_euler = Euler((0.18, 0.0, 0.0), "XYZ")
        jaw = rig.pose.bones.get("jaw")
        if jaw:
            jaw.rotation_mode = "XYZ"
            jaw.rotation_euler = Euler((-0.045, 0.0, 0.0), "XYZ")
        head = rig.pose.bones.get("head")
        if head:
            head.rotation_mode = "XYZ"
            head.rotation_euler = Euler((0.04, 0.0, -0.12), "XYZ")
        bpy.ops.object.mode_set(mode="OBJECT")

    # Find exact head bone world position
    target = Vector((0.0, 0.0, look_z))
    if rig and "head" in rig.pose.bones:
        hb = rig.pose.bones["head"]
        target = rig.matrix_world @ ((hb.head + hb.tail) * 0.5)

    add_dramatic_key_rim_lights(target, warm_key=warm_key)

    cam_data = bpy.data.cameras.new("ProofCam")
    cam_data.lens = 68.0
    cam_obj = bpy.data.objects.new("ProofCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = target + cam_offset
    cam_obj.rotation_euler = (target - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj

    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def render_hand_macro_proof(blend_path: Path, out_png: Path) -> None:
    """Pose Chen Mo's right hand into a natural curled lamp-switch-press pose and shoot a crisp macro close-up."""
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    setup_eevee_proof_scene(768, 768)

    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    assert rig is not None
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")

    # Pose natural relaxed curled fingers (middle/ring/pinky curled, index extended gently to press switch, thumb tucked!)
    finger_curls = {
        # Thumb
        "finger1-1.R": (0.20, 0.25, -0.35),
        "finger1-2.R": (0.28, 0.0, 0.0),
        "finger1-3.R": (0.22, 0.0, 0.0),
        # Index (extended slightly to reach switch button)
        "finger2-1.R": (0.14, 0.0, 0.02),
        "finger2-2.R": (0.20, 0.0, 0.0),
        "finger2-3.R": (0.12, 0.0, 0.0),
        # Middle (naturally relaxed curl)
        "finger3-1.R": (0.52, 0.0, 0.0),
        "finger3-2.R": (0.68, 0.0, 0.0),
        "finger3-3.R": (0.42, 0.0, 0.0),
        # Ring (curled deeper)
        "finger4-1.R": (0.68, 0.0, 0.0),
        "finger4-2.R": (0.82, 0.0, 0.0),
        "finger4-3.R": (0.50, 0.0, 0.0),
        # Pinky (curled deepest)
        "finger5-1.R": (0.82, 0.0, 0.0),
        "finger5-2.R": (0.90, 0.0, 0.0),
        "finger5-3.R": (0.55, 0.0, 0.0),
        # Slight natural wrist tilt
        "wrist.R": (0.12, -0.18, 0.06),
    }
    for bname, rot in finger_curls.items():
        pb = rig.pose.bones.get(bname)
        if pb:
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = Euler(rot, "XYZ")
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

    # Aim macro camera right at the posed right hand & wrist cuff!
    wrist = rig.pose.bones["wrist.R"]
    knuckle = rig.pose.bones["finger3-1.R"]
    target = rig.matrix_world @ ((wrist.head + knuckle.tail) * 0.5)

    add_dramatic_key_rim_lights(target, warm_key=True)

    cam_data = bpy.data.cameras.new("HandCam")
    cam_data.lens = 58.0
    cam_obj = bpy.data.objects.new("HandCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # 3/4 dorsal-palmar close-up showing forearm cuff, knuckles, fingernails & curled fingers
    cam_obj.location = target + Vector((-0.06, -0.34, 0.22))
    cam_obj.rotation_euler = (target - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj

    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_DIR.mkdir(parents=True, exist_ok=True)

    p_lin = build_lin_suqiu()
    p_zhou = build_lao_zhou()
    p_he = build_director_he()
    p_hand = build_chenmo_fp_hands()

    print("\nRendering 2x2 verification proofs...", flush=True)
    render_portrait_proof(p_lin, PROOF_DIR / "proof_lin_suqiu.png", Vector((0.14, -0.72, 0.03)), 1.52, warm_key=True)
    render_portrait_proof(p_zhou, PROOF_DIR / "proof_lao_zhou.png", Vector((-0.14, -0.76, 0.03)), 1.62, warm_key=False)
    render_portrait_proof(p_he, PROOF_DIR / "proof_director_he.png", Vector((0.10, -0.76, 0.02)), 1.64, warm_key=True)
    render_hand_macro_proof(p_hand, PROOF_DIR / "proof_chenmo_hand.png")
    print("ALL 4 RIGS + 4 PROOFS COMPLETE!", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
