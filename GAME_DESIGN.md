# 《幸福里 404：夜间抄表守则》详细游戏设计方案 (GDD & TDD)

> **定位**：第一人称复古 3D 像素风 · 中式民俗规则怪谈恐怖游戏  
> **技术栈**：Three.js + WebGL 自定义像素抖动着色器 (GLSL) + Canvas2D 程序化像素纹理 + Web Audio API 合成音效  
> **单局时长**：初见 15~25 分钟 / 速通 5~8 分钟（含双结局与全异常档案收集）

---

## 一、 核心拍板决策（为什么这么做？）

在独立开发且零外部美术资产的前提下，要让游戏既有**中式恐怖的阴冷代入感**，又有**令人过目不忘的独特风格**，本方案做出三项核心设计决策：

1. **视角与画风：第一人称低清 3D 像素风（Retro Dithered 3D Pixel Art）**
   * 放弃平面 2D，采用类似《缄默祸运 (Mouthwashing)》《恶魔轮盘》的 **3D 空间 + `384×216` 超低分辨率渲染 + Bayer 4×4 有序像素网点抖动光影**。
   * **优势**：第一人称能把“凑近铁门看猫眼”、“拉开电表箱读数”、“被迫低头盯着水泥台阶听身后脚步声”的幽闭窒息感放大十倍；而硬朗的像素颗粒与抖动阴影能把简单的几何体转化为极具千禧年VHS质感的中式老楼美学。
2. **玩法升级：“强制近身作业 + 动作化规则博弈”**
   * 克服传统类《8号出口》“站在路口看一眼就走”的单调感。玩家每层必须走到走廊正中央**拉开铁皮电表箱核对读数**（强迫深入险境），且应对异常不只是“前进/后退”，还包含**关手电屏息、跺脚震亮声控灯、低头严禁回头、摸黑敲门核验**等具体的身体行为约束。
3. **惊吓尺度：85% 中式心理压迫 + 15% 违背禁忌的精准处决**
   * 日常探索依靠熟悉环境（绿漆墙裙、春联、老电表、声控灯）的细微异化制造“后背发凉、自我怀疑”的细思极恐；只有当玩家主动违背核心禁忌时，才触发极具视觉张力的中式回煞处决演出。

---

## 二、 世界观与暗线悬疑剧情

### 1. 表面背景
**1999 年 11 月 27 日，深夜 00:05。**  
你是城南供电所刚入职的临时抄表员**陈默**，也是老抄表员**老周**带出来的徒弟。三日前老周独自进“幸福里 4 号楼”核表后失联，只有他的木夹板在清晨回到了供电所台阶上。**何所长**塞给你夹板、铁壳手电与一张已填好你名字的销户单，命你在天亮前巡完 1F–7F，并不断通过腰间对讲机催促你签字——「照着上面写的做，别自己拿主意。」

### 2. 隐藏真相（楼是认纸的）
随着玩家在 1F–6F 收集老周留下的六页手写笔记、听完对讲机里何所长逐层漏出的口风，会拼凑出三个月前**中元节雨夜（1999 年 8 月 25 日）404 室火灾**及后续三个月的幕后阴谋：
* **起火真相（三种说法）**：
  * **203、303 兄弟俩**在巷口开豆腐坊，私自绕过电表接铜线偷电（303 是何所长的妹夫）。6 月 30 日老周查出隐患却收了两条红塔山，在台账上打了勾。铜线在墙里烧了两个月，中元节大雨夜从 2F/3F 旧表箱起火，顺竖井烧上 6F 603 室外竖井口；
  * **官方火调结论**将起火归咎于“603 室外竖井线路老化”，并写上“404 住户使用老旧电器”，把偷电与人祸一并抹平；
  * **404 独居退休青衣林素秋**当晚没穿鞋逃出，402 堆煤堵死下楼道、401/601 闭门不救、通往天台的铁门又锁着，她最终死在六楼楼梯口。从此四〇四的门牌跟着她走过每一层。
* **表、账、签字与三个失踪者**：
  * **楼是认纸的**：纸上写了谁“签过”，楼就留谁——不管字是不是本人写的。
  * 8 月 27 日去天台断电的**齐师傅**、11 月 5 日来做销户终抄的**小蒋**（夹板蓝字作者）都没能下来；11 月 23 日老周拒签销户单，却被何所长**代签**在存根上，次日进楼取证后被留在六楼。
  * 年底拆楼审计在即，代签的字楼不认、四〇四的表仍在倒转，何所长需要一个**活人**在 7F「四〇四 · 全楼总表」前亲笔签字把这笔写歪的账“结清”——你是第四个。

---

## 三、 空间结构与无缝循环关卡设计

### 1. 单层标准建筑布局（一梯四户老式单元走廊）

采用类似《P.T.》的**非欧几里得折返楼梯无缝传送机制**——玩家走上/走下楼梯拐过转角平台时，无需任何黑屏加载，背后空间瞬间无缝刷新为下一层走廊，全程一镜到底不断裂。

```mermaid
flowchart LR
    Down["下行折返楼梯\n(异常退避出口)"] --- Entry["本层入口转角\n(楼层喷漆 1F~7F + 声控灯1)"]
    Entry --- LeftZone["走廊前段\n左侧: X01户 / 右侧: X02户"]
    LeftZone --- Center["走廊中央核心区\n【集中铁皮电表箱】+【红纸公告栏】"]
    Center --- RightZone["走廊后段\n左侧: X03户 / 右侧: X04户 + 声控灯2"]
    RightZone --- Exit["上行折返楼梯口\n(正常通关出口)"]
```

### 2. 极具年代感的中式视觉锚点
* **墙面**：下半截 1.2 米高的**墨绿色油漆墙裙**（顶描一道暗红细油漆线），上半截泛黄起皮的白灰墙，墙角贴有像素风“专业疏通/开锁”牛皮癣小广告。
* **地面与顶棚**：深灰颗粒水磨石地砖；头顶裸露黑色电线管与两盏**老式圆盘白炽声控灯**（散发昏黄暖光，8 秒无大动静自动熄灭，需跺脚重亮）。
* **住户门廊**：外层墨绿色铁艺栅栏防盗门 + 内层暗红木门，门上贴春联与菱形红底“福”字，正中镶嵌黄铜猫眼，门边设铁皮牛奶箱与旧脚垫。
* **中央电表箱**：灰绿色铁皮箱（按 `E` 键可拉开箱门），内部并排安装 `01 ~ 04` 四块老式黑色胶木机械电表，可见**动态旋转的银色铝盘、红色小数滚轮与电源指示灯**。

