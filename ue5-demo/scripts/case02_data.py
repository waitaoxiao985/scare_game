"""Archive 02. Geometry in the original floor's metres, UE positions in centimetres."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLOOR = json.loads((ROOT/'Data/story_floors.json').read_text('utf-8-sig'))['floors'][1]
LEVEL = 'L_2F_BeanMill'
MAP = '/Game/Maps/' + LEVEL
DOORS = FLOOR['doors']
KEYS = FLOOR['keys']
METERS = FLOOR['meters']
NAMES = ['203  豆腐坊','配电间  分表','北廊  公用表','205  澡堂','204  书房']
READINGS = [m['readingText'].split()[0] for m in METERS]
BAG = ['配电间','后厨']
PROMPTS = {1:'E    推门',2:'E    收起配电间钥匙',3:'E    收起后厨钥匙',
           4:'E    拉下 203 分闸',5:'E    核对磨机',6:'E    查配电总闸',7:'E    交班',
           8:'E    翻查存根',9:'E    剪断私接线'}
PROMPTS.update({10+i:'E    查表    '+name for i,name in enumerate(NAMES)})
NOTICES = {1:'何所长    “二〇三的账并到三〇三了。你照旧办。”    Tab    抄表板',
           2:'钥匙已收好     ·     配电间',3:'钥匙已收好     ·     203 后厨',
           4:'配电间钥匙在 201 电视柜旁。',5:'后厨钥匙在 202 缝纫机旁。',
           6:'203 分闸已断开。',7:'先去后厨，单独断开 203 的分闸。',
           8:'先对照磨机上的出厂号。',9:'底联已夹在抄表板下。    Tab    核对进度',
           10:'核验已登记。',11:'退单还缺证据。去查磨机和底联。',
           12:'这户的两次读数相符。再核一次。',13:'已经核过这块表了。',
           14:'先保留现场，查清 203 的接线。',15:'私接支路已隔离。原件随单移交。',
           16:'还有未核的电表。    Tab    查阅抄表板',17:'去配电间隔离私接支路。',
           18:'这张单已经有人代签，不能再签。',19:'已验讫，封条留在原处。',
           20:'去后厨取存根，核对磨机的出厂号。',21:'先退回 203 的错单。'}
# Panel numbers are shared by HUD rendering, action guard and UE automation.
MILL, FRONT, BACK, BREAKER, END, JOB = 6,7,8,9,10,11
CHECKS=['Done'+str(i) for i in range(5)]+['PowerKey','KitchenKey','BranchCut','SawMill','HasCopy','Isolated']
SOUNDS = {'Door':'Door_Creak','Lock':'Door_LockedWood','Key':'Key_Pickup','Flip':'Paper_Flip',
          'Cut':'Breaker_Throw','Pen':'Sign_Check','Call':'Walkie_Squelch','Error':'Deadbolt_Click',
          'Arc':'Meter_ArcJolt','Exit':'Stair_Ascend'}

def loc(x,z,h=0):
    return (-float(z)*100,float(x)*100,float(h)*100)

def at(item,h=None):
    return loc(item['x'],item['z'],item.get('y',0) if h is None else h)

def face(item):
    return (180-math.degrees(item['rotY'])+180)%360-180

def hinge(i):
    d=DOORS[i]
    yaw=face(d)-90
    x,y,_=at(d)
    return (x-62*math.cos(math.radians(yaw)),y-62*math.sin(math.radians(yaw)),0),yaw

def validate():
    assert FLOOR['floorNumber']==2 and len(DOORS)==10 and len(METERS)==5
    assert [x['manifest']['isAnomalous'] for x in METERS]==[True,False,False,False,False]
    assert READINGS[0]=='0404.4'
    assert [d['lockedByKeyId'] for d in DOORS[1:3]] == [KEYS[1]['id'],KEYS[0]['id']]
    assert [d['roomKey'] for d in DOORS[:3]] == ['C','D','H']
    for d in DOORS:
        assert any(w['isLintel'] and abs((w['x1']+w['x2'])/2-d['x'])<.01 and
                   abs((w['z1']+w['z2'])/2-d['z'])<.01 for w in FLOOR['walls']),d
    print('02: %d slabs, %d walls, 10 doors, 2 keys and 5 meters' % (len(FLOOR['slabs']),len(FLOOR['walls'])))

if __name__=='__main__':
    validate()

