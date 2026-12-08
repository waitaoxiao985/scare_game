import * as THREE from 'three';
import { worldToCell, type CompiledFloorData } from '../utils/buildingLayouts';
import type { CorridorTextureSet, KoupiDecalKind, ResidentUnitId } from './corridorTextures';

/**
 * Composite 8-part 1999 Residential Security Iron Door (Units 101..107).
 * Grounded at y = 0, facing +Z by default.
 */
export function createResidentDoorGroup(
  unitNumber: ResidentUnitId,
  textures: CorridorTextureSet
): THREE.Group {
  const group = new THREE.Group();

  const jambMat = new THREE.MeshStandardMaterial({
    color: 0x2a312c,
    roughness: 0.88,
    metalness: 0.14,
  });
  const doorColor =
    unitNumber === '102' || unitNumber === '105'
      ? 0x2f251e
      : unitNumber === '103' || unitNumber === '106'
        ? 0x26342c
        : unitNumber === '104' || unitNumber === '107'
          ? 0x2c2824
          : 0x382d24;
  const leafMat = new THREE.MeshStandardMaterial({
    color: doorColor,
    roughness: 0.78,
    metalness: 0.2,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    color: 0x222f27,
    roughness: 0.56,
    metalness: 0.72,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29e4c,
    roughness: 0.3,
    metalness: 0.85,
  });
  const plaqueMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.unitPlaques[unitNumber],
    roughness: 0.38,
    metalness: 0.24,
  });

  // Recessed frame jambs + concrete threshold sill
  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.22, 0.18), jambMat);
  leftJamb.position.set(-0.58, 1.11, 0);
  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.22, 0.18), jambMat);
  rightJamb.position.set(0.58, 1.11, 0);
  const header = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.14, 0.2), jambMat);
  header.position.set(0, 2.22, 0);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.04, 0.22), jambMat);
  sill.position.set(0, 0.02, 0.02);
  group.add(leftJamb, rightJamb, header, sill);

  // Inner painted wood/steel door leaf
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.04, 2.14, 0.05), leafMat);
  leaf.position.set(0, 1.09, -0.02);
  group.add(leaf);

  // Outer 1999 iron security gate bars + waist kickplate
  const barGeo = new THREE.CylinderGeometry(0.011, 0.011, 2.04, 8);
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(barGeo, grilleMat);
    bar.position.set(-0.36 + i * 0.24, 1.08, 0.045);
    group.add(bar);
  }
  const midPlate = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.28, 0.03), grilleMat);
  midPlate.position.set(0, 1.0, 0.044);
  const lowerPlate = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.42, 0.025), grilleMat);
  lowerPlate.position.set(0, 0.24, 0.044);
  group.add(midPlate, lowerPlate);

  // Peephole, lock box & brass handle
  const peep = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 10), brassMat);
  peep.rotation.x = Math.PI / 2;
  peep.position.set(0, 1.54, 0.03);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.028, 0.06), brassMat);
  handle.position.set(-0.38, 1.0, 0.07);
  group.add(peep, handle);

  // Enamel unit plaque above doorframe
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.024), plaqueMat);
  plaque.position.set(0, 1.96, 0.08);
  group.add(plaque);

  return group;
}

/**
 * Composite 10-part 1999 Green Wall-Mounted Mailbox Bank (老式信报箱) + low floor plinth.
 * Grounded at y = 0, facing +Z by default.
 */
export function createMailboxBankGroup(textures: CorridorTextureSet): THREE.Group {
  const group = new THREE.Group();

  const enamelGreenMat = new THREE.MeshStandardMaterial({
    color: 0x1d422e,
    roughness: 0.58,
    metalness: 0.42,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x16211a,
    roughness: 0.72,
    metalness: 0.55,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x563222,
    roughness: 0.85,
    metalness: 0.28,
  });
  const paperMat = new THREE.MeshStandardMaterial({
    color: 0xd9cfa8,
    roughness: 0.9,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc8a34f,
    roughness: 0.34,
    metalness: 0.82,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  // Grounded contact shadow & low concrete parcel bench beneath mailbox bank
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.7), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0.14);
  group.add(shadow);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.34, 0.32), darkMetalMat);
  plinth.position.set(0, 0.17, 0.12);
  group.add(plinth);

  // Main hanging steel cabinet body
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.98, 0.24), enamelGreenMat);
  cabinet.position.set(0, 1.48, 0.1);
  const topLip = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.28), rustMat);
  topLip.position.set(0, 1.98, 0.11);
  group.add(cabinet, topLip);

  // 4 columns x 2 rows of individual resident mailbox doors with letter slots & brass locks
  const doorGeo = new THREE.BoxGeometry(0.34, 0.42, 0.024);
  const slotGeo = new THREE.BoxGeometry(0.22, 0.028, 0.032);
  const lockGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.03, 10);

  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 2; row++) {
      const cx = -0.555 + col * 0.37;
      const cy = 1.71 - row * 0.46;
      const isAjar = col === 2 && row === 1;

      const boxDoor = new THREE.Mesh(doorGeo, enamelGreenMat);
      boxDoor.position.set(cx, cy, 0.225);
      if (isAjar) {
        boxDoor.rotation.y = 0.48;
        boxDoor.position.x -= 0.03;
        boxDoor.position.z += 0.06;
      }
      group.add(boxDoor);

      const slot = new THREE.Mesh(slotGeo, darkMetalMat);
      slot.position.set(cx, cy + 0.12, 0.232);
      const lock = new THREE.Mesh(lockGeo, brassMat);
      lock.rotation.x = Math.PI / 2;
      lock.position.set(cx + 0.11, cy - 0.04, 0.235);
      group.add(slot, lock);

      // Folded yellowed 1999 newspaper poking out of the ajar compartment
      if (isAjar) {
        const paper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.22), paperMat);
        paper.position.set(cx - 0.02, cy - 0.1, 0.26);
        paper.rotation.set(0.12, -0.22, 0.08);
        group.add(paper);
      }
    }
  }

  return group;
}