---

## 四、 核心玩法与《夜间抄表守则》六大铁律

玩家随时可按 `[Tab]` 举起/放下手中的木夹板阅读守则。每层必须结合观察与操作做出唯一正确的应对：

### 玩家手持《供电所夜间抄表与巡楼守则》原文与程序判定逻辑

| 条目 | 守则内容（游戏内展示文本） | 玩家正确操作与 Three.js 判定逻辑 |
| :--- | :--- | :--- |
| **第一条【常规作业】** | 每到一层，须巡视四户门廊并打开走廊中央电表箱（`E`）。确认无异常且四块电表均缓慢正转后，在记录单签字（再次按 `E`），由走廊尽头**上楼**。 | `无异常层`：开箱 → 签字打勾 → 走入上行楼梯触发区 → 楼层 `+1`。若未签字直接上楼或误走下楼，楼层重置为 `1F`。 |
| **第二条【退避原则】** | 若发现门联变白、福字倒渗血迹、门口多出红绣花鞋、猫眼有人窥视、门缝开启，或电表疯转/倒转/冒火花，**严禁签字**，立即原路**转身下楼**。 | `退避型异常层`：绝对不可按第二次 `E` 签字（允许开箱查看后关箱），直接走入来时的下行楼梯触发区 → 楼层 `+1`。 |
| **第三条【红灯屏息】** | 楼道声控灯正常为昏黄色。若踏入走廊后头顶灯光突变为**暗红色**，须立即**关闭手电筒（`F`）并站在原地不动**，待红灯自然熄灭后，**跺脚（`Space`）**震亮黄灯方可正常抄表上楼。 | `红灯禁忌层`：红灯亮起 1.5 秒宽限期后，每帧检测 `flashlight.visible === false` 且移动速度 `=== 0` 且视角转动极小；坚持 5 秒红灯灭 → 按 `Space` 恢复正常层。违者直接触发处决。 |
| **第四条【非礼勿视】** | 若在走廊听见沙沙的**戏曲收音机声**，说明 404 住户正在巡廊。此时**严禁回头看身后，立刻低头盯着脚下地砖**，无需抄表，直接贴墙走上楼。 | `戏曲禁忌层`：音频触发 2 秒宽限期后，实时检测摄像机俯仰角 `pitch < -22°`（低头看地）且偏航角未朝向身后楼梯口；保持低头走入上行楼梯 → 楼层 `+1`。抬头偷看或回头即触发贴脸处决。 |
| **第五条【断电核验】** | 若整层停电且跺脚无法震亮声控灯，须用手电筒照看电表箱，找出**唯一亮着红指示灯**的户号，走到该户门前**敲门三下（`R`）**，听见门内咳嗽声后立即下楼，切勿抄表。 | `断电禁忌层`：随机指定一户（如 `02`）电表亮红灯。玩家需开箱确认户号 → 对准对应房门按 `R` 敲门 → 播放门内苍老干咳音效 → 走下行楼梯 → 楼层 `+1`。敲错门或强行上楼重置/处决。 |
| **第六条【防伪警示】** | 本所仅下发此铅印守则。若在高层墙面看见盖有**黑色方印**的红纸《补充通知》（如要求你向戏曲声鞠躬、或打开 404 房门），纯属幻觉，切勿照做，并立即下楼。 | `规则污染异常`：墙面公告栏刷出篡改规则的假通知（本身即属于异常），识破后不签字直接下楼即可楼层 `+1`；轻信假规则执行错误动作则触发死亡。 |

---

## 五、 12 种中式民俗异常完整设计表

为保证重玩价值与新鲜感，建立 **12 种独立异常事件池**，采用“不重复抽取 + 楼层权重递进”算法调度：

### A类：民俗视觉异变（触发【第二条：退避下楼】）
1. **白事挽联**：某户红春联变成惨白纸黑字挽联（“音容宛在”），门心“福”字变成“奠”字轮廓并渗出暗红像素血痕。
2. **回煞绣花鞋**：`X04` 户门垫上凭空多出一双鲜红刺绣布鞋。初看鞋尖朝门内，当玩家走到电表箱再回头时，鞋尖已悄无声息转成**正对玩家**。
3. **猫眼反窥**：凑近 `X01` 户时，原本暗淡的黄铜猫眼突然变成巨大的惨白眼白与黑瞳孔，死死跟随玩家位置转动，伴随门内指甲轻轻抓挠木板声。
4. **404 门缝鬼手**：平时焊死紧闭的 `X04` 双层门竟虚掩了一条 12 厘米的黑缝，八根青灰色的手指正从里面死死扣住铁门框边缘（若玩家作死靠近 1.2 米内会猛然砸门惊吓）。
5. **宣传画烧焦人脸**：电表箱旁原本温馨的“安全用电模范家庭”像素宣传画，上面一家三口的五官全部变成焦黑空洞，且脖子扭曲斜视着电表箱前的玩家。
6. **鬼打墙血手印**：墨绿墙裙上多出一排排焦黑的小孩手印，墙面红色喷漆楼层号从正常数字异变为扭曲的 `444F` 或 `死`。

### B类：电表箱近身异变（不开箱检查绝对发现不了！触发【第二条：退避下楼】）
7. **偷电狂转电弧**：走廊外观完全正常，但拉开电表箱瞬间，`03` 户铝盘以残影速度疯转，读数跳成 `0404.4`，迸发蓝白色像素电火花与刺耳电流声。
8. **阴间倒转渗灰**：拉开电表箱，四块表玻璃罩内布满烧焦纸灰，铝盘全部逆时针倒转，箱门内侧多出一行歪扭红笔字：*“老周已经签过名了，轮到你了”*。

### C类：规则污染与高危行为禁忌（触发【第三 ~ 六条专属机制】）
9. **黑印假通知（对应第六条）**：公告栏贴出崭新红纸黑章通知（随机生成欺骗文本，如*“今晚凡见红绣花鞋者，须正常签字上楼”*），考验玩家对原守则的记忆与定力。
10. **血色声控灯（对应第三条）**：深入走廊后头顶白炽灯“啪”地爆成暗红血光，墙上浮现模糊长影——必须立刻 `F` 关手电 + 松开键鼠屏息静止 5 秒，黑透后 `Space` 跺脚重亮黄灯。
11. **夜半旦角戏腔（对应第四条）**：走廊响起失真收音机咿咿呀呀的京剧旦角唱腔，身后楼梯传来绣花鞋碎步声——必须立刻低头盯死水磨石地面（不准抄表、不准回头），硬着头皮从前方上楼；余光里能看到地面掠过一截暗红戏服裙摆。
12. **拉闸停电敲门（对应第五条）**：整层死寂全黑，声控灯灯丝闪一下彻底熄灭——必须打手电开电表箱找唯一亮红灯的户号，亲自走到那扇漆黑防盗门前按 `R` 敲门三下，听门里老太哑声咳嗽后再退回下楼。

