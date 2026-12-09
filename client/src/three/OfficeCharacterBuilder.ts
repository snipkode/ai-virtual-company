import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COMPANY_ROSTER, formatAgentLabel } from '../../../shared/roster';
import type { AgentActivityState } from '../../../shared/types';
import { createBadgeTexture } from './OfficeTextures';

export interface CharacterRig {
  id: string;
  title: string;
  accentColor: string;
  deskPos: { x: number; z: number };
  deskFacing: number;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  animSeed: number;
  coffeeCup: THREE.Group;
  statusRing: THREE.Mesh;
  monitorScreens: THREE.Mesh[];
  screenCanvas: HTMLCanvasElement;
  screenCtx: CanvasRenderingContext2D;
  screenTexture: THREE.CanvasTexture;
  lastScreenHash: string;
  lastScreenDrawMs: number;
  statusNote: string;
  latestLog: string;
  hasTask: boolean;
  labelSprite: THREE.Sprite;
  speechSprite: THREE.Sprite;
  lastSpeechText: string | null;
  targetPos: THREE.Vector3;
  targetRotY: number;
  activity: AgentActivityState;
  walkPhase: number;
}

export interface GhostObserverRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  haloRing: THREE.Mesh;
  orbitRing: THREE.Mesh;
  walkPhase: number;
  targetRotY: number;
}

export const ACTIVITY_COLORS: Record<AgentActivityState, number> = {
  idle: 0x64748b,
  walking: 0x38bdf8,
  working: 0x22c55e,
  meeting: 0xf59e0b,
  reviewing: 0xa855f7,
  deploying: 0xef4444,
  break: 0x10b981,
};

export function createBadgeSpriteHD(title: string, accentColor: string): THREE.Sprite {
  const texture = createBadgeTexture(title, accentColor);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  );
  sprite.scale.set(2.05, 0.41, 1);
  return sprite;
}

