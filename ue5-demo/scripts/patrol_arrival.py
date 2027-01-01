"""Player-camera validation behind the opaque loading HUD, generated as runtime Blueprint nodes."""
from flow_nodes import Graph
import transition_engine as work

PROBE = 'EntryCameraProbe'
POINTS = ((12, 9), (32, 17), (46, 23))


def attach(ctx, ue, subsystem, pawn_bp, camera):
    _, probe = ctx.add_blueprint_component(subsystem, pawn_bp, camera, ue.SceneCaptureComponent2D, PROBE)
    # No continuous capture, including while walking or inspecting evidence.
    for name, value in (('capture_every_frame', False), ('capture_on_movement', False),
                        ('capture_source', ue.SceneCaptureSource.SCS_FINAL_COLOR_LDR),
                        ('fov_angle', 90.0), ('always_persist_rendering_state', False)):
        ctx.safe_set_prop(probe, name, value)


def members(ue, bel, b, n, f):
    return [('bEntryActive',b,'false'), ('EntryDraws',n,'0'), ('EntryBatches',n,'0'),
            ('EntryPendingPSOs',n,'0'), ('EntryDilation',f,'1.0'),
            ('EntryTarget',bel.get_object_reference_type(ue.TextureRenderTarget2D),''),
            *((f'EntryLight{i}',f,'0.0') for i in range(len(POINTS)))]


def _input(g, p, enable):
    pc = g.b.find_result_pin(g.node('GameplayStatics.GetPlayerController', PlayerIndex=0))
    # Suppress both controller shortcuts and pawn keys, including held movement.
    for target in [None, pc]:
        node = g.node('Actor.'+('EnableInput' if enable else 'DisableInput'), PlayerController=pc)
        if target is not None:
            g.ctx._bp_wire(target, g.b.find_self_pin(node),'Entry.Input')
        p = g.chain(p, node)
    return p


def begin(ctx, ed, bel, p, gi):
    g = Graph(ctx,ed,bel)
    # Keep top-left engine debug warnings ("Preparing ...") silenced even on direct map launches.
    p = g.chain(p,g.node('KismetSystemLibrary.ExecuteConsoleCommand',Command='DisableAllScreenMessages'))
    enter, direct = g.test(p,g.calc('EqualEqual_IntInt',A=g.var('TransitionStage',gi),B=1))
    p = g.assign(enter,'bEntryActive','true')
    p = _input(g,p,False)
    p = g.assign(p,'EntryDilation',bel.find_result_pin(g.node('GameplayStatics.GetGlobalTimeDilation')))
    p = g.chain(p,g.node('GameplayStatics.SetGlobalTimeDilation',TimeDilation=.0001))
    p = g.assign(p,'TransitionDisplayPct',work.percent(len(work.PRELOAD)+1),gi)
    # The destination world has reached BeginPlay. Its maps now own their dependencies.
    for i in range(len(work.PRELOAD)):
        p = g.assign(p,f'ArrivalRef{i}','None',gi)
    return [direct,p]


def draw(ctx, ed, bel, graph, p, gi_path, pawn, fx, fy):
    import build_transition as curtain
    g = Graph(ctx,ed,bel)
    loading,game = g.test(p,g.var('bEntryActive',pawn))
    shown = g.assign(loading,'EntryDraws',g.calc('Add_IntInt',A=g.var('EntryDraws',pawn),B=1),pawn)
    curtain.draw_curtain(ctx,ed,bel,graph,gi_path,shown,fx,fy)
    return game


