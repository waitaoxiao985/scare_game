# 给 Gemini 的实施 Prompt:《幸福里 404》Three.js 真实感与视效大升级

> **使用方法**:把下面「PROMPT 正文」整段作为首条消息发给 Gemini。建议在能读写本仓库、能执行命令的 Agent 环境(Gemini CLI / 带工具的 IDE 集成)中运行,因为它需要读代码、装依赖、跑构建和截图对比。
>
> 本 prompt 由 ZCode 于 2026-12-01 基于仓库 `main@761b818` 与线上核实数据撰写。所有库版本、许可证、peer 依赖范围均为当日实测,行号可能随代码漂移,以符号名为准。

---

## PROMPT 正文

# 0. 你的角色与目标

你是一名资深实时渲染工程师,精通 Three.js、GLSL、后期处理管线、光照烘焙与 Electron 桌面端 GPU 调优。

你要在**不改变任何玩法逻辑**的前提下,把《幸福里 404:夜间抄表守则》(第一人称中式民俗规则怪谈恐怖游戏,Three.js r187 + React 19 + TypeScript + Vite + Electron 35)的画面**真实感**提升一个数量级,让它从"网页小游戏"变成"像样的 PC 程序游戏"。

**美术方向不变**:这是「1999 年深夜、VHS 手持摄像机」式的模拟恐怖(analog horror)。我们要的是**光、材质、空间的可信度**——真实的光衰、真实的阴影、真实的反射、真实的空气感——而不是干净的 AAA 写实风。胶片颗粒、色散、暗角这套"1999 质感"是身份标识,必须保留,并且要做得更像真的胶片(光晕渗色 halation、镜头污渍)而不是屏幕滤镜。

**产品的未来形态是桌面程序**(Electron 客户端已经是正式发行渠道),所以可以为桌面独显开启更重的效果;但 Web/PWA 版本必须继续可构建、可运行,低配机器不能崩。

# 1. 项目现状(已核实,先读这些位置再动手)

**渲染核心**:`src/components/Corridor3DScene.tsx`(约 3000 行,单个 `useEffect` 内的命令式场景)

| 项 | 现状 | 位置(约) |
|---|---|---|
| 渲染器 | `WebGLRenderer`,MSAA `antialias`,`ACESFilmicToneMapping`(exposure 0.88,按楼层主题覆盖),`PCFShadowMap` | `Corridor3DScene.tsx:526-553` |
| IBL | 一张 **32×16** 的程序化等距柱状渐变 → PMREM,`scene.environmentIntensity = 0.24` | `:587-611`,数据在 `src/scene/corridorEnvTexture.ts` |
| 材质 | 全部 `MeshStandardMaterial`(全项目 177 处,仅 2 处 `MeshPhysicalMaterial`),只有 `map + bumpMap + roughnessMap`,**没有法线贴图、没有 AO 贴图、没有 lightMap** | `:687-760` 及 `src/scene/*.ts` |
| 贴图 | 全部是 **256×256 程序化 Canvas**(`CanvasTexture`),各向异性上限 8 | `src/scene/corridorTextures.ts` |
| 湿地面 | `onBeforeCompile` 注入 GLSL:世界空间 FBM 水渍 + `puddleCore` 积水遮罩 + 粗糙度降到 0.092 + 雨滴涟漪法线 | `src/scene/floorWetnessShader.ts:50-172` |
| 光照 | 1×HemisphereLight + 1×DirectionalLight(**不投影**)+ 4 个"池化"`PointLight`(跟随最近声控灯,**不投影**)+ 1×电弧 PointLight | `:1129-1150` |
| 手电筒 | 1×`SpotLight`(**全场景唯一投影光源**,带 cookie 贴图,768² 阴影)+ 1×不投影的宽角 spill SpotLight | `:1181-1200`,`:2316-2323` |
| 体积光 | **两个加法混合的开口锥面 Mesh**(外锥 + 内锥),Fresnel 软边,**不采样阴影** | `:1202-1222`,`src/utils/postProcessEngine.ts:171` |
| 浮尘 | 自定义 `ShaderMaterial` 的 `Points`,按手电锥照亮 | `src/utils/flashlightDustEngine.ts` |
| 后期 | three 自带 `EffectComposer`:`RenderPass → UnrealBloomPass → OutputPass → 胶片 ShaderPass`(颗粒/径向色散/暗角/镜头呼吸) | `:1227-1254`,参数映射在 `postProcessEngine.ts:45-93` |
| 雾 | 全局 `FogExp2`,密度随心跳动态变化 | `:2221-2226` |
| 几何 | 全部基础图元(145×Box、78×Cylinder、10×Lathe、5×Tube),静态楼层用 `mergeGeometries` 合批 | `src/scene/staticFloorBatcher.ts` |
| 画质档位 | `low / medium / high` 三档,默认 `medium`;软件 GL 下关闭阴影与后期 | `src/utils/gameSettings.ts:64-107` |
| 预热 | 6 阶段分帧构建 + `compileAsync` 分片预编译(**必须绑定 composer 写缓冲后再编译**,这是修过"68% 卡死"的关键) | `:1279-1424`,`src/utils/sceneWarmupEngine.ts` |
| 桌面壳 | Electron 35.1.5(Chromium 134),`app://` 协议、单实例、全屏;**没有任何 GPU 相关启动开关** | `desktop/main.cjs`,`desktop/package.json` |

