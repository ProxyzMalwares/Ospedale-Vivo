import * as THREE from 'three';
import { ITEMS, SCRUB_COLORS } from '../shared/hospitalData';
import type { ItemType, PatientSpriteId, ScrubColor } from '../shared/types';
import { getDoctorSprite, getPatientSprite, type ProcessedSprite } from './spriteProcessor';
import {
  createBrushedSteel1024,
  createFabricTexture1024,
  createNameTagTexture,
} from './hospital3DTextures';

export interface ArticulatedCharacter {
  root: THREE.Group;
  billboardPivot: THREE.Group;
  spriteMesh: THREE.Mesh;
  spriteMat: THREE.MeshBasicMaterial;
  shadowMesh: THREE.Mesh;
  heldGroup: THREE.Group;
  nameSprite: THREE.Sprite;
  walkPhase: number;
  walkWeight: number;
  heldSignature: string;
  currentColor: ScrubColor;
  kind: 'doctor' | 'patient';
  patientSpriteId?: PatientSpriteId;
  textureBound: boolean;
  targetHeight: number;
}

export interface FirstPersonViewmodel {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  heldMount: THREE.Group;
  heldSignature: string;
  walkPhase: number;
  walkWeight: number;
}

const fabricCache = new Map<string, THREE.CanvasTexture>();
const spriteTexCache = new Map<string, THREE.CanvasTexture>();
let cachedSteelTex: THREE.CanvasTexture | null = null;

function getFabric(hex: string, maxAnisotropy: number): THREE.CanvasTexture {
  let tex = fabricCache.get(hex);
  if (!tex) {
    tex = createFabricTexture1024(hex, maxAnisotropy);
    fabricCache.set(hex, tex);
  }
  return tex;
}

function getSteel(maxAnisotropy: number): THREE.CanvasTexture {
  if (!cachedSteelTex) {
    cachedSteelTex = createBrushedSteel1024(maxAnisotropy);
  }
  return cachedSteelTex;
}

function getTextureFromSprite(key: string, sp: ProcessedSprite, maxAnisotropy: number): THREE.CanvasTexture {
  let tex = spriteTexCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(sp.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    spriteTexCache.set(key, tex);
  }
  return tex;
}

export function buildHeldPropMesh(item: ItemType, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const def = ITEMS[item];
  const steelTex = getSteel(maxAnisotropy);

  if (item === 'defibrillatore') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.22),
      new THREE.MeshPhysicalMaterial({
        color: 0xdc2626,
        roughness: 0.28,
        metalness: 0.15,
        clearcoat: 0.75,
        clearcoatRoughness: 0.18,
      })
    );
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.12, 0.025),
      new THREE.MeshStandardMaterial({
        color: 0x052e16,
        emissive: 0x10b981,
        emissiveIntensity: 0.75,
        roughness: 0.22,
      })
    );
    panel.position.set(0, 0.03, 0.105);
    const padL = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.045, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 })
    );
    padL.position.set(-0.09, 0.125, 0);
    const padR = padL.clone();
    padR.position.x = 0.09;
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.014, 10, 18, Math.PI),
      new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.25, metalness: 0.88 })
    );
    handle.position.set(0, 0.115, -0.02);
    g.add(body, panel, padL, padR, handle);
  } else if (item === 'monitor_ecg') {
    const unit = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.24, 0.16),
      new THREE.MeshPhysicalMaterial({
        color: 0x1e293b,
        roughness: 0.32,
        metalness: 0.35,
        clearcoat: 0.45,
      })
    );
    const scr = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.16),
      new THREE.MeshStandardMaterial({
        color: 0x031812,
        emissive: 0x14b8a6,
        emissiveIntensity: 0.9,
      })
    );
    scr.position.set(0, 0.015, 0.083);
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.014, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.22, metalness: 0.88 })
    );
    handle.position.set(0, 0.12, 0);
    g.add(unit, scr, handle);
  } else if (item === 'ossigeno') {
    const tank = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068, 0.3, 10, 16),
      new THREE.MeshPhysicalMaterial({
        color: 0x0284c7,
        roughness: 0.22,
        metalness: 0.65,
        clearcoat: 0.8,
      })
    );
    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, 0.08, 12),
      new THREE.MeshStandardMaterial({ map: steelTex, metalness: 0.92, roughness: 0.18 })
    );
    valve.position.y = 0.22;
    g.add(tank, valve);
  } else if (
    item === 'adrenalina' ||
    item === 'amiodarone' ||
    item === 'atropina' ||
    item === 'adenosina' ||
    item === 'morfina'
  ) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.18, 14),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.52,
        roughness: 0.1,
        metalness: 0.1,
      })
    );
    barrel.rotation.x = Math.PI / 2;
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.1, 12),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(def.color),
        emissive: new THREE.Color(def.color),
        emissiveIntensity: 0.45,
        roughness: 0.2,
      })
    );
    liquid.rotation.x = Math.PI / 2;
    liquid.position.z = 0.018;
    const needle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0025, 0.0025, 0.09, 6),
      new THREE.MeshStandardMaterial({ map: steelTex, metalness: 0.95, roughness: 0.15 })
    );
    needle.rotation.x = Math.PI / 2;
    needle.position.z = 0.13;
    const plunger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.12, 10),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(def.color), roughness: 0.4 })
    );
    plunger.rotation.x = Math.PI / 2;
    plunger.position.z = -0.11;
    g.add(barrel, liquid, needle, plunger);
  } else {
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.16, 0.15),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(def.color),
        roughness: 0.34,
        metalness: 0.12,
        clearcoat: 0.45,
      })
    );
    const crossV = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.095, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    crossV.position.z = 0.078;
    const crossH = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.032, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    crossH.position.z = 0.078;
    g.add(caseMesh, crossV, crossH);
  }
  return g;
}

