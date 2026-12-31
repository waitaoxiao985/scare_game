"""Camera-relative examination for the existing patrol pawn, with the licensed HM key.

Only the mesh gets a cooked HM reference. The stock actor's HUD, save system and
game state are not part of this game's class hierarchy. Read its handling defaults
at assembly time, and keep gameplay events in the patrol graph.
"""
import math
try:
    import unreal as ue
except ImportError:  # Offline layout tests import the gameplay builder without UE.
    ue = None

HM_ROOT = "/Game/HorrorMechanics"
OLD_KEY = HM_ROOT + "/ExampleAssets/Examinables/OldKey/Meshes/SM_OldKey"
FACES = ("Cloth", "Tag", "TagBack", "Page_1F", "Page_6F", "Reverse_1F", "Reverse_6F")
PIVOT = "EvidencePivot"
STUDIO = "EvidenceLightRig"
KEY = "EvidenceKey"
SHEETS = ("EvidencePaper1", "EvidencePaper6")
D = "/Game/Materials/Inspection"


def require(ctx, path):
    asset = ctx.asset_load(path)
    if asset is None:
        raise RuntimeError("Missing inspection asset " + path)
    return asset


def build_print_master(ctx, textures):
    lib = ue.MaterialEditingLibrary
    mat = ctx.get_or_create_asset("M_EvidencePrint", D, ue.Material, ue.MaterialFactoryNew())
    lib.delete_all_material_expressions(mat)
    # The two opaque faces have opposite normals. No mirrored type or see-through back.
    ctx.safe_set_prop(mat, "two_sided", False)
    ink = ctx.create_tex_param(mat, "Print", textures["Cloth"], ue.MaterialSamplerType.SAMPLERTYPE_COLOR, -500, 0)
    gain = ctx.create_scalar_param(mat, "Bounce", .68, -500, 200)
    mul = lib.create_material_expression(mat, ue.MaterialExpressionMultiply, -220, 150)
    lib.connect_material_expressions(ink, "RGB", mul, "A")
    lib.connect_material_expressions(gain, "", mul, "B")
    lib.connect_material_property(ink, "RGB", ue.MaterialProperty.MP_BASE_COLOR)
    lib.connect_material_property(mul, "", ue.MaterialProperty.MP_EMISSIVE_COLOR)
    rough = ctx.create_scalar_param(mat, "Roughness", .84, -500, 340)
    lib.connect_material_property(rough, "", ue.MaterialProperty.MP_ROUGHNESS)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat


def print_materials(ctx, textures):
    ctx.ensure_dir(D)
    # An unchanged print shader should reuse its DDC entry across gameplay rebuilds.
    # Rebuilding the graph unconditionally causes a first-open compile in the editor.
    name = "M_EvidencePrint"
    path = f"{D}/{name}"
    cache = ctx._ACTIVE_BUILD_CACHE
    signature = ctx._master_builder_fingerprint(build_print_master)
    if cache and cache.is_master_cached(name, path, signature):
        mat = require(ctx, path)
        cache.stats["masters_skipped"] += 1
    else:
        mat = build_print_master(ctx, textures)
        if cache:
            cache.record_master(name, path, signature)
            cache.stats["masters_rebuilt"] += 1
    lib = ue.MaterialEditingLibrary
    result = {}
    for suffix in FACES:
        mi = ctx.create_material_instance("MI_Evidence_"+suffix, D, mat)
        lib.set_material_instance_texture_parameter_value(mi, "Print", textures[suffix])
        lib.set_material_instance_scalar_parameter_value(mi, "Bounce", 2.4 if suffix == "Cloth" else .68)
        lib.update_material_instance(mi)
        ctx.asset_save_loaded(mi, only_if_is_dirty=False)
        result[suffix] = mi
    return result