---

## 六、 流程节奏、心流曲线与三结局

```mermaid
flowchart TD
    Start["00:05 进入 1F\n(正常基准层 + 何所长首次对讲机呼叫)"] --> Early["2F ~ 3F 初探期\n(偷电改线真相 + 3F 断电敲门核验 + 对讲机逐层催签)"]
    Early --> Mid["4F 剧情推进层\n(402 堆煤/401 烧纸线索 + 高张力红灯/戏腔禁忌)"]
    Mid --> Late["5F ~ 6F 复合高压期\n(5F 黑章假通知 + 6F 门后咳嗽对讲 + 开启 404 室发现老周最后残页)"]
    Late --> Final["7F 终局天台层\n(05:55 雨夜屋面，查验「四〇四 · 全楼总表」)"]
    Final --> EndHidden["隐藏结局：顶替\n(在全楼总表二次确认后签字——笔迹成为下一次循环的新红字)"]
    Final --> EndNormal["普通结局：侥幸下班\n(标记总表异常但本周目未带齐六页老周笔记，天亮离楼但真相随拆迁掩埋)"]
    Final --> EndTrue["真结局：404 结案\n(标记总表异常且本周目带齐全部六页老周笔记——火调重查，老周生还并受审，总闸拉下)"]
```

### 所长对讲机与三结局机制
* **所长对讲机（CH-04）**：非阻塞字幕频道，在开场、首次签字/标记、三楼核验、上楼与总表节点呼叫；玩家可按 `1 / 2 / 3` 选择追问、顺从或顶撞，不应声亦计为沉默并触发不同口风（顶撞多于顺从时 7F 切换专属台词）；躲柜、触发禁忌或惊吓期间通话原地冻结。
* **三结局只看本周目**：异常图鉴、笔记与结局解锁跨周目保存在 `localStorage`，但真结局判定严格看**本周目**是否收齐全部 6 页老周笔记并拒绝在 7F「四〇四 · 全楼总表」上签字；在总表上经二次确认签字则立即进入隐藏结局「顶替」，并在后续周目的守则夹板第六条下方留下你自己的红字警告。

### 容错与防挫败机制
* **判断失误（非致命）**：漏看普通异常签字上楼，或正常层误退下楼 → 拐过楼梯转角时头顶声控灯剧烈爆闪，墙面喷漆冷酷变回 `1F`，夹板上的勾被红笔划掉，无缝继续挑战。
* **触犯大忌（致命惊吓）**：如戏曲层忍不住回头、红灯层开着手电乱跑、强行签字疯转电表 → 触发 **1.5 秒高冲击处决演出**（灯光骤灭再亮起时苍白戏装像素人影贴脸凝视 + 画面故障撕裂 + 机械电表归零重锤声），随后玩家在一楼楼梯口惊醒喘息，**《异常记录簿》自动解锁一条红笔保命批注**，确保玩家死得明白、越玩越懂。

---

## 七、 技术架构与代码模块规划

完全基于前端原生 WebGL / Three.js 构建，无需外部 3D 模型（`.glb`）与外部音频文件（`.mp3`），开箱即跑、极速加载。

### 1. 目录结构 (`d:\scare_game`)
```text
d:\scare_game/
├── index.html                      # 游戏画布容器与复古 CRT 像素字体样式
├── package.json                    # Vite + Three.js 轻量工程配置
├── GAME_DESIGN.md                  # 本设计文档
└── src/
    ├── main.js                     # 游戏主循环、全局状态机与流程编排
    ├── config/
    │   └── rulesAndAnomalies.js    # 6条守则文本、12种异常元数据、假通知词库、剧情碎片
    ├── rendering/
    │   └── PixelRenderer.js        # 384x216 离屏 RenderTarget + Bayer抖动/限色/故障 GLSL Shader
    ├── textures/
    │   └── ProceduralTextures.js   # Offscreen Canvas 像素画生成器（墙裙/水磨石/铁门/春联/动态电表）
    ├── world/
    │   ├── CorridorScene.js        # 模块化筒子楼走廊、折返楼梯、四户门廊与电表箱 3D 组装
    │   └── LightingSystem.js       # 声控灯状态机（黄光/熄灭/血红/停电）+ 老式手电筒模拟
    ├── player/
    │   └── PlayerController.js     # 第一人称碰撞移动、脚步晃动、射线交互、俯仰角/朝向传感器
    ├── systems/
    │   └── AnomalyManager.js       # 楼层状态机(1F-7F)、无缝折返传送、异常注入与实时违规判官
    ├── audio/
    │   └── SynthAudio.js           # Web Audio API 合成引擎（镇流器嗡鸣/混响脚步/敲门/戏曲滤波/心跳）
    └── ui/
        └── UIManager.js            # 像素风标题页、手持《守则》夹板、电表特写提示、异常图鉴与双结局演出
```

### 2. 核心技术亮点实现细节
* **Bayer 4×4 像素抖动着色器 (`PixelRenderer.js`)**：
  将 `THREE.Scene` 渲染至 `384 × 216` 的 `WebGLRenderTarget`（强制 `NearestFilter` 关闭抗锯齿），在片元着色器中引入 `4×4` Bayer 阈值矩阵叠加光照亮度，并将色彩空间压缩至每通道 `16~24` 级色阶。这样手电筒照在墨绿墙裙上时，会呈现纯正复古像素游戏的**网点颗粒明暗过渡**，彻底消除廉价塑料感。
* **实时动态像素电表贴图 (`ProceduralTextures.js`)**：
  电表箱内的 4 块电表使用独立的 `128×128` 动态 `CanvasTexture`，在 `requestAnimationFrame` 中实时绘制银色旋转铝盘刻度与跳动的红白数字滚轮，让玩家凑近观察“正常慢转 / 疯转 / 倒转”时细节拉满。