export interface BulletinBoardOptions {
  showFakeNotice?: boolean;
}

/**
 * Composite 5-part 1999 Property Notice Bulletin Board mounted flush on foyer wall,
 * with a toggleable second-layer forged black-stamp notice behind the glass pane.
 */
export function createBulletinBoardGroup(
  textures: CorridorTextureSet,
  options?: BulletinBoardOptions
): THREE.Group {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c1e,
    roughness: 0.82,
    metalness: 0.08,
  });
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0xd8d2c4,
    map: textures.bulletinBoardMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const fakeNoticeMat = new THREE.MeshStandardMaterial({
    color: 0xd8d2c4,
    map: textures.decals.noticeFakeBlackstamp,
    roughness: 0.92,
    metalness: 0,
    transparent: true,
    alphaTest: 0.3,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xd8e2d8,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });

  const back = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.06, 0.06), frameMat);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.92), boardMat);
  face.position.set(0, 0, 0.033);
  const fakeNotice = new THREE.Mesh(new THREE.PlaneGeometry(0.51, 0.66), fakeNoticeMat);
  fakeNotice.name = 'bulletin-fake-notice';
  fakeNotice.position.set(-0.36, -0.076, 0.038);
  fakeNotice.visible = Boolean(options?.showFakeNotice);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.94), glassMat);
  glass.position.set(0, 0, 0.046);
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 0.09), frameMat);
  topTrim.position.set(0, 0.52, 0.01);
  const botTrim = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 0.09), frameMat);
  botTrim.position.set(0, -0.52, 0.01);

  for (const part of [back, face, fakeNotice, glass, topTrim, botTrim]) {
    part.castShadow = false;
    part.userData.noShadowCast = true;
    if (part !== glass) part.receiveShadow = true;
  }

  group.add(back, face, fakeNotice, glass, topTrim, botTrim);
  return group;
}

/**
 * Composite 9-part South Entry Iron Security Gate (单元防盗铁栅门) with cold midnight transom.
 * Grounded at y = 0, facing -Z (inward into foyer).
 */
export function createFoyerIronGateGroup(): THREE.Group {
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e2c24,
    roughness: 0.58,
    metalness: 0.74,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x4d2a1c,
    roughness: 0.86,
    metalness: 0.35,
  });
  const nightGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1c313a,
    emissive: 0x1e3c47,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  });

  // Outer gate surround frame
  const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.18), steelMat);
  leftPost.position.set(-1.18, 1.35, 0);
  const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.18), steelMat);
  rightPost.position.set(1.18, 1.35, 0);
  const transomBar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 0.18), steelMat);
  transomBar.position.set(0, 2.18, 0);
  const topHeader = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.14, 0.2), steelMat);
  topHeader.position.set(0, 2.72, 0);
  group.add(leftPost, rightPost, transomBar, topHeader);

  // Midnight frosted transom window glow
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(2.22, 0.46), nightGlassMat);
  glassPane.position.set(0, 2.45, -0.02);
  glassPane.rotation.y = Math.PI;
  group.add(glassPane);

  // Double leaf vertical security bars + lower kickplate + center chain lock
  const barGeo = new THREE.CylinderGeometry(0.015, 0.015, 2.12, 8);
  for (let i = 0; i < 9; i++) {
    const bx = -0.96 + i * 0.24;
    const bar = new THREE.Mesh(barGeo, steelMat);
    bar.position.set(bx, 1.08, -0.02);
    group.add(bar);
  }
  const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.62, 0.04), steelMat);
  kickPlate.position.set(0, 0.32, -0.02);
  const lockBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), rustMat);
  lockBox.position.set(0, 1.08, -0.06);
  group.add(kickPlate, lockBox);

  return group;
}

