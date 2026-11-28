import * as THREE from 'three';
import type { CorridorTextureSet } from './corridorTextures';

export interface MeterBoxRig {
  group: THREE.Group;
  doorPivot: THREE.Group;
  discs: THREE.Mesh[];
  ledMat: THREE.MeshStandardMaterial;
  sparkGroup: THREE.Group;
}

export interface Door404Rig {
  group: THREE.Group;
  innerDoorPivot: THREE.Group;
  ghostHandGroup: THREE.Group;
}

export interface CorridorLampRig {
  group: THREE.Group;
  bulbMat: THREE.MeshStandardMaterial;
}

export interface RedShoesRig {
  group: THREE.Group;
  baseZ: number;
}

export interface ApparitionRig {
  group: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
}

export interface BatteryPickupRig {
  group: THREE.Group;
  glintMat: THREE.MeshBasicMaterial;
  glintRing: THREE.Mesh;
  brassMat: THREE.MeshStandardMaterial;
  hitboxMesh: THREE.Mesh;
}

/**
 * Composite 10-part 1999 Centralized Electric Meter Box mounted flush on the corridor wall.
 * Includes steel cabinet, hinged door with hazard plaque, conduit pipes, 4 analog glass-domed
 * meters with spinning aluminum discs, red indicator LED, and hidden electric spark cluster.
 */
export function createMeterBoxGroup(textures: CorridorTextureSet): MeterBoxRig {
  const group = new THREE.Group();

  const cabinetMat = new THREE.MeshStandardMaterial({
    color: 0x203a2b,
    roughness: 0.72,
    metalness: 0.35,
  });
  const rustTrimMat = new THREE.MeshStandardMaterial({
    color: 0x4b2a1d,
    roughness: 0.86,
    metalness: 0.25,
  });
  const conduitMat = new THREE.MeshStandardMaterial({
    color: 0x3b443e,
    roughness: 0.42,
    metalness: 0.78,
  });
  const innerBackMat = new THREE.MeshStandardMaterial({
    color: 0x101412,
    roughness: 0.9,
    metalness: 0.15,
  });
  const meterBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e1c,
    roughness: 0.55,
    metalness: 0.4,
  });
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xc8cdc5,
    roughness: 0.22,
    metalness: 0.88,
  });
  const glassDomeMat = new THREE.MeshStandardMaterial({
    color: 0xdce4da,
    roughness: 0.12,
    metalness: 0.08,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.hazardSignMap,
    roughness: 0.65,
    metalness: 0.2,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff2b20,
    emissive: 0xd9241b,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // 1. Cabinet shell (top, bottom, left, right, back) so opening door reveals interior cavity
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.94, 0.04), innerBackMat);
  back.position.set(0, 0, -0.11);
  group.add(back);

  const topPanel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.26), cabinetMat);
  topPanel.position.set(0, 0.47, 0);
  const botPanel = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.26), rustTrimMat);
  botPanel.position.set(0, -0.47, 0);
  const leftPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.26), cabinetMat);
  leftPanel.position.set(-0.375, 0, 0);
  const rightPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.94, 0.26), cabinetMat);
  rightPanel.position.set(0.375, 0, 0);
  group.add(topPanel, botPanel, leftPanel, rightPanel);

  // 2. Top and bottom industrial iron conduit pipes
  const pipeGeoTop = new THREE.CylinderGeometry(0.024, 0.024, 1.15, 12);
  const pipe1 = new THREE.Mesh(pipeGeoTop, conduitMat);
  pipe1.position.set(-0.18, 1.05, -0.02);
  const pipe2 = new THREE.Mesh(pipeGeoTop, conduitMat);
  pipe2.position.set(-0.08, 1.05, -0.02);
  const pipeBot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.1, 12), conduitMat);
  pipeBot.position.set(0, -1.02, -0.02);
  group.add(pipe1, pipe2, pipeBot);

  // 3. Four analog glass-domed electric meters + spinning aluminum discs
  const discs: THREE.Mesh[] = [];
  const meterPositions: [number, number][] = [
    [-0.17, 0.2],
    [0.17, 0.2],
    [-0.17, -0.18],
    [0.17, -0.18],
  ];
  const meterCylGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.07, 18);
  const discGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.01, 16);
  const domeGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.06, 18);

  meterPositions.forEach(([mx, my]) => {
    const meterBase = new THREE.Mesh(meterCylGeo, meterBodyMat);
    meterBase.rotation.x = Math.PI / 2;
    meterBase.position.set(mx, my, -0.055);
    group.add(meterBase);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.set(mx, my - 0.02, -0.005);
    group.add(disc);
    discs.push(disc);

    const dome = new THREE.Mesh(domeGeo, glassDomeMat);
    dome.rotation.x = Math.PI / 2;
    dome.position.set(mx, my, 0.005);
    dome.renderOrder = 3;
    group.add(dome);
  });

  // 4. Center crimson indicator LED
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.085, 0.04), ledMat);
  led.position.set(0, 0.02, -0.05);
  group.add(led);

  // 5. Electric arc spark cluster (hidden until meter_arc_jolt trigger)
  const sparkGroup = new THREE.Group();
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0x9ce2ff });
  const sparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.09);
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Mesh(sparkGeo, sparkMat);
    const angle = (i / 8) * Math.PI * 2;
    s.position.set(
      Math.cos(angle) * 0.14,
      Math.sin(angle) * 0.14,
      0.06 + (i % 3) * 0.04
    );
    s.rotation.set(angle * 0.5, angle, angle * 0.7);
    sparkGroup.add(s);
  }
  sparkGroup.visible = false;
  group.add(sparkGroup);

  // 6. Hinged cabinet front door (pivots on far edge so opening swings away from player)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.38, 0, 0.13);

  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.92, 0.03), cabinetMat);
  doorLeaf.position.set(-0.39, 0, 0);
  doorPivot.add(doorLeaf);

  const hazardPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), hazardMat);
  hazardPlate.position.set(-0.39, 0.04, 0.017);
  doorPivot.add(hazardPlate);

  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.04), conduitMat);
  latch.position.set(-0.72, 0, 0.025);
  doorPivot.add(latch);

  group.add(doorPivot);

  return { group, doorPivot, discs, ledMat, sparkGroup };
}

