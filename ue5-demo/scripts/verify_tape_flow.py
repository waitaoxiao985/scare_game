"""UE 5.9 end-to-end input test. Run against a COPY of the project, with fresh isolated saves."""
import argparse
from collections import defaultdict
from datetime import datetime
from pathlib import Path
import re
import subprocess

from tape_playback import SLOTS, FPS
from transition_engine import PRELOAD, TOTAL, BATCHES


def input_sequence(tape, width, height, video):
    """UE simulation frame numbers, not real-time delays. No mutation of gameplay or save flags."""
    cmds = defaultdict(list)

    def click(frame, controller, x, y):
        cmds[frame-5].append(f'ke {controller}_C_0 SetMouseLocation {round(width*x)} {round(height*y)}')
        key(frame, 'LeftMouseButton')

    def key(frame, name):
        cmds[frame].append('Input.+key '+name)
        cmds[frame+1].append('Input.-key '+name)

    def query(frame, cls, fields):
        cmds[frame].extend(f'getall {cls}_C {var}' for var in fields.split())

    def gi(frame, fields):
        query(frame, 'GI_XingfuliGameInstance', fields)

    def pc(frame, fields):
        query(frame, 'PC_TapeDesk', fields)

    def pawn(frame, fields):
        query(frame, 'BP_PTPlayerPawn', fields)

    click(24, 'PC_MainMenu', .14, .508)
    query(22, 'PC_MainMenu', 'SelectedIndex')
    pc(38, 'SelectedTape')
    query(39, 'SG_XingfuliSave', 'HasSaveProgress')
    if tape:
        key(42,'Three')
        pc(51, 'bShowSealed bInserting')
        query(52, 'SG_XingfuliSave', 'HasSaveProgress')
    else:
        key(43,'L')
        pc(48, 'bDeskLit')
        key(52,'L')
        pc(55,'bDeskLit')
    x0,x1,y0,y1 = SLOTS[tape]
    click(66, 'PC_TapeDesk', (x0+x1)/3840, (y0+y1)/2160)
    pc(64, 'HoverTape')
    pc(74, 'bInserting PendingIndex')
    key(82, 'One' if not tape else 'Zero')
    pc(106, 'PendingIndex')
    pc(128, 'bTransportSound')
    pc(154, 'InsertTimer')
    pc(158, 'bLoadingTape CompletedLoads')
    gi(158, 'PendingTargetLevel')
    # Capture the actual progress variable on both sides of travel, including the final draw.
    for frame in list(range(156,178))+list(range(179,250,3))+[266,292,322]:
        gi(frame, 'TransitionDisplayPct')
    for frame in [179,201,230,260,296,322]:
        pawn(frame,'bEntryActive EntryBatches EntryPendingPSOs EntryLight0')
    if tape==2:
        query(293,'BP_BeanCase02','Started Count')
        query(294,'SG_XingfuliSave','HasSaveProgress')
    pawn(182,'bIs6FPrologue bFlashlightOn')
    key(188,'F')
    pawn(204,'bFlashlightOn')
    pawn(298,'bFlashlightOn bTutorialActive')
    key(305,'F')
    pawn(317,'bFlashlightOn')
    if video:
        for frame in range(9,301):
            cmds[frame].append('shot')
    else:
        for frame in [19,28,40,49,64,80,99,106,116,136,146,153,157,161,167,169,172,
                      180,205,223,*range(229,251),263,278,297,320]:
            cmds[frame].append('shot')
    cmds[331].append('quit')
    return ','.join(f'{frame}:{cmd}' for frame in sorted(cmds) for cmd in cmds[frame])


def check_log(log, tape):
    lines = log.read_text(encoding='utf-8', errors='replace').splitlines()
    maps = [s.split('/Game/Maps/')[-1].split('?')[0] for s in lines if 'LogLoad: LoadMap: /Game/Maps/' in s]
    wanted = ['L_6F_Prologue','L_1F_PTDemo','L_2F_BeanMill'][tape]
    assert maps == ['L_MainMenu','L_TapeDesk',wanted], maps
    errors = [s[:240] for s in lines if re.search('Accessed None|LogScript: Warning|LogBlueprint: Error|Fatal error|LogStreaming: Error',s)]
    assert not errors, errors[:2]
    state = defaultdict(list)
    for line in lines:
        field = re.search(r'\d\) \w+_C .*?_C_\d+\.(\w+) = (.*)$',line)
        if field:
            state[field[1]].append(field[2])
    assert state['SelectedIndex'] == ['1'], state['SelectedIndex']
    assert state['SelectedTape'] == ['-1']
    assert state['HoverTape'] == [str(tape)], state['HoverTape']
    assert state['PendingIndex'] == [str(tape)]*2, state['PendingIndex']
    assert state["HasSaveProgress"] == ["False"] * (1+tape)
    if tape==2:
        assert state['Started'] == ['True'] and state['Count']==['0']
    if tape:
        assert state['bShowSealed'] == ['True'] and state['bInserting'] == ['False','True']
    else:
        assert state['bDeskLit'] == ['False','True'] and state['bInserting'] == ['True']
    assert state['bTransportSound'] == ['True']
    assert float(state['InsertTimer'][0]) >= 50/FPS
    assert state['bLoadingTape'] == ['True']
    assert state['PendingTargetLevel'] == [wanted]
    points = list(map(float,state['TransitionDisplayPct']))
    units = [round(v*TOTAL/100) for v in points]
    assert all(abs(n*100/TOTAL-pct)<.001 for n,pct in zip(units,points)),points
    assert set(range(len(PRELOAD)+1)).issubset(units),units
    assert units[-1] == TOTAL and TOTAL not in units[:16], units
    assert set(range(len(PRELOAD)+2,TOTAL+1)).issubset(units),units
    assert state['bIs6FPrologue'] == [str(not tape)]
    assert state['bTutorialActive'] == [str(not tape)]
    assert state['bEntryActive'][0]=='True' and state['bEntryActive'][-1]=='False'
    assert int(state['EntryBatches'][-1]) == BATCHES and state['EntryPendingPSOs'][-1]=='0'
    light=state['bFlashlightOn']
    assert len(light)==4 and light[0]==light[1]==light[2]!=light[3], light
    print('maps',maps,'tasks',units,'input',light,flush=True)
    print('shots',sum('Tracing Screenshot' in l for l in lines),'PSO',state['EntryPendingPSOs'],'camera',state['EntryLight0'])


