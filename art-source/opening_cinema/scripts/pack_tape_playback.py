"""Pack the Blender transport frames as BC1-ready, 3x4 sprite sheets for UE."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[3]/'ue5-demo'
FRAMES = ROOT/'Saved/TapeInsert'
OUT = ROOT/'RawAssets/TapeDesk'


def encode(source, name, *extra):
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y',
                    '-i', str(FRAMES/source), *extra, '-q:v', '1', '-pix_fmt','yuvj444p',
                    *(['-start_number','0'] if '%' in name else []),str(OUT/('T_TD_'+name+'.jpg'))], check=True)


def pack(numbers=(0,1,2)):
    OUT.mkdir(exist_ok=True,parents=True)
    for n in numbers:
        for i in range(72):
            if not (FRAMES/f'film{n}_{i:02d}.png').is_file():
                raise FileNotFoundError(f'Missing tape {n}, frame {i}')
        encode(f'film{n}_%02d.png',f'Feed{n}Part%d','-vf','tile=3x4','-frames:v','6')
    for status in (['on','off'] if 0 in numbers else []):
        encode(f'desk_{status}.png','Desk'+status.title(),'-frames:v','1','-update','1')


if __name__ == '__main__':
    import sys
    pack(tuple(map(int,sys.argv[1:])) or (0,1,2))