export function buildCharactersHD(
  scene: THREE.Scene,
  anisotropy: number,
  pickMeshes: THREE.Object3D[],
  deskBuilder: (
    x: number,
    z: number,
    facing: number,
    screenTexture: THREE.CanvasTexture,
    agentId: string,
    accentColor: string,
    isExecutive: boolean
  ) => THREE.Mesh[],
  renderInitialScreen: (rig: CharacterRig) => void
): Map<string, CharacterRig> {
  const rigs = new Map<string, CharacterRig>();

  for (const bp of COMPANY_ROSTER) {
    const isFemale = bp.gender === 'female';
    const app = bp.appearance;

    // 2x Hi-DPI 640x400 Workstation Display Canvas
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 640;
    screenCanvas.height = 400;
    const screenCtx = screenCanvas.getContext('2d')!;
    const screenTexture = new THREE.CanvasTexture(screenCanvas);
    screenTexture.colorSpace = THREE.SRGBColorSpace;
    screenTexture.anisotropy = anisotropy;

    const isExecutive = bp.department === 'executive';
    const monitorScreens = deskBuilder(
      bp.deskPos.x,
      bp.deskPos.z,
      bp.deskFacing,
      screenTexture,
      bp.id,
      bp.accentColor,
      isExecutive
    );

    const root = new THREE.Group();
    root.position.set(bp.deskPos.x, 0, bp.deskPos.z);
    root.rotation.y = bp.deskFacing;

    const statusRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.43, 36),
      new THREE.MeshBasicMaterial({
        color: ACTIVITY_COLORS.idle,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    statusRing.rotation.x = -Math.PI / 2;
    statusRing.position.y = 0.022;
    root.add(statusRing);

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const isHoodie = app.outfitStyle === 'tech_hoodie';
    const pantsColor =
      app.outfitStyle === 'tactical_vest'
        ? '#18181b'
        : isHoodie
          ? '#1e293b'
          : '#0f172a';
    const pantsMat = new THREE.MeshPhysicalMaterial({
      color: pantsColor,
      roughness: 0.78,
      metalness: 0.04,
      sheen: 0.35,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#64748b'),
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: isHoodie ? '#e2e8f0' : '#09090b',
      roughness: isHoodie ? 0.45 : 0.24,
      metalness: isHoodie ? 0.06 : 0.36,
    });
    const jacketMat = new THREE.MeshPhysicalMaterial({
      color: bp.shirtColor,
      roughness: isHoodie ? 0.84 : 0.6,
      metalness: 0.06,
      sheen: isHoodie ? 0.48 : 0.42,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(bp.accentColor).lerp(new THREE.Color('#ffffff'), 0.6),
    });
    const innerShirtMat = new THREE.MeshStandardMaterial({
      color: app.outfitStyle === 'creative_turtleneck' ? '#1e293b' : '#f8fafc',
      roughness: 0.52,
    });
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: bp.skinColor,
      roughness: 0.46,
      metalness: 0.01,
      clearcoat: 0.08,
      clearcoatRoughness: 0.72,
      sheen: 0.28,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color('#fda4af'),
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: bp.hairColor,
      roughness: 0.58,
      metalness: 0.1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: bp.accentColor,
      emissive: bp.accentColor,
      emissiveIntensity: 0.3,
      roughness: 0.32,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.9,
      roughness: 0.16,
      envMapIntensity: 1.35,
    });

    const registerPick = (mesh: THREE.Object3D) => {
      mesh.userData.agentId = bp.id;
      pickMeshes.push(mesh);
    };

    // High-Segment Articulated Legs + Sculpted Sneakers/Dress Shoes
    const legSpread = isFemale ? 0.082 : 0.098;
    const thighRadius = isFemale ? 0.067 : 0.075;
    const makeLeg = (offsetX: number) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(offsetX, 0.76, 0);

      const thigh = new THREE.Mesh(
        new THREE.CapsuleGeometry(thighRadius, 0.24, 10, 16),
        pantsMat
      );
      thigh.position.y = -0.18;
      thigh.castShadow = true;
      registerPick(thigh);
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.37, 0);
      hipPivot.add(kneePivot);

      const calf = new THREE.Mesh(
        new THREE.CapsuleGeometry(thighRadius * 0.8, 0.25, 10, 16),
        pantsMat
      );
      calf.position.y = -0.17;
      calf.castShadow = true;
      registerPick(calf);
      kneePivot.add(calf);

      const shoe = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.05, 0.1, 10, 14),
        shoeMat
      );
      shoe.rotation.x = Math.PI / 2;
      shoe.position.set(0, -0.36, 0.045);
      shoe.scale.set(isFemale ? 0.92 : 1.08, 1.0, 0.72);
      shoe.castShadow = true;
      kneePivot.add(shoe);

      // Clean white/dark outsole accent
      const sole = new THREE.Mesh(
        new RoundedBoxGeometry(isFemale ? 0.092 : 0.106, 0.018, 0.19, 2, 0.006),
        new THREE.MeshStandardMaterial({ color: isHoodie ? '#f8fafc' : '#18181b', roughness: 0.7 })
      );
      sole.position.set(0, -0.388, 0.045);
      kneePivot.add(sole);

      return { hipPivot, kneePivot };
    };
    const leftLegParts = makeLeg(-legSpread);
    const rightLegParts = makeLeg(legSpread);
    bodyGroup.add(leftLegParts.hipPivot, rightLegParts.hipPivot);

    // Pelvis, Belt & Metallic Buckle
    const pelvis = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isFemale ? 0.145 : 0.165,
        isFemale ? 0.17 : 0.16,
        0.12,
        24
      ),
      pantsMat
    );
    pelvis.position.y = 0.79;
    pelvis.scale.set(1.12, 1, 0.76);
    pelvis.castShadow = true;
    registerPick(pelvis);
    bodyGroup.add(pelvis);

    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isFemale ? 0.148 : 0.168,
        isFemale ? 0.148 : 0.168,
        0.034,
        24
      ),
      new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.32 })
    );
    belt.position.y = 0.84;
    belt.scale.set(1.12, 1, 0.77);
    bodyGroup.add(belt);

    const buckle = new THREE.Mesh(
      new RoundedBoxGeometry(0.052, 0.036, 0.022, 2, 0.005),
      metalMat
    );
    buckle.position.set(0, 0.84, 0.128);
    bodyGroup.add(buckle);

    // Torso Group & Tailored Outfit
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.85, 0);
    bodyGroup.add(torsoGroup);

    buildOutfitTorsoHD(
      torsoGroup,
      bp.gender,
      app.outfitStyle,
      app.accessory ?? 'none',
      jacketMat,
      innerShirtMat,
      accentMat,
      metalMat,
      registerPick
    );

    // Articulated Arms + Sculpted Hands + Smartwatch
    const shoulderX = isFemale ? 0.212 : 0.246;
    const armRadius = isFemale ? 0.045 : 0.054;
    const makeArm = (offsetX: number, addWatch: boolean) => {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(offsetX, 0.46, 0);

      const shoulderCap = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 1.28, 16, 14),
        jacketMat
      );
      shoulderPivot.add(shoulderCap);

      const upperArm = new THREE.Mesh(
        new THREE.CapsuleGeometry(armRadius, 0.18, 10, 14),
        jacketMat
      );
      upperArm.position.y = -0.13;
      upperArm.castShadow = true;
      registerPick(upperArm);
      shoulderPivot.add(upperArm);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.25, 0);
      shoulderPivot.add(elbowPivot);

      const forearm = new THREE.Mesh(
        new THREE.CapsuleGeometry(armRadius * 0.86, 0.17, 10, 14),
        jacketMat
      );
      forearm.position.y = -0.11;
      forearm.castShadow = true;
      registerPick(forearm);
      elbowPivot.add(forearm);

      if (app.outfitStyle === 'executive_suit' || app.outfitStyle === 'smart_blazer') {
        const cuff = new THREE.Mesh(
          new THREE.CylinderGeometry(armRadius * 0.9, armRadius * 0.9, 0.024, 16),
          innerShirtMat
        );
        cuff.position.y = -0.195;
        elbowPivot.add(cuff);
      }

      if (addWatch) {
        const watch = new THREE.Mesh(
          new THREE.CylinderGeometry(armRadius * 0.96, armRadius * 0.96, 0.025, 18),
          metalMat
        );
        watch.position.y = -0.18;
        elbowPivot.add(watch);

        const watchFace = new THREE.Mesh(
          new RoundedBoxGeometry(0.028, 0.024, 0.012, 2, 0.003),
          accentMat
        );
        watchFace.position.set(0, -0.18, armRadius * 0.92);
        elbowPivot.add(watchFace);
      }

      const handGroup = new THREE.Group();
      handGroup.position.y = -0.228;
      const palm = new THREE.Mesh(
        new RoundedBoxGeometry(armRadius * 1.25, armRadius * 1.55, armRadius * 0.95, 2, 0.012),
        skinMat
      );
      const fingers = new THREE.Mesh(
        new RoundedBoxGeometry(armRadius * 1.15, armRadius * 0.95, armRadius * 0.75, 2, 0.01),
        skinMat
      );
      fingers.position.set(0, -armRadius * 0.95, 0.008);
      fingers.rotation.x = 0.22;
      const thumb = new THREE.Mesh(
        new THREE.CapsuleGeometry(armRadius * 0.28, armRadius * 0.55, 6, 8),
        skinMat
      );
      thumb.position.set(offsetX < 0 ? armRadius * 0.65 : -armRadius * 0.65, -0.01, 0.024);
      thumb.rotation.z = offsetX < 0 ? -0.45 : 0.45;
      handGroup.add(palm, fingers, thumb);
      elbowPivot.add(handGroup);

      return { shoulderPivot, elbowPivot };
    };

    const leftArmParts = makeArm(-shoulderX, app.accessory === 'watch');
    const rightArmParts = makeArm(shoulderX, false);
    torsoGroup.add(leftArmParts.shoulderPivot, rightArmParts.shoulderPivot);

    // Ceramic Coffee Cup attached to Right Hand
    const coffeeCup = new THREE.Group();
    coffeeCup.position.set(0, -0.24, 0.055);
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.03, 0.075, 16),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 })
    );
    coffeeCup.add(mug);
    const coffeeTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.005, 14),
      new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.2 })
    );
    coffeeTop.position.y = 0.036;
    coffeeCup.add(coffeeTop);
    coffeeCup.visible = false;
    rightArmParts.elbowPivot.add(coffeeCup);

    // Neck & HD Sculpted Head
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isFemale ? 0.044 : 0.054,
        isFemale ? 0.052 : 0.062,
        0.095,
        18
      ),
      skinMat
    );
    neck.position.set(0, 0.52, 0);
    torsoGroup.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.66, 0);
    torsoGroup.add(headGroup);

    const { leftEyelid, rightEyelid } = buildFacialDetailsHD(
      headGroup,
      bp.gender,
      app,
      skinMat,
      hairMat,
      metalMat,
      accentMat,
      registerPick
    );
    buildHairStyleHD(headGroup, app.hairStyle, hairMat, accentMat);

    let animSeed = 0;
    for (let i = 0; i < bp.id.length; i++) {
      animSeed = (animSeed * 31 + bp.id.charCodeAt(i)) % 997;
    }

    // Role Label Sprite
    const labelSprite = createBadgeSpriteHD(formatAgentLabel(bp), bp.accentColor);
    labelSprite.position.set(0, 2.0, 0);
    root.add(labelSprite);

    // Speech Bubble Sprite (hidden until needed)
    const speechSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false })
    );
    speechSprite.position.set(0, 2.45, 0);
    speechSprite.scale.set(2.9, 0.65, 1);
    speechSprite.visible = false;
    root.add(speechSprite);

    scene.add(root);

    const initialRig: CharacterRig = {
      id: bp.id,
      title: bp.title,
      accentColor: bp.accentColor,
      deskPos: { ...bp.deskPos },
      deskFacing: bp.deskFacing,
      root,
      bodyGroup,
      torsoGroup,
      headGroup,
      leftLeg: leftLegParts.hipPivot,
      rightLeg: rightLegParts.hipPivot,
      leftKnee: leftLegParts.kneePivot,
      rightKnee: rightLegParts.kneePivot,
      leftArm: leftArmParts.shoulderPivot,
      rightArm: rightArmParts.shoulderPivot,
      leftElbow: leftArmParts.elbowPivot,
      rightElbow: rightArmParts.elbowPivot,
      leftEyelid,
      rightEyelid,
      animSeed: (animSeed % 100) * 0.13,
      coffeeCup,
      statusRing,
      monitorScreens,
      screenCanvas,
      screenCtx,
      screenTexture,
      lastScreenHash: '',
      lastScreenDrawMs: 0,
      statusNote: 'Ready at workstation',
      latestLog: '',
      hasTask: false,
      labelSprite,
      speechSprite,
      lastSpeechText: null,
      targetPos: new THREE.Vector3(bp.deskPos.x, 0, bp.deskPos.z),
      targetRotY: bp.deskFacing,
      activity: 'idle',
      walkPhase: 0,
    };
    renderInitialScreen(initialRig);
    rigs.set(bp.id, initialRig);
  }

  return rigs;
}