/**
 * Composite 1999 Door 404 Entrance with solid flanking concrete jambs, outer iron security bars,
 * hinged inner door leaf, brass peephole, faded red couplets, enamel 404 plaque, and hidden ghost hand.
 */
export function createDoor404Group(textures: CorridorTextureSet): Door404Rig {
  const group = new THREE.Group();

  const jambMat = new THREE.MeshStandardMaterial({
    color: 0x2c342e,
    roughness: 0.88,
    metalness: 0.1,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x28352c,
    roughness: 0.62,
    metalness: 0.65,
  });
  const innerDoorMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c20,
    roughness: 0.8,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc29b45,
    roughness: 0.28,
    metalness: 0.88,
  });
  const plaqueMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.doorPlaqueMap,
    roughness: 0.35,
    metalness: 0.25,
  });
  const coupletMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.coupletMap,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Solid recessed doorframe jambs (bottom-center pivot y=0)
  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.24), jambMat);
  leftJamb.position.set(-0.66, 1.14, 0);
  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.24), jambMat);
  rightJamb.position.set(0.66, 1.14, 0);
  const topHeader = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 0.26), jambMat);
  topHeader.position.set(0, 2.28, 0);
  group.add(leftJamb, rightJamb, topHeader);

  // Dark room void behind door
  const voidMat = new THREE.MeshBasicMaterial({ color: 0x020302 });
  const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 2.2), voidMat);
  voidPlane.position.set(0, 1.1, -0.14);
  group.add(voidPlane);

  // Hinged inner door + iron grille (pivots on right edge so left crack opens)
  const innerDoorPivot = new THREE.Group();
  innerDoorPivot.position.set(0.58, 0, -0.02);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.18, 0.06), innerDoorMat);
  doorPanel.position.set(-0.58, 1.09, 0);
  innerDoorPivot.add(doorPanel);

  // Vertical iron security bars
  const barGeo = new THREE.CylinderGeometry(0.014, 0.014, 2.08, 8);
  for (let i = 0; i < 5; i++) {
    const bar = new THREE.Mesh(barGeo, ironMat);
    bar.position.set(-0.98 + i * 0.2, 1.09, 0.045);
    innerDoorPivot.add(bar);
  }
  const midCrossBar = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.34, 0.04), ironMat);
  midCrossBar.position.set(-0.58, 1.02, 0.042);
  innerDoorPivot.add(midCrossBar);

  // Brass peephole & handle
  const peephole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 12), brassMat);
  peephole.rotation.x = Math.PI / 2;
  peephole.position.set(-0.58, 1.56, 0.04);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.06), brassMat);
  handle.position.set(-1.04, 1.0, 0.06);
  innerDoorPivot.add(peephole, handle);

  // Slightly ajar at rest to create quiet dread
  innerDoorPivot.rotation.y = 0.06;
  group.add(innerDoorPivot);

  // Enamel 404 plaque above doorframe
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.17, 0.02), plaqueMat);
  plaque.position.set(0, 2.44, 0.12);
  group.add(plaque);

  // Flanking faded Spring Festival couplets
  const coupletGeo = new THREE.PlaneGeometry(0.16, 1.15);
  const leftCouplet = new THREE.Mesh(coupletGeo, coupletMat);
  leftCouplet.position.set(-0.84, 1.38, 0.13);
  const rightCouplet = new THREE.Mesh(coupletGeo, coupletMat);
  rightCouplet.position.set(0.84, 1.38, 0.13);
  group.add(leftCouplet, rightCouplet);

  // Composite pale ghost hand clutching left jamb (hidden until door_404_hands trigger)
  const ghostHandGroup = new THREE.Group();
  const paleSkinMat = new THREE.MeshStandardMaterial({
    color: 0xd0dad1,
    emissive: 0x324436,
    emissiveIntensity: 0.78,
    roughness: 0.68,
    metalness: 0.02,
  });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.03), paleSkinMat);
  ghostHandGroup.add(palm);

  const fingerGeo = new THREE.CapsuleGeometry(0.011, 0.075, 4, 8);
  for (let f = 0; f < 4; f++) {
    const finger = new THREE.Mesh(fingerGeo, paleSkinMat);
    finger.rotation.z = Math.PI / 2 + (f - 1.5) * 0.12;
    finger.position.set(-0.065, 0.042 - f * 0.027, 0.015);
    ghostHandGroup.add(finger);
  }
  const thumb = new THREE.Mesh(fingerGeo, paleSkinMat);
  thumb.rotation.z = Math.PI / 3;
  thumb.position.set(-0.04, -0.055, 0.02);
  ghostHandGroup.add(thumb);

  ghostHandGroup.scale.setScalar(1.55);
  ghostHandGroup.position.set(-0.56, 1.24, 0.14);
  ghostHandGroup.visible = false;
  group.add(ghostHandGroup);

  return { group, innerDoorPivot, ghostHandGroup };
}