**必须保持的运行时契约**:页面 `document.body.dataset.*` 暴露了大量调试/回归钩子,仓库里的脚本依赖它们:`sceneReady`、`shaderWarmed`、`postPipeline`、`graphicsQuality`、`warmupTimings`、`staticBatchDraws`、`playerX/Z/Yaw`、`floorNumber`、`ghostMode`、`battery`、`stompImpulseCount` 等。新增效果请**新增**键,不要改名或删除。

**已有的调试参数**:`?pos=x,z,yaw`(定出生点)、`?ghost=1`(强制怨灵现身)、`?skipboot=1`、`?autostart=1`。

# 2. 真实感瓶颈(按视觉影响排序,均已核实)

1. **全场景只有手电筒一盏灯投影**。声控灯、半球光、方向光全无阴影 → 被灯照亮的区域是"飘"的,门框、管道、家具脚下没有影子。
2. **零环境光遮蔽(AO)**。没有 SSAO/GTAO、没有 `aoMap`、没有烘焙 → 墙角、墙地交界、物体落地处没有"生根感",这是 CG 感的头号来源。
3. **贴图只有 256² 且只有 bumpMap**。bumpMap 是逐像素导数扰动,近看发糊;没有法线贴图、没有 AO 通道、没有高度/置换。
4. **IBL 是一张纯渐变图**。积水"粗糙度 0.092"的镜面反射里**什么都没有**——反射不出灯、门框、怨灵。
5. **体积光不吃阴影**。拐角后、门后光柱照样"穿墙",手电照到墙时光柱不会在墙上"截断"。
6. **开后期时 MSAA 实际失效**。r187 的 `EffectComposer` 默认渲染目标只有 `{ type: HalfFloatType }`,没有 `samples`(`node_modules/three/examples/jsm/postprocessing/EffectComposer.js:69`)。结果:**中/高画质反而没有抗锯齿,低画质直出才有 MSAA**。管道、栏杆、发丝边缘全是锯齿。
7. **没有间接光**。灯照到墙,墙不会反光到天花板和地面;手电照到的东西不会"带亮"周围。
8. **没有自动曝光**。关手电后瞳孔不放大、开手电不收缩,缺少"人眼在黑暗里"的感觉——这对恐怖游戏是巨大的氛围损失。
9. **没有调色**。只有 ACES,没有 LUT、没有分离色调(高光钨丝暖、阴影青绿)。
10. **没有景深、没有镜头污渍、没有胶片渗色**。所有东西都同样清晰、同样干净。
11. **几何全是图元、材质全是 Standard**。玻璃罩不是玻璃(无折射),搪瓷灯罩没有清漆层,怨灵的寿衣没有织物光泽。
12. **桌面端没有利用 GPU**:没有独显强制、没有桌面专属画质档。

# 3. 技术选型(2026-12-01 实测数据,许可证均可商用)

**保持 three 在 r187,本任务不要升级 three**——下面所有库的 peer 范围都是按 r187 验证的。

