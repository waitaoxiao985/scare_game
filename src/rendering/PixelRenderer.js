import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uSceneTex;
uniform vec2 uResolution;
uniform vec2 uScreenResolution;
uniform float uTime;
uniform float uColorLevels;
uniform float uDitherStrength;
uniform float uGlitchIntensity;
uniform float uRedTint;
uniform float uScanlineStrength;
uniform float uVignetteStrength;
uniform float uGrainStrength;

varying vec2 vUv;

// Canonical 4x4 Bayer ordered dithering matrix normalized to [-0.46875, +0.46875]
float bayer4x4(vec2 pixelPos) {
  vec2 p = mod(floor(pixelPos), 4.0);
  int x = int(p.x);
  int y = int(p.y);
  float v = 0.0;

  if (y == 0) {
    if (x == 0) v = 0.0;
    else if (x == 1) v = 8.0;
    else if (x == 2) v = 2.0;
    else v = 10.0;
  } else if (y == 1) {
    if (x == 0) v = 12.0;
    else if (x == 1) v = 4.0;
    else if (x == 2) v = 14.0;
    else v = 6.0;
  } else if (y == 2) {
    if (x == 0) v = 3.0;
    else if (x == 1) v = 11.0;
    else if (x == 2) v = 1.0;
    else v = 9.0;
  } else {
    if (x == 0) v = 15.0;
    else if (x == 1) v = 7.0;
    else if (x == 2) v = 13.0;
    else v = 5.0;
  }

  return (v + 0.5) / 16.0 - 0.5;
}

// Fast deterministic hash for film grain & VHS horizontal tearing
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// ACES-inspired filmic curve to keep bright flashlight centers natural
vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec2 snapUv(vec2 uv) {
  vec2 clamped = clamp(uv, vec2(0.0), vec2(0.999999));
  return (floor(clamped * uResolution) + 0.5) / uResolution;
}

