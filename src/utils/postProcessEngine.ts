import * as THREE from 'three';

export interface HorrorPostInput {
  /** 0..1 normalized heartbeat tension (58..196 BPM) */
  heartbeatTension: number;
  /** 0..1 direct gaze intensity on the pale ghost */
  ghostGazeIntensity: number;
  /** 0..1 flashlight beam hit intensity on the ghost */
  beamHitIntensity: number;
  /** 0..1 active sudden horror trigger envelope */
  triggerIntensity: number;
  /** 0..1 low-battery (<15%) warning severity */
  lowBatterySeverity: number;
  /** 0..1 cardiac overload countdown ratio (>=180 BPM / 5s) */
  cardiacOverloadRatio: number;
}

export interface HorrorPostParams {
  /** Subtle Bloom glow strength for corridor lamps, meter LEDs & electrical arcs */
  bloomStrength: number;
  /** Bloom spread radius */
  bloomRadius: number;
  /** Luminance threshold for selective optical bloom */
  bloomThreshold: number;
  /** 1999 analog film grain amplitude [0.025..0.11] */
  grainAmount: number;
  /** Radial RGB chromatic aberration offset [0.0008..0.0115] */
  chromaShift: number;
  /** Subtle edge vignette darkness [0.22..0.62] */
  vignetteStrength: number;
  /** Subtle barrel/breathing lens warp under extreme panic [0..0.045] */
  lensWarp: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * Pure deterministic mapping from gameplay dread signals to 1999 analog-film post-processing uniforms.
 * Keeps resting exploration crisp with subtle film grain, while escalating RGB chromatic aberration,
 * lens breathing warp, and optical bloom as heart rate approaches 180+ BPM or player stares at the ghost.
 */
export function computeHorrorPostParams(input: HorrorPostInput): HorrorPostParams {
  const tension = clamp01(input.heartbeatTension);
  const gaze = clamp01(input.ghostGazeIntensity);
  const beamHit = clamp01(input.beamHitIntensity);
  const trigger = clamp01(input.triggerIntensity);
  const lowBat = clamp01(input.lowBatterySeverity);
  const overload = clamp01(input.cardiacOverloadRatio);

  // Escalate chromatic aberration sharply once tension > 0.35 or during direct ghost gaze/triggers
  const panicCurve = Math.max(0, (tension - 0.32) / 0.68);
  const panicSq = panicCurve * panicCurve;

  const bloomStrength = Math.min(
    0.72,
    0.34 + trigger * 0.24 + lowBat * 0.08 + beamHit * 0.06
  );
  const bloomRadius = 0.44 + trigger * 0.14;
  const bloomThreshold = Math.max(0.68, 0.84 - trigger * 0.12);

  const grainAmount = Math.min(
    0.115,
    0.032 + tension * 0.028 + gaze * 0.024 + lowBat * 0.014 + overload * 0.022
  );

  const chromaShift = Math.min(
    0.012,
    0.0009 + panicSq * 0.0052 + gaze * 0.0032 + trigger * 0.0028 + overload * 0.0024
  );

  const vignetteStrength = Math.min(
    0.64,
    0.24 + tension * 0.16 + gaze * 0.1 + overload * 0.14
  );

  const lensWarp = Math.min(
    0.042,
    panicSq * 0.016 + gaze * 0.012 + overload * 0.014
  );

  return {
    bloomStrength: Number(bloomStrength.toFixed(4)),
    bloomRadius: Number(bloomRadius.toFixed(4)),
    bloomThreshold: Number(bloomThreshold.toFixed(4)),
    grainAmount: Number(grainAmount.toFixed(4)),
    chromaShift: Number(chromaShift.toFixed(5)),
    vignetteStrength: Number(vignetteStrength.toFixed(4)),
    lensWarp: Number(lensWarp.toFixed(5)),
  };
}

/**
 * Custom 1999 Chinese Analog-Film + Buckshot-Style 270p Pixel-Retro VHS ShaderPass:
 * - Restrained CRT glass corner curvature with deep tube bezel mask
 * - 480x270 pixel-grid sampling, crisp pixel-aligned VHS head-switching noise & tracking tears
 * - High-contrast crushed shadow floor + bold 4x4 Bayer checkerboard dithering + 12-level quantization
 * - Fine animated analog film grain, radial RGB chromatic aberration & darkness hallucination grade
 */
export const ANALOG_HORROR_FILM_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrainAmount: { value: 0.034 },
    uChromaShift: { value: 0.001 },
    uVignetteStrength: { value: 0.26 },
    uLensWarp: { value: 0.0 },
    // Darkness-hallucination color grade (replaces the old full-screen CSS filter).
    uHallucMix: { value: 0 },
    uHallucHue: { value: 0 },
    uHallucSat: { value: 1 },
    uHallucContrast: { value: 1 },
    uHallucBright: { value: 1 },
    uHallucInvert: { value: 0 },
    uHallucTint: { value: new THREE.Color(0x000000) },
    uHallucTintAmount: { value: 0 },
    // Buckshot-style 270p VHS pixel-retro uniforms (shared by corridor & reality desk)
    uPixelEnabled: { value: 1.0 },
    uPixelResolution: { value: new THREE.Vector2(480, 270) },
    uColorLevels: { value: 12.0 },
    uDitherStrength: { value: 1.02 },
    uVhsTracking: { value: 0.12 },
    uScanlineStrength: { value: 0.13 },
    uCrtCurvature: { value: 0.048 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrainAmount;
    uniform float uChromaShift;
    uniform float uVignetteStrength;
    uniform float uLensWarp;
    uniform float uHallucMix;
    uniform float uHallucHue;
    uniform float uHallucSat;
    uniform float uHallucContrast;
    uniform float uHallucBright;
    uniform float uHallucInvert;
    uniform vec3 uHallucTint;
    uniform float uHallucTintAmount;
    uniform float uPixelEnabled;
    uniform vec2 uPixelResolution;
    uniform float uColorLevels;
    uniform float uDitherStrength;
    uniform float uVhsTracking;
    uniform float uScanlineStrength;
    uniform float uCrtCurvature;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Branchless 4x4 Bayer ordered dithering in [-0.46875, +0.46875] (GLSL ES 1.00/3.00 safe).
    float bayer2(vec2 a) {
      a = floor(a);
      return fract(a.x * 0.5 + a.y * a.y * 0.75);
    }

    float bayer4x4(vec2 pixelCoord) {
      vec2 p = floor(pixelCoord);
      return bayer2(p * 0.5) * 0.25 + bayer2(p) - 0.46875;
    }

    // Rodrigues rotation around the RGB luminance axis: cheap hue rotation.
    vec3 hueRotate(vec3 c, float angle) {
      const vec3 k = vec3(0.57735027);
      float cosA = cos(angle);
      return c * cosA + cross(k, c) * sin(angle) + k * dot(k, c) * (1.0 - cosA);
    }

    void main() {
      // 1. Restrained CRT corner curvature + deep ink-black tube bezel mask outside [0, 1]
      vec2 crtUv = vUv;
      if (uCrtCurvature > 0.0001) {
        vec2 dc = (vUv - 0.5) * 2.0;
        vec2 dcSq = dc * dc;
        dc.x *= 1.0 + dcSq.y * uCrtCurvature;
        dc.y *= 1.0 + dcSq.x * uCrtCurvature * 1.15;
        crtUv = dc * 0.5 + 0.5;
      }

      if (crtUv.x < 0.0 || crtUv.x > 1.0 || crtUv.y < 0.0 || crtUv.y > 1.0) {
        gl_FragColor = vec4(0.004, 0.005, 0.004, 1.0);
        return;
      }

      vec2 edgeAbs = abs(crtUv - 0.5) * 2.0;
      float tubeEdge = smoothstep(1.0, 0.964, max(edgeAbs.x, edgeAbs.y));

      vec2 centered = crtUv - 0.5;
      float r2 = dot(centered, centered);

      // Subtle optical barrel breathing under extreme panic
      vec2 sampleUv = crtUv + centered * r2 * uLensWarp;

      vec2 pixRes = max(uPixelResolution, vec2(64.0));
      vec2 pixGrid = floor(crtUv * pixRes);
      float headBand = 0.0;
      float headSpark = 0.0;
      float trackHighlight = 0.0;

      // 2. 270p VHS pixel-grid snapping, crisp bottom head-switching strip & tracking tear
      if (uPixelEnabled > 0.5) {
        float rowId = pixGrid.y;
        float tapeTick = floor(uTime * 18.0);

        // Crisp pixel-aligned bottom VHS head-switching tear strip (crtUv.y < 0.028 ~ 7 rows at 270p)
        if (crtUv.y < 0.028) {
          headBand = 1.0 - smoothstep(0.0, 0.028, crtUv.y);
          float rowRand = hash12(vec2(rowId * 1.37, tapeTick));
          float headPixels = floor((rowRand - 0.5) * headBand * (5.5 + uVhsTracking * 10.0) + 0.5);
          sampleUv.x += headPixels / pixRes.x;
          headSpark = hash12(vec2(pixGrid.x, rowId + tapeTick * 17.0));
        }

        // Occasional integer-pixel VHS tracking interference band driven by uVhsTracking
        float trackCenter = fract(uTime * (0.11 + uVhsTracking * 0.18));
        float bandDist = abs(crtUv.y - trackCenter);
        float bandMask = smoothstep(0.042 + uVhsTracking * 0.052, 0.0, bandDist);
        float lineJitter = hash12(vec2(rowId * 0.73, floor(uTime * 24.0))) - 0.5;
        float tearGate = step(
          0.91 - uVhsTracking * 0.38,
          hash12(vec2(floor(rowId * 0.35), floor(uTime * 15.0)))
        );
        float shiftPx = floor(
          (bandMask * lineJitter * 3.2 + tearGate * lineJitter * 7.5) * uVhsTracking + 0.5
        );
        sampleUv.x += shiftPx / pixRes.x;
        trackHighlight = (bandMask * 0.45 + tearGate * 0.55) * uVhsTracking;

        // Quantize UV to razor-sharp low-res pixel centers
        sampleUv = (floor(sampleUv * pixRes) + 0.5) / pixRes;
      }

      vec2 clampedUv = clamp(sampleUv, vec2(0.001), vec2(0.999));

      // Radial RGB chromatic aberration stronger toward edges, center remains crisp
      float dist = sqrt(r2);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
      vec2 chromaOffset = dir * uChromaShift * smoothstep(0.08, 0.72, dist);
      if (uPixelEnabled > 0.5) {
        // Snap chroma shift to integer low-res pixels so 270p stays crunchy, never blurry
        chromaOffset = floor(chromaOffset * pixRes + 0.5) / pixRes;
      }

      float r = texture2D(tDiffuse, clamp(clampedUv + chromaOffset, vec2(0.001), vec2(0.999))).r;
      float g = texture2D(tDiffuse, clampedUv).g;
      float b = texture2D(tDiffuse, clamp(clampedUv - chromaOffset, vec2(0.001), vec2(0.999))).b;
      vec3 color = vec3(r, g, b);

      // Fine 1999 nocturnal film grain (stronger in shadows, avoids blowing out highlights)
      float frameSeed = floor(uTime * 24.0) * 0.173;
      vec2 grainCoord = uPixelEnabled > 0.5 ? pixGrid : gl_FragCoord.xy;
      float grain = hash12(grainCoord + vec2(frameSeed * 97.0, frameSeed * 53.0)) - 0.5;
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      float shadowWeight = mix(1.0, 0.42, clamp(luma * 1.4, 0.0, 1.0));
      color += grain * uGrainAmount * shadowWeight;

      // Optical edge vignette
      float vig = smoothstep(0.30, 0.92, dist);
      color *= 1.0 - vig * uVignetteStrength;

      // Darkness-hallucination grade (in-shader, zero DOM compositing cost)
      if (uHallucMix > 0.001) {
        vec3 h = color;
        h = mix(h, 1.0 - h, uHallucInvert);
        h = hueRotate(h, uHallucHue);
        float hLuma = dot(h, vec3(0.299, 0.587, 0.114));
        h = mix(vec3(hLuma), h, uHallucSat);
        h = (h - 0.5) * uHallucContrast + 0.5;
        h *= uHallucBright;
        h = mix(h, uHallucTint, uHallucTintAmount);
        color = mix(color, h, uHallucMix);
      }

      // 3. Buckshot-style high-contrast dark crush + bold 4x4 Bayer checkerboard dithering + coarse quantization
      if (uPixelEnabled > 0.5) {
        // Crush murky shadow floor to deep ink-black while punching flashlight/lamp falloff contrast
        float preLuma = dot(color, vec3(0.299, 0.587, 0.114));
        float shadowCrush = smoothstep(0.012, 0.068, preLuma);
        color *= mix(0.28, 1.0, shadowCrush);
        color = clamp((color - 0.018) * 1.09 + 0.014, 0.0, 1.0);

        // Crisp pixel-locked VHS head-switching snow & tracking static
        if (headBand > 0.001) {
          float snowMix = headBand * (0.18 + uVhsTracking * 0.26) * smoothstep(0.42, 0.92, headSpark);
          color = mix(color, vec3(0.62, 0.65, 0.60), snowMix);
        }
        if (trackHighlight > 0.08) {
          float staticDot = hash12(grainCoord + vec2(frameSeed * 31.0, frameSeed * 71.0));
          color += vec3(0.09, 0.10, 0.09) * trackHighlight * step(0.74, staticDot);
        }

        float levels = max(4.0, uColorLevels);
        float ditherLuma = dot(color, vec3(0.299, 0.587, 0.114));
        // Bold checkerboard Bayer spread spanning a full quantization step across lamp & flashlight gradients
        float ditherAmp =
          (uDitherStrength / levels) * mix(1.24, 0.92, smoothstep(0.24, 0.86, ditherLuma));
        float bayer = bayer4x4(pixGrid);
        color = floor(clamp(color + bayer * ditherAmp, 0.0, 1.0) * levels + 0.5) / levels;

        // Pixel-row aligned alternating CRT scanlines (Nyquist-safe at 270p 1:1 buffer & upscaled canvases)
        float scanlineMask = 0.5 - 0.5 * cos((crtUv.y * pixRes.y - 0.5) * 3.14159265);
        color *= 1.0 - scanlineMask * uScanlineStrength;
      }

      // Deep bevel falloff into the outer CRT tube bezel
      if (uCrtCurvature > 0.0001) {
        color *= mix(0.24, 1.0, tubeEdge);
      }

      gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    }
  `,
};

/**
 * Creates a soft additive volumetric flashlight cone ShaderMaterial.
 * Uses view-angle Fresnel edge softening + smooth longitudinal distance fade + subtle dust shimmer
 * so the handheld beam cuts through the dark corridor air without ever looking like a hard polygon.
 */
export function createVolumetricBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.095 },
      uColor: { value: new THREE.Color(0xffe6b8) },
      // 天花板高度：室内 3.2m。锥面与天花板掠射相交时会形成一圈硬边亮弧，
      // 用世界高度软淡出消除；天台设成极大值即自动关闭。
      uCeilingY: { value: 3.2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uCeilingY;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;

      void main() {
        // vUv.y = 1 right at the 3D flashlight glass lens, 0 at far open mouth
        float nearFade = smoothstep(1.0, 0.972, vUv.y);
        float farFade = pow(smoothstep(0.02, 0.96, vUv.y), 2.35);
        // Extra luminous density right as the beam pours out of the parabolic bezel
        float nozzleBoost = 1.0 + 0.72 * smoothstep(0.76, 0.975, vUv.y);

        // Pure Fresnel edge falloff -> zero hard polygon silhouette along cone edges
        float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edgeSoft = pow(facing, 2.35);

        // 天花板 / 地面掠射软淡出：消除锥面被平面切出的硬边亮弧
        float ceilingFade = 1.0 - smoothstep(uCeilingY - 0.55, uCeilingY - 0.04, vWorldPos.y);
        float floorFade = smoothstep(0.12, 0.62, vWorldPos.y);

        // Subtle drifting corridor dust motes catching light inside the cone
        float dustWave =
          0.86 +
          0.09 * sin(vUv.y * 20.0 - uTime * 0.75 + vUv.x * 12.566) +
          0.05 * sin(vUv.y * 35.0 + uTime * 0.45 - vUv.x * 18.849);

        float alpha = nearFade * farFade * nozzleBoost * edgeSoft * dustWave
                    * ceilingFade * floorFade * uOpacity;
        if (alpha < 0.001) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}
