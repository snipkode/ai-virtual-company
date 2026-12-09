import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createWoodGrainTexture } from './OfficeTextures';

export const ROOFTOP_FLOOR_Y = 3.92;

export const ELEVATOR_BOUNDS = {
  cx: 5.65,
  cz: -0.7,
  halfW: 0.68,
  halfD: 0.72,
} as const;

export interface StairElevatorResult {
  cabGroup: THREE.Group;
  cabFloorLed: THREE.Mesh;
  doorLeft: THREE.Mesh;
  doorRight: THREE.Mesh;
  textures: THREE.Texture[];
}

export function buildStairAndElevatorHD(
  scene: THREE.Scene,
  anisotropy: number
): StairElevatorResult {
  const textures: THREE.Texture[] = [];
  const woodTex = createWoodGrainTexture('#684126', '#3d2210', anisotropy, 1, 1);
  textures.push(woodTex);

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.84,
    roughness: 0.25,
    envMapIntensity: 1.3,
  });
  const treadMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.45,
    metalness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.24,
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.9,
    roughness: 0.18,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });

  const coreGroup = new THREE.Group();

  // ==========================================================
  // 1. 2-FLIGHT SWITCHBACK STAIRCASE (Ground y=0 -> Rooftop y=3.92)
  //    Flight 1: x in [3.10..3.94], z from +0.60 (y=0) to -1.25 (y=1.96)
  //    Bordes  : x in [3.10..4.82], z in [-1.95..-1.25], y=1.96
  //    Flight 2: x in [3.98..4.82], z from -1.25 (y=1.96) to +0.60 (y=3.92)
  // ==========================================================
  const numSteps = 8;
  const zStart = 0.6;
  const zEnd = -1.25;
  const stepDepth = (zStart - zEnd) / numSteps; // ~0.231m
  const halfRise = 1.96 / numSteps; // 0.245m

  // Flight 1 Treads & Stringers
  for (let i = 0; i < numSteps; i++) {
    const ty = (i + 0.5) * halfRise;
    const tz = zStart - (i + 0.5) * stepDepth;
    const tread = new THREE.Mesh(
      new RoundedBoxGeometry(0.82, 0.06, stepDepth + 0.03, 2, 0.012),
      treadMat
    );
    tread.position.set(3.52, ty, tz);
    tread.castShadow = true;
    tread.receiveShadow = true;
    coreGroup.add(tread);

    // Subtle LED step nosing strip
    const stepLed = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.012, 0.015), glowMat);
    stepLed.position.set(3.52, ty + 0.025, tz + stepDepth * 0.48);
    coreGroup.add(stepLed);
  }

  // Flight 1 Diagonal Steel Stringers
  const flightLen = Math.hypot(zStart - zEnd, 1.96);
  const flightPitch = Math.atan2(1.96, zStart - zEnd);
  for (const sx of [3.12, 3.92]) {
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, flightLen), steelMat);
    stringer.position.set(sx, 0.94, (zStart + zEnd) / 2);
    stringer.rotation.x = flightPitch;
    stringer.castShadow = true;
    coreGroup.add(stringer);
  }

  // Mid-Landing (Bordes) at y = 1.96
  const landing = new THREE.Mesh(
    new RoundedBoxGeometry(1.74, 0.14, 0.74, 2, 0.02),
    steelMat
  );
  landing.position.set(3.96, 1.9, -1.62);
  landing.castShadow = true;
  landing.receiveShadow = true;
  coreGroup.add(landing);

  const landingWood = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.03, 0.68), treadMat);
  landingWood.position.set(3.96, 1.97, -1.62);
  landingWood.receiveShadow = true;
  coreGroup.add(landingWood);

  // Support columns beneath Mid-Landing
  for (const cx of [3.15, 4.77]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.9, 12), steelMat);
    col.position.set(cx, 0.95, -1.9);
    coreGroup.add(col);
  }

  // Flight 2 Treads & Stringers (Bordes y=1.96 -> Rooftop y=3.92)
  for (let i = 0; i < numSteps; i++) {
    const ty = 1.96 + (i + 0.5) * halfRise;
    const tz = zEnd + (i + 0.5) * stepDepth;
    const tread = new THREE.Mesh(
      new RoundedBoxGeometry(0.82, 0.06, stepDepth + 0.03, 2, 0.012),
      treadMat
    );
    tread.position.set(4.4, ty, tz);
    tread.castShadow = true;
    tread.receiveShadow = true;
    coreGroup.add(tread);

    const stepLed = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.012, 0.015), glowMat);
    stepLed.position.set(4.4, ty + 0.025, tz - stepDepth * 0.48);
    coreGroup.add(stepLed);
  }

  for (const sx of [4.0, 4.8]) {
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, flightLen), steelMat);
    stringer.position.set(sx, 2.9, (zStart + zEnd) / 2);
    stringer.rotation.x = -flightPitch;
    stringer.castShadow = true;
    coreGroup.add(stringer);
  }

  // Handrails & Glass Balustrades for Staircase
  const rail1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, flightLen, 10), railMat);
  rail1.position.set(3.12, 1.85, (zStart + zEnd) / 2);
  rail1.rotation.x = Math.PI / 2 - flightPitch;
  coreGroup.add(rail1);

  const rail2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, flightLen, 10), railMat);
  rail2.position.set(4.8, 3.8, (zStart + zEnd) / 2);
  rail2.rotation.x = Math.PI / 2 + flightPitch;
  coreGroup.add(rail2);

  const centerRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 3.9, 0.04), steelMat);
  centerRail.position.set(3.96, 2.4, -1.25);
  coreGroup.add(centerRail);

  const bordesRail = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.9, 0.04), glassMat);
  bordesRail.position.set(3.96, 2.42, -1.96);
  coreGroup.add(bordesRail);

  // ==========================================================
  // 2. PANORAMIC GLASS ELEVATOR SHAFT (x=5.65, z=-0.7, y=0..6.2)
  // ==========================================================
  const ex = ELEVATOR_BOUNDS.cx;
  const ez = ELEVATOR_BOUNDS.cz;
  const hw = ELEVATOR_BOUNDS.halfW;
  const hd = ELEVATOR_BOUNDS.halfD;
  const shaftH = 6.2;

  for (const cx of [ex - hw, ex + hw]) {
    for (const cz of [ez - hd, ez + hd]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.09, shaftH, 0.09), steelMat);
      col.position.set(cx, shaftH / 2, cz);
      col.castShadow = true;
      coreGroup.add(col);
    }
  }

  // Shaft Side & Back Glass Panels
  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, shaftH), glassMat);
  backGlass.position.set(ex, shaftH / 2, ez - hd);
  coreGroup.add(backGlass);

  for (const sx of [ex - hw, ex + hw]) {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(hd * 2, shaftH), glassMat);
    sideGlass.rotation.y = Math.PI / 2;
    sideGlass.position.set(sx, shaftH / 2, ez);
    coreGroup.add(sideGlass);
  }

  // Front fascia divider between Ground Door (0..2.25) and Rooftop Door (3.92..6.15)
  const midFascia = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 1.66, 0.08), steelMat);
  midFascia.position.set(ex, 3.09, ez + hd);
  coreGroup.add(midFascia);

  // Elevator Call Panels (Ground 1F & Rooftop RF)
  for (const py of [1.22, ROOFTOP_FLOOR_Y + 1.22]) {
    const panel = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.24, 0.04, 2, 0.01), steelMat);
    panel.position.set(ex - hw - 0.14, py, ez + hd);
    coreGroup.add(panel);

    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), glowMat);
    btn.position.set(ex - hw - 0.14, py, ez + hd + 0.025);
    coreGroup.add(btn);
  }

  // Animated Panoramic Elevator Cab
  const cabGroup = new THREE.Group();
  cabGroup.position.set(ex, 0.02, ez);

  const cabFloor = new THREE.Mesh(
    new RoundedBoxGeometry(hw * 1.84, 0.08, hd * 1.84, 2, 0.015),
    steelMat
  );
  cabFloor.position.y = 0.02;
  cabFloor.receiveShadow = true;
  cabGroup.add(cabFloor);

  const cabCeiling = new THREE.Mesh(
    new RoundedBoxGeometry(hw * 1.84, 0.08, hd * 1.84, 2, 0.015),
    steelMat
  );
  cabCeiling.position.y = 2.18;
  cabGroup.add(cabCeiling);

  const cabCeilingLight = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 1.3, hd * 1.3),
    new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#7dd3fc',
      emissiveIntensity: 1.35,
      side: THREE.DoubleSide,
    })
  );
  cabCeilingLight.rotation.x = Math.PI / 2;
  cabCeilingLight.position.y = 2.13;
  cabGroup.add(cabCeilingLight);

  // Cab interior glass walls
  const cabBack = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.76, 2.08), glassMat);
  cabBack.position.set(0, 1.1, -hd * 0.88);
  cabGroup.add(cabBack);

  for (const side of [-1, 1]) {
    const cabSide = new THREE.Mesh(new THREE.PlaneGeometry(hd * 1.76, 2.08), glassMat);
    cabSide.rotation.y = Math.PI / 2;
    cabSide.position.set(side * hw * 0.88, 1.1, 0);
    cabGroup.add(cabSide);
  }

  // Sliding Glass Cab Doors (front +Z)
  const doorLeft = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.86, 2.06, 0.03), glassMat);
  doorLeft.position.set(-hw * 0.44, 1.09, hd * 0.88);
  const doorRight = new THREE.Mesh(new THREE.BoxGeometry(hw * 0.86, 2.06, 0.03), glassMat);
  doorRight.position.set(hw * 0.44, 1.09, hd * 0.88);
  cabGroup.add(doorLeft, doorRight);

  const cabFloorLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.04, 0.04),
    new THREE.MeshBasicMaterial({ color: '#22c55e' })
  );
  cabFloorLed.position.set(0, 2.18, hd * 0.92);
  cabGroup.add(cabFloorLed);

  coreGroup.add(cabGroup);
  scene.add(coreGroup);

  return {
    cabGroup,
    cabFloorLed,
    doorLeft,
    doorRight,
    textures,
  };
}