* **纯合成空间恐怖声效 (`SynthAudio.js`)**：
  * **楼道底噪**：`50Hz` 正弦波 + `100Hz` 锯齿波极低音量叠加，模拟老日光灯镇流器电流声；红灯异常时切入 `38Hz` 次声波压迫感。
  * **水泥楼道混响**：程序生成指数衰减白噪声冲激响应（Impulse Response）喂给 `ConvolverNode`，让每一次脚步声、跺脚声（`Space`）和敲门声（`R`）都自带空旷阴冷的老楼回音。
  * **诡异戏腔模拟**：采用五声音阶（宫商角徵羽）正弦/三角波滑音（Portamento）叠加高频颤音（Vibrato）与收音机带通滤波（Bandpass `600Hz~2200Hz`）+ 乙烯基沙沙底噪，纯代码即可合成令人汗毛倒立的午夜走调戏曲收音机声！

---

## 八、 操作键位一览

| 按键 | 功能 | 设计意图 |
| :--- | :--- | :--- |
| `W / A / S / D` | 前后左右移动（Step 3 起由 `PlayerController` 接管） | 沉稳的巡楼步伐（含像素级轻微脚步起伏 + 折返楼梯平滑抬升） |
| `鼠标移动` | 环顾四周 / 低头看地（PointerLock，拖拽降级兼容） | 观察猫眼、门联，或在戏曲响起时严格控制低头角度 |
| `E` | 交互（仅当中心准星对准电表箱时开闭电表箱 / 签字确认） | 第一次按 `E` 拉开箱门查表，确认安全再按 `E` 在记录板打勾 |
| `Tab` | 举起 / 放下《抄表守则》夹板 | 随时对照六大铁律与已解锁的异常红笔批注 |
| `F` | 开关手电筒（接触不良时拍亮） | 照明暗处细节；遭遇红灯异常时必须立即关灯保命 |
| `B` | 拍打手电筒，触发接触不良微闪 | 高压层手电偶发熄灭后的自救动作 |
| `Space`（空格） | 用力跺脚 | 发出声响震亮楼道声控白炽灯 |
| `R` | 礼貌敲门三下（仅当中心准星对准 01~04 户防盗门时，且识别目标户号） | 停电层核验亮红灯住户时的专属交互 |

---

## 九、 分步实施计划（下一步开发路线）

1. **[x] Step 1：工程初始化、复古像素渲染底座 + 程序化纹理与合成音效核心（已完成并验证通过）**  
   * [x] 搭建 Vite 6 + Three.js (`"type": "module"`) 工程脚手架与复古 CRT 像素 HUD 页面（`package.json`、`vite.config.js`、`index.html`）。
   * [x] 跑通 `384×216` 离屏 `WebGLRenderTarget`（`NearestFilter`）+ Bayer 4×4 有序抖动 / 20 级限色 / 故障撕裂 / 红灯浸染后处理管线（`src/rendering/PixelRenderer.js`）。
   * [x] 完成零外部资产的程序化 1999 像素纹理库（16 项贴图接口 + `128×128` 实时旋转动态电表 `DynamicMeterTexture`，`src/textures/ProceduralTextures.js`）。
   * [x] 完成纯 Web Audio API 楼道恐怖合成音效引擎（混凝土混响、`50Hz/100Hz` 镇流器底噪、`38Hz` 红灯次声、脚步/跺脚/敲门/咳嗽/电弧/处决音与京剧收音机，`src/audio/SynthAudio.js`）。
   * [x] 完成可交互 Step 1 技术展示走廊切片（`src/main.js`），并通过 `npm run build`（零报错、零警告）及 Vite Dev Server 运行时校验。
2. **[x] Step 2：完整 3D 筒子楼空间搭建与无缝循环楼梯（已完成并验证通过）**  
   * [x] 基于 `createTextureSet()` 与 `DynamicMeterTexture` 实现 `src/world/CorridorScene.js`：完整一梯四户（`X01`~`X04`，每户双层铁栅防盗门 + 暗红木门）标准走廊、双端非欧几里得折返楼梯（上行 `/` 下行 + 楼梯间外延几何，可自由进出观察）、走廊中央可开合铁皮电表箱（内置 4 块 `DynamicMeterTexture` 电表）、红纸公告栏 / 安全用电宣传画 / 楼层号喷漆，预留 `setAnomaly(id)` 一键切换第 5 章 12 种视觉异常（白挽联、红绣花鞋、猫眼、门缝鬼手、血手印、假通知、烧焦宣传画、电表 7/8 号疯狂/倒转、红裙摆等）。
   * [x] 抽离并完成 `src/world/LightingSystem.js`：双声控白炽灯状态机（`yellow` 黄光 8 秒倒计时自动熄灭 / `off` / `red` 血红禁忌脉冲 / `blackout` 整层停电灯丝垂死闪烁）、老式铁壳手电筒（`F` 开关 + `B` 拍打接触不良微闪 + 低概率偶发自激）。
   * [x] 重构 `src/main.js` 接入上述模块（WASD + 鼠标在完整走廊与两端楼梯自由观察，`E` 开合电表箱，`1~9/0/-/=` 切换 12 种异常，`F/B/Space/L` 灯光与手电测试），并通过 `npm run build`（零报错、零警告）与 Vite Dev Server 运行时校验。
3. **[x] Step 3：第一人称控制器与交互传感系统（已完成并验证通过）**  
   * [x] 实现 `src/player/PlayerController.js`：PointerLock 视角（保留拖拽降级）+ WASD 移动 + 圆形防穿墙碰撞（复用 `corridor.getPlayerBounds()` / `getObstacles()`）、折返楼梯台阶高度平滑插值（深入楼梯平滑抬升相机 Y，退回走廊恢复至 `playerHeight`）、P.T. 式非欧几里得折返楼梯无缝传送（`z > 5.25` 上行 / `z < -6.25` 下行触发线，无黑屏回本层入口端并回调 `onStairTransition('up'|'down')`）、中心准星 Raycaster 交互聚焦（电表箱 `E` / 01~04 户门 `R` / 公告栏与宣传画观察提示）、统一接管 `F/B/Space` 输入，并暴露 `getSensorState()`（`pitchDeg < -22°` → `isLookingDown`，面向走廊入口 `-Z` 扇区 → `isLookingBack`，供 Step 4 守则三屏息与守则四禁回头判官直接读取）。
