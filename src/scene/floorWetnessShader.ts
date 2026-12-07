import * as THREE from 'three';
import type { FloorWetnessProfile } from '../utils/sceneWarmupEngine';

export interface FloorWetnessUniforms {
  uFloorWetness: { value: number };
  uPuddleThreshold: { value: number };
  uDarkenStrength: { value: number };
  uRippleStrength: { value: number };
  uWetTime: { value: number };
  /** 0 = fast 1-octave (low), 1 = balanced 2-octave (medium), 2 = full 3-octave FBM + ripples (high) */
  uWetnessQuality: { value: number };
}

export function createFloorWetnessUniforms(
  profile: FloorWetnessProfile,
  wetnessQuality: 0 | 1 | 2 = 1
): FloorWetnessUniforms {
  return {
    uFloorWetness: { value: profile.wetness },
    uPuddleThreshold: { value: profile.puddleThreshold },
    uDarkenStrength: { value: profile.darkenStrength },
    uRippleStrength: { value: profile.rippleStrength },
    uWetTime: { value: 0 },
    uWetnessQuality: { value: wetnessQuality },
  };
}

export function syncFloorWetnessUniforms(
  uniforms: FloorWetnessUniforms,
  profile: FloorWetnessProfile
): void {
  uniforms.uFloorWetness.value = profile.wetness;
  uniforms.uPuddleThreshold.value = profile.puddleThreshold;
  uniforms.uDarkenStrength.value = profile.darkenStrength;
  uniforms.uRippleStrength.value = profile.rippleStrength;
}

/**
 * Injects seamless world-space FBM wetness & standing puddle PBR shading into a
 * MeshStandardMaterial (terrazzo / rooftop concrete) via Three.js r187 onBeforeCompile.
 *
 * Key physical properties:
 * - Evaluated strictly in continuous world-space XZ (zero UV tile repetition across 35m floors)
 * - Restricted to floor elevation (vWetWorldPos.y < 0.16) so shared concrete materials on
 *   vertical parapets or roof caps never get horizontal puddles
 * - Darkens porous wet stone albedo realistically, flattens granular bump normals to glassy
 *   water mirror planes inside puddles, drops roughness sharply to ~0.07 for crisp flashlight
 *   and ceiling-lamp reflections, and adds subtle animated raindrop ripple glints on 3F & 7F.
 */
export function applyWorldSpaceWetnessShader(
  material: THREE.MeshStandardMaterial,
  uniforms: FloorWetnessUniforms,
  cacheKey: string
): void {
  material.customProgramCacheKey = () => cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFloorWetness = uniforms.uFloorWetness;
    shader.uniforms.uPuddleThreshold = uniforms.uPuddleThreshold;
    shader.uniforms.uDarkenStrength = uniforms.uDarkenStrength;
    shader.uniforms.uRippleStrength = uniforms.uRippleStrength;
    shader.uniforms.uWetTime = uniforms.uWetTime;
    shader.uniforms.uWetnessQuality = uniforms.uWetnessQuality;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWetWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wetLocalPos = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          wetLocalPos = instanceMatrix * wetLocalPos;
        #endif
        vWetWorldPos = ( modelMatrix * wetLocalPos ).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWetWorldPos;
        uniform float uFloorWetness;
        uniform float uPuddleThreshold;
        uniform float uDarkenStrength;
        uniform float uRippleStrength;
        uniform float uWetTime;
        uniform float uWetnessQuality;

        float wetHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float wetValueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = wetHash21(i);
          float b = wetHash21(i + vec2(1.0, 0.0));
          float c = wetHash21(i + vec2(0.0, 1.0));
          float d = wetHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float wetFbm(vec2 p) {
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          float n0 = wetValueNoise(p);
          if (uWetnessQuality < 0.5) {
            return n0;
          }
          p = rot * p * 2.07 + vec2(13.7, 29.1);
          float n1 = wetValueNoise(p);
          if (uWetnessQuality < 1.5) {
            return n0 * 0.68 + n1 * 0.32;
          }
          p = rot * p * 2.07 + vec2(13.7, 29.1);
          float n2 = wetValueNoise(p);
          return n0 * 0.54 + n1 * 0.2592 + n2 * 0.1244;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Floor-elevation mask so shared parapet/concrete materials never form puddles on vertical faces
        float floorPlaneMask = smoothstep(0.16, 0.03, vWetWorldPos.y);
        vec2 wetCoord = vWetWorldPos.xz;
        float combinedWet = 0.0;
        if (floorPlaneMask > 0.002) {
          float macroField = wetFbm(wetCoord * 0.24 + vec2(3.1, -5.4));
          float detailField = uWetnessQuality > 0.5 ? wetValueNoise(wetCoord * 1.15 - vec2(7.2, 2.8)) : macroField;
          combinedWet = macroField * 0.76 + detailField * 0.24;
        }

        // Broad subtle dampness halo + crisp organic standing puddle meniscus
        float dampHalo = smoothstep(uPuddleThreshold - 0.16, uPuddleThreshold + 0.02, combinedWet) * uFloorWetness * floorPlaneMask;
        float puddleCore = smoothstep(uPuddleThreshold, uPuddleThreshold + 0.036, combinedWet) * uFloorWetness * floorPlaneMask;

        // Physically darken wet porous stone & shift slightly cooler inside standing water
        float albedoDarken = dampHalo * uDarkenStrength * 0.45 + puddleCore * uDarkenStrength * 0.68;
        diffuseColor.rgb *= (1.0 - clamp(albedoDarken, 0.0, 0.50));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.91, 0.95, 1.0), puddleCore * 0.48);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Damp concrete slightly lowers roughness; standing puddles drop cleanly to glassy water (~0.092)
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.78, dampHalo * 0.65);
        roughnessFactor = mix(roughnessFactor, 0.092, puddleCore);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Flatten terrazzo bump micro-grain inside standing water so specular highlights stay glassy
        vec3 flatWaterNormal = normalize(vNormal);
        if (uWetnessQuality > 0.5 && uRippleStrength > 0.01 && puddleCore > 0.05) {
          vec2 cellId = floor(wetCoord * 1.35);
          vec2 cellUv = fract(wetCoord * 1.35) - 0.5;
          float rnd = wetHash21(cellId);
          float phase = fract(uWetTime * (0.85 + rnd * 0.45) + rnd * 6.283);
          vec2 rippleOffset = cellUv - (vec2(rnd, fract(rnd * 17.3)) - 0.5) * 0.32;
          float distR = length(rippleOffset);
          float ring = sin((distR - phase * 0.48) * 44.0) * exp(-distR * 8.5) * (1.0 - phase);
          vec2 dir = normalize(rippleOffset + vec2(0.0001));
          vec3 rippleDirView = normalize((viewMatrix * vec4(dir.x, 0.0, dir.y, 0.0)).xyz);
          flatWaterNormal = normalize(flatWaterNormal + rippleDirView * ring * 0.055 * uRippleStrength);
        }
        normal = normalize(mix(normal, flatWaterNormal, puddleCore * 0.92));`
      );
  };
  material.needsUpdate = true;
}
