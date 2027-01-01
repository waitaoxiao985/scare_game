'''Standalone UE cursor and motion check. Run against an isolated project with --copy.'''
from argparse import ArgumentParser
from collections import defaultdict
from datetime import datetime
from pathlib import Path
import re
import subprocess

FIRST = 20
COUNT = 360
LAST = FIRST+COUNT-1


def sequence(width, height, video):
    events = defaultdict(list)

    def pointer(frame, x, y):
        events[frame].append(f'ke PC_MainMenu_C_0 SetMouseLocation {round(width*x)} {round(height*y)}')

    def glide(begin, end, start, target):
        for frame in range(begin,end+1,2):
            p = (frame-begin)/(end-begin)
            p = p*p*(3-2*p)
            pointer(frame, *(a+(b-a)*p for a,b in zip(start,target)))

    def key(frame, name):
        events[frame].append('Input.+key '+name)
        events[frame+1].append('Input.-key '+name)

    def read(frame, cls, fields):
        events[frame].extend(f'getall {cls}_C {name}' for name in fields.split())

    aspect = width/height/(1672/941)
    start = (.14,.508)
    window = (.88+(.477-.88)/aspect,.38)
    shadow = (.88+(.953-.88)/aspect,.346)
    pointer(7,*start)
    read(40,'BP_MenuPoster','PointerX PointerY Attention Aspect')
    read(90,'PC_MainMenu','SelectedIndex')
    # The first four seconds hold the cursor perfectly still, then cross the window.
    glide(140,166,start,window)
    read(205,'BP_MenuPoster','PointerX PointerY')
    glide(223,251,window,shadow)
    read(282,'BP_MenuPoster','PointerX PointerY')
    glide(298,316,shadow,(.623,.758))
    glide(336,368,(.623,.758),start)
    pointer(385,.14,.58)
    read(392,'PC_MainMenu','SelectedIndex')
    key(396,'LeftMouseButton')
    read(412,'PC_MainMenu','MenuPage')
    read(413,'BP_MenuPoster','PageShade')
    key(420,'Escape')
    read(439,'BP_MenuPoster','PageShade')
    read(440,'PC_MainMenu','MenuPage')
    key(441,'F2')
    key(461,'F2')
    pointer(475,*start)
    key(486,'LeftMouseButton')
    read(517,'PC_TapeDesk','SelectedTape')
    captures = range(FIRST,LAST+1) if video else (20,42,43,74,75,114,175,207,282,375,413,457,473,516)
    for frame in captures:
        events[frame].append('shot')
    events[525].append('quit')
    return ','.join(f'{frame}:{cmd}' for frame in sorted(events) for cmd in events[frame])


def check_rain(samples, w, h):
    '''Subtract the stable artwork, then track the two rain speeds down the empty glass.'''
    import numpy as np
    from PIL import Image
    seq=[]
    for shot in samples[52:67]:
        with Image.open(shot) as img:
            seq.append(np.array(img.crop((int(.245*w),int(.32*h),int(.365*w),int(.79*h))).convert('L'),dtype='float32'))
    a=np.stack(seq)
    a=np.maximum(0,a-np.median(a,axis=0)-2)
    # Predict the wind drift and compare matching droplets in successive frames.
    a=a[:,:-1,:]
    border=int(.067*h)
    source=a[:-1,border:-border,20:-20]
    def score(dy):
        dx=round(-dy*.09)
        moved=a[1:,border+dy:len(a[0])-border+dy,20+dx:len(a[0,0])-20+dx]
        return float((source*moved).sum()/max(1,(source*source).sum()))
    for low,high in [(0.013,0.024),(.031,.054)]:
        shifts=range(round(low*h),round(high*h)+1,max(1,round(h/900)))
        down=max((score(x),x)for x in shifts)
        up=max((score(-x),x)for x in shifts)
        assert down[0] > max(.14,up[0]*1.5), (down,up)
        print('Rain displacement',down[1],'px/frame; score',round(down[0],2),'vs reverse',round(up[0],2))


