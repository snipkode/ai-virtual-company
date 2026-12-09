import * as THREE from 'three';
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
  jumpOffset: number;
  jumpVelY: number;
  jumpSquash: number;
  wasDeploying: boolean;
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
 * Generates a silk-smooth organic LatheGeometry using Catmull-Rom SplineCurve interpolation
 * so limbs and torsos have zero faceted polygon rings.
 */
function buildSmoothSplineLathe(
  profileBottomToTop: Array<[number, number]>,
  radialSegments = 24,
  curveSamples = 22
): THREE.LatheGeometry {
  const spline = new THREE.SplineCurve(
    profileBottomToTop.map(([y, r]) => new THREE.Vector2(Math.max(0.0001, r), y))
  );
  const sampled = spline.getPoints(curveSamples).map((p) => {
    p.x = Math.max(0.0001, p.x);
    return p;
  });
  const geom = new THREE.LatheGeometry(sampled, radialSegments);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Vertex-sculpts a continuous, seamless human cranium + brow ridge + orbital sockets +
 * cheekbones + jawline + chin + nose bridge, with soft vertex shading for warm facial depth.
 */
function buildSculptedHumanHeadGeometry(isFemale: boolean): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(0.136, 40, 32);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const gauss = (d2: number, sigma2: number) => Math.exp(-d2 / sigma2);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Base human cranium proportions
    x *= isFemale ? 0.86 : 0.92;
    y *= 1.07;
    z *= 0.96;

    // Gentle cranial dome fullness at back of skull & temple taper near forehead sides
    if (z < -0.02) {
      z -= 0.008 * Math.min(1, -z / 0.12);
    }
    if (y > 0.03 && z > 0.0) {
      x *= 0.96;
    }

    // Taper lower jaw & chin organically from face plane downward
    if (y < -0.015) {
      const jawT = Math.min(1, (-y - 0.015) / 0.125);
      const sidePinch = isFemale ? 0.34 : 0.25;
      x *= 1 - jawT * sidePinch;
      if (z > 0) {
        z *= 1 - jawT * 0.14;
      } else {
        z *= 1 - jawT * 0.24;
      }
      y -= jawT * 0.012;
    }

    // Smooth protruding chin + mentolabial fold contour
    const chinFactor = gauss(
      x * x * 420 + (y + 0.106) * (y + 0.106) * 850 + Math.max(0, 0.08 - z) * 40,
      1.0
    );
    if (z > 0.02) {
      z += chinFactor * (isFemale ? 0.016 : 0.022);
      y -= chinFactor * 0.004;
    }

    // Subtle zygomatic cheekbones & soft buccal hollow underneath
    const absX = Math.abs(x);
    let blushWeight = 0;
    let aoShade = 1.0;

    if (z > 0.04) {
      const cheekFactor = gauss(
        (absX - 0.056) * (absX - 0.056) * 1400 + (y + 0.014) * (y + 0.014) * 1600,
        1.0
      );
      z += cheekFactor * 0.012;
      x += Math.sign(x) * cheekFactor * 0.004;
      blushWeight += cheekFactor * 0.65;

      const hollowFactor = gauss(
        (absX - 0.052) * (absX - 0.052) * 1400 + (y + 0.054) * (y + 0.054) * 1500,
        1.0
      );
      z -= hollowFactor * 0.007;

      // Soft brow ridge above sockets
      const browFactor = gauss(
        (absX - 0.036) * (absX - 0.036) * 650 + (y - 0.046) * (y - 0.046) * 3200,
        1.0
      );
      z += browFactor * (isFemale ? 0.006 : 0.01);

      // Concave orbital eye sockets so eyeballs rest naturally inside head
      const socketFactor = gauss(
        (absX - 0.041) * (absX - 0.041) * 1650 + (y - 0.018) * (y - 0.018) * 2400,
        1.0
      );
      z -= socketFactor * 0.015;
      aoShade -= socketFactor * 0.11;

      // Seamless sculpted nose bridge + nasal tip rising smoothly from face mesh
      const bridgeFactor = gauss(
        x * x * 4200 + (y + 0.005) * (y + 0.005) * 1100,
        1.0
      );
      const tipFactor = gauss(
        x * x * 3600 + (y + 0.021) * (y + 0.021) * 2600,
        1.0
      );
      z += bridgeFactor * 0.016 + tipFactor * (isFemale ? 0.014 : 0.018);
      blushWeight += tipFactor * 0.45;

      // Soft perioral mouth fullness
      const mouthMound = gauss(
        x * x * 1350 + (y + 0.056) * (y + 0.056) * 2200,
        1.0
      );
      z += mouthMound * 0.009;
    }

    // Subtle ambient occlusion under jaw/chin transition
    if (y < -0.075 && z < 0.07) {
      aoShade -= Math.min(0.14, (-y - 0.075) * 2.2);
    }

    pos.setXYZ(i, x, y, z);

    // Subtle rosy undertone on cheekbones/nose + soft ambient depth
    const b = Math.min(1, blushWeight);
    const cr = aoShade * (1.0 + b * 0.035);
    const cg = aoShade * (1.0 - b * 0.095);
    const cb = aoShade * (1.0 - b * 0.125);
    colors[i * 3] = Math.min(1.06, cr);
    colors[i * 3 + 1] = Math.max(0.7, cg);
    colors[i * 3 + 2] = Math.max(0.68, cb);
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

function buildTaperedBrowGeometry(isFemale: boolean): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.018, -0.001, 0),
    new THREE.Vector3(-0.006, isFemale ? 0.0045 : 0.0025, 0.003),
    new THREE.Vector3(0.009, isFemale ? 0.0035 : 0.0018, 0.001),
    new THREE.Vector3(0.019, -0.0025, -0.005),
  ]);
  return new THREE.TubeGeometry(curve, 12, isFemale ? 0.0028 : 0.0042, 8, false);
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

  // Shared procedural PBR micro-textures & sculpted head geometries
  const skinMaps = createSkinMicroMaps(anisotropy);
  const fabricMaps = createFabricWeaveMaps(anisotropy);
  const hairBumpMap = createHairStrandBumpMap(anisotropy);
  const femaleHeadGeom = buildSculptedHumanHeadGeometry(true);
  const maleHeadGeom = buildSculptedHumanHeadGeometry(false);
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
      sheen: 0.4,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color('#64748b'),
    });
    const shoeMat = new THREE.MeshPhysicalMaterial({
      color: isHoodie ? '#e2e8f0' : '#0b0f19',
      roughness: isHoodie ? 0.42 : 0.22,
      metalness: isHoodie ? 0.06 : 0.22,
      clearcoat: isHoodie ? 0.18 : 0.58,
      clearcoatRoughness: 0.26,
    });
    const jacketMat = new THREE.MeshPhysicalMaterial({
      color: bp.shirtColor,
      roughness: isHoodie ? 0.84 : 0.64,
      metalness: 0.04,
      bumpMap: fabricMaps.bumpMap,
      bumpScale: isHoodie ? 0.005 : 0.0035,
      roughnessMap: fabricMaps.roughnessMap,
      sheen: isHoodie ? 0.52 : 0.46,
      sheenRoughness: 0.7,
      sheenColor: new THREE.Color(bp.accentColor).lerp(new THREE.Color('#ffffff'), 0.64),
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
      clearcoat: 0.09,
      clearcoatRoughness: 0.68,
      sheen: 0.46,
      sheenRoughness: 0.56,
      sheenColor: new THREE.Color('#fb7185'),
      iridescence: 0.05,
    });
    const headSkinMat = skinMat.clone();
    headSkinMat.vertexColors = true;

    const hairMat = new THREE.MeshPhysicalMaterial({
      color: bp.hairColor,
      roughness: 0.44,
      metalness: 0.07,
      bumpMap: hairBumpMap,
      bumpScale: 0.006,
      clearcoat: 0.3,
      clearcoatRoughness: 0.42,
      sheen: 0.44,
      sheenRoughness: 0.44,
      sheenColor: new THREE.Color(bp.hairColor).lerp(new THREE.Color('#ffffff'), 0.42),
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: bp.accentColor,
      emissive: bp.accentColor,
      emissiveIntensity: 0.24,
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
    // 1. SMOOTH SPLINE-LATHE LEGS + SEAMLESS JOINTS + SCULPTED FOOTWEAR
    // =========================================================================
    const legSpread = isFemale ? 0.082 : 0.098;
    const thighBase = isFemale ? 0.068 : 0.076;
    const thighGeom = buildSmoothSplineLathe(
      [
        [-0.37, thighBase * 0.72],
        [-0.3, thighBase * 0.79],
        [-0.19, thighBase * 0.96],
        [-0.08, thighBase * 1.07],
        [0.0, thighBase * 0.98],
      ],
      22,
      20
    );
    const calfGeom = buildSmoothSplineLathe(
      [
        [-0.35, thighBase * 0.5],
        [-0.27, thighBase * 0.56],
        [-0.17, thighBase * 0.84],
        [-0.09, thighBase * 0.86],
        [0.0, thighBase * 0.72],
      ],
      22,
      20
    );

    const makeLeg = (offsetX: number) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(offsetX, 0.76, 0);

      const hipBlend = new THREE.Mesh(
        new THREE.SphereGeometry(thighBase * 0.99, 16, 14),
        pantsMat
      );
      hipPivot.add(hipBlend);

      const thigh = new THREE.Mesh(thighGeom, pantsMat);
      thigh.scale.set(0.96, 1, 1.05);
      thigh.castShadow = true;
      registerPick(thigh);
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.37, 0);
      hipPivot.add(kneePivot);

      const kneeCap = new THREE.Mesh(
        new THREE.SphereGeometry(thighBase * 0.73, 16, 14),
        pantsMat
      );
      kneeCap.scale.set(0.96, 0.9, 1.02);
      kneePivot.add(kneeCap);

      const calf = new THREE.Mesh(calfGeom, pantsMat);
      calf.scale.set(0.96, 1, 1.04);
      calf.castShadow = true;
      registerPick(calf);
      kneePivot.add(calf);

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

    // Seamless Pelvis & Contoured Belt
    const pelvisGeom = buildSmoothSplineLathe(
      [
        [-0.065, isFemale ? 0.16 : 0.15],
        [-0.015, isFemale ? 0.174 : 0.162],
        [0.035, isFemale ? 0.152 : 0.164],
        [0.075, isFemale ? 0.136 : 0.156],
      ],
      26,
      16
    );
    const pelvis = new THREE.Mesh(pelvisGeom, pantsMat);
    pelvis.position.y = 0.785;
    pelvis.scale.set(1.12, 1, 0.77);
    pelvis.castShadow = true;
    registerPick(pelvis);
    bodyGroup.add(pelvis);

    const belt = new THREE.Mesh(
      new THREE.TorusGeometry(isFemale ? 0.141 : 0.16, 0.015, 12, 28),
      new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.28, metalness: 0.14 })
    );
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.84;
    belt.scale.set(1.12, 0.78, 1.05);
    bodyGroup.add(belt);

    const buckle = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.0045, 8, 16),
      metalMat
    );
    buckle.scale.set(1.35, 0.95, 1);
    buckle.position.set(0, 0.84, 0.128);
    bodyGroup.add(buckle);

    // =========================================================================
    // 2. WAIST PIVOT + SMOOTH ANATOMICAL TORSO + CLAVICLES + ARMS + HANDS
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

    const upperArmGeom = buildSmoothSplineLathe(
      [
        [-0.25, armRadius * 0.86],
        [-0.18, armRadius * 0.94],
        [-0.1, armRadius * 1.07],
        [-0.03, armRadius * 1.04],
        [0.0, armRadius * 0.98],
      ],
      20,
      18
    );
    const forearmGeom = buildSmoothSplineLathe(
      [
        [-0.22, armRadius * 0.64],
        [-0.16, armRadius * 0.72],
        [-0.08, armRadius * 0.92],
        [-0.02, armRadius * 0.88],
        [0.0, armRadius * 0.85],
      ],
      20,
      18
    );

    const makeArm = (side: -1 | 1, addWatch: boolean) => {
      const claviclePivot = new THREE.Group();
      claviclePivot.position.set(side * clavicleOffsetX, 0.445, 0);

      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(side * (shoulderX - clavicleOffsetX), 0.015, 0);
      claviclePivot.add(shoulderPivot);

      const shoulderCap = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 1.24, 20, 16),
        jacketMat
      );
      shoulderCap.scale.set(1.06, 0.96, 1.03);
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
        new THREE.SphereGeometry(armRadius * 0.86, 16, 14),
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
          new THREE.TorusGeometry(armRadius * 0.68, 0.008, 10, 20),
          innerShirtMat
        );
        cuff.rotation.x = Math.PI / 2;
        cuff.position.y = -0.21;
        elbowPivot.add(cuff);
      }

      if (addWatch) {
        const watchBand = new THREE.Mesh(
          new THREE.TorusGeometry(armRadius * 0.72, 0.007, 10, 20),
          new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35 })
        );
        watchBand.rotation.x = Math.PI / 2;
        watchBand.position.y = -0.19;
        elbowPivot.add(watchBand);

        const watchBezel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015, 0.015, 0.007, 18),
          metalMat
        );
        watchBezel.rotation.x = Math.PI / 2;
        watchBezel.position.set(0, -0.19, armRadius * 0.76);
        elbowPivot.add(watchBezel);

        const watchFace = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), accentMat);
        watchFace.position.set(0, -0.19, armRadius * 0.76 + 0.004);
        elbowPivot.add(watchFace);
      }

      const wristPivot = new THREE.Group();
      wristPivot.position.set(0, -0.222, 0);
      elbowPivot.add(wristPivot);

      const wristJoint = new THREE.Mesh(
        new THREE.SphereGeometry(armRadius * 0.63, 14, 12),
        skinMat
      );
      wristPivot.add(wristJoint);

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
      new THREE.CylinderGeometry(0.036, 0.03, 0.075, 18),
      new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.22, clearcoat: 0.65 })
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
      new THREE.CylinderGeometry(0.032, 0.032, 0.005, 16),
      new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.16 })
    );
    coffeeTop.position.y = 0.036;
    coffeeCup.add(coffeeTop);
    coffeeCup.visible = false;
    rightArmParts.wristPivot.add(coffeeCup);

    // =========================================================================
    // 3. SEAMLESS NECK, VERTEX-SCULPTED HUMAN HEAD, ORBITAL EYES & LAYERED HAIR
    // =========================================================================
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.495, 0);
    torsoGroup.add(neckPivot);

    const neckGeom = buildSmoothSplineLathe(
      [
        [-0.015, isFemale ? 0.068 : 0.08],
        [0.015, isFemale ? 0.052 : 0.062],
        [0.06, isFemale ? 0.044 : 0.053],
        [0.11, isFemale ? 0.043 : 0.052],
        [0.14, isFemale ? 0.046 : 0.055],
      ],
      22,
      16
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
      isFemale ? femaleHeadGeom : maleHeadGeom,
      headSkinMat,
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

    const labelSprite = createBadgeSpriteHD(formatAgentLabel(bp), bp.accentColor);
    labelSprite.position.set(0, 2.02, 0);
    root.add(labelSprite);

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
      jumpOffset: 0,
      jumpVelY: 0,
      jumpSquash: 0,
      wasDeploying: false,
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

  // Smooth ankle sock / shoe collar
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.041 * wScale, 0.011, 10, 18),
    isSneaker ? sockMat : shoeMat
  );
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1.0, 1.25, 1.0);
  collar.position.set(0, -0.008, 0.005);
  shoeGroup.add(collar);

  // Smooth anatomical shoe upper sculpted via Lathe + organic scaling (zero boxy edges)
  const upper = new THREE.Mesh(
    new THREE.SphereGeometry(0.048 * wScale, 20, 16),
    shoeMat
  );
  upper.scale.set(0.98, 0.72, 2.02);
  upper.position.set(0, -0.034, 0.045);
  upper.castShadow = true;
  shoeGroup.add(upper);

  // Curved sporty tongue / vamp highlight
  const tongue = new THREE.Mesh(
    new THREE.SphereGeometry(0.028 * wScale, 14, 12),
    isSneaker ? accentMat : shoeMat
  );
  tongue.scale.set(0.95, 0.55, 1.4);
  tongue.position.set(0, -0.018, 0.046);
  tongue.rotation.x = 0.36;
  shoeGroup.add(tongue);

  // Smooth beveled ergonomic outsole extruded from curved footprint
  const soleShape = new THREE.Shape();
  const sw = 0.043 * wScale;
  soleShape.moveTo(0, -0.05);
  soleShape.bezierCurveTo(sw * 1.1, -0.05, sw * 1.15, 0.02, sw, 0.08);
  soleShape.bezierCurveTo(sw * 0.9, 0.145, sw * 0.45, 0.16, 0, 0.16);
  soleShape.bezierCurveTo(-sw * 0.45, 0.16, -sw * 0.9, 0.145, -sw, 0.08);
  soleShape.bezierCurveTo(-sw * 1.15, 0.02, -sw * 1.1, -0.05, 0, -0.05);

  const soleGeom = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 3,
    curveSegments: 14,
  });
  soleGeom.rotateX(Math.PI / 2);
  const sole = new THREE.Mesh(
    soleGeom,
    new THREE.MeshStandardMaterial({ color: isSneaker ? '#f8fafc' : '#09090b', roughness: 0.65 })
  );
  sole.position.set(0, -0.054, -0.004);
  shoeGroup.add(sole);

  return shoeGroup;
}

