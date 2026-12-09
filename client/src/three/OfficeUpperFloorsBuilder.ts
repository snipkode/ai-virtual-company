import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FLOOR_HEIGHT } from './OfficeStairElevatorBuilder';
import {
  createBoardroomScreenTexture,
  createCarpetMaps,
  createWhiteboardTexture,
  createWoodGrainTexture,
} from './OfficeTextures';

export interface UpperFloorsResult {
  upperFloorsGroup: THREE.Group;
  floorSlabs: THREE.Mesh[];
  textures: THREE.Texture[];
  setUpperRoofMode: (mode: 'full' | 'glass' | 'open') => void;
}

export function buildUpperFloorsHD(
  scene: THREE.Scene,
  anisotropy: number
): UpperFloorsResult {
  const textures: THREE.Texture[] = [];
  const floorSlabs: THREE.Mesh[] = [];
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const carpetMaps = createCarpetMaps(anisotropy);
  trackTex(carpetMaps.map);
  trackTex(carpetMaps.bumpMap);
  const walnutTex = trackTex(createWoodGrainTexture('#4b2e1e', '#26140c', anisotropy, 2, 1));
  const screenTex = trackTex(createBoardroomScreenTexture(anisotropy));
  const boardTex = trackTex(createWhiteboardTexture(anisotropy));

  const upperFloorsGroup = new THREE.Group();

  const solidFloorMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    map: carpetMaps.map,
    bumpMap: carpetMaps.bumpMap,
    bumpScale: 0.015,
    roughness: 0.78,
    metalness: 0.1,
  });
  const glassFloorMat = new THREE.MeshPhysicalMaterial({
    color: '#0c4a6e',
    transparent: true,
    opacity: 0.18,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const curtainGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#7dd3fc',
    transparent: true,
    opacity: 0.19,
    depthWrite: false,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.84,
    roughness: 0.25,
    envMapIntensity: 1.25,
  });
  const spandrelMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.65,
    roughness: 0.35,
  });
  const glassRailMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.32,
    roughness: 0.05,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const ceilingLightMat = new THREE.MeshStandardMaterial({
    color: '#f0f9ff',
    emissive: '#bae6fd',
    emissiveIntensity: 1.2,
  });

  // 6 Non-overlapping Floor Slabs per upper story (matching Atrium & Stairwell/Elevator cutouts)
  const slabDefs: Array<{ x: number; z: number; w: number; d: number }> = [
    { x: -12.05, z: 0, w: 16.5, d: 28.6 },
    { x: 13.35, z: 0, w: 13.9, d: 28.6 },
    { x: 1.3, z: -13.4, w: 10.2, d: 1.8 },
    { x: -0.4, z: 5.9, w: 6.8, d: 16.8 },
    { x: 4.7, z: -2.3, w: 3.4, d: 0.4 },
    { x: 4.7, z: 7.475, w: 3.4, d: 13.65 },
  ];

  // Build 2F (floor=1, y=3.6), 3F (floor=2, y=7.2), 4F (floor=3, y=10.8)
  for (let floor = 1; floor <= 3; floor++) {
    const yBase = floor * FLOOR_HEIGHT;
    const floorGroup = new THREE.Group();

    // 1. Structural Floor Slabs
    for (const s of slabDefs) {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(s.w, 0.24, s.d),
        solidFloorMat
      );
      slab.position.set(s.x, yBase - 0.12, s.z);
      slab.castShadow = true;
      slab.receiveShadow = true;
      floorGroup.add(slab);
      floorSlabs.push(slab);
    }

    // 2. Exterior Spandrel Band + Floor-Line LED Trim + Curtain Glass Walls
    const spandrelDefs: Array<[number, number, number, number]> = [
      [0, -14.1, 40.4, 0.28],
      [0, 14.1, 40.4, 0.28],
      [-20.1, 0, 0.28, 28.4],
      [20.1, 0, 0.28, 28.4],
    ];
    const ledColor = floor === 3 ? '#f59e0b' : '#38bdf8';
    const floorLedMat = new THREE.MeshBasicMaterial({ color: ledColor });

    for (const [sx, sz, sw, sd] of spandrelDefs) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.34, sd), spandrelMat);
      band.position.set(sx, yBase - 0.1, sz);
      floorGroup.add(band);

      const led = new THREE.Mesh(
        new THREE.BoxGeometry(sw + 0.04, 0.04, sd + 0.04),
        floorLedMat
      );
      led.position.set(sx, yBase - 0.12, sz);
      floorGroup.add(led);

      // Curtain glass wall spanning yBase -> yBase + 3.36
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(sw > sd ? sw - 0.2 : 0.06, 3.28, sd > sw ? sd - 0.2 : 0.06),
        curtainGlassMat
      );
      glass.position.set(sx, yBase + 1.72, sz);
      floorGroup.add(glass);
    }

    // Vertical Exterior Curtain-Wall Mullions
    for (let x = -18; x <= 18; x += 3) {
      for (const zSign of [-1, 1]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.6, 0.16), frameMat);
        mullion.position.set(x, yBase + 1.8, zSign * 14.2);
        floorGroup.add(mullion);
      }
    }
    for (let z = -12; z <= 12; z += 3.5) {
      for (const xSign of [-1, 1]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 0.14), frameMat);
        mullion.position.set(xSign * 20.2, yBase + 1.8, z);
        floorGroup.add(mullion);
      }
    }

    // Corner Structural Columns
    for (const [cx, cz] of [
      [-19.85, -13.85],
      [19.85, -13.85],
      [-19.85, 13.85],
      [19.85, 13.85],
    ]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 0.42), spandrelMat);
      col.position.set(cx, yBase + 1.8, cz);
      floorGroup.add(col);
    }

    // 3. Central 4-Story Atrium Glass Balustrade + Stairwell Drop Guard
    for (const [rx, rz, rw, rd] of [
      [1.3, -12.5, 10.2, 0.05],
      [1.3, -2.5, 10.2, 0.05],
      [-3.8, -7.5, 0.05, 10.0],
      [6.4, -7.5, 0.05, 10.0],
      [3.5, 0.66, 0.95, 0.05], // Stairwell Flight 1 safety glass guard
    ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, 1.0, rd), glassRailMat);
      rail.position.set(rx, yBase + 0.5, rz);
      floorGroup.add(rail);
    }

    // 4. Suspended Ceiling LED Linear Lights on each upper floor
    for (const [fx, fz, len] of [
      [-12, -8, 7],
      [-9, 7, 10],
      [11, 7, 6],
      [12, -8, 6],
    ]) {
      const fix = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.22), ceilingLightMat);
      fix.position.set(fx, yBase + 3.24, fz);
      floorGroup.add(fix);
    }

    // ==========================================================
    // 5. FLOOR-SPECIFIC FURNISHED INTERIORS
    // ==========================================================
    if (floor === 1) {
      // 2F: R&D Innovation Lab, Motion Studio & GPU Annex
      populateFloor2(floorGroup, yBase, walnutTex, frameMat, screenTex, boardTex);
    } else if (floor === 2) {
      // 3F: Client Briefing Theater, War Room & Broadcast Studio
      populateFloor3(floorGroup, yBase, walnutTex, frameMat, screenTex);
    } else {
      // 4F: VIP Penthouse Lounge, Wellness/Billiards & Sky Bistro
      populateFloor4(floorGroup, yBase, walnutTex, frameMat);
    }

    upperFloorsGroup.add(floorGroup);
  }

  scene.add(upperFloorsGroup);

  const setUpperRoofMode = (mode: 'full' | 'glass' | 'open'): void => {
    if (mode === 'open') {
      upperFloorsGroup.visible = false;
      return;
    }
    upperFloorsGroup.visible = true;
    const isGlass = mode === 'glass';
    for (const slab of floorSlabs) {
      slab.material = isGlass ? glassFloorMat : solidFloorMat;
      slab.castShadow = !isGlass;
    }
  };

  setUpperRoofMode('full');

  return {
    upperFloorsGroup,
    floorSlabs,
    textures,
    setUpperRoofMode,
  };
}