/**
 * Composite pair of traditional crimson embroidered cloth shoes seated flush at y=0
 * with soft radial contact shadows underneath.
 */
export function createRedShoesGroup(textures: CorridorTextureSet): RedShoesRig {
  const group = new THREE.Group();

  const satinMat = new THREE.MeshStandardMaterial({
    color: 0x8f1816,
    roughness: 0.42,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0xded6be,
    roughness: 0.88,
    metalness: 0.02,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd9ae52,
    roughness: 0.35,
    metalness: 0.75,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const buildSingleShoe = (offsetX: number, yaw: number) => {
    const shoe = new THREE.Group();
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.018, 0.25), soleMat);
    sole.position.set(0, 0.009, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.052, 0.23), satinMat);
    upper.position.set(0, 0.042, -0.005);
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), satinMat);
    toeCap.scale.set(1, 0.62, 1.25);
    toeCap.position.set(0, 0.036, 0.105);
    const embroidery = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.055), goldTrimMat);
    embroidery.position.set(0, 0.068, 0.075);

    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.012, 0);

    shoe.add(shadow, sole, upper, toeCap, embroidery);
    shoe.position.set(offsetX, 0, 0);
    shoe.rotation.y = yaw;
    return shoe;
  };

  group.add(buildSingleShoe(-0.085, 0.14), buildSingleShoe(0.095, -0.08));
  return { group, baseZ: -4.65 };
}

