"""Build the second floor in its own map. Only shell geometry and non-interactive trim use ISM.
Includes real cut-out exterior windows (SM_Blender_Window_Real + rainy courtyard/lightwell backdrops + shadow-casting
exterior rain lights), enterable open-grille iron door, realistic 205 bathhouse water pool, and full-height pawn blockers.
"""
import math
import unreal as ue
import build_pt_demo as ctx
import build_1f_original_level as base
import case02_data as c
from case02_data import loc, at, face, hinge

FOLDER = '02_BeanMill'
WALL = 'Wall_PlasterUpper'
PAINT = 'Wall_WainscotDamp'
DAMP = 'Concrete_StructuralDamp'
GREEN = 'Metal_GreenPaintedRust'
DARK = 'Metal_RustedIron'
PIPE = 'Metal_GalvanizedPipe'
WOOD = 'Wood_AgedDoor'
BRASS = 'Brass_Hardware'
MILK = 'Ceramic_Porcelain'
BULB = 'Emissive_Bulb_WarmPool'

_WALL_MOUNT_OR_TINY_PROPS = {'@PhotoFrames', '@WallIronFan', '@RedPayphone', 'IronMailbox_90s', 'VintageThermos'}

# Mathematically verified genuine exterior walls on 2F (VOID outside, zero door/meter/sign conflict)
EXTERIOR_CUTOUT_WINDOWS_2F = {
    'wall-f2-5,9|6,9': dict(label='Case02_RealWin_Stairs', interior_normal=(0.0, 1.0, 0.0), win_width_cm=156.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=240.0, light_radius_cm=540.0),
    'wall-f2-2,3|2,4': dict(label='Case02_RealWin_203Mill', interior_normal=(1.0, 0.0, 0.0), win_width_cm=156.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=280.0, light_radius_cm=600.0),
    'wall-f2-6,5|7,5': dict(label='Case02_RealWin_202Tailor', interior_normal=(0.0, -1.0, 0.0), win_width_cm=156.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=230.0, light_radius_cm=540.0),
    'wall-f2-3,7|4,7': dict(label='Case02_RealWin_201Bed', interior_normal=(0.0, -1.0, 0.0), win_width_cm=152.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=220.0, light_radius_cm=520.0),
    'wall-f2-8,7|8,8': dict(label='Case02_RealWin_205Bath', interior_normal=(-1.0, 0.0, 0.0), win_width_cm=152.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=240.0, light_radius_cm=540.0),
    'wall-f2-8,3|9,3': dict(label='Case02_RealWin_ElecRoom', interior_normal=(0.0, 1.0, 0.0), win_width_cm=148.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=True, backdrop_dist_cm=255.0, light_cd=220.0, light_radius_cm=520.0),
    'wall-f2-0,2|1,2': dict(label='Case02_RealWin_WestCorrN', interior_normal=(0.0, 1.0, 0.0), win_width_cm=160.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=False, backdrop_dist_cm=520.0, light_cd=320.0, light_radius_cm=660.0),
    'wall-f2-6,0|6,1': dict(label='Case02_RealWin_NorthCorr', interior_normal=(-1.0, 0.0, 0.0), win_width_cm=160.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=False, backdrop_dist_cm=520.0, light_cd=300.0, light_radius_cm=660.0),
    'wall-f2-11,2|12,2': dict(label='Case02_RealWin_EastCorrN', interior_normal=(0.0, -1.0, 0.0), win_width_cm=160.0, sill_z_cm=110.0, lintel_z_cm=225.0, is_lightwell=False, backdrop_dist_cm=520.0, light_cd=320.0, light_radius_cm=660.0),
}


def offset(p, dx=0, dy=0, dz=0, yaw=0):
    a = math.radians(yaw)
    return p[0] + math.cos(a) * dx - math.sin(a) * dy, p[1] + math.sin(a) * dx + math.cos(a) * dy, p[2] + dz


def rot(yaw=0, pitch=0, roll=0):
    return ue.Rotator(roll=roll, pitch=pitch, yaw=yaw)