function addSimpleChair(
  group: THREE.Group,
  x: number,
  y0: number,
  z: number,
  rotY: number,
  seatMat: THREE.Material,
  frameMat: THREE.Material
): void {
  const ch = new THREE.Group();
  ch.position.set(x, y0, z);
  ch.rotation.y = rotY;

  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.07, 0.46, 2, 0.02), seatMat);
  seat.position.y = 0.45;
  const back = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.44, 0.06, 2, 0.02), seatMat);
  back.position.set(0, 0.71, -0.2);
  back.rotation.x = -0.08;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.38, 10), frameMat);
  stem.position.y = 0.22;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 14), frameMat);
  base.position.y = 0.02;
  ch.add(seat, back, stem, base);
  group.add(ch);
}

function populateFloor2(
  group: THREE.Group,
  y0: number,
  walnutTex: THREE.Texture,
  frameMat: THREE.Material,
  screenTex: THREE.Texture,
  boardTex: THREE.Texture
): void {
  const labTopMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35 });
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
  const chairMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.68 });
  const kbMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 });

  // West Wing: R&D Research & Robotics Lab
  for (const lz of [-10.0, -6.0]) {
    const bench = new THREE.Mesh(new RoundedBoxGeometry(5.6, 0.08, 1.3, 2, 0.02), labTopMat);
    bench.position.set(-12.2, y0 + 0.78, lz);
    group.add(bench);

    for (const lx of [-14.6, -9.8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.74, 1.1), frameMat);
      leg.position.set(lx, y0 + 0.37, lz);
      group.add(leg);
    }

    for (const mx of [-14.0, -12.2, -10.4]) {
      const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.44, 0.04, 2, 0.01), frameMat);
      bezel.position.set(mx, y0 + 1.08, lz - 0.18);
      const mon = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.38), screenMat);
      mon.position.set(mx, y0 + 1.08, lz - 0.155);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.24, 10), frameMat);
      stand.position.set(mx, y0 + 0.9, lz - 0.18);
      const kb = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.018, 0.13, 2, 0.004), kbMat);
      kb.position.set(mx, y0 + 0.83, lz + 0.16);
      group.add(bezel, mon, stand, kb);

      addSimpleChair(group, mx, y0, lz + 0.95, Math.PI, chairMat, frameMat);
    }
  }

  // South Wing: UX & Motion Design Studio
  const studioTable = new THREE.Mesh(
    new RoundedBoxGeometry(7.2, 0.09, 1.8, 2, 0.03),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.35 })
  );
  studioTable.position.set(-9.5, y0 + 0.78, 7.2);
  group.add(studioTable);
  for (const sx of [-12.2, -9.5, -6.8]) {
    addSimpleChair(group, sx, y0, 8.65, Math.PI, chairMat, frameMat);
    addSimpleChair(group, sx, y0, 5.75, 0, chairMat, frameMat);
  }

  const wallDisplayFrame = new THREE.Mesh(
    new RoundedBoxGeometry(0.14, 1.95, 4.4, 2, 0.02),
    frameMat
  );
  wallDisplayFrame.position.set(-19.65, y0 + 1.85, 7.2);
  const wallDisplay = new THREE.Mesh(
    new THREE.PlaneGeometry(4.15, 1.72),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  wallDisplay.rotation.y = Math.PI / 2;
  wallDisplay.position.set(-19.56, y0 + 1.85, 7.2);
  group.add(wallDisplayFrame, wallDisplay);

  // East Wing: Quantum & GPU Compute Annex Racks
  const rackMat = new THREE.MeshStandardMaterial({ color: '#090d16', metalness: 0.75, roughness: 0.35 });
  const rackLedMat = new THREE.MeshBasicMaterial({ color: '#a855f7' });
  for (const [rx, rz] of [
    [10.5, -10.5],
    [13.5, -10.5],
    [16.5, -10.5],
    [10.5, -6.0],
    [13.5, -6.0],
    [16.5, -6.0],
  ]) {
    const rack = new THREE.Mesh(new RoundedBoxGeometry(1.3, 2.5, 1.0, 2, 0.03), rackMat);
    rack.position.set(rx, y0 + 1.25, rz);
    group.add(rack);

    const led = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.04), rackLedMat);
    led.position.set(rx, y0 + 2.1, rz + 0.52);
    group.add(led);
  }
}