function buildSculptedHandHD(
  side: -1 | 1,
  armRadius: number,
  skinMat: THREE.Material
): THREE.Group {
  const handGroup = new THREE.Group();

  // Organic rounded palm (soft sculpted ellipsoid + smooth knuckle bridge)
  const palm = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 0.96, 18, 14), skinMat);
  palm.scale.set(0.66, 0.82, 0.42);
  palm.position.set(0, -armRadius * 0.62, 0.002);
  handGroup.add(palm);

  const palmPad = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 0.5, 14, 12), skinMat);
  palmPad.scale.set(0.85, 1.05, 0.72);
  palmPad.position.set(side * -armRadius * 0.25, -armRadius * 0.6, 0.008);
  handGroup.add(palmPad);

  // Smooth tapered fingers via SplineCurve Lathe
  const makeFingerGeom = (len: number, r: number) =>
    buildSmoothSplineLathe(
      [
        [-len, r * 0.68],
        [-len * 0.75, r * 0.85],
        [-len * 0.48, r * 0.96],
        [-len * 0.2, r * 0.98],
        [0, r],
      ],
      10,
      10
    );

  const fingerSpecs = [
    { dx: -0.0125, len: 0.044, r: 0.0066, curl: 0.22 },
    { dx: -0.004, len: 0.049, r: 0.0069, curl: 0.25 },
    { dx: 0.005, len: 0.045, r: 0.0065, curl: 0.28 },
    { dx: 0.013, len: 0.036, r: 0.0057, curl: 0.32 },
  ];
  for (const f of fingerSpecs) {
    const fg = new THREE.Mesh(makeFingerGeom(f.len, f.r), skinMat);
    fg.position.set(f.dx * (side < 0 ? 1 : -1), -armRadius * 1.18, 0.004);
    fg.rotation.x = f.curl;
    handGroup.add(fg);
  }

  // Soft articulated opposable thumb
  const thumb = new THREE.Mesh(makeFingerGeom(0.032, 0.0076), skinMat);
  thumb.position.set(side < 0 ? armRadius * 0.54 : -armRadius * 0.54, -armRadius * 0.48, 0.013);
  thumb.rotation.z = side < 0 ? -0.52 : 0.52;
  thumb.rotation.x = 0.34;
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

  const ghostThighGeom = buildSmoothSplineLathe(
    [
      [-0.37, 0.052],
      [-0.2, 0.068],
      [0.0, 0.072],
    ],
    18,
    14
  );
  const ghostCalfGeom = buildSmoothSplineLathe(
    [
      [-0.34, 0.036],
      [-0.16, 0.058],
      [0.0, 0.05],
    ],
    18,
    14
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

  const chestGeom = buildSmoothSplineLathe(
    [
      [0.0, 0.156],
      [0.14, 0.146],
      [0.32, 0.194],
      [0.44, 0.21],
      [0.49, 0.142],
    ],
    24,
    18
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

  const visorShape = new THREE.Shape();
  visorShape.moveTo(-0.085, -0.02);
  visorShape.lineTo(0.085, -0.02);
  visorShape.quadraticCurveTo(0.1, 0, 0.085, 0.022);
  visorShape.lineTo(-0.085, 0.022);
  visorShape.quadraticCurveTo(-0.1, 0, -0.085, -0.02);
  const visorGeom = new THREE.ExtrudeGeometry(visorShape, {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
  });
  const visor = new THREE.Mesh(visorGeom, ghostTrimMat);
  visor.position.set(0, 0.02, 0.1);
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

  const torsoGeom = buildSmoothSplineLathe(
    [
      [0.0, hipR],
      [0.12, waistR],
      [0.27, chestR],
      [0.42, shoulderR],
      [0.495, isFemale ? 0.106 : 0.128],
    ],
    28,
    22
  );
  const chest = new THREE.Mesh(torsoGeom, jacketMat);
  chest.scale.set(1.08, 1, 0.68);
  chest.castShadow = true;
  registerPick(chest);
  torsoGroup.add(chest);

  if (isFemale && outfitStyle !== 'tactical_vest') {
    for (const side of [-1, 1]) {
      const contour = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), jacketMat);
      contour.scale.set(1.02, 0.9, 0.72);
      contour.position.set(side * 0.068, 0.34, 0.088);
      torsoGroup.add(contour);
    }
  }

  if (outfitStyle === 'executive_suit' || outfitStyle === 'smart_blazer') {
    const shirtInsert = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.028, 0.27, 18),
      innerShirtMat
    );
    shirtInsert.position.set(0, 0.365, 0.095);
    shirtInsert.scale.set(1.05, 1, 0.45);
    torsoGroup.add(shirtInsert);

    const collarRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.012, 10, 22, Math.PI * 1.45),
      jacketMat
    );
    collarRim.rotation.x = Math.PI * 0.5;
    collarRim.rotation.z = Math.PI * 0.78;
    collarRim.position.set(0, 0.492, 0.005);
    torsoGroup.add(collarRim);

    // Smooth curved extruded notched lapels (no blocky edges)
    const lapelShape = new THREE.Shape();
    lapelShape.moveTo(0, 0.11);
    lapelShape.quadraticCurveTo(0.038, 0.04, 0.024, -0.02);
    lapelShape.lineTo(0.012, -0.028);
    lapelShape.quadraticCurveTo(0.02, -0.07, 0.0, -0.11);
    lapelShape.lineTo(-0.014, -0.08);
    lapelShape.quadraticCurveTo(-0.01, 0.02, 0, 0.11);
    const lapelGeom = new THREE.ExtrudeGeometry(lapelShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 3,
    });
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeom, jacketMat);
      lapel.position.set(side * 0.058, 0.37, 0.112);
      lapel.scale.set(side, 1, 1);
      lapel.rotation.z = side * 0.22;
      torsoGroup.add(lapel);
    }

    for (const by of [0.22, 0.14]) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 14), metalMat);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(0.01, by, 0.126);
      torsoGroup.add(btn);
    }

    if (outfitStyle === 'executive_suit') {
      if (!isFemale) {
        const tie = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.26, 10), accentMat);
        tie.rotation.z = Math.PI;
        tie.position.set(0, 0.305, 0.124);
        tie.scale.set(1, 1, 0.4);
        torsoGroup.add(tie);
      }
      const pocketSq = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.011, 0.028, 6, 8),
        accentMat
      );
      pocketSq.rotation.z = Math.PI / 2;
      pocketSq.position.set(-0.088, 0.36, 0.118);
      torsoGroup.add(pocketSq);
    }
  } else if (outfitStyle === 'tech_hoodie') {
    const hood = new THREE.Mesh(
      new THREE.TorusGeometry(0.112, 0.044, 16, 26, Math.PI * 1.28),
      jacketMat
    );
    hood.rotation.x = Math.PI * 0.38;
    hood.rotation.z = -0.38;
    hood.position.set(0, 0.475, -0.056);
    torsoGroup.add(hood);

    const zipper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.0055, 0.45, 8),
      metalMat
    );
    zipper.position.set(0, 0.25, 0.128);
    torsoGroup.add(zipper);

    const pocket = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 12),
      jacketMat
    );
    pocket.scale.set(1.45, 0.72, 0.36);
    pocket.position.set(0, 0.11, 0.112);
    torsoGroup.add(pocket);

    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.15, 8), accentMat);
      cord.position.set(side * 0.028, 0.39, 0.132);
      torsoGroup.add(cord);
    }
  } else if (outfitStyle === 'creative_turtleneck') {
    const collarGeom = buildSmoothSplineLathe(
      [
        [0, 0.072],
        [0.04, 0.068],
        [0.085, 0.064],
      ],
      20,
      10
    );
    const collar = new THREE.Mesh(collarGeom, innerShirtMat);
    collar.position.set(0, 0.458, 0.005);
    torsoGroup.add(collar);

    const vestPanel = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.045, 0.28, 8, 14),
      innerShirtMat
    );
    vestPanel.scale.set(1.2, 1, 0.35);
    vestPanel.position.set(0, 0.29, 0.106);
    torsoGroup.add(vestPanel);
  } else if (outfitStyle === 'tactical_vest') {
    const vestMat = new THREE.MeshPhysicalMaterial({
      color: '#09090b',
      roughness: 0.48,
      metalness: 0.25,
    });
    const vestBody = new THREE.Mesh(
      buildSmoothSplineLathe(
        [
          [0, waistR * 1.04],
          [0.17, chestR * 1.02],
          [0.34, shoulderR * 0.94],
        ],
        22,
        12
      ),
      vestMat
    );
    vestBody.position.y = 0.1;
    vestBody.scale.set(1.09, 1, 0.72);
    torsoGroup.add(vestBody);

    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.08, 6, 10), accentMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(side * 0.11, 0.48, 0);
      torsoGroup.add(strap);

      const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.032, 6, 10), vestMat);
      pouch.position.set(side * 0.08, 0.19, 0.13);
      torsoGroup.add(pouch);
    }
  }

  if (accessory === 'scarf') {
    const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.025, 14, 24), accentMat);
    scarfRing.rotation.x = Math.PI / 2;
    scarfRing.position.set(0, 0.495, 0.01);
    torsoGroup.add(scarfRing);

    const scarfTail = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.02, 0.14, 8, 12),
      accentMat
    );
    scarfTail.scale.set(1.2, 1, 0.45);
    scarfTail.position.set(0.035, 0.38, 0.118);
    scarfTail.rotation.z = -0.15;
    torsoGroup.add(scarfTail);
  }

  const badgeShape = new THREE.Shape();
  badgeShape.moveTo(-0.022, -0.03);
  badgeShape.lineTo(0.022, -0.03);
  badgeShape.lineTo(0.022, 0.03);
  badgeShape.lineTo(-0.022, 0.03);
  badgeShape.closePath();
  const idBadge = new THREE.Mesh(
    new THREE.ExtrudeGeometry(badgeShape, {
      depth: 0.005,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.003,
      bevelSegments: 2,
    }),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' })
  );
  idBadge.position.set(0.095, 0.24, 0.123);
  torsoGroup.add(idBadge);
}