def inspect(dest, video):
    from PIL import Image, ImageChops, ImageStat
    lines=(dest/'run.log').read_text('utf8',errors='replace').splitlines()
    data=defaultdict(list)
    maps=[]
    for line in lines:
        if re.search('Accessed None|LogScript: Warning|LogBlueprint: Error|Fatal error|LogStreaming: Error|Failed to compile Material.*MenuRain',line):
            raise AssertionError(line[:270])
        if 'LogLoad: LoadMap: /Game/Maps/' in line:
            maps.append(line.split('/Game/Maps/')[-1].split('?')[0])
        value=re.search(r'_C_\d+\.(\w+) = (.*)$',line)
        if value:
            data[value[1]].append(float(value[2]))
    assert maps==['L_MainMenu','L_TapeDesk'],maps
    assert not any('Set new viewmode: Unlit' in l for l in lines), 'F2 disabled the poster'
    assert data['MenuPage']==[1,0] and data['SelectedIndex']==[1,2],data
    assert data['SelectedTape']==[-1] and data['Attention'][0]>.94,data
    assert data['PageShade'][0]>.90 and data['PageShade'][1]<.08,data
    samples=sorted((dest/'Saved/Screenshots/WindowsEditor').glob('ScreenShot*.png'))
    assert len(samples)==(COUNT if video else 14),len(samples)
    with Image.open(samples[0]) as first:
        w,h=first.size
    aspect=w/h/(1672/941)
    assert abs(data['Aspect'][0]-w/h)<.001
    for x,target in zip(data['PointerX'],[.14,.88+(.477-.88)/aspect,.88+(.953-.88)/aspect]):
        assert abs(x-target)<.004,(x,target)

    def patch(index,coords):
        with Image.open(samples[index]) as shot:
            return shot.crop(tuple(round(v*scale) for v,scale in zip(coords,[w,h,w,h]))).convert('RGB')

    def movement(i,j):
        box=(.345,.16,.85,.82)
        return ImageStat.Stat(ImageChops.difference(patch(i,box),patch(j,box))).mean[1]

    base,hover=(54,187) if video else (3,7)
    wx,gx=data['PointerX'][1:]
    window=(wx-.046,.25,wx+.041,.47)
    mist=(gx-.078,.2,min(.995,gx+.016),.55)
    def light(i,box,ch): return ImageStat.Stat(patch(i,box)).mean[ch]
    loss=light(base,window,0)-light(hover,window,0)
    apparition=light(hover,mist,1)-light(base,mist,1)
    change=movement(base,base+1)
    print('maps',maps,'size',w,h,'frames',len(samples),'idle difference',round(change,2),
          'window red loss',round(loss,1),'mist gain',round(apparition,1),flush=True)
    assert change>.25 and loss>8 and apparition>9,(change,loss,apparition)
    if not video:
        for frame in (11,12):
            assert light(frame,(.39,.14,.92,.77),1)>11, 'Missing F2 background at '+str(frame)
    else:
        check_rain(samples,w,h)
        # Continuous movement is required even with the mouse completely still.
        checks = [movement(i,i+1) for i in range(0,119,5)]
        assert min(checks)>.22,checks
        print('Fixed cursor differences (min / max)',round(min(checks),2),round(max(checks),2))


def main():
    ap=ArgumentParser()
    ap.add_argument('--copy',type=Path,required=True)
    ap.add_argument('--engine',type=Path,default=Path('E:/UE/UE_5.9/Engine/Binaries/Win64/UnrealEditor.exe'))
    ap.add_argument('--video',action='store_true')
    ap.add_argument('--width',type=int,default=1600)
    ap.add_argument('--height',type=int,default=900)
    args=ap.parse_args()
    project=args.copy.resolve(strict=True)
    if project.suffix!='.uproject' or project.parent==Path(__file__).resolve().parents[1]:
        ap.error('Pass a standalone QA copy')
    dest=project.parent/'Saved'/('PosterQA_'+datetime.now().strftime('%y%m%d_%H%M%S'))
    dest.mkdir(parents=True)
    print(dest,flush=True)
    cmd=[str(args.engine),str(project),'/Game/Maps/L_MainMenu','-game','-RenderOffscreen',
         '-LocalDataCachePath=E:/UE_DDC','-ini:Engine:[AssetRegistry]:EditorGameScansAR=Async',
         '-Windowed',f'-ResX={args.width}',f'-ResY={args.height}','-ForceRes','-NoPause','-unattended',
         '-NoSteam','-NoSplash','-nosound','-NoScreenMessages','-NoVSync','-UseFixedTimeStep','-FPS=30',
         '-csvCaptureFrames=750','-NoLoadingScreen','-UserDir='+dest.as_posix()+'/',
         '-abslog='+(dest/'run.log').as_posix()]
    native=subprocess.list2cmdline(cmd)+' -csvExecCmds="'+sequence(args.width,args.height,args.video)+'"'
    subprocess.run(native,check=True,timeout=510,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    inspect(dest,args.video)


if __name__=='__main__':
    main()
