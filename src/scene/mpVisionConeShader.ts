/**
 * 《暗黑森林 Darkwood》式实时 2D 射线扇形视野阴影遮罩（96 条射线 + DataTexture + 顶层暗雾 Shader）
 * -------------------------------------------------------------------------------------------
 * 特点：
 * - 针对玩家附近障碍线段（AABB 拆分为 4 条边或独立线段）发射 96 条均匀角度射线，
 *   将每条射线的最近命中距离按 16-bit（R=high, G=low）写入 `96×1 RGBA DataTexture`
 * - 顶层阴影 Plane Shader 采样该 1D 距离表，实现精准墙体阴影截断、手电扇形光锥与身边近距微光
 * - 支持三种视觉态：
 *   1. 活人常态：视野外深墨黑不可见，视野内保留 540p 复古清晰像素感与 4×4 Bayer 抖动边缘
 *   2. 阴阳眼透视态（yinyangEye）：暗雾转为半透青灰，透出墙后鬼影与伪人轮廓
 *   3. 鬼阵营猩红夜视态（ghostVision）：全局微弱暗红夜视，无死黑盲区
 *   4. 红雾煞致盲（mistBlindRatio）：缩短手电有效半径并染红雾边
 */

import * as THREE from 'three';

export const VISION_RAY_COUNT = 96;
export const VISION_MAX_RADIUS = 24.0;
export const VISION_DEFAULT_CONE_HALF_ANGLE = (38 * Math.PI) / 180;

export interface VisionObstacleAabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocksVision?: boolean;
}

export interface VisionSegment2D {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface VisionConeUpdateInput {
  originX: number;
  originZ: number;
  /** 玩家朝向偏航角（rad，0 = -Z 北向） */
  yaw: number;
  flashlightOn: boolean;
  /** 是否处于阴阳眼透视态 */
  yinyangEye: boolean;
  /** 是否为鬼阵营猩红夜视态 */
  ghostVision: boolean;
  /** 红雾煞致盲比例 0..1 */
  mistBlindRatio: number;
  /** 附近障碍 AABB 列表 */
  aabbs?: readonly VisionObstacleAabb[];
  /** 额外动态线段（如迷墙鬼生成的 3.8m 假门） */
  extraSegments?: readonly VisionSegment2D[];
  /** 周围点亮路灯安全圈（世界坐标 x, z, radius），驱散暗雾 */
  safeLamps?: readonly { x: number; z: number; radius: number }[];
  /** 累计时钟 (s) */
  timeSec: number;
  /** 当前 0..1 升空进度（fp_intro 时弱化顶层遮罩防止挡住第一人称视线） */
  ascendProgress: number;
}

const MAX_SHADER_LAMPS = 16;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Ray-segment intersection in XZ plane.
 * Ray: origin + t * dir (t >= 0); Segment: p1 + u * (p2 - p1) (0 <= u <= 1).
 * Returns t or maxDist if no hit.
 */
function intersectRaySegment2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  maxDist: number
): number {
  const sx = x2 - x1;
  const sz = z2 - z1;
  const denom = dx * sz - dz * sx;
  if (denom > -1e-7 && denom < 1e-7) return maxDist;

  const qpx = x1 - ox;
  const qpz = z1 - oz;
  const invDenom = 1 / denom;
  const t = (qpx * sz - qpz * sx) * invDenom;
  if (t < 0 || t >= maxDist) return maxDist;

  const u = (qpx * dz - qpz * dx) * invDenom;
  if (u < 0 || u > 1) return maxDist;
  return t;
}

export class MpVisionConeSystem {
  public readonly rayCount = VISION_RAY_COUNT;
  public readonly maxRadius = VISION_MAX_RADIUS;
  public readonly texture: THREE.DataTexture;
  public readonly material: THREE.ShaderMaterial;
  public readonly mesh: THREE.Mesh;

  private readonly texData: Uint8Array;
  private readonly rayCos: Float32Array;
  private readonly raySin: Float32Array;
  private readonly segmentsX1: Float32Array;
  private readonly segmentsZ1: Float32Array;
  private readonly segmentsX2: Float32Array;
  private readonly segmentsZ2: Float32Array;
  private readonly lampUniforms: THREE.Vector4[];
  private readonly maxSegments = 512;
  private segmentCount = 0;

