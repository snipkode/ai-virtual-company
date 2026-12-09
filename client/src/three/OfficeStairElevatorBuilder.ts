import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createWoodGrainTexture } from './OfficeTextures';

export const FLOOR_HEIGHT = 3.6;
export const NUM_FLOORS = 4;
export const ROOFTOP_FLOOR_Y = FLOOR_HEIGHT * NUM_FLOORS; // 14.4m
export const FLOOR_ELEVATIONS = [0, 3.6, 7.2, 10.8, 14.4] as const;
export const FLOOR_LABELS = ['1F', '2F', '3F', '4F', 'RF'] as const;

export const ELEVATOR_BOUNDS = {
  cx: 5.65,
  cz: -0.7,
  halfW: 0.68,
  halfD: 0.72,
} as const;

export interface StairElevatorResult {
  cabGroup: THREE.Group;
  cabFloorLed: THREE.Mesh;
  cabFloorButtons: THREE.Mesh[];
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
  // 1. 4-STORY STACKED SWITCHBACK STAIRCASE (1F -> 2F -> 3F -> 4F -> Rooftop)
  // ==========================================================
  const numSteps = 8;
  const zStart = 0.6;
  const zEnd = -1.25;
  const stepDepth = (zStart - zEnd) / numSteps;
  const halfFloor = FLOOR_HEIGHT / 2; // 1.8m
  const stepRise = halfFloor / numSteps; // 0.225m
  const flightLen = Math.hypot(zStart - zEnd, halfFloor);
  const flightPitch = Math.atan2(halfFloor, zStart - zEnd);