| 库 | 版本 | peer 依赖 | 许可证 | 状态 | 用途 |
|---|---|---|---|---|---|
| `pmndrs/postprocessing` | 6.39.6 | `three >=0.168 <0.188` ✓ | Zlib | ★3009,2 周前更新 | **统一后期管线**:合并 EffectPass(比 UnrealBloom 快)、`multisampling` MSAA、`SMAAEffect`、`BloomEffect`、`ToneMappingEffect`、`LUT3DEffect`、`HueSaturation`/`BrightnessContrast`、`DepthOfFieldEffect`、`ChromaticAberration`、`Noise`、`Vignette`、`TextureEffect`(镜头污渍)、`GodRaysEffect`、`SSAOEffect`,以及 `AdaptiveLuminancePass`(自动曝光) |
| `n8ao` | 2.1.0 | `three >=0.137`,`postprocessing >=6.30` ✓ | ISC(GitHub 标 CC0) | ★528,持续更新 | **环境光遮蔽**。`N8AOPass` 可替换 three 自带 composer 的 RenderPass;`N8AOPostPass` 配合 pmndrs。支持 `halfRes`、质量预设 `setQualityMode`、神经降噪 |
| `three-good-godrays` | 0.12.2 | `three <0.188`,`postprocessing ^6.33.4` ✓ | zlib 式(明示可商用) | ★239,持续更新 | **吃阴影的体积光**:沿视线步进并采样光源阴影贴图 |
| `three-mesh-bvh` | 0.10.0 | `three >=0.159` ✓ | MIT | ★3602 | BVH 加速射线:**离线烘焙 AO/阴影用**,也可加速怨灵 AI 的射线检测 |
| `three-gpu-pathtracer` | 0.0.28 | `three >=0.187`,`xatlas-web` | MIT | ★2086 | ⚠️ **已重写为 WebGPU compute**(`WebGPUPathTracer`),API 中**没有现成的 lightmap 烘焙接口**。本任务**不依赖它**;仅在 P3 评估 |
| `CloudAI-X/threejs-skills` | — | — | MIT | ★4609 | 13 个 three.js agent skill(postprocessing / lighting / textures / asset-pipeline / performance 等),**先读一遍再开工**,尤其 `threejs-lighting`、`threejs-postprocessing`、`threejs-textures`、`threejs-asset-pipeline` |

**不要用**:`0beqz/realism-effects`(2024-02 起停更)、`0beqz/screen-space-reflections`(已归档)、`@react-three/lightmap`(npm 包停在 2022 年,且绑死 R3F)。

**r187 已内置、项目还没用的能力**(都在 `node_modules/three/examples/jsm/`,零新依赖):
- `objects/Reflector.js` — 平面反射,自带 `multisample`(默认 4)与 HalfFloat RT → **平坦地面积水的最佳方案**
- `objects/Lensflare.js`、`objects/Sky.js`、`lights/SunLight.js`(新,自带 2 级级联阴影,适合 7F 天台月光)
- `lighting/LightProbeGrid.js` + `LightProbeGridWebGL.js`(官方光探针网格,运行时间接光,支持 WebGL)、`lights/LightProbeGenerator.js`
- `postprocessing/GTAOPass.js`(零依赖 AO 备选)、`SSRPass`、`TAARenderPass`、`SMAAPass`、`LUTPass`
- `geometries/DecalGeometry.js`、`loaders/HDRLoader.js`(**`RGBELoader` 自 r180 已废弃**)/`EXRLoader`/`KTX2Loader`(transcoder 在 `examples/jsm/libs/basis/`)、`loaders/LUTCubeLoader.js`
- `MeshPhysicalMaterial` 的 `clearcoat`、`sheen`、`transmission`、`thickness`、`attenuationColor`、`iridescence`、`dispersion`、`anisotropy`、`ior`
- `WebGLRenderer({ reversedDepthBuffer: true })`
- `aoMap.channel` 可设为 0 复用主 UV(不必再加 `uv1` 属性);`PCFShadowMap` 路径下 `shadow.radius` 生效(源码中有 `shadowRadius` uniform)

**r187 WebGPU 路线的事实**(决定 P3 的成本):`three/webgpu` + `three/tsl` 自带一整套后期节点:`GTAONode`、`SSRNode`、`SSGINode`、`TAAUNode`、`TRAANode`、`MotionBlur`、`DepthOfFieldNode`、`BloomNode`、`GodraysNode`、`LensflareNode`、`lensDirt`、`FilmNode`、`Lut3DNode`、`FSR1Node`。**但是** `onBeforeCompile` 只在 `WebGLRenderer` 中实现,WebGPU 节点管线不支持。本项目有 **6 个文件、15 段自定义 GLSL**(`floorWetnessShader.ts`、`floorDressing.ts`、`rooftopSky.ts`、`corridorModels.ts`、`flashlightDustEngine.ts`、`postProcessEngine.ts`)——走 WebGPU 意味着**全部用 TSL 重写**。

# 4. 硬性约束(红线)

