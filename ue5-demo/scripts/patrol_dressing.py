"""1999 set dressing for 1F, 2F, and 6F. Coordinates are UE centimetres.
Zero fake wall-pasted windows or shadowless blue spotlights — real exterior windows are pierced directly in
build_1f_original_level.py, build_6f_prologue_level.py, and case02_scene.py.
Every solid floor prop carries both BlockAll mesh collision and a full-height invisible pawn blocker (ECC_Visibility=IGNORE).
"""
import math
import unreal as ue
import build_pt_demo as ctx
import build_1f_original_level as base

_NON_BLOCKING_PROPS = {"ScatteredNotices", "VintageThermos", "RedEmbroideredShoes", "IronMailbox_90s"}


def dress(floor, tag, mats):
    batch = base._StaticInstanceBatcher()
    folder = f"Night/{floor}F"
    group = tag + "Fittings"
    blocker_group = tag + "PawnBlockers"
    cube, cylinder, plane = [ctx.asset_load("/Engine/BasicShapes/" + name) for name in ("Cube", "Cylinder", "Plane")]
    uv = ctx._detect_plane_uv_axes(plane)
    materials = dict(mats)
    for name, key in (("wood", "Wood_AgedDoor"), ("iron", "Metal_RustedIron"), ("green", "Metal_GreenPaintedRust"),
                      ("pipe", "Metal_GalvanizedPipe"), ("brass", "Brass_Hardware"), ("slip", "Paper_Seal"),
                      ("tile", "Ceramic_Porcelain"), ("rubber", "Exterior_WindowDark"),
                      ("bulb", "Emissive_Bulb_WarmPool")):
        materials[name] = mats.get(key) or ctx.asset_load("/Game/Materials/Instances/MI_" + key)

    def solid(p, size, m, rot=(0, 0, 0), round_part=False, shadow=False, cull=(1850, 2200), hit=False):
        base._spawn_shape(ctx, cylinder if round_part else cube, p, tuple(v / 100 for v in size), materials[m],
                          group, folder, rot, shadow, hit, batcher=batch, batch_group=group, affect_sdf=False,
                          start_cull_cm=cull[0], end_cull_cm=cull[1])

    def block_box(cx, cy, sx, sy, yaw=0.0, label="DressBlocker"):
        base.add_prop_pawn_blocker(
            ctx, cube, batch, blocker_group, folder, None, (cx, cy, 0.0), yaw, (1.0, 1.0, 1.0),
            fallback_dims_cm=(sx, sy, 190.0), label=tag + label,
        )

    def prop(name, p, yaw=0, scale=1., block=None):
        mesh = ctx.asset_load("/Game/Meshes/Props/SM_Prop_" + name)
        if not mesh:
            raise RuntimeError("Missing " + name)
        on_floor = float(p[2]) < 10.0
        should_block = (name not in _NON_BLOCKING_PROPS and on_floor) if block is None else bool(block)
        base._spawn_shape(ctx, mesh, p, (scale,) * 3, None, group, folder, (0, yaw, 0), True, should_block,
                          batcher=batch, batch_group=group, affect_sdf=False, start_cull_cm=1650, end_cull_cm=1980)
        if should_block:
            base.add_prop_pawn_blocker(
                ctx, cube, batch, blocker_group, folder, mesh, p, yaw, (scale,) * 3,
                label=f"{tag}Blocker_{name}",
            )

    def card(name, p, yaw, w, h=None):
        theta = math.radians(yaw)
        base._spawn_wall_card(ctx, plane, *uv, p, (math.cos(theta), math.sin(theta), 0), (w, h or w * 736 / 512),
                              mats[name], group, folder, .5, batcher=batch, batch_group=group)

    def pool(name, p, target, cd, rgb, radius, outer=56., draw_dist=1800., cast_shadows=False, spec_scale=0.22):
        light = ctx.spawn_actor(ue.SpotLight, p, ctx.compute_look_at_rotator(p, target),
                                label=tag + name, folder=folder)
        c = light.get_component_by_class(ue.SpotLightComponent)
        c.set_mobility(ue.ComponentMobility.MOVABLE)
        for k, v in dict(intensity_units=ue.LightUnits.CANDELAS, intensity=float(cd), use_temperature=False,
                         light_color=ctx.make_rgb_color(*rgb), source_radius=1.6, specular_scale=float(spec_scale),
                         attenuation_radius=float(radius), inner_cone_angle=20., outer_cone_angle=float(outer),
                         cast_shadows=bool(cast_shadows), max_draw_distance=float(draw_dist),
                         max_distance_fade_range=350., affect_translucent_lighting=False).items():
            ctx.safe_set_prop(c, k, v)

    if floor == 1:
        # Foyer: move-out notice beside hand-painted corridor directions.
        card("Office", (149, 116, 163), 180, 39)
        # 101 Parlor: November calendar and packed belongings (101 is interior-only; zero fake window!).
        card("Month", (371, -1109, 163), 90, 42)
        prop("VintageSuitcase", (416, -1056, 0), 85, .82)
        prop("WoodenStool_90s", (304, -1033, 0), -14, .86)
        # Duty Office: shift checklist cue (real exterior window is cut into X=-800 South street wall).
        card("DutyLog", (-789, -220, 158), 0, 38)
        # 102 Storage: electrical safety notice + floor basin (real exterior window is cut into Y=-1440 West wall).
        card("Safety", (-171, -1260, 158), 180, 38)
        prop("EnamelWashbasin", (-570, -1368, 0), 18, .92)
        # Tool Room: safety notice near meter-1f-tool (real lightwell window is cut into Y=800 East wall).
        card("Safety", (480, 789, 158), -90, 40)
    elif floor == 6:
        # Real exterior windows on 6F are cut in build_6f_prologue_level.py (404 landing, Zhou, 603, 404).
        card("Office", (789, 121, 158), 180, 34)
        card("DutyLog", (-469, -1025, 158), 0, 38)
        card("Safety", (469, -980, 160), 180, 38)
        prop("LeakBucket_Water", (222, -1048, 0), 14, .95)
    else:
        # 2F Landing: notices, mailboxes, pipes, bicycle, mop, bucket (real exterior window is cut into Y=-160 wall).
        card("Office", (-811, 101, 162), 180, 52)
        card("Month", (-811, -108, 160), 180, 39)
        # Handover board diegetic cue on the entry wall (Return board at (-1740, 90, 142)).
        card("DutyLog", (-1749, 195, 154), 0, 38)
        solid((-1740, 90, 180), (14, 34, 4), "green", cull=(0, 0))
        pool("HandoverCue", (-1705, 90, 192), (-1740, 90, 138), 18, (255, 232, 196), 210, outer=52.)
        for y in (-69, -36, -3, 30, 63):
            solid((-814, y, 133), (7, 29, 38), "green", cull=(0, 0))
            solid((-818, y, 141), (2, 22, 3.4), "iron", cull=(0, 0))
            solid((-818, y, 139), (3, 23, 1), "pipe", cull=(0, 0))
            solid((-818, y, 127), (1, 11, 5), "tile", cull=(0, 0))
            solid((-819, y + 10, 123), (1, 1.7, 2), "brass", cull=(0, 0))
        for y in (134, 141):
            solid((-819, y, 154), (4, 4, 308), "iron", round_part=True, cull=(0, 0))
            for z in (29, 210, 266):
                solid((-819, y, z), (5.6, 5.6, 4), "pipe", round_part=True, cull=(0, 0))
        prop("RustedBicycle_28", (-862, -56, 0), -8, .91)
        prop("BroomAndMop", (-844, 115, 0), 8)
        prop("LeakBucket_Water", (-891, 94, 0), 4)
        prop("ScatteredNotices", (-941, -15, .4), -7, block=False)
        # 202 Tailor Room: sewing machine + warm work pool + lived-in mending rack (real window is cut into Y=160 wall).
        card("Tailor", (469, 102, 169), 180, 48)
        card("Month", (469, -92, 171), 180, 37)
        pool("TailorWork", (335, 25, 215), (415, 25, 85), 22, (255, 235, 198), 240, outer=56.)
        for z in (82, 119):
            solid((445, -98, z), (49, 95, 4), "wood", shadow=True, hit=True)
        for y in (-143, -53):
            solid((445, y, 60), (49, 4, 120), "wood", shadow=True, hit=True)
        block_box(445, -98, 49, 95, 0.0, "TailorRack")
        prop("CardboardBoxStack", (447, -106, 84), 2, .35, block=False)
        prop("VintageThermos", (444, -127, 121), 0, .88, block=False)
        for i in range(8):
            x, y = 433 + (i % 2) * 13, -62 - (i // 2) * 12
            solid((x, y, 127), (8, 8, 12), ("slip", "green", "tile", "iron")[i % 4], round_part=True)
            for z in (122, 132):
                solid((x, y, z), (9, 9, 1), "wood", round_part=True)
        # Receipt stack stays clear of the projected kitchen key and pickup volume.
        for i in range(4):
            solid((353, 42, 86 + i * .61), (17, 11, .6), "slip" if i == 3 else "wood", (0, 8 - i * 4, 0))
        prop("VintageSuitcase", (429, 124, 0), -12, .80)
        prop("EnamelWashbasin", (426, 124, 43), 0, .80, block=False)
        prop("CardboardBoxStack", (248, 112, 0), 14, .76)
        # 201 Living Room: calendar & lived-in clutter (real window cut in 201 Bedroom Y=-800 wall).
        card("Month", (-1062, -811, 176), -90, 38)
        prop("VintageSuitcase", (-612, -862, 0), -14, .84)
        prop("WoodenStool_90s", (-705, -875, 0), 18, .88)
        # Small receipt slip beside 201 PowerKey table corner (clear of key at (-985,-925,88)).
        for i in range(3):
            solid((-972, -911, 86 + i * .55), (14, 10, .5), "slip" if i == 2 else "wood", (0, -6 + i * 5, 0))
        # 203 Tofu Workshop: granite mill details + pressing crates (real exterior window cut in X=800 South lightwell wall).
        card("Mill", (929, -811, 169), -90, 59)
        for z, diameter in ((129.5, 30), (148, 31), (151, 39), (165, 40), (178, 39)):
            solid((1060, -1120, z), (diameter, diameter, 2.4), "iron", round_part=True, cull=(0, 0))
        for i in range(24):
            a = i * math.pi / 12
            solid((1060 + 14 * math.cos(a), -1120 + 14 * math.sin(a), 140),
                  (3, 1.3, 15), "green", (0, i * 15, 0), cull=(0, 0))
            if i % 3 == 0:
                solid((1060 + 18 * math.cos(a), -1120 + 18 * math.sin(a), 175), (2.2, 2.2, 3), "brass", round_part=True, cull=(0, 0))
        for z in (86, 89):
            solid((1060, -1120, z), (154, 154, 2.6), "iron", round_part=True, cull=(0, 0))
        # New gland and taut conduit replace the visual gap between the branch and head.
        solid((1015, -1120, 159), (4, 4, 60), "iron", (90, 0, 0), round_part=True, cull=(0, 0))
        solid((985, -1110, 159), (4, 22, 4), "iron", cull=(0, 0))
        for x in (984, 1039):
            solid((x, -1120, 159), (7, 7, 6), "pipe", (90, 0, 0), round_part=True, cull=(0, 0))
        prop("LeakBucket_Water", (882, -929, 0), 0, 1.10)
        prop("BroomAndMop", (858, -856, 0), -17)
        prop("CardboardBoxStack", (1392, -1298, 0), 4, .78)
        # 203 Back Kitchen: physically grounded wall-mounted battery emergency work-lamp sconce above June 30 workbench
        # (replaces fake interior window, casts shadows, stays ON after Cut so June 30 voucher & 203 meter remain legible!).
        solid((811, -425, 194), (6, 22, 16), "iron", cull=(0, 0))
        solid((822, -425, 192), (18, 28, 4), "green", cull=(0, 0))
        solid((824, -425, 187), (7, 7, 7), "bulb", round_part=True, cull=(0, 0))
        pool("BackBenchLamp", (828, -425, 182), (842, -425, 84), 34, (238, 234, 210), 240, outer=52., cast_shadows=True, spec_scale=0.30)
        card("Safety", (1152, -171, 160), -90, 40)
        prop("LeakBucket_Water", (1245, -238, 0), -20, .96)
        # 205 Bathhouse, 204 Study, and 2F Electrical Room: real exterior windows cut in case02_scene.py.
        card("Safety", (1170, 811, 158), 90, 40)
        prop("WoodenStool_90s", (1165, 875, 0), 16, .86)
        card("Month", (-149, 975, 164), 0, 38)
        prop("CardboardBoxStack", (-108, 975, 0), -8, .65)
    stats = batch.flush(ctx)
    if stats["fallback_actors"] or not stats["instances_batched"]:
        raise RuntimeError("Night dressing failed to batch: " + str(stats))
    ue.log(f"[Night] {floor}F dressing {stats}")