/**
 * Composite 8-part 1999 Hallway Clutter Pile (wooden crates, damp cardboard boxes, enamel washbasin).
 * Grounded flush at y = 0 with radial contact shadow.
 */
export function createClutterCratesGroup(
  textures: CorridorTextureSet,
  compact = false
): THREE.Group {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5c4732,
    roughness: 0.9,
    metalness: 0.04,
  });
  const cardboardMat = new THREE.MeshStandardMaterial({
    color: 0x765e41,
    roughness: 0.92,
    metalness: 0.02,
  });
  const enamelWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xd5d2c2,
    roughness: 0.38,
    metalness: 0.25,
  });
  const enamelRimMat = new THREE.MeshStandardMaterial({
    color: 0x8f241d,
    roughness: 0.45,
    metalness: 0.2,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(compact ? 0.68 : 0.92, 18), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0);
  group.add(shadow);

  // Base wooden crate
  const crateBase = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.48, 0.52), woodMat);
  crateBase.position.set(-0.18, 0.24, 0.02);
  crateBase.rotation.y = 0.08;
  group.add(crateBase);

  // Stacked damp cardboard box
  const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.42), cardboardMat);
  topBox.position.set(-0.2, 0.65, 0.04);
  topBox.rotation.y = -0.18;
  group.add(topBox);

  if (!compact) {
    // Adjacent low storage box
    const sideBox = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.36, 0.44), cardboardMat);
    sideBox.position.set(0.36, 0.18, 0.05);
    sideBox.rotation.y = -0.09;
    group.add(sideBox);

    // Classic 1999 white enamel washbasin with red rim leaning against the crate
    const basinGroup = new THREE.Group();
    const basinBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.15, 0.12, 18),
      enamelWhiteMat
    );
    const basinRim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.015, 8, 18), enamelRimMat);
    basinRim.rotation.x = Math.PI / 2;
    basinRim.position.y = 0.06;
    basinGroup.add(basinBody, basinRim);
    basinGroup.position.set(0.32, 0.23, -0.22);
    basinGroup.rotation.set(1.12, 0.3, 0.18);
    group.add(basinGroup);
  }

  return group;
}

/**
 * Composite 11-part 1999 Vintage Steel Bicycle ("二八大杠") leaning against a hallway wall
 * alongside a bundled cardboard box. Grounded flush at y = 0.
 */
export function createVintageBicycleGroup(textures: CorridorTextureSet): THREE.Group {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x161b18,
    roughness: 0.46,
    metalness: 0.72,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1c,
    roughness: 0.92,
    metalness: 0.05,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0x9fa8a2,
    roughness: 0.3,
    metalness: 0.88,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x4b2e1b,
    roughness: 0.78,
    metalness: 0.06,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.65), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0);
  group.add(shadow);

  const bikeRig = new THREE.Group();
  bikeRig.rotation.x = -0.14; // Leaning gently against south wall

  const wheelGeo = new THREE.TorusGeometry(0.32, 0.026, 8, 22);
  // 轮圈原先只有一圈高光金属环，在暗处会看起来像悬空的圆环；加深并补辐条与花鼓
  const rimGeo = new THREE.TorusGeometry(0.28, 0.012, 6, 18);
  const spokeGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.56, 4);
  const hubGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.05, 10);
  // 辐条/轮圈用暗钢色，避免细金属环在黑暗里被读成一个孤立发亮的圈
  const spokeMat = new THREE.MeshStandardMaterial({
    color: 0x6a736e,
    roughness: 0.52,
    metalness: 0.7,
  });

  const buildWheel = (wx: number) => {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.position.set(wx, 0.34, 0);
    const rim = new THREE.Mesh(rimGeo, spokeMat);
    rim.position.copy(tire.position);
    const hub = new THREE.Mesh(hubGeo, chromeMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.copy(tire.position);
    bikeRig.add(tire, rim, hub);

    for (let s = 0; s < 8; s++) {
      const spoke = new THREE.Mesh(spokeGeo, spokeMat);
      spoke.position.copy(tire.position);
      spoke.rotation.z = (s / 8) * Math.PI * 2;
      bikeRig.add(spoke);
    }
  };

  buildWheel(-0.52);
  buildWheel(0.52);

  // Diamond steel frame tubes
  const tubeGeoLong = new THREE.CylinderGeometry(0.016, 0.016, 0.62, 8);
  const topTube = new THREE.Mesh(tubeGeoLong, frameMat);
  topTube.rotation.z = Math.PI / 2;
  topTube.position.set(0.04, 0.78, 0);

  const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 8), frameMat);
  seatTube.rotation.z = 0.22;
  seatTube.position.set(-0.22, 0.6, 0);

  const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.66, 8), frameMat);
  downTube.rotation.z = -0.74;
  downTube.position.set(0.08, 0.56, 0);

  const frontFork = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.68, 8), frameMat);
  frontFork.rotation.z = 0.26;
  frontFork.position.set(0.43, 0.64, 0);

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.46, 8), chromeMat);
  handlebar.rotation.x = Math.PI / 2;
  handlebar.position.set(0.35, 0.96, 0);

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.13), leatherMat);
  saddle.position.set(-0.29, 0.91, 0);

  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.16), frameMat);
  rack.position.set(-0.54, 0.72, 0);

  bikeRig.add(topTube, seatTube, downTube, frontFork, handlebar, saddle, rack);
  group.add(bikeRig);

  return group;
}