def attach(ctx, sub, bp, cam, textures):
    hm = require(ctx, HM_ROOT + "/Blueprint/BP_ExaminableObject")
    defaults = ue.get_default_object(hm.generated_class())
    # Adapt HM's 10cm inspection distance to a 5cm near plane and a fully turned sheet.
    distance = max(16., min(17., float(defaults.examinable_item_distance)*1.6))
    speed = max(3., min(14., float(defaults.examinable_item_rotation_speed)))
    ink = print_materials(ctx, textures)
    plane = require(ctx, "/Engine/BasicShapes/Plane")
    cube = require(ctx, "/Engine/BasicShapes/Cube")
    cyl = require(ctx, "/Engine/BasicShapes/Cylinder")
    brass = require(ctx, "/Game/Materials/Instances/MI_Brass_Hardware")
    steel = require(ctx, "/Game/Materials/Instances/MI_Metal_RustedIron")
    red = require(ctx, "/Game/Materials/BlenderProps_1F/MI_Blender_MeterBox_WireRed")
    channels = ue.LightingChannels(channel0=False, channel1=True, channel2=False)

    def part(parent, name, cls=ue.SceneComponent, xyz=(0, 0, 0), rot=(0, 0, 0)):
        handle, comp = ctx.add_blueprint_component(sub, bp, parent, cls, name)
        if comp is None:
            raise RuntimeError("Missing inspection component "+name)
        ctx.safe_set_prop(comp, "relative_location", ue.Vector(*xyz))
        ctx.safe_set_prop(comp, "relative_rotation", ue.Rotator(roll=rot[2], pitch=rot[0], yaw=rot[1]))
        ctx.safe_set_prop(comp, "visible", False)
        return handle, comp

    def mesh(parent, name, sm, pos, scale, mat=None, rot=(0, 0, 0)):
        _, c = part(parent, name, ue.StaticMeshComponent, pos, rot)
        ctx.safe_set_prop(c, "static_mesh", sm)
        if mat:
            c.set_material(0, mat)
        ctx.safe_set_prop(c, "relative_scale3d", ue.Vector(*scale))
        c.set_collision_profile_name("NoCollision")
        for prop in ("generate_overlap_events", "cast_shadow", "can_ever_affect_navigation",
                     "affect_distance_field_lighting", "affect_dynamic_indirect_lighting",
                     "visible_in_ray_tracing", "visible_in_reflection_captures"):
            ctx.safe_set_prop(c, prop, False)
        ctx.safe_set_prop(c, "lighting_channels", channels)
        ctx.safe_set_prop(c, "only_owner_see", True)
        ctx.safe_set_prop(c, "bounds_scale", 1.3)

    # Plane local U = +X, V = +Y. +U maps to screen right, +V to screen down.
    def face(parent, name, depth, width, height, material, rear=False):
        mesh(parent, name, plane, (depth, 0, 0), (width/100, height/100, 1),
             ink[material], (0, -90 if rear else 90, 90))

    stage, _ = part(cam, STUDIO)
    face(stage, "EvidenceBacking", 25.9, 44., 30., "Cloth")
    for name, pos, color, intensity in (
        ("Key", (5, -6, 10), (255, 228, 188), .27),
        ("Fill", (7, 9, 2), (178, 205, 240), .11),
        ("Edge", (20, 1, 8), (255, 209, 139), .17),
    ):
        _, lamp = part(stage, "Evidence"+name+"Light", ue.PointLightComponent, pos)
        for prop, val in (("lighting_channels", channels), ("cast_shadows", False),
                          ("intensity_units", ue.LightUnits.CANDELAS), ("intensity", intensity),
                          ("source_radius", 1.6), ("attenuation_radius", 25.),
                          ("light_color", ctx.make_rgb_color(*color)), ("indirect_lighting_intensity", 0.),
                          ("volumetric_scattering_intensity", 0.)):
            ctx.safe_set_prop(lamp, prop, val)

    pivot, _ = part(cam, PIVOT, xyz=(distance, 0, .28))
    key, _ = part(pivot, KEY, rot=(0, 0, -13))
    mesh(key, "HM_OldKey", require(ctx, OLD_KEY), (0, -2.10, 0), (1, 1, 1), rot=(-90, 180, 0))
    tag, _ = part(key, "KeyFob", xyz=(0, 3.73, -.10), rot=(0, 0, 8))
    mesh(tag, "FobBoard", cube, (0, 0, 0), (.0016, .0444, .0215), red)
    face(tag, "FobFront", -.084, 4.45, 2.16, "Tag")
    face(tag, "FobBack", .084, 4.45, 2.16, "TagBack", True)
    # Tilt the brass ring so its near and far edges stay distinct from the front.
    link, _ = part(key, "KeyRing", xyz=(0, 1.22, .11), rot=(33, 0, 0))
    count = 16
    for i in range(count):
        a = (i+.5)*math.tau/count
        tangent = (-.52*math.sin(a), .83*math.cos(a))
        angle = math.degrees(math.atan2(tangent[1], tangent[0]))
        length = 2*math.sin(math.pi/count)*math.hypot(*tangent) + .019
        mesh(link, f"Link{i}", cyl, (.52*math.cos(a), .83*math.sin(a), 0),
             (.00128, .00128, length/100), brass, (-90, angle, 0))
    for i, floor in enumerate((1, 6)):
        paper, _ = part(pivot, SHEETS[i])
        mesh(paper, f"LedgerSpine{floor}", cube, (0, 0, 0), (.0016, .1178, .078), steel)
        face(paper, f"LedgerFront{floor}", -.084, 11.8, 7.82, f"Page_{floor}F")
        face(paper, f"LedgerBack{floor}", .084, 11.8, 7.82, f"Reverse_{floor}F", True)
        mesh(paper, f"Binder{floor}", cube, (0, -5.89, .25), (.003, .0018, .061), brass)
    ctx.log_info(f"HM inspection: {distance:.1f} cm, speed {speed:.1f}, key and two duplex records")
    return speed

