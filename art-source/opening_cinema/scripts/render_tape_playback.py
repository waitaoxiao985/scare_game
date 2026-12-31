"""Blender 4.5 -b --factory-startup -P render_tape_playback.py -- [proof|00|01|02|both|all].
Reuse Act IV without its character rigs. 24 fps, three seconds per playable tape.
"""
import math
import os
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render_act4_desk as desk

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT/'ue5-demo/Saved/TapeInsert'
CRT = ROOT/'art-source/opening_cinema/textures/desk/playback'
OUT.mkdir(exist_ok=True, parents=True)
opt = sys.argv[-1] if '--' in sys.argv else 'proof'
desk.GAME_TEX_DIR=ROOT/'ue5-demo/RawAssets/Textures'
desk.clear_scene()
desk.setup_render_engine(1280, 720, 24, 72, 10)
scene = bpy.context.scene
scene.eevee.volumetric_tile_size = '8'
desk.build_darkroom_architecture()
props = desk.build_desk_and_hero_props()
lamps = desk.setup_lights()
props['box_root'].location = (1.6, -0.1, -0.65)
for o, base, phase in props['dust_objs']:
    o.hide_render = False
cam = bpy.data.cameras.new("DeskLens")
cam.sensor_fit, cam.sensor_height = 'VERTICAL', 24
cam.lens = 12 / math.tan(math.radians(19))
cam.clip_start = .012
eye = bpy.data.objects.new("Seat", cam)
scene.collection.objects.link(eye)
scene.camera = eye
def lamp(on):
    for key, val in dict(lamp_spot=42, lamp_bounce=8.5, lamp_rim=4.6, hero_fill=5.6,
                         crt_light=2.8, door_spill=2.5, setdown_rim=0, ambient_fill=2.8).items():
        lamps[key].data.energy = val if on or key in ('door_spill','ambient_fill','crt_light') else 0
    for mat, power in [('enamel_outer_mat',.34),('enamel_inner_mat',3.8),('bulb_mat',15),('crt_screen_mat',.98)]:
        shader = next(n for n in props[mat].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Emission Strength'].default_value = power if on or mat=='crt_screen_mat' else 0
    props['dust_mix_node'].inputs['Fac'].default_value = .27 if on else 0

def ease(x, a, b):
    u = max(0.,min(1.,(x-a)/(b-a)))
    return u*u*(3-2*u)

def camera(f):
    travel = ease(f, 10, 30)*(1-ease(f, 44, 71))
    push = ease(f, 44, 71)
    eye.location = Vector((0,-1.04,.76)).lerp(Vector((.015,-.695,.435)),travel).lerp(Vector((.02,-.135,.297)),push)
    look = Vector((0,.10,.12)).lerp(Vector((-.03,.075,.052)),travel).lerp(Vector((.02,.211,.286)),push)
    eye.rotation_euler = (look-eye.location).to_track_quat('-Z','Y').to_euler()
    cam.lens = (12 / math.tan(math.radians(19))) * (1+.15*travel)
def render(name):
    scene.render.filepath = str(OUT/f'{name}.png')
    bpy.ops.render.render(write_still=True)

camera(0)
if opt in ('proof','both','all','00'):
    scene.render.resolution_x,scene.render.resolution_y = 1920,1080
    for lit in (False,True):
        lamp(lit)
        render('desk_on' if lit else 'desk_off')
    scene.render.resolution_x,scene.render.resolution_y = 1280,720

lamp(True)
screen = props['crt_screen_mat'].node_tree.nodes
texture = next(n for n in screen if n.type=='TEX_IMAGE')
standby = texture.image
crt_shader = next(n for n in screen if n.type=='BSDF_PRINCIPLED')
flap = bpy.data.objects['VcrSlotFlap']
# Split chassis at the slot. A moving door hides the cassette after the transport engages.
body = bpy.data.objects['VcrChassis']
body.hide_render=True
deck = bpy.data.objects['VcrDeck']
black = body.data.materials[0]
for name, xyz, size in [('Rear',(0,.064,.048),(.45,.152,.096)),('Top',(0,-.076,.082),(.45,.128,.028)),
                        ('Bottom',(0,-.076,.0205),(.45,.128,.041)),('Left',(-.183,-.076,.0545),(.084,.128,.027)),
                        ('Right',(.133,-.076,.0545),(.184,.128,.027))]:
    desk.add_box('Vcr'+name,xyz,size,black,parent=deck,bevel=.0008)

for idx in (0,1,2):
    if (idx==2 and opt=='both') or opt not in ('proof','both','all',f'{idx:02d}'):
        continue
    case = bpy.data.objects[f'TapeSlot_{idx:02d}']
    tape = bpy.data.objects[f'VhsCassette_{idx:02d}']
    p0 = case.location.copy()
    tilt = case.rotation_euler.z
    poke = tape.location.x
    tape.parent=None
    for f in ([12,28,40,56,69] if opt=='proof' else range(int(os.getenv('TAPE_FRAME_START','0')),int(os.getenv('TAPE_FRAME_END','72')))):
        # Pull the left sleeve into the clear before sliding out its cassette.
        if idx == 2:
            # Raise the centre sleeve above its neighbours before ejecting the cassette.
            case.location = p0 + Vector((0,-.012,.084))*ease(f,0,8)*(1-ease(f,22,33))
        else:
            case.location = p0 + Vector((-.026,-.235,0))*ease(f,0,9) if idx else p0
        out = ease(f, 6 if idx else 0, 19 if idx else 15)
        x = poke+.159*out
        start = case.location+Vector((math.cos(tilt)*x,math.sin(tilt)*x,.0135))
        t = ease(f, 19 if idx else 15, 36)
        feed = ease(f,36,47)
        tape.location = start.lerp(Vector((-.03,.133,.055)),t) + Vector((0,.135*feed,.075*math.sin(math.pi*t)))
        tape.rotation_euler = (.29*math.sin(t*math.pi),(-1 if idx else 1)*.12*math.sin(t*math.pi),tilt*(1-t))
        flap.location.z=.055+.029*(ease(f,31,36)-ease(f,46,50))
        tape.hide_render = f>=47
        for obj in tape.children: obj.hide_render=tape.hide_render
        # CRT playback only starts once the tape has disappeared into the slot.
        img=CRT/f'{idx}_{min(21,max(0,f-50)):02d}.png'
        if f>=50 and not img.exists() and opt!='proof':
            raise FileNotFoundError(img)
        texture.image = bpy.data.images.load(str(img),check_existing=True) if f>=50 and img.is_file() else standby
        crt_shader.inputs['Emission Strength'].default_value = .98 if f<50 else 3.5
        lamps['crt_light'].data.energy = 2.8 if f<50 else 5.3
        for o,base,ph in props['dust_objs']:
            o.location=Vector(base)+Vector((.008*math.sin(ph+f*.021),0,.005*math.cos(ph+f*.024)))
        camera(f)
        render(f'{"test" if opt=="proof" else "film"}{idx}_{f:02d}')
    case.location=p0
    tape.parent=case
    tape.location=(poke,0,.0135)
    tape.rotation_euler=(0,0,0)
    for obj in [tape,*tape.children]: obj.hide_render=False