/**
 * Photorealistic full-body human billboard with soft shadow, real photographic texture,
 * and smooth walking / breathing / CPR motion (ZERO boxy geometric shapes!).
 */
function createPhotorealHuman(
  kind: 'doctor' | 'patient',
  scrubColor: ScrubColor,
  patientSpriteId: PatientSpriteId | undefined,
  labelTitle: string,
  labelSub: string,
  badgeHex: string,
  shadowTex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isLocal = false
): ArticulatedCharacter {
  const root = new THREE.Group();
  const billboardPivot = new THREE.Group();
  root.add(billboardPivot);

  const targetHeight = kind === 'doctor' ? 1.82 : 1.74;

  // Soft realistic ground contact shadow
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.9),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.014;
  root.add(shadowMesh);

  if (isLocal) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.45, 32),
      new THREE.MeshBasicMaterial({
        color: 0x0d9488,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    root.add(ring);
  }

  // Real photographic human cutout plane (zero white border, alpha-tested)
  const sp = kind === 'doctor' ? getDoctorSprite(scrubColor) : getPatientSprite(patientSpriteId || 'patient_male');
  const tex = sp
    ? getTextureFromSprite(
        kind === 'doctor' ? `doc_${scrubColor}` : `pat_${patientSpriteId || 'patient_male'}`,
        sp,
        maxAnisotropy
      )
    : null;

  const spriteMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.22,
    side: THREE.DoubleSide,
    color: tex ? 0xffffff : 0xcccccc,
  });

  const aspect = sp?.aspect || 0.46;
  const spriteGeo = new THREE.PlaneGeometry(targetHeight * aspect, targetHeight);
  spriteGeo.translate(0, targetHeight / 2, 0);

  const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
  spriteMesh.renderOrder = 4;
  billboardPivot.add(spriteMesh);

  // Subtle drop shadow card on ground if running on hardware GL (fake volumetric grounded look)
  const heldGroup = new THREE.Group();
  heldGroup.position.set(0.28, 1.06, 0.14);
  billboardPivot.add(heldGroup);

  const tagTex = createNameTagTexture(labelTitle, labelSub, badgeHex, maxAnisotropy);
  const nameSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false })
  );
  nameSprite.scale.set(1.38, 0.35, 1);
  nameSprite.position.set(0, targetHeight + 0.26, 0);
  nameSprite.renderOrder = 20;
  root.add(nameSprite);

  return {
    root,
    billboardPivot,
    spriteMesh,
    spriteMat,
    shadowMesh,
    heldGroup,
    nameSprite,
    walkPhase: Math.random() * Math.PI * 2,
    walkWeight: 0,
    heldSignature: '',
    currentColor: scrubColor,
    kind,
    patientSpriteId,
    textureBound: Boolean(tex),
    targetHeight,
  };
}

export function createArticulatedDoctor(
  name: string,
  role: string,
  scrubColor: ScrubColor,
  shadowTex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isLocal = false
): ArticulatedCharacter {
  return createPhotorealHuman(
    'doctor',
    scrubColor,
    undefined,
    isLocal ? `${name} (Tu)` : name,
    role,
    isLocal ? 'rgba(13,148,136,0.92)' : 'rgba(15,23,42,0.86)',
    shadowTex,
    maxAnisotropy,
    isLocal
  );
}