export function buildGhostObserverHD(scene: THREE.Scene): GhostObserverRig {
  const root = new THREE.Group();
  root.position.set(0, 0, 0.2);
  root.visible = false;

  const ghostBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.78,
    roughness: 0.16,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const ghostTrimMat = new THREE.MeshStandardMaterial({
    color: 0xa5f3fc,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.35,
    roughness: 0.15,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  const haloRing = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.52, 40),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );
  haloRing.rotation.x = -Math.PI / 2;
  haloRing.position.y = 0.03;
  root.add(haloRing);

  const orbitRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.012, 10, 40),
    ghostTrimMat
  );
  orbitRing.rotation.x = Math.PI * 0.42;
  orbitRing.position.y = 1.15;
  root.add(orbitRing);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const makeGhostLeg = (offsetX: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(offsetX, 0.76, 0);

    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.068, 0.24, 8, 14),
      ghostBodyMat
    );
    thigh.position.y = -0.18;
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.37, 0);
    hipPivot.add(kneePivot);

    const calf = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.056, 0.25, 8, 14),
      ghostBodyMat
    );
    calf.position.y = -0.17;
    kneePivot.add(calf);

    return { hipPivot, kneePivot };
  };
  const leftLeg = makeGhostLeg(-0.095);
  const rightLeg = makeGhostLeg(0.095);
  bodyGroup.add(leftLeg.hipPivot, rightLeg.hipPivot);

  const pelvis = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.155, 0.12, 22),
    ghostBodyMat
  );
  pelvis.position.y = 0.79;
  pelvis.scale.set(1.12, 1, 0.76);
  bodyGroup.add(pelvis);

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.85, 0);
  bodyGroup.add(torsoGroup);

  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.205, 0.162, 0.48, 24),
    ghostBodyMat
  );
  chest.position.y = 0.25;
  chest.scale.set(1.08, 1, 0.68);
  torsoGroup.add(chest);

  const coreBeacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.065, 1),
    ghostTrimMat
  );
  coreBeacon.position.set(0, 0.3, 0.14);
  torsoGroup.add(coreBeacon);

  const makeGhostArm = (offsetX: number) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(offsetX, 0.46, 0);

    const upperArm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.05, 0.18, 8, 14),
      ghostBodyMat
    );
    upperArm.position.y = -0.13;
    shoulderPivot.add(upperArm);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.25, 0);
    shoulderPivot.add(elbowPivot);

    const forearm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.044, 0.17, 8, 14),
      ghostBodyMat
    );
    forearm.position.y = -0.11;
    elbowPivot.add(forearm);

    return { shoulderPivot, elbowPivot };
  };
  const leftArm = makeGhostArm(-0.245);
  const rightArm = makeGhostArm(0.245);
  torsoGroup.add(leftArm.shoulderPivot, rightArm.shoulderPivot);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.66, 0);
  torsoGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.142, 24, 20), ghostBodyMat);
  head.scale.set(0.95, 1.06, 1.0);
  headGroup.add(head);

  const visor = new THREE.Mesh(
    new RoundedBoxGeometry(0.195, 0.055, 0.06, 2, 0.015),
    ghostTrimMat
  );
  visor.position.set(0, 0.02, 0.118);
  headGroup.add(visor);

  const badge = createBadgeSpriteHD('OBSERVER · GHOST', '#22d3ee');
  badge.position.set(0, 2.02, 0);
  root.add(badge);

  scene.add(root);

  return {
    root,
    bodyGroup,
    torsoGroup,
    headGroup,
    leftLeg: leftLeg.hipPivot,
    rightLeg: rightLeg.hipPivot,
    leftKnee: leftLeg.kneePivot,
    rightKnee: rightLeg.kneePivot,
    leftArm: leftArm.shoulderPivot,
    rightArm: rightArm.shoulderPivot,
    leftElbow: leftArm.elbowPivot,
    rightElbow: rightArm.elbowPivot,
    haloRing,
    orbitRing,
    walkPhase: 0,
    targetRotY: Math.PI,
  };
}

