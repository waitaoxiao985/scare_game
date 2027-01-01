/**
 * 《幸福里 404：夜间抄表守则》官方电影级舞台 GLSL 着色器集合
 *
 * 严格遵循 WebGL1/WebGL2 兼容的 GLSL ES 1.00 规范：
 * 1. 所有 smoothstep(edge0, edge1, x) 常量边界严格满足 edge0 < edge1；
 * 2. 8-bit Ping-Pong 雨窗液态流场采用半字节衰减（uDrain），确保 60/120/240Hz 下均可彻底回稳；
 * 3. 画布上下文使用 alpha: true, premultipliedAlpha: false，输出标准非预乘直通道 RGBA。
 */

export interface ActAtmosphereTone {
  /** 雨丝可见强度 0..1 */
  readonly rain: number;
  /** 404 红窗暗红呼吸强度 0..1 */
  readonly redGlow: number;
  /** 停电四角压暗强度 0..1 */
  readonly vignette: number;
}

export const ACT_ATMOSPHERE_TONES: Record<string, ActAtmosphereTone> = {
  'act-1-rain-gate': { rain: 1.0, redGlow: 0.9, vignette: 0.44 },
  'act-2-patrol-rules': { rain: 0.56, redGlow: 0.42, vignette: 0.38 },
  'act-3-stub-044': { rain: 0.24, redGlow: 0.36, vignette: 0.34 },
  'act-4-tape-desk': { rain: 0.32, redGlow: 0.58, vignette: 0.42 },
  'act-5-darkroom-gallery': { rain: 0.2, redGlow: 0.54, vignette: 0.36 },
  'act-6-client-dispatch': { rain: 0.68, redGlow: 0.46, vignette: 0.4 },
};

export const DEFAULT_ACT_TONE: ActAtmosphereTone = ACT_ATMOSPHERE_TONES['act-1-rain-gate'];

export function resolveActTone(activeAct: string): ActAtmosphereTone {
  return ACT_ATMOSPHERE_TONES[activeAct] ?? DEFAULT_ACT_TONE;
}

/**
 * 全屏三角顶点着色器（用于 8-bit 流场 Pass 与层 A 电影光学舞台）
 * OGL Triangle 几何体提供 clip-space 2D position 与 [0, 1] uv。
 */
export const FULLSCREEN_VERTEX = /* glsl */ `
attribute vec2 position;
attribute vec2 uv;
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

/**
 * 8-bit Ping-Pong 雨窗擦雾液态流场片段着色器
 * - rg 通道以 0.5 为零点存储二维速度矢量 (v * 0.5 + 0.5)
 * - b 通道存储擦雾湿痕强度 (0..1)，约 0.8s 柔和回落
 * - a 通道存储微弱暖钨丝余晖残留 (0..1)
 * - 通过 uDrain 扣除半字节，彻底避免高刷新率下 8-bit 舍入卡死
 */
export const FLOW_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uFlow;
uniform float uKeep;
uniform float uWarmKeep;
uniform vec3 uDrain;
uniform float uFalloff;
uniform float uAspect;
uniform vec2 uPointer;
uniform vec2 uVelocity;
uniform float uStamp;

varying vec2 vUv;

void main() {
  // 轻微邻域扩散，使雨窗擦痕有湿润水膜边缘而非僵硬圆点
  vec2 texel = vec2(1.0 / 128.0);
  vec4 c = texture2D(uFlow, vUv);
  vec4 n = texture2D(uFlow, clamp(vUv + vec2(0.0, texel.y), 0.0, 1.0));
  vec4 s = texture2D(uFlow, clamp(vUv - vec2(0.0, texel.y), 0.0, 1.0));
  vec4 e = texture2D(uFlow, clamp(vUv + vec2(texel.x, 0.0), 0.0, 1.0));
  vec4 w = texture2D(uFlow, clamp(vUv - vec2(texel.x, 0.0), 0.0, 1.0));
  vec4 last = c * 0.76 + (n + s + e + w) * 0.06;

  vec3 flow = vec3(last.rg * 2.0 - 1.0, last.b);
  flow = sign(flow) * max(abs(flow) * uKeep - uDrain, 0.0);
  float warm = max(last.a * uWarmKeep - 0.5 / 255.0, 0.0);

  vec2 toPointer = (vUv - uPointer) * vec2(uAspect, 1.0);
  float dist = length(toPointer);
  float brush = (1.0 - smoothstep(0.0, uFalloff, dist)) * uStamp;
  float speed = clamp(length(uVelocity) * 1.45, 0.0, 1.0);
  vec3 mark = vec3(clamp(uVelocity, -1.0, 1.0), max(speed, 0.28 * uStamp));

  flow = mix(flow, mark, brush);
  warm = max(warm, brush * (0.45 + 0.55 * speed));

  gl_FragColor = vec4(flow.rg * 0.5 + 0.5, clamp(flow.b, 0.0, 1.0), clamp(warm, 0.0, 1.0));
}
`;

