'''Offline UE 5.9 assembly of the animated key art behind the existing main menu.'''
import os
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))

import unreal as ue
import build_pt_demo as ctx
from flow_nodes import Graph

SCRIPT = Path(__file__).resolve()
ART = Path(os.getenv('MENU_POSTER_ART', SCRIPT.parents[2]/'art-source/menu_poster'))
MENU = '/Game/Maps/L_MainMenu'
FOLDER = '/Game/Materials/MenuPoster'
BP = 'BP_MenuPoster'
PARAMS = {'PointerX': .5, 'PointerY': .5, 'Attention': 0., 'PageShade': 0., 'Aspect': 16./9.}
bel = ue.BlueprintEditorLibrary


def art_texture():
    path = ART/'rain_1999.png'
    if not path.is_file():
        raise RuntimeError('Missing main menu art: '+str(path))
    name = 'T_Menu_Rain1999'
    local = ctx.PROJECT_DIR/'Content/Materials/MenuPoster'/ (name+'.uasset')
    if local.exists() and local.stat().st_mtime >= path.stat().st_mtime:
        return ctx.asset_load(FOLDER+'/'+name)
    tex = ctx.run_import_task(path, FOLDER, name)
    for key, value in dict(srgb=True, never_stream=True,
                           compression_settings=ue.TextureCompressionSettings.TC_EDITOR_ICON,
                           lod_group=ue.TextureGroup.TEXTUREGROUP_UI,
                           mip_gen_settings=ue.TextureMipGenSettings.TMGS_NO_MIPMAPS,
                           address_x=ue.TextureAddress.TA_CLAMP,
                           address_y=ue.TextureAddress.TA_CLAMP).items():
        tex.set_editor_property(key, value)
    ctx.asset_save_loaded(tex, only_if_is_dirty=False)
    return tex


def poster_material():
    ctx.ensure_dir(FOLDER)
    tex = art_texture()
    params = ctx.get_or_create_asset('MPC_MenuRain', FOLDER, ue.MaterialParameterCollection,
                                     ue.MaterialParameterCollectionFactoryNew())
    current = {str(v.get_editor_property('parameter_name')): v.get_editor_property('default_value') for v in params.get_editor_property('scalar_parameters')}
    if set(current) != set(PARAMS) or any(abs(current[n]-value) > .0001 for n,value in PARAMS.items()):
        entries = []
        for name,value in PARAMS.items():
            item = ue.CollectionScalarParameter()
            item.set_editor_property('parameter_name',name)
            item.set_editor_property('default_value',value)
            entries.append(item)
        params.set_editor_property('scalar_parameters',entries)
        ctx.asset_save_loaded(params, only_if_is_dirty=False)

    mel = ue.MaterialEditingLibrary
    mat = ctx.get_or_create_asset('M_PP_MenuRain', FOLDER, ue.Material, ue.MaterialFactoryNew())
    mel.delete_all_material_expressions(mat)
    mat.set_editor_property('material_domain',ue.MaterialDomain.MD_POST_PROCESS)
    mat.set_editor_property('blendable_location',ue.BlendableLocation.BL_SCENE_COLOR_AFTER_TONEMAPPING)
    # The optional F2 transfer runs after this plate, and the HUD draws last.
    mat.set_editor_property('blendable_priority',-20)
    links = {}

    def expr(key,cls,**values):
        node = mel.create_material_expression(mat,cls,-1010,185*len(links))
        for prop,value in values.items():
            node.set_editor_property(prop,value)
        links[key] = node

    expr('Poster',ue.MaterialExpressionTextureObject,texture=tex)
    expr('UVIn',ue.MaterialExpressionScreenPosition)
    expr('Seconds',ue.MaterialExpressionTime)
    for name in PARAMS:
        expr(name,ue.MaterialExpressionCollectionParameter,collection=params,parameter_name=name)
    art = mel.create_material_expression(mat,ue.MaterialExpressionCustom,-380,0)
    art.set_editor_property('description','Rain on the meter room glass')
    art.set_editor_property('output_type',ue.CustomMaterialOutputType.CMOT_FLOAT3)
    art.set_editor_property('code',SCRIPT.with_name('menu_poster.ush').read_text('utf-8-sig'))
    inputs = []
    for name in links:
        pin = ue.CustomInput()
        pin.set_editor_property('input_name',name)
        inputs.append(pin)
    art.set_editor_property('inputs',inputs)
    for key,node in links.items():
        if not mel.connect_material_expressions(node,'',art,key):
            raise RuntimeError('Cannot wire poster input '+key)
    if not mel.connect_material_property(art,'',ue.MaterialProperty.MP_EMISSIVE_COLOR):
        raise RuntimeError('Missing menu poster output')
    mel.layout_material_expressions(mat)
    ctx._safe_recompile_material(mat)
    ctx.asset_save_loaded(mat, only_if_is_dirty=False)
    return mat,params