4. **[x] Step 4：六大规则、12 种民俗异常、UI 夹板与双结局闭环（已完成并验证通过）**  
   * [x] 编写 `src/config/rulesAndAnomalies.js`（6 条城南供电所铅印守则、全 12 种独立异常元数据 `id: 2..13` + 正常层 `id: 1` 与分楼层权重、黑章假通知欺骗词库、老周红蓝铅笔保命批注、8 份 404 中元节火灾剧情碎片、双结局文本与 `localStorage` 持久化）。
   * [x] 实现 `src/systems/AnomalyManager.js`（`1F → 7F` 状态机、无缝折返楼梯结算、两段式电表箱交互 `开箱查表 → 签字画勾`、不重复异常抽取、守则一~六与全 12 种异常实时判官、1.5 秒回煞处决演出与一楼惊醒红笔批注解锁、普通结局《侥幸下班》与真结局《404 结案》结算）。
   * [x] 实现 `src/ui/UIManager.js` 与 `index.html`（1999 CRT 标题页、沉浸式精简 HUD、准星聚焦纸面阅读卡、`[Tab]` 黄纸木夹板《守则》与异常档案簿、`96×96` 程序化像素旦角贴脸处决特写、双结局演出与 `[F9]` 隐藏式开发者调试面板），并将 `src/main.js` 升级为完整状态机主控，清理临时脚本并通过 `npm run build`（零报错、零警告）与全链路验收。

---

## 十、 全流程开发完成与完整模块索引 (Step 1~4 Complete)

> **交付状态**：《幸福里 404：夜间抄表守则》Step 1 ~ Step 4 已 **100% 完成并验收通过**（零外部美术模型与音频文件、零构建错误/警告）。以下为全项目最终文件清单与模块 API 索引，便于后续维护、调优或扩展新异常/结局。

### 1. 最终文件清单与运行命令

| 文件路径 | 职责与状态 |
| :--- | :--- |
| `package.json` | ESM (`"type": "module"`)，依赖 `three` (`^0.170.0`)、开发依赖 `vite` (`^6.0.0`)，脚本 `dev` / `build` / `preview` |
| `vite.config.js` | `base: './'`，`es2020` 目标，已配置 `manualChunks: { three: ['three'] }` 消除大包警告 |
| `index.html` | 全屏像素画布 (`#viewport`，`image-rendering: pixelated`)、1999 CRT 标题页、沉浸式 HUD、聚焦纸面阅读卡、`[Tab]` 木夹板、异常档案簿、处决画布、双结局页与 `[F9]` 隐藏调试面板 |
| `src/rendering/PixelRenderer.js` | **Step 1 完成**：`384×216` 离屏像素化 + Bayer 4×4 抖动 + 20 级限色 + CRT + 故障/红灯着色器 |
| `src/textures/ProceduralTextures.js` | **Step 1 完成**：零外部图源 1999 中式像素纹理集 + `128×128` 实时旋转动态电表 `DynamicMeterTexture` |
| `src/audio/SynthAudio.js` | **Step 1 完成**：零外部音频 Web Audio 合成引擎 + 1.4s 混凝土楼道卷积混响 + 主安全限幅器 |
| `src/world/CorridorScene.js` | **Step 2 完成 / Step 4 补完**：完整一梯四户走廊、双端折返楼梯、可开合电表箱、动态门牌 (`101~704`)、全 12 种视觉异常 (`id: 2..13`，含 `13` 回煞绣花鞋与箱门内侧红笔字) |
| `src/world/LightingSystem.js` | **Step 2 完成**：声控白炽灯状态机（`yellow`/`off`/`red`/`blackout`）+ 老式铁壳手电筒（含拍打/偶发接触不良微闪） |
| `src/player/PlayerController.js` | **Step 3 完成 / Step 4 补完**：PointerLock/拖拽视角、防穿墙移动、折返楼梯无缝传送、准星 Raycaster、`getSensorState()`（含静止/角速度/低头/回头传感）与 `setInputEnabled` / `releasePointerLock` / `respawn` |
| `src/config/rulesAndAnomalies.js` | **Step 4 完成**：纯数据配置模块（6 条守则、12 种异常 `2..13` + 正常层 `1`、楼层权重、真假通知词库、老周批注、8 份剧情碎片、双结局与 `localStorage` 存档读写） |
| `src/systems/AnomalyManager.js` | **Step 4 完成**：`1F → 7F` 规则与异常核心状态机、实时违规判官、1.5s 处决/重置演出与双结局结算 |
| `src/ui/UIManager.js` | **Step 4 完成**：DOM 界面与程序化 `96×96` 像素戏装处决特写渲染控制器 |
| `src/main.js` | **Step 4 完成**：正式游戏主控状态机（`TITLE / ARCHIVE / PLAYING / CLIPBOARD / JUMPSCARE / ENDING`）、PointerLock 协同与 `[F9]` 调试面板 |

```bash
# 安装依赖（已安装，新环境克隆后执行）
npm install

# 启动本地开发调试服务器（默认 http://localhost:5173）
npm run dev

# 生产构建校验（已验证 0 error / 0 warning，14 modules transformed）
npm run build

# 本地预览生产构建产物
npm run preview
```

### 2. 全模块 API 速查（与源码逐一对齐）

#### A. `src/rendering/PixelRenderer.js`
```js
import { PixelRenderer } from './rendering/PixelRenderer.js';

const pixelRenderer = new PixelRenderer(webglRenderer, { width: 384, height: 216 });
```
* `render(scene, camera, dt = 0)`：先渲染 3D 场景到 `NearestFilter` 低清 `WebGLRenderTarget`（WebGL2 优先 `HalfFloatType` 保留暗部抖动精度，不支持时自动回退 `UnsignedByteType`），再执行全屏 Bayer 4×4 抖动/限色/CRT/故障后处理输出。
* `setSize(winW, winH)`：响应窗口尺寸变化（不改变内部虚拟像素分辨率）。
* `setPixelResolution(w, h)`：动态调整内部像素分辨率（默认 `384×216`）。
* `setGlitch(v)`：`v ∈ [0, 1]`，控制水平行撕裂、像素级 RGB 分离与追踪噪点（处决/高危异常时驱动）。
* `setRedTint(v)`：`v ∈ [0, 1]`，控制守则三血色红灯浸染与脉冲压迫感。
* `setColorLevels(levels)`：调整每通道色彩量化级数（默认 `20.0`）。
* `dispose()`：释放 RenderTarget、全屏几何体与 ShaderMaterial。