export function createArticulatedPatient(
  name: string,
  spriteId: PatientSpriteId,
  shadowTex: THREE.CanvasTexture,
  maxAnisotropy: number,
  statusLabel: string,
  badgeHex: string
): ArticulatedCharacter {
  return createPhotorealHuman(
    'patient',
    'teal',
    spriteId,
    name,
    statusLabel,
    badgeHex,
    shadowTex,
    maxAnisotropy,
    false
  );
}

export function animateArticulatedCharacter(
  char: ArticulatedCharacter,
  walking: boolean,
  heldItems: ItemType[],
  dt: number,
  elapsed: number,
  isCprActive = false,
  maxAnisotropy = 4,
  cameraPos?: THREE.Vector3
) {
  // Late-bind photographic texture cleanly once ensureSpritesLoaded finishes
  if (!char.textureBound) {
    const sp =
      char.kind === 'doctor'
        ? getDoctorSprite(char.currentColor)
        : getPatientSprite(char.patientSpriteId || 'patient_male');
    if (sp) {
      const tex = getTextureFromSprite(
        char.kind === 'doctor'
          ? `doc_${char.currentColor}`
          : `pat_${char.patientSpriteId || 'patient_male'}`,
        sp,
        maxAnisotropy
      );
      char.spriteMat.map = tex;
      char.spriteMat.color.setHex(0xffffff);
      char.spriteMat.needsUpdate = true;

      const geo = new THREE.PlaneGeometry(char.targetHeight * sp.aspect, char.targetHeight);
      geo.translate(0, char.targetHeight / 2, 0);
      char.spriteMesh.geometry.dispose();
      char.spriteMesh.geometry = geo;
      char.textureBound = true;
    }
  }

  // Smoothly turn photorealistic person to face the viewer along Y axis (zero flat-edge distortion!)
  if (cameraPos) {
    const dx = cameraPos.x - char.root.position.x;
    const dz = cameraPos.z - char.root.position.z;
    char.billboardPivot.rotation.y = Math.atan2(dx, dz) - char.root.rotation.y;
  }

  // Sync carried 3D equipment
  const sig = heldItems.join(',');
  if (sig !== char.heldSignature) {
    char.heldSignature = sig;
    while (char.heldGroup.children.length > 0) {
      char.heldGroup.remove(char.heldGroup.children[0]);
    }
    heldItems.slice(0, 2).forEach((item, idx) => {
      const prop = buildHeldPropMesh(item, maxAnisotropy);
      prop.scale.setScalar(0.85);
      prop.position.set(idx * -0.45, idx * 0.04, 0.08);
      char.heldGroup.add(prop);
    });
  }

  // Realistic organic gait motion (vertical heel-strike bounce + slight hip roll + breathing!)
  char.walkWeight = THREE.MathUtils.damp(char.walkWeight, walking ? 1 : 0, 10, dt);
  if (walking) char.walkPhase += dt * 9.8;

  const w = char.walkWeight;
  const bounce = Math.abs(Math.sin(char.walkPhase)) * 0.055 * w;
  const breath = Math.sin(elapsed * 2.0 + char.walkPhase * 0.1) * 0.008 * (1 - w);
  const sway = Math.sin(char.walkPhase) * 0.032 * w;

  if (isCprActive) {
    const press = Math.sin(elapsed * 12) * 0.06;
    char.billboardPivot.position.y = press;
    char.billboardPivot.rotation.z = 0;
  } else {
    char.billboardPivot.position.y = bounce + breath;
    char.billboardPivot.rotation.z = sway;
  }

  // Subtle shadow pulsing in sync with step bounce
  const shScale = 1 - bounce * 1.4;
  char.shadowMesh.scale.set(shScale, shScale, 1);
}

/**
 * Photorealistic lying patient head & shoulders resting smoothly on the ICU bed pillow
 */
export function createLyingPatientHeadMesh(spriteId: PatientSpriteId): THREE.Group {
  const g = new THREE.Group();
  const sp = getPatientSprite(spriteId);

  const portraitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
  });

  if (sp?.portraitDataUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.beginPath();
      ctx.ellipse(128, 132, 102, 114, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, 0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      portraitMat.map = tex;
      portraitMat.needsUpdate = true;
    };
    img.src = sp.portraitDataUrl;
  }

  const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.44), portraitMat);
  facePlane.rotation.x = -Math.PI / 2 + 0.18;
  facePlane.rotation.z = Math.PI / 2;
  facePlane.position.set(0, 0.08, 0);
  g.add(facePlane);

  return g;
}