/**
 * Composite 14-part 1999 Concrete Stairwell Turn (东翼楼梯间转角):
 * 9 concrete risers + half-landing deck + dark-green iron handrail & balusters +
 * barred cold-moonlight stairwell window + weathered "2F 暂未开放" wall stencil.
 * Origin sits at (x=7.7, y=0, z=-2.0) — center of stairwell bay entrance facing +Z.
 */
export function createStairwellAssemblyGroup(textures: CorridorTextureSet): THREE.Group {
  const group = new THREE.Group();

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x4c4f47,
    roughness: 0.9,
    metalness: 0.05,
  });
  const nosingMat = new THREE.MeshStandardMaterial({
    color: 0x2a2d28,
    roughness: 0.75,
    metalness: 0.2,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x1d402c,
    roughness: 0.5,
    metalness: 0.68,
  });
  const windowFrameMat = new THREE.MeshStandardMaterial({
    color: 0x202c28,
    roughness: 0.64,
    metalness: 0.6,
  });
  const moonlightGlassMat = new THREE.MeshStandardMaterial({
    color: 0x7cb8c9,
    emissive: 0x4b879c,
    emissiveIntensity: 1.85,
    roughness: 0.22,
    metalness: 0.1,
  });

  // 1. Nine ascending concrete steps heading north (-Z) from z = -0.15 to z = -2.67
  const stepCount = 9;
  const stepRise = 0.18;
  const stepRun = 0.28;
  const stairWidth = 2.95;

  for (let i = 0; i < stepCount; i++) {
    const h = (i + 1) * stepRise;
    const zCenter = -0.15 - i * stepRun - stepRun * 0.5;
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(stairWidth, h, stepRun + 0.02), concreteMat);
    stepMesh.position.set(0, h / 2, zCenter);
    stepMesh.receiveShadow = true;
    group.add(stepMesh);

    const nosing = new THREE.Mesh(new THREE.BoxGeometry(stairWidth, 0.022, 0.045), nosingMat);
    nosing.position.set(0, h - 0.005, zCenter + stepRun * 0.45);
    group.add(nosing);
  }

  // 2. Concrete half-landing platform at top of flight
  const landingY = stepCount * stepRise;
  const landing = new THREE.Mesh(new THREE.BoxGeometry(3.15, landingY, 0.96), concreteMat);
  landing.position.set(0, landingY / 2, -3.12);
  group.add(landing);

  // 3. Dark-green iron pipe handrail + balusters along west side of flight & foot barricade
  const postGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.92, 8);
  const footNewel = new THREE.Mesh(postGeo, railMat);
  footNewel.position.set(-1.35, 0.46, -0.05);
  const midPost = new THREE.Mesh(postGeo, railMat);
  midPost.position.set(-1.35, 0.46 + 4 * stepRise, -0.15 - 4 * stepRun);
  const topPost = new THREE.Mesh(postGeo, railMat);
  topPost.position.set(-1.35, 0.46 + landingY, -2.7);
  group.add(footNewel, midPost, topPost);

  // Sloped top pipe rail
  const railLength = Math.hypot(landingY, stepCount * stepRun);
  const slopedRail = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, railLength, 10), railMat);
  slopedRail.position.set(-1.35, 0.9 + landingY / 2, -0.15 - (stepCount * stepRun) / 2);
  slopedRail.rotation.x = Math.PI / 2 - Math.atan2(landingY, stepCount * stepRun);
  group.add(slopedRail);

  // Physical caution iron crossbar at stair entrance (grounds collision boundary visibly)
  const rightNewel = new THREE.Mesh(postGeo, railMat);
  rightNewel.position.set(1.38, 0.46, -0.05);
  const barrierBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.75, 8), railMat);
  barrierBar.rotation.z = Math.PI / 2;
  barrierBar.position.set(0.02, 0.78, -0.05);
  group.add(rightNewel, barrierBar);

  // 4. Tall Barred Stairwell Window on East Wall casting cold nocturnal cyan moonlight
  const winGroup = new THREE.Group();
  winGroup.position.set(1.47, 2.08, -1.75);
  winGroup.rotation.y = -Math.PI / 2;

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 1.54), moonlightGlassMat);
  const winFrameTop = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.09, 0.08), windowFrameMat);
  winFrameTop.position.set(0, 0.78, 0.02);
  const winFrameBot = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.09, 0.12), windowFrameMat);
  winFrameBot.position.set(0, -0.78, 0.03);
  const winFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.62, 0.08), windowFrameMat);
  winFrameL.position.set(-0.7, 0, 0.02);
  const winFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.62, 0.08), windowFrameMat);
  winFrameR.position.set(0.7, 0, 0.02);
  winGroup.add(glass, winFrameTop, winFrameBot, winFrameL, winFrameR);

  // Security iron bars across window
  const wBarGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.54, 6);
  for (let b = -2; b <= 2; b++) {
    const bar = new THREE.Mesh(wBarGeo, windowFrameMat);
    bar.position.set(b * 0.25, 0, 0.05);
    winGroup.add(bar);
  }
  group.add(winGroup);

  // 5. Seamless Endless Darkness Abyss beyond the stair landing (matches FogExp2 void color 0x020302)
  const voidMat = new THREE.MeshBasicMaterial({
    color: 0x020302,
    side: THREE.BackSide,
    fog: false,
  });
  const abyssShaft = new THREE.Mesh(new THREE.BoxGeometry(3.26, 3.36, 13.2), voidMat);
  abyssShaft.position.set(0, 1.66, -10.14);
  group.add(abyssShaft);

  // Smooth transparent-to-pitch-black shadow-melt gradients hugging the last 1.25m of side walls,
  // ceiling, and landing deck so plaster/concrete surfaces dissolve organically into total blackness
  const edgeFadeMat = new THREE.MeshBasicMaterial({
    map: textures.abyssFadeMap,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const fadeLen = 1.28;
  const fadeCenterZ = -3.6 + fadeLen * 0.5;

  const westWallFade = new THREE.Mesh(new THREE.PlaneGeometry(fadeLen, 3.22), edgeFadeMat);
  westWallFade.rotation.y = Math.PI / 2;
  westWallFade.position.set(-1.495, 1.61, fadeCenterZ);
  group.add(westWallFade);

  const eastWallFade = new THREE.Mesh(new THREE.PlaneGeometry(fadeLen, 3.22), edgeFadeMat);
  eastWallFade.rotation.y = Math.PI / 2;
  eastWallFade.position.set(1.495, 1.61, fadeCenterZ);
  group.add(eastWallFade);

  const ceilFadeGeo = new THREE.PlaneGeometry(fadeLen, 3.06);
  ceilFadeGeo.rotateX(Math.PI / 2);
  ceilFadeGeo.rotateY(Math.PI / 2);
  const ceilFade = new THREE.Mesh(ceilFadeGeo, edgeFadeMat);
  ceilFade.position.set(0, 3.185, fadeCenterZ);
  group.add(ceilFade);

  const landingFadeGeo = new THREE.PlaneGeometry(1.04, 3.06);
  landingFadeGeo.rotateX(-Math.PI / 2);
  landingFadeGeo.rotateY(Math.PI / 2);
  const landingFade = new THREE.Mesh(landingFadeGeo, edgeFadeMat);
  landingFade.position.set(0, landingY + 0.01, -3.12);
  group.add(landingFade);

  // Faintly receding ghost continuation steps vanishing into the fog-matched abyss
  const ghostColors = [0x141614, 0x0a0b0a, 0x050605, 0x020302];
  for (let g = 0; g < ghostColors.length; g++) {
    const gMat = new THREE.MeshBasicMaterial({
      color: ghostColors[g],
      fog: true,
    });
    const gh = landingY + (g + 1) * 0.16;
    const gStep = new THREE.Mesh(new THREE.BoxGeometry(3.04, gh, 0.34), gMat);
    gStep.position.set(0, gh / 2, -3.76 - g * 0.32);
    group.add(gStep);
  }

  // Layered volumetric blackness veils across the portal opening to absorb flashlight bounce seamlessly
  const veilConfigs = [
    { z: -3.45, opacity: 0.56 },
    { z: -3.95, opacity: 0.84 },
    { z: -4.65, opacity: 0.98 },
  ];
  for (const vc of veilConfigs) {
    const veilMat = new THREE.MeshBasicMaterial({
      color: 0x020302,
      transparent: true,
      opacity: vc.opacity,
      depthWrite: false,
      fog: false,
    });
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(3.16, 3.24), veilMat);
    veil.position.set(0, 1.62, vc.z);
    group.add(veil);
  }

  return group;
}

