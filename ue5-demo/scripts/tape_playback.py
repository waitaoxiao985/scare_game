"""Interactive desk. The plate and all three transports use the exact same Blender camera."""
from flow_nodes import Graph

# Measured projected bounds on the 1920x1080 Act IV seated camera. Index is the original tape number.
SLOTS = ((757,1052,858,1006), (280,538,621,734), (542,788,619,730),
         (797,1030,624,737), (1054,1295,627,744), (337,624,735,862),
         (628,898,736,864), (914,1179,740,861))
FPS = 24
SHEETS = 6
NAMES = ['DeskOn','DeskOff'] + [f'Feed{n}Part{s}' for n in (0,1,2) for s in range(SHEETS)]


def import_plates(ctx, ue, dest, texs):
    for name in NAMES:
        key = 'T_TD_'+name
        src = ctx.PROJECT_DIR/'RawAssets'/'TapeDesk'/(key+'.jpg')
        path = dest+'/'+key
        old = ctx.PROJECT_DIR/'Content'/path[6:]
        if not src.is_file() and not ctx.asset_exists(path):
            raise RuntimeError('Missing Act IV plates. Run pack_tape_playback.py first: '+str(src))
        if ctx.asset_exists(path) and (not src.exists() or old.with_suffix('.uasset').stat().st_mtime >= src.stat().st_mtime):
            tex = ctx.asset_load(path)
        else:
            tex = ctx.run_import_task(src, dest, key)
            if tex is None:
                raise RuntimeError('Cannot import '+key)
            ctx.safe_set_prop(tex, 'srgb', True)
            ctx.safe_set_prop(tex, 'never_stream', True)
            ctx.safe_set_prop(tex, 'mip_gen_settings', ue.TextureMipGenSettings.TMGS_NO_MIPMAPS)
            ctx.safe_set_prop(tex, 'compression_settings', ue.TextureCompressionSettings.TC_DEFAULT)
            ctx.safe_set_prop(tex, 'lod_group', ue.TextureGroup.TEXTUREGROUP_UI)
            ctx.asset_save_loaded(tex, only_if_is_dirty=False)
        texs[key] = tex


def hover(ctx, bg, ed, bel, prev):
    g=Graph(ctx,ed,bel)
    valid,x,y=bg._add_norm_mouse_nodes(ed,bel,'TD.Mouse',ctx)
    p,_=g.test(g.assign(prev,'HoverTape',-1),valid)
    for i,(a,b,c,d) in enumerate(SLOTS):
        hit=bg._add_in_rect(ed,bel,x,y,a/1920,b/1920,c/1080,d/1080,'TD.Hit'+str(i),ctx)
        yes,p=g.test(p,hit)
        g.assign(yes,'HoverTape',i)


def draw(ctx, hed, bel, prev, read, w,h):
    g=Graph(ctx,hed,bel)
    def plate(p,name,u=0.,v=0.,sx=1.,sy=1.):
        draw=g.node('HUD.DrawTexture',Texture=g.var(name),ScreenX=0.,ScreenY=0.,
                    ScreenW=w,ScreenH=h,TextureU=u,TextureV=v,TextureUWidth=sx,TextureVHeight=sy)
        return g.chain(p,draw)

    playing,idle=g.test(prev,read('bInserting','TD.Running'))
    first,second=g.test(playing,g.calc('EqualEqual_IntInt', A=read('PendingIndex','TD.Tape'),B=0))
    second,third=g.test(second,g.calc("EqualEqual_IntInt", A=read("PendingIndex","TD.Next"), B=1))
    # Use exact source frames at 24 fps, with half-texel insets preventing adjacent-frame bleed.
    frame=g.calc('Clamp',Value=g.calc('FFloor',A=g.calc('Multiply_DoubleDouble',A=read('InsertTimer','TD.Clock'),B=float(FPS))),Min=0,Max=71)
    col=g.calc('Percent_IntInt',A=frame,B=3)
    row=g.calc('Percent_IntInt',A=g.calc('Divide_IntInt',A=frame,B=3),B=4)
    def uv(index, count, size):
        return g.calc('Add_DoubleDouble',A=g.calc('Divide_DoubleDouble',A=g.calc('Conv_IntToDouble',InInt=index),B=float(count)),B=.5/size)
    u,v=uv(col,3,3840),uv(row,4,2880)
    for num,p in enumerate((first,second,third)):
        for part in range(SHEETS):
            if part==SHEETS-1:
                active=p
            else:
                active,p=g.test(p,g.calc('Less_IntInt',A=frame,B=(part+1)*12))
            plate(active,f'Feed{num}Part{part}',u,v,1279/3840,719/2880)
    on,off=g.test(idle,read('bDeskLit','TD.Lit'))
    return [plate(on,'DeskOn'),plate(off,'DeskOff')]

