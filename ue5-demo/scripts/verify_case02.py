"""UE 5.9 functional check for Archive 02. Travel by BugItGo, all state transitions by player input."""
from argparse import ArgumentParser
from collections import defaultdict
from datetime import datetime
from pathlib import Path
import math
import re
import subprocess

from case02_data import LEVEL, CHECKS, validate, FLOOR, KEYS, DOORS, METERS


def reachable(keys):
    """Flood from the stairs. A door crossing must go through the lintel on the correct key."""
    g=FLOOR['grid']
    def cell(x,z):
        return (round((x-g['originX'])/g['cellSize']),round((z-g['originZ'])/g['cellSize']))
    tiles={(s['col'],s['row']):(s['centerX'],s['centerZ']) for s in FLOOR['slabs']}
    start=cell(FLOOR['spawn']['x'],FLOOR['spawn']['z'])
    seen={start}
    stack=[start]
    while stack:
        a=stack.pop()
        for dx,dz in ((1,0),(-1,0),(0,1),(0,-1)):
            b=(a[0]+dx,a[1]+dz)
            if b in seen or b not in tiles:
                continue
            x,z=((i+j)/2 for i,j in zip(tiles[a],tiles[b]))
            def blocks(w):
                return (not w['isLintel']
                        and min(w['x1'],w['x2'])-.01 <= x <= max(w['x1'],w['x2'])+.01
                        and min(w['z1'],w['z2'])-.01 <= z <= max(w['z1'],w['z2'])+.01)
            if any(blocks(w) for w in FLOOR['walls']):
                continue
            if any(d['lockedByKeyId'] and d['lockedByKeyId'] not in keys
                   and math.hypot(d['x']-x,d['z']-z)<.01 for d in DOORS):
                continue
            seen.add(b)
            stack.append(b)
    return len(seen), [cell(k['x'],k['z']) in seen for k in KEYS], [
        cell(m['interactX'],m['interactZ']) in seen for m in METERS]

def check_routes():
    first,second=(k['id'] for k in KEYS)
    for keys,wanted in [(set(),[False,False]),({first},[False,True]),({second},[True,False]),({first,second},[True,True])]:
        count,collect,reachable_meters=reachable(keys)
        assert all(collect) and reachable_meters==wanted+[True]*3,(keys,collect,reachable_meters)
    assert count==len(FLOOR['slabs'])
    print('02 routes: both keys reachable, both locks independent, all rooms connected')

# Coordinates locate the camera. No set commands, no progress overrides.
# Test collision against a locked leaf and two open gates using actual pawn movement.
WALK = ["!Input.+key W", 38, "!Input.-key W", "!getall BP_PTPlayerPawn_C CamWorldLoc", 10]
SAVED_ENTRY = ["!getall SG_XingfuliSave_C HasSaveProgress", "Two", 238,
               "!getall SG_XingfuliSave_C HasSaveProgress"]
ROUTE = [
    "?Started Count",
    [-1585,90,160,-7,180], "?Prompt", "E", "?Notice Page",
    [1280,-923,160,0,90], "E", "?Notice Open1", *WALK,
    [1280,1570,160,0,-90], "E", "?Notice Open2",
    [-1250,-1280,160,0,0], "?Prompt", "E", 21, "?Open8", *WALK,
    [-1100,-925,160,-35,0], "?Prompt", ":key", "E", "?PowerKey",
    [320,-610,160,0,90], "E", 21, "?Open3",
    [220,25,160,-29,0], "?Prompt", ":sewing", "E", "?KitchenKey",
    [1280,-1560,160,0,90], "?Prompt", "E", 21, "?Open0", *WALK,
    [1119,-1310,160,-11,104], "?Prompt", "E", "?Notice Page SpinRate", ":spinning",
    [1280,-934,160,0,90], "E", 21, "?Open1",
    [960,-320,160,-3,90], "?Prompt", "E", ":meter", "Q", "?Notice Page Count",
    [1065,-320,160,-3,90], "?Prompt", ":switch", "E", "?BranchCut SpinRate",
    [1106,-1309,160,-15,103], "?Prompt", ":mill", "E", "?Page", ":machine", "E", "?SawMill",
    [962,-425,160,-31,180], "?Prompt", ":slip", "E", "?Page", ":front", "R", "?Page", ":back", "E", "?HasCopy",
    [960,-320,160,-3,90], ":meter_dark", "E", "Q", "?Done0 Count", "E", "?Count",
    [1607,-640,160,-3,0], "E", "Q", "?Notice Count", "E", "E", "?Done2 Count",
    [0,668,160,0,90], "E", 21, "?Open5",
    [0,1288,160,-3,90], "E", "E", "?Done4 Count",
    [-640,353,160,0,90], "E", 21, "?Open7",
    [-635,960,160,-3,0], "E", "E", "?Done3 Count",
    [1280,1570,160,0,-90], "E", 21, "?Open2",
    [959,960,160,-3,180], "E", "E", "?Done1 Count",
    [1280,955,160,-4,-90], "?Prompt", "E", "?Page", ":breaker", "E", 67, "?Isolated SpinRate", "Tab", ":board", "Tab",
    [-1585,90,160,-7,180], "?Prompt", "E", "?Page", ":end", "E", 30, "!getall PC_TapeDesk_C SelectedTape", "!getall SG_XingfuliSave_C HasSaveProgress", ":desk"
]


