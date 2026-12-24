/**
 * @module chenMoFpLegs
 * Loads and animates Chen Mo's first-person lower-body rig (`public/models/char_chenmo_fp_legs.glb`)
 * in world space (`y = 0`, glTF forward `+Z`, rotated by `bodyYaw + Math.PI` in `Corridor3DScene`
 * to align with Three.js camera forward `-Z`).
 *
 * Keeps `castShadow = false` / `receiveShadow = false` / `frustumCulled = false` on all meshes so
 * zero shadow shader variants recompile at runtime and the lower body never self-shadows or pops
 * out at steep downward pitch angles.
 */

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  FP_LEGS_REQUIRED_CLIPS,
  type FpLegsClipName,
  type FpLegsLocomotionClip,
} from '../utils/fpLegsEngine';
import { disposeObjectTree } from './interiorProps';

export interface ChenMoFpLegsRig {
  /** World-space root group mounted directly onto `scene` (never `camera`). */
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  availableClips: readonly FpLegsClipName[];
  /** Switches or updates locomotion loop (`idle` / `walk` / `run`), supporting negative `timeScale` for reverse walking. */
  setLocomotion: (clip: FpLegsLocomotionClip, timeScale?: number) => void;
  /** Plays the one-shot `stomp` clip and smoothly crossFades back to current locomotion when finished. */
  playStomp: () => boolean;
  /** True while the `stomp` one-shot clip is actively playing. */
  isStompActive: () => boolean;
  /** Current effective clip name (`stomp` while stomping, otherwise current locomotion clip). */
  getActiveClip: () => FpLegsClipName;
  /** Samples `stomp` and `walk` during boot warmup before Stage 4 shader precompilation, then resets to `idle`. */
  warmupSampleAllClips: () => void;
  /** Advances skeletal animation mixer. */
  update: (dt: number) => void;
  /** Hot-swaps diffuse texture across cloth/shoe materials for future outfit variants. */
  applyVariantTexture: (texture: THREE.Texture) => void;
  dispose: () => void;
}

const DEFAULT_FP_LEGS_URL = './models/char_chenmo_fp_legs.glb';