  // Continuous Vertical Stairwell Support Columns & Center Spine (0 -> 14.4m)
  for (const cx of [3.12, 3.96, 4.8]) {
    const col = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, ROOFTOP_FLOOR_Y + 0.8, 0.06),
      steelMat
    );
    col.position.set(cx, (ROOFTOP_FLOOR_Y + 0.8) / 2, -1.94);
    coreGroup.add(col);
  }
  const centerSpine = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, ROOFTOP_FLOOR_Y + 0.8, 0.05),
    steelMat
  );
  centerSpine.position.set(3.96, (ROOFTOP_FLOOR_Y + 0.8) / 2, -1.25);
  coreGroup.add(centerSpine);

  for (let floor = 0; floor < NUM_FLOORS; floor++) {
    const y0 = floor * FLOOR_HEIGHT;

    // Flight 1 Treads (y0 -> y0 + 1.8)
    for (let i = 0; i < numSteps; i++) {
      const ty = y0 + (i + 0.5) * stepRise;
      const tz = zStart - (i + 0.5) * stepDepth;
      const tread = new THREE.Mesh(
        new RoundedBoxGeometry(0.82, 0.055, stepDepth + 0.03, 2, 0.012),
        treadMat
      );
      tread.position.set(3.52, ty, tz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      coreGroup.add(tread);

      const stepLed = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.01, 0.014), glowMat);
      stepLed.position.set(3.52, ty + 0.024, tz + stepDepth * 0.48);
      coreGroup.add(stepLed);
    }

    for (const sx of [3.12, 3.92]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, flightLen), steelMat);
      stringer.position.set(sx, y0 + halfFloor * 0.48, (zStart + zEnd) / 2);
      stringer.rotation.x = flightPitch;
      coreGroup.add(stringer);
    }

    // Mid-Landing (Bordes) at y0 + 1.8
    const landing = new THREE.Mesh(
      new RoundedBoxGeometry(1.74, 0.12, 0.74, 2, 0.02),
      steelMat
    );
    landing.position.set(3.96, y0 + halfFloor - 0.05, -1.62);
    landing.receiveShadow = true;
    coreGroup.add(landing);

    const landingWood = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.028, 0.68), treadMat);
    landingWood.position.set(3.96, y0 + halfFloor + 0.015, -1.62);
    coreGroup.add(landingWood);

    // Flight 2 Treads (y0 + 1.8 -> y0 + 3.6)
    for (let i = 0; i < numSteps; i++) {
      const ty = y0 + halfFloor + (i + 0.5) * stepRise;
      const tz = zEnd + (i + 0.5) * stepDepth;
      const tread = new THREE.Mesh(
        new RoundedBoxGeometry(0.82, 0.055, stepDepth + 0.03, 2, 0.012),
        treadMat
      );
      tread.position.set(4.4, ty, tz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      coreGroup.add(tread);

      const stepLed = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.01, 0.014), glowMat);
      stepLed.position.set(4.4, ty + 0.024, tz - stepDepth * 0.48);
      coreGroup.add(stepLed);
    }

    for (const sx of [4.0, 4.8]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, flightLen), steelMat);
      stringer.position.set(sx, y0 + halfFloor + halfFloor * 0.48, (zStart + zEnd) / 2);
      stringer.rotation.x = -flightPitch;
      coreGroup.add(stringer);
    }

    // Handrails & Bordes Glass Guard
    const rail1 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, flightLen, 8), railMat);
    rail1.position.set(3.12, y0 + halfFloor * 0.96, (zStart + zEnd) / 2);
    rail1.rotation.x = Math.PI / 2 - flightPitch;
    coreGroup.add(rail1);

    const rail2 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, flightLen, 8), railMat);
    rail2.position.set(4.8, y0 + halfFloor * 1.96, (zStart + zEnd) / 2);
    rail2.rotation.x = Math.PI / 2 + flightPitch;
    coreGroup.add(rail2);

    const bordesRail = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.88, 0.04), glassMat);
    bordesRail.position.set(3.96, y0 + halfFloor + 0.46, -1.96);
    coreGroup.add(bordesRail);
  }

  // ==========================================================
  // 2. 4-STORY PANORAMIC GLASS ELEVATOR SHAFT (y = 0 .. 16.7m)
  // ==========================================================
  const ex = ELEVATOR_BOUNDS.cx;
  const ez = ELEVATOR_BOUNDS.cz;
  const hw = ELEVATOR_BOUNDS.halfW;
  const hd = ELEVATOR_BOUNDS.halfD;
  const shaftH = ROOFTOP_FLOOR_Y + 2.3; // 16.7m

  for (const cx of [ex - hw, ex + hw]) {
    for (const cz of [ez - hd, ez + hd]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.09, shaftH, 0.09), steelMat);
      col.position.set(cx, shaftH / 2, cz);
      col.castShadow = true;
      coreGroup.add(col);
    }
  }

  const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, shaftH), glassMat);
  backGlass.position.set(ex, shaftH / 2, ez - hd);
  coreGroup.add(backGlass);

  for (const sx of [ex - hw, ex + hw]) {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(hd * 2, shaftH), glassMat);
    sideGlass.rotation.y = Math.PI / 2;
    sideGlass.position.set(sx, shaftH / 2, ez);
    coreGroup.add(sideGlass);
  }

  // Front fascia dividers between doors on 1F, 2F, 3F, 4F, RF
  for (let f = 0; f < NUM_FLOORS; f++) {
    const fy = f * FLOOR_HEIGHT;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 1.35, 0.08), steelMat);
    fascia.position.set(ex, fy + 2.925, ez + hd);
    coreGroup.add(fascia);
  }

  // Elevator Call Panels at every floor (1F..RF)
  for (const fy of FLOOR_ELEVATIONS) {
    const py = fy + 1.22;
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

  const cabBack = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.76, 2.08), glassMat);
  cabBack.position.set(0, 1.1, -hd * 0.88);
  cabGroup.add(cabBack);

  for (const side of [-1, 1]) {
    const cabSide = new THREE.Mesh(new THREE.PlaneGeometry(hd * 1.76, 2.08), glassMat);
    cabSide.rotation.y = Math.PI / 2;
    cabSide.position.set(side * hw * 0.88, 1.1, 0);
    cabGroup.add(cabSide);
  }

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

  // Interior 5-Floor Elevator Button Panel (1F, 2F, 3F, 4F, RF) mounted inside cab frame
  const interiorPanel = new THREE.Mesh(
    new RoundedBoxGeometry(0.11, 0.36, 0.035, 2, 0.008),
    steelMat
  );
  interiorPanel.position.set(hw * 0.78, 1.24, hd * 0.78);
  interiorPanel.rotation.y = -Math.PI * 0.25;
  cabGroup.add(interiorPanel);

  const cabFloorButtons: THREE.Mesh[] = [];
  for (let b = 0; b < FLOOR_ELEVATIONS.length; b++) {
    const btnMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.014, 14),
      new THREE.MeshBasicMaterial({ color: b === 0 ? '#22d3ee' : '#334155' })
    );
    btnMesh.rotation.x = Math.PI / 2;
    btnMesh.position.set(hw * 0.76, 1.12 + b * 0.056, hd * 0.76);
    btnMesh.rotation.y = -Math.PI * 0.25;
    cabGroup.add(btnMesh);
    cabFloorButtons.push(btnMesh);
  }

  coreGroup.add(cabGroup);
  scene.add(coreGroup);

  return {
    cabGroup,
    cabFloorLed,
    cabFloorButtons,
    doorLeft,
    doorRight,
    textures,
  };
}

