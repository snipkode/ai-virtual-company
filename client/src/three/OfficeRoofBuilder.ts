import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createWoodGrainTexture } from './OfficeTextures';

export type RoofMode = 'full' | 'glass' | 'open';

export interface RoofBuildResult {
  roofGroup: THREE.Group;
  fanRotors: THREE.Group[];
  heliGroup: THREE.Group;
  heliMainRotor: THREE.Group;
  heliTailRotor: THREE.Group;
  beaconLeds: THREE.Mesh[];
  windsock: THREE.Group;
  textures: THREE.Texture[];
  setRoofMode: (mode: RoofMode) => void;
}

function createHelipadTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b2434';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 1800; i++) {
    ctx.fillRect((i * 73) % size, (i * 137) % size, 3, 3);
  }

  const cx = size / 2;
  const cy = size / 2;

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 22;
  ctx.setLineDash([48, 28]);
  ctx.beginPath();
  ctx.arc(cx, cy, 435, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, 330, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(cx - 145, cy - 175, 62, 350);
  ctx.fillRect(cx + 83, cy - 175, 62, 350);
  ctx.fillRect(cx - 145, cy - 31, 290, 62);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 42px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AVC-HQ · 4.5T', cx, cy + 255);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createSolarTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#0c1e4a');
  grad.addColorStop(1, '#172554');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 1;
  for (let x = 16; x < 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createRooftopConcreteTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252f42';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 128) {
    for (let x = 0; x < size; x += 128) {
      ctx.fillStyle = ((x + y) / 128) % 2 === 0 ? '#2b364a' : '#232d3f';
      ctx.fillRect(x + 3, y + 3, 122, 122);
      ctx.strokeStyle = '#141c2b';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, 128, 128);
    }
  }

  // Subtle concrete micro-grain
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 900; i++) {
    ctx.fillRect((i * 89) % size, (i * 151) % size, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createHqSignTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#040b18');
  grad.addColorStop(0.5, '#0b1930');
  grad.addColorStop(1, '#040b18');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 192);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 1008, 176);

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(82, 96, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 54px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI VIRTUAL COMPANY', 124, 78);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('AUTONOMOUS HQ // 24/7 TELEMETRY & CLOUD CORE', 126, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function buildOfficeRoofAndFacadeHD(
  scene: THREE.Scene,
  anisotropy: number
): RoofBuildResult {
  const textures: THREE.Texture[] = [];
  const fanRotors: THREE.Group[] = [];
  const beaconLeds: THREE.Mesh[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const roofMembraneTex = trackTex(createRooftopConcreteTexture(anisotropy));
  const helipadTex = trackTex(createHelipadTexture(anisotropy));
  const solarTex = trackTex(createSolarTexture(anisotropy));
  const teakTex = trackTex(createWoodGrainTexture('#6d4427', '#3f2412', anisotropy, 3, 2));
  const signTex = trackTex(createHqSignTexture(anisotropy));

  // Exterior Architectural Facade Details
  const facadeGroup = new THREE.Group();
  const finMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.78,
    roughness: 0.28,
  });
  const extGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.26,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  for (let x = -18; x <= 18; x += 3) {
    for (const zSign of [-1, 1]) {
      if (zSign === 1 && Math.abs(x) < 2) continue;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.65, 0.16), finMat);
      fin.position.set(x, 1.825, zSign * 14.24);
      facadeGroup.add(fin);
    }
  }
  for (let z = -12; z <= 12; z += 3.5) {
    for (const xSign of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.65, 0.14), finMat);
      fin.position.set(xSign * 20.24, 1.825, z);
      facadeGroup.add(fin);
    }
  }

  // Main South Entrance Glass Canopy
  const canopyGlass = new THREE.Mesh(
    new RoundedBoxGeometry(4.6, 0.08, 1.8, 2, 0.02),
    extGlassMat
  );
  canopyGlass.position.set(0, 3.05, 14.95);
  facadeGroup.add(canopyGlass);

  const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.1, 0.12), finMat);
  canopyFrame.position.set(0, 3.05, 15.85);
  facadeGroup.add(canopyFrame);

  for (const sx of [-1.9, 1.9]) {
    const tieRod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 8), finMat);
    tieRod.rotation.x = Math.PI * 0.28;
    tieRod.position.set(sx, 3.45, 14.9);
    facadeGroup.add(tieRod);
  }
  scene.add(facadeGroup);

  // ==========================================================
  // FULL ROOF + WALKABLE REAL ROOFTOP ASSEMBLY
  // ==========================================================
  const roofGroup = new THREE.Group();

  const solidSlabMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    map: roofMembraneTex,
    roughness: 0.72,
    metalness: 0.14,
  });
  const glassSlabMat = new THREE.MeshPhysicalMaterial({
    color: '#0c4a6e',
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const ceilingUnderMat = new THREE.MeshStandardMaterial({
    color: '#131c2e',
    roughness: 0.85,
    metalness: 0.12,
  });
  const metalTrimMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    metalness: 0.84,
    roughness: 0.24,
    envMapIntensity: 1.3,
  });
  const chromeRailMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.9,
    roughness: 0.18,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    color: '#182336',
    roughness: 0.52,
    metalness: 0.35,
  });
  const skylineLedMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    emissive: '#38bdf8',
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  // 6 Non-overlapping Roof Slabs leaving openings for:
  // 1) Central Skylight Atrium: x in [-3.8, 6.4], z in [-12.5, -2.5]
  // 2) Stairwell & Elevator Shaft: x in [3.0, 6.4], z in [-2.1, 0.65]
  const slabDefs: Array<{ x: number; z: number; w: number; d: number }> = [
    { x: -12.05, z: 0, w: 16.5, d: 28.6 }, // West Wing
    { x: 13.35, z: 0, w: 13.9, d: 28.6 }, // East Wing
    { x: 1.3, z: -13.4, w: 10.2, d: 1.8 }, // North of Skylight
    { x: -0.4, z: 5.9, w: 6.8, d: 16.8 }, // South-Center West of Stairwell
    { x: 4.7, z: -2.3, w: 3.4, d: 0.4 }, // Narrow bridge between Skylight & Shaft
    { x: 4.7, z: 7.475, w: 3.4, d: 13.65 }, // South of Stairwell/Elevator
  ];

  const roofSlabMeshes: THREE.Mesh[] = [];
  const ceilingDetailsGroup = new THREE.Group();

  for (const s of slabDefs) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(s.w, 0.26, s.d), solidSlabMat);
    slab.position.set(s.x, 3.79, s.z);
    slab.castShadow = true;
    slab.receiveShadow = true;
    roofGroup.add(slab);
    roofSlabMeshes.push(slab);

    const ceilingTile = new THREE.Mesh(
      new THREE.PlaneGeometry(s.w - 0.08, s.d - 0.08),
      ceilingUnderMat
    );
    ceilingTile.rotation.x = Math.PI / 2;
    ceilingTile.position.set(s.x, 3.655, s.z);
    ceilingDetailsGroup.add(ceilingTile);
  }

  // Interior Architectural Ceiling Steel Beams & Brushed HVAC Ducts
  const ductMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    metalness: 0.75,
    roughness: 0.35,
  });
  for (const bx of [-15, -9, 10, 16]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 27.6), metalTrimMat);
    beam.position.set(bx, 3.59, 0);
    ceilingDetailsGroup.add(beam);
  }
  const mainDuct = new THREE.Mesh(new THREE.BoxGeometry(36, 0.2, 0.45), ductMat);
  mainDuct.position.set(0, 3.56, -0.35);
  ceilingDetailsGroup.add(mainDuct);
  roofGroup.add(ceilingDetailsGroup);

  // Pitched / Gabled Steel & Glass Skylight Atrium over Boardroom (x=1.3, z=-7.5)
  const skylightGroup = new THREE.Group();
  const curbMat = parapetMat;
  for (const [cx, cz, cw, cd] of [
    [1.3, -12.5, 10.4, 0.25],
    [1.3, -2.5, 10.4, 0.25],
    [-3.8, -7.5, 0.25, 10.0],
    [6.4, -7.5, 0.25, 10.0],
  ]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.34, cd), curbMat);
    curb.position.set(cx, 4.08, cz);
    skylightGroup.add(curb);
  }

  // Sloped glass skylight pitches meeting at central ridge y = 4.95
  const slopeAngle = Math.atan2(0.7, 5.1);
  const slopeWidth = Math.hypot(5.1, 0.7);
  for (const side of [-1, 1]) {
    const pane = new THREE.Mesh(
      new THREE.BoxGeometry(slopeWidth, 0.05, 9.9),
      extGlassMat
    );
    pane.position.set(1.3 + side * 2.55, 4.58, -7.5);
    pane.rotation.z = -side * slopeAngle;
    skylightGroup.add(pane);

    for (const rz of [-12.4, -9.15, -5.85, -2.6]) {
      const rafter = new THREE.Mesh(
        new THREE.BoxGeometry(slopeWidth, 0.1, 0.1),
        metalTrimMat
      );
      rafter.position.set(1.3 + side * 2.55, 4.56, rz);
      rafter.rotation.z = -side * slopeAngle;
      skylightGroup.add(rafter);
    }
  }
  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 10.1), metalTrimMat);
  ridgeBeam.position.set(1.3, 4.94, -7.5);
  skylightGroup.add(ridgeBeam);
  roofGroup.add(skylightGroup);

  // Rooftop Perimeter Parapet Wall + Tubular Stainless Safety Railings
  const parapetDefs: Array<[number, number, number, number]> = [
    [0, -14.15, 40.7, 0.32],
    [0, 14.15, 40.7, 0.32],
    [-20.15, 0, 0.32, 28.6],
    [20.15, 0, 0.32, 28.6],
  ];
  for (const [px, pz, pw, pd] of parapetDefs) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.68, pd), parapetMat);
    wall.position.set(px, 4.26, pz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    roofGroup.add(wall);

    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(pw + 0.08, 0.08, pd + 0.08),
      metalTrimMat
    );
    coping.position.set(px, 4.62, pz);
    roofGroup.add(coping);

    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(pw + 0.04, 0.04, pd + 0.04),
      skylineLedMat
    );
    ledStrip.position.set(px, 4.52, pz);
    roofGroup.add(ledStrip);

    // Top stainless safety rail above parapet
    const safetyRail = new THREE.Mesh(
      new THREE.BoxGeometry(pw > pd ? pw : 0.04, 0.04, pd > pw ? pd : 0.04),
      chromeRailMat
    );
    safetyRail.position.set(px, 4.96, pz);
    roofGroup.add(safetyRail);
  }

  // Rooftop Props & Architecture
  const rooftopPropsGroup = new THREE.Group();

  // ==========================================================
  // 1. REAL ROOFTOP PENTHOUSE LOBBY (Covering Stairwell + Elevator Exit)
  //    x in [2.95..6.45], z in [-2.15..1.45]
  // ==========================================================
  const pentRoof = new THREE.Mesh(
    new RoundedBoxGeometry(4.2, 0.16, 4.3, 2, 0.03),
    metalTrimMat
  );
  pentRoof.position.set(4.7, 6.26, -0.35);
  pentRoof.castShadow = true;
  rooftopPropsGroup.add(pentRoof);

  const pentTrimLed = new THREE.Mesh(
    new THREE.BoxGeometry(4.24, 0.045, 4.34),
    skylineLedMat
  );
  pentTrimLed.position.set(4.7, 6.18, -0.35);
  rooftopPropsGroup.add(pentTrimLed);

  // Penthouse Lobby Corner Posts & Glass Curtain Walls
  for (const px of [3.0, 6.4]) {
    for (const pz of [-2.1, 1.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.34, 0.12), metalTrimMat);
      post.position.set(px, 5.09, pz);
      rooftopPropsGroup.add(post);
    }
  }
  // West, North, East Glass Walls of Penthouse
  const pentWest = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 2.26), extGlassMat);
  pentWest.rotation.y = Math.PI / 2;
  pentWest.position.set(3.0, 5.05, -0.35);
  rooftopPropsGroup.add(pentWest);

  const pentNorth = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.26), extGlassMat);
  pentNorth.position.set(4.7, 5.05, -2.1);
  rooftopPropsGroup.add(pentNorth);

  const pentEast = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 2.26), extGlassMat);
  pentEast.rotation.y = -Math.PI / 2;
  pentEast.position.set(6.4, 5.05, -0.35);
  rooftopPropsGroup.add(pentEast);

  // South Penthouse Entrance Header + Glass Guardrail around Flight 1 stairwell drop
  const pentHeader = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.22, 0.12), metalTrimMat);
  pentHeader.position.set(4.7, 6.1, 1.4);
  rooftopPropsGroup.add(pentHeader);

  const stairGuardGlass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.96, 0.04), extGlassMat);
  stairGuardGlass.position.set(3.5, 4.4, 0.66);
  rooftopPropsGroup.add(stairGuardGlass);

  // ==========================================================
  // 2. PAINTED ROOFTOP SAFETY WALKWAYS (Connecting Penthouse -> Helipad, Solar, Terrace)
  // ==========================================================
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.78,
    metalness: 0.08,
  });
  const stripeMat = new THREE.MeshBasicMaterial({ color: '#eab308' });

  const addWalkway = (cx: number, cz: number, w: number, d: number) => {
    const path = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), walkwayMat);
    path.position.set(cx, 3.93, cz);
    path.receiveShadow = true;
    rooftopPropsGroup.add(path);

    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.022, d));
    const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
    outline.position.set(cx, 3.935, cz);
    rooftopPropsGroup.add(outline);
  };
  // Main East-West Promenade in front of Penthouse (z = 1.9)
  addWalkway(1.5, 1.95, 19.0, 1.35);
  // Path North-West to Helipad
  addWalkway(-6.6, -3.0, 1.35, 10.6);
  // Path South to Sky Garden Entrance
  addWalkway(7.8, 3.5, 1.35, 3.2);

  // ==========================================================
  // 3. ROOFTOP HELIPAD + WINDSOCK MAST (x = -12.4, z = -7.6)
  // ==========================================================
  const helipadBase = new THREE.Mesh(
    new THREE.CylinderGeometry(4.15, 4.35, 0.14, 36),
    metalTrimMat
  );
  helipadBase.position.set(-12.4, 3.99, -7.6);
  helipadBase.receiveShadow = true;
  rooftopPropsGroup.add(helipadBase);

  const helipadSurface = new THREE.Mesh(
    new THREE.CylinderGeometry(3.98, 3.98, 0.04, 36),
    new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.72, metalness: 0.1 })
  );
  helipadSurface.position.set(-12.4, 4.07, -7.6);
  helipadSurface.receiveShadow = true;
  rooftopPropsGroup.add(helipadSurface);

  // Safety Netting Ring around Helipad
  const safetyNet = new THREE.Mesh(
    new THREE.TorusGeometry(4.38, 0.08, 8, 36),
    new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.8 })
  );
  safetyNet.rotation.x = Math.PI / 2;
  safetyNet.position.set(-12.4, 4.04, -7.6);
  rooftopPropsGroup.add(safetyNet);

  const padBeaconMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#f59e0b',
    emissiveIntensity: 1.5,
  });
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 12), padBeaconMat);
    b.position.set(-12.4 + Math.cos(a) * 4.05, 4.08, -7.6 + Math.sin(a) * 4.05);
    rooftopPropsGroup.add(b);
  }

  // Windsock Pole + Animated Windsock Cone
  const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 2.4, 10), chromeRailMat);
  sockPole.position.set(-17.8, 5.12, -12.0);
  rooftopPropsGroup.add(sockPole);

  const windsock = new THREE.Group();
  windsock.position.set(-17.8, 6.22, -12.0);
  const sockCone = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.95, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.7, side: THREE.DoubleSide })
  );
  sockCone.rotation.z = -Math.PI / 2;
  sockCone.position.set(0.5, 0, 0);
  windsock.add(sockCone);
  rooftopPropsGroup.add(windsock);

  // Executive Twin-Turbine Helicopter ("AVC-EXEC 01") on Helipad
  const heliGroup = new THREE.Group();
  heliGroup.position.set(-12.4, 4.1, -7.6);
  heliGroup.rotation.y = 0.48;

  const heliHullMat = new THREE.MeshPhysicalMaterial({
    color: '#0f172a',
    metalness: 0.78,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const heliGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.56,
    roughness: 0.05,
    metalness: 0.2,
    clearcoat: 1.0,
  });
  const heliStripeMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });

  // Landing Skids
  for (const sx of [-0.72, 0.72]) {
    const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.75, 10), chromeRailMat);
    skid.rotation.x = Math.PI / 2;
    skid.position.set(sx, 0.04, 0.25);
    heliGroup.add(skid);

    for (const sz of [-0.55, 0.75]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 8), metalTrimMat);
      strut.position.set(sx * 0.82, 0.24, sz);
      strut.rotation.z = sx < 0 ? -0.35 : 0.35;
      heliGroup.add(strut);
    }
  }

  // Fuselage + Cockpit Canopy + Turbine Cowling
  const fuselage = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 18), heliHullMat);
  fuselage.scale.set(0.82, 0.72, 1.55);
  fuselage.position.set(0, 0.92, 0.35);
  fuselage.castShadow = true;
  heliGroup.add(fuselage);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.76, 20, 16), heliGlassMat);
  cockpit.scale.set(0.84, 0.68, 1.05);
  cockpit.position.set(0, 0.96, 1.02);
  heliGroup.add(cockpit);

  const turbinePod = new THREE.Mesh(
    new RoundedBoxGeometry(0.88, 0.46, 1.45, 2, 0.14),
    heliHullMat
  );
  turbinePod.position.set(0, 1.54, 0.05);
  turbinePod.castShadow = true;
  heliGroup.add(turbinePod);

  // Side accent stripe
  for (const sx of [-0.79, 0.79]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 1.85), heliStripeMat);
    stripe.position.set(sx, 0.88, 0.25);
    heliGroup.add(stripe);
  }

  // Tail Boom + Vertical Fin + Tail Beacon
  const tailBoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.24, 2.85, 14),
    heliHullMat
  );
  tailBoom.rotation.x = Math.PI / 2;
  tailBoom.position.set(0, 1.02, -2.05);
  tailBoom.castShadow = true;
  heliGroup.add(tailBoom);

  const tailFin = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.92, 0.48, 2, 0.02), heliHullMat);
  tailFin.position.set(0, 1.38, -3.35);
  tailFin.rotation.x = -0.25;
  heliGroup.add(tailFin);

  const tailBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  tailBeacon.position.set(0, 1.86, -3.45);
  heliGroup.add(tailBeacon);
  beaconLeds.push(tailBeacon);

  // Tail Rotor
  const heliTailRotor = new THREE.Group();
  heliTailRotor.position.set(0.1, 1.28, -3.38);
  for (let i = 0; i < 2; i++) {
    const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.72, 0.07), chromeRailMat);
    tBlade.rotation.x = (Math.PI / 2) * i;
    heliTailRotor.add(tBlade);
  }
  heliGroup.add(heliTailRotor);

  // Main Rotor Hub + 4 Aerodynamic Blades
  const mastHub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.34, 14), chromeRailMat);
  mastHub.position.set(0, 1.88, 0.2);
  heliGroup.add(mastHub);

  const heliMainRotor = new THREE.Group();
  heliMainRotor.position.set(0, 2.02, 0.2);
  const rotorBladeMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.75,
    roughness: 0.25,
  });
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.02, 0.16), rotorBladeMat);
    blade.rotation.y = (Math.PI / 2) * i;
    blade.castShadow = true;
    heliMainRotor.add(blade);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.024, 0.17), heliStripeMat);
    tip.position.set(Math.cos((Math.PI / 2) * i) * 2.53, 0, -Math.sin((Math.PI / 2) * i) * 2.53);
    tip.rotation.y = (Math.PI / 2) * i;
    heliMainRotor.add(tip);
  }
  heliGroup.add(heliMainRotor);
  rooftopPropsGroup.add(heliGroup);

  // ==========================================================
  // 4. PHOTOVOLTAIC SOLAR FARM + INVERTER CABINET (West-South)
  // ==========================================================
  const solarMat = new THREE.MeshPhysicalMaterial({
    map: solarTex,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  for (let row = 0; row < 3; row++) {
    // Mounting rail connecting columns
    const rail = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.08, 0.1), metalTrimMat);
    rail.position.set(-12.15, 4.18, 4.0 + row * 3.3);
    rooftopPropsGroup.add(rail);

    for (let col = 0; col < 4; col++) {
      const sx = -16.8 + col * 3.1;
      const sz = 4.0 + row * 3.3;

      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.8), metalTrimMat);
      strut.position.set(sx, 4.14, sz);
      rooftopPropsGroup.add(strut);

      const frame = new THREE.Mesh(
        new RoundedBoxGeometry(2.7, 0.07, 1.75, 2, 0.015),
        metalTrimMat
      );
      frame.position.set(sx, 4.4, sz);
      frame.rotation.x = 0.36;
      frame.castShadow = true;
      rooftopPropsGroup.add(frame);

      const cell = new THREE.Mesh(new THREE.PlaneGeometry(2.54, 1.6), solarMat);
      cell.rotation.x = -Math.PI / 2;
      cell.position.set(0, 0.04, 0);
      frame.add(cell);
    }
  }

  // Solar Inverter Junction Box
  const inverter = new THREE.Mesh(
    new RoundedBoxGeometry(0.9, 1.2, 0.6, 2, 0.03),
    hvacTrimMat(metalTrimMat)
  );
  inverter.position.set(-5.6, 4.52, 7.2);
  rooftopPropsGroup.add(inverter);

  // ==========================================================
  // 5. LOUVRED MECHANICAL HVAC YARD + PIPING (East-North)
  // ==========================================================
  const screenWallMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.45,
    metalness: 0.65,
  });
  // Architectural louvre screen enclosing chillers
  for (const [lx, lz, lw, ld] of [
    [8.4, -8.2, 0.14, 9.2],
    [13.2, -3.6, 9.6, 0.14],
  ]) {
    const scr = new THREE.Mesh(new THREE.BoxGeometry(lw, 1.55, ld), screenWallMat);
    scr.position.set(lx, 4.7, lz);
    scr.castShadow = true;
    rooftopPropsGroup.add(scr);
  }

  const hvacBodyMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.48,
    metalness: 0.55,
  });
  const fanBladeMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.7,
    roughness: 0.3,
  });
  for (const [hx, hz] of [
    [10.8, -10.5],
    [14.2, -10.5],
    [12.5, -6.2],
  ]) {
    const unit = new THREE.Mesh(
      new RoundedBoxGeometry(2.4, 1.15, 1.65, 2, 0.05),
      hvacBodyMat
    );
    unit.position.set(hx, 4.5, hz);
    unit.castShadow = true;
    rooftopPropsGroup.add(unit);

    for (const fx of [-0.55, 0.55]) {
      const shroud = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.045, 10, 22),
        metalTrimMat
      );
      shroud.rotation.x = Math.PI / 2;
      shroud.position.set(hx + fx, 5.1, hz);
      rooftopPropsGroup.add(shroud);

      const rotor = new THREE.Group();
      rotor.position.set(hx + fx, 5.1, hz);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.02, 0.11), fanBladeMat);
        blade.rotation.y = (Math.PI / 2) * b;
        rotor.add(blade);
      }
      rooftopPropsGroup.add(rotor);
      fanRotors.push(rotor);
    }
  }

  // Insulated Steel Chiller Manifold Pipe
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 5.8, 12), chromeRailMat);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(12.5, 4.35, -8.3);
  rooftopPropsGroup.add(pipe);

  // ==========================================================
  // 6. ROOFTOP SKY GARDEN & LOUNGE TERRACE (East-South)
  // ==========================================================
  const deck = new THREE.Mesh(
    new RoundedBoxGeometry(10.8, 0.08, 9.6, 2, 0.02),
    new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.65, metalness: 0.05 })
  );
  deck.position.set(13.2, 3.96, 7.4);
  deck.receiveShadow = true;
  rooftopPropsGroup.add(deck);

  // Glass Balustrade around Sky Garden (with entrance gap at West x=7.8, z=2.6..4.8)
  const terraceGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.95, 7.2), extGlassMat);
  terraceGlass.position.set(7.82, 4.46, 8.6);
  rooftopPropsGroup.add(terraceGlass);

  const terraceNorthGlass = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.95, 0.05), extGlassMat);
  terraceNorthGlass.position.set(13.9, 4.46, 2.62);
  rooftopPropsGroup.add(terraceNorthGlass);

  // Louvered Pergola + Warm Strip Lights
  const pergolaMat = new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.55 });
  for (const px of [9.0, 17.4]) {
    for (const pz of [3.8, 11.0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), pergolaMat);
      post.position.set(px, 5.08, pz);
      post.castShadow = true;
      rooftopPropsGroup.add(post);
    }
  }
  for (let i = 0; i < 6; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.12, 0.14), pergolaMat);
    slat.position.set(13.2, 6.22, 3.8 + i * 1.44);
    slat.castShadow = true;
    rooftopPropsGroup.add(slat);
  }
  const pergolaWarmStrip = new THREE.Mesh(
    new THREE.BoxGeometry(7.8, 0.03, 0.06),
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fbbf24',
      emissiveIntensity: 1.3,
    })
  );
  pergolaWarmStrip.position.set(13.2, 6.14, 7.4);
  rooftopPropsGroup.add(pergolaWarmStrip);

  // Warm Festoon String Lights hanging under Pergola
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 1.65,
  });
  for (let r = 0; r < 3; r++) {
    const bz = 4.6 + r * 2.75;
    for (let c = 0; c < 6; c++) {
      const bx = 9.5 + c * 1.48;
      const sag = Math.sin((c / 5) * Math.PI) * 0.14;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), bulbMat);
      bulb.position.set(bx, 6.08 - sag, bz);
      rooftopPropsGroup.add(bulb);
    }
  }

  // Rooftop Mini Espresso & Refreshment Bar (East-South Corner of Terrace)
  const roofBar = new THREE.Mesh(
    new RoundedBoxGeometry(1.1, 0.98, 2.4, 2, 0.03),
    new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.55 })
  );
  roofBar.position.set(17.1, 4.49, 4.6);
  roofBar.castShadow = true;
  rooftopPropsGroup.add(roofBar);

  const roofBarTop = new THREE.Mesh(
    new RoundedBoxGeometry(1.22, 0.07, 2.52, 2, 0.02),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.2 })
  );
  roofBarTop.position.set(17.1, 5.01, 4.6);
  rooftopPropsGroup.add(roofBarTop);

  const roofEspresso = new THREE.Mesh(
    new RoundedBoxGeometry(0.48, 0.44, 0.58, 2, 0.03),
    chromeRailMat
  );
  roofEspresso.position.set(17.15, 5.26, 4.3);
  rooftopPropsGroup.add(roofEspresso);

  for (const sz of [3.95, 5.15]) {
    const rStool = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16), parapetMat);
    rStool.position.set(16.15, 4.66, sz);
    const rLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.16, 0.66, 10), metalTrimMat);
    rLeg.position.set(16.15, 4.32, sz);
    rooftopPropsGroup.add(rStool, rLeg);
  }

  const cushionMat = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.8 });
  for (const [lx, lz, rot] of [
    [11.2, 5.8, 0.4],
    [11.2, 8.8, -0.4],
    [15.2, 5.8, -0.4],
    [15.2, 8.8, 0.4],
  ]) {
    const lounger = new THREE.Mesh(
      new RoundedBoxGeometry(1.5, 0.28, 0.72, 2, 0.06),
      cushionMat
    );
    lounger.position.set(lx, 4.16, lz);
    lounger.rotation.y = rot;
    lounger.castShadow = true;
    rooftopPropsGroup.add(lounger);
  }
  const gardenTable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.65, 0.06, 22),
    metalTrimMat
  );
  gardenTable.position.set(13.2, 4.42, 7.3);
  rooftopPropsGroup.add(gardenTable);

  const bushMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.78 });
  for (const [gx, gz] of [
    [8.8, 3.2],
    [17.8, 3.2],
    [8.8, 11.6],
    [17.8, 11.6],
  ]) {
    const box = new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.48, 0.7, 2, 0.03), parapetMat);
    box.position.set(gx, 4.24, gz);
    rooftopPropsGroup.add(box);

    const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), bushMat);
    shrub.scale.set(1.25, 0.85, 0.85);
    shrub.position.set(gx, 4.64, gz);
    shrub.castShadow = true;
    rooftopPropsGroup.add(shrub);
  }

  // 7. 5G Satellite Mast + Aviation Beacon + Illuminated HQ Signs
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 3.4, 12), metalTrimMat);
  mast.position.set(18.2, 5.62, -12.6);
  rooftopPropsGroup.add(mast);

  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.35,
      metalness: 0.5,
      side: THREE.DoubleSide,
    })
  );
  dish.position.set(17.95, 5.95, -12.35);
  dish.rotation.x = Math.PI * 0.65;
  dish.rotation.z = 0.4;
  rooftopPropsGroup.add(dish);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  beacon.position.set(18.2, 7.38, -12.6);
  rooftopPropsGroup.add(beacon);
  beaconLeds.push(beacon);

  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const southSign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.54), signMat);
  southSign.position.set(0, 4.72, 14.34);
  rooftopPropsGroup.add(southSign);

  const westSign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.54), signMat);
  westSign.rotation.y = -Math.PI / 2;
  westSign.position.set(-20.34, 4.72, 0);
  rooftopPropsGroup.add(westSign);

  // Subtle unused-var suppression for stripeMat while keeping clean helper
  void stripeMat;

  roofGroup.add(rooftopPropsGroup);
  scene.add(roofGroup);

  const setRoofMode = (mode: RoofMode): void => {
    if (mode === 'open') {
      roofGroup.visible = false;
      return;
    }

    roofGroup.visible = true;
    const isGlass = mode === 'glass';
    for (const slab of roofSlabMeshes) {
      slab.material = isGlass ? glassSlabMat : solidSlabMat;
      slab.castShadow = !isGlass;
    }
    ceilingDetailsGroup.visible = !isGlass;
    rooftopPropsGroup.visible = true;
  };

  setRoofMode('full');

  return {
    roofGroup,
    fanRotors,
    heliGroup,
    heliMainRotor,
    heliTailRotor,
    beaconLeds,
    windsock,
    textures,
    setRoofMode,
  };
}

function hvacTrimMat(fallback: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  return fallback;
}