function buildOutfitTorsoHD(
  torsoGroup: THREE.Group,
  gender: 'male' | 'female',
  outfitStyle: NonNullable<typeof COMPANY_ROSTER[number]['appearance']['outfitStyle']>,
  accessory: string,
  jacketMat: THREE.Material,
  innerShirtMat: THREE.Material,
  accentMat: THREE.Material,
  metalMat: THREE.Material,
  registerPick: (mesh: THREE.Object3D) => void
): void {
  const isFemale = gender === 'female';
  const topRadius = isFemale ? 0.175 : 0.205;
  const waistRadius = isFemale ? 0.135 : 0.162;

  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(topRadius, waistRadius, 0.48, 26),
    jacketMat
  );
  chest.position.y = 0.25;
  chest.scale.set(1.08, 1, 0.68);
  chest.castShadow = true;
  registerPick(chest);
  torsoGroup.add(chest);

  if (outfitStyle === 'executive_suit' || outfitStyle === 'smart_blazer') {
    const shirtInsert = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.032, 0.26, 16),
      innerShirtMat
    );
    shirtInsert.position.set(0, 0.36, 0.092);
    shirtInsert.scale.set(1.05, 1, 0.45);
    torsoGroup.add(shirtInsert);

    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(
        new RoundedBoxGeometry(0.042, 0.22, 0.025, 2, 0.005),
        jacketMat
      );
      lapel.position.set(side * 0.06, 0.37, 0.115);
      lapel.rotation.z = side * 0.22;
      torsoGroup.add(lapel);
    }

    if (outfitStyle === 'executive_suit') {
      if (!isFemale) {
        const tie = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.26, 6), accentMat);
        tie.rotation.z = Math.PI;
        tie.position.set(0, 0.3, 0.122);
        tie.scale.set(1, 1, 0.4);
        torsoGroup.add(tie);
      }
      const pocketSq = new THREE.Mesh(
        new RoundedBoxGeometry(0.045, 0.025, 0.015, 2, 0.004),
        accentMat
      );
      pocketSq.position.set(-0.085, 0.36, 0.118);
      torsoGroup.add(pocketSq);
    }
  } else if (outfitStyle === 'tech_hoodie') {
    const hood = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.042, 12, 22, Math.PI * 1.25),
      jacketMat
    );
    hood.rotation.x = Math.PI * 0.38;
    hood.rotation.z = -0.38;
    hood.position.set(0, 0.47, -0.055);
    torsoGroup.add(hood);

    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.44, 0.015), metalMat);
    zipper.position.set(0, 0.25, 0.126);
    torsoGroup.add(zipper);

    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8), accentMat);
      cord.position.set(side * 0.028, 0.39, 0.13);
      torsoGroup.add(cord);
    }
  } else if (outfitStyle === 'creative_turtleneck') {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.07, 0.09, 20),
      innerShirtMat
    );
    collar.position.set(0, 0.5, 0.005);
    torsoGroup.add(collar);

    const vestPanel = new THREE.Mesh(
      new RoundedBoxGeometry(0.11, 0.36, 0.03, 2, 0.006),
      innerShirtMat
    );
    vestPanel.position.set(0, 0.29, 0.105);
    torsoGroup.add(vestPanel);
  } else if (outfitStyle === 'tactical_vest') {
    const vestMat = new THREE.MeshStandardMaterial({
      color: '#09090b',
      roughness: 0.48,
      metalness: 0.35,
    });
    const vestBody = new THREE.Mesh(
      new THREE.CylinderGeometry(topRadius * 1.03, waistRadius * 1.04, 0.34, 22),
      vestMat
    );
    vestBody.position.y = 0.27;
    vestBody.scale.set(1.09, 1, 0.72);
    torsoGroup.add(vestBody);

    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.04, 0.12, 2, 0.006), accentMat);
      strap.position.set(side * 0.11, 0.48, 0);
      torsoGroup.add(strap);

      const pouch = new THREE.Mesh(new RoundedBoxGeometry(0.065, 0.075, 0.035, 2, 0.006), vestMat);
      pouch.position.set(side * 0.08, 0.19, 0.13);
      torsoGroup.add(pouch);
    }
  }

  if (accessory === 'scarf') {
    const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.024, 12, 24), accentMat);
    scarfRing.rotation.x = Math.PI / 2;
    scarfRing.position.set(0, 0.49, 0.01);
    torsoGroup.add(scarfRing);

    const scarfTail = new THREE.Mesh(
      new RoundedBoxGeometry(0.048, 0.18, 0.018, 2, 0.005),
      accentMat
    );
    scarfTail.position.set(0.035, 0.38, 0.115);
    scarfTail.rotation.z = -0.15;
    torsoGroup.add(scarfTail);
  }

  const idBadge = new THREE.Mesh(
    new RoundedBoxGeometry(0.055, 0.075, 0.012, 2, 0.004),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' })
  );
  idBadge.position.set(0.095, 0.24, 0.124);
  torsoGroup.add(idBadge);
}