/**
 * Multi-story staircase elevation resolver across 1F (0) -> 2F (3.6) -> 3F (7.2) -> 4F (10.8) -> Rooftop (14.4).
 */
export function resolveStaircaseElevation(
  x: number,
  z: number,
  currentY: number
): { allowed: boolean; y: number } {
  const nearestFloorY =
    Math.max(0, Math.min(NUM_FLOORS, Math.round(currentY / FLOOR_HEIGHT))) *
    FLOOR_HEIGHT;

  const inStairX = x >= 3.04 && x <= 4.86;
  const inStairZ = z >= -2.02 && z <= 0.72;
  if (!inStairX || !inStairZ) {
    return { allowed: true, y: nearestFloorY };
  }

  const half = FLOOR_HEIGHT / 2; // 1.8m

  // Mid-landing (Bordes) at north end of stairwell
  if (z <= -1.25) {
    const k = Math.max(0, Math.min(NUM_FLOORS - 1, Math.floor(currentY / FLOOR_HEIGHT)));
    const targetY = k * FLOOR_HEIGHT + half;
    if (Math.abs(currentY - targetY) < 0.95) {
      return { allowed: true, y: targetY };
    }
    return { allowed: false, y: currentY };
  }

  // Flight 1 (Left lane x < 3.96): climbs y0 -> y0 + 1.8m
  if (x < 3.96) {
    const k = Math.floor((currentY + 0.45) / FLOOR_HEIGHT);
    if (k < 0 || k >= NUM_FLOORS) {
      return { allowed: false, y: currentY };
    }
    const t = Math.max(0, Math.min(1, (0.6 - z) / (0.6 - -1.25)));
    const expectedY = k * FLOOR_HEIGHT + t * half;
    if (Math.abs(currentY - expectedY) < 0.95) {
      return { allowed: true, y: expectedY };
    }
    return { allowed: false, y: currentY };
  }

  // Flight 2 (Right lane x >= 3.96): climbs y0 + 1.8m -> y0 + 3.6m
  const k = Math.floor((currentY - 0.5) / FLOOR_HEIGHT);
  if (k < 0 || k >= NUM_FLOORS) {
    return { allowed: false, y: currentY };
  }
  const t = Math.max(0, Math.min(1, (z - -1.25) / (0.6 - -1.25)));
  const expectedY = k * FLOOR_HEIGHT + half + t * half;
  if (Math.abs(currentY - expectedY) < 0.95) {
    return { allowed: true, y: expectedY };
  }
  return { allowed: false, y: currentY };
}