function populateFloor3(
  group: THREE.Group,
  y0: number,
  walnutTex: THREE.Texture,
  frameMat: THREE.Material,
  screenTex: THREE.Texture
): void {
  // West Wing: Client Briefing Theater
  const theaterFrame = new THREE.Mesh(
    new RoundedBoxGeometry(0.14, 2.35, 5.6, 2, 0.03),
    frameMat
  );
  theaterFrame.position.set(-19.55, y0 + 1.85, -8.0);
  const theaterScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(5.3, 2.08),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  theaterScreen.rotation.y = Math.PI / 2;
  theaterScreen.position.set(-19.46, y0 + 1.85, -8.0);
  group.add(theaterFrame, theaterScreen);

  const seatMat = new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.78 });
  const riserMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.85 });
  for (let row = 0; row < 3; row++) {
    const riser = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16 * (row + 1), 5.2), riserMat);
    riser.position.set(-15.5 + row * 1.9, y0 + 0.08 * (row + 1), -8.0);
    const bench = new THREE.Mesh(new RoundedBoxGeometry(0.85, 0.52, 4.8, 2, 0.08), seatMat);
    bench.position.set(-15.5 + row * 1.9, y0 + 0.26 + row * 0.16, -8.0);
    group.add(riser, bench);
  }

  // South Wing: Autonomous Strategy War Room
  const warTable = new THREE.Mesh(
    new THREE.CylinderGeometry(2.3, 2.1, 0.12, 8),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.3 })
  );
  warTable.position.set(-9.5, y0 + 0.78, 7.2);
  const warPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.85, 0.74, 16),
    frameMat
  );
  warPedestal.position.set(-9.5, y0 + 0.37, 7.2);
  group.add(warTable, warPedestal);

  const holoRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.25, 24),
    new THREE.MeshBasicMaterial({ color: '#22d3ee', side: THREE.DoubleSide })
  );
  holoRing.rotation.x = -Math.PI / 2;
  holoRing.position.set(-9.5, y0 + 0.86, 7.2);
  group.add(holoRing);

  const warChairMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.6 });
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const cx = -9.5 + Math.cos(a) * 2.95;
    const cz = 7.2 + Math.sin(a) * 2.95;
    const faceAngle = Math.atan2(-9.5 - cx, 7.2 - cz);
    addSimpleChair(group, cx, y0, cz, faceAngle, warChairMat, frameMat);
  }

  // East Wing: Media Podcast & Broadcast Studio
  const studioTable = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 0.9, 0.09, 24),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.35 })
  );
  studioTable.position.set(13.2, y0 + 0.78, 7.2);
  const studioLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 0.74, 16), frameMat);
  studioLeg.position.set(13.2, y0 + 0.37, 7.2);
  group.add(studioTable, studioLeg);

  // Podcast mics & chairs around circular table
  const micMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.2 });
  for (let m = 0; m < 3; m++) {
    const a = (Math.PI * 2 * m) / 3;
    const mx = 13.2 + Math.cos(a) * 0.75;
    const mz = 7.2 + Math.sin(a) * 0.75;
    const micStand = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.32, 8), micMat);
    micStand.position.set(mx, y0 + 0.98, mz);
    const micCapsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.06, 6, 10), micMat);
    micCapsule.position.set(mx, y0 + 1.16, mz);
    group.add(micStand, micCapsule);

    const cx = 13.2 + Math.cos(a) * 1.55;
    const cz = 7.2 + Math.sin(a) * 1.55;
    addSimpleChair(group, cx, y0, cz, Math.atan2(13.2 - cx, 7.2 - cz), warChairMat, frameMat);
  }

  // Acoustic Foam Panels + Framed ON AIR Sign on East Wall
  const acousticMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.95 });
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.55), acousticMat);
      panel.position.set(19.65, y0 + 1.15 + r * 0.65, 6.2 + c * 0.65);
      group.add(panel);
    }
  }
  const onAirBox = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.52, 1.9, 2, 0.02), frameMat);
  onAirBox.position.set(19.6, y0 + 2.45, 7.2);
  const onAir = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.36, 1.72),
    new THREE.MeshBasicMaterial({ color: '#ef4444' })
  );
  onAir.position.set(19.52, y0 + 2.45, 7.2);
  group.add(onAirBox, onAir);
}