1. **只动渲染,不动玩法**。不得修改 `src/utils/*Engine.ts`(rule/ghost/battery/heartbeat/hallucination/footstep/tutorial…)、`buildingLayouts.ts`、`floorLayout.ts` 的逻辑,不得改 `App.tsx` 的状态机。需要新参数时通过 `gameSettings.ts` 和 `Corridor3DScene` 的 props 传入。
2. **保持预热流程与进度条契约**。`sceneWarmupEngine.ts` 的阶段百分比必须单调递增;`compileAsync` 分片预编译策略必须保留(包括"先绑定 composer 写缓冲再编译"的修复)。换 composer 后**必须重新验证**这条修复仍有效——见第 6 节。
3. **软件 GL / 低配降级必须继续工作**。`detectSoftwareWebGL()` 为真时:直出渲染、无阴影、无后期、无 AO、无体积光、无平面反射。
4. **Web/PWA 构建必须通过**(`npm run build`),桌面打包必须通过(`npm run dist:win`)。重依赖通过动态 `import()` 懒加载,不要让首屏 JS 体积失控(记录前后体积)。
5. **不升级 three**,不引入上表之外的重型依赖;如确有需要,先停下来问。
6. **素材只用 CC0**(Poly Haven、ambientCG 等),并把用到的素材 ID、来源 URL、许可证记录到 `public/assets/CREDITS.md`。pmndrs 仓库 demo 里的 LUT 文件**不要直接拿来用**(它们有独立许可证),调色 LUT 请用代码生成 `.cube`。
7. **保留 1999 模拟恐怖身份**:胶片颗粒、色散、暗角、镜头呼吸这套逻辑和 `computeHorrorPostParams` 的"心跳驱动"映射必须保留并可调。
8. **性能底线**:每个阶段结束时记录 1080p 下三档画质的帧时间与 `warmupTimings`,相对基线:中画质帧时间增幅 ≤ 35%,预热时间增幅 ≤ 15%。超出就降级该效果或调整档位归属。
9. 所有新增纯逻辑(参数映射、UV 打包、LUT 生成、烘焙调度等)写成可单测的纯函数并配 `node:test` 测试,与现有 `*.test.ts` 风格一致。

# 5. 分阶段实施

每个阶段结束**先汇报、等用户确认**再进入下一阶段。每阶段第一步都是**采集基线**(见第 6 节)。

## P0 · 修复缺陷与零成本提升(先做,半天内可见效)

**P0-1 恢复抗锯齿**。给 composer 的渲染目标开 MSAA:`new EffectComposer(renderer, new THREE.WebGLRenderTarget(w * dpr, h * dpr, { type: THREE.HalfFloatType, samples: 4 }))`,确认 `setPixelRatio/setSize` 后 `samples` 不丢。软件 GL 与 `low` 档维持直出 + 原生 MSAA。
验收:中画质下管道、栏杆、发丝边缘无明显锯齿;`warmupTimings` 不劣化。

**P0-2 阴影质量**。`flashlight.shadow.radius` 设 2–4 柔化半影;`high` 档阴影贴图提到 1536–2048;检查 `bias/normalBias` 无 acne 与 peter-panning。
可选:`WebGLRenderer({ reversedDepthBuffer: true })` 改善近 0.08/远 72 的深度精度(利于后续 AO/反射的深度重建)。先验证与所有自定义 ShaderMaterial 兼容再保留。

**P0-3 Electron GPU 开关**。在 `desktop/main.cjs` 的 `app.whenReady()` 之前加 `app.commandLine.appendSwitch('force_high_performance_gpu')`(Electron 官方文档列出的开关,双显卡笔记本强制独显)。保留 `backgroundThrottling: false`。

**P0-4 新增桌面专属档位**。在 `gameSettings.ts` 增加 `ultra`(界面文案建议"影院(仅桌面独显)"),扩展 `GraphicsQuality` 联合类型与 `GRAPHICS_QUALITY_PRESETS`,`sanitizeGameSettings` 必须能识别并持久化;仅当 `isElectronDesktop()` 且非软件 GL 时在设置面板中显示该档。同步更新 `SettingsModal.tsx` 文案与 `gameSettings.test.ts`。

## P1 · 最大视觉收益(WebGL2 即可,核心阶段)

**P1-1 统一后期管线迁移到 `pmndrs/postprocessing`**。
新管线(硬件 GL):`RenderPass` → `N8AOPostPass` → `GodraysPass` → `EffectPass`(Bloom + ToneMapping + LUT3D + HueSat + DOF + ChromaticAberration + Noise + Vignette) → `SMAAEffect`。
- composer 用 `{ frameBufferType: HalfFloatType, multisampling: 4 }` 创建(pmndrs 的 `multisampling` **默认为 0**,必须显式指定)。
- 把现有 `ANALOG_HORROR_FILM_SHADER` 移植为自定义 `Effect`(颗粒、径向色散、暗角、镜头呼吸逐项对应,数值不变),`computeHorrorPostParams` 的输出继续驱动它们。
- 色调映射交给 `ToneMappingEffect`(ACESFilmic),此时 `renderer.toneMapping` 在 composer 路径应设为 `NoToneMapping` 以避免双重映射;直出路径保持现状。按主题的 `renderer.toneMappingExposure` 需要映射到 ToneMappingEffect 的曝光——请查阅已安装版本的源码确认曝光参数的传递方式。
- **重建预热预编译**:pmndrs 的材质与缓冲布局与 three 自带 composer 不同。把 `precompileSceneShaders` 改为对 pmndrs 各 Pass/Effect 的材质逐个编译,并保证编译的是"渲染到 HDR 缓冲"的变体。
- 新增 `n8ao` 与 `three-good-godrays` 依赖,确认 `npm ls three` 只有一个 three 实例。
验收:`scripts/verify-intro-prewarm.mjs` 通过;首帧无秒级卡顿;`dataset.postPipeline` 仍为 `composer`;低/软件 GL 路径不受影响。

