import * as THREE from 'three';
import type { Aabb2D } from '../utils/floorLayout';
import { PLAYER_RADIUS } from '../utils/floorLayout';

/**
 * Procedural "push open the fire door" set piece used by the floor-transition
 * cinematic. Everything is built once at scene boot (no per-frame allocation):
 * a painted-steel fire door with a hinged leaf, a flickering 安全出口 sign,
 * warm corridor light band behind the aperture, and three local point lights.
 *
 * The rig lives in world space, placed ~2m ahead of the player on activation,
 * facing the camera. The scene script drives `setDoorAngle` + `update` each
 * frame while the cinematic plays; the rig is invisible otherwise.
 */

export const FIRE_DOOR_SWING_RADIANS = -1.62;

export interface FireDoorPresentation {
  /** 0..1 — how much the black veil has lifted (drives reveal lights). */
  reveal: number;
  /** 0..1 — leaf swing progress (drives the corridor light band). */
  openProgress: number;
  /** Seconds since the cinematic started (flicker phases). */
  timeSec: number;
}

export interface FireDoorTransitionRig {
  group: THREE.Group;
  setDoorAngle(angleRad: number): void;
  update(presentation: FireDoorPresentation): void;
  dispose(): void;
}

function makeExitSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#03130a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#2f7a4c';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#5cff8a';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#a8ffbc';
    ctx.font = 'bold 108px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.fillText('安全出口', canvas.width / 2, 78);

    ctx.shadowBlur = 10;
    ctx.fillStyle = '#7fe89b';
    ctx.font = '600 38px "Arial", "Microsoft YaHei", sans-serif';
    ctx.fillText('E X I T', canvas.width / 2, 142);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeDoorPlateTexture(lines: [string, string]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cfc7ae';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#6d6350';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3b3427';
    ctx.font = 'bold 52px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(lines[0], canvas.width / 2, 74);
    ctx.font = '600 38px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(lines[1], canvas.width / 2, 136);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Persistent-prop configuration: the same fire-door build is reused as the constant-closed
 * stairwell door on every floor (and the 1F unit entrance). Persistent doors keep the sign
 * phosphor but never own the cinematic's warm front/band lights, and their light band sits
 * on the corridor side so the leak reads from inside the stairwell.
 */
export interface FireDoorRigOptions {
  /** Draws the 安全出口 lightbox above the frame (default true). */
  showExitSign?: boolean;
  /** Two-line enamel instruction plate (default 常闭式防火门 / 请随手关闭). */
  plateLines?: [string, string];
  /** Local Z side of the warm light band (+1 = front/corridor side, default −1). */
  bandSide?: 1 | -1;
  /** Persistent props leave the cinematic's front/band point lights dark. */
  propStyle?: boolean;
  /** Scales the warm band opacity (default 1). */
  bandOpacityScale?: number;
}

/** Warm radial glow used for the light band behind the door + floor spill. */
function makeLightBandTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 232, 188, 1)');
    grad.addColorStop(0.42, 'rgba(255, 214, 150, 0.72)');
    grad.addColorStop(0.78, 'rgba(168, 132, 84, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFireDoorTransitionRig(
  options: FireDoorRigOptions = {}
): FireDoorTransitionRig {
  const showExitSign = options.showExitSign !== false;
  const plateLines = options.plateLines ?? (['常闭式防火门', '请随手关闭'] as [string, string]);
  const bandSide = options.bandSide ?? -1;
  const propStyle = Boolean(options.propStyle);
  const bandOpacityScale = options.bandOpacityScale ?? 1;

  const group = new THREE.Group();
  group.name = 'fire-door-transition-rig';
  group.visible = false;

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const frameMat = track(
    new THREE.MeshStandardMaterial({ color: 0x36423b, roughness: 0.6, metalness: 0.42 })
  );
  const leafMat = track(
    new THREE.MeshStandardMaterial({ color: 0x47544c, roughness: 0.54, metalness: 0.46 })
  );
  const darkSteelMat = track(
    new THREE.MeshStandardMaterial({ color: 0x202823, roughness: 0.44, metalness: 0.7 })
  );
  const hingeMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5a645d, roughness: 0.32, metalness: 0.85 })
  );
  const kickMat = track(
    new THREE.MeshStandardMaterial({ color: 0x7d867e, roughness: 0.3, metalness: 0.85 })
  );

  const boxGeoCache = (w: number, h: number, d: number) =>
    track(new THREE.BoxGeometry(w, h, d));

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    parent: THREE.Object3D = group
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(boxGeoCache(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // ---- Steel frame (jambs + header), opening width 1.0m / height 2.02m ----
  addBox(0.14, 2.18, 0.18, -0.57, 1.09, 0, frameMat);
  addBox(0.14, 2.18, 0.18, 0.57, 1.09, 0, frameMat);
  addBox(1.28, 0.16, 0.18, 0, 2.1, 0, frameMat);
  // Threshold plate on the floor
  addBox(1.12, 0.02, 0.2, 0, 0.012, 0, darkSteelMat);

  // ---- Hinged leaf (pivot on the left jamb, swings away from the player) ----
  const leafPivot = new THREE.Group();
  leafPivot.position.set(-0.5, 0, 0);
  group.add(leafPivot);

  addBox(1.0, 2.02, 0.055, 0.5, 1.01, 0, leafMat, leafPivot);
  // Horizontal push bar + standoffs
  addBox(0.68, 0.055, 0.055, 0.5, 1.02, 0.075, darkSteelMat, leafPivot);
  addBox(0.05, 0.1, 0.07, 0.235, 1.02, 0.045, darkSteelMat, leafPivot);
  addBox(0.05, 0.1, 0.07, 0.765, 1.02, 0.045, darkSteelMat, leafPivot);
  // Kick plate + three hinge plates on the pivot edge
  addBox(0.94, 0.2, 0.016, 0.5, 0.18, 0.034, kickMat, leafPivot);
  [0.42, 1.02, 1.62].forEach((hy) => {
    addBox(0.055, 0.12, 0.075, 0.03, hy, 0.008, hingeMat, leafPivot);
  });
  // Door closer arm along the top
  addBox(0.46, 0.04, 0.04, 0.5, 1.95, 0.06, darkSteelMat, leafPivot);

  // Enamel instruction plate
  const plateTex = track(makeDoorPlateTexture(plateLines));
  const plateMat = track(
    new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.58, metalness: 0.08 })
  );
  const plate = new THREE.Mesh(track(new THREE.PlaneGeometry(0.34, 0.2125)), plateMat);
  plate.position.set(0.5, 1.36, 0.0315);
  leafPivot.add(plate);

  // ---- 安全出口 sign above the frame (optional for the 1F unit entrance) ----
  let signMat: THREE.MeshBasicMaterial | null = null;
  if (showExitSign) {
    addBox(0.66, 0.24, 0.07, 0, 2.42, 0.015, darkSteelMat);
    const signTex = track(makeExitSignTexture());
    signMat = track(
      new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, fog: false })
    );
    const signPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(0.58, 0.204)), signMat);
    signPlane.position.set(0, 2.42, 0.053);
    group.add(signPlane);
  }

  // ---- Warm corridor light band & cinematic fill lights (standalone transition rig ONLY) ----
  // Persistent in-world stairwell/entrance doors (`propStyle: true`) sit inside real 3D
  // corridors with a real stairwell annex + cold window light behind them; adding a flat
  // 2.8m radial-gradient quad at z = ±1.35 floats a glowing beige oval in mid-air when
  // the door is opened and viewed obliquely from the corridor.
  let bandMat: THREE.MeshBasicMaterial | null = null;
  let stripMat: THREE.MeshBasicMaterial | null = null;
  let frontLight: THREE.PointLight | null = null;
  let bandLight: THREE.PointLight | null = null;
  if (!propStyle) {
    const bandTex = track(makeLightBandTexture());
    bandMat = track(
      new THREE.MeshBasicMaterial({
        map: bandTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      })
    );
    const band = new THREE.Mesh(track(new THREE.PlaneGeometry(2.8, 2.8)), bandMat);
    band.position.set(0, 1.3, bandSide * 1.35);
    band.renderOrder = 2;
    group.add(band);

    stripMat = track(
      new THREE.MeshBasicMaterial({
        map: bandTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const stripGeo = track(new THREE.PlaneGeometry(1.7, 0.72));
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.015, bandSide * 0.72);
    strip.renderOrder = 2;
    group.add(strip);

    frontLight = new THREE.PointLight(0xdccfab, 0, 4.6, 2);
    frontLight.position.set(0, 1.55, 1.15);
    group.add(frontLight);

    bandLight = new THREE.PointLight(0xffdfae, 0, 6.4, 2);
    bandLight.position.set(0, 1.35, bandSide * 1.05);
    group.add(bandLight);
  }

  let signLight: THREE.PointLight | null = null;
  if (showExitSign) {
    signLight = new THREE.PointLight(0x7dff9e, 0, 2.8, 2);
    signLight.position.set(0, 2.34, 0.42);
    group.add(signLight);
  }

  const setDoorAngle = (angleRad: number) => {
    leafPivot.rotation.y = angleRad;
  };

  const update = ({ reveal, openProgress, timeSec }: FireDoorPresentation) => {
    const rv = Math.max(0, Math.min(1, reveal));
    const open = Math.max(0, Math.min(1, openProgress));
    // The phosphor sign runs on old ballast: mostly steady, occasional dropped frames.
    const signFlicker = Math.sin(timeSec * 33.7) > 0.9 ? 0.35 : 1;
    const bandFlicker = Math.sin(timeSec * 51.3) > 0.86 ? 0.6 : 1;

    if (propStyle) {
      // Persistent stair/entrance doors: only the emerald exit sign glows; real stairwell
      // illumination comes from the actual 3D stairwell annex & cold window light.
      if (signMat && signLight) {
        signLight.intensity = 0.95 * signFlicker + 0.15;
        signMat.color.setScalar(0.4 + 0.6 * signFlicker);
      }
      return;
    }

    if (frontLight) frontLight.intensity = rv * (2.35 + 0.2 * Math.sin(timeSec * 17.3));
    if (signLight) signLight.intensity = rv * (1.05 * signFlicker + 0.15);
    if (signMat) signMat.color.setScalar(0.35 + 0.65 * rv * signFlicker);

    if (bandMat) bandMat.opacity = open * 0.78 * bandOpacityScale * bandFlicker;
    if (bandLight) bandLight.intensity = open * 3.6 * bandFlicker;
    if (stripMat) stripMat.opacity = open * 0.5 * bandOpacityScale * bandFlicker;
  };

  const dispose = () => {
    disposables.forEach((item) => item.dispose());
    disposables.length = 0;
  };

  return { group, setDoorAngle, update, dispose };
}

/**
 * Marches forward from the player's eyes until a wall/obstacle collider blocks
 * the ray. Used to keep the scripted door plane in front of real geometry so
 * the push-through camera move never tunnels through a corridor wall.
 */
export function scanFreeDistanceAhead(
  colliders: readonly Aabb2D[],
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
  clearance = PLAYER_RADIUS * 1.02
): number {
  const step = 0.06;
  for (let d = 0.3; d <= maxDistance; d += step) {
    const px = originX + dirX * d;
    const pz = originZ + dirZ * d;
    for (const c of colliders) {
      if (
        px > c.minX - clearance &&
        px < c.maxX + clearance &&
        pz > c.minZ - clearance &&
        pz < c.maxZ + clearance
      ) {
        return Math.max(0.3, d - step);
      }
    }
  }
  return maxDistance;
}