def members(boolean, number):
    return ([(name, boolean, "false") for name in (
        "bInspectingKey", "bReadingSheet", "bExamineVisible", "bExamineBack")] +
        [(name, number, value) for name, value in (
            ("ExamineYaw", "0.0"), ("ExaminePitch", "0.0"), ("ExamineZoom", "1.0"),
            ("ExamineYawTarget", "0.0"), ("ExaminePitchTarget", "0.0"), ("ExamineZoomTarget", "1.0"))])


class Inspection:
    """Emit only Blueprint nodes. No Python, polling or scene captures in a cooked build."""
    def __init__(self, ctx, graph, ed, bel, math2, negate, clamp, speed):
        self.ctx, self.ed, self.bel, self.graph = ctx, ed, bel, graph
        self.speed = speed
        self.op = lambda op, a, b: math2(ed, bel, op, a, b, "Inspect."+op, ctx)
        self.inv = lambda v: negate(ed, bel, v, "Inspect.Not", ctx)
        self.clamp = lambda v, a, b: clamp(ed, bel, v, str(a), str(b), "Inspect.Clamp", ctx)
        self.any = self.op("BooleanOR", self.get("bInspectingNote"), self.get("bInspectingKey"))
        self.free = self.inv(self.any)

    def get(self, name):
        return self.bel.find_result_pin(self.ed.add_get_member_variable_node(name))

    def wire(self, pin, node, slot):
        if isinstance(pin, str):
            self.ctx._bp_set_pin(node, slot, pin)
        else:
            self.ctx._bp_wire(pin, self.bel.find_input_pin(node, slot), "Inspect."+slot)

    def node(self, method, **inputs):
        node = self.ed.add_call_function_node("/Script/Engine."+method)
        for field, value in inputs.items():
            self.wire(value, node, field)
        return node

    def math(self, method, **inputs):
        return self.bel.find_result_pin(self.node("KismetMathLibrary."+method, **inputs))

    def branch(self, prev, cond):
        n = self.ed.add_branch_node()
        self.ctx._bp_wire_all(prev, self.bel.find_execute_pin(n), "Inspect.Branch")
        self.ctx._bp_wire(cond, self.bel.find_condition_pin(n), "Inspect.Predicate")
        return self.bel.find_then_pin(n), self.bel.find_else_pin(n)

    def set(self, prev, **fields):
        for name, value in fields.items():
            n = self.ed.add_set_member_variable_node(name)
            self.ctx._bp_wire_all(prev, self.bel.find_execute_pin(n), "Inspect.Set."+name)
            self.wire(value, n, name)
            prev = [self.bel.find_then_pin(n)]
        return prev[0]

    def component(self, prev, component, fn, **values):
        n = self.node("SceneComponent."+fn, **values)
        self.ctx._bp_wire_all(prev, self.bel.find_execute_pin(n), "Inspect."+fn)
        self.ctx._bp_wire(self.get(component), self.bel.find_self_pin(n), "Inspect."+component)
        return self.bel.find_then_pin(n)

    def visibility(self, prev, group, visible):
        return self.component([prev], group, "SetVisibility", bNewVisibility=visible, bPropagateToChildren="true")

    def normal(self, cond):
        return self.op("BooleanAND", self.free, cond)

    def key_event(self, key, cond):
        n = self.bel.create_entry_point(self.graph, "entry Key|"+key, ue.Vector2D(0, 0))
        return self.branch([self.bel.find_output_pin(n, "Pressed")], cond)[0]

    def reset(self, prev):
        return self.set([prev], bExamineBack="false", ExamineYawTarget="0.0",
                        ExaminePitchTarget="0.0", ExamineZoomTarget="1.0")

    def inputs(self, alive):
        free = self.normal(alive)
        for name in ("bIsPaused", "bInspectingMeter", "bInWardrobe", "bShowRules"):
            free = self.op("BooleanAND", free, self.inv(self.get(name)))
        for button, owned, field in (("I", "bHasToolRoomKey", "bInspectingKey"),
                                     ("N", "bCollectedNote1F", "bInspectingNote")):
            self.set([self.key_event(button, self.op("BooleanAND", free, self.get(owned)))], **{field: "true"})
        read = self.key_event("V", self.get("bInspectingNote"))
        self.set([read], bReadingSheet=self.inv(self.get("bReadingSheet")))
        rotate = self.op("BooleanAND", self.any, self.inv(self.get("bReadingSheet")))
        for name, delta in (("MouseScrollUp", "0.12"), ("MouseScrollDown", "-0.12")):
            step = self.op("Add_DoubleDouble", self.get("ExamineZoomTarget"), delta)
            self.set([self.key_event(name, rotate)], ExamineZoomTarget=self.clamp(step, .72, 1.36))
        self.reset(self.key_event("Z", rotate))
        # First press shows the reverse even when the player started with a tilted object.
        flip = self.key_event("X", rotate)
        side = self.math("SelectFloat", A="0.0", B="180.0", bPickA=self.get("bExamineBack"))
        self.set([flip], ExamineYawTarget=side, ExaminePitchTarget="0.0")

    def turn(self, dt, name):
        # Wrap the error, not the input. A full turn followed by X/Z takes the short arc.
        angle = self.get(name)
        error = self.op("Subtract_DoubleDouble", self.get(name+"Target"), angle)
        delta = self.math("NormalizeAxis", Angle=error)
        smooth = self.math("FInterpTo", Current="0.0", Target=delta, DeltaTime=dt, InterpSpeed="16.0")
        step = self.math("FInterpTo_Constant", Current="0.0", Target=smooth, DeltaTime=dt, InterpSpeed="570.0")
        return self.math("NormalizeAxis", Angle=self.op("Add_DoubleDouble", angle, step))

    def tick(self, prev, dt, dx, dy, arms=None):
        # Hide/show only on changes. A closed inspection adds one branch to the normal frame.
        active, idle = self.branch(prev, self.op("BooleanOR", self.any, self.get("bExamineVisible")))
        danger = self.op("Less_DoubleDouble", self.get("GhostDistance"), "235.0")
        for field in ("bRuleFailed", "bPatrolComplete", "bRedLampActive", "bOperaActive",
                      "bInWardrobe", "bInspectingMeter"):
            danger = self.op("BooleanOR", danger, self.get(field))
        leave, stay = self.branch([active], self.op("BooleanOR", danger, self.free))
        stop = self.set([leave], bInspectingNote="false", bInspectingKey="false",
                        bReadingSheet="false", bExamineVisible="false")
        for group in (STUDIO, KEY, *SHEETS):
            stop = self.visibility(stop, group, "false")
        # The hand mesh owns the flashlight model. The live lights on its parent
        # keep their previous state, including an empty battery or lights-off run.
        if arms:
            stop = self.visibility(stop, arms, self.inv(self.get("bInWardrobe")))
        held, opened = self.branch([stay], self.get("bExamineVisible"))
        setup = self.set([self.reset(opened)], bExamineVisible="true", bReadingSheet="false",
                         ExamineZoom=".74", ExaminePitch="-14.0", ExamineYaw="-25.0")
        if arms:
            setup = self.visibility(setup, arms, "false")
        setup = self.visibility(setup, STUDIO, "true")
        setup = self.visibility(setup, KEY, self.get("bInspectingKey"))
        six = self.get("bIs6FPrologue")
        for group, floor in zip(SHEETS, (self.inv(six), six)):
            setup = self.visibility(setup, group, self.op("BooleanAND", floor, self.get("bInspectingNote")))
        reading, move = self.branch([held], self.get("bReadingSheet"))
        for axis, delta, factor in (("Yaw", dx, -.32), ("Pitch", dy, .32)):
            goal = "Examine"+axis+"Target"
            scaled = self.op("Multiply_DoubleDouble", delta, self.get("MouseSensitivity"))
            change = self.op("Multiply_DoubleDouble", scaled, str(factor*self.speed))
            value = self.op("Add_DoubleDouble", self.get(goal), change)
            move = self.set([move], **{goal: self.math("NormalizeAxis", Angle=value)})
        eased = self.set([setup, move], ExamineYaw=self.turn(dt, "ExamineYaw"),
                         ExaminePitch=self.turn(dt, "ExaminePitch"),
                         ExamineZoom=self.math("FInterpTo", Current=self.get("ExamineZoom"),
                                               Target=self.get("ExamineZoomTarget"),
                                               DeltaTime=dt, InterpSpeed="13.0"))
        # Derive the visible side from the actual pose even after freehand pitch/yaw.
        facing = self.op("Multiply_DoubleDouble", self.math("DegCos", A=self.get("ExamineYaw")),
                         self.math("DegCos", A=self.get("ExaminePitch")))
        current = [self.set([eased], bExamineBack=self.op("Less_DoubleDouble", facing, "0.0"))]
        rot = self.math("MakeRotator", Roll="0.0", Pitch=self.get("ExaminePitch"), Yaw=self.get("ExamineYaw"))
        orient = self.component(current, PIVOT, "K2_SetRelativeRotation", NewRotation=rot,
                                bSweep="false", bTeleport="true")
        zoom = self.get("ExamineZoom")
        scale = self.math("MakeVector", X=zoom, Y=zoom, Z=zoom)
        applied = self.component([orient], PIVOT, "SetRelativeScale3D", NewScale3D=scale)
        return [idle, stop, reading, applied]