**P1-2 环境光遮蔽(N8AO)**。
`aoRadius` 0.25–0.6 m(走廊尺度 35 m、层高 3.2 m,半径取"一两量级小于场景尺度"),`intensity` 2–4,`distanceFalloff` 1。`medium` 用 `halfRes` + 低质量模式,`high/ultra` 用全分辨率 + 降噪。关闭 AO 的 `gammaCorrection`(交给后续色调映射)。
验收:墙地交界、门框内角、家具脚下出现柔和接触阴影;移动相机时无明显闪烁或拖影;项目里现有的"假接触阴影"贴图(`contactShadowMap`)若与 AO 叠加发黑,按需减淡。

**P1-3 吃阴影的手电体积光(three-good-godrays)**。
用 `GodraysPass` 替换两个加法锥面 Mesh,光源就是现有投影 `SpotLight`。参数从 `density ≈ 1/128`、`blur: true` 起调,颜色跟随手电色温(现有 `_flashNormalColor → _flashDyingColor` 的插值)。
注意三点:
- r187 已移除 `PCFSoftShadowMap`。在 `PCFShadowMap` 下 three 启用硬件阴影比较,该库会每帧拷贝一份阴影深度(有少量开销)。先接受这个开销并测量;若明显,再 A/B 测试 `VSMShadowMap`(无需拷贝,但可能有漏光)。
- 手电关闭时项目会把 `flashlight.castShadow` 置 false(`:2316-2323`),此时必须跳过 GodraysPass。
- 现有锥面 shader 里的"天花板/地面掠射软淡出"与"喷口增亮"是针对假锥体的补丁,新方案不需要;但 `uCeilingY` 的思路可保留用于限制步进距离。
验收:光柱在拐角、门框、家具边缘处被真实遮挡;手电照墙时光柱在墙面终止;锥体内能看到浮尘流动;帧时间增幅在中画质预算内(否则 `medium` 档保留单层锥面假体积光作降级)。

**P1-4 积水的真实反射(平面反射)**。
楼层地面是 y≈0 的平面,用 `Reflector` 以约 0.5× 分辨率渲染镜像场景(排除浮尘、体积光、贴花等 layer),把反射 RT 与投影矩阵注入 `floorWetnessShader` 的 `onBeforeCompile`:按 `puddleCore` 混合,用涟漪法线做 UV 扰动,乘以 Fresnel。天台混凝土同理(`floorPlaneMask` 已限制只在水平面)。反射 RT 是线性 HDR,在色调映射前叠加即可。
`Reflector` 依赖 `onBeforeRender` 触发镜像渲染,隐藏网格会使其失效——请用它自带的 `shader` 选项输出全透明,并把网格放在地面之下 1 mm。开销约等于再渲染一遍场景(半分辨率),`high/ultra` 启用,`medium` 维持纯 IBL。
验收:积水里能看到灯、门框、怨灵的倒影;倒影随涟漪扭曲;半分辨率下无明显闪烁。

**P1-5 IBL 升级为真实环境探针**。
用 `PMREMGenerator.fromScene()` 对**当前楼层真实场景**生成环境图,替换 32×16 渐变。为避免回退到 README 里记录过的"RoomEnvironment 2–4 秒卡顿":cubemap 取 64–128px、在楼层切换幕布后异步生成、生成完成前继续使用渐变图。`environmentIntensity` 重新标定(有了真实内容后可适当提高)。天台楼层用 Poly Haven 的夜景 HDRI(`abandoned_parking`、`abandoned_hall_01` 等候选,经 `HDRLoader` 加载,1k 即可)。
备选(零启动开销方案):离线为 7 层各烘一张小探针图,随包发布。若时间允许两者都做,离线优先。
验收:搪瓷灯罩、电表玻璃、积水的镜面高光里出现与场景一致的结构;换层后 2 秒内完成切换;`warmupTimings.rendererAndIBL` 增幅在预算内。

**P1-6 手电反弹光**。每帧从手电筒位置沿光轴做一次射线检测(可用现有墙体碰撞数据或 `three-mesh-bvh`),在命中点放一个不投影的 `PointLight`,强度随距离衰减、颜色乘以命中材质的反照率估计。这是手电游戏"真实感"性价比最高的一招:光照到墙,墙会把光弹回来到处都是。