def populate(art):
    batch = base._StaticInstanceBatcher()
    refs = {}
    cache = {}
    import patrol_night
    pn_mats = patrol_night.prepare()
    mis_ext = base._resolve_mi_lookup(ctx, None)
    for k_src, k_dst in (
        ('BasinWater', 'MI_Night_BasinWater'),
        ('CourtyardBackdrop', 'MI_Night_CourtyardBackdrop'),
        ('LightwellBackdrop', 'MI_Night_LightwellBackdrop'),
        ('RainWindowGlass', 'MI_Night_RainWindowGlass'),
    ):
        if pn_mats.get(k_src) is not None:
            mis_ext[k_dst] = pn_mats[k_src]

    def load(path):
        if path not in cache:
            obj = ctx.asset_load(path)
            if obj is None:
                raise RuntimeError('Missing Case02 asset ' + path)
            cache[path] = obj
        return cache[path]

    def mat(s):
        return load('/Game/Materials/Instances/MI_' + s) if s else None

    cube = load('/Engine/BasicShapes/Cube')
    cyl = load('/Engine/BasicShapes/Cylinder')
    plane = load('/Engine/BasicShapes/Plane')
    uv = ctx._detect_plane_uv_axes(plane)

    def fixed(p, size, m, hit=False, yaw=0, shadow=True, shape=None, pitch=0, roll=0):
        base._spawn_shape(ctx, shape or cube, p, tuple(v / 100 for v in size), mat(m) if isinstance(m, str) else m,
                          'Case02_Trim', FOLDER, (pitch, yaw, roll), shadow, hit, batcher=batch,
                          batch_group='Case02_Shell', affect_sdf=hit)

    def block_box(cx, cy, sx, sy, yaw=0.0, label='Case02_PawnBlocker'):
        base.add_prop_pawn_blocker(
            ctx, cube, batch, 'Case02_PawnBlockers', FOLDER, None, (cx, cy, 0.0), yaw, (1.0, 1.0, 1.0),
            fallback_dims_cm=(sx, sy, 190.0), label=label,
        )

    def body(key, p, dims=None, m=None, yaw=0, sm=None, hit=False, invisible=False, move=False):
        mesh = sm or cube
        a = ctx.spawn_actor(ue.StaticMeshActor, p, rot(yaw), 'Case02_' + key, FOLDER)
        b = a.static_mesh_component
        b.set_static_mesh(mesh)
        if move:
            b.set_mobility(ue.ComponentMobility.MOVABLE)
        if dims:
            a.set_actor_scale3d(ue.Vector(*(v / 100 for v in dims)))
        if m:
            b.set_material(0, mat(m) if isinstance(m, str) else m)
        b.set_collision_profile_name('BlockAll' if hit else 'NoCollision')
        if hit:
            a.set_actor_enable_collision(True)
            b.set_collision_enabled(ue.CollisionEnabled.QUERY_AND_PHYSICS)
            response = getattr(ue.CollisionResponse, 'BLOCK', None)
            if response is not None:
                b.set_collision_response_to_channel(ue.CollisionChannel.ECC_VISIBILITY, response)
        if invisible:
            a.set_actor_hidden_in_game(True)
            b.set_cast_shadow(False)
            ctx.safe_set_prop(b, 'affect_distance_field_lighting', False)
        refs[key] = a
        return a

    def sign(key, p, yaw, w, h=None, offset_cm=.9):
        a = math.radians(yaw)
        base._spawn_wall_card(ctx, plane, *uv, p, (math.cos(a), math.sin(a), 0), (w, h or w / 4.5),
                              art['Wall' + key], 'Case02_' + key, FOLDER, offset_cm, batcher=batch, batch_group='Case02_Signs')

    def light(p, cd=86, r=470, k=3100, key=None, shadow=False):
        a = ctx.spawn_actor(ue.PointLight, p, label='Case02_' + (key or 'Light'), folder=FOLDER)
        b = a.get_component_by_class(ue.PointLightComponent)
        b.set_mobility(ue.ComponentMobility.MOVABLE)
        for prop_k, v in (('intensity_units', ue.LightUnits.CANDELAS), ('intensity', float(cd)),
                          ('use_temperature', True), ('temperature', float(k)), ('source_radius', 2.6),
                          ('attenuation_radius', float(r)), ('cast_shadows', shadow), ('max_draw_distance', 1800.),
                          ('max_distance_fade_range', 250.)):
            ctx.safe_set_prop(b, prop_k, v)
        if key:
            refs[key] = a
        return a

    def prop(name, p, yaw=0, scale=1.0, block=None):
        path = ('Props_90s_CN/SM_CN90s_' + name[1:] if name.startswith('@') else 'Props/SM_Prop_' + name)
        sm = load('/Game/Meshes/' + path)
        on_floor = float(p[2]) < 10.0
        should_block = (name not in _WALL_MOUNT_OR_TINY_PROPS and on_floor) if block is None else bool(block)
        base._spawn_shape(ctx, sm, p, (scale,) * 3, None, 'Case02_Prop', FOLDER, (0, yaw, 0),
                          True, should_block, batcher=batch, batch_group='Case02_Furnishings')
        if should_block:
            base.add_prop_pawn_blocker(
                ctx, cube, batch, 'Case02_PawnBlockers', FOLDER, sm, p, yaw, (scale,) * 3,
                label='Case02_Blocker_' + name.lstrip('@'),
            )

    f = c.FLOOR
    for tile in f['slabs']:
        p = loc(tile['centerX'], tile['centerZ'])
        fixed(offset(p, dz=-8), (320.5, 320.5, 16), 'Floor_TerrazzoWorn', True)
        fixed(offset(p, dz=327), (321, 321, 14), 'Ceiling_ConcreteMold', True)
        fixed(offset(p, 159, 0, .16), (1.2, 320, .34), DAMP, shadow=False)
        fixed(offset(p, 0, 159, .16), (320, 1.2, .34), DAMP, shadow=False)
        fixed(offset(p, 159, 0, 311), (20, 320, 18), DAMP)
        if not tile['isRoom']:
            for dx in (-27, -20):
                fixed(offset(p, dx, 0, 295), (4.6, 321, 4.6), PIPE, shadow=False)
            fixed(offset(p, -23, 0, 295), (15, 4, 7), DARK, shadow=False)

    for i, w in enumerate(f['walls']):
        p = loc((w['x1'] + w['x2']) / 2, (w['z1'] + w['z2']) / 2)
        is_x_aligned = (w['x1'] == w['x2'])
        yaw = 0 if is_x_aligned else 90
        length = math.hypot(w['x1'] - w['x2'], w['z1'] - w['z2']) * 100
        t = w['thickness'] * 100
        cut_ov = EXTERIOR_CUTOUT_WINDOWS_2F.get(w['id'])
        if cut_ov is not None and not w['isLintel']:
            base.build_real_exterior_window(
                ctx, cube, plane, *uv,
                wall_center_xy=(p[0], p[1]),
                wall_length_cm=length,
                wall_thick_cm=t,
                is_x_aligned=is_x_aligned,
                in_normal=cut_ov['interior_normal'],
                dado_mat=mat(PAINT),
                upper_mat=mat('Wall_PlasterDamaged' if i % 4 == 1 else WALL),
                rail_mat=mat(GREEN),
                mis=mis_ext,
                spec=cut_ov,
                arch_folder=FOLDER,
                ext_folder=FOLDER + '/Exterior',
                light_folder=FOLDER + '/ExteriorLights',
                batcher=batch,
                arch_batch_group='Case02_Shell',
                trim_batch_group='Case02_Shell',
                blocker_batch_group='Case02_PawnBlockers',
                light_prefix='Case02_RealWinLight_',
            )
            continue

        def band(z, h, width, m, block=False):
            fixed(offset(p, dz=z), (length + .1, width, h), m, block, yaw)

        if w['isLintel']:
            band(279, 82, t, WALL, True)
            continue
        band(212, 216, t, 'Wall_PlasterDamaged' if i % 4 == 1 else WALL, True)
        band(52, 104, t + .2, PAINT, True)
        for z, h, width, m in [(7, 14, t + 1.2, DAMP), (104, 5, t + 1.5, GREEN), (294, 4, t + 2.5, DARK)]:
            band(z, h, width, m)

    # All 10 2F doors are enterable -> use SM_Blender_Door_Iron_OpenGrille on iron doors (2F Electrical Room)!
    open_grille_path = '/Game/Meshes/BlenderProps_1F/SM_Blender_Door_Iron_OpenGrille'
    for i, d in enumerate(c.DOORS):
        p = at(d)
        y = face(d)
        corner, a = hinge(i)
        iron = d['isIron']
        if iron and ctx.asset_exists(open_grille_path):
            sm = load(open_grille_path)
        else:
            sm = load('/Game/Meshes/BlenderProps_1F/SM_Blender_Door_' + ('Iron' if iron else 'Wood') + '_Leaf')
        key = 'Door' + str(i)
        leaf = body(key, corner, sm=sm, yaw=a, move=True)
        # A simple barrier follows the leaf, including on meshes without cooked collision.
        block = body('Gate' + str(i), offset(p, dz=117), (9, 121, 234), yaw=y, hit=True, invisible=True, move=True)
        block.attach_to_actor(leaf, '', ue.AttachmentRule.KEEP_WORLD, ue.AttachmentRule.KEEP_WORLD,
                              ue.AttachmentRule.KEEP_WORLD, False)
        for side in (-62, 62):
            fixed(offset(p, 0, side, 118, y), (25, 7, 236), DARK if iron else WOOD, False, y)
        fixed(offset(p, 0, 0, 237), (26, 133, 10), WOOD, False, y)
        for out in [y, y + 180]:
            sign('Door' + str(i), offset(p, dz=259), out, 96, offset_cm=11)
        light(offset(p, 93, 0, 244, y), 37, 244, 3000)

    for i, s in enumerate(f['signs']):
        sign('Sign' + str(i), at(s), face(s), 116, offset_cm=2.4)
    for j, la in enumerate(f['lamps']):
        p = at(la, 2.86)
        fixed(offset(p, dz=15), (2, 2, 31), DARK, shape=cyl)
        fixed(p, (30, 30, 4), GREEN, shape=cyl)
        fixed(offset(p, dz=-5), (9, 9, 10), BULB, shape=cyl)
        x, y, _ = p
        if x > 800 and -1440 < y < -150:
            continue
        light(offset(p, dz=-16), 53 if j % 3 else 78, 438, 3120 if j % 5 else 6050, shadow=j % 9 == 0)

    # Service stair landing with red mailbox, job sheet, bicycle, and period corridor clutter.
    prop('VintageSuitcase', (-1678, 182, 0), -9)
    sign('Entry', (-1748, 90, 193), 0, 97, offset_cm=2)
    fixed((-1740, 90, 142), (12, 86, 66), WOOD, True)
    fixed((-1733, 90, 143), (2, 54, 52), 'Paper_Seal')
    body('Return', (-1728, 90, 143), (6, 76, 67), hit=True, invisible=True)
    prop('@RedPayphone', (-1738, -93, 144), -90)
    prop('RustedBicycle_28', (-1660, 216, 0), 7)
    prop('IronMailbox_90s', (-1730, -215, 110), 90)
    prop('BroomAndMop', (-1704, 307, 0))
    prop('CoalCrate_90s', (-1590, 345, 0))
    prop('LeakBucket_Water', (-1645, -115, 0))
    light((-1525, -22, 219), 65, 453, 6900, shadow=True)
    light((-944, 28, 184), 52, 325, 3300)

    # Five original meter anchors. Labels and inspection forms use the same kWh field.
    for i, meter in enumerate(c.METERS):
        p = at(meter)
        y = face(meter)
        body('Unit' + str(i), p, yaw=y, sm=load('/Game/Meshes/BlenderProps_1F/SM_Blender_MeterBox_90s'))
        body('Meter' + str(i), offset(p, 10, 0, 0, y), (23, 53, 61), yaw=y, hit=True, invisible=True)
        sign('Meter' + str(i), offset(p, 0, 0, -12), y, 35, offset_cm=21)
        fixed(offset(p, 10, 0, 80, y), (4, 4, 106), PIPE, shape=cyl)
        fixed(offset(p, 10, 0, -88, y), (3, 3, 127), PIPE, shape=cyl)
        fixed(offset(p, 12, 0, 32, y), (7, 8, 6), 'Breaker_Indicator_Red' if not i else 'Breaker_Indicator_Green', False, y)
        light(offset(p, 66, 0, 55, y), 22, 180, 3350)

    # 201 cabinet and 202 sewing machine are the purchased period pieces (local +Y = front).
    prop('@CabinetTVSet', loc(-8.36, 9.85), 180)
    prop('@SewingMachine', loc(.25, -4.43), 90)
    prop('@PhotoFrames', loc(-8.15, 8.35, 1.70), 180)
    prop('@RetroFridge', loc(-13.76, 5.64), 0)
    prop('@WashbasinStand', loc(13.6, 10.42), -90)
    prop('@WallIronFan', loc(.25, -4.52, 2.08), 90)

    for j, key in enumerate(c.KEYS):
        p = at(key)
        fixed(offset(p, dz=-7), (51, 49, 9), WOOD, True)
        block_box(p[0], p[1], 51.0, 49.0, 0.0, f'Case02_KeyTableBlock_{j}')
        for x in (-18, 18):
            for y in (-18, 18):
                fixed(offset(p, x, y, -46), (5, 5, 82), WOOD)
        shaft = body('Key' + str(j), offset(p, dz=-.85), (1.6, 14, 1.45), BRASS, move=True)

        def brass(n, dx, dy, dims, m=BRASS, axis=0, sm=None):
            part = body('Tooth' + str(j) + '_' + str(n), offset(p, dx, dy, -.8), dims, m, yaw=axis, sm=sm, move=True)
            part.attach_to_actor(shaft, '', ue.AttachmentRule.KEEP_WORLD, ue.AttachmentRule.KEEP_WORLD, ue.AttachmentRule.KEEP_WORLD, False)

        for n in range(10):
            a = 36 * n
            brass(n, 3.35 * math.cos(math.radians(a)), 3.35 * math.sin(math.radians(a)) - 9.7, (1.38, 2.5, 1.36), axis=a)
        for n in range(3):
            brass(10 + n, -1.3, 6.2 - 1.9 * n, (3.3 - n * .43, 1.08, 1.2))
        brass(14, 0, -5, (3.5, 1.2, 1.83))
        brass(15, 0, -15, (4.7, 6.7, .82), GREEN, 12)
        body('Pick' + str(j), offset(p, dz=5), (40, 41, 15), hit=True, invisible=True)
        sign('Key' + str(j), offset(p, dz=-9), 180, 32, offset_cm=26)
        light(offset(p, -12, 0, 32), 4, 120, 3400)

    for i, d in enumerate(f['wardrobes']):
        body('Closet' + str(i), at(d), yaw=face(d) - 90, sm=load('/Game/Meshes/BlenderProps_1F/SM_Blender_Wardrobe_Body'))
        fixed(at(d, 1), (52, 95, 200), WOOD, True, face(d))

    water_mi = mis_ext.get('MI_Night_BasinWater') or mat('Exterior_WindowDark')
    for j, d in enumerate(f['furniture']):
        p = at(d)
        kind = d['id']
        if 'stool' in kind:
            prop('WoodenStool_90s', p, 13 * j)
        if any(k in kind for k in ('desk', 'table', 'workbench', 'console')):
            fixed(offset(p, dz=79), (62, 135, 7), WOOD, True)
            block_box(p[0], p[1], 62.0, 135.0, 0.0, f'Case02_TableBlock_{j}')
            for x in (-23, 23):
                for y in (-59, 59):
                    fixed(offset(p, x, y, 39), (7, 7, 78), WOOD)
            prop('VintageThermos', offset(p, 5, -47, 83), block=False)
            prop('EnamelWashbasin', offset(p, 0, 36, 83), block=False)
        if 'shelf' in kind:
            block_box(p[0], p[1], 50.0, 125.0, 0.0, f'Case02_ShelfBlock_{j}')
            for h in (20, 67, 112, 156):
                fixed(offset(p, dz=h), (50, 125, 4), WOOD, True)
                prop('CardboardBoxStack', offset(p, 0, -24, h + 2), 0, .44, block=False)
            for y in (-62, 62):
                fixed(offset(p, 0, y, 81), (51, 4, 163), WOOD)
        if 'bath-pool' in kind:
            # 205 Public Bathhouse tiled concrete soaking pool + animated low-cost ripple water surface!
            bx, by, _ = p
            sx, sy, rim_h = 115.0, 210.0, 68.0
            fixed((bx, by, 8.0), (sx, sy, 16.0), DAMP, True)
            fixed((bx - sx * 0.5 + 7.0, by, rim_h * 0.5), (14.0, sy, rim_h), MILK, True)
            fixed((bx + sx * 0.5 - 7.0, by, rim_h * 0.5), (14.0, sy, rim_h), MILK, True)
            fixed((bx, by - sy * 0.5 + 7.0, rim_h * 0.5), (sx - 28.0, 14.0, rim_h), MILK, True)
            fixed((bx, by + sy * 0.5 - 7.0, rim_h * 0.5), (sx - 28.0, 14.0, rim_h), MILK, True)
            # Standing rippling dark teal-slate bath water slab (opaque dual-panner normal wave, zero translucency cost!)
            base._spawn_box(
                ctx, cube, (bx, by, rim_h - 11.0), (sx - 26.0, sy - 26.0, 1.4), water_mi,
                'Case02_BathPool_Water', FOLDER, cast_shadow=False, collision=False,
                batcher=batch, batch_group='Case02_Shell', affect_sdf=False,
            )
            # Exposed overhead galvanized bath supply pipe + twin brass spigots along south rim
            fixed((bx - sx * 0.5 + 8.0, by, rim_h + 26.0), (4.0, sy - 20.0, 4.0), PIPE, shadow=False)
            for dy in (-48.0, 48.0):
                fixed((bx - sx * 0.5 + 16.0, by + dy, rim_h + 24.0), (14.0, 3.2, 3.2), BRASS, shadow=False)
            block_box(bx, by, sx, sy, 0.0, 'Case02_BathPool_Block')

    for x, z in [(-16.9, -7), (-6.6, 12.9), (5, 16.8), (16.8, -11), (-.2, -16.9), (-15.2, 2.9), (10.6, 2)]:
        prop('CardboardBoxStack', loc(x, z), -8)

    # Workshop motor, mill cap, rotating yoke and worn brass witness pin.
    p = loc(-11.2, -10.6)
    fixed(offset(p, dz=41), (123, 123, 82), GREEN, True, shape=cyl)
    fixed(offset(p, dz=81), (153, 153, 11), PIPE, shape=cyl)
    fixed(offset(p, dz=94), (130, 130, 21), DAMP, shape=cyl)
    fixed(offset(p, dz=105), (129, 129, 3), DARK, shape=cyl)
    block_box(p[0], p[1], 140.0, 140.0, 0.0, 'Case02_MillPawnBlock')
    body('Stone', offset(p, dz=114), (128, 128, 17), DAMP, sm=cyl, move=True)
    body('Yoke', offset(p, dz=126), (111, 17, 8), DARK, move=True)
    pin = body('Handle', offset(p, 44, 0, 138), (7, 7, 23), BRASS, sm=cyl, move=True)
    pin.attach_to_actor(refs['Yoke'], '', ue.AttachmentRule.KEEP_WORLD, ue.AttachmentRule.KEEP_WORLD, ue.AttachmentRule.KEEP_WORLD, False)
    fixed(offset(p, dz=139), (28, 28, 24), GREEN, shape=cyl)
    body('Mill', offset(p, dz=76), (137, 136, 151), hit=True, invisible=True)
    sign('Mill', offset(p, dz=67), -90, 59, offset_cm=65)
    sign('Tofu', (1150, -1428, 207), 90, 191)
    # Motor head, feed hopper, tie rods and cable gland to the branch running overhead.
    fixed(offset(p, dz=160), (38, 38, 18), PIPE, shape=cyl)
    fixed(offset(p, dz=171), (48, 48, 5), DARK, shape=cyl)
    fixed(offset(p, dz=174), (42, 42, 3), DAMP, shape=cyl)
    fixed((1012, -1100, 161), (105, 6, 6), DARK)
    fixed((964, -1100, 159), (15, 15, 14), GREEN)
    fixed((960, -194, 232), (5, 5, 77), PIPE)
    for i in range(12):
        a = 30 * i
        fixed(offset(p, 61, 0, 45, a), (5, 4, 60), PIPE, False, a)
    for i in (-1, 1):
        fixed(offset(p, 36, i * 67, 59), (13, 12, 117), DARK)
    prop('EnamelWashbasin', offset(p, 0, -92, 0), block=False)
    prop('WoodenStool_90s', offset(p, 68, 101, 0))
    light(offset(p, -74, 0, 174), 63, 450, 5350, shadow=True)
    light((1323, -1090, 240), 286, 583, 2740, 'MillLight', True)
    light((1220, -365, 229), 238, 539, 3250, 'BackLight', True)

    # Surface conduit connects the mill to the 203 cabinet, with a return hidden above the doorway.
    for x in (959, 967):
        fixed((x, -689, 269), (4, 859, 4), DARK)
        fixed((x, -1100, 208), (4, 4, 121), DARK)
    fixed((963, -235, 269), (9, 118, 7), DARK)
    prop('GasCylinder_90s', loc(-4.35, -13.81))
    prop('@RetroFridge', loc(-2.36, -13.75), 180)
    prop('CoalCrate_90s', loc(-5.88, -13.77))
    body('Voucher', (835, -425, 84), (35, 45, 1.8), 'Paper_Seal', move=True)
    body('Sheet', (835, -425, 90), (41, 49, 12), hit=True, invisible=True)
    sign('Paper', (835, -425, 73), 0, 47, offset_cm=33)
    for key, pt, a, s in [('Cut', (1065, -175, 151), -90, 'Cut'), ('Main', at(f['breakers'][0]), 90, 'Main')]:
        fixed(pt, (18, 54, 76), GREEN, True, a)
        fixed(offset(pt, 10, 0, 0, a), (8, 38, 53), DAMP, False, a)
        body(key, offset(pt, 14, 0, 0, a), (18, 56, 73), yaw=a, hit=True, invisible=True)
        body(key + 'Lever', offset(pt, 22, 0, 0, a), (8, 10, 35), DARK, yaw=a, move=True)
        body(key + 'Grip', offset(pt, 22, 0, 16, a), (9, 37, 8), BRASS, yaw=a, move=True)
        sign(s, offset(pt, dz=55), a, 78)

    import audio_mix_director as mix
    for key, asset, point, volume in [
        ('Bath', 'AMB_DampCorridor_Loop', loc(10, 10, .4), .52),
        ('Radio', 'AMB_6F_404Radio_Mono', loc(10.65, -4.43, 1.4), .22),
        ('PowerHum', 'AMB_FluorescentHum_Loop', loc(-11.2, -10.6, 1.1), .53),
    ]:
        cue = mix._spawn_ambient_cue(ctx, {}, {}, 'Case02_' + key, asset, point, volume, FOLDER, True, 'ATT_Point_Tight')
        if cue and key == 'PowerHum':
            refs[key] = cue

    stats = batch.flush(ctx)
    ue.log('[Bean02] batch ' + str(stats)[:270])
    tone = ctx.spawn_actor(ue.PostProcessVolume, (0, 0, 100), label='Case02_Grade')
    tone.set_editor_property('unbound', True)
    patrol_night.apply(2)
    ctx.spawn_actor(ue.PlayerStart, at(f['spawn'], 1.60), rot(0), 'Case02_Start', FOLDER)
    return refs