#### B. `src/textures/ProceduralTextures.js`
```js
import { createTextureSet, DynamicMeterTexture } from './textures/ProceduralTextures.js';
```
所有输出纹理均已预设 `magFilter = NearestFilter`、`minFilter = NearestFilter`、`generateMipmaps = false`、`colorSpace = THREE.SRGBColorSpace`：
* `createTextureSet()` 返回对象包含：
  * 可平铺 (`RepeatWrapping`, `64×64`)：`wallUpper`、`wallWithAds`、`wallLowerGreen`（顶部 `v=1` 带暗红描边线，底部 `v=0` 带地脚污渍）、`floorTerrazzo`、`ceilingPlaster`。
  * 门廊与陈设：`ironGateDoor`（`64×128`，二值透明通道，适配 `alphaTest: 0.5`，铁栅镂空与木门猫眼/福字/对联对齐）、`woodDoorNormal`、`woodDoorWhiteAnomaly`（白挽联 + 渗血“奠”）、`woodDoorPeepholeAnomaly`（猫眼惨白眼球）、`meterBoxExterior`（`64×64`）、`noticeNormal`、`noticeFakeBlackStamp`（红纸黑章假通知）、`posterNormal`、`posterBurnedAnomaly`（焦黑空洞人脸）。
  * 楼层喷漆：`floorSign(floorNumber, corrupted = false)` 返回带缓存的 `64×64` 透明喷漆纹理（正常 `1F`~`7F`；`corrupted` 可传 `true` / `'444F'` / `'死'`），自动由 `dispose()` 统一回收。
  * 清理方法：`dispose()`。
* `new DynamicMeterTexture({ unitLabel = '01', mode = 'normal', initialReading = 1042.5 })`：
  * 属性 `meter.texture`：`128×128` `THREE.CanvasTexture`（建议在材质中配合微弱 `emissiveMap: meter.texture` 使红灯/电弧在黑暗中发光）。
  * `setMode(mode)`：支持 `'normal'` | `'fast_spark'`（疯转 + `0404.4` + 青白电火花）| `'reverse_ash'`（倒转 + 焦黑纸灰）| `'blackout_red'`（断电暗面 + 高亮红 LED）| `'blackout_off'`（断电暗面 + 灭灯）。
  * `update(dt)`：推进铝盘与滚轮动画，内部节流至约 `20fps` 自动置位 `texture.needsUpdate = true`。
  * `dispose()`：释放底层 `CanvasTexture`。

#### C. `src/audio/SynthAudio.js`
```js
import { SynthAudio } from './audio/SynthAudio.js';

const audio = new SynthAudio();
```
* **生命周期（自动播放安全）**：`init()`、`async resume()`（建议在首次点击/按键时调用并启动 `startAmbience()`）、`setMuted(muted)`、`setMasterVolume(volume)`、`dispose()`。所有音频均经主 `DynamicsCompressorNode` 限幅防爆音，并按干/湿比接入约 `1.4s` 混凝土楼道 `ConvolverNode` 混响。
* **环境与灯光音**：`startAmbience()`、`stopAmbience()`、`setLightMode('yellow' | 'off' | 'red' | 'blackout')`（红灯自动切入 `38Hz` 次声压迫与不稳定电噪，熄灯/停电骤断镇流器嗡鸣）。
* **单次交互/恐怖音效**：`playFootstep()`、`playStomp()`、`playFlashlightClick()`、`playMeterBoxToggle(open = true)`、`playKnockDoor()`、`playCoughBehindDoor()`、`playElectricArc()`、`playSignCheck()`、`playJumpscare()`。
* **戏曲循环**：`startOperaRadio()`、`stopOperaRadio()`（走调五声音阶滑音 + 颤音 + `600~2200Hz` 收音机带通 + 黑胶沙沙底噪）。

#### D. `src/world/CorridorScene.js`（Step 2 新增 · 完整一梯四户走廊）
```js
import { CorridorScene, CORRIDOR_META, ANOMALY_DEFS, METER_LED_UNIT } from './world/CorridorScene.js';

const corridor = new CorridorScene({ scene, textures, floorNumber: 4 }); // textures 来自 createTextureSet()
scene.add(corridor.root); // 构造器已自动加入 scene
```
* **导出常量**：`CORRIDOR_META`（走廊宽 2.6 / 高 2.75 / `zMin -5.4 · zMax 4.4` / 墙裙高 1.2 / 楼梯外延 `stairReach 1.4` 等物理参数）；`ANOMALY_DEFS`（12 种异常元数据数组：`{ id, label, danger, light, toast }`，其中 `10`→红灯建议、`12`→停电建议）；`METER_LED_UNIT`（停电核验户号，默认 `'02'`）。
* **异常切换（对应第 5 章全部 12 种）**：`setAnomaly(id)` —— 2 白挽联(04门)/3 猫眼反窥(01门)/4 门缝鬼手(04 门下 + 虚掩)/5 烧焦宣传画/6 墙裙血手印 + `444F` 楼层/7 电表 `03` 疯转电弧/8 电表倒转渗灰(+ 开箱后红笔字条)/9 黑印假通知/10 血色声控灯/11 旦角戏腔(地面红裙摆)/12 拉闸停电。返回 `{ light?: 'red'|'blackout' }` 建议联动灯光模式；数字键 `1~9 / 0 / - / =` 由 `main.js` 直接绑定。
* **电表箱**：`toggleMeterBox()` / `isMeterBoxOpen()`（按 `E` 开合，铰链在 `update` 中缓动）；`setLightMode('yellow'|'off'|'red'|'blackout')` 联动电表 `blackout_red`/`blackout_off`（仅 `01~04`，停电层只有 `METER_LED_UNIT` 亮红）。
* **楼层与边界**：`setFloorNumber(n, { corrupted })`（接入 `textures.floorSign`，支持 `true`/`'444F'`/`'死'`）；`getPlayerBounds()`（返回走廊 + 两端楼梯间合并的碰撞矩形与楼梯通道宽度，供 PlayerController/Step 3 读取）；`getObstacles()`（楼梯口门柱/墙裙/楼梯间侧墙 AABB 列表）；`getInteractables()`（Step 3 新增，只读返回电表箱递归网格组 `{ mesh, group, center, halfW, halfH }` 与 `01~04` 户门铁栅命中代理 `Map`，供 PlayerController 中心准星 Raycaster 使用）；`anomaly`、`lightMode` getter，`noticeMesh` / `posterMesh` 网格引用。
* **逐帧驱动**：`update(dt, now, { playerX, playerZ })`（电表转盘动画 + 箱门铰链 + 门缝缓动 + 绣花鞋鞋尖追踪玩家朝向 + 红裙摆漂移 + `03` 疯转电火花灯光）。
* **生命周期**：`dispose()`（回收动态电表、几何体、材质与自产 Canvas 纹理）。