**P1-7 自动曝光(瞳孔适应)**。`AdaptiveLuminancePass` + `ToneMappingEffect`:手电关闭后 2–4 秒内画面逐渐提亮,开启后 1 秒内收缩。把各楼层主题的 `exposure` 改为"适应后的曝光偏置"。`high/ultra` 启用;尊重 `prefers-reduced-motion`(缩短适应时间)。与现有"关手电钨丝余晖"逻辑(`computeFlashlightTransition`)协调,避免出现"黑帧后突然变亮"——仓库里专门修过这个问题(`verify-flashlight-off.mjs`),必须回归。

**P1-8 调色与胶片身份强化**。
- 用代码生成一张 1999 钨丝灯 LUT(`.cube`,32³):高光偏暖黄、阴影偏青绿、轻微压低饱和与黑位抬升,接 `LUT3DEffect`。
- 胶片渗色(halation):对高亮区(阈值后)做一次横向模糊并以红色调低强度叠加到暗部邻域——这是 90 年代胶片在灯泡周围的标志特征,在自定义胶片 Effect 里实现。
- 镜头污渍:程序化生成一张污渍/指纹纹理,用 `TextureEffect` 以 screen 方式叠加,强度随 Bloom 与自动曝光调制(黑暗中不可见,灯直射时出现)。
- 可选:走廊灯加克制的 `Lensflare`(不要游戏化)。
验收:截图并排对比,观感从"屏幕滤镜"变为"胶片拍摄";静止时画面不抖;`computeHorrorPostParams` 的全部单测继续通过。

## P2 · 内容级真实感(素材与烘焙,需要先出样板再铺开)

**P2-1 PBR 贴图升级**。用 CC0 的 1K–2K 全套贴图(反照率 + 法线 + 粗糙度 + AO,可选置换)替换 256² 程序化贴图。Poly Haven API(`https://api.polyhaven.com/assets?t=textures`、`/files/<id>`)已确认可用的候选:`painted_plaster_wall`、`peeling_painted_wall`、`plastered_wall`、`damaged_plaster`(墙面/墨绿墙裙)、`concrete_floor_worn_01`、`dirty_tiles`、`marble_mosaic_tiles`(水磨石地面,另请在 ambientCG 查找 terrazzo)、`old_wood_floor`、`stair_planks`(室内木地板)、`rusty_metal`、`green_metal_rust`(配电箱/管道)。
- 用 `gltf-transform` 或 KTX-Software 打包为 KTX2:法线/AO 用 UASTC,反照率用 ETC1S;`KTX2Loader.setTranscoderPath` 指向复制到 `public/` 的 `three/examples/jsm/libs/basis/`。各向异性提到 16。
- **程序化 Canvas 贴图只保留给带文字的内容**(门牌、导向牌、安全出口灯箱、春联、公告栏)——这些本来就是对的。
- 检查 `staticFloorBatcher` 生成的 UV:盒子各面 UV 比例要一致,否则贴图会拉伸;墙面水平方向重复、垂直方向不重复的现有设定要保持。
- 把 `bumpMap` 换成真正的 `normalMap` + `normalScale`。
验收:近看墙面有剥落与凹凸的立体感、地面水磨石骨料有真实高光;贴图显存与加载时间记录在案;首次进入新区域的"贴图上传卡顿"不出现(沿用 `uploadTexturesInObjectAsync`)。

**P2-2 烘焙 AO 与"灯照图"(静态 GI)——先做样板**。
楼层架构(墙体、楼板、天花板、门框、固定道具)是静态的,声控灯位置也是静态的。写一个 Node 构建脚本(如 `scripts/bake-floors.mjs`,用 `tsx` 运行):
1. 复用 `compileFloorLayout` + `buildBatchedFloorArchitecture` 在 Node 里重建楼层几何并合并;
2. 用 `three-mesh-bvh` 建 BVH;
3. 用 `xatlas-web` 为合并几何生成 lightmap UV(`three-gpu-pathtracer` 也以它为 peer,有先例;请先验证它能 Node 运行);
4. 每盏灯:从纹素向灯发射可见性射线 × 距离平方衰减 × N·L → RGB 灯照图(这就是**烘焙出来的灯阴影**);半球射线 → AO 图;可选一两次漫反射弹射;
5. 输出到 `public/assets/baked/floor{N}_light.*` 与 `_ao.*`(1024²–2048²,每层 ≤ 3 MB,Web 端按层懒加载);
6. 运行时:`MeshStandardMaterial.lightMap` + `aoMap`,`aoMap.channel` 复用主 UV 或 lightmap UV。
收益:**所有声控灯都有阴影,走廊有了弹射光,每帧零开销**;动态的 4 个池化 PointLight 可以减到 2 个只负责镜面高光与闪烁。
门、衣柜、电表箱门等活动件不参与烘焙,继续走动态光。
**先只在 1F 做样板**,出对比截图和耗时数据,经用户确认后再覆盖 7 层。如果 `xatlas-web` 在 Node 不可行,退而求其次只烘焙 AO(屏幕空间 N8AO 已经解决了大部分),或改用有向距离场/顶点色方案,并把结论写进汇报。

