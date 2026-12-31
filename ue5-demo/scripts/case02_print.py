"""Print shop for the 1999 duplicate voucher, equipment plate and wall signs."""
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np
from ui_press import font, pigment
import case02_data as c

OUT = c.ROOT/'RawAssets/Case02'
INK='#272c29'
OCHRE='#f2cd81'
WHITE='#f6f0db'
BLUE='#233e63'
RED='#93352c'
GREEN='#29483d'
PAPER='#dfceaa'

def text(d,x,y,s,px,color,role='text',anchor='mm',weight=560,maxw=0):
    face=font(role,px,weight)
    if maxw and d.textlength(s,font=face)>maxw:
        raise ValueError('02 typesetting overflow: '+s)
    d.text((x,y),s,font=face,fill=color,anchor=anchor)

def save(im,name):
    import io
    buf=io.BytesIO()
    im.save(buf,'PNG')
    file=OUT/(name+'.png')
    if not file.exists() or file.read_bytes()!=buf.getvalue():
        file.write_bytes(buf.getvalue())

def grain(im,amount=5):
    a=np.asarray(im).astype(np.int16)
    noise=np.random.default_rng(1999).normal(0,amount,(*a.shape[:2],1))
    a[:,:,:3]=np.clip(a[:,:,:3]+noise,0,255)
    return Image.fromarray(a.astype('uint8'))

def plate(name,s,tone=GREEN,tint=WHITE,role='print'):
    w,h=864,192
    im=Image.new('RGBA',(w,h),tone)
    d=ImageDraw.Draw(im)
    d.rounded_rectangle((9,9,w-10,h-10),radius=15,outline=tint,width=5)
    for x in (32,w-32):
        d.ellipse((x-9,87,x+9,105),fill='#aea887',outline=INK,width=4)
    text(d,w/2,92,s,min(102,round(745/len(s))),tint,role,weight=750,maxw=785)
    save(grain(im,9),'Wall'+name)

def strip(name,s,top=False):
    im=Image.new('RGBA',(864,68))
    d=ImageDraw.Draw(im)
    w=d.textlength(s,font=font('text',25,600))
    d.rounded_rectangle((405-w/2,3,459+w/2,64),radius=4,fill=(16,17,15,222))
    d.line((405-w/2,4,405-w/2,63),fill=OCHRE,width=4)
    text(d,432,32,s,25,WHITE if top else OCHRE,'text',weight=600,maxw=800)
    save(im,name)