def commands(dest,with_save=False):
    frame = 18
    queue = defaultdict(list)
    for action in (SAVED_ENTRY if with_save else []) + ROUTE:
        if isinstance(action,int):
            frame += action
        elif isinstance(action,list):
            queue[frame].append('BugItGo '+' '.join(map(str,action))+' 0')
            frame += 7
        elif action.startswith('?'):
            queue[frame].extend('getall BP_BeanCase02_C '+x for x in action[1:].split())
        elif action.startswith(':'):
            queue[frame].append('shot -nosuffix filename='+str(dest.as_posix())+'/'+action[1:]+'.png')
            frame += 1
        elif action.startswith('!'):
            queue[frame].append(action[1:])
        else:
            queue[frame].append('Input.+key '+action)
            queue[frame+1].append('Input.-key '+action)
            frame += 4
    queue[frame+5].append('quit')
    return ','.join(f'{n}:{cmd}' for n in sorted(queue) for cmd in queue[n])


def check(log,with_save=False):
    data = defaultdict(list)
    maps = []
    for line in log.read_text('utf8',errors='replace').splitlines():
        if 'LogLoad: LoadMap: /Game/Maps/' in line:
            maps.append(line.split('/Game/Maps/')[-1].split('?')[0])
        if re.search(r'Accessed None|LogScript: Warning|LogBlueprint: Error|Fatal error|LogStreaming: Error',line):
            raise AssertionError(line[:300])
        match = re.search(r'_C_\d+\.(\w+) = (.*)$',line)
        if match:
            data[match[1]].append(match[2])
    expected = (['L_TapeDesk'] if with_save else [])+[LEVEL,'L_TapeDesk']
    assert maps == expected, (maps,dict(data))
    for field in CHECKS:
        assert data[field][-1]=='True',field
    assert data['HasSaveProgress']==(['True']*3 if with_save else ['False']),data['HasSaveProgress']
    assert data['SelectedTape']==['-1'] and data['Started']==['True']
    assert list(map(float,data['SpinRate']))==[95.,95.,0.],data['SpinRate']
    positions=[]
    for value in data['CamWorldLoc']:
        x,y,_=(float(coord.split('=')[1]) for coord in value.strip('()').split(','))
        positions.append((x,y))
    assert len(positions)==3,positions
    assert -950 < positions[0][1] < -800,positions
    assert positions[1][0] > -1120 and positions[2][1] > -1440,positions
    assert data['Page'][-1]=='10' and float(data['SpinRate'][-1])==0
    assert data['Open1']==data['Open2']==['False','True']
    assert data['Count']==['0','0','1','1','1','2','3','4','5'],data['Count']
    assert all(str(i) in data['Notice'] for i in (16,4,5,7,11,12)),data['Notice']
    assert all(str(i) in data['Page'] for i in (6,7,8,9,10)),data['Page']
    print('Case 02 complete',maps,'meter counts',data['Count'],'motor',data['SpinRate'])


def main():
    validate()
    check_routes()
    ap=ArgumentParser()
    ap.add_argument('--copy',type=Path,required=True)
    ap.add_argument('--save-fixture',type=Path,help='Copy a QA Slot01 with 1F progress into the private user directory and enter from the desk')
    ap.add_argument('--engine',type=Path,default=Path('E:/UE/UE_5.9/Engine/Binaries/Win64/UnrealEditor.exe'))
    args=ap.parse_args()
    project=args.copy.resolve(strict=True)
    if project.suffix!='.uproject' or project.parent==Path(__file__).resolve().parents[1]:
        ap.error('Pass a separate copy of the game')
    dest=project.parent/'Saved'/('BeanRoute_'+datetime.now().strftime('%y%m%d_%H%M%S'))
    dest.mkdir(exist_ok=False,parents=True)
    log=dest/'play.log'
    with_save=args.save_fixture is not None
    if with_save:
        before=args.save_fixture.read_bytes()
        slot=dest/'Saved/SaveGames/Xingfuli404_Slot01.sav'
        slot.parent.mkdir(parents=True)
        slot.write_bytes(before)
    start='L_TapeDesk' if with_save else LEVEL
    cmd=[str(args.engine),str(project),'/Game/Maps/'+start,'-game','-RenderOffscreen','-nosound',
         '-NoScreenMessages','-NoSplash','-NoSteam','-unattended','-LocalDataCachePath=E:/UE_DDC',
         '-ResX=1600','-ResY=900','-ForceRes','-Windowed','-NoLoadingScreen','-NoVSync','-NoPause',
         '-UseFixedTimeStep','-FPS=30','-csvCaptureFrames=1400','-UserDir='+dest.as_posix()+'/',
         '-abslog='+log.as_posix()]
    print(dest,flush=True)
    native=subprocess.list2cmdline(cmd)+' -csvExecCmds="'+commands(dest,with_save)+'"'
    subprocess.run(native,check=True,timeout=480,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    check(log,with_save)
    if with_save:
        assert slot.read_bytes()==before, 'Playing and returning from tape 02 modified Slot01'
        print('Existing Slot01 unchanged after handover and return to desk')


if __name__=='__main__':
    main()
