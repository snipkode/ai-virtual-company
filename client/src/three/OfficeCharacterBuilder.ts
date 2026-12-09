import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COMPANY_ROSTER, formatAgentLabel } from '../../../shared/roster';
import type { AgentActivityState } from '../../../shared/types';
import {
  createBadgeTexture,
  createFabricWeaveMaps,
  createHairStrandBumpMap,
  createIrisTexture,
  createSkinMicroMaps,
} from './OfficeTextures';

export interface CharacterRig {
  id: string;
  title: string;
  accentColor: string;
  deskPos: { x: number; z: number };
  deskFacing: number;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  waistPivot: THREE.Group;
  torsoGroup: THREE.Group;
  neckPivot: THREE.Group;
  headGroup: THREE.Group;
  hairFlowPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightAnkle: THREE.Group;
  leftClavicle: THREE.Group;
  rightClavicle: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  leftWrist: THREE.Group;
  rightWrist: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  leftIris: THREE.Group;
  rightIris: THREE.Group;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouthJaw: THREE.Group;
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

/**
 * Generates an anatomically contoured LatheGeometry profile from [y, radius] control points.
 * Points should span bottom-to-top in ascending Y so outward normals face away from center.
 */
function buildAnatomicalLathe(
  profileBottomToTop: Array<[number, number]>,
  radialSegments = 20
): THREE.LatheGeometry {
  const pts = profileBottomToTop.map(([y, r]) => new THREE.Vector2(Math.max(0.0001, r), y));
  return new THREE.LatheGeometry(pts, radialSegments);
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

  // Shared procedural PBR micro-textures (cached once for all 18 characters)
  const skinMaps = createSkinMicroMaps(anisotropy);
  const fabricMaps = createFabricWeaveMaps(anisotropy);
  const hairBumpMap = createHairStrandBumpMap(anisotropy);
  const irisTexCache = new Map<string, THREE.CanvasTexture>();
  const getIrisTex = (color: string) => {
    let tex = irisTexCache.get(color);
    if (!tex) {
      tex = createIrisTexture(color, anisotropy);
      irisTexCache.set(color, tex);
    }
    return tex;
  };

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
      roughness: 0.82,
      metalness: 0.04,
      bumpMap: fabricMaps.bumpMap,
      bumpScale: 0.0035,
      roughnessMap: fabricMaps.roughnessMap,
      sheen: 0.38,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color('#64748b'),
    });
    const shoeMat = new THREE.MeshPhysicalMaterial({
      color: isHoodie ? '#e2e8f0' : '#0b0f19',
      roughness: isHoodie ? 0.42 : 0.22,
      metalness: isHoodie ? 0.06 : 0.25,
      clearcoat: isHoodie ? 0.15 : 0.55,
      clearcoatRoughness: 0.28,
    });
    const jacketMat = new THREE.MeshPhysicalMaterial({
      color: bp.shirtColor,
      roughness: isHoodie ? 0.84 : 0.64,
      metalness: 0.05,
      bumpMap: fabricMaps.bumpMap,
      bumpScale: isHoodie ? 0.005 : 0.0035,
      roughnessMap: fabricMaps.roughnessMap,
      sheen: isHoodie ? 0.5 : 0.45,
      sheenRoughness: 0.7,
      sheenColor: new THREE.Color(bp.accentColor).lerp(new THREE.Color('#ffffff'), 0.62),
    });
    const innerShirtMat = new THREE.MeshPhysicalMaterial({
      color: app.outfitStyle === 'creative_turtleneck' ? '#1e293b' : '#f8fafc',
      roughness: 0.56,
      bumpMap: fabricMaps.bumpMap,
      bumpScale: 0.0022,
      sheen: 0.25,
    });
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: bp.skinColor,
      roughness: 0.48,
      metalness: 0.01,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.0014,
      roughnessMap: skinMaps.roughnessMap,
      clearcoat: 0.1,
      clearcoatRoughness: 0.68,
      sheen: 0.44,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color('#fb7185'),
      iridescence: 0.05,
    });
    const hairMat = new THREE.MeshPhysicalMaterial({
      color: bp.hairColor,
      roughness: 0.46,
      metalness: 0.08,
      bumpMap: hairBumpMap,
      bumpScale: 0.006,
      clearcoat: 0.28,
      clearcoatRoughness: 0.44,
      sheen: 0.42,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(bp.hairColor).lerp(new THREE.Color('#ffffff'), 0.42),
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: bp.accentColor,
      emissive: bp.accentColor,
      emissiveIntensity: 0.26,
      roughness: 0.3,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.92,
      roughness: 0.15,
      envMapIntensity: 1.4,
    });

    const registerPick = (mesh: THREE.Object3D) => {
      mesh.userData.agentId = bp.id;
      pickMeshes.push(mesh);
    };

    // =========================================================================
    // 1. ANATOMICAL LEGS (Lathe Quadriceps + Patella/Calf + Articulated Ankle)
    // =========================================================================
    const legSpread = isFemale ? 0.082 : 0.098;
    const thighBase = isFemale ? 0.068 : 0.076;
    const thighGeom = buildAnatomicalLathe(
      [
        [-0.37, thighBase * 0.72],
        [-0.3, thighBase * 0.79],
        [-0.19, thighBase * 0.96],
        [-0.08, thighBase * 1.07],
        [0.0, thighBase * 0.98],
      ],
      18
    );
    const calfGeom = buildAnatomicalLathe(
      [
        [-0.35, thighBase * 0.5],
        [-0.27, thighBase * 0.56],
        [-0.17, thighBase * 0.84],
        [-0.09, thighBase * 0.86],
        [0.0, thighBase * 0.72],
      ],
      18
    );

    const makeLeg = (offsetX: number) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(offsetX, 0.76, 0);

      const thigh = new THREE.Mesh(thighGeom, pantsMat);
      thigh.scale.set(0.96, 1, 1.05);
      thigh.castShadow = true;
      registerPick(thigh);
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.37, 0);
      hipPivot.add(kneePivot);

      const kneeCap = new THREE.Mesh(
        new THREE.SphereGeometry(thighBase * 0.73, 14, 12),
        pantsMat
      );
      kneeCap.scale.set(0.95, 0.85, 1.02);
      kneePivot.add(kneeCap);

      const calf = new THREE.Mesh(calfGeom, pantsMat);
      calf.scale.set(0.96, 1, 1.04);
      calf.castShadow = true;
      registerPick(calf);
      kneePivot.add(calf);

      // Articulated Ankle Joint + Multi-Part Sculpted Shoe
      const anklePivot = new THREE.Group();
      anklePivot.position.set(0, -0.34, 0);
      kneePivot.add(anklePivot);

      const shoeGroup = buildSculptedShoeHD(
        isFemale,
        isHoodie,
        shoeMat,
        accentMat,
        pantsMat
      );
      anklePivot.add(shoeGroup);

      return { hipPivot, kneePivot, anklePivot };
    };
    const leftLegParts = makeLeg(-legSpread);
    const rightLegParts = makeLeg(legSpread);
    bodyGroup.add(leftLegParts.hipPivot, rightLegParts.hipPivot);

    // Sculpted Pelvis, Belt & Tailored Metallic Buckle
    const pelvisGeom = buildAnatomicalLathe(
      [
        [-0.06, isFemale ? 0.165 : 0.155],
        [-0.01, isFemale ? 0.174 : 0.162],
        [0.04, isFemale ? 0.152 : 0.164],
        [0.075, isFemale ? 0.138 : 0.158],
      ],
      24
    );
    const pelvis = new THREE.Mesh(pelvisGeom, pantsMat);
    pelvis.position.y = 0.785;
    pelvis.scale.set(1.12, 1, 0.77);
    pelvis.castShadow = true;
    registerPick(pelvis);
    bodyGroup.add(pelvis);

    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(
        isFemale ? 0.143 : 0.163,
        isFemale ? 0.145 : 0.165,
        0.032,
        24
      ),
      new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.28, metalness: 0.12 })
    );
    belt.position.y = 0.84;
    belt.scale.set(1.12, 1, 0.78);
    bodyGroup.add(belt);

    const buckle = new THREE.Mesh(
      new RoundedBoxGeometry(0.054, 0.036, 0.022, 2, 0.005),
      metalMat
    );
    buckle.position.set(0, 0.84, 0.129);
    bodyGroup.add(buckle);

    // =========================================================================
    // 2. WAIST PIVOT + SCULPTED ANATOMICAL TORSO + CLAVICLES + ARMS + HANDS
    // =========================================================================
    const waistPivot = new THREE.Group();
    waistPivot.position.set(0, 0.84, 0);
    bodyGroup.add(waistPivot);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.01, 0);
    waistPivot.add(torsoGroup);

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

    const shoulderX = isFemale ? 0.214 : 0.248;
    const clavicleOffsetX = isFemale ? 0.065 : 0.075;
    const armRadius = isFemale ? 0.044 : 0.053;

    const upperArmGeom = buildAnatomicalLathe(
      [
        [-0.25, armRadius * 0.86],
        [-0.18, armRadius * 0.94],
        [-0.1, armRadius * 1.07],
        [-0.03, armRadius * 1.04],
        [0.0, armRadius * 0.98],
      ],
      16
    );
    const forearmGeom = buildAnatomicalLathe(
      [
        [-0.22, armRadius * 0.64],
        [-0.16, armRadius * 0.72],
        [-0.08, armRadius * 0.92],
        [-0.02, armRadius * 0.88],
        [0.0, armRadius * 0.84],
      ],
      16
    );

    const makeArm = (side: -1 | 1, addWatch: boolean) => {
      const claviclePivot = new THREE.Group();
      claviclePivot.position.set(side * clavicleOffsetX, 0.445, 0);

      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(side * (shoulderX - clavicleOffsetX), 0.015, 0);
      claviclePivot.add(shoulderPivot);

      const shoulderCap = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 1.26, 16, 14),
        jacketMat
      );
      shoulderCap.scale.set(1.05, 0.95, 1.02);
      shoulderPivot.add(shoulderCap);

      const upperArm = new THREE.Mesh(upperArmGeom, jacketMat);
      upperArm.scale.set(0.95, 1, 1.04);
      upperArm.castShadow = true;
      registerPick(upperArm);
      shoulderPivot.add(upperArm);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.25, 0);
      shoulderPivot.add(elbowPivot);

      const elbowJoint = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 0.85, 12, 10),
        jacketMat
      );
      elbowPivot.add(elbowJoint);

      const forearm = new THREE.Mesh(forearmGeom, jacketMat);
      forearm.scale.set(0.94, 1, 1.03);
      forearm.castShadow = true;
      registerPick(forearm);
      elbowPivot.add(forearm);

      if (app.outfitStyle === 'executive_suit' || app.outfitStyle === 'smart_blazer') {
        const cuff = new THREE.Mesh(
          new THREE.CylinderGeometry(armRadius * 0.78, armRadius * 0.76, 0.026, 16),
          innerShirtMat
        );
        cuff.position.y = -0.205;
        elbowPivot.add(cuff);
      }

      if (addWatch) {
        const watchBand = new THREE.Mesh(
          new THREE.CylinderGeometry(armRadius * 0.76, armRadius * 0.76, 0.022, 18),
          new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35 })
        );
        watchBand.position.y = -0.19;
        elbowPivot.add(watchBand);

        const watchBezel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015, 0.015, 0.008, 16),
          metalMat
        );
        watchBezel.rotation.x = Math.PI / 2;
        watchBezel.position.set(0, -0.19, armRadius * 0.77);
        elbowPivot.add(watchBezel);

        const watchFace = new THREE.Mesh(
          new THREE.CircleGeometry(0.012, 14),
          accentMat
        );
        watchFace.position.set(0, -0.19, armRadius * 0.77 + 0.0045);
        elbowPivot.add(watchFace);
      }

      // Articulated Wrist Pivot + Sculpted 5-Finger Hand
      const wristPivot = new THREE.Group();
      wristPivot.position.set(0, -0.222, 0);
      elbowPivot.add(wristPivot);

      const handGroup = buildSculptedHandHD(side, armRadius, skinMat);
      wristPivot.add(handGroup);

      return { claviclePivot, shoulderPivot, elbowPivot, wristPivot };
    };

    const leftArmParts = makeArm(-1, app.accessory === 'watch');
    const rightArmParts = makeArm(1, false);
    torsoGroup.add(leftArmParts.claviclePivot, rightArmParts.claviclePivot);

    // Ceramic Coffee Cup attached cleanly to Right Wrist Pivot
    const coffeeCup = new THREE.Group();
    coffeeCup.position.set(0, -0.025, 0.056);
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.03, 0.075, 16),
      new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.22, clearcoat: 0.6 })
    );
    coffeeCup.add(mug);
    const mugHandle = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.005, 8, 14, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3 })
    );
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(0.033, 0, 0);
    coffeeCup.add(mugHandle);
    const coffeeTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.005, 14),
      new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.16 })
    );
    coffeeTop.position.y = 0.036;
    coffeeCup.add(coffeeTop);
    coffeeCup.visible = false;
    rightArmParts.wristPivot.add(coffeeCup);

    // =========================================================================
    // 3. ARTICULATED NECK, SCULPTED HEAD, EXPRESSIVE FACE & FLOWING HAIR
    // =========================================================================
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.495, 0);
    torsoGroup.add(neckPivot);

    const neckGeom = buildAnatomicalLathe(
      [
        [0.0, isFemale ? 0.056 : 0.066],
        [0.03, isFemale ? 0.047 : 0.056],
        [0.08, isFemale ? 0.044 : 0.053],
        [0.12, isFemale ? 0.045 : 0.054],
      ],
      18
    );
    const neck = new THREE.Mesh(neckGeom, skinMat);
    neck.scale.set(0.96, 1, 1.04);
    neck.castShadow = true;
    neckPivot.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.165, 0);
    neckPivot.add(headGroup);

    const faceParts = buildFacialDetailsHD(
      headGroup,
      bp.gender,
      app,
      skinMat,
      hairMat,
      metalMat,
      accentMat,
      getIrisTex(app.eyeColor),
      registerPick
    );

    const hairFlowPivot = new THREE.Group();
    headGroup.add(hairFlowPivot);
    buildHairStyleHD(headGroup, hairFlowPivot, app.hairStyle, hairMat, accentMat);

    let animSeed = 0;
    for (let i = 0; i < bp.id.length; i++) {
      animSeed = (animSeed * 31 + bp.id.charCodeAt(i)) % 997;
    }

    // Role Label Sprite
    const labelSprite = createBadgeSpriteHD(formatAgentLabel(bp), bp.accentColor);
    labelSprite.position.set(0, 2.02, 0);
    root.add(labelSprite);

    // Speech Bubble Sprite (hidden until needed)
    const speechSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false })
    );
    speechSprite.position.set(0, 2.47, 0);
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
      waistPivot,
      torsoGroup,
      neckPivot,
      headGroup,
      hairFlowPivot,
      leftLeg: leftLegParts.hipPivot,
      rightLeg: rightLegParts.hipPivot,
      leftKnee: leftLegParts.kneePivot,
      rightKnee: rightLegParts.kneePivot,
      leftAnkle: leftLegParts.anklePivot,
      rightAnkle: rightLegParts.anklePivot,
      leftClavicle: leftArmParts.claviclePivot,
      rightClavicle: rightArmParts.claviclePivot,
      leftArm: leftArmParts.shoulderPivot,
      rightArm: rightArmParts.shoulderPivot,
      leftElbow: leftArmParts.elbowPivot,
      rightElbow: rightArmParts.elbowPivot,
      leftWrist: leftArmParts.wristPivot,
      rightWrist: rightArmParts.wristPivot,
      leftEyelid: faceParts.leftEyelid,
      rightEyelid: faceParts.rightEyelid,
      leftIris: faceParts.leftIris,
      rightIris: faceParts.rightIris,
      leftBrow: faceParts.leftBrow,
      rightBrow: faceParts.rightBrow,
      mouthJaw: faceParts.mouthJaw,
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

