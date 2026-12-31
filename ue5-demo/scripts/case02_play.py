"""Generate independent case state, camera interaction, paper trail and HUD for L_2F_BeanMill."""
import unreal as ue
import build_pt_demo as ctx
import build_tape_desk as desk
import build_transition as curtain
import build_game_framework as fw
import patrol_arrival as arrival
from flow_nodes import Graph as Flow

class Graph(Flow):
    def test(self,prev,condition):
        if condition is None or not ue.BlueprintGraphPinLibrary.is_valid(condition):
            raise RuntimeError('Missing branch condition in Case02')
        return super().test(prev,condition)

import case02_data as c

bel=ue.BlueprintEditorLibrary
REFS=(*('Door'+str(i) for i in range(10)),*('Gate'+str(i) for i in range(10)),
      *('Meter'+str(i) for i in range(5)),'Key0','Key1','Pick0','Pick1','Cut','Main',
      'CutGrip','MainGrip','Mill','Stone','Yoke','MillLight','BackLight','Voucher','Sheet','Return','PowerHum')
CHECKS=c.CHECKS
BP='BP_BeanCase02'
HUD='HUD_BeanCase02'
GM='GM_BeanCase02'
def cls(name):
    return ctx.asset_load('/Game/Blueprints/'+name).generated_class()
def path(name):
    return cls(name).get_path_name()

def new(name,parent):
    bp=desk._new_bp(ctx,name,parent)
    if not bp: raise RuntimeError(name)
    graph=bel.find_event_graph(bp)
    return bp,graph,ue.BlueprintGraphEditor.get_graph_editor(graph)

def event(graph,name):
    return bel.create_entry_point(graph,'entry self.'+name,ue.Vector2D(0,0))

def result(node):
    return bel.find_result_pin(node)

def target(node,obj):
    if not ctx._bp_wire(obj,bel.find_self_pin(node),'02.target'):
        raise RuntimeError('Invalid target '+str(bel.get_node_title(node)))
    return node

def cast(g,graph,p,source,cls_path):
    node=bel.create_node_from_reference(graph,'cast '+cls_path,ue.Vector2D(0,0))
    g.input(node,'Object',source)
    return g.chain(p,node),(cls_path,ctx._bp_cast_obj_pin(node))