  private smoothYinYang = 0;
  private smoothGhostVision = 0;
  private smoothMistBlind = 0;
  private lastClock = 0;

  constructor(planeSize = 180) {
    this.texData = new Uint8Array(this.rayCount * 4);
    this.rayCos = new Float32Array(this.rayCount);
    this.raySin = new Float32Array(this.rayCount);
    for (let i = 0; i < this.rayCount; i++) {
      const angle = (i / this.rayCount) * Math.PI * 2;
      this.rayCos[i] = Math.cos(angle);
      this.raySin[i] = Math.sin(angle);
    }

    this.segmentsX1 = new Float32Array(this.maxSegments);
    this.segmentsZ1 = new Float32Array(this.maxSegments);
    this.segmentsX2 = new Float32Array(this.maxSegments);
    this.segmentsZ2 = new Float32Array(this.maxSegments);

    this.texture = new THREE.DataTexture(
      this.texData,
      this.rayCount,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;

    this.lampUniforms = [];
    for (let i = 0; i < MAX_SHADER_LAMPS; i++) {
      this.lampUniforms.push(new THREE.Vector4(0, 0, 0, 0));
    }

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uRayTex: { value: this.texture },
        uOrigin: { value: new THREE.Vector2(0, 0) },
        uForward: { value: new THREE.Vector2(0, -1) },
        uMaxRadius: { value: this.maxRadius },
        uConeRadius: { value: 15.5 },
        uCloseRadius: { value: 3.1 },
        uConeCosHalf: { value: Math.cos(VISION_DEFAULT_CONE_HALF_ANGLE) },
        uFlashlightOn: { value: 1.0 },
        uYinYangMix: { value: 0.0 },
        uGhostVisionMix: { value: 0.0 },
        uMistBlind: { value: 0.0 },
        uMaskOpacity: { value: 1.0 },
        uTime: { value: 0.0 },
        uLampCount: { value: 0 },
        uLamps: { value: this.lampUniforms },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uRayTex;
        uniform vec2 uOrigin;
        uniform vec2 uForward;
        uniform float uMaxRadius;
        uniform float uConeRadius;
        uniform float uCloseRadius;
        uniform float uConeCosHalf;
        uniform float uFlashlightOn;
        uniform float uYinYangMix;
        uniform float uGhostVisionMix;
        uniform float uMistBlind;
        uniform float uMaskOpacity;
        uniform float uTime;
        uniform int uLampCount;
        uniform vec4 uLamps[${MAX_SHADER_LAMPS}];
        varying vec3 vWorldPos;

        float bayer2(vec2 a) {
          a = floor(a);
          return fract(a.x * 0.5 + a.y * a.y * 0.75);
        }

        float bayer4x4(vec2 p) {
          return bayer2(p * 0.5) * 0.25 + bayer2(p) - 0.46875;
        }

        float decodeRayDist(float u) {
          vec4 texel = texture2D(uRayTex, vec2(u, 0.5));
          return (texel.r * 255.0 * 256.0 + texel.g * 255.0) / 65535.0 * uMaxRadius;
        }

        void main() {
          if (uMaskOpacity < 0.005) discard;

          vec2 rel = vWorldPos.xz - uOrigin;
          float dist = length(rel);
          vec2 dir = dist > 0.001 ? rel / dist : uForward;

          // Map angle in [-PI, PI] -> [0, 1] matching rayCos/raySin table [0, 2PI)
          float ang = atan(rel.y, rel.x);
          float u = fract(ang / 6.28318530718);
          float rayDist = decodeRayDist(u);

          // Tiny wall bleed allowance so the inner face of walls facing the player stays readable
          float unoccluded = 1.0 - smoothstep(rayDist - 0.12, rayDist + 0.55, dist);

          // Close ambient aura around player body
          float closeVis = 1.0 - smoothstep(uCloseRadius * 0.52, uCloseRadius, dist);

          // Directional flashlight cone
          float dotFwd = dot(dir, uForward);
          float coneEdge = smoothstep(uConeCosHalf - 0.14, uConeCosHalf + 0.08, dotFwd);
          float coneRange = 1.0 - smoothstep(uConeRadius * 0.36, uConeRadius, dist);
          float coneVis = coneEdge * coneRange * uFlashlightOn;

          // Combined player visibility gated by 96-ray line of sight
          float playerVis = clamp(max(closeVis, coneVis), 0.0, 1.0) * unoccluded;

          // Illuminated streetlamp safe circles punch through darkness
          float lampVis = 0.0;
          for (int i = 0; i < ${MAX_SHADER_LAMPS}; i++) {
            if (i >= uLampCount) break;
            vec4 lamp = uLamps[i];
            float ld = length(vWorldPos.xz - lamp.xy);
            float lv = 1.0 - smoothstep(lamp.z * 0.42, lamp.z, ld);
            lampVis = max(lampVis, lv * 0.92);
          }

          float vis = clamp(max(playerVis, lampVis), 0.0, 1.0);

          // 4x4 Bayer ordered pixel-retro grit right along shadow penumbra
          float dither = bayer4x4(floor(vWorldPos.xz * 7.5)) * 0.09;
          float shadowMask = clamp(1.0 - vis + dither * (1.0 - abs(vis * 2.0 - 1.0)), 0.0, 1.0);

          // Base Darkwood ink-mist fog: gentle moody dusk outside cone so 540p ground & streets stay crisp
          vec3 fogColor = vec3(0.018, 0.024, 0.036);
          float fogAlpha = mix(0.0, 0.61, shadowMask);

          // Yin-Yang Eye x-ray mode: translucent cyan-gray mist so ghosts behind walls pop out
          if (uYinYangMix > 0.001) {
            vec3 yyColor = vec3(0.07, 0.18, 0.21);
            float yyAlpha = mix(0.0, 0.34, shadowMask);
            fogColor = mix(fogColor, yyColor, uYinYangMix);
            fogAlpha = mix(fogAlpha, yyAlpha, uYinYangMix);
          }

          // Ghost crimson night-vision: no pitch-black dead zone, faint dark crimson veil
          if (uGhostVisionMix > 0.001) {
            vec3 gvColor = vec3(0.18, 0.025, 0.032);
            float pulse = 0.92 + 0.08 * sin(uTime * 2.2);
            float gvAlpha = mix(0.02, 0.24 * pulse, shadowMask);
            fogColor = mix(fogColor, gvColor, uGhostVisionMix);
            fogAlpha = mix(fogAlpha, gvAlpha, uGhostVisionMix);
          }

          // Crimson Mist blind effect: encroaching blood-fog halo
          if (uMistBlind > 0.001) {
            float mistEdge = smoothstep(2.2, 7.8, dist);
            float swirl = 0.85 + 0.15 * sin(vWorldPos.x * 0.7 + uTime * 1.6) * cos(vWorldPos.z * 0.7 - uTime * 1.2);
            vec3 mistCol = vec3(0.28, 0.02, 0.035);
            fogColor = mix(fogColor, mistCol, uMistBlind * mistEdge * 0.75 * swirl);
            fogAlpha = max(fogAlpha, uMistBlind * mistEdge * 0.68);
          }

          gl_FragColor = vec4(fogColor, fogAlpha * uMaskOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
    });

    const geo = new THREE.PlaneGeometry(planeSize, planeSize, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'mp_darkwood_vision_fog';
    // Hug the ground just above roads/puddles (y<=0.075) so buildings, signs & actors stand above fog with zero parallax drift
    this.mesh.position.y = 0.095;
    this.mesh.renderOrder = 12;
    this.mesh.frustumCulled = false;
  }

  private pushSegment(x1: number, z1: number, x2: number, z2: number): void {
    if (this.segmentCount >= this.maxSegments) return;
    const i = this.segmentCount++;
    this.segmentsX1[i] = x1;
    this.segmentsZ1[i] = z1;
    this.segmentsX2[i] = x2;
    this.segmentsZ2[i] = z2;
  }

  public update(input: VisionConeUpdateInput): void {
    const dt = Math.max(0, Math.min(0.1, input.timeSec - this.lastClock));
    this.lastClock = input.timeSec;

    const blend = 1 - Math.exp(-8.5 * (dt > 0 ? dt : 0.016));
    this.smoothYinYang += ((input.yinyangEye ? 1 : 0) - this.smoothYinYang) * blend;
    this.smoothGhostVision += ((input.ghostVision ? 1 : 0) - this.smoothGhostVision) * blend;
    this.smoothMistBlind += (clamp01(input.mistBlindRatio) - this.smoothMistBlind) * blend;

    const ox = input.originX;
    const oz = input.originZ;
    const radiusPad = this.maxRadius + 2.0;

    // Collect nearby occluding segments
    this.segmentCount = 0;
    if (input.aabbs) {
      for (let i = 0; i < input.aabbs.length; i++) {
        const b = input.aabbs[i];
        if (b.blocksVision === false) continue;
        if (
          b.maxX < ox - radiusPad ||
          b.minX > ox + radiusPad ||
          b.maxZ < oz - radiusPad ||
          b.minZ > oz + radiusPad
        ) {
          continue;
        }
        this.pushSegment(b.minX, b.minZ, b.maxX, b.minZ);
        this.pushSegment(b.maxX, b.minZ, b.maxX, b.maxZ);
        this.pushSegment(b.maxX, b.maxZ, b.minX, b.maxZ);
        this.pushSegment(b.minX, b.maxZ, b.minX, b.minZ);
      }
    }
    if (input.extraSegments) {
      for (let i = 0; i < input.extraSegments.length; i++) {
        const s = input.extraSegments[i];
        this.pushSegment(s.x1, s.z1, s.x2, s.z2);
      }
    }

    // Cast 96 rays into collected segments and pack normalized distance as 16-bit hi/lo bytes
    const invMax = 65535 / this.maxRadius;
    for (let r = 0; r < this.rayCount; r++) {
      const dx = this.rayCos[r];
      const dz = this.raySin[r];
      let bestDist = this.maxRadius;
      for (let s = 0; s < this.segmentCount; s++) {
        const hit = intersectRaySegment2D(
          ox,
          oz,
          dx,
          dz,
          this.segmentsX1[s],
          this.segmentsZ1[s],
          this.segmentsX2[s],
          this.segmentsZ2[s],
          bestDist
        );
        if (hit < bestDist) bestDist = hit;
      }
      const packed = Math.max(0, Math.min(65535, Math.round(bestDist * invMax)));
      const base = r * 4;
      this.texData[base] = (packed >> 8) & 0xff;
      this.texData[base + 1] = packed & 0xff;
      this.texData[base + 2] = 0;
      this.texData[base + 3] = 255;
    }
    this.texture.needsUpdate = true;

    // Effective beam & close radii shrink under Crimson Mist blind effect
    const mistScale = 1 - this.smoothMistBlind * 0.56;
    const coneRadius = 18.0 * mistScale;
    const closeRadius = (input.ghostVision ? 10.5 : 4.6) * (1 - this.smoothMistBlind * 0.35);

    const u = this.material.uniforms;
    (u.uOrigin.value as THREE.Vector2).set(ox, oz);
    (u.uForward.value as THREE.Vector2).set(-Math.sin(input.yaw), -Math.cos(input.yaw));
    u.uConeRadius.value = coneRadius;
    u.uCloseRadius.value = closeRadius;
    u.uFlashlightOn.value = input.flashlightOn ? 1.0 : 0.0;
    u.uYinYangMix.value = this.smoothYinYang;
    u.uGhostVisionMix.value = this.smoothGhostVision;
    u.uMistBlind.value = this.smoothMistBlind;
    // Fade in overlay as camera climbs past eye level during the 3.6s ascent
    u.uMaskOpacity.value = clamp01((input.ascendProgress - 0.18) / 0.52);
    u.uTime.value = input.timeSec;

    let lampIdx = 0;
    if (input.safeLamps && input.safeLamps.length > 0) {
      // Pick closest lamps to player so permanent + electrician lamps never get dropped
      const nearby = input.safeLamps
        .filter((l) => Math.abs(l.x - ox) <= 72 && Math.abs(l.z - oz) <= 72)
        .sort((a, b) => {
          const da = (a.x - ox) * (a.x - ox) + (a.z - oz) * (a.z - oz);
          const db = (b.x - ox) * (b.x - ox) + (b.z - oz) * (b.z - oz);
          return da - db;
        });
      for (let i = 0; i < nearby.length && lampIdx < MAX_SHADER_LAMPS; i++) {
        const l = nearby[i];
        this.lampUniforms[lampIdx].set(l.x, l.z, l.radius, 1);
        lampIdx++;
      }
    }
    u.uLampCount.value = lampIdx;

    // Follow player horizontally so the fog plane always spans the visible sandbox
    this.mesh.position.x = ox;
    this.mesh.position.z = oz;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