function buildFacialDetailsHD(
  headGroup: THREE.Group,
  gender: 'male' | 'female',
  app: typeof COMPANY_ROSTER[number]['appearance'],
  sculptedHeadGeom: THREE.BufferGeometry,
  headSkinMat: THREE.Material,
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

  // Single continuous vertex-sculpted human cranium & facial anatomy
  const skull = new THREE.Mesh(sculptedHeadGeom, headSkinMat);
  skull.castShadow = true;
  registerPick(skull);
  headGroup.add(skull);

  // Subtle nasal wing / alae refinement nestled into nose base
  for (const side of [-1, 1]) {
    const alar = new THREE.Mesh(
      new THREE.SphereGeometry(isFemale ? 0.0072 : 0.0086, 12, 10),
      skinMat
    );
    alar.position.set(side * 0.011, -0.021, 0.132);
    headGroup.add(alar);
  }

  // Anatomical ears (outer auricle + soft inner helix fold)
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 14), skinMat);
    ear.position.set(side * (isFemale ? 0.115 : 0.123), -0.01, -0.006);
    ear.scale.set(0.5, 1.12, 0.74);
    headGroup.add(ear);

    const earInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.013, 0.0045, 8, 16, Math.PI * 1.35),
      skinMat
    );
    earInner.rotation.y = side * (Math.PI / 2);
    earInner.position.set(side * (isFemale ? 0.122 : 0.13), -0.008, -0.005);
    headGroup.add(earInner);

    if (app.accessory === 'earrings') {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 12), accentMat);
      stud.position.set(side * 0.121, -0.032, 0.002);
      headGroup.add(stud);
    }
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
  const browGeom = buildTaperedBrowGeometry(isFemale);

  for (const side of [-1, 1]) {
    const eyeX = side * 0.041;
    const eyeY = 0.018;

    // Eyeball nested cleanly inside vertex-sculpted orbital socket
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0195, 20, 16), eyeWhiteMat);
    eye.position.set(eyeX, eyeY, 0.111);
    eye.scale.set(1.04, isFemale ? 0.92 : 0.8, 0.56);
    headGroup.add(eye);

    const irisGroup = new THREE.Group();
    irisGroup.position.set(eyeX, eyeY, 0.113);
    headGroup.add(irisGroup);

    const irisDisc = new THREE.Mesh(new THREE.CircleGeometry(0.0112, 22), irisMat);
    irisDisc.position.set(0, 0, 0.0095);
    irisGroup.add(irisDisc);

    const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.0124, 16, 12), corneaMat);
    cornea.position.set(0, 0, 0.0074);
    cornea.scale.set(1, 1, 0.65);
    irisGroup.add(cornea);
    irisGroups.push(irisGroup);

    // Smooth upper eyelid skin fold & lower tear-trough rim
    const eyelid = new THREE.Mesh(
      new THREE.SphereGeometry(0.0208, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      skinMat
    );
    eyelid.position.set(eyeX, 0.02, 0.1125);
    eyelid.scale.set(1.07, 0.22, 0.64);
    headGroup.add(eyelid);
    eyelids.push(eyelid);

    const lowerLidCrease = new THREE.Mesh(
      new THREE.TorusGeometry(0.017, 0.0022, 6, 14, Math.PI * 0.78),
      skinMat
    );
    lowerLidCrease.rotation.z = Math.PI * 1.11;
    lowerLidCrease.position.set(eyeX, 0.009, 0.116);
    headGroup.add(lowerLidCrease);

    if (isFemale) {
      const lashCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.016, -0.002, -0.003),
        new THREE.Vector3(0, 0.0035, 0.002),
        new THREE.Vector3(0.017, -0.002, -0.002),
      ]);
      const lash = new THREE.Mesh(
        new THREE.TubeGeometry(lashCurve, 10, 0.0022, 6, false),
        new THREE.MeshStandardMaterial({ color: '#020617', roughness: 0.38 })
      );
      lash.position.set(eyeX, 0.028, 0.121);
      headGroup.add(lash);
    }

    // Smooth arched eyebrow following brow ridge curvature
    const brow = new THREE.Mesh(browGeom, hairMat);
    brow.position.set(eyeX, 0.048, 0.118);
    brow.scale.set(side < 0 ? 1 : -1, 1, 1);
    brow.rotation.z = side * (isFemale ? -0.08 : -0.03);
    headGroup.add(brow);
    brows.push(brow);
  }

  // Two-Part Organic Sculpted Lips (Upper Cupid's Bow + Animated Lower Lip / Jaw)
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: app.lipColor,
    roughness: isFemale ? 0.24 : 0.52,
    clearcoat: isFemale ? 0.42 : 0.12,
  });
  const upperLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.018, -0.002, -0.005),
    new THREE.Vector3(-0.006, 0.0022, 0.001),
    new THREE.Vector3(0, 0.0005, 0.002),
    new THREE.Vector3(0.006, 0.0022, 0.001),
    new THREE.Vector3(0.018, -0.002, -0.005),
  ]);
  const upperLip = new THREE.Mesh(
    new THREE.TubeGeometry(upperLipCurve, 14, isFemale ? 0.0046 : 0.0042, 8, false),
    lipMat
  );
  upperLip.position.set(0, -0.052, 0.121);
  headGroup.add(upperLip);

  const mouthJaw = new THREE.Group();
  mouthJaw.position.set(0, -0.058, 0.12);
  headGroup.add(mouthJaw);

  const lowerLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.016, 0.001, -0.004),
    new THREE.Vector3(0, -0.002, 0.0025),
    new THREE.Vector3(0.016, 0.001, -0.004),
  ]);
  const lowerLip = new THREE.Mesh(
    new THREE.TubeGeometry(lowerLipCurve, 12, isFemale ? 0.0048 : 0.0045, 8, false),
    lipMat
  );
  mouthJaw.add(lowerLip);

  if (!isFemale && app.facialHair && app.facialHair !== 'none') {
    if (app.facialHair === 'beard') {
      const beard = new THREE.Mesh(
        new THREE.SphereGeometry(0.132, 24, 18, 0, Math.PI * 2, Math.PI * 0.58, Math.PI * 0.4),
        hairMat
      );
      beard.scale.set(0.93, 1.07, 0.97);
      beard.position.set(0, -0.012, 0.006);
      headGroup.add(beard);
    } else if (app.facialHair === 'goatee') {
      const goatee = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), hairMat);
      goatee.scale.set(0.95, 1.25, 0.72);
      goatee.position.set(0, -0.084, 0.106);
      headGroup.add(goatee);
    } else if (app.facialHair === 'stubble') {
      const stubbleMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        transparent: true,
        opacity: 0.34,
        roughness: 0.9,
      });
      const stubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.133, 22, 16, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.34),
        stubbleMat
      );
      stubble.scale.set(0.93, 1.06, 0.96);
      stubble.position.set(0, -0.01, 0.005);
      headGroup.add(stubble);
    }
  }

  // Sleek Sculpted Glasses & Visor (smooth curves, no flat blocky strips)
  if (app.glasses && app.glasses !== 'none') {
    if (app.glasses === 'visor') {
      const visorShape = new THREE.Shape();
      visorShape.moveTo(-0.082, -0.018);
      visorShape.lineTo(0.082, -0.018);
      visorShape.quadraticCurveTo(0.095, 0, 0.082, 0.018);
      visorShape.lineTo(-0.082, 0.018);
      visorShape.quadraticCurveTo(-0.095, 0, -0.082, -0.018);
      const visorMat = new THREE.MeshPhysicalMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.72,
        metalness: 0.25,
        roughness: 0.08,
        clearcoat: 1,
      });
      const visor = new THREE.Mesh(
        new THREE.ExtrudeGeometry(visorShape, {
          depth: 0.024,
          bevelEnabled: true,
          bevelThickness: 0.005,
          bevelSize: 0.005,
          bevelSegments: 3,
        }),
        visorMat
      );
      visor.position.set(0, 0.02, 0.114);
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
        const cx = side * 0.042;
        const cy = 0.018;
        const cz = 0.132;
        if (app.glasses === 'round') {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0036, 10, 24), frameMat);
          rim.position.set(cx, cy, cz);
          headGroup.add(rim);

          const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 20), lensMat);
          lens.position.set(cx, cy, cz);
          headGroup.add(lens);
        } else {
          const rectLoop = new THREE.CatmullRomCurve3(
            [
              new THREE.Vector3(-0.022, 0.014, 0),
              new THREE.Vector3(0.022, 0.014, 0),
              new THREE.Vector3(0.022, -0.014, 0),
              new THREE.Vector3(-0.022, -0.014, 0),
            ],
            true
          );
          const rim = new THREE.Mesh(
            new THREE.TubeGeometry(rectLoop, 20, 0.0032, 8, true),
            frameMat
          );
          rim.position.set(cx, cy, cz);
          headGroup.add(rim);

          const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.044, 0.028), lensMat);
          lens.position.set(cx, cy, cz);
          headGroup.add(lens);
        }

        const temple = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0025, 0.0025, 0.118, 8),
          frameMat
        );
        temple.rotation.x = Math.PI / 2;
        temple.position.set(side * 0.072, 0.02, 0.074);
        headGroup.add(temple);
      }

      const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.03, 8), frameMat);
      bridge.rotation.z = Math.PI / 2;
      bridge.position.set(0, 0.02, 0.132);
      headGroup.add(bridge);
    }
  }

  if (app.accessory === 'headset') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.0085, 10, 26, Math.PI), metalMat);
    band.position.set(0, 0.02, 0);
    headGroup.add(band);

    const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.022, 18), metalMat);
    earCup.rotation.z = Math.PI / 2;
    earCup.position.set(-0.134, 0, 0);
    headGroup.add(earCup);

    const micBoom = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.105, 8), metalMat);
    micBoom.rotation.z = Math.PI * 0.36;
    micBoom.rotation.y = 0.45;
    micBoom.position.set(-0.082, -0.045, 0.095);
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
    new THREE.SphereGeometry(0.143, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  baseCap.scale.set(0.93, 1.05, 0.98);
  baseCap.rotation.x = -0.18;
  baseCap.position.y = 0.012;
  headGroup.add(baseCap);

  // Soft curved hairline temple locks & bangs for natural organic scalp transition
  for (const side of [-1, 1]) {
    const lockCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.092, 0.085, 0.075),
      new THREE.Vector3(side * 0.114, 0.042, 0.056),
      new THREE.Vector3(side * 0.112, -0.005, 0.038),
    ]);
    const sideLock = new THREE.Mesh(
      new THREE.TubeGeometry(lockCurve, 10, 0.014, 8, false),
      hairMat
    );
    headGroup.add(sideLock);
  }

  switch (style) {
    case 'sleek_bun': {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.062, 20, 16), hairMat);
      bun.position.set(0, 0.055, -0.142);
      hairFlowPivot.add(bun);
      break;
    }
    case 'high_ponytail': {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 10, 18), accentMat);
      tie.position.set(0, 0.085, -0.13);
      tie.rotation.x = 0.5;
      headGroup.add(tie);

      const tailGeom = buildSmoothSplineLathe(
        [
          [-0.21, 0.012],
          [-0.14, 0.044],
          [-0.06, 0.048],
          [0, 0.028],
        ],
        18,
        14
      );
      const tail = new THREE.Mesh(tailGeom, hairMat);
      tail.position.set(0, 0.065, -0.145);
      tail.rotation.x = 0.28;
      hairFlowPivot.add(tail);
      break;
    }
    case 'bob_cut':
    case 'asym_bob': {
      const backBob = new THREE.Mesh(new THREE.SphereGeometry(0.118, 22, 18), hairMat);
      backBob.position.set(0, -0.018, -0.045);
      backBob.scale.set(1.12, 1.32, 0.84);
      hairFlowPivot.add(backBob);
      if (style === 'asym_bob') {
        const bangCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.02, 0.125, 0.085),
          new THREE.Vector3(0.06, 0.088, 0.102),
          new THREE.Vector3(0.105, 0.035, 0.072),
        ]);
        const sideBang = new THREE.Mesh(
          new THREE.TubeGeometry(bangCurve, 12, 0.026, 10, false),
          hairMat
        );
        headGroup.add(sideBang);
      }
      break;
    }
    case 'wavy_long': {
      const drapeGeom = buildSmoothSplineLathe(
        [
          [-0.31, 0.088],
          [-0.2, 0.118],
          [-0.08, 0.128],
          [0.02, 0.132],
        ],
        22,
        16
      );
      const drape = new THREE.Mesh(drapeGeom, hairMat);
      drape.position.set(0, 0.015, -0.048);
      drape.scale.set(1.06, 1, 0.78);
      hairFlowPivot.add(drape);
      break;
    }
    case 'pompadour': {
      const pomp = new THREE.Mesh(new THREE.SphereGeometry(0.066, 18, 14), hairMat);
      pomp.scale.set(1.18, 0.78, 1.55);
      pomp.position.set(0, 0.14, 0.035);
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
        const curl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), hairMat);
        curl.position.set(dx, dy, dz);
        headGroup.add(curl);
      }
      break;
    }
    case 'exec_sweep': {
      const sweepCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.08, 0.12, 0.05),
        new THREE.Vector3(0.0, 0.142, 0.048),
        new THREE.Vector3(0.085, 0.118, 0.035),
      ]);
      const sweep = new THREE.Mesh(
        new THREE.TubeGeometry(sweepCurve, 12, 0.026, 10, false),
        hairMat
      );
      headGroup.add(sweep);
      break;
    }
    case 'slick_back': {
      const ridge = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), hairMat);
      ridge.scale.set(0.95, 0.42, 1.3);
      ridge.position.set(0, 0.128, -0.015);
      headGroup.add(ridge);
      break;
    }
    case 'short_crop':
    default:
      break;
  }
}