def director():
    bp,graph,ed=new(BP,ue.Actor)
    g=Graph(ctx,ed,bel)
    types={'int':['Prompt','Notice','Page','Count','MovingDoor','Scan','TapE','TapR','TapQ'],
           'float':['Remaining','Opening','SpinRate'],
           'bool':CHECKS+['Started']+['Open'+str(i) for i in range(10)]}
    for typ,fields in types.items():
        for field in fields:
            ed.add_member_variable(field,bel.get_basic_type_by_name(typ),
                'false' if typ=='bool' else '95.0' if field=='SpinRate' else '0')
    for debug in ('SightStart','SightEnd','Contact'):
        ed.add_member_variable(debug,bel.get_struct_type(ue.Vector.static_struct()),'(X=0,Y=0,Z=0)')
    ed.add_member_variable('HasHit',bel.get_basic_type_by_name('bool'),'false')
    ed.add_member_variable('AimHit',bel.get_object_reference_type(ue.Actor),'')
    for field in REFS:
        ed.add_member_variable(field,bel.get_object_reference_type(ue.Actor),'')
        bel.set_blueprint_variable_instance_editable(bp,field,True)
    for name in c.SOUNDS:
        ed.add_member_variable('Snd'+name,bel.get_object_reference_type(ue.SoundBase),'')
    bel.compile_blueprint(bp)
    cdo=ue.get_default_object(bp.generated_class())
    for name,snd in c.SOUNDS.items():
        cdo.set_editor_property('Snd'+name,ctx.asset_load('/Game/Audio/SFX_'+snd))
    tick=event(graph,'ReceiveTick')
    dt=bel.find_output_pin(tick,'DeltaSeconds')
    pc=result(g.node('GameplayStatics.GetPlayerController',PlayerIndex=0))
    # UE key events preserve controller bindings. Signal the next scan once, never repeat on hold.
    start=event(graph,'ReceiveBeginPlay')
    g.chain(bel.find_then_pin(start),g.node('Actor.EnableInput',PlayerController=pc))
    for name in 'ERQ':
        key_event=bel.create_entry_point(graph,'entry Key|'+name,ue.Vector2D(0,0))
        fw._set_input_key_flags(key_event,execute_when_paused=False,consume_input=False)
        g.assign(bel.find_output_pin(key_event,'Pressed'),'Tap'+name,g.calc('Add_IntInt',A=g.var('Scan'),B=1))
    pawn=result(g.node('GameplayStatics.GetPlayerPawn',PlayerIndex=0))
    p,player=cast(g,graph,bel.find_then_pin(tick),pawn,path('BP_PTPlayerPawn'))
    var,put,test,calc=g.var,g.assign,g.test,g.calc
    p=put(p,'Scan',calc('Add_IntInt',A=var('Scan'),B=1))
    def eq(name,n):
        return calc('EqualEqual_IntInt',A=var(name),B=n)
    def actor(p,key,method,**kw):
        return g.chain(p,target(g.node('Actor.'+method,**kw),var(key)))
    def key(p,name):
        return test(p,eq('Tap'+name,var('Scan')))
    def sound(p,name):
        return g.chain(p,g.node('GameplayStatics.PlaySound2D',Sound=var('Snd'+name),VolumeMultiplier=.75))
    def say(p,n,s='Error',secs=3.5):
        return put(put(sound(p,s),'Notice',n),'Remaining',secs)
    def page(p,n):
        return put(sound(put(p,'Notice',0),'Flip'),'Page',n)
    def rotate(p,ref,yaw):
        angle=calc('MakeRotator',Yaw=yaw)
        return actor(p,ref,'K2_AddActorLocalRotation',DeltaRotation=angle)
    def lower(p,name):
        return actor(p,name+'Grip','K2_AddActorWorldOffset',DeltaLocation='(X=0,Y=0,Z=-32)')
    def hide(p,name):
        return actor(p,name,'SetActorHiddenInGame',bNewHidden='true')
    def disable(p,name):
        return actor(p,name,'SetActorEnableCollision',bNewActorEnableCollision='false')
    # The common pawn handles walking, viewmodel, settings, pause and the actual loading fence.
    _,p=test(p,var('bEntryActive',player))
    _,p=test(p,var('bIsPaused',player))
    running,fresh=test(p,var('Started'))
    fresh=put(put(fresh,'Started','true'),'bStartWalkieFired','true',player)
    fresh=say(fresh,1,'Call',6.5)
    p=put([running,fresh],'Remaining',calc('Subtract_DoubleDouble',A=var('Remaining'),B=dt))
    expired,still=test(p,calc('LessEqual_DoubleDouble',A=var('Remaining'),B=0))
    p=[put(expired,'Notice',0),still]
    brake,run=test(p,var('Isolated'))
    slowed=calc('Subtract_DoubleDouble',A=var('SpinRate'),B=calc('Multiply_DoubleDouble',A=dt,B=52.))
    p=[put(brake,'SpinRate',calc('FMax',A=0.,B=slowed)),run]
    angle=calc('Multiply_DoubleDouble',A=dt,B=var('SpinRate'))
    p=rotate(rotate(p,'Stone',angle),'Yoke',angle)
    # The invisible collision leaf follows the Blender hinge. Each unlocked door stays open.
    idle,moving=test(p,eq('MovingDoor',0))
    step=calc('FMin',A=var('Opening'),B=calc('Multiply_DoubleDouble',A=dt,B=161.))
    ends=[]
    for i in range(10):
        active,moving=test(moving,eq('MovingDoor',i+1))
        ends.append(rotate(active,'Door'+str(i),calc('Multiply_DoubleDouble',A=step,B=-1.)))
    p=put(ends,'Opening',calc('Subtract_DoubleDouble',A=var('Opening'),B=step))
    stop,_=test(p,calc('LessEqual_DoubleDouble',A=var('Opening'),B=.01))
    put(stop,'MovingDoor',0)
    _,p=test(idle,var('bShowRules',player))
    world,panel=test(p,eq('Page',0))
    # Every interaction uses a single actual camera trace. No off-axis, distant or through-wall pickup.
    p=put(world,'Prompt',0)
    origin=var('CamWorldLoc',player)
    # Promotable vector * scalar creates a zero-vector default in UE 5.9's Python graph API.
    # Set three scalar pins explicitly, so the trace is always 215 cm even after reconstruction.
    forward=g.node('KismetMathLibrary.BreakVector',InVec=var('CamWorldFwd',player))
    start=g.node('KismetMathLibrary.BreakVector',InVec=origin)
    end={}
    for axis in 'XYZ':
        delta=calc('Multiply_DoubleDouble',A=bel.find_output_pin(forward,axis),B=215.)
        end[axis]=calc('Add_DoubleDouble',A=bel.find_output_pin(start,axis),B=delta)
    p=put(p,'SightStart',origin)
    p=put(p,'SightEnd',calc('MakeVector',**end))
    trace=g.node('KismetSystemLibrary.LineTraceSingle',Start=var('SightStart'),End=var('SightEnd'),
                 TraceChannel='TraceTypeQuery1',bTraceComplex='false',bIgnoreSelf='true',DrawDebugType='None')
    p=g.chain(p,trace)
    p=put(p,'HasHit',bel.find_output_pin(trace,'ReturnValue'))
    hitdata=g.node('GameplayStatics.BreakHitResult',Hit=bel.find_output_pin(trace,'OutHit'))
    p=put(p,'Contact',bel.find_output_pin(hitdata,'ImpactPoint'))
    hit=bel.find_output_pin(hitdata,'HitActor')
    p=put(p,'AimHit',hit)
    hit=var('AimHit')
    p,_=test(p,bel.find_output_pin(trace,'ReturnValue'))
    def focus(name,hint):
        nonlocal p
        yes,p=test(p,calc('EqualEqual_ObjectObject',A=hit,B=var(name)))
        return key(put(yes,'Prompt',hint),'E')[0]
    for i in range(10):
        j=str(i)
        active,p=test(p,calc('EqualEqual_ObjectObject',A=hit,B=var('Gate'+j)))
        _,active=test(active,var('Open'+j))
        pressed,_=key(put(active,'Prompt',1),'E')
        if i in (1,2):
            pressed,locked=test(pressed,var('KitchenKey' if i==1 else 'PowerKey'))
            say(locked,5 if i==1 else 4,'Lock')
        opened=put(put(sound(pressed,'Door'),'Open'+j,'true'),'Opening',93.)
        put(opened,'MovingDoor',i+1)
    for i,field in enumerate(('PowerKey','KitchenKey')):
        take=focus('Pick'+str(i),2+i)
        take=actor(disable(put(take,field,'true'),'Pick'+str(i)),'Key'+str(i),'K2_AddActorWorldOffset',DeltaLocation='(X=0,Y=0,Z=-500)')
        say(take,2+i,'Key')
    done,cut=test(focus('Cut',4),var('BranchCut'))
    say(done,6)
    cut=lower(put(cut,'BranchCut','true'),'Cut')
    cut=hide(hide(cut,'BackLight'),'MillLight')
    say(cut,6,'Cut')
    mill,before=test(focus('Mill',5),var('BranchCut'))
    say(before,7)
    page(mill,c.MILL)
    read,before=test(focus('Sheet',8),var('SawMill'))
    say(before,8)
    page(read,c.FRONT)
    done,main=test(focus('Main',6),var('Isolated'))
    say(done,19)
    main,before=test(main,var('HasCopy'))
    say(before,14)
    main,before=test(main,var('Done0'))
    say(before,21)
    page(main,c.BREAKER)
    done,before=test(focus('Return',7),eq('Count',5))
    say(before,16)
    done,before=test(done,var('Isolated'))
    say(before,17)
    page(done,c.END)
    for i in range(5):
        done,look=test(focus('Meter'+str(i),10+i),var('Done'+str(i)))
        say(done,13)
        page(look,i+1)
    # Resolve only the page that was already open when this frame started.
    for i in range(5):
        inspect,panel=test(panel,eq('Page',i+1))
        close,inspect=key(inspect,'R')
        page(close,0)
        wrong,inspect=key(inspect,'E' if i==0 else 'Q')
        say(put(wrong,'Page',0),18 if not i else 12)
        signed,_=key(inspect,'Q' if i==0 else 'E')
        signed=put(signed,'Page',0)
        if i==0:
            signed,before=test(signed,var('HasCopy'))
            say(before,11,'Arc')
        signed=put(signed,'Done'+str(i),'true')
        signed=put(signed,'Count',calc('Add_IntInt',A=var('Count'),B=1))
        say(signed,10,'Pen',2.)
    mill,panel=test(panel,eq('Page',c.MILL))
    done,_=key(mill,'E')
    say(put(put(done,'SawMill','true'),'Page',0),20,'Pen')
    for current,other in ((c.FRONT,c.BACK),(c.BACK,c.FRONT)):
        paper,panel=test(panel,eq('Page',current))
        flip,paper=key(paper,'R')
        page(flip,other)
        cancel,paper=key(paper,'Q')
        page(cancel,0)
        if current==c.BACK:
            take,_=key(paper,'E')
            take=put(put(take,'HasCopy','true'),'Page',0)
            say(hide(disable(take,'Sheet'),'Voucher'),9,'Flip')
    main,panel=test(panel,eq('Page',c.BREAKER))
    cancel,main=key(main,'Q')
    page(cancel,0)
    isolate,_=key(main,'E')
    isolate=lower(put(put(isolate,'Isolated','true'),'Page',0),'Main')
    isolate=actor(isolate,'PowerHum','K2_DestroyActor')
    say(isolate,15,'Cut')
    end,_=test(panel,eq('Page',c.END))
    ret,_=key(end,'E')
    g.chain(sound(ret,'Exit'),g.node('GameplayStatics.OpenLevel',LevelName='L_TapeDesk',bAbsolute='true'))
    ctx._bp_assert_clean_compile(bp,BP)
    ctx.asset_save_loaded(bp,only_if_is_dirty=False)
    return bp.generated_class()