function buildFacialDetailsHD(
  headGroup: THREE.Group,
  gender: 'male' | 'female',
  app: typeof COMPANY_ROSTER[number]['appearance'],
  skinMat: THREE.Material,
  hairMat: THREE.Material,
  metalMat: THREE.Material,
  accentMat: THREE.Material,
  registerPick: (mesh: THREE.Object3D) => void
): { leftEyelid: THREE.Mesh; rightEyelid: THREE.Mesh } {
  const isFemale = gender === 'female';
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.138, 30, 26), skinMat);
  skull.scale.set(isFemale ? 0.88 : 0.94, 1.07, 0.96);
  skull.castShadow = true;
  registerPick(skull);
  headGroup.add(skull);

  // Subtle jaw & chin contour for natural facial silhouette
  const jaw = new THREE.Mesh(
    new THREE.SphereGeometry(isFemale ? 0.088 : 0.098, 20, 14),
    skinMat
  );
  jaw.scale.set(isFemale ? 0.94 : 1.05, 0.82, 0.92);
  jaw.position.set(0, -0.068, 0.036);
  headGroup.add(jaw);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), skinMat);
    ear.position.set(side * (isFemale ? 0.118 : 0.126), -0.01, -0.005);
    ear.scale.set(0.55, 1.08, 0.72);
    headGroup.add(ear);

    if (app.accessory === 'earrings') {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 12), accentMat);
      stud.position.set(side * 0.124, -0.032, 0.002);
      headGroup.add(stud);
    }
  }

  const noseBridge = new THREE.Mesh(
    new THREE.CapsuleGeometry(isFemale ? 0.009 : 0.011, 0.026, 6, 10),
    skinMat
  );
  noseBridge.rotation.x = -0.24;
  noseBridge.position.set(0, 0.004, 0.128);
  headGroup.add(noseBridge);

  const noseTip = new THREE.Mesh(
    new THREE.SphereGeometry(isFemale ? 0.013 : 0.016, 12, 10),
    skinMat
  );
  noseTip.position.set(0, -0.018, 0.138);
  headGroup.add(noseTip);

  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.18,
    metalness: 0.02,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    color: app.eyeColor,
    roughness: 0.22,
    metalness: 0.08,
  });
  const pupilMat = new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.15 });
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.18,
    roughness: 0.04,
    clearcoat: 1.0,
  });

  const eyelids: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 16, 14), eyeWhiteMat);
    eye.position.set(side * 0.042, 0.018, 0.118);
    eye.scale.set(1.04, isFemale ? 0.9 : 0.78, 0.55);
    headGroup.add(eye);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 12), irisMat);
    iris.position.set(side * 0.042, 0.018, 0.126);
    headGroup.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0064, 10, 10), pupilMat);
    pupil.position.set(side * 0.042, 0.018, 0.129);
    headGroup.add(pupil);

    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 12, 10), corneaMat);
    cornea.position.set(side * 0.042, 0.018, 0.1265);
    headGroup.add(cornea);

    // Upper Eyelid mesh scaled on Y during blink cycles
    const eyelid = new THREE.Mesh(
      new THREE.SphereGeometry(0.0205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      skinMat
    );
    eyelid.position.set(side * 0.042, 0.02, 0.1185);
    eyelid.scale.set(1.06, 0.25, 0.62);
    headGroup.add(eyelid);
    eyelids.push(eyelid);

    if (isFemale) {
      const lash = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.005, 0.008), pupilMat);
      lash.position.set(side * 0.042, 0.031, 0.125);
      headGroup.add(lash);
    }

    const brow = new THREE.Mesh(
      new RoundedBoxGeometry(0.036, isFemale ? 0.006 : 0.009, 0.01, 2, 0.002),
      hairMat
    );
    brow.position.set(side * 0.042, 0.047, 0.122);
    brow.rotation.z = side * (isFemale ? -0.14 : -0.06);
    headGroup.add(brow);
  }

  const lipMat = new THREE.MeshStandardMaterial({
    color: app.lipColor,
    roughness: isFemale ? 0.3 : 0.6,
  });
  const lips = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.028, 6, 12), lipMat);
  lips.rotation.z = Math.PI / 2;
  lips.position.set(0, -0.056, 0.124);
  headGroup.add(lips);

  if (!isFemale && app.facialHair && app.facialHair !== 'none') {
    if (app.facialHair === 'beard') {
      const beard = new THREE.Mesh(
        new THREE.SphereGeometry(0.134, 22, 16, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.42),
        hairMat
      );
      beard.scale.set(0.95, 1.08, 0.99);
      beard.position.set(0, -0.012, 0.008);
      headGroup.add(beard);
    } else if (app.facialHair === 'goatee') {
      const goatee = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.035, 6, 12), hairMat);
      goatee.position.set(0, -0.075, 0.112);
      headGroup.add(goatee);
    } else if (app.facialHair === 'stubble') {
      const stubbleMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        transparent: true,
        opacity: 0.36,
        roughness: 0.9,
      });
      const stubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.135, 20, 14, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.36),
        stubbleMat
      );
      stubble.scale.set(0.95, 1.06, 0.98);
      stubble.position.set(0, -0.01, 0.006);
      headGroup.add(stubble);
    }
  }

  // HD Glasses & Cyber Visor (proper 3D frame bars + translucent lenses, no wireframe)
  if (app.glasses && app.glasses !== 'none') {
    if (app.glasses === 'visor') {
      const visorMat = new THREE.MeshPhysicalMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.72,
        metalness: 0.3,
        roughness: 0.08,
        clearcoat: 1,
      });
      const visor = new THREE.Mesh(
        new RoundedBoxGeometry(0.185, 0.044, 0.042, 2, 0.01),
        visorMat
      );
      visor.position.set(0, 0.02, 0.132);
      headGroup.add(visor);
    } else {
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#0f172a',
        metalness: 0.88,
        roughness: 0.18,
      });
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.25,
        roughness: 0.05,
        clearcoat: 1,
      });

      for (const side of [-1, 1]) {
        const cx = side * 0.043;
        const cy = 0.018;
        const cz = 0.134;
        if (app.glasses === 'round') {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.004, 10, 24), frameMat);
          rim.position.set(cx, cy, cz);
          headGroup.add(rim);

          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 20), lensMat);
          lens.position.set(cx, cy, cz);
          headGroup.add(lens);
        } else {
          // Crisp 4-bar rectangular rim + translucent glass lens
          const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.03), lensMat);
          lens.position.set(cx, cy, cz);
          headGroup.add(lens);

          const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.005, 0.007), frameMat);
          topBar.position.set(cx, cy + 0.016, cz);
          const botBar = topBar.clone();
          botBar.position.set(cx, cy - 0.016, cz);
          const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.034, 0.007), frameMat);
          leftBar.position.set(cx - 0.024, cy, cz);
          const rightBar = leftBar.clone();
          rightBar.position.set(cx + 0.024, cy, cz);
          headGroup.add(topBar, botBar, leftBar, rightBar);
        }

        // Side temple arm toward ear
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.005, 0.12), frameMat);
        temple.position.set(side * 0.072, 0.02, 0.076);
        headGroup.add(temple);
      }

      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.005, 0.006), frameMat);
      bridge.position.set(0, 0.02, 0.134);
      headGroup.add(bridge);
    }
  }

  if (app.accessory === 'headset') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.009, 10, 26, Math.PI), metalMat);
    band.position.set(0, 0.02, 0);
    headGroup.add(band);

    const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.024, 18), metalMat);
    earCup.rotation.z = Math.PI / 2;
    earCup.position.set(-0.138, 0, 0);
    headGroup.add(earCup);

    const micBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 8), metalMat);
    micBoom.rotation.z = Math.PI * 0.36;
    micBoom.rotation.y = 0.45;
    micBoom.position.set(-0.085, -0.045, 0.095);
    headGroup.add(micBoom);
  }

  return {
    leftEyelid: eyelids[0],
    rightEyelid: eyelids[1],
  };
}