void main() {
  vec2 uv = vUv;
  vec2 pixelCoord = floor(uv * uResolution);

  vec3 linearColor;
  float glitch = clamp(uGlitchIntensity, 0.0, 1.0);
  float staticSpark = 0.0;

  if (glitch > 0.001) {
    float tStep = floor(uTime * 24.0);
    float bandY = floor(pixelCoord.y / 6.0);
    float bandRnd = hash12(vec2(bandY, tStep));
    float rowRnd = hash12(vec2(pixelCoord.y, tStep * 1.37));

    // Horizontal VHS tear bursts on selected row bands
    float tearMask = step(1.0 - glitch * 0.62, bandRnd);
    float tearOffset = (bandRnd - 0.5) * 0.18 * glitch * tearMask;
    tearOffset += (rowRnd - 0.5) * 0.025 * glitch * glitch;

    // Occasional subtle vertical jump under extreme sanity glitch
    float vertShift = 0.0;
    if (glitch > 0.45) {
      float jumpRnd = hash12(vec2(floor(pixelCoord.x / 32.0), tStep));
      vertShift = (jumpRnd - 0.5) * 0.025 * step(0.84, jumpRnd) * glitch;
    }

    vec2 baseUv = vec2(fract(uv.x + tearOffset), clamp(uv.y + vertShift, 0.0, 1.0));

    // Pixel-quantized RGB chromatic split
    float rgbShiftPx = max(1.0, floor(glitch * 6.5 + 0.5));
    float rgbShift = rgbShiftPx / uResolution.x;

    float r = texture2D(uSceneTex, snapUv(baseUv + vec2(rgbShift, 0.0))).r;
    float g = texture2D(uSceneTex, snapUv(baseUv)).g;
    float b = texture2D(uSceneTex, snapUv(baseUv - vec2(rgbShift, 0.0))).b;
    linearColor = vec3(r, g, b);

    // Tracking static bar flash
    float staticLine = step(0.965 - glitch * 0.14, rowRnd) * tearMask;
    staticSpark = staticLine * hash12(pixelCoord + tStep) * glitch * 0.35;
  } else {
    linearColor = texture2D(uSceneTex, snapUv(uv)).rgb;
  }

  // Filmic exposure + Linear -> sRGB perceptual space before dithering
  vec3 col = acesToneMap(linearColor * 1.18);
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

  // Subtle 1999 Chinese hallway atmosphere: cold green-teal shadows, aged amber highlights
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 shadowGrade = vec3(0.91, 1.02, 0.95);
  vec3 highlightGrade = vec3(1.05, 0.98, 0.89);
  col *= mix(shadowGrade, highlightGrade, smoothstep(0.06, 0.72, luma));

  // Red-light danger wash (Rule 3 blood-red hallway mode)
  float redTint = clamp(uRedTint, 0.0, 1.0);
  if (redTint > 0.001) {
    float pulse = 0.86 + 0.14 * sin(uTime * 3.8);
    vec3 bloodColor = vec3(
      min(1.0, col.r * 1.28 + luma * 0.24),
      col.g * 0.32,
      col.b * 0.28
    );
    col = mix(col, bloodColor, redTint * 0.85 * pulse);

    // Subtle dark crimson edge suffocation
    vec2 c = uv * 2.0 - 1.0;
    float edge = smoothstep(0.35, 1.35, dot(c, c));
    col += vec3(0.16, 0.01, 0.01) * edge * redTint * pulse;
  }

  // Film grain + glitch tracking sparks (quantized to virtual pixel grid)
  float grainTime = floor(uTime * 18.0);
  float grain = (hash12(pixelCoord + vec2(grainTime * 13.7, grainTime * 7.3)) - 0.5);
  float dynamicGrain = uGrainStrength * (1.0 + glitch * 2.2 + redTint * 0.5);
  col = clamp(col + grain * dynamicGrain + vec3(staticSpark), 0.0, 1.0);

  // Authentic Bayer 4x4 ordered dithering + retro color quantization
  float bayer = bayer4x4(pixelCoord);
  float levels = max(2.0, uColorLevels);
  float steps = levels - 1.0;
  col = clamp(col + (bayer * uDitherStrength) / steps, 0.0, 1.0);
  col = floor(col * steps + 0.5) / steps;

  // Subtle CRT scanlines aligned to virtual pixel rows
  float scanPhase = sin(vUv.y * uResolution.y * 6.2831853);
  float scanMask = 1.0 - uScanlineStrength * (0.5 - 0.5 * scanPhase);
  col *= scanMask;

  // Subtle retro CRT radial vignette
  vec2 centered = vUv * 2.0 - 1.0;
  float distSq = dot(centered, centered);
  float vignette = clamp(1.0 - distSq * uVignetteStrength, 0.16, 1.0);
  col *= vignette;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

/**
 * Low-resolution offscreen retro 3D pixel renderer with Bayer 4x4 ordered dithering,
 * retro color quantization, 1999 cold-green/amber atmospheric grading, CRT scanlines,
 * glitch tear/RGB-split effect, and red-light danger wash.
 */
export class PixelRenderer {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{ width?: number, height?: number }} [options]
   */
  constructor(renderer, { width = 384, height = 216 } = {}) {
    if (!renderer) {
      throw new Error('PixelRenderer requires a valid THREE.WebGLRenderer instance.');
    }

    this.renderer = renderer;
    this.width = Math.max(16, Math.round(width));
    this.height = Math.max(16, Math.round(height));
    this.elapsedTime = 0;

    // Prefer HalfFloatType on WebGL2 when color-renderable so dark hallway gradients
    // retain smooth precision before linear->sRGB Bayer dithering; otherwise fallback safely.
    const canHalfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));

    this.renderTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.renderTarget.texture.generateMipmaps = false;
    this.renderTarget.texture.minFilter = THREE.NearestFilter;
    this.renderTarget.texture.magFilter = THREE.NearestFilter;

    // Fullscreen post-processing pass
    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const drawSize = new THREE.Vector2();
    renderer.getSize(drawSize);

    this.postMaterial = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSceneTex: { value: this.renderTarget.texture },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uScreenResolution: {
          value: new THREE.Vector2(Math.max(1, drawSize.x), Math.max(1, drawSize.y)),
        },
        uTime: { value: 0 },
        uColorLevels: { value: 20.0 },
        uDitherStrength: { value: 0.85 },
        uGlitchIntensity: { value: 0.0 },
        uRedTint: { value: 0.0 },
        uScanlineStrength: { value: 0.11 },
        uVignetteStrength: { value: 0.36 },
        uGrainStrength: { value: 0.032 },
      },
    });

    this.quadGeometry = new THREE.PlaneGeometry(2, 2);
    this.quadMesh = new THREE.Mesh(this.quadGeometry, this.postMaterial);
    this.quadMesh.frustumCulled = false;
    this.postScene.add(this.quadMesh);
  }

  /**
   * Renders the 3D scene into the low-res target and presents the dithered post-process pass.
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   * @param {number} [dt=0]
   */
  render(scene, camera, dt = 0) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.elapsedTime += safeDt;
    this.postMaterial.uniforms.uTime.value = this.elapsedTime;

    const prevTarget = this.renderer.getRenderTarget();

    // Pass 1: Render 3D scene to low-resolution offscreen render target
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.clear(true, true, true);
    this.renderer.render(scene, camera);

    // Pass 2: Fullscreen Bayer-dithered pixel post-process to screen
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.render(this.postScene, this.postCamera);
  }

  /**
   * Updates output canvas size without altering the low-res virtual pixel target.
   * @param {number} winW
   * @param {number} winH
   */
  setSize(winW, winH) {
    const w = Math.max(1, Math.floor(winW));
    const h = Math.max(1, Math.floor(winH));
    this.renderer.setSize(w, h);
    this.postMaterial.uniforms.uScreenResolution.value.set(w, h);
  }

  /**
   * Sets sanity glitch / VHS tear / RGB split intensity in [0, 1].
   * @param {number} v
   */
  setGlitch(v) {
    const clamped = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    this.postMaterial.uniforms.uGlitchIntensity.value = clamped;
  }

  /**
   * Sets red-light danger wash intensity in [0, 1].
   * @param {number} v
   */
  setRedTint(v) {
    const clamped = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    this.postMaterial.uniforms.uRedTint.value = clamped;
  }

  /**
   * Resizes the internal low-res render target (e.g. 384x216, 320x180, 480x270).
   * @param {number} w
   * @param {number} h
   */
  setPixelResolution(w, h) {
    const nextW = Math.max(16, Math.round(w));
    const nextH = Math.max(16, Math.round(h));
    if (nextW === this.width && nextH === this.height) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    this.renderTarget.setSize(this.width, this.height);
    this.postMaterial.uniforms.uResolution.value.set(this.width, this.height);
  }

  /**
   * Optional helper to adjust color quantization levels per channel.
   * @param {number} levels
   */
  setColorLevels(levels) {
    const clamped = Number.isFinite(levels) ? Math.max(2, Math.min(64, levels)) : 20;
    this.postMaterial.uniforms.uColorLevels.value = clamped;
  }

  /**
   * Cleans up all GPU resources owned by PixelRenderer.
   */
  dispose() {
    this.postScene.remove(this.quadMesh);
    this.quadGeometry.dispose();
    this.postMaterial.dispose();
    this.renderTarget.dispose();
  }
}