function buildSculptedShoeHD(
  isFemale: boolean,
  isSneaker: boolean,
  shoeMat: THREE.Material,
  accentMat: THREE.Material,
  sockMat: THREE.Material
): THREE.Group {
  const shoeGroup = new THREE.Group();
  const wScale = isFemale ? 0.9 : 1.04;

  // Ankle sock / cuff collar
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044 * wScale, 0.048 * wScale, 0.036, 14),
    isSneaker ? sockMat : shoeMat
  );
  collar.position.set(0, -0.008, 0);
  shoeGroup.add(collar);

  // Sculpted heel counter + midfoot arch
  const heel = new THREE.Mesh(
    new RoundedBoxGeometry(0.088 * wScale, 0.062, 0.095, 2, 0.022),
    shoeMat
  );
  heel.position.set(0, -0.03, -0.005);
  heel.castShadow = true;
  shoeGroup.add(heel);

  // Sleek tapered toe box
  const toe = new THREE.Mesh(
    new THREE.SphereGeometry(0.046 * wScale, 16, 12),
    shoeMat
  );
  toe.scale.set(0.98, 0.62, 1.48);
  toe.position.set(0, -0.038, 0.072);
  toe.castShadow = true;
  shoeGroup.add(toe);

  // Angled instep tongue + lace detail
  const tongue = new THREE.Mesh(
    new RoundedBoxGeometry(0.056 * wScale, 0.022, 0.072, 2, 0.008),
    isSneaker ? accentMat : shoeMat
  );
  tongue.position.set(0, -0.018, 0.046);
  tongue.rotation.x = 0.42;
  shoeGroup.add(tongue);

  // Rubber outsole + subtle heel block
  const sole = new THREE.Mesh(
    new RoundedBoxGeometry(0.094 * wScale, 0.02, 0.195, 2, 0.008),
    new THREE.MeshStandardMaterial({ color: isSneaker ? '#f8fafc' : '#09090b', roughness: 0.72 })
  );
  sole.position.set(0, -0.058, 0.046);
  shoeGroup.add(sole);

  return shoeGroup;
}