/**
 * Composite 5-part overhead 1999 enamel corridor bulb assembly using LatheGeometry shade.
 */
export function createCorridorLampGroup(): CorridorLampRig {
  const group = new THREE.Group();

  const enamelMat = new THREE.MeshStandardMaterial({
    color: 0x1b3426,
    roughness: 0.35,
    metalness: 0.55,
    side: THREE.DoubleSide,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1b,
    roughness: 0.85,
  });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xe29f3e,
    emissiveIntensity: 3.2,
    roughness: 0.15,
  });

  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.03, 14), cordMat);
  canopy.position.set(0, 0, 0);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 8), cordMat);
  cord.position.set(0, -0.17, 0);
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.06, 12), cordMat);
  socket.position.set(0, -0.35, 0);

  // Vintage conical enamel reflector shade via LatheGeometry
  const shadePts = [
    new THREE.Vector2(0.028, 0),
    new THREE.Vector2(0.09, -0.035),
    new THREE.Vector2(0.19, -0.095),
    new THREE.Vector2(0.21, -0.105),
  ];
  const shade = new THREE.Mesh(new THREE.LatheGeometry(shadePts, 18), enamelMat);
  shade.position.set(0, -0.34, 0);

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 12), bulbMat);
  bulb.position.set(0, -0.43, 0);

  group.add(canopy, cord, socket, shade, bulb);
  return { group, bulbMat };
}

/**
 * Composite tall shadowy Peking-opera apparition silhouette (robe, shoulders, veiled head, pale sleeves)
 * that suddenly manifests down the corridor during horror triggers.
 */
export function createHorrorApparitionGroup(): ApparitionRig {
  const group = new THREE.Group();

  const robeMat = new THREE.MeshStandardMaterial({
    color: 0x260809,
    emissive: 0x3b0709,
    emissiveIntensity: 0.45,
    roughness: 0.92,
    transparent: true,
    opacity: 0.9,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xc8cfc4,
    emissive: 0x242823,
    emissiveIntensity: 0.55,
    roughness: 0.78,
    transparent: true,
    opacity: 0.92,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x050202 });

  // Lower opera gown silhouette (tapered cylinder)
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 1.32, 14), robeMat);
  skirt.position.set(0, 0.66, 0);
  // Shoulders & draped sleeves
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.2), robeMat);
  torso.position.set(0, 1.44, 0);
  const leftSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.68, 10), robeMat);
  leftSleeve.position.set(-0.27, 1.24, 0.04);
  leftSleeve.rotation.z = 0.14;
  const rightSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 0.68, 10), robeMat);
  rightSleeve.position.set(0.27, 1.24, 0.04);
  rightSleeve.rotation.z = -0.14;

  // Pale opera-painted face & hollow eyes
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), faceMat);
  head.scale.set(0.88, 1.15, 0.9);
  head.position.set(0, 1.79, 0.02);

  const eyeGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.046, 1.81, 0.13);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.046, 1.81, 0.13);

  group.add(skirt, torso, leftSleeve, rightSleeve, head, leftEye, rightEye);
  group.visible = false;

  return { group, materials: [robeMat, faceMat] };
}