/**
 * Endless Darkness Fog Corridor Extension for the far West Wing (x < -9.5, z in [-2.8, 0.8]).
 * Replaces the former dead-end plaster wall with receding fog-reactive corridor walls, floor,
 * ceiling beams, smooth shadow-melt gradients, and a deep pitch-black void shaft (0x020302).
 * Origin sits at (x = -9.5, y = 0, z = -1.0).
 */
export function createWestVoidExtensionGroup(
  textures: CorridorTextureSet,
  corridorWidth = 3.6
): THREE.Group {
  const group = new THREE.Group();
  const corridorHeight = 3.2;
  const extLen = 14.0;

  // 1. Deep fog-reactive continuation tunnel extending 14m into pitch-black FogExp2 void
  const dimWallMat = new THREE.MeshStandardMaterial({
    color: 0x42463e,
    map: textures.wallMap,
    roughness: 0.94,
    metalness: 0.04,
    fog: true,
  });
  const dimFloorMat = new THREE.MeshStandardMaterial({
    color: 0x565952,
    map: textures.terrazzoMap,
    roughness: 0.88,
    metalness: 0.04,
    fog: true,
  });
  const dimCeilMat = new THREE.MeshStandardMaterial({
    color: 0x20231e,
    roughness: 0.96,
    metalness: 0.02,
    fog: true,
  });
  const beamMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d19,
    roughness: 0.95,
    fog: true,
  });

  const extFloor = new THREE.Mesh(new THREE.PlaneGeometry(extLen, corridorWidth), dimFloorMat);
  extFloor.rotation.x = -Math.PI / 2;
  extFloor.position.set(-extLen / 2, 0, 0);
  group.add(extFloor);

  const extCeil = new THREE.Mesh(new THREE.PlaneGeometry(extLen, corridorWidth), dimCeilMat);
  extCeil.rotation.x = Math.PI / 2;
  extCeil.position.set(-extLen / 2, corridorHeight, 0);
  group.add(extCeil);

  const northWall = new THREE.Mesh(new THREE.PlaneGeometry(extLen, corridorHeight), dimWallMat);
  northWall.position.set(-extLen / 2, corridorHeight / 2, -corridorWidth / 2 + 0.08);
  group.add(northWall);

  const southWall = new THREE.Mesh(new THREE.PlaneGeometry(extLen, corridorHeight), dimWallMat);
  southWall.rotation.y = Math.PI;
  southWall.position.set(-extLen / 2, corridorHeight / 2, corridorWidth / 2 - 0.08);
  group.add(southWall);

  // Two fading architectural ceiling beams disappearing into the west fog
  [-1.8, -5.2].forEach((bx) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, corridorWidth), beamMat);
    beam.position.set(bx, corridorHeight - 0.11, 0);
    group.add(beam);
  });

  // 2. Pitch-black unlit backstop sealing the far end so zero sky/background leak can ever occur
  const voidCapMat = new THREE.MeshBasicMaterial({
    color: 0x020302,
    fog: false,
  });
  const backCap = new THREE.Mesh(
    new THREE.PlaneGeometry(corridorWidth + 0.4, corridorHeight + 0.4),
    voidCapMat
  );
  backCap.rotation.y = Math.PI / 2;
  backCap.position.set(-extLen + 0.1, corridorHeight / 2, 0);
  group.add(backCap);

  // 3. Smooth shadow-melt gradients hugging walls, floor & ceiling right across the void threshold
  const edgeFadeMat = new THREE.MeshBasicMaterial({
    map: textures.abyssFadeMap,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const fadeLen = 4.2;
  // Flip local X so u=0 (transparent) sits at x = +0.4 (lit west wing) and u=1 (solid black) at x = -3.8
  const northFadeGeo = new THREE.PlaneGeometry(fadeLen, corridorHeight + 0.04);
  northFadeGeo.rotateY(Math.PI);
  const northFade = new THREE.Mesh(northFadeGeo, edgeFadeMat);
  northFade.position.set(-1.7, corridorHeight / 2, -corridorWidth / 2 + 0.1);
  group.add(northFade);

  const southFadeGeo = new THREE.PlaneGeometry(fadeLen, corridorHeight + 0.04);
  southFadeGeo.rotateY(Math.PI);
  const southFade = new THREE.Mesh(southFadeGeo, edgeFadeMat);
  southFade.position.set(-1.7, corridorHeight / 2, corridorWidth / 2 - 0.1);
  group.add(southFade);

  const floorFadeGeo = new THREE.PlaneGeometry(fadeLen, corridorWidth);
  floorFadeGeo.rotateX(-Math.PI / 2);
  floorFadeGeo.rotateY(Math.PI);
  const floorFade = new THREE.Mesh(floorFadeGeo, edgeFadeMat);
  floorFade.position.set(-1.7, 0.012, 0);
  group.add(floorFade);

  const ceilFadeGeo = new THREE.PlaneGeometry(fadeLen, corridorWidth);
  ceilFadeGeo.rotateX(Math.PI / 2);
  ceilFadeGeo.rotateY(Math.PI);
  const ceilFade = new THREE.Mesh(ceilFadeGeo, edgeFadeMat);
  ceilFade.position.set(-1.7, corridorHeight - 0.015, 0);
  group.add(ceilFade);

  // 4. Layered volumetric darkness fog curtains receding westward into pure void
  const veils = [
    { x: -1.4, opacity: 0.34 },
    { x: -2.8, opacity: 0.64 },
    { x: -4.4, opacity: 0.88 },
    { x: -6.2, opacity: 0.98 },
  ];
  for (const v of veils) {
    const vMat = new THREE.MeshBasicMaterial({
      color: 0x020302,
      transparent: true,
      opacity: v.opacity,
      depthWrite: false,
      fog: false,
    });
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(corridorWidth, corridorHeight), vMat);
    veil.rotation.y = Math.PI / 2;
    veil.position.set(v.x, corridorHeight / 2, 0);
    group.add(veil);
  }

  return group;
}