/**
 * 层 A · 全屏电影光学舞台片段着色器
 * 融合：
 * - 铁壳手电钨丝光锥（随鼠标弹簧滞后平滑追踪，静止保持细腻呼吸）
 * - 8-bit 液态雨窗擦雾折射与暖钨丝余晖（约 0.8s 自然消散）
 * - 1999 雨夜斜飘双层雨丝（在手电光锥内被照亮）
 * - 404 红窗暗红呼吸光晕与 35mm 微颗粒
 * - [F2] 1999 千禧 CCD 模式（扫描线、边缘 RGB 色差、低色深复古颗粒与暗角）
 * - VHS 换带磁头跟踪撕裂 + RGB Glitch 脉冲（220ms 爆发收束）
 */
export const ATMOSPHERE_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uFlow;
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uPointerActive;
uniform float uCcd;
uniform float uGlitch;
uniform vec3 uActTone;
uniform float uScrollVel;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float rainLayer(vec2 uv, float aspect, float cols, float speed, float wind, float seed) {
  vec2 p = vec2(uv.x * aspect, uv.y);
  p.x += p.y * wind;
  p.x *= cols;
  float colId = floor(p.x);
  float colLocal = fract(p.x) - 0.5;

  float colRand = hash12(vec2(colId, seed));
  float colSpeed = speed * (0.72 + 0.58 * colRand);
  float yStream = p.y * 2.35 + uTime * colSpeed + colRand * 19.3;
  float cellId = floor(yStream);
  float cellY = fract(yStream);

  float dropSeed = hash12(vec2(colId + seed * 13.7, cellId));
  float active = step(0.62, dropSeed);
  float offsetX = (dropSeed - 0.81) * 0.9;
  float thinLine = 1.0 - smoothstep(0.0, 0.075, abs(colLocal - offsetX));
  float tail = smoothstep(0.12, 0.92, cellY) * (1.0 - smoothstep(0.92, 1.0, cellY));
  return active * thinLine * tail;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = vUv;

  // --- 1. 采样 8-bit 液态雨窗流场（含微弱 RGB 折射分离） ---
  vec4 flowSample = texture2D(uFlow, uv);
  vec2 flowDir = (flowSample.rg * 2.0 - 1.0) * flowSample.b;
  float wetTrail = flowSample.b;
  float warmLinger = flowSample.a;

  // 流场边缘折射闪光（模拟玻璃水膜曲率）
  float trailR = texture2D(uFlow, clamp(uv + flowDir * 0.012, 0.0, 1.0)).b;
  float trailB = texture2D(uFlow, clamp(uv - flowDir * 0.012, 0.0, 1.0)).b;
  float refractEdge = clamp(abs(trailR - trailB) * 2.4, 0.0, 1.0);

  // --- 2. 铁壳手电光锥（无鼠标时平稳呼吸在楼前取景点） ---
  vec2 idleFocus = vec2(
    0.44 + sin(uTime * 0.24) * 0.04,
    0.54 + cos(uTime * 0.19) * 0.03
  );
  vec2 beamCenter = mix(idleFocus, uPointer, uPointerActive);
  vec2 toBeam = (uv - beamCenter) * vec2(aspect, 1.0);
  float beamDist = length(toBeam);

  // 极其克制的钨丝灯丝电流微颤（1.5% 幅度）
  float filamentHum = 0.985 + 0.015 * sin(uTime * 11.0 + sin(uTime * 3.7));
  float innerSpot = (1.0 - smoothstep(0.0, 0.24, beamDist)) * filamentHum;
  float outerCone = (1.0 - smoothstep(0.04, 0.62, beamDist)) * filamentHum;
  float beamHalo = outerCone * (0.45 + 0.55 * uPointerActive);

  // --- 3. 停电四角光学压暗（随手电开孔，始终保持页面文案清晰可读） ---
  vec2 centered = (uv - 0.5) * vec2(min(aspect, 1.65), 1.0);
  float edgeDist = length(centered);
  float baseVignette = smoothstep(0.28, 0.96, edgeDist);
  float ccdVignetteBoost = smoothstep(0.22, 0.88, edgeDist) * 0.22 * uCcd;
  float shadowAlpha = clamp(
    (baseVignette * uActTone.z + ccdVignetteBoost) * (1.0 - outerCone * 0.42 * uPointerActive),
    0.0,
    0.54
  );

  // --- 4. 1999 雨夜斜飘双层雨丝（手电与擦雾区更显层次） ---
  float windTilt = -0.14 - clamp(uScrollVel * 0.05, -0.08, 0.08);
  float rainFar = rainLayer(uv + flowDir * 0.02, aspect, 46.0, 1.15, windTilt, 1.7);
  float rainNear = rainLayer(uv + flowDir * 0.035, aspect, 24.0, 1.72, windTilt * 1.12, 5.3);
  float rainMask = (rainFar * 0.45 + rainNear * 0.75) * uActTone.x;
  float rainLit = rainMask * (0.14 + 0.56 * outerCone + 0.35 * wetTrail);

  // --- 5. 404 红窗暗红呼吸光晕（右上角与边缘低频呼吸） ---
  float redPulse = 0.52 + 0.48 * sin(uTime * 0.82) * (0.85 + 0.15 * sin(uTime * 2.1));
  vec2 redSource = vec2(0.76, 0.68);
  float redDist = length((uv - redSource) * vec2(aspect, 1.0));
  float redBloom = (1.0 - smoothstep(0.02, 0.64, redDist)) * redPulse * uActTone.y;
  float redRim = smoothstep(0.55, 1.02, edgeDist) * redPulse * 0.18 * uActTone.y;

  // --- 6. [F2] 1999 千禧 CCD 扫描线、微弱色差边缘与低色深颗粒 ---
  float scanWave = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.55 + uTime * 2.0);
  float scanDark = (1.0 - smoothstep(0.25, 0.85, scanWave)) * 0.12 * uCcd;
  float rollBandY = fract(uv.y - uTime * 0.09);
  float rollBand = (1.0 - smoothstep(0.0, 0.05, abs(rollBandY - 0.5))) * 0.05 * uCcd;

  // CCD 边缘色散着色（左暖红右冷青，呼应老式廉价广角镜片）
  float edgeAberr = smoothstep(0.32, 0.92, abs(uv.x - 0.5) * 2.0) * uCcd;
  vec3 ccdFringeColor = mix(vec3(0.68, 0.24, 0.18), vec3(0.22, 0.58, 0.52), smoothstep(0.35, 0.65, uv.x));

  // 有机胶片微颗粒（普通态极细腻，CCD 态适度增强）
  float grainTick = floor(uTime * (18.0 + 6.0 * uCcd));
  float grain = hash12(floor(gl_FragCoord.xy * (1.0 - 0.25 * uCcd)) + grainTick * 17.3) - 0.5;
  float grainStrength = (0.024 + 0.048 * uCcd);

  // --- 7. VHS 换带磁头跟踪线 + RGB Glitch 脉冲（uGlitch 0..1） ---
  float glitchActive = step(0.002, uGlitch);
  float gTick = floor(uTime * 34.0);
  float rowId = floor(uv.y * 28.0);
  float rowHash = hash12(vec2(rowId, gTick));
  float bandHit = step(0.68 - 0.25 * uGlitch, rowHash) * uGlitch;

  // 主磁头跟踪撕裂横条
  float trackPos = fract(0.22 + uTime * 2.6);
  float trackDist = abs(uv.y - trackPos);
  float trackBar = (1.0 - smoothstep(0.0, 0.042 + 0.03 * uGlitch, trackDist)) * uGlitch;
  float trackNoise = hash12(vec2(floor(uv.x * 160.0), floor(uv.y * 90.0) + gTick * 7.0));
  float trackTear = trackBar * (0.45 + 0.55 * step(0.38, trackNoise));

  // 次级水平 RGB 分离条纹
  float rgbPhase = sin(uv.x * 18.0 + rowHash * 12.56 + gTick);
  vec3 glitchColor = vec3(
    0.92 * smoothstep(0.0, 0.8, rgbPhase * 0.5 + 0.5),
    0.72 * (0.5 + 0.5 * trackNoise),
    0.88 * (1.0 - smoothstep(0.2, 1.0, rgbPhase * 0.5 + 0.5))
  );
  float glitchAlpha = glitchActive * clamp(trackTear * 0.52 + bandHit * 0.26 * (0.4 + 0.6 * trackNoise), 0.0, 0.68);

  // --- 8. 合成非预乘直通道 RGBA（先算遮暗，再叠光学高亮，绝不发黑发灰） ---
  vec3 darkBase = mix(vec3(0.024, 0.031, 0.027), vec3(0.035, 0.048, 0.042), uCcd);
  float darkAlpha = clamp(shadowAlpha + scanDark, 0.0, 0.60);

  vec3 tungsten = vec3(0.875, 0.761, 0.518); // #dfc284
  vec3 crimson404 = vec3(0.620, 0.184, 0.157); // #9e2f28
  vec3 rainSilver = vec3(0.86, 0.83, 0.74);

  // 各光学发亮层能量
  vec3 lightEnergy = vec3(0.0);
  float lightAlpha = 0.0;

  // 铁壳手电中心柔光
  float spotA = (innerSpot * 0.055 + beamHalo * 0.038) * (1.0 - 0.2 * uCcd);
  lightEnergy += tungsten * spotA;
  lightAlpha += spotA;

  // 8-bit 液态雨窗擦雾暖余晖 + 微色差玻璃水膜折射
  float trailGlowA = warmLinger * 0.095 + wetTrail * 0.055;
  vec3 trailTint = mix(tungsten, vec3(0.95, 0.85, 0.66), 0.35);
  trailTint += vec3(0.18, 0.05, -0.06) * (trailR - trailB) * 2.2;
  lightEnergy += trailTint * (trailGlowA + refractEdge * 0.085);
  lightAlpha += trailGlowA + refractEdge * 0.085;

  // 斜飘雨丝反光
  float rainA = clamp(rainLit * 0.26, 0.0, 0.26);
  lightEnergy += mix(rainSilver, tungsten, outerCone * 0.55) * rainA;
  lightAlpha += rainA;

  // 404 红窗暗红呼吸
  float redA = clamp((redBloom * 0.11 + redRim * 0.07), 0.0, 0.15);
  lightEnergy += crimson404 * redA;
  lightAlpha += redA;

  // CCD 边缘色差 + 滚动同步亮带 + 胶片微颗粒
  float ccdRimA = edgeAberr * 0.065 + rollBand;
  lightEnergy += mix(ccdFringeColor, vec3(0.68, 0.78, 0.70), rollBand * 12.0) * ccdRimA;
  lightAlpha += ccdRimA;

  float grainPos = max(grain, 0.0) * grainStrength;
  float grainNeg = max(-grain, 0.0) * grainStrength;
  lightEnergy += vec3(0.84, 0.80, 0.70) * grainPos;
  lightAlpha += grainPos;
  darkAlpha = clamp(darkAlpha + grainNeg * 1.15, 0.0, 0.64);

  // VHS 换带 Glitch 脉冲叠加
  lightEnergy += glitchColor * glitchAlpha;
  lightAlpha += glitchAlpha;

  // 合并 darkBase (alpha = darkAlpha) 与 lightEnergy (alpha = lightAlpha) 为直通道输出
  float totalAlpha = clamp(darkAlpha + lightAlpha * (1.0 - darkAlpha * 0.45), 0.0, 0.78);
  vec3 premulOut = darkBase * darkAlpha + lightEnergy;
  vec3 straightRgb = totalAlpha > 0.001 ? clamp(premulOut / totalAlpha, 0.0, 1.0) : darkBase;

  gl_FragColor = vec4(straightRgb, totalAlpha);
}
`;

/**
 * 层 B · DOM 同步画廊图面顶点着色器
 * 严格保持四角与四边贴满 DOM 矩形边框（零顶点弯曲、零月牙黑缝），
 * 传递精确 CSS 像素坐标 vScreenPos 供片元级严密裁切，滚动动势转由片元 UV 内部视差承载。
 */
export const GALLERY_PLANE_VERTEX = /* glsl */ `
attribute vec3 position;
attribute vec2 uv;

