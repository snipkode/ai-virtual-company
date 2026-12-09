import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createWoodGrainTexture } from './OfficeTextures';

export type RoofMode = 'full' | 'glass' | 'open';

export interface RoofBuildResult {
  roofGroup: THREE.Group;
  fanRotors: THREE.Group[];
  beaconLeds: THREE.Mesh[];
  textures: THREE.Texture[];
  setRoofMode: (mode: RoofMode) => void;
}

function createHelipadTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, size, size);

  // Asphalt grain
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let i = 0; i < 1600; i++) {
    ctx.fillRect((i * 73) % size, (i * 137) % size, 3, 3);
  }

  const cx = size / 2;
  const cy = size / 2;

  // Outer dashed yellow safety ring
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 22;
  ctx.setLineDash([48, 28]);
  ctx.beginPath();
  ctx.arc(cx, cy, 435, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner solid aiming circle
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, 330, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp "H" marking
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(cx - 145, cy - 175, 62, 350);
  ctx.fillRect(cx + 83, cy - 175, 62, 350);
  ctx.fillRect(cx - 145, cy - 31, 290, 62);

  // Subtle weight rating label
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

  ctx.fillStyle = '#1e2636';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 128) {
    for (let x = 0; x < size; x += 128) {
      ctx.fillStyle = ((x + y) / 128) % 2 === 0 ? '#212b3d' : '#1b2333';
      ctx.fillRect(x + 2, y + 2, 124, 124);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, 128, 128);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 6);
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

  // Exterior Architectural Facade Details (always visible to frame the building)
  const facadeGroup = new THREE.Group();
  const finMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.78,
    roughness: 0.28,
  });
  const extGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.28,
    roughness: 0.08,
    metalness: 0.25,
    clearcoat: 1.0,
  });

  // Exterior vertical architectural mullions on South & North walls
  for (let x = -18; x <= 18; x += 3) {
    for (const zSign of [-1, 1]) {
      if (zSign === 1 && Math.abs(x) < 2) continue;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.65, 0.16), finMat);
      fin.position.set(x, 1.825, zSign * 14.24);
      facadeGroup.add(fin);
    }
  }
  // Exterior vertical fins on East & West walls
  for (let z = -12; z <= 12; z += 3.5) {
    for (const xSign of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.65, 0.14), finMat);
      fin.position.set(xSign * 20.24, 1.825, z);
      facadeGroup.add(fin);
    }
  }

  // Main South Entrance Glass Canopy (x = 0, z = +14.8)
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

  // Full Roof + Rooftop Assembly
  const roofGroup = new THREE.Group();

  const solidSlabMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    map: roofMembraneTex,
    roughness: 0.72,
    metalness: 0.16,
  });
  const glassSlabMat = new THREE.MeshPhysicalMaterial({
    color: '#0c4a6e',
    transparent: true,
    opacity: 0.22,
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
    metalness: 0.82,
    roughness: 0.25,
    envMapIntensity: 1.3,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    color: '#182336',
    roughness: 0.52,
    metalness: 0.35,
  });
  const skylineLedMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    emissive: '#38bdf8',
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  // 4 Roof Slabs framing Central Glass Skylight Atrium (x: -3.8..6.4, z: -12.5..-2.5)
  const slabDefs: Array<{ x: number; z: number; w: number; d: number }> = [
    { x: -12.05, z: 0, w: 16.5, d: 28.6 }, // West Wing
    { x: 13.35, z: 0, w: 13.9, d: 28.6 }, // East Wing
    { x: 1.3, z: -13.4, w: 10.2, d: 1.8 }, // North-Center Strip
    { x: 1.3, z: 5.9, w: 10.2, d: 16.8 }, // South-Center Slab
  ];

  const roofSlabMeshes: THREE.Mesh[] = [];
  const ceilingDetailsGroup = new THREE.Group();

  for (const s of slabDefs) {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(s.w, 0.26, s.d),
      solidSlabMat
    );
    slab.position.set(s.x, 3.79, s.z);
    slab.castShadow = true;
    slab.receiveShadow = true;
    roofGroup.add(slab);
    roofSlabMeshes.push(slab);

    // Interior acoustic ceiling underside layer (y = 3.655)
    const ceilingTile = new THREE.Mesh(
      new THREE.PlaneGeometry(s.w - 0.1, s.d - 0.1),
      ceilingUnderMat
    );
    ceilingTile.rotation.x = Math.PI / 2;
    ceilingTile.position.set(s.x, 3.655, s.z);
    ceilingDetailsGroup.add(ceilingTile);
  }

  // Interior Architectural Ceiling Steel Beams & Brushed HVAC Ducts (visible from inside)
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

  // Central Glass Skylight Atrium over Boardroom (x: 1.3, z: -7.5, 10.2m x 10.0m)
  const skylightGroup = new THREE.Group();
  const skyGlass = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.06, 9.8),
    new THREE.MeshPhysicalMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.28,
      roughness: 0.05,
      metalness: 0.1,
      clearcoat: 1.0,
    })
  );
  skyGlass.position.set(1.3, 4.18, -7.5);
  skylightGroup.add(skyGlass);

  // Skylight perimeter curb & mullions
  for (const sx of [-3.75, -0.4, 3.0, 6.35]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 10.0), metalTrimMat);
    mullion.position.set(sx, 4.02, -7.5);
    skylightGroup.add(mullion);
  }
  for (const sz of [-12.45, -9.15, -5.85, -2.55]) {
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.16, 0.14), metalTrimMat);
    crossBar.position.set(1.3, 4.18, sz);
    skylightGroup.add(crossBar);
  }
  roofGroup.add(skylightGroup);

  // Rooftop Perimeter Parapet Wall + Aluminum Coping + Glowing Skyline LED Strip
  const parapetDefs: Array<[number, number, number, number]> = [
    [0, -14.15, 40.7, 0.32],
    [0, 14.15, 40.7, 0.32],
    [-20.15, 0, 0.32, 28.6],
    [20.15, 0, 0.32, 28.6],
  ];
  for (const [px, pz, pw, pd] of parapetDefs) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.72, pd), parapetMat);
    wall.position.set(px, 4.28, pz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    roofGroup.add(wall);

    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(pw + 0.08, 0.08, pd + 0.08),
      metalTrimMat
    );
    coping.position.set(px, 4.66, pz);
    roofGroup.add(coping);

    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(pw + 0.04, 0.045, pd + 0.04),
      skylineLedMat
    );
    ledStrip.position.set(px, 4.56, pz);
    roofGroup.add(ledStrip);
  }

  // Rooftop Feature Group (Helipad, Solar Farm, HVAC Chillers, Sky Garden, Penthouse, Mast, Signs)
  const rooftopPropsGroup = new THREE.Group();

  // 1. Rooftop Helipad (West-North Wing: x = -12.4, z = -7.6)
  const helipadBase = new THREE.Mesh(
    new THREE.CylinderGeometry(4.1, 4.25, 0.12, 36),
    metalTrimMat
  );
  helipadBase.position.set(-12.4, 3.98, -7.6);
  helipadBase.receiveShadow = true;
  rooftopPropsGroup.add(helipadBase);

  const helipadSurface = new THREE.Mesh(
    new THREE.CylinderGeometry(3.95, 3.95, 0.04, 36),
    new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.75, metalness: 0.1 })
  );
  helipadSurface.position.set(-12.4, 4.05, -7.6);
  helipadSurface.receiveShadow = true;
  rooftopPropsGroup.add(helipadSurface);

  const padBeaconMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#f59e0b',
    emissiveIntensity: 1.6,
  });
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 12), padBeaconMat);
    b.position.set(-12.4 + Math.cos(a) * 4.05, 4.06, -7.6 + Math.sin(a) * 4.05);
    rooftopPropsGroup.add(b);
  }

  // 2. Photovoltaic Solar Panel Farm (West-South Wing: x = -17..-6.5, z = 2.8..11.2)
  const solarMat = new THREE.MeshPhysicalMaterial({
    map: solarTex,
    roughness: 0.14,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const sx = -16.8 + col * 3.1;
      const sz = 3.6 + row * 3.3;

      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.8), metalTrimMat);
      strut.position.set(sx, 4.14, sz);
      rooftopPropsGroup.add(strut);

      const frame = new THREE.Mesh(
        new RoundedBoxGeometry(2.7, 0.07, 1.75, 2, 0.015),
        metalTrimMat
      );
      frame.position.set(sx, 4.38, sz);
      frame.rotation.x = 0.36;
      frame.castShadow = true;
      rooftopPropsGroup.add(frame);

      const cell = new THREE.Mesh(new THREE.PlaneGeometry(2.54, 1.6), solarMat);
      cell.rotation.x = -Math.PI / 2;
      cell.position.set(0, 0.04, 0);
      frame.add(cell);
    }
  }

  // 3. Server Cooling HVAC Chiller Units + Spinning Fans (East-North Wing: x = 10..17, z = -11..-5)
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

  // 4. Rooftop Sky Garden & Lounge Terrace (East-South Wing: x = 7.8..18.5, z = 2.6..12.2)
  const deck = new THREE.Mesh(
    new RoundedBoxGeometry(10.8, 0.08, 9.6, 2, 0.02),
    new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.65, metalness: 0.05 })
  );
  deck.position.set(13.2, 3.96, 7.4);
  deck.receiveShadow = true;
  rooftopPropsGroup.add(deck);

  // Pergola Timber Frame over Sky Garden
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

  // Rooftop Lounge Chairs + Table + Planter Boxes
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
    [8.6, 3.2],
    [17.8, 3.2],
    [8.6, 11.6],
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

  // 5. Stairwell / Elevator Penthouse & 5G Satellite Mast
  const penthouse = new THREE.Mesh(
    new RoundedBoxGeometry(3.4, 2.15, 2.6, 2, 0.05),
    parapetMat
  );
  penthouse.position.set(1.3, 5.0, 2.6);
  penthouse.castShadow = true;
  rooftopPropsGroup.add(penthouse);

  const pentDoor = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 1.85, 0.08),
    extGlassMat
  );
  pentDoor.position.set(1.3, 4.86, 3.92);
  rooftopPropsGroup.add(pentDoor);

  // Telecom Mast + Dish + Blinking Aviation Beacon
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 3.4, 12), metalTrimMat);
  mast.position.set(18.2, 5.62, -12.6);
  rooftopPropsGroup.add(mast);

  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide })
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

  // 6. Illuminated HQ Parapet Signs (South & West Facing)
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const southSign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.54), signMat);
  southSign.position.set(0, 4.72, 14.34);
  rooftopPropsGroup.add(southSign);

  const westSign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.54), signMat);
  westSign.rotation.y = -Math.PI / 2;
  westSign.position.set(-20.34, 4.72, 0);
  rooftopPropsGroup.add(westSign);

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
    beaconLeds,
    textures,
    setRoofMode,
  };
}