function buildHairStyleHD(
  headGroup: THREE.Group,
  style: typeof COMPANY_ROSTER[number]['appearance']['hairStyle'],
  hairMat: THREE.Material,
  accentMat: THREE.Material
): void {
  const baseCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.144, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  baseCap.scale.set(0.95, 1.05, 0.99);
  baseCap.rotation.x = -0.18;
  baseCap.position.y = 0.012;
  headGroup.add(baseCap);

  switch (style) {
    case 'sleek_bun': {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), hairMat);
      bun.position.set(0, 0.055, -0.145);
      headGroup.add(bun);
      break;
    }
    case 'high_ponytail': {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 10, 18), accentMat);
      tie.position.set(0, 0.085, -0.13);
      tie.rotation.x = 0.5;
      headGroup.add(tie);
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.16, 10, 14), hairMat);
      tail.position.set(0, -0.02, -0.165);
      tail.rotation.x = 0.25;
      headGroup.add(tail);
      break;
    }
    case 'bob_cut':
    case 'asym_bob': {
      const backBob = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.12, 10, 16), hairMat);
      backBob.position.set(0, -0.03, -0.065);
      backBob.scale.set(1.28, 1, 0.78);
      headGroup.add(backBob);
      if (style === 'asym_bob') {
        const sideBang = new THREE.Mesh(
          new RoundedBoxGeometry(0.08, 0.08, 0.06, 2, 0.02),
          hairMat
        );
        sideBang.position.set(0.075, 0.065, 0.095);
        sideBang.rotation.z = -0.35;
        headGroup.add(sideBang);
      }
      break;
    }
    case 'wavy_long': {
      const drape = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.22, 10, 16), hairMat);
      drape.position.set(0, -0.08, -0.075);
      drape.scale.set(1.3, 1, 0.72);
      headGroup.add(drape);
      break;
    }
    case 'pompadour': {
      const pomp = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.1, 10, 14), hairMat);
      pomp.rotation.x = Math.PI / 2;
      pomp.position.set(0, 0.145, 0.035);
      headGroup.add(pomp);
      break;
    }
    case 'curly_fade': {
      for (const [dx, dy, dz] of [
        [0, 0.145, 0],
        [-0.06, 0.13, 0.03],
        [0.06, 0.13, 0.03],
        [0, 0.125, -0.06],
      ]) {
        const curl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), hairMat);
        curl.position.set(dx, dy, dz);
        headGroup.add(curl);
      }
      break;
    }
    case 'exec_sweep': {
      const sweep = new THREE.Mesh(
        new RoundedBoxGeometry(0.18, 0.042, 0.085, 2, 0.015),
        hairMat
      );
      sweep.position.set(0.015, 0.128, 0.042);
      sweep.rotation.z = -0.1;
      headGroup.add(sweep);
      break;
    }
    case 'slick_back': {
      const ridge = new THREE.Mesh(
        new RoundedBoxGeometry(0.16, 0.034, 0.16, 2, 0.012),
        hairMat
      );
      ridge.position.set(0, 0.135, -0.01);
      headGroup.add(ridge);
      break;
    }
    case 'short_crop':
    default:
      break;
  }
}