**P2-3 最近的灯投射实时阴影(烘焙之外的补充/降级)**。只给离玩家最近的一盏池化 PointLight 开 `castShadow`(512² 立方体贴图),`shadow.autoUpdate = false`,仅在玩家移动超过一定距离或灯切换时 `needsUpdate`。用于 `medium` 档或作为烘焙失败时的兜底。

**P2-4 物理材质**。电表玻璃罩 → `MeshPhysicalMaterial({ transmission, thickness, roughness, ior })`(注意 transmission 会多一次不透明场景渲染,仅 `high/ultra`);搪瓷灯罩 → `clearcoat`;怨灵寿衣 → `sheen`,皮肤 → 轻微 `clearcoat` 的湿感,发丝 → `anisotropy`。积水可把 `clearcoat` 按 `puddleCore` 逐像素调制(替换 `lights_physical_fragment` 中的 `material.clearcoat = clearcoat;`,该变量在 `map_fragment` 阶段已算出,作用域可见)。

**P2-5 怨灵的阴影与质感**。目前发丝等被标记 `noShadowCast`,怨灵被手电照到时没有像样的影子——而"手电照到怨灵、它在墙上投下影子"是这类游戏最核心的画面。评估让怨灵主体(寿衣 + 头部)投影、发丝用更粗的代理体投影。评估用 2D 发丝贴片替代部分 TubeGeometry。

**P2-6 贴花系统**。用 `DecalGeometry` 铺设水渍、霉斑、裂缝、小广告、管道下的锈迹,`polygonOffset` 防 z-fighting;贴花纹理程序化生成或 CC0。

**P2-7 7F 天台**。`SunLight`(级联阴影)做月光,`Sky` 或夜景 HDRI 做天空与环境光,雨幕保留;天台积水同样接平面反射。

## P3 · 桌面专属 WebGPU 档(可选,高成本,P0–P2 全部验收后再评估)

目标:`ultra` 档在支持 WebGPU 的桌面环境使用 `three/webgpu` 的 `WebGPURenderer` + TSL 后期节点(`GTAONode`、`SSRNode`、`SSGINode`、`TAAUNode`、`MotionBlur`、`DepthOfFieldNode`、`BloomNode`、`GodraysNode`、`LensflareNode`、`lensDirt`、`FilmNode`、`Lut3DNode`、`FSR1Node`),获得 WebGL 路线没有的 SSGI、SSR、TAA、运动模糊。

**成本必须如实告知用户**:6 个文件、15 段 GLSL 需要用 TSL 重写(湿地面 → `MeshStandardNodeMaterial` 的 `colorNode/roughnessNode/normalNode` 等),两套管线要同时可构建、可切换。
**门控**:`navigator.gpu` 存在 + `requestAdapter()` 成功 + 桌面桥接存在 + 用户选择 `ultra`,任一不满足即回落 WebGL2 管线。Electron 35(Chromium 134)在 Windows 上的 WebGPU 可用性、是否需要 `enable-unsafe-webgpu` 等开关**尚未核实**,先写一个探测页实测;Electron 升级到 40/41(Chromium 144/146)可作为可选项评估。
**执行方式**:先做一个只含"单条走廊 + 手电"的最小 WebGPU 原型,对比画面与帧时间,给出"值不值得"的量化结论,再决定是否全量迁移。

# 6. 验证协议

**命令**:
- 类型检查:`npm run lint`(即 `tsc --noEmit`)
- 单元测试:`npx tsx --test src/**/*.test.ts`(已验证可用;现有测试为 `node:test`)
- 构建:`npm run build`;桌面打包:`npm run dist:win`
- 已有回归脚本(均为 headless Chrome + CDP):`scripts/verify-intro-prewarm.mjs`、`scripts/verify-fixes.mjs`、`scripts/verify-flashlight-off.mjs`、`scripts/inspect-gpu.mjs`、`scripts/shot.mjs`、`scripts/shot-patrol.mjs`。用户的 Vite dev server 通常已在 `:3000` 监听,先用 `netstat` 确认再决定是否另起一个。