def tick(ctx, ed, bel, eg, bg, p, gi_path):
    g = Graph(ctx,ed,bel)
    loading, game = g.test(p,g.var('bEntryActive'))
    p, _, inst = bg._wire_cast_gi(eg,ed,bel,gi_path,loading,'Entry.GI',ctx)
    gi = gi_path, inst
    first, polling = g.test(p,g.calc('EqualEqual_IntInt',A=g.var('TransitionStage',gi),B=1))
    # Flush only once in the destination, after BeginPlay and before sampling GPU output.
    p = g.chain(first,g.node('GameplayStatics.FlushLevelStreaming'))
    p = g.finish_editor_assets(p)
    target = g.node('KismetRenderingLibrary.CreateRenderTarget2D', Width=64,Height=36,Format='RTF_RGBA8')
    p = g.assign(g.chain(p,target),'EntryTarget',bel.find_result_pin(target))
    probe = g.var(PROBE)
    p = g.assign(p,'TextureTarget',g.var('EntryTarget'),('/Script/Engine.SceneCaptureComponent2D',probe))
    p = g.assign(p,'TransitionStage',2,gi)
    base = len(work.PRELOAD)+2
    g.assign(p,'TransitionDisplayPct',work.percent(base),gi)

    # Only count batches of actual viewport draws. A hidden window or PSO backlog cannot finish.
    visible = g.node('GameplayStatics.GetEnableWorldRendering')
    p,_ = g.test(g.chain(polling,visible),bel.find_result_pin(visible))
    jobs = g.node('KismetRenderingLibrary.NumPrecompilingPSOsRemaining')
    p = g.assign(g.chain(p,jobs),'EntryPendingPSOs',bel.find_result_pin(jobs))
    clear,busy = g.test(p,g.calc('LessEqual_IntInt',A=g.var('EntryPendingPSOs'),B=0))
    reset = g.assign(busy,'EntryDraws',0)
    reset = g.assign(reset,'EntryBatches',0)
    g.assign(reset,'TransitionDisplayPct',work.percent(base),gi)
    complete, check = g.test(clear,g.calc('GreaterEqual_IntInt',A=g.var('EntryBatches'),B=work.BATCHES))
    # 100% has to reach the HUD before releasing controls. One additional GPU queue check above.
    release,_ = g.test(complete,g.calc('Greater_IntInt',A=g.var('EntryDraws'),B=0))
    p = g.assign(release,'TextureTarget','None',('/Script/Engine.SceneCaptureComponent2D',probe))
    p = g.chain(p,g.node('KismetRenderingLibrary.ReleaseRenderTarget2D',TextureRenderTarget=g.var('EntryTarget')))
    p = g.assign(p,'EntryTarget','None')
    p = g.chain(p,g.node('GameplayStatics.SetGlobalTimeDilation',TimeDilation=g.var('EntryDilation')))
    p = _input(g,p,True)
    p = g.assign(p,'TransitionStage',3,gi)
    g.assign(p,'bEntryActive','false')

    p,_ = g.test(check,g.calc('GreaterEqual_IntInt',A=g.var('EntryDraws'),B=work.PRESENTS_PER_BATCH))
    p = g.assign(p,'EntryDraws',0)
    valid = g.node('KismetSystemLibrary.IsValid',Object=g.var('EntryTarget'))
    p,_ = g.test(p,bel.find_result_pin(valid))
    capture = g.node('SceneCaptureComponent2D.CaptureScene')
    ctx._bp_wire(probe,bel.find_self_pin(capture),'Entry.Probe')
    p = g.chain(p,capture)
    # Readback fences the render queue. Compare multiple points in the actual spawn view to the
    # previous GPU sample, before updating the stored values. A late lighting change restarts validation.
    stable = None
    values = []
    for i,(x,y) in enumerate(POINTS):
        pixel = g.node('KismetRenderingLibrary.ReadRenderTargetRawPixel',
                       TextureRenderTarget=g.var('EntryTarget'),X=x,Y=y,bNormalize='true')
        p = g.chain(p,pixel)
        # UE returns raw 8-bit values for PF_B8G8R8A8 even with bNormalize.
        ldr = g.calc('LinearColor_GetLuminance',InColor=bel.find_result_pin(pixel))
        luminance = g.calc('Divide_DoubleDouble',A=ldr,B=255.)
        values.append(luminance)
        error = g.calc('Abs',A=g.calc('Subtract_DoubleDouble',A=luminance,B=g.var(f'EntryLight{i}')))
        ok = g.calc('LessEqual_DoubleDouble', A=error, B=work.TOLERANCE)
        stable = ok if stable is None else g.calc('BooleanAND',A=stable,B=ok)
    # An empty readback (including all-zero or error red) is never a completed view.
    peak = g.calc('FMax', A=values[0], B=g.calc('FMax', A=values[1], B=values[2]))
    valid_image = g.calc('Greater_DoubleDouble', A=peak, B=.003)
    stable = g.calc('BooleanAND', A=stable, B=valid_image)
    count = g.calc('SelectInt', A=g.calc('Add_IntInt', A=g.var('EntryBatches'),B=1), B=0, bPickA=stable)
    p = g.assign(p,'EntryBatches',count)
    for i,val in enumerate(values):
        p = g.assign(p,f'EntryLight{i}',val)
    units = g.calc('Conv_IntToDouble', InInt=g.calc('Add_IntInt',A=g.var('EntryBatches'),B=base))
    pct = g.calc('Divide_DoubleDouble',A=g.calc('Multiply_DoubleDouble',A=units,B=100.),B=float(work.TOTAL))
    g.assign(p,'TransitionDisplayPct',pct,gi)
    return game
