/**
 * @module chenMoFpArms
 * Loads and animates Chen Mo's first-person arms viewmodel (`public/models/char_chenmo_fp_arms.glb`)
 * directly in camera space (`origin = (0,0,0)`, forward `-Z`), aligned with the existing 1999
 * handheld iron-shell flashlight beam & volumetric cones.
 *
 * Keeps `castShadow = false` / `receiveShadow = false` on viewmodel meshes so zero shadow shader
 * variants recompile at runtime, and exposes `clipboardNode` / `flashlightNode` / `applyVariantTexture`
 * for future multiplayer & wardrobe customization.
 */

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  FP_ARMS_REQUIRED_CLIPS,
  type FpArmsClipName,
  type FpArmsLocomotionClip,
  type FpArmsOneShotAction,
} from '../utils/fpArmsEngine';
import { disposeObjectTree } from './interiorProps';

export interface ChenMoFpArmsRig {
  /** Camera-space root group mounted directly onto `camera`. */
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  /** World-tracked lens tip anchor inside `flashlight_right` (beam emits from here). */
  lensAnchor: THREE.Object3D;
  flashlightNode: THREE.Object3D | null;
  clipboardNode: THREE.Object3D | null;
  mixer: THREE.AnimationMixer;
  availableClips: readonly FpArmsClipName[];
  /** Switches base locomotion loop (`idle` / `walk` / `run`) when no one-shot is playing. */
  setLocomotion: (clip: FpArmsLocomotionClip) => void;
  /** Plays a one-shot action (`sign` / `knock` / `pull_breaker` / `flashlight_on`). */
  playOneShot: (action: FpArmsOneShotAction) => boolean;
  /** True when a one-shot clip is still running. */
  isOneShotActive: () => boolean;
  /** Consumes the one-shot completion flag once per completed action. */
  consumeOneShotFinished: () => boolean;
  /** Samples a clip during boot warmup without leaving state dirty. */
  warmupSampleAllClips: () => void;
  /** Advances skeletal animation and subtle lens-on reflection response. */
  update: (
    dt: number,
    flashIntensityScale: number,
    flashColor: THREE.Color,
    flashOn: boolean
  ) => void;
  setClipboardVisible: (visible: boolean) => void;
  setFlashlightVisible: (visible: boolean) => void;
  applyVariantTexture: (texture: THREE.Texture) => void;
  dispose: () => void;
}

const DEFAULT_FP_ARMS_URL = './models/char_chenmo_fp_arms.glb';

