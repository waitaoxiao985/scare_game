"""UE python command, restricted to the independent 02 map, its three BPs and printed matter.
Use BEAN_RUN=integrate to also refresh the tape desk. The normal build calls assemble() directly.
"""
import os
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import unreal as ue
import build_pt_demo as ctx
import case02_data as c

def print_assets():
    out={}
    texpath='/Game/Textures/Case02'
    matpath='/Game/Materials/Case02'
    ctx.ensure_dir(texpath)
    ctx.ensure_dir(matpath)
    master=ctx.asset_load('/Game/Materials/Master/M_Enamel_Plaque_Card')
    mel=ue.MaterialEditingLibrary
    for file in sorted((c.ROOT/'RawAssets/Case02').glob('*.png')):
        key=file.stem
        name='T_02_'+key
        path=texpath+'/'+name
        saved=c.ROOT/'Content'/ (path[6:]+'.uasset')
        dirty=not saved.is_file() or file.stat().st_mtime>saved.stat().st_mtime
        tex=ctx.run_import_task(file,texpath,name) if dirty else ctx.asset_load(path)
        if not tex:
            raise RuntimeError(path)
        wall=key.startswith('Wall')
        if dirty:
            ctx.safe_set_prop(tex,'srgb',True)
            if not wall:
                ctx.safe_set_prop(tex,'lod_group',ue.TextureGroup.TEXTUREGROUP_UI)
                ctx.safe_set_prop(tex,'compression_settings',ue.TextureCompressionSettings.TC_EDITOR_ICON)
                ctx.safe_set_prop(tex,'never_stream',True)
                ctx.safe_set_prop(tex,'mip_gen_settings',ue.TextureMipGenSettings.TMGS_NO_MIPMAPS)
            ctx.asset_save_loaded(tex,only_if_is_dirty=False)
        if not wall:
            out[key]=tex
            continue
        mi='MI_02_'+key
        if dirty or not ctx.asset_exists(matpath+'/'+mi):
            obj=ctx.create_material_instance(mi,matpath,master)
            mel.set_material_instance_texture_parameter_value(obj,'PlaqueAlbedo',tex)
            mel.set_material_instance_vector_parameter_value(obj,'PlaqueTint',ue.LinearColor(.94,.94,.92,1.))
            mel.set_material_instance_scalar_parameter_value(obj,'PlaqueRoughness',.65)
            mel.update_material_instance(obj)
            ctx.asset_save_loaded(obj,only_if_is_dirty=False)
        else:
            obj=ctx.asset_load(matpath+'/'+mi)
        out[key]=obj
    if 'Page11' not in out:
        raise RuntimeError('Missing Case02 printed forms. Run case02_print.py')
    return out

def refresh_transport():
    # Replace only the selection HUD, controller and game mode on the dedicated desk map.
    import build_tape_desk as desk
    from tape_playback import NAMES
    sub=ctx.get_subsystem('LevelEditorSubsystem')
    if not sub.load_level(desk.TAPE_MAP_PATH):
        raise RuntimeError('Cannot load the tape desk')
    world=ctx.get_subsystem('UnrealEditorSubsystem').get_editor_world()
    if world.get_path_name().split('.')[0]!=desk.TAPE_MAP_PATH:
        raise RuntimeError('Expected desk world')
    textures=desk.generate_and_import_tape_desk_textures(ctx)
    for key in (*NAMES,'Sel_02','Sealed'):
        if textures.get('T_TD_'+key) is None:
            raise RuntimeError('Cannot rebuild playback: '+key)
    gi=ctx.asset_load('/Game/Blueprints/GI_XingfuliGameInstance')
    out={'lamp':ctx.asset_load('/Game/Blueprints/BP_TapeDeskLamp')}
    settings=world.get_world_settings()
    settings.set_editor_property('default_game_mode',None)
    for name in ('GM_TapeDesk','HUD_TapeDesk','PC_TapeDesk'):
        path='/Game/Blueprints/'+name
        if ctx.asset_exists(path) and not ctx.get_asset_api().delete_asset(path):
            raise RuntimeError('Cannot regenerate '+path)
    desk.build_transport(ctx,out,gi.generated_class().get_path_name(),{},textures)
    settings.set_editor_property('default_game_mode',out['gm_tapedesk'].generated_class())
    if not sub.save_current_level():
        raise RuntimeError('Cannot save 02 route on desk')
    ue.log('[Bean02] tape desk saved')


def assemble(mode='full'):
    c.validate()
    import subprocess
    subprocess.run(['python','-B',str(c.ROOT/'scripts/case02_print.py')],check=True,timeout=120)
    art=print_assets()
    ue.log('[Bean02] forms ready: '+str(len(art)))
    if mode=='print':
        return
    import case02_scene
    sub=ctx.get_subsystem('LevelEditorSubsystem')
    if ctx.asset_exists(c.MAP):
        if not sub.load_level(c.MAP):
            raise RuntimeError('Could not open 02 map')
    elif not sub.new_level(c.MAP):
        raise RuntimeError('Could not create 02 map')
    world=ctx.get_subsystem('UnrealEditorSubsystem').get_editor_world()
    if world.get_path_name().split('.')[0]!=c.MAP:
        raise RuntimeError('Refused to edit a foreign map')
    actors=ctx.get_subsystem('EditorActorSubsystem')
    old=[a for a in actors.get_all_level_actors() if a.get_actor_label().startswith('Case02_')]
    if old:
        actors.destroy_actors(old)
    world.get_world_settings().set_editor_property('default_game_mode',None)
    if mode=='scene':
        gm=ctx.asset_load('/Game/Blueprints/GM_PTDemo').generated_class()
        site=None
    else:
        import case02_play
        gm,site=case02_play.build(art)
    world.get_world_settings().set_editor_property('default_game_mode',gm)
    refs=case02_scene.populate(art)
    if site:
        ob=ctx.spawn_actor(site,(0,0,0),label='Case02_Controller')
        for field in case02_play.REFS:
            ob.set_editor_property(field,refs[field])
            if not ob.get_editor_property(field):
                raise RuntimeError(field)
    if not sub.save_current_level():
        raise RuntimeError('Unable to save 02')
    ue.log('[Bean02] map saved, references: '+str(len(refs)))

if __name__=='__main__':
    mode=os.environ.get('BEAN_RUN','full')
    if mode!='desk':
        assemble(mode)
    if mode in ('desk','integrate'):
        refresh_transport()
    ue.log('[Bean02] complete')