interface CorridorWallSlot {
  mx: number;
  mz: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  rotY: number;
  len: number;
  distSpawn: number;
  wallTheme: string;
}

const KOUPI_KINDS: readonly KoupiDecalKind[] = ['疏通', '开锁', '办证', '家电'];

function findUnobstructedWallSlots(floorData: CompiledFloorData): CorridorWallSlot[] {
  const f = floorData.floorNumber;
  const occupied: Array<{ x: number; z: number; r: number }> = [
    ...floorData.doors.map((d) => ({ x: d.x, z: d.z, r: 1.5 })),
    ...floorData.meters.map((m) => ({ x: m.x, z: m.z, r: 1.3 })),
    ...floorData.wardrobes.map((w) => ({ x: w.x, z: w.z, r: 1.45 })),
    ...floorData.signs.map((s) => ({ x: s.x, z: s.z, r: 1.35 })),
    ...floorData.residentDoors.filter((rd) => rd.wall).map((rd) => ({ x: rd.x, z: rd.z, r: 1.65 })),
    { x: floorData.stairwell.doorX, z: floorData.stairwell.doorZ, r: 1.75 },
    ...(floorData.entranceDoor
      ? [{ x: floorData.entranceDoor.x, z: floorData.entranceDoor.z, r: 1.75 }]
      : []),
    ...(floorData.breaker ? [{ x: floorData.breaker.x, z: floorData.breaker.z, r: 1.25 }] : []),
    ...(f === 1 ? [{ x: 1.44, z: 6.4, r: 1.5 }] : []),
  ];

  const slots: CorridorWallSlot[] = [];
  for (const w of floorData.walls) {
    if (w.isParapet || w.isLintel || w.height < 2.5) continue;
    const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
    if (len < 1.6) continue;
    const mx = (w.x1 + w.x2) * 0.5;
    const mz = (w.z1 + w.z2) * 0.5;
    const tx = (w.x2 - w.x1) / len;
    const tz = (w.z2 - w.z1) / len;
    for (const sign of [1, -1] as const) {
      const nx = -tz * sign;
      const nz = tx * sign;
      const probe = worldToCell(
        mx + nx * 0.9,
        mz + nz * 0.9,
        floorData.gridCols,
        floorData.gridRows
      );
      const ch = floorData.grid[probe.row]?.[probe.col];
      const isOpenCorridor = ch === '.' || (f === 1 && ch === 'S');
      if (!isOpenCorridor) continue;

      const wx = mx + nx * 0.145;
      const wz = mz + nz * 0.145;
      if (occupied.some((o) => Math.hypot(o.x - wx, o.z - wz) < o.r)) continue;

      slots.push({
        mx,
        mz,
        nx,
        nz,
        tx,
        tz,
        rotY: Math.atan2(nx, nz),
        len,
        distSpawn: Math.hypot(wx - floorData.spawn.x, wz - floorData.spawn.z),
        wallTheme: w.wallTheme,
      });
    }
  }

  slots.sort((a, b) => a.distSpawn - b.distSpawn);
  return slots;
}