/**
 * Realistic First-Person Doctor Viewmodel attached to camera:
 * white coat cuffs, colored scrub wrists, nitrile blue gloved hands & 3D medical gear.
 */
export function createFirstPersonViewmodel(
  scrubColor: ScrubColor,
  maxAnisotropy: number
): FirstPersonViewmodel {
  const root = new THREE.Group();
  const scrubHex = SCRUB_COLORS[scrubColor].hex;

  const matCoat = new THREE.MeshPhysicalMaterial({
    map: getFabric('#f6f9fc', maxAnisotropy),
    roughness: 0.65,
    sheen: 0.35,
  });
  const matScrub = new THREE.MeshPhysicalMaterial({
    map: getFabric(scrubHex, maxAnisotropy),
    roughness: 0.62,
  });
  const matGlove = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.32,
    metalness: 0.06,
    clearcoat: 0.45,
    clearcoatRoughness: 0.25,
  });

  const buildFpArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.072, 0.52, 16), matCoat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.08, 16), matScrub);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, 0, -0.11);

    const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.09, 6, 10), matGlove);
    hand.rotation.x = -Math.PI / 2.2;
    hand.scale.set(1.15, 1, 0.6);
    hand.position.set(0, 0.006, -0.18);

    arm.add(sleeve, cuff, hand);
    arm.position.set(side * 0.33, -0.28, -0.44);
    arm.rotation.y = side * 0.22;
    arm.rotation.x = 0.08;
    return arm;
  };

  const leftArm = buildFpArm(-1);
  const rightArm = buildFpArm(1);

  const heldMount = new THREE.Group();
  heldMount.position.set(0.22, -0.22, -0.58);

  root.add(leftArm, rightArm, heldMount);

  return {
    root,
    leftArm,
    rightArm,
    heldMount,
    heldSignature: '',
    walkPhase: 0,
    walkWeight: 0,
  };
}

export function animateFirstPersonViewmodel(
  vm: FirstPersonViewmodel,
  walking: boolean,
  heldItems: ItemType[],
  dt: number,
  elapsed: number,
  isCprActive: boolean,
  maxAnisotropy: number
) {
  const sig = heldItems.join(',');
  if (sig !== vm.heldSignature) {
    vm.heldSignature = sig;
    while (vm.heldMount.children.length > 0) {
      vm.heldMount.remove(vm.heldMount.children[0]);
    }
    if (heldItems[0]) {
      const prop = buildHeldPropMesh(heldItems[0], maxAnisotropy);
      prop.scale.setScalar(0.84);
      prop.rotation.y = -0.35;
      vm.heldMount.add(prop);
    }
  }

  vm.walkWeight = THREE.MathUtils.damp(vm.walkWeight, walking ? 1 : 0, 10, dt);
  if (walking) vm.walkPhase += dt * 9.8;

  const w = vm.walkWeight;
  const bobX = Math.cos(vm.walkPhase) * 0.015 * w;
  const bobY = Math.abs(Math.sin(vm.walkPhase)) * 0.017 * w;
  const breath = Math.sin(elapsed * 2.0) * 0.004;

  const hasItem = heldItems.length > 0;
  vm.leftArm.visible = isCprActive || hasItem || walking;
  vm.rightArm.visible = true;

  if (isCprActive) {
    const press = Math.sin(elapsed * 12) * 0.095;
    vm.leftArm.position.set(-0.18, -0.22 + press, -0.44);
    vm.rightArm.position.set(0.18, -0.22 + press, -0.44);
    vm.leftArm.rotation.set(0.32, -0.18, 0.12);
    vm.rightArm.rotation.set(0.32, 0.18, -0.12);
  } else {
    vm.leftArm.position.set(-0.34 + bobX * 0.8, (hasItem ? -0.31 : -0.38) + bobY + breath, -0.45);
    vm.rightArm.position.set(0.31 - bobX * 0.8, (hasItem ? -0.23 : -0.33) + bobY + breath, -0.46);
    vm.leftArm.rotation.set(0.08, -0.26, 0);
    vm.rightArm.rotation.set(0.06, 0.22, 0);
  }

  vm.heldMount.position.set(0.2 - bobX * 0.65, -0.21 + bobY * 0.85 + breath, -0.58);
}
