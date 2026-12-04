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
 * Custom 1999 Chinese Analog-Film Post-Processing ShaderPass:
 * - Fine animated analog film grain (1999 low-light camcorder feel without muddying details)
 * - Radial heart-rate & ghost-gaze RGB chromatic aberration (center stays razor sharp)
 * - Subtle edge lens breathing warp & darkroom vignette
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
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // Rodrigues rotation around the RGB luminance axis: cheap hue rotation.
    vec3 hueRotate(vec3 c, float angle) {
      const vec3 k = vec3(0.57735027);
      float cosA = cos(angle);
      return c * cosA + cross(k, c) * sin(angle) + k * dot(k, c) * (1.0 - cosA);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Subtle optical barrel breathing under extreme panic
      vec2 warpedUv = vUv + centered * r2 * uLensWarp;
      vec2 clampedUv = clamp(warpedUv, vec2(0.001), vec2(0.999));

      // Radial RGB chromatic aberration stronger toward edges, center remains crisp
      float dist = sqrt(r2);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);
      vec2 chromaOffset = dir * uChromaShift * smoothstep(0.08, 0.72, dist);

      float r = texture2D(tDiffuse, clamp(clampedUv + chromaOffset, vec2(0.001), vec2(0.999))).r;
      float g = texture2D(tDiffuse, clampedUv).g;
      float b = texture2D(tDiffuse, clamp(clampedUv - chromaOffset, vec2(0.001), vec2(0.999))).b;
      vec3 color = vec3(r, g, b);

      // Fine 1999 nocturnal film grain (stronger in shadows, avoids blowing out highlights)
      float frameSeed = floor(uTime * 24.0) * 0.173;
      float grain = hash12(gl_FragCoord.xy + vec2(frameSeed * 97.0, frameSeed * 53.0)) - 0.5;
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      float shadowWeight = mix(1.0, 0.42, clamp(luma * 1.4, 0.0, 1.0));
      color += grain * uGrainAmount * shadowWeight;

      // Subtle cool-shadow film tint + optical edge vignette
      float vig = smoothstep(0.32, 0.92, dist);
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