#### E. `src/world/LightingSystem.js`（Step 2 新增 · 声控灯状态机 + 手电筒）
```js
import { LightingSystem, LIGHT_MODES, SOUND_LIGHT_DURATION } from './world/LightingSystem.js';

const lighting = new LightingSystem({
  scene, camera,
  corridor,           // 读取 corridor.height 放置顶灯
  pixelRenderer,      // setRedTint 实现守则三血红浸染
  onLightModeChange: (mode) => { /* 同步 audio.setLightMode + corridor.setLightMode + HUD */ },
  onToast: (msg, isAlert, durationMs) => showToast(msg, isAlert, durationMs),
});
```
* **声控灯状态机**：`setMode('yellow' | 'off' | 'red' | 'blackout', { announce })` —— `yellow`=昏黄白炽光（`SOUND_LIGHT_DURATION=8s` 无动静自动熄灭）、`off`=熄灭待跺脚、`red`=守则三血红禁忌（像素浸染 + 动脉脉冲）、`blackout`=守则五整层停电（灯丝垂死闪烁）。`mode` getter、`isYellowOn()`、`stomp()`（跺脚重亮黄灯；停电/红灯无效并原样返回当前 mode 供调用方提示）。
* **手电筒**：`toggleFlashlight({ announce })`、`setFlashlight(on, { announce })`、`flashlightOn` getter、`tapFlicker(amount)`（`main.js` 按 `B` 拍打触发接触不良微闪；`update` 内另有低概率偶发自激模拟高层状态）。
* **逐帧驱动**：`update(dt, now, { soundActive })`（黄灯倒计时与熄灯前濒死闪烁、血红脉冲、停电回光；手电抖动相位推进与强度松弛）；`soundActive=true`（走动/跺脚）会刷新黄灯倒计时。
* **生命周期**：`dispose()`（从 camera 拆除手电、移除顶灯与半球光并回收几何/材质）。

#### F. `src/player/PlayerController.js`（Step 3 新增 · 第一人称控制器与交互传感）
```js
import { PlayerController } from './player/PlayerController.js';

const player = new PlayerController({
  camera, corridor, domElement: renderer.domElement, audio,
  entryPos: { x: 0.05, z: -4.85 },   // 折返传送后的“本层入口端”（面向走廊 +Z）
  upTriggerZ: 5.25,                    // 上行楼梯深处触发线
  downTriggerZ: -6.25,                 // 下行楼梯深处触发线
  moveSpeed: 2.15, playerHeight: 1.56, stairRise: 0.68, maxAimDistance: 2.2,
  onStairTransition: (dir) => {},      // 'up' | 'down'（P.T. 式无缝折返传送回调）
  onInteractMeterBox: () => {},        // E 对准电表箱时
  onKnockDoor: (unitLabel) => {},      // R 对准 01~04 户防盗门时
  onFlashlightToggle: () => {},        // F
  onTapFlicker: () => {},              // B 拍打手电
  onStomp: () => {},                   // Space 跺脚（含视觉下蹲回弹）
  onFirstClick: () => {},              // 首次点击画面（解锁音频）
});
player.attach();   // 接管 pointerdown/move/up + keydown/up
player.update(dt, now);  // 每帧驱动（移动/碰撞/楼梯抬升/折返传送/脚步/传感器）
player.updateAim();      // 相机最终朝向确定后执行中心准星 Raycaster
player.dispose();        // detach 事件监听
```
* **移动与碰撞**：PointerLock 鼠标视角（内建拖拽降级兜底）+ WASD/方向键移动；圆形碰撞体（半径 `CORRIDOR_META.playerRadius`）对 `corridor.getObstacles()` AABB 推挤，并在 `corridor.getPlayerBounds()` 内取整到合法区域。
* **折返楼梯**：深入楼梯（`|z| > zMin/zMax`）时相机 Y 以 `stairRise / stairSmooth` 平滑抬升，退回走廊平滑恢复 `playerHeight`；走过 `upTriggerZ` / `downTriggerZ` 触发线即无黑屏无缝传回 `entryPos` 并回调 `onStairTransition('up'|'down')`，带 `teleportCooldown` 防反复触发。
* **交互聚焦**：中心准星 `THREE.Raycaster`（`maxAimDistance=2.2`）识别 `meterBox` / `door:01`~`door:04` / `notice` / `poster`，配合 keydown 分发 `onInteractMeterBox` / `onKnockDoor(unitLabel)`；`focusedInteractable` 属性可读，HUD 提示据此显示“`[E] 拉开电表箱` / `[R] 敲门 (02户)`”等。
* **脚步/声源**：按步距（约 `0.88m`）触发 `audio.playFootstep()`（构造函数传入 `audio` 时），并以 `soundActive` 剩余时长作为声控源（走动/跺脚抑制声控灯熄灭，交由 LightingSystem 消费）。
* **传感器（Step 4 规则判官直接读取）**：`getSensorState()` 返回 `{ x, y, z, yawDeg, pitchDeg, speed, angularSpeed, isMoving, isStill, isLookingDown, isLookingBack, focusedInteractable }` —— `pitchDeg < -22°` 即 `isLookingDown = true`（守则三低头屏息 / 守则四低头走）；面向走廊入口 `-Z` 方向 ±50° 扇区即 `isLookingBack = true`（守则四禁回头）。另有 `getTransitionCount()` 返回 `{ up, down }` 传送计数（HUD “楼层跳转测试计数”用）。

#### G. `src/config/rulesAndAnomalies.js`（Step 4 · 规则、异常与剧情配置）
```js
import {
  GAME_META, RULES, ANOMALIES, ANOMALY_BY_ID, TOTAL_ANOMALIES,
  FLOOR_PLAN, NORMAL_NOTICES, FAKE_NOTICES, POSTER_TEXT,
  LAO_ZHOU_NOTES, GENERIC_DEATH_NOTE, STORY_FRAGMENTS,
  TRUE_ENDING_THRESHOLD, ENDINGS, ARCHIVE_STORAGE_KEY,
  getAnomaly, getFloorPlan, pickAnomalyForFloor,
  loadArchive, saveArchive, clearArchive,
} from './config/rulesAndAnomalies.js';
```
* **异常编号约定（共 12 种可收集异常 + 正常层）**：`id: 1` 为正常层（不计入图鉴）；`id: 2~13` 为全 12 种可收集异常（`TOTAL_ANOMALIES = 12`）：`2` 白事挽联、`3` 猫眼反窥、`4` 404 门缝鬼手、`5` 宣传画烧焦人脸、`6` 鬼打墙血手印（`<5F` 显 `444F`，`≥5F` 显 `死`）、`7` 偷电狂转电弧、`8` 阴间倒转渗灰、`9` 黑印假通知、`10` 血色声控灯、`11` 夜半旦角戏腔、`12` 拉闸停电敲门、`13` 回煞绣花鞋（04 门垫初朝门内，走近/开箱后鞋尖悄然转向玩家）。
* **楼层权重与不重复抽取**：`pickAnomalyForFloor(floor, usedIds, rng)` 严格执行 `1F` 正常教学层、`2F~3F` A/B 类初探、`4F` 高潮禁忌 + 老周字条、`5F~6F` 高压 + 黑章假通知、`7F` `06:00` 顶层总表核验。
* **存档持久化**：`loadArchive()` / `saveArchive()` / `clearArchive()` 以 `xingfuli404.archive.v1` 持久化 `unlocked`（`2..13`）、`runs`、`deaths`、`best` 与 `maxFloor`。