/**
 * Computes walkable elevation on the 2-flight switchback staircase (0 -> 1.96 -> 3.92)
 * or null if the Ghost is outside the staircase / blocked from clipping under Flight 2.
 */
export function resolveStaircaseElevation(
  x: number,
  z: number,
  currentY: number
): { allowed: boolean; y: number } {
  const inStairX = x >= 3.04 && x <= 4.86;
  const inStairZ = z >= -2.02 && z <= 0.72;
  if (!inStairX || !inStairZ) {
    return { allowed: true, y: currentY >= 3.0 ? ROOFTOP_FLOOR_Y : 0 };
  }

  // Mid-landing (Bordes) at north end of stairwell
  if (z <= -1.25) {
    if (currentY >= 1.1 && currentY <= 2.95) {
      return { allowed: true, y: 1.96 };
    }
    return { allowed: false, y: currentY };
  }

  // Flight 1 (Left lane x < 3.96): climbs from y=0 at z=+0.60 to y=1.96 at z=-1.25
  if (x < 3.96) {
    if (currentY > 2.8) {
      // On rooftop, prevent falling down through Flight 1 opening
      return { allowed: false, y: currentY };
    }
    const t = Math.max(0, Math.min(1, (0.6 - z) / (0.6 - -1.25)));
    return { allowed: true, y: t * 1.96 };
  }

  // Flight 2 (Right lane x >= 3.96): climbs from y=1.96 at z=-1.25 to y=3.92 at z=+0.60
  if (currentY < 1.2) {
    // At ground floor, don't clip through underside of Flight 2
    return { allowed: false, y: currentY };
  }
  const t = Math.max(0, Math.min(1, (z - -1.25) / (0.6 - -1.25)));
  return { allowed: true, y: 1.96 + t * 1.96 };
}