def check_video(dest):
    """Check UE screenshots independently of the Blueprint variables. Only --video uses Pillow."""
    from PIL import Image
    from statistics import mean
    from PIL import ImageStat
    images = sorted((dest/'Saved/Screenshots/WindowsEditor').glob('ScreenShot*.png'))
    assert len(images) == 292, len(images)
    # 1600x900 HUD in --video. Read the 24 horizontal segment centers in screen space.
    levels = []
    for index in range(140, len(images)):
        with Image.open(images[index]) as view:
            assert view.size == (1600, 900)
            curtain = max(view.getpixel((x,y))[0] for x in (45,120,235) for y in (112,209,391)) < 30
            if not curtain:
                if levels:
                    break
                continue
            lit = [view.getpixel((round(427+32.4*j),709))[0] > 141 for j in range(TOTAL)]
            assert lit == sorted(lit,reverse=True), (index,lit)
            levels.append(sum(lit))
    assert levels and levels[0] == 0 and levels[-1] == TOTAL, levels
    assert set(range(len(PRELOAD)+1)).issubset(levels), levels
    assert set(range(len(PRELOAD)+2,TOTAL+1)).issubset(levels), levels
    assert index+30 < len(images), index
    # Compare 60x60 blocks of the static scenery, excluding HUD, hand and camera edges.
    def scenery(frame):
        with Image.open(images[frame]) as view:
            lum = view.convert('L')
            return [ImageStat.Stat(lum.crop((x,y,x+60,y+60))).mean[0]
                    for x in range(80,1520,60) for y in range(180,720,60)]
    first = scenery(index)
    assert max(first) > 50, first
    drift = [mean(abs(a-b) for a,b in zip(first,scenery(index+k))) for k in (1,5,15,30)]
    assert max(drift) < 10, drift
    print('100% image',index-1,'first playable image',index,'luma change at +1,5,15,30',
          [round(v,2) for v in drift],flush=True)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--engine',type=Path,default=Path('E:/UE/UE_5.9/Engine/Binaries/Win64/UnrealEditor.exe'))
    ap.add_argument('--copy',type=Path,required=True,help='Path to the copied .uproject')
    ap.add_argument('--tape',type=int,choices=(0,1,2),required=True)
    ap.add_argument('--video',action='store_true',help='Save every frame, including the selection and the first playable view.')
    ap.add_argument('--label',default=datetime.now().strftime('%Y%m%d_%H%M%S'))
    args=ap.parse_args()
    project=args.copy.resolve(strict=True)
    if project.suffix!='.uproject' or project.parent==Path(__file__).resolve().parents[1]:
        ap.error('Pass an isolated copy with its own Content, Config and Saved directories.')
    if not re.fullmatch(r'[A-Za-z0-9_]+',args.label):
        ap.error('Use a fresh alphanumeric run label.')
    dest=project.parent/'Saved'/f'Flow{args.tape}_{args.label}'
    dest.mkdir(parents=True,exist_ok=False)
    log=dest/'Run.log'
    w,h=(1600,900) if args.video else (1280,720)
    seq=input_sequence(args.tape,w,h,args.video)
    command=[str(args.engine),str(project),'/Game/Maps/L_MainMenu','-game','-LocalDataCachePath=E:/UE_DDC',
             '-ini:Engine:[AssetRegistry]:EditorGameScansAR=Async','-Windowed',f'-ResX={w}',f'-ResY={h}',
             '-RenderOffscreen','-unattended','-NoSplash','-nosound','-UseFixedTimeStep','-FPS=30',
             f'-UserDir={dest.as_posix()}/','-NoLoadingScreen','-NoPause','-NoVSync','-ForceRes',
             '-NoScreenMessages','-NoSteam',f'-abslog={log.as_posix()}','-csvCaptureFrames=450']
    print('Run directory',dest, flush=True)
    native = subprocess.list2cmdline(command) + ' -csvExecCmds="' + seq + '"'
    subprocess.run(native,check=True,timeout=480,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    check_log(log,args.tape)
    if args.video:
        check_video(dest)


if __name__ == '__main__':
    main()