function populateFloor4(
  group: THREE.Group,
  y0: number,
  walnutTex: THREE.Texture,
  frameMat: THREE.Material
): void {
  // West Wing: VIP Penthouse Executive Lounge
  const areaRug = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.02, 4.6),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.92 })
  );
  areaRug.position.set(-12.5, y0 + 0.02, -8.8);
  group.add(areaRug);

  const sofaMat = new THREE.MeshPhysicalMaterial({
    color: '#0f766e',
    roughness: 0.84,
    sheen: 0.45,
    sheenRoughness: 0.8,
  });
  const lSofa1 = new THREE.Mesh(new RoundedBoxGeometry(4.4, 0.52, 1.15, 2, 0.08), sofaMat);
  lSofa1.position.set(-12.2, y0 + 0.28, -10.8);
  const lSofa2 = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.52, 3.6, 2, 0.08), sofaMat);
  lSofa2.position.set(-14.6, y0 + 0.28, -9.2);
  group.add(lSofa1, lSofa2);

  const pillowMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.85 });
  for (const [px, pz] of [
    [-13.6, -10.6],
    [-11.2, -10.6],
    [-14.4, -8.2],
  ]) {
    const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.32, 0.16, 2, 0.05), pillowMat);
    pillow.position.set(px, y0 + 0.62, pz);
    group.add(pillow);
  }

  const vipTable = new THREE.Mesh(
    new RoundedBoxGeometry(2.2, 0.08, 1.2, 2, 0.03),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.25 })
  );
  vipTable.position.set(-11.8, y0 + 0.44, -8.2);
  const vipLegs = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 0.7), frameMat);
  vipLegs.position.set(-11.8, y0 + 0.2, -8.2);
  group.add(vipTable, vipLegs);

  // South Wing: Wellness Gym & Billiard Table with Balls, Cues & Overhead Lamp
  const poolBase = new THREE.Mesh(
    new RoundedBoxGeometry(2.8, 0.78, 1.55, 2, 0.04),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.35 })
  );
  poolBase.position.set(-11.5, y0 + 0.4, 7.4);
  const poolFelt = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.04, 1.28),
    new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.85 })
  );
  poolFelt.position.set(-11.5, y0 + 0.81, 7.4);
  group.add(poolBase, poolFelt);

  const ballColors = ['#facc15', '#2563eb', '#ef4444', '#7c3aed', '#f97316', '#09090b'];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col <= row; col++) {
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 10, 10),
        new THREE.MeshStandardMaterial({
          color: ballColors[(row + col) % ballColors.length],
          roughness: 0.15,
          metalness: 0.1,
        })
      );
      ball.position.set(-11.9 + row * 0.06, y0 + 0.86, 7.4 + (col - row * 0.5) * 0.066);
      group.add(ball);
    }
  }
  const cueBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.12 })
  );
  cueBall.position.set(-10.8, y0 + 0.86, 7.4);
  group.add(cueBall);

  const poolLamp = new THREE.Mesh(
    new RoundedBoxGeometry(1.9, 0.14, 0.42, 2, 0.02),
    new THREE.MeshStandardMaterial({
      color: '#065f46',
      emissive: '#fef3c7',
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  poolLamp.position.set(-11.5, y0 + 2.35, 7.4);
  group.add(poolLamp);

  for (let i = 0; i < 3; i++) {
    const treadmill = new THREE.Mesh(
      new RoundedBoxGeometry(0.85, 0.18, 1.85, 2, 0.03),
      frameMat
    );
    treadmill.position.set(-6.5 + i * 1.45, y0 + 0.1, 7.4);
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.02, 1.55),
      new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.9 })
    );
    belt.position.set(-6.5 + i * 1.45, y0 + 0.2, 7.45);
    const consolePost = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.14), frameMat);
    consolePost.position.set(-6.5 + i * 1.45, y0 + 0.65, 6.6);
    group.add(treadmill, belt, consolePost);
  }

  // East Wing: Sky Dining Bistro with Chairs & Table Settings
  const bistroTopMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.28 });
  const bistroChairMat = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.65 });
  const plateMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.2 });
  for (const [bx, bz] of [
    [11.2, 5.6],
    [15.2, 5.6],
    [11.2, 9.2],
    [15.2, 9.2],
  ]) {
    const bTable = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.06, 20), bistroTopMat);
    bTable.position.set(bx, y0 + 0.76, bz);
    const bLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.28, 0.74, 12), frameMat);
    bLeg.position.set(bx, y0 + 0.37, bz);
    group.add(bTable, bLeg);

    for (const side of [-1, 1]) {
      addSimpleChair(
        group,
        bx + side * 0.95,
        y0,
        bz,
        side < 0 ? Math.PI / 2 : -Math.PI / 2,
        bistroChairMat,
        frameMat
      );
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.02, 14), plateMat);
      plate.position.set(bx + side * 0.36, y0 + 0.8, bz);
      group.add(plate);
    }
  }
}