def hud(site,art):
    bp,graph,ed=new(HUD,ue.HUD)
    g=Graph(ctx,ed,bel)
    tex=bel.get_object_reference_type(ue.Texture2D)
    ed.add_member_variable('SiteClass',bel.get_class_reference_type(ue.Actor),'')
    ed.add_member_variable('SiteRef',bel.get_object_reference_type(ue.Actor),'')
    baseline=ue.get_default_object(cls('BP_PTHorrorHUD'))
    props={name:t for name,t in art.items() if not name.startswith('Wall')}
    original=['PausePanelTex','PauseSkipTutTex']+[k for k,_ in curtain.curtain_vars()]
    settings=fw.add_settings_hud_texture_vars(ed,bel)
    for key in original+list(props):
        ed.add_member_variable(key,tex,'')
    bel.compile_blueprint(bp)
    defaults=ue.get_default_object(bp.generated_class())
    defaults.set_editor_property('SiteClass',site)
    for k in original+[name for name,_ in settings]:
        defaults.set_editor_property(k,baseline.get_editor_property(k))
    for key,tex in props.items():
        defaults.set_editor_property(key,tex)
    draw=event(graph,'ReceiveDrawHUD')
    w,h=[g.calc('Conv_IntToDouble',InInt=bel.find_output_pin(draw,'Size'+axis)) for axis in ('X','Y')]
    p,player=cast(g,graph,bel.find_then_pin(draw),result(g.node('GameplayStatics.GetPlayerPawn',PlayerIndex=0)),path('BP_PTPlayerPawn'))
    gi=path('GI_XingfuliGameInstance')
    p=arrival.draw(ctx,ed,bel,graph,p,gi,player,w,h)
    paused,p=g.test(p,g.var('bIsPaused',player))
    found,missing=g.test(p,result(g.node('KismetSystemLibrary.IsValid',Object=g.var('SiteRef'))))
    get=g.node('GameplayStatics.GetActorOfClass',ActorClass=g.var('SiteClass'))
    fetched=g.assign(g.chain(missing,get),'SiteRef',result(get))
    p,owner=cast(g,graph,[found,fetched],g.var('SiteRef'),site.get_path_name())
    def read(name):
        return g.var(name,owner)
    def texdraw(p,key,x,y,dx,dy):
        return fw._hud_draw_tex_norm(ed,bel,p,key,w,h,x/1280,y/720,dx/1280,dy/720,'(R=1,G=1,B=1,A=1)','02.'+key,ctx)
    def rect(p,x,y,dx,dy,color):
        return fw._hud_draw_rect_norm(ed,bel,p,w,h,x/1280,y/720,dx/1280,dy/720,color,'02.rect',ctx)
    def draw_by(p,var,prefix,numbers,x,y,dx,dy):
        ends=[]
        for i in numbers:
            show,p=g.test(p,g.calc('EqualEqual_IntInt',A=read(var),B=i))
            ends.append(texdraw(show,prefix+str(i),x,y,dx,dy))
        return ends+[p]
    ledger,p=g.test(p,g.var('bShowRules',player))
    ledger=rect(ledger,0,0,1280,720,'(R=.004,G=.004,B=.003,A=.63)')
    ledger=texdraw(ledger,'Page11',224,100,832,520)
    coords=[(65,105+i*39) for i in range(5)]+[(65,305),(411,305),(65,360),(215,360),(342,360),(469,360)]
    for flag,(x,y) in zip(CHECKS,coords):
        yes,no=g.test(ledger,read(flag))
        ledger=[texdraw(yes,'Check',224+x,100+y,27,27),no]
    world,open_page=g.test(p,g.calc('EqualEqual_IntInt',A=read('Page'),B=0))
    modal=rect(open_page,0,0,1280,720,'(R=.004,G=.004,B=.003,A=.65)')
    pages=draw_by(modal,'Page','Page',range(1,11),224,100,832,520)
    aim=rect(world,638,358,4,4,'(R=.98,G=.91,B=.65,A=.87)')
    hints=draw_by(aim,'Prompt','Hint',c.PROMPTS,208,572,864,68)
    banners=draw_by(hints,'Notice','Notice',c.NOTICES,208,52,864,68)
    fw.wire_ingame_hud_fps_and_pause(ctx,graph,ed,bel,[paused,*ledger,*pages,*banners],player[1],w,h,
                                    player[0],path('PC_PTGameController'),gi,path('SG_XingfuliSave'))
    ctx._bp_assert_clean_compile(bp,HUD)
    ctx.asset_save_loaded(bp,only_if_is_dirty=False)
    return bp.generated_class()

def build(art):
    # Instance actors are removed from this dedicated map by assemble() before replacing classes.
    for name in (GM,HUD,BP):
        package='/Game/Blueprints/'+name
        if ctx.asset_exists(package):
            if not ctx.get_asset_api().delete_asset(package):
                raise RuntimeError('Cannot refresh '+package)
    site=director()
    display=hud(site,art)
    bp,_,_=new(GM,ue.GameModeBase)
    bel.compile_blueprint(bp)
    obj=ue.get_default_object(bp.generated_class())
    obj.set_editor_property('hud_class',display)
    obj.set_editor_property('default_pawn_class',cls('BP_PTPlayerPawn'))
    obj.set_editor_property('player_controller_class',cls('PC_PTGameController'))
    ctx._bp_assert_clean_compile(bp,GM)
    ctx.asset_save_loaded(bp,only_if_is_dirty=False)
    return bp.generated_class(),site