/**
 * Mounts floor-level 1999 bulletin board (showing black-stamp forged notice on 5F/6F),
 * electrical safety posters (burnt variant on 6F near 603 fire origin), and
 * deterministic "牛皮癣" wall stickers on unobstructed corridor wall surfaces.
 */
export function createFloorWallDecalsGroup(
  floorData: CompiledFloorData,
  textures: CorridorTextureSet
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = `FloorWallDecals_${floorData.floorNumber}F`;

  const slots = findUnobstructedWallSlots(floorData);
  const usedSlots: CorridorWallSlot[] = [];
  const takeSlot = (predicate?: (s: CorridorWallSlot) => boolean): CorridorWallSlot | null => {
    for (const s of slots) {
      if (usedSlots.some((u) => Math.hypot(u.mx - s.mx, u.mz - s.mz) < 2.2)) continue;
      if (!predicate || predicate(s)) {
        usedSlots.push(s);
        return s;
      }
    }
    return null;
  };

  // 1. Property bulletin board near entrance/main corridor on every floor (5F & 6F show forged notice)
  const boardSlot = takeSlot((s) => s.len >= 2.2) ?? takeSlot();
  if (boardSlot) {
    const showFakeNotice = floorData.floorNumber === 5 || floorData.floorNumber === 6;
    const board = createBulletinBoardGroup(textures, { showFakeNotice });
    board.position.set(
      boardSlot.mx + boardSlot.nx * 0.155,
      1.56,
      boardSlot.mz + boardSlot.nz * 0.155
    );
    board.rotation.y = boardSlot.rotY;
    group.add(board);
  }

  const sharedGeos: THREE.BufferGeometry[] = [];
  const sharedMats: THREE.Material[] = [];

  // 2. Electrical safety poster (6F burnt variant near 603 fire origin; normal on 1F/3F/4F)
  const showBurntPoster = floorData.floorNumber === 6;
  const showNormalPoster =
    floorData.floorNumber === 1 || floorData.floorNumber === 3 || floorData.floorNumber === 4;
  if (showBurntPoster || showNormalPoster) {
    let posterSlot: CorridorWallSlot | null = null;
    if (showBurntPoster) {
      posterSlot =
        takeSlot((s) => s.wallTheme === 'burnt') ??
        takeSlot((s) => s.mx < 0 && s.mz < 0) ??
        takeSlot();
    } else {
      posterSlot = takeSlot();
    }
    if (posterSlot) {
      const posterGeo = new THREE.PlaneGeometry(0.48, 0.64);
      const posterMat = new THREE.MeshStandardMaterial({
        color: 0xbeb7a6,
        map: showBurntPoster
          ? textures.decals.posterSafetyBurnt
          : textures.decals.posterSafetyNormal,
        transparent: true,
        alphaTest: 0.3,
        roughness: 0.94,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      sharedGeos.push(posterGeo);
      sharedMats.push(posterMat);
      const poster = new THREE.Mesh(posterGeo, posterMat);
      poster.position.set(
        posterSlot.mx + posterSlot.nx * 0.142,
        1.58,
        posterSlot.mz + posterSlot.nz * 0.142
      );
      poster.rotation.y = posterSlot.rotY;
      poster.castShadow = false;
      poster.receiveShadow = true;
      poster.userData.noShadowCast = true;
      group.add(poster);
    }
  }

  // 3. Deterministic "牛皮癣" wall stickers (1–2 per floor)
  const koupiCount = floorData.floorNumber === 7 ? 1 : 2;
  const koupiGeo = new THREE.PlaneGeometry(0.28, 0.42);
  let hasKoupi = false;
  const koupiMats = new Map<KoupiDecalKind, THREE.MeshStandardMaterial>();
  let seed = (floorData.floorNumber * 7919 + 19991127) >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };

  for (let i = 0; i < koupiCount; i++) {
    const slot = takeSlot();
    if (!slot) break;
    const h = nextRand();
    const kind = KOUPI_KINDS[(h + floorData.floorNumber + i) % KOUPI_KINDS.length];
    let mat = koupiMats.get(kind);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: 0xbab3a0,
        map: textures.decals.koupi[kind],
        transparent: true,
        alphaTest: 0.3,
        roughness: 0.94,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      koupiMats.set(kind, mat);
      sharedMats.push(mat);
    }
    const along = (((h >> 4) % 5) - 2) * 0.24;
    const yPos = 1.38 + (((h >> 8) % 5) - 2) * 0.06;
    const tilt = (((h >> 12) % 7) - 3) * 0.022;
    const sticker = new THREE.Mesh(koupiGeo, mat);
    sticker.position.set(
      slot.mx + slot.nx * 0.142 + slot.tx * along,
      yPos,
      slot.mz + slot.nz * 0.142 + slot.tz * along
    );
    sticker.rotation.y = slot.rotY;
    sticker.rotation.z = tilt;
    sticker.castShadow = false;
    sticker.receiveShadow = true;
    sticker.userData.noShadowCast = true;
    group.add(sticker);
    hasKoupi = true;
  }

  if (hasKoupi) {
    sharedGeos.push(koupiGeo);
  } else {
    koupiGeo.dispose();
  }

  return {
    group,
    dispose: () => {
      const disposedGeos = new Set<THREE.BufferGeometry>(sharedGeos);
      const disposedMats = new Set<THREE.Material>(sharedMats);
      group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.geometry) disposedGeos.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => disposedMats.add(m));
        } else if (obj.material) {
          disposedMats.add(obj.material);
        }
      });
      disposedGeos.forEach((g) => g.dispose());
      disposedMats.forEach((m) => m.dispose());
    },
  };
}