def page(i):
    dark=i==c.MILL
    im=Image.new('RGBA',(832,520),'#1e302e' if dark else PAPER)
    d=ImageDraw.Draw(im)
    ink,mark=(WHITE,OCHRE) if dark else (INK,RED)
    d.rectangle((13,12,818,506),outline=ink,width=2)
    d.rectangle((18,17,813,501),outline=ink,width=1)
    for y in (104,260,416):
        d.ellipse((25,y-8,41,y+8),fill=(0,0,0,0),outline=ink)
    def row(y,s,size=25,role='text',color=None):
        text(d,67,y,s,size,color or ink,role,'lm',maxw=705)
    def center(y,s,size=25,role='text',color=None):
        text(d,419,y,s,size,color or ink,role,maxw=718)
    def line(y):
        d.line((59,y,777,y),fill=ink,width=1)
    def stamp(x,y,s):
        d.rectangle((x-75,y-28,x+75,y+28),outline=RED,width=3)
        text(d,x,y-2,s,27,RED,'print',weight=750)
    if i<=5:
        k=i-1
        row(50,'幸福里  /  4 号楼      二层抄表单',21,'print')
        text(d,766,50,'1999.11.27',21,RED,'type','rm')
        line(77)
        center(119,c.NAMES[k],39,'print')
        num=c.READINGS[k]
        for j,digit in enumerate(num.replace('.','')):
            x=219+j*80
            d.rectangle((x,157,x+72,243),fill=INK if j<4 else RED)
            text(d,x+36,198,digit,63,WHITE,'type')
            d.line((x,200,x+72,200),fill='#4e4a41')
        text(d,533,235,'.',36,RED,'type')
        text(d,693,222,'kWh',21,INK,'type')
        line(272)
        prev=['0404.9','0202.9','0202.6','0200.3','0200.1'][k]
        row(311,'上期底数    '+prev+'           经办人',27,'print')
        if k==0:
            text(d,632,310,'陈 默',38,BLUE,'hand')
            row(381,'转 303 合收。六月底联留后厨。',29,'hand',BLUE)
        else:
            d.line((535,332,751,332),fill=INK,width=1)
            row(381,'经办人核对后，填入本期示数并签收。',23,'print')
        line(418)
        center(462,'E   签收          Q   退单          R   收起',24,'text',RED)
    elif i==c.JOB:
        row(56,'二层巡查簿     /     十一月二十七日夜班',30,'print')
        line(89)
        for j,n in enumerate(c.NAMES):
            row(120+39*j,'□    '+n,23,'text')
            hint=['豆腐坊后厨','东廊尽头配电间','豆腐坊外的北廊','公共澡堂北墙','书房东墙'][j]
            text(d,386,120+39*j,hint,22,BLUE,'hand','lm',maxw=364)
        row(319,'□    201 电视柜  /  配电间钥匙           □    202  /  后厨钥匙',22,'text')
        line(346)
        row(374,'□  后厨分闸     □  对磨号     □  留底联     □  配电间隔离',23,'text')
        row(418,'核五处，倒走或代签一律退单。回二楼楼梯口交班。',23,'hand',BLUE)
        center(467,'Tab    收起抄表板',21,'text',RED)
    elif i==c.MILL:
        center(78,'市 食 品 机 械 修 造 厂',32,'print')
        line(123)
        center(180,'电 动 石 磨    /    SM–36',38,'print')
        row(255,'出厂编号      8706 – 044           机号   203',31,'print')
        row(312,'额定功率      1.5 kW                  1987 年 6 月',26,'print')
        line(367)
        center(406,'设备账留后厨，核号后取底联。',25,'hand',mark)
        center(463,'E    抄下机号',22)
    elif i in (c.FRONT,c.BACK):
        row(54,'市北供电所    /    动力用电移交存根',29,'print')
        line(92)
        row(138,'一九九九年六月三十日           设备号   8706 – 044',26,'print')
        if i==c.FRONT:
            row(209,'户名    幸福里 4 号楼 203 室       豆腐坊',29,'hand',BLUE)
            row(272,'经办意见',25,'print')
            text(d,366,273,'转  三〇三',45,BLUE,'hand')
            stamp(660,280,'所留底联')
            row(362,'转入户签收                                        经办人',24,'print')
            line(398)
            center(459,'R    翻到背面          Q    放回',23,'text',RED)
        else:
            row(208,'转入户    /    签收回执',28,'print')
            row(269,'未回。',47,'hand',BLUE)
            row(339,'八月火调来问，别把这联给他们。     周',31,'hand',BLUE)
            stamp(664,235,'复写联')
            line(396)
            center(456,'E    留作原件           R    翻回           Q    放回',23,'text',RED)
    elif i==c.BREAKER:
        center(78,'二层配电间   /   处置单',35,'print')
        line(122)
        row(182,'设备号     8706 – 044                  203 豆腐坊',27,'print')
        row(250,'分闸断开，磨机照转。私接线未经过户表。',29,'hand',BLUE)
        row(320,'隔离私接支路，保留原件，报所复核。',27,'hand',BLUE)
        line(396)
        center(453,'E    隔离私接支路            Q    暂缓',24,'text',RED)
    elif i==c.END:
        center(75,'夜  班  交  接  簿',43,'print')
        line(127)
        row(177,'第二层    /    核验 5 处      退单 1 户      留存 1 联',24,'print')
        row(247,'二〇三转了三〇三，回执那栏却一直空着。',28,'hand',BLUE)
        row(302,'师傅，六月三十号，那台磨到底算在谁家？',28,'hand',BLUE)
        stamp(669,365,'陈 默')
        line(409)
        center(459,'E    交班，返回选带桌',23,'text',RED)
    save(grain(im),'Page'+str(i))

def main():
    c.validate()
    OUT.mkdir(parents=True,exist_ok=True)
    for k,s in c.PROMPTS.items(): strip('Hint'+str(k),s)
    for k,s in c.NOTICES.items(): strip('Notice'+str(k),s,True)
    for i in range(1,c.JOB+1): page(i)
    for j,d in enumerate(c.DOORS): plate('Door'+str(j),d['plaqueCode'])
    for j,d in enumerate(c.FLOOR['signs']): plate('Sign'+str(j),d['text'])
    for j,n in enumerate(c.READINGS): plate('Meter'+str(j),n+'  kWh',INK,WHITE,'type')
    for name,title in [('Main','配电间  ·  二层总闸'),('Entry','二楼  /  值班交接'),('Mill','市食品机械厂  8706 – 044'),
                       ('Cut','203  ·  分闸'),('Paper','六月底联'),('Route','← 201    ↑ 202    205 →'),
                       ('Tofu','幸福里豆制品作坊'),('Wire','封  线'),('Key0','配电间'),('Key1','后厨')]:
        plate(name,title,RED if name in ('Entry','Tofu','Wire') else '#305148')
    mark=Image.new('RGBA',(36,36))
    ImageDraw.Draw(mark).line(((4,19),(12,29),(32,3)),fill=RED,width=5)
    save(mark,'Check')
    print('Case02 printed',len(list(OUT.glob('*.png'))))

if __name__=='__main__':
    main()