#### H. `src/systems/AnomalyManager.js`（Step 4 · 楼层状态机与实时违规判官）
```js
import { AnomalyManager, RECORD_STATE } from './systems/AnomalyManager.js';

const manager = new AnomalyManager({
  corridor, lighting, player, audio, pixelRenderer,
  onToast, onFloorChange, onRecordChange, onObjective,
  onJumpscareStart, onJumpscareEnd, onEnding, onArchiveUnlock, onStoryNote,
});
```
* **核心流程**：`startRun()`、`beginFloor(floor)`、`update(dt, now)`、`dispose()`。`RECORD_STATE` 包含 `UNOPENED / INSPECTED / SIGNED` 三态；已签字状态下重按 `E` 不会回退签字状态。
* **交互与结算入口**：`handleMeterBox()`（`E` 两段式：首次开箱查表，二次签字触发 `playSignCheck()` 或异常惩戒）、`handleKnock(unitLabel)`（`R` 停电层核验 + 防重复敲门保护）、`handleStomp()`（`Space` 震亮黄灯 / 守则三红灯熄灭后净化本层）、`handleFlashlightToggle()`、`handleTapFlicker()`、`handleStairTransition('up' | 'down')`。
* **守则判官细节**：守则三校验 `!lighting.flashlightOn && sensor.isStill && angularSpeed <= 0.85` 持续 `5.0s` 并实时更新倒计时；守则四在每帧与 `handleStairTransition('up')` 中双重校验 `isLookingDown && !isLookingBack`；异常 4 在距 `04` 门 `< 1.15m` 或敲门时直接触发 1.5s 处决；`7F` 签字上楼依据已解锁异常数（`< 5` 普通结局《侥幸下班》 / `≥ 5` 真结局《404 结案》）触发 `onEnding`。
* **数据查询与调试**：`getReadingFor(focus)`、`getClipboardData()`、`getArchiveData()`、`getTotalAnomalies()`、`clearArchive()` / `resetArchive()`、`getClockString()`（`00:00` → `06:00`）、`getRecordLabel()`、`getObjective()`、`hasVisualOverride()`、`isExecuting()`、`debugForceAnomaly(id)`。

#### I. `src/ui/UIManager.js` 与 `src/main.js`（Step 4 · 界面渲染与主循环状态机）
```js
import { UIManager } from './ui/UIManager.js';

const ui = new UIManager({
  onStart, onOpenArchive, onCloseArchive, onClearArchive,
  onRestart, onReturnTitle, onCloseClipboard,
});
```
* **主状态机 (`src/main.js`)**：`TITLE / ARCHIVE / PLAYING / CLIPBOARD / JUMPSCARE / ENDING` 六态清晰隔离：
  * `TITLE / ARCHIVE / ENDING`：背景走廊缓慢横摇，传入 `soundActive: true` 保持声控黄灯常亮微颤不熄灭。
  * `CLIPBOARD`（`[Tab]` 打开，`[Tab]` / `[Esc]` / 按钮关闭）：彻底冻结玩家移动、声控灯倒计时与判官计时，并释放 PointerLock 方便滚动阅读。
  * `PLAYING`：点击画面锁定视角（亦支持按住左键拖拽），`pointerlockchange` 实时同步左下角 `#pointer-hint`，`window.blur` 自动清零按键防粘键。
  * `JUMPSCARE`：`UIManager.showJumpscare(info)` 启动 `96×96` 程序化像素戏装旦角特写画布，配合 `PixelRenderer` 故障撕裂、红光闪烁与相机震颤 1.5 秒后在一楼惊醒并解锁老周红笔批注。
* **隐藏式开发者调试面板 (`[F9]`)**：默认隐藏；按 `F9` 展开实时状态读数（FPS/像素分辨率/状态/灯光/异常/结算/禁忌阶段/红灯户号/传感器/图鉴 `X / 12`），并在 `PLAYING` 下解锁热键 `1-9`（异常 1~9）、`0 / - / =`（异常 10/11/12）、`[`（异常 13 回煞绣花鞋）、`L`（切灯）、`G`（故障脉冲）、`K`（敲门测试）、`O`（京剧开关）、`N`（强制上楼结算）。

### 3. 验收摘要与后续扩展建议

1. **全链路验收通过**：`npm run build` 零报错零警告（`dist/index.html` + `index` 业务包 + `three` 独立分包），Vite Dev Server 全模块 `200 OK`，`index.html` / `UIManager.js` / `main.js` 全部 59 项 DOM ID 校验一致，6 大守则、12 种异常（`2..13`）、1.5 秒处决演出与双结局闭环均已实测通过。
2. **实机动态封面升级（1999 走廊主视觉构图）**：标题页已升级为非对称全屏实机 3D 像素走廊封面——左侧暗铁栅栏窗衬托 `#title-logo-canvas` 斑驳血渍宋体主标题与 `1999.11.27 午夜零点 · 请遵守巡楼规则` 副标，右侧敞开四表电表箱（含 `01` 红电源灯珠）与红纸告示，走廊尽头深渊静立旦角戏装老太，前景 `#title-fg-canvas` 实时绘制轻微呼吸晃动的倾斜《夜间巡楼守则》木夹板与右手老式手电筒，点击 `[开始巡楼]` 无缝切入 `1F` 正式游玩。
3. **后续扩展入口**：如需新增异常，只需在 `rulesAndAnomalies.js` 追加条目与批注、在 `CorridorScene.setAnomaly(id)` 挂载视觉表现、并在 `AnomalyManager.js` 注册专属判定即可，UI 图鉴总数与统计面板均已动态化适配。