export async function loadChenMoFpArmsRig(
  url = DEFAULT_FP_ARMS_URL
): Promise<ChenMoFpArmsRig | null> {
  if (typeof window === 'undefined') return null;

  let gltf: GLTF;
  try {
    const { createConfiguredGltfLoader } = await import('./gltfLoaderFactory');
    const loader = await createConfiguredGltfLoader();
    if (!loader) return null;
    gltf = await loader.loadAsync(url);
  } catch (error) {
    console.warn('[chenMoFpArms] GLB load failed, keeping procedural flashlight fallback:', error);
    return null;
  }

  const group = new THREE.Group();
  group.name = 'ChenMoFpArmsRig';
  const modelRoot = gltf.scene;
  group.add(modelRoot);

  const variantMaterials: THREE.MeshStandardMaterial[] = [];
  const lensAccentMaterials: THREE.MeshStandardMaterial[] = [];

  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Hide stray Blender bone-shape helper (`Icosphere`) if present in exported GLB
    if (/^icosphere/i.test(mesh.name)) {
      mesh.visible = false;
      return;
    }
    mesh.castShadow = false;
    mesh.userData.noShadowCast = true;
    mesh.receiveShadow = false;
    // Skinned viewmodel bounds come from bind pose; keep frustumCulled=false so raised
    // animations (knock / pull_breaker / sign) never pop out at screen edges.
    mesh.frustumCulled = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial | undefined;
      if (!mat || !mat.isMeshStandardMaterial) continue;
      mat.envMapIntensity = 1.25;
      // Keep zero baseline emissive so dark corridors stay genuinely pitch-dark when torch is off
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
      variantMaterials.push(mat);
      const lowerName = (mat.name || mesh.name || '').toLowerCase();
      if (lowerName.includes('lens') || lowerName.includes('glass') || lowerName.includes('bezel')) {
        lensAccentMaterials.push(mat);
      }
      mat.needsUpdate = true;
    }
  });

  const flashlightNode = modelRoot.getObjectByName('flashlight_right') ?? null;
  const clipboardNode = modelRoot.getObjectByName('clipboard_left') ?? null;

  let lensAnchor = modelRoot.getObjectByName('flashlight_lens_anchor') ?? null;
  if (!lensAnchor) {
    lensAnchor = new THREE.Object3D();
    lensAnchor.name = 'flashlight_lens_anchor_fallback';
    if (flashlightNode) {
      lensAnchor.position.set(0, 0.107, 0);
      flashlightNode.add(lensAnchor);
    } else {
      lensAnchor.position.set(0.195, -0.092, -0.335);
      group.add(lensAnchor);
    }
  }

  // Subtle physical glowing bulb cap seated inside the flashlight lens tip ONLY when torch is ON
  // (matches the incandescent tungsten lens read of the legacy procedural flashlight without glowing when off).
  const lensGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffe8ba,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const lensGlowMesh = new THREE.Mesh(new THREE.CircleGeometry(0.017, 14), lensGlowMat);
  lensGlowMesh.position.set(0, 0.002, 0);
  lensGlowMesh.rotation.x = -Math.PI / 2;
  lensGlowMesh.frustumCulled = false;
  lensGlowMesh.castShadow = false;
  lensGlowMesh.userData.noShadowCast = true;
  lensAnchor.add(lensGlowMesh);

  const mixer = new THREE.AnimationMixer(modelRoot);
  const actions = new Map<FpArmsClipName, THREE.AnimationAction>();
  const availableClips: FpArmsClipName[] = [];

  for (const clip of gltf.animations) {
    const name = clip.name as FpArmsClipName;
    if (!FP_ARMS_REQUIRED_CLIPS.includes(name)) continue;
    const action = mixer.clipAction(clip);
    const isLoop = name === 'idle' || name === 'walk' || name === 'run';
    action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
    action.clampWhenFinished = false;
    action.enabled = true;
    actions.set(name, action);
    availableClips.push(name);
  }

  let currentLoco: FpArmsLocomotionClip = 'idle';
  let activeOneShot: FpArmsOneShotAction | null = null;
  let oneShotFinishedFlag = false;

  const startLocoAction = (next: FpArmsLocomotionClip, fadeSec = 0.22) => {
    const nextAction = actions.get(next);
    if (!nextAction) return;
    const prevAction = actions.get(currentLoco);
    currentLoco = next;
    if (activeOneShot) return;

    // Preserve normalized gait phase across walk <-> run transitions so hands smoothly
    // modulate swing cadence instead of snapping abruptly back to frame 0.
    let syncedPhaseTime = 0;
    if (
      prevAction &&
      prevAction !== nextAction &&
      (next === 'walk' || next === 'run') &&
      prevAction.getClip().duration > 0.05 &&
      nextAction.getClip().duration > 0.05
    ) {
      const prevNorm =
        ((prevAction.time % prevAction.getClip().duration) + prevAction.getClip().duration) %
        prevAction.getClip().duration /
        prevAction.getClip().duration;
      syncedPhaseTime = prevNorm * nextAction.getClip().duration;
    }

    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(1).setEffectiveWeight(1);
    nextAction.time = syncedPhaseTime;
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, false);
    }
  };

  // Start immediately on `idle`
  const idleAction = actions.get('idle');
  if (idleAction) {
    idleAction.reset().setEffectiveWeight(1).play();
    mixer.update(0.016);
  }

  const onMixerFinished = (evt: { action: THREE.AnimationAction }) => {
    if (!activeOneShot) return;
    const finishedAction = actions.get(activeOneShot);
    if (evt.action !== finishedAction) return;
    activeOneShot = null;
    oneShotFinishedFlag = true;
    const locoAction = actions.get(currentLoco) ?? actions.get('idle');
    if (locoAction) {
      locoAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      finishedAction.crossFadeTo(locoAction, 0.14, false);
    }
  };
  mixer.addEventListener('finished', onMixerFinished);

  const setLocomotion = (clip: FpArmsLocomotionClip) => {
    if (clip === currentLoco) return;
    if (activeOneShot) {
      currentLoco = clip;
      return;
    }
    startLocoAction(clip, 0.22);
  };

  const playOneShot = (actionName: FpArmsOneShotAction): boolean => {
    const nextAction = actions.get(actionName);
    if (!nextAction) return false;

    const prevAction = activeOneShot
      ? actions.get(activeOneShot)
      : actions.get(currentLoco);

    activeOneShot = actionName;
    oneShotFinishedFlag = false;

    nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, 0.08, false);
    }
    return true;
  };

  const warmupSampleAllClips = () => {
    // Sample one representative one-shot action during boot warmup so SkinnedMesh uniforms &
    // AnimationMixer property bindings are pre-allocated before gameplay begins.
    const knock = actions.get('knock');
    if (knock) {
      knock.reset().setEffectiveWeight(1).play();
      mixer.update(0.05);
      knock.stop();
    }
    activeOneShot = null;
    oneShotFinishedFlag = false;
    currentLoco = 'idle';
    const idle = actions.get('idle');
    if (idle) {
      idle.reset().setEffectiveWeight(1).play();
      mixer.update(0.016);
    }
  };

  const update = (
    dt: number,
    flashIntensityScale: number,
    flashColor: THREE.Color,
    flashOn: boolean
  ) => {
    if (dt > 0) {
      mixer.update(Math.min(0.1, dt));
    }
    const glow = flashOn ? Math.max(0, Math.min(1, flashIntensityScale)) : 0;
    lensGlowMat.opacity = glow * 0.72;
    lensGlowMat.color.copy(flashColor);
    lensGlowMesh.visible = glow > 0.02;
    // Gentle non-blooming bounce read on sleeves, hands, iron barrel & clipboard when torch is ON
    const targetEnvIntensity = 1.05 + glow * 0.75;
    for (let i = 0; i < variantMaterials.length; i++) {
      variantMaterials[i].envMapIntensity = targetEnvIntensity;
    }
    for (let i = 0; i < lensAccentMaterials.length; i++) {
      const m = lensAccentMaterials[i];
      m.emissive.copy(flashColor);
      m.emissiveIntensity = glow * 0.35;
    }
  };

  const setClipboardVisible = (visible: boolean) => {
    if (clipboardNode) clipboardNode.visible = visible;
  };

  const setFlashlightVisible = (visible: boolean) => {
    if (flashlightNode) flashlightNode.visible = visible;
  };

  const applyVariantTexture = (texture: THREE.Texture) => {
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < variantMaterials.length; i++) {
      if (variantMaterials[i].map) {
        variantMaterials[i].map = texture;
        variantMaterials[i].needsUpdate = true;
      }
    }
  };

  const dispose = () => {
    mixer.removeEventListener('finished', onMixerFinished);
    mixer.stopAllAction();
    mixer.uncacheRoot(modelRoot);
    disposeObjectTree(group);
  };

  return {
    group,
    modelRoot,
    lensAnchor,
    flashlightNode,
    clipboardNode,
    mixer,
    availableClips,
    setLocomotion,
    playOneShot,
    isOneShotActive: () => activeOneShot !== null,
    consumeOneShotFinished: () => {
      if (!oneShotFinishedFlag) return false;
      oneShotFinishedFlag = false;
      return true;
    },
    warmupSampleAllClips,
    update,
    setClipboardVisible,
    setFlashlightVisible,
    applyVariantTexture,
    dispose,
  };
}