export async function loadChenMoFpLegsRig(
  url = DEFAULT_FP_LEGS_URL
): Promise<ChenMoFpLegsRig | null> {
  if (typeof window === 'undefined') return null;

  let gltf: GLTF;
  try {
    const { createConfiguredGltfLoader } = await import('./gltfLoaderFactory');
    const loader = await createConfiguredGltfLoader();
    if (!loader) return null;
    gltf = await loader.loadAsync(url);
  } catch (error) {
    console.warn('[chenMoFpLegs] GLB load failed, skipping first-person legs rig:', error);
    return null;
  }

  const group = new THREE.Group();
  group.name = 'ChenMoFpLegsRig';
  const modelRoot = gltf.scene;
  group.add(modelRoot);

  const variantMaterials: THREE.MeshStandardMaterial[] = [];

  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.userData.noShadowCast = true;
    mesh.receiveShadow = false;
    // Skinned bounds come from bind pose; keep frustumCulled=false so looking straight down
    // or mid-stride / mid-stomp never culls the legs out of the viewport.
    mesh.frustumCulled = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial | undefined;
      if (!mat || !mat.isMeshStandardMaterial) continue;
      const lowerName = (mat.name || mesh.name || '').toLowerCase();
      const isShoe =
        lowerName.includes('shoe') ||
        lowerName.includes('leather') ||
        lowerName.includes('sole');
      mat.envMapIntensity = 0.55;
      // Zero baseline emissive so dark corridors stay genuinely pitch-dark when torch is off
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
      // Suppress close-range flashlight specular blow-out / UnrealBloomPass glare on coat hem,
      // trousers, and leather shoes when looking straight down (~0.6-1.4m from the 25-intensity torch).
      if (isShoe) {
        mat.roughness = Math.max(mat.roughness, 0.65);
        mat.color.multiplyScalar(0.75);
      } else {
        mat.roughness = Math.max(mat.roughness, 0.94);
        mat.metalness = Math.min(mat.metalness, 0.04);
        mat.color.multiplyScalar(0.68);
      }
      variantMaterials.push(mat);
      mat.needsUpdate = true;
    }
  });

  const mixer = new THREE.AnimationMixer(modelRoot);
  const actions = new Map<FpLegsClipName, THREE.AnimationAction>();
  const availableClips: FpLegsClipName[] = [];

  for (const clip of gltf.animations) {
    const name = clip.name as FpLegsClipName;
    if (!FP_LEGS_REQUIRED_CLIPS.includes(name)) continue;
    const action = mixer.clipAction(clip);
    const isLoop = name === 'idle' || name === 'walk' || name === 'run';
    action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
    action.clampWhenFinished = false;
    action.enabled = true;
    actions.set(name, action);
    availableClips.push(name);
  }

  let currentLoco: FpLegsLocomotionClip = 'idle';
  let currentTimeScale = 1;
  let stompActive = false;

  const applyTimeScale = (action: THREE.AnimationAction, timeScale: number) => {
    action.setEffectiveTimeScale(timeScale);
    if (timeScale < 0 && action.time === 0) {
      const dur = action.getClip().duration;
      if (dur > 0) {
        action.time = dur;
      }
    }
  };

  const startLocoAction = (
    next: FpLegsLocomotionClip,
    timeScale: number,
    fadeSec = 0.16
  ) => {
    const nextAction = actions.get(next);
    if (!nextAction) return;
    const prevAction = actions.get(currentLoco);
    currentLoco = next;
    currentTimeScale = timeScale;
    if (stompActive) return;

    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    applyTimeScale(nextAction, timeScale);
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, false);
    }
  };

  // Start immediately on `idle`
  const idleAction = actions.get('idle');
  if (idleAction) {
    idleAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    mixer.update(0.016);
  }

  const onMixerFinished = (evt: { action: THREE.AnimationAction }) => {
    if (!stompActive) return;
    const stompAction = actions.get('stomp');
    if (!stompAction || evt.action !== stompAction) return;
    stompActive = false;
    const locoAction = actions.get(currentLoco) ?? actions.get('idle');
    if (locoAction) {
      locoAction.reset();
      locoAction.setEffectiveWeight(1);
      applyTimeScale(locoAction, currentTimeScale);
      locoAction.play();
      stompAction.crossFadeTo(locoAction, 0.14, false);
    }
  };
  mixer.addEventListener('finished', onMixerFinished);

  const setLocomotion = (clip: FpLegsLocomotionClip, timeScale = 1) => {
    const safeScale = Number.isFinite(timeScale) ? timeScale : 1;
    if (clip === currentLoco) {
      currentTimeScale = safeScale;
      if (!stompActive) {
        const activeAction = actions.get(currentLoco);
        if (activeAction) {
          applyTimeScale(activeAction, safeScale);
        }
      }
      return;
    }
    if (stompActive) {
      currentLoco = clip;
      currentTimeScale = safeScale;
      return;
    }
    startLocoAction(clip, safeScale, 0.16);
  };

  const playStomp = (): boolean => {
    const stompAction = actions.get('stomp');
    if (!stompAction) return false;

    const prevAction = stompActive ? stompAction : actions.get(currentLoco);
    stompActive = true;

    stompAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prevAction && prevAction !== stompAction) {
      prevAction.crossFadeTo(stompAction, 0.07, false);
    }
    return true;
  };

  const warmupSampleAllClips = () => {
    // Sample `stomp` and `walk` during boot warmup so SkinnedMesh uniforms &
    // AnimationMixer property bindings are pre-allocated before Stage 4 precompilation.
    const stomp = actions.get('stomp');
    if (stomp) {
      stomp.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      mixer.update(0.05);
      stomp.stop();
    }
    const walk = actions.get('walk');
    if (walk) {
      walk.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      mixer.update(0.05);
      walk.stop();
    }
    stompActive = false;
    currentLoco = 'idle';
    currentTimeScale = 1;
    const idle = actions.get('idle');
    if (idle) {
      idle.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      mixer.update(0.016);
    }
  };

  const update = (dt: number) => {
    if (dt > 0) {
      mixer.update(Math.min(0.1, dt));
    }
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
    mixer,
    availableClips,
    setLocomotion,
    playStomp,
    isStompActive: () => stompActive,
    getActiveClip: () => (stompActive ? 'stomp' : currentLoco),
    warmupSampleAllClips,
    update,
    applyVariantTexture,
    dispose,
  };
}