uniform vec4 uRect;
uniform vec2 uViewport;

varying vec2 vUv;
varying vec2 vScreenUv;
varying vec2 vScreenPos;

void main() {
  vUv = uv;
  // Plane 局部空间 (-0.5..0.5, y 朝上) -> 视口左上角起算的精确 CSS 像素坐标
  vec2 pixel = uRect.xy + vec2(position.x + 0.5, 0.5 - position.y) * uRect.zw;
  vScreenPos = pixel;

  vec2 clip = pixel / max(uViewport, vec2(1.0)) * 2.0 - 1.0;
  vScreenUv = vec2(clip.x * 0.5 + 0.5, 0.5 - clip.y * 0.5);
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

/**
 * 层 B · DOM 同步画廊图面片段着色器
 * 融合：
 * - 基于 vScreenPos 的精确 CSS 像素边界裁切（uClip），杜绝任何越界或遮挡标题
 * - object-fit: cover / contain 等比采样（uUvScale / uContain）
 * - 1.035 安全微放大 + 滚动 UV 内部视差与极克制胶片拉伸（uVelocity），静止零形变、滚动零露黑
 * - 悬停温暖铁壳手电焦斑 + 微弱色差透镜（uHover / uMouse）
 * - 共享 8-bit 液态雨窗流场折射（uFlow）
 * - 入屏暗房噪点显影（uDissolve: 0 -> 1）
 * - 全局 [F2] 1999 CCD 滤镜与 VHS Glitch 脉冲同步响应
 */
export const GALLERY_PLANE_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uTexture;
uniform sampler2D uFlow;
uniform vec4 uRect;
uniform vec4 uClip;
uniform vec2 uUvScale;
uniform float uContain;
uniform vec2 uMouse;
uniform float uHover;
uniform float uVelocity;
uniform float uDissolve;
uniform float uCcd;
uniform float uGlitch;
uniform float uTime;

varying vec2 vUv;
varying vec2 vScreenUv;
varying vec2 vScreenPos;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  // 严格按 CSS 像素交集盒裁切（0.5px 浮点插值容差，杜绝边界误裁，免疫非整数 DPR）
  if (
    vScreenPos.x < uClip.x - 0.5 ||
    vScreenPos.y < uClip.y - 0.5 ||
    vScreenPos.x > uClip.z + 0.5 ||
    vScreenPos.y > uClip.w + 0.5
  ) {
    discard;
  }

  float aspect = uRect.z / max(uRect.w, 1.0);
  vec2 at = vUv;

  // 1. VHS 换带 Glitch 水平块跳变
  float gTick = floor(uTime * 28.0);
  float band = hash12(vec2(floor(at.y * 18.0), gTick));
  float block = hash12(floor(at * vec2(7.0, 11.0)) + gTick);
  float jump = (step(0.68, band) * (band - 0.84) * 0.45 + step(0.84, block) * (block - 0.92) * 0.65) * uGlitch;
  at.x += jump;

  // 2. 共享液态雨窗流场微弱折射
  vec4 flowSample = texture2D(uFlow, clamp(vScreenUv, 0.0, 1.0));
  vec2 flow = (flowSample.rg * 2.0 - 1.0) * flowSample.b;
  at -= flow * 0.015;

  // 3. 悬停手电焦斑透镜（轻微向指针放大 + 径向微色差）
  vec2 toMouse = at - uMouse;
  vec2 toMouseAspect = toMouse * vec2(aspect, 1.0);
  float mouseDist = length(toMouseAspect);
  float lens = (1.0 - smoothstep(0.0, 0.56, mouseDist)) * uHover;
  float spotGlow = (1.0 - smoothstep(0.0, 0.46, mouseDist)) * uHover;

  vec2 warped = at - toMouse * lens * 0.085;

  // 4. 滚动 UV 内部视差与极克制胶片拉伸（静止 1.0 精确 1:1 对齐，滚动平滑微放大至 1.035 防边缘穿帮）
  float vel = clamp(uVelocity, -1.0, 1.0);
  float arch = sin(vUv.x * 3.14159265);
  float scrollFactor = smoothstep(0.0, 0.22, abs(vel));
  float overscan = mix(1.0 + 0.035 * scrollFactor, 1.0, uContain);
  warped = (warped - 0.5) / overscan + 0.5;
  warped.y += vel * (0.011 + 0.005 * arch) * (1.0 - uContain);

  vec2 uv = (warped - 0.5) * uUvScale + 0.5;

  float inside = mix(
    1.0,
    step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0),
    uContain
  );

  // 微弱 RGB 色差：悬停透镜边缘 + CCD 滤镜 + Glitch 脉冲 + 滚动胶片张力
  float chromaAmount = lens * 0.0045 + uCcd * 0.0028 + uGlitch * 0.012 + length(flow) * 0.005;
  vec2 chromaDir = mouseDist > 0.001 ? normalize(toMouse) : vec2(1.0, 0.0);
  vec2 split = chromaDir * chromaAmount + vec2(uGlitch * 0.009, vel * 0.0018);

  vec4 baseSample = texture2D(uTexture, clamp(uv, 0.0, 1.0));
  float redCh = texture2D(uTexture, clamp(uv + split, 0.0, 1.0)).r;
  float blueCh = texture2D(uTexture, clamp(uv - split, 0.0, 1.0)).b;
  vec3 color = vec3(redCh, baseSample.g, blueCh);

  // 温暖钨丝手电提亮与微弱冷暗边缘对比
  vec3 tungstenLift = vec3(1.08, 0.99, 0.82);
  color = mix(color, color * tungstenLift + vec3(0.042, 0.032, 0.016), spotGlow * 0.72);

  // 5. [F2] 1999 千禧 CCD 质感（低色深轻微偏青暖 + 扫描线 + 细颗粒）
  if (uCcd > 0.001) {
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 ccdGraded = mix(vec3(luma * 0.94, luma * 0.98, luma * 0.91), color * vec3(0.95, 1.02, 0.92), 0.72);
    float scan = 0.93 + 0.07 * sin(gl_FragCoord.y * 1.65);
    float ccdGrain = (hash12(floor(gl_FragCoord.xy * 0.75) + floor(uTime * 22.0) * 11.3) - 0.5) * 0.07;
    color = mix(color, ccdGraded * scan + ccdGrain, uCcd);
  }

  // 6. 暗房药水显影噪点溶解（以不透明暗房底色 #111513 浸润显影，uDissolve=1 时 100% 还原无偏原图）
  float coarsePaper = valueNoise(vUv * vec2(8.0 * aspect, 8.0));
  float fineSilver = valueNoise(vUv * vec2(44.0 * aspect, 44.0));
  float grainPattern = coarsePaper * 0.42 + fineSilver * 0.58;
  float revealThreshold = uDissolve * 1.32 - grainPattern;
  float revealMask = mix(smoothstep(0.0, 0.20, revealThreshold), 1.0, smoothstep(0.92, 1.0, uDissolve));

  // 显影前缘一缕极淡暗房安全灯红铜微光
  float developEdge = smoothstep(0.0, 0.10, revealThreshold) * (1.0 - smoothstep(0.10, 0.24, revealThreshold));
  float edgeFade = 1.0 - smoothstep(0.88, 1.0, uDissolve);
  color += vec3(0.36, 0.12, 0.09) * developEdge * edgeFade;

  vec3 darkroomPaper = vec3(0.067, 0.082, 0.075); // #111513 与相框底色无缝一致
  color = mix(darkroomPaper, color, revealMask);

  float alpha = baseSample.a * inside;
  if (alpha <= 0.004) {
    discard;
  }

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), alpha);
}
`;