def controller(params):
    '''Read the menu's own cursor and page. The actor never binds input or handles clicks.'''
    import build_tape_desk
    path = ctx.BP_DEST_DIR+'/'+BP
    if ctx.asset_exists(path) and not ctx.get_asset_api().delete_asset(path):
        raise RuntimeError('Cannot replace '+path)
    bp = build_tape_desk._new_bp(ctx,BP,ue.Actor)
    graph = bel.find_event_graph(bp)
    ed = ue.BlueprintGraphEditor.get_graph_editor(graph)
    g = Graph(ctx,ed,bel)
    for key,value in PARAMS.items():
        ed.add_member_variable(key,bel.get_basic_type_by_name('float'),str(value))
    ed.add_member_variable('Glass',bel.get_object_reference_type(ue.MaterialParameterCollection),'')
    bel.compile_blueprint(bp)
    ue.get_default_object(bp.generated_class()).set_editor_property('Glass',params)
    pc = bel.find_result_pin(g.node('GameplayStatics.GetPlayerController',PlayerIndex=0))
    tick = bel.create_entry_point(graph,'entry self.ReceiveTick',ue.Vector2D(0,0))
    cls = ctx.asset_load('/Game/Blueprints/PC_MainMenu').generated_class().get_path_name()
    cast = bel.create_node_from_reference(graph,'cast '+cls,ue.Vector2D(0,0))
    g.input(cast,'Object',pc)
    p = g.chain(bel.find_then_pin(tick), cast)
    owner = (cls,ctx._bp_cast_obj_pin(cast))
    c,v = g.calc,g.var
    mx,my = v('PrevMouseNormX',owner),v('PrevMouseNormY',owner)
    main = c('EqualEqual_IntInt',A=v('MenuPage',owner),B=0)
    valid = c('BooleanAND',A=main,B=c('GreaterEqual_DoubleDouble',A=mx,B=0.))
    size = g.node('PlayerController.GetViewportSize')
    ctx._bp_wire(pc,bel.find_self_pin(size),'MenuPoster.PC')
    def dimension(name):
        return c('FMax',A=c('Conv_IntToDouble',InInt=bel.find_output_pin(size,name)),B=1.)
    def choose(active,x,y):
        return c('SelectFloat',A=x,B=y,bPickA=active)
    def slew(key,target,rate):
        return c('FInterpTo',Current=v(key),Target=target,
                 DeltaTime=bel.find_output_pin(tick,'DeltaSeconds'),InterpSpeed=rate)
    values = {
        'Aspect': c('Divide_DoubleDouble',A=dimension('SizeX'),B=dimension('SizeY')),
        'PointerX': slew('PointerX',choose(valid,mx,.5),6.2),
        'PointerY': slew('PointerY',choose(valid,my,.5),6.2),
        'Attention': slew('Attention',choose(valid,1.,0.),4.5),
        'PageShade': slew('PageShade',choose(main,0.,1.),6.),
    }
    for name,value in values.items():
        p = g.assign(p,name,value)
        p = g.chain(p,g.node('KismetMaterialLibrary.SetScalarParameterValue',
                             Collection=v('Glass'),ParameterName=name,ParameterValue=v(name)))
    ctx._bp_assert_clean_compile(bp,BP)
    ctx.asset_save_loaded(bp,only_if_is_dirty=False)
    return bp.generated_class()


def install():
    world = ctx.get_subsystem('UnrealEditorSubsystem').get_editor_world()
    if world.get_path_name().split('.')[0] != MENU:
        raise RuntimeError('Expected main menu map')
    material,params = poster_material()
    volume = ctx.spawn_actor(ue.PostProcessVolume,(0.,0.,0.),label='Menu_PosterGrade',folder='Menu')
    if not volume:
        raise RuntimeError('Missing menu poster volume')
    volume.set_editor_property('unbound',True)
    settings = volume.get_editor_property('settings')
    layers = [ue.WeightedBlendable(weight=1.,object=material)]
    retro = ctx.asset_load(ctx.MAT_MASTER_DIR+'/M_PP_Retro540p')
    if retro:
        layers.append(ue.WeightedBlendable(weight=0.,object=retro))
    settings.set_editor_property('weighted_blendables',ue.WeightedBlendables(array=layers))
    volume.set_editor_property('settings',settings)
    if not ctx.spawn_actor(controller(params),(0,0,0),label='Menu_RainGlass',folder='Menu'):
        raise RuntimeError('Menu director missing')
    ue.log('[Poster] bound key art, cursor and page shade')


if __name__=='__main__':
    # Use exactly the same menu assembly as the full build. The other six maps are untouched.
    import build_game_framework as fw
    level = ctx.get_subsystem('LevelEditorSubsystem')
    gm = ctx.asset_load(ctx.BP_DEST_DIR+'/GM_MainMenu')
    if not gm or not level.load_level(MENU):
        raise RuntimeError('Build the menu framework first')
    # Refresh only the overlay and build number that sit above the new key art.
    import subprocess
    generated = ctx.PROJECT_DIR/'Saved/PosterPreview'
    generated.mkdir(parents=True,exist_ok=True)
    source = ART.parents[1]/'ue5-demo/scripts'
    subprocess.run(['python','-B','-c',
        "import sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); "
        "from menu_textures import title_screen; title_screen(Path(sys.argv[2]))",str(source),str(generated)],
        check=True,timeout=60)
    for name in ('T_Menu_TopRight','T_Menu_CrtFrame'):
        tex = ctx.run_import_task(generated/(name+'.png'),fw.HUD_MENU_TEX_DEST_DIR,name)
        for k,val in dict(srgb=True,never_stream=True,
                mip_gen_settings=ue.TextureMipGenSettings.TMGS_NO_MIPMAPS,
                compression_settings=ue.TextureCompressionSettings.TC_EDITOR_ICON,
                lod_group=ue.TextureGroup.TEXTUREGROUP_UI).items():
            tex.set_editor_property(k,val)
        ctx.asset_save_loaded(tex,only_if_is_dirty=False)
    fw.build_main_menu_level(ctx,{}, {}, {}, {}, {'gm_main_menu':gm})
    ue.log('[Poster] complete')