function buildSculptedHandHD(
  side: -1 | 1,
  armRadius: number,
  skinMat: THREE.Material
): THREE.Group {
  const handGroup = new THREE.Group();

  // Anatomical tapered palm
  const palm = new THREE.Mesh(
    new RoundedBoxGeometry(armRadius * 1.15, armRadius * 1.38, armRadius * 0.78, 2, 0.011),
    skinMat
  );
  palm.position.set(0, -armRadius * 0.68, 0.002);
  handGroup.add(palm);

  // Four articulated/staggered sculpted finger silhouettes
  const fingerRatios = [
    { dx: -0.013, len: 0.036, r: 0.0068 },
    { dx: -0.004, len: 0.04, r: 0.007 },
    { dx: 0.005, len: 0.037, r: 0.0066 },
    { dx: 0.013, len: 0.03, r: 0.0058 },
  ];
  for (const f of fingerRatios) {
    const finger = new THREE.Mesh(
      new THREE.CapsuleGeometry(f.r, f.len, 5, 8),
      skinMat
    );
    finger.position.set(f.dx * (side < 0 ? 1 : -1), -armRadius * 1.38 - f.len * 0.35, 0.008);
    finger.rotation.x = 0.24;
    handGroup.add(finger);
  }

  // Opposable thumb
  const thumb = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.0076, 0.024, 5, 8),
    skinMat
  );
  thumb.position.set(side < 0 ? armRadius * 0.64 : -armRadius * 0.64, -armRadius * 0.52, 0.018);
  thumb.rotation.z = side < 0 ? -0.5 : 0.5;
  thumb.rotation.x = 0.32;
  handGroup.add(thumb);

  return handGroup;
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

  const ghostThighGeom = buildAnatomicalLathe(
    [
      [-0.37, 0.052],
      [-0.2, 0.068],
      [0.0, 0.072],
    ],
    16
  );
  const ghostCalfGeom = buildAnatomicalLathe(
    [
      [-0.34, 0.036],
      [-0.16, 0.058],
      [0.0, 0.05],
    ],
    16
  );

  const makeGhostLeg = (offsetX: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(offsetX, 0.76, 0);

    const thigh = new THREE.Mesh(ghostThighGeom, ghostBodyMat);
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.37, 0);
    hipPivot.add(kneePivot);

    const calf = new THREE.Mesh(ghostCalfGeom, ghostBodyMat);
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

  const chestGeom = buildAnatomicalLathe(
    [
      [0.0, 0.156],
      [0.14, 0.146],
      [0.32, 0.194],
      [0.44, 0.21],
      [0.49, 0.142],
    ],
    22
  );
  const chest = new THREE.Mesh(chestGeom, ghostBodyMat);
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
  const hipR = isFemale ? 0.146 : 0.162;
  const waistR = isFemale ? 0.128 : 0.154;
  const chestR = isFemale ? 0.172 : 0.202;
  const shoulderR = isFemale ? 0.184 : 0.214;

  // Sculpted anatomical ribcage/waist/trapezius silhouette
  const torsoGeom = buildAnatomicalLathe(
    [
      [0.0, hipR],
      [0.12, waistR],
      [0.27, chestR],
      [0.42, shoulderR],
      [0.495, isFemale ? 0.11 : 0.132],
    ],
    26
  );
  const chest = new THREE.Mesh(torsoGeom, jacketMat);
  chest.scale.set(1.08, 1, 0.68);
  chest.castShadow = true;
  registerPick(chest);
  torsoGroup.add(chest);

  // Subtle sculpted upper-pectoral / bust fullness for realistic anatomical silhouette
  if (isFemale && outfitStyle !== 'tactical_vest') {
    for (const side of [-1, 1]) {
      const contour = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), jacketMat);
      contour.scale.set(1.0, 0.88, 0.72);
      contour.position.set(side * 0.068, 0.34, 0.088);
      torsoGroup.add(contour);
    }
  }

  if (outfitStyle === 'executive_suit' || outfitStyle === 'smart_blazer') {
    const shirtInsert = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.03, 0.27, 16),
      innerShirtMat
    );
    shirtInsert.position.set(0, 0.365, 0.095);
    shirtInsert.scale.set(1.05, 1, 0.45);
    torsoGroup.add(shirtInsert);

    // Tailored collar + notched lapels
    const collarRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.012, 8, 20, Math.PI * 1.45),
      jacketMat
    );
    collarRim.rotation.x = Math.PI * 0.5;
    collarRim.rotation.z = Math.PI * 0.78;
    collarRim.position.set(0, 0.492, 0.005);
    torsoGroup.add(collarRim);

    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(
        new RoundedBoxGeometry(0.044, 0.225, 0.025, 2, 0.005),
        jacketMat
      );
      lapel.position.set(side * 0.06, 0.37, 0.116);
      lapel.rotation.z = side * 0.22;
      torsoGroup.add(lapel);
    }

    // Dual jacket metallic buttons
    for (const by of [0.22, 0.14]) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 12), metalMat);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(0.01, by, 0.126);
      torsoGroup.add(btn);
    }

    if (outfitStyle === 'executive_suit') {
      if (!isFemale) {
        const tie = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.26, 8), accentMat);
        tie.rotation.z = Math.PI;
        tie.position.set(0, 0.305, 0.124);
        tie.scale.set(1, 1, 0.4);
        torsoGroup.add(tie);
      }
      const pocketSq = new THREE.Mesh(
        new RoundedBoxGeometry(0.045, 0.025, 0.015, 2, 0.004),
        accentMat
      );
      pocketSq.position.set(-0.088, 0.36, 0.118);
      torsoGroup.add(pocketSq);
    }
  } else if (outfitStyle === 'tech_hoodie') {
    const hood = new THREE.Mesh(
      new THREE.TorusGeometry(0.112, 0.044, 14, 24, Math.PI * 1.28),
      jacketMat
    );
    hood.rotation.x = Math.PI * 0.38;
    hood.rotation.z = -0.38;
    hood.position.set(0, 0.475, -0.056);
    torsoGroup.add(hood);

    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.45, 0.015), metalMat);
    zipper.position.set(0, 0.25, 0.128);
    torsoGroup.add(zipper);

    const pocket = new THREE.Mesh(
      new RoundedBoxGeometry(0.22, 0.12, 0.03, 2, 0.012),
      jacketMat
    );
    pocket.position.set(0, 0.11, 0.116);
    torsoGroup.add(pocket);

    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 8), accentMat);
      cord.position.set(side * 0.028, 0.39, 0.132);
      torsoGroup.add(cord);
    }
  } else if (outfitStyle === 'creative_turtleneck') {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.072, 0.092, 20),
      innerShirtMat
    );
    collar.position.set(0, 0.5, 0.005);
    torsoGroup.add(collar);

    const vestPanel = new THREE.Mesh(
      new RoundedBoxGeometry(0.11, 0.36, 0.03, 2, 0.006),
      innerShirtMat
    );
    vestPanel.position.set(0, 0.29, 0.108);
    torsoGroup.add(vestPanel);
  } else if (outfitStyle === 'tactical_vest') {
    const vestMat = new THREE.MeshStandardMaterial({
      color: '#09090b',
      roughness: 0.48,
      metalness: 0.35,
    });
    const vestBody = new THREE.Mesh(
      new THREE.CylinderGeometry(shoulderR * 0.94, waistR * 1.04, 0.34, 22),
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
    const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.025, 12, 24), accentMat);
    scarfRing.rotation.x = Math.PI / 2;
    scarfRing.position.set(0, 0.495, 0.01);
    torsoGroup.add(scarfRing);

    const scarfTail = new THREE.Mesh(
      new RoundedBoxGeometry(0.048, 0.18, 0.018, 2, 0.005),
      accentMat
    );
    scarfTail.position.set(0.035, 0.38, 0.118);
    scarfTail.rotation.z = -0.15;
    torsoGroup.add(scarfTail);
  }

  const idBadge = new THREE.Mesh(
    new RoundedBoxGeometry(0.055, 0.075, 0.012, 2, 0.004),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' })
  );
  idBadge.position.set(0.095, 0.24, 0.126);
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
  irisTexture: THREE.CanvasTexture,
  registerPick: (mesh: THREE.Object3D) => void
): {
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  leftIris: THREE.Group;
  rightIris: THREE.Group;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouthJaw: THREE.Group;
} {
  const isFemale = gender === 'female';
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.138, 32, 28), skinMat);
  skull.scale.set(isFemale ? 0.88 : 0.94, 1.07, 0.96);
  skull.castShadow = true;
  registerPick(skull);
  headGroup.add(skull);

  // Subtle zygomatic cheekbones + tapered jaw & contoured chin
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), skinMat);
    cheek.scale.set(1.0, 0.72, 0.85);
    cheek.position.set(side * 0.068, -0.014, 0.096);
    headGroup.add(cheek);
  }

  const jaw = new THREE.Mesh(
    new THREE.SphereGeometry(isFemale ? 0.086 : 0.097, 22, 16),
    skinMat
  );
  jaw.scale.set(isFemale ? 0.92 : 1.05, 0.84, 0.93);
  jaw.position.set(0, -0.068, 0.036);
  headGroup.add(jaw);

  const chin = new THREE.Mesh(new THREE.SphereGeometry(isFemale ? 0.025 : 0.03, 14, 12), skinMat);
  chin.scale.set(isFemale ? 1.0 : 1.15, 0.78, 0.9);
  chin.position.set(0, -0.108, 0.084);
  headGroup.add(chin);

  // Subtle brow ridge for realistic orbital eye depth
  const browRidge = new THREE.Mesh(
    new RoundedBoxGeometry(0.125, 0.022, 0.042, 2, 0.01),
    skinMat
  );
  browRidge.position.set(0, 0.042, 0.108);
  headGroup.add(browRidge);

  // Anatomical ears (outer helix + inner auricle shadow)
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 14, 12), skinMat);
    ear.position.set(side * (isFemale ? 0.118 : 0.126), -0.01, -0.005);
    ear.scale.set(0.54, 1.12, 0.72);
    headGroup.add(ear);

    const earInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.014, 0.005, 8, 14, Math.PI * 1.3),
      skinMat
    );
    earInner.rotation.y = side * (Math.PI / 2);
    earInner.position.set(side * (isFemale ? 0.125 : 0.133), -0.008, -0.004);
    headGroup.add(earInner);

    if (app.accessory === 'earrings') {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 12), accentMat);
      stud.position.set(side * 0.124, -0.032, 0.002);
      headGroup.add(stud);
    }
  }

  // Contoured Nose Bridge + Alar Nostril Wings + Tip
  const noseBridge = new THREE.Mesh(
    new THREE.CapsuleGeometry(isFemale ? 0.0085 : 0.0105, 0.028, 6, 12),
    skinMat
  );
  noseBridge.rotation.x = -0.25;
  noseBridge.position.set(0, 0.004, 0.128);
  headGroup.add(noseBridge);

  const noseTip = new THREE.Mesh(
    new THREE.SphereGeometry(isFemale ? 0.0125 : 0.0155, 14, 12),
    skinMat
  );
  noseTip.position.set(0, -0.018, 0.138);
  headGroup.add(noseTip);

  for (const side of [-1, 1]) {
    const alar = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.008 : 0.0095, 10, 8),
      skinMat
    );
    alar.position.set(side * 0.012, -0.022, 0.132);
    headGroup.add(alar);
  }

  const eyeWhiteMat = new THREE.MeshPhysicalMaterial({
    color: '#f8fafc',
    roughness: 0.14,
    metalness: 0.01,
    clearcoat: 0.85,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    map: irisTexture,
    roughness: 0.22,
    metalness: 0.04,
  });
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.22,
    roughness: 0.03,
    clearcoat: 1.0,
  });

  const eyelids: THREE.Mesh[] = [];
  const irisGroups: THREE.Group[] = [];
  const brows: THREE.Mesh[] = [];

  for (const side of [-1, 1]) {
    const eyeX = side * 0.042;
    const eyeY = 0.018;

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0195, 18, 16), eyeWhiteMat);
    eye.position.set(eyeX, eyeY, 0.117);
    eye.scale.set(1.05, isFemale ? 0.92 : 0.8, 0.56);
    headGroup.add(eye);

    // Movable Iris + Pupil + Cornea Group centered on eyeball for realistic gaze saccades
    const irisGroup = new THREE.Group();
    irisGroup.position.set(eyeX, eyeY, 0.119);
    headGroup.add(irisGroup);

    const irisDisc = new THREE.Mesh(new THREE.CircleGeometry(0.0112, 20), irisMat);
    irisDisc.position.set(0, 0, 0.0096);
    irisGroup.add(irisDisc);

    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0124, 14, 12), corneaMat);
    cornea.position.set(0, 0, 0.0075);
    cornea.scale.set(1, 1, 0.65);
    irisGroup.add(cornea);
    irisGroups.push(irisGroup);

    // Upper Eyelid mesh scaled on Y during blink cycles
    const eyelid = new THREE.Mesh(
      new THREE.SphereGeometry(0.0208, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      skinMat
    );
    eyelid.position.set(eyeX, 0.02, 0.1185);
    eyelid.scale.set(1.07, 0.22, 0.64);
    headGroup.add(eyelid);
    eyelids.push(eyelid);

    if (isFemale) {
      const lash = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.0028, 0.032, 4, 8),
        new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.4 })
      );
      lash.rotation.z = Math.PI / 2;
      lash.position.set(eyeX, 0.031, 0.124);
      headGroup.add(lash);
    }

    const brow = new THREE.Mesh(
      new RoundedBoxGeometry(0.038, isFemale ? 0.0062 : 0.0094, 0.011, 2, 0.002),
      hairMat
    );
    brow.position.set(eyeX, 0.048, 0.122);
    brow.rotation.z = side * (isFemale ? -0.15 : -0.06);
    headGroup.add(brow);
    brows.push(brow);
  }

  // Two-Part Sculpted Lips (Upper Lip + Movable Lower Lip / Jaw for Lip-Sync)
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: app.lipColor,
    roughness: isFemale ? 0.26 : 0.54,
    clearcoat: isFemale ? 0.35 : 0.08,
  });
  const upperLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, 0.027, 6, 12), lipMat);
  upperLip.rotation.z = Math.PI / 2;
  upperLip.position.set(0, -0.052, 0.125);
  headGroup.add(upperLip);

  const mouthJaw = new THREE.Group();
  mouthJaw.position.set(0, -0.058, 0.124);
  headGroup.add(mouthJaw);

  const lowerLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0056, 0.023, 6, 12), lipMat);
  lowerLip.rotation.z = Math.PI / 2;
  mouthJaw.add(lowerLip);

  if (!isFemale && app.facialHair && app.facialHair !== 'none') {
    if (app.facialHair === 'beard') {
      const beard = new THREE.Mesh(
        new THREE.SphereGeometry(0.134, 22, 16, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.42),
        hairMat
      );
      beard.scale.set(0.95, 1.08, 0.99);
      beard.position.set(0, -0.012, 0.008);
      headGroup.add(beard);
    } else if (app.facialHair === 'goatee') {
      const goatee = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.035, 6, 12), hairMat);
      goatee.position.set(0, -0.078, 0.112);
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

  // HD Glasses & Cyber Visor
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
      visor.position.set(0, 0.02, 0.133);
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
        opacity: 0.24,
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
    leftIris: irisGroups[0],
    rightIris: irisGroups[1],
    leftBrow: brows[0],
    rightBrow: brows[1],
    mouthJaw,
  };
}

function buildHairStyleHD(
  headGroup: THREE.Group,
  hairFlowPivot: THREE.Group,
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

  // Subtle temple sideburns for natural hairline transition
  for (const side of [-1, 1]) {
    const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.055, 6, 8), hairMat);
    sideLock.position.set(side * 0.118, 0.03, 0.045);
    sideLock.rotation.x = -0.15;
    headGroup.add(sideLock);
  }

  switch (style) {
    case 'sleek_bun': {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), hairMat);
      bun.position.set(0, 0.055, -0.145);
      hairFlowPivot.add(bun);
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
      hairFlowPivot.add(tail);
      break;
    }
    case 'bob_cut':
    case 'asym_bob': {
      const backBob = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.12, 10, 16), hairMat);
      backBob.position.set(0, -0.03, -0.065);
      backBob.scale.set(1.28, 1, 0.78);
      hairFlowPivot.add(backBob);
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
      hairFlowPivot.add(drape);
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