/**
 * Composite 10-part procedural 1999 vintage D-cell flashlight battery duo ("虎头牌 R20 1.5V"):
 * labeled steel-jacketed standing cell + LatheGeometry contoured insulator shoulder + brass positive
 * terminal + zinc crimped rim + paired resting second cell + radial contact shadow + polygonOffset
 * amber discovery ring + invisible simplified cylinder hitbox for fast raycast hover/click picking.
 * Pivoted flush at bottom-center (y = 0).
 */
export function createBatteryPickupGroup(
  textures: CorridorTextureSet,
  pickupId?: string
): BatteryPickupRig {
  const group = new THREE.Group();

  const labelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.batteryLabelMap,
    roughness: 0.56,
    metalness: 0.24,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x131614,
    roughness: 0.22,
    metalness: 0.14,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe6be5a,
    emissive: 0x5c420c,
    emissiveIntensity: 0.72,
    roughness: 0.2,
    metalness: 0.9,
  });
  const zincMat = new THREE.MeshStandardMaterial({
    color: 0xc2cac3,
    roughness: 0.26,
    metalness: 0.86,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xe8bf5c,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // 1. Soft radial contact shadow + polygonOffset floor discovery ring (zero Z-fighting)
  const contactShadow = new THREE.Mesh(new THREE.CircleGeometry(0.25, 18), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.02, 0);
  group.add(contactShadow);

  const glintRing = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.215, 24), glintMat);
  glintRing.rotation.x = -Math.PI / 2;
  glintRing.position.set(0, 0.024, 0);
  group.add(glintRing);

  // 2. Standing vintage D-cell battery with LatheGeometry contoured crimped shoulder
  const standingCell = new THREE.Group();
  standingCell.position.set(-0.045, 0, -0.02);

  const bottomRim = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 18), zincMat);
  bottomRim.position.set(0, 0.0075, 0);
  const bodyCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.128, 18), labelMat);
  bodyCyl.position.set(0, 0.078, 0);

  const shoulderPts = [
    new THREE.Vector2(0.046, 0),
    new THREE.Vector2(0.045, 0.008),
    new THREE.Vector2(0.036, 0.014),
    new THREE.Vector2(0.018, 0.016),
  ];
  const topCollar = new THREE.Mesh(new THREE.LatheGeometry(shoulderPts, 18), collarMat);
  topCollar.position.set(0, 0.141, 0);

  const brassCap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.018, 14), brassMat);
  brassCap.position.set(0, 0.162, 0);

  standingCell.add(bottomRim, bodyCyl, topCollar, brassCap);
  group.add(standingCell);

  // 3. Paired second battery resting horizontally beside it
  const lyingCell = new THREE.Group();
  const lieRim = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.012, 14), zincMat);
  lieRim.position.set(0, -0.068, 0);
  const lieBody = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.126, 16), labelMat);
  const lieCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.01, 14), collarMat);
  lieCollar.position.set(0, 0.066, 0);
  const lieCap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.016, 12), brassMat);
  lieCap.position.set(0, 0.076, 0);
  lyingCell.add(lieRim, lieBody, lieCollar, lieCap);
  lyingCell.rotation.z = Math.PI / 2;
  lyingCell.rotation.y = 0.42;
  lyingCell.position.set(0.055, 0.044, 0.045);
  group.add(lyingCell);

  // 4. Invisible simplified proxy cylinder hitbox for fast Three.js Raycaster hover & click
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitboxMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.28, 10), hitboxMat);
  hitboxMesh.position.set(0, 0.14, 0);
  hitboxMesh.userData.batteryPickupId = pickupId ?? '';
  group.add(hitboxMesh);

  return { group, glintMat, glintRing, brassMat, hitboxMesh };
}