**基线与对比**:
1. 每个阶段开始前,用固定机位截图并记录 `document.body.dataset.warmupTimings`、`renderer.info`(draw calls、三角形、贴图数)与帧时间(`onFpsSample` / `showFps`),三档画质各一份。
2. **注意**:headless 模式若带 `--enable-unsafe-swiftshader`,`detectSoftwareWebGL()` 为真,后期与阴影全部关闭——**后期效果无法在软件 GL 下截图验证**。需要用真实 GPU 的浏览器(有头模式,或 `--headless=new` 且不加 swiftshader 开关,并确认 `dataset.postPipeline === 'composer'`)。可以加一个仅开发用的 `?forcepost=1` 参数强制开启后期以便截图。
3. 固定机位用 `?pos=x,z,yaw&ghost=1&skipboot=1&autostart=1`,覆盖:1F 直走廊、拐角处、室内房间、3F 天井、7F 天台、怨灵被手电直射、手电关闭后的黑场。

**每阶段的"必看镜头"**:
- 手电光柱在拐角/门框处被遮挡截断
- 积水倒映出灯与怨灵
- 墙地交界、门框内角的接触阴影
- 灯下门框的投影
- 电表玻璃的折射
- 关手电 → 画面逐渐适应变亮,无黑帧突变
- 中画质下管道与栏杆边缘无锯齿
- 换层时幕布后完成,无加载条、无卡顿

**回归清单**:`dataset` 键全部保留且含义不变;进度条单调;`verify-flashlight-off` 无黑帧;`verify-intro-prewarm` 无秒级卡顿;软件 GL 直出路径正常;Web 与桌面构建通过。

# 7. 交付与汇报格式

每个阶段交付:
1. 改动文件清单与每处改动的目的
2. 前后对比截图(同机位、同画质,标明档位)
3. 性能表:三档画质的帧时间、draw calls、预热各阶段耗时、JS 体积、素材体积,与基线并列
4. 未解决的问题与风险
5. 下一阶段建议(包含"建议跳过"的项)

**先汇报、等用户确认,再进入下一阶段。** P2 的烘焙与 P3 的 WebGPU 在动手前必须先给出样板/原型结论。

# 8. 开工前请先向用户确认的决策点

1. 后期管线迁移到 `pmndrs/postprocessing`(推荐,Godrays 与 N8AO 都依赖它)——还是保留 three 自带 composer 只加 `GTAOPass`、放弃吃阴影的体积光?
2. `medium` 档的定位:是"核显也能跑"还是"入门独显"?这决定 AO/体积光的档位归属。
3. P2 贴图素材的来源偏好:Poly Haven(CC0,已确认可用)是否可以?是否接受新增 20–60 MB 的贴图素材进入仓库或发布包?
4. 烘焙方案接受"构建期 Node 脚本 + 随包发布"吗?还是希望完全在运行时生成?
5. P3 WebGPU 是否纳入本次范围,还是留作后续独立任务?
6. 是否同意在 Electron 中加入 `force_high_performance_gpu` 等启动开关?

# 9. 附录

**A. 尚未核实、需要你实测的事项**
- Electron 35 在 Windows 上 WebGPU 是否默认可用、需要哪些开关
- `xatlas-web` 能否在 Node(非浏览器)中运行
- pmndrs `ToneMappingEffect` 在已安装版本中如何接收曝光参数
- `three-good-godrays` 在 `PCFShadowMap` 下的拷贝开销具体数值
- ambientCG 上是否有合适的 terrazzo 贴图
- 真实 GPU 下 headless 截图的可行参数组合
- 用户机器上三档画质的实际帧时间基线

**B. 素材与工具来源**
- Poly Haven API(CC0):`https://api.polyhaven.com/assets?t=textures|hdris`,`https://api.polyhaven.com/files/<id>`,`https://api.polyhaven.com/info/<id>`
- threejs-skills(MIT):`npx skills add cloudai-x/threejs-skills`,或直接读 `https://github.com/CloudAI-X/threejs-skills/tree/HEAD/skills`
- 各库文档以 `node_modules/<包>/` 内的类型声明与源码为准(版本见第 3 节)

**C. 仓库内相关文件速查**
```
src/components/Corridor3DScene.tsx     渲染主循环、光照、后期、预热(核心)
src/utils/postProcessEngine.ts         胶片后期参数映射 + 体积光锥材质
src/scene/floorWetnessShader.ts        湿地面 onBeforeCompile 注入
src/scene/corridorTextures.ts          程序化贴图
src/scene/corridorEnvTexture.ts        32×16 IBL 渐变
src/scene/staticFloorBatcher.ts        静态架构合批
src/scene/folkloreEnvironmentRig.ts    管道/电缆/蛛网/粒子
src/scene/rooftopSky.ts                天台天空
src/utils/flashlightDustEngine.ts      浮尘粒子
src/utils/gameSettings.ts              画质档位
src/utils/sceneWarmupEngine.ts         预热阶段
src/components/SettingsModal.tsx       设置面板
desktop/main.cjs                       Electron 主进程
scripts/*.mjs                          headless 截图与回归脚本
```
