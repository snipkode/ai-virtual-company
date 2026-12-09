import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  BOARDROOM_SEATS,
  CCTV_CAMERAS,
  OFFICE_WALLS,
  OFFICE_ZONES,
} from '../../../shared/officeLayout';
import {
  createBoardroomScreenTexture,
  createCarpetMaps,
  createKeyboardTexture,
  createTerrazzoMaps,
  createWallPanelTexture,
  createWhiteboardTexture,
  createWoodGrainTexture,
} from './OfficeTextures';

export interface EnvironmentBuildResult {
  serverLeds: THREE.Mesh[];
  cctvLeds: THREE.Mesh[];
  textures: THREE.Texture[];
  hologramRings: THREE.Mesh[];
  holoGlobe: THREE.Mesh;
  deskBuilder: (
    x: number,
    z: number,
    facing: number,
    screenTexture: THREE.CanvasTexture,
    agentId: string,
    accentColor: string,
    isExecutive: boolean
  ) => THREE.Mesh[];
}

export function buildOfficeEnvironmentHD(
  scene: THREE.Scene,
  anisotropy: number,
  pickMeshes: THREE.Object3D[]
): EnvironmentBuildResult {
  const serverLeds: THREE.Mesh[] = [];
  const cctvLeds: THREE.Mesh[] = [];
  const textures: THREE.Texture[] = [];
  const hologramRings: THREE.Mesh[] = [];

  const trackTex = <T extends THREE.Texture>(tex: T): T => {
    textures.push(tex);
    return tex;
  };

  // Shared HD Materials
  const terrazzo = createTerrazzoMaps(anisotropy);
  trackTex(terrazzo.map);
  trackTex(terrazzo.roughnessMap);

  const carpetMaps = createCarpetMaps(anisotropy);
  trackTex(carpetMaps.map);
  trackTex(carpetMaps.bumpMap);

  const walnutTex = trackTex(createWoodGrainTexture('#4b2e1e', '#26140c', anisotropy, 2, 1));
  const oakTex = trackTex(createWoodGrainTexture('#473b32', '#2b221c', anisotropy, 1, 1));
  const wallTex = trackTex(createWallPanelTexture(anisotropy));
  const keyboardTex = trackTex(createKeyboardTexture(anisotropy));

  const baseFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 34),
    new THREE.MeshStandardMaterial({
      map: terrazzo.map,
      roughnessMap: terrazzo.roughnessMap,
      roughness: 0.42,
      metalness: 0.24,
      envMapIntensity: 1.15,
    })
  );
  baseFloor.rotation.x = -Math.PI / 2;
  baseFloor.receiveShadow = true;
  scene.add(baseFloor);

  // Zone Carpets, Brushed Transition Strips & Glowing Perimeter LEDs
  const zoneAccentMap: Record<string, number> = {
    executive_suite: 0xf59e0b,
    boardroom: 0x6366f1,
    server_room: 0x06b6d4,
    engineering_bullpen: 0x3b82f6,
    business_hub: 0x10b981,
    lounge: 0xf59e0b,
  };

  for (const zone of OFFICE_ZONES) {
    const w = zone.x2 - zone.x1;
    const d = zone.z2 - zone.z1;
    const cx = (zone.x1 + zone.x2) / 2;
    const cz = (zone.z1 + zone.z2) / 2;

    const carpet = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({
        color: zone.floorColor,
        map: carpetMaps.map,
        bumpMap: carpetMaps.bumpMap,
        bumpScale: 0.015,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(cx, 0.012, cz);
    carpet.receiveShadow = true;
    scene.add(carpet);

    const accentHex = zoneAccentMap[zone.id] ?? 0x38bdf8;
    const borderEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.022, d));
    const border = new THREE.LineSegments(
      borderEdges,
      new THREE.LineBasicMaterial({
        color: accentHex,
        transparent: true,
        opacity: 0.72,
      })
    );
    border.position.set(cx, 0.024, cz);
    scene.add(border);

    const labelMesh = createFloorTextMesh(zone.label, w * 0.75, anisotropy, trackTex);
    labelMesh.position.set(cx, 0.028, zone.z2 - 0.72);
    scene.add(labelMesh);
  }

  // Architectural Walls, Acoustic Trim & Tempered Glass Partitions
  const solidWallMat = new THREE.MeshStandardMaterial({
    color: '#1b273c',
    map: wallTex,
    roughness: 0.62,
    metalness: 0.2,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#0b1120',
    roughness: 0.35,
    metalness: 0.72,
  });
  const glassWallMat = new THREE.MeshPhysicalMaterial({
    color: '#a5f3fc',
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    metalness: 0.08,
    reflectivity: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    side: THREE.DoubleSide,
  });
  const frostedBandMat = new THREE.MeshPhysicalMaterial({
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.26,
    roughness: 0.45,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.28,
    metalness: 0.82,
    envMapIntensity: 1.3,
  });

  for (const w of OFFICE_WALLS) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w.width, w.height, w.depth),
      w.glass ? glassWallMat : solidWallMat
    );
    mesh.position.set(w.x, w.height / 2, w.z);
    mesh.castShadow = !w.glass;
    mesh.receiveShadow = true;
    scene.add(mesh);

    // Metallic baseboard & top cap
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(w.width + 0.03, 0.14, w.depth + 0.05),
      trimMat
    );
    base.position.set(w.x, 0.07, w.z);
    scene.add(base);

    if (w.glass) {
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(w.width + 0.02, 0.09, w.depth + 0.06),
        frameMat
      );
      topRail.position.set(w.x, w.height, w.z);
      scene.add(topRail);

      // Architectural frosted privacy stripe across glass partitions
      if (w.height > 2.0) {
        const privacyStripe = new THREE.Mesh(
          new THREE.BoxGeometry(w.width + 0.005, 0.36, w.depth + 0.008),
          frostedBandMat
        );
        privacyStripe.position.set(w.x, 1.18, w.z);
        scene.add(privacyStripe);
      }

      // Vertical brushed aluminum mullions
      const span = Math.max(w.width, w.depth);
      const count = Math.max(2, Math.floor(span / 2.2));
      for (let i = 0; i <= count; i++) {
        const offset = -span / 2 + (span * i) / count;
        const mullion = new THREE.Mesh(
          new THREE.BoxGeometry(0.065, w.height, 0.085),
          frameMat
        );
        mullion.position.set(
          w.width >= w.depth ? w.x + offset : w.x,
          w.height / 2,
          w.width >= w.depth ? w.z : w.z + offset
        );
        scene.add(mullion);
      }
    } else {
      const topCoping = new THREE.Mesh(
        new THREE.BoxGeometry(w.width + 0.04, 0.08, w.depth + 0.06),
        frameMat
      );
      topCoping.position.set(w.x, w.height + 0.02, w.z);
      scene.add(topCoping);
    }
  }

  // Structural Corner Columns with Vertical Subtle Cyan Accent Strips
  const columnSpots: Array<[number, number]> = [
    [-19.75, -13.75],
    [19.75, -13.75],
    [-19.75, 13.75],
    [19.75, 13.75],
    [-3.9, -2.2],
    [6.6, -2.2],
  ];
  const colLedMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
  for (const [cx, cz] of columnSpots) {
    const col = new THREE.Mesh(new RoundedBoxGeometry(0.42, 3.62, 0.42, 2, 0.04), trimMat);
    col.position.set(cx, 1.81, cz);
    col.castShadow = true;
    scene.add(col);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.9, 0.03), colLedMat);
    strip.position.set(cx + (cx < 0 ? 0.21 : -0.21), 1.8, cz + (cz < 0 ? 0.21 : -0.21));
    scene.add(strip);
  }

  // Acoustic Wood Slat Accent Wall in Executive Suite & Lounge
  const slatMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.48,
    metalness: 0.08,
  });
  for (let i = 0; i < 16; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 0.05), slatMat);
    slat.position.set(-19.76, 1.6, -12.6 + i * 0.26);
    scene.add(slat);
  }
  for (let i = 0; i < 14; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 0.05), slatMat);
    slat.position.set(19.76, 1.6, 2.6 + i * 0.26);
    scene.add(slat);
  }

  // Suspended Architectural Linear LED Fixtures with Aluminum Channels
  const fixturePositions: Array<[number, number, number]> = [
    [-12, -8.5, 8],
    [1.4, -7.8, 5],
    [-9, 6.6, 12],
    [8.2, 6.6, 7],
  ];
  const lightDiffuserMat = new THREE.MeshStandardMaterial({
    color: '#f0f9ff',
    emissive: '#bae6fd',
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  for (const [fx, fz, len] of fixturePositions) {
    const housing = new THREE.Mesh(
      new RoundedBoxGeometry(len, 0.09, 0.28, 2, 0.02),
      frameMat
    );
    housing.position.set(fx, 3.45, fz);
    scene.add(housing);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(len - 0.1, 0.03, 0.2), lightDiffuserMat);
    diffuser.position.set(fx, 3.4, fz);
    scene.add(diffuser);

    // Suspension rods up to ceiling (y = 3.65)
    for (const side of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8), frameMat);
      rod.position.set(fx + side * (len * 0.36), 3.55, fz);
      scene.add(rod);
    }
  }

  // HD Boardroom Conference Table (Beveled Walnut + Glowing Glass Inlay + Mics + Carafe)
  const tableTop = new THREE.Mesh(
    new RoundedBoxGeometry(4.4, 0.11, 2.2, 3, 0.035),
    new THREE.MeshStandardMaterial({
      map: walnutTex,
      roughness: 0.26,
      metalness: 0.12,
      envMapIntensity: 1.1,
    })
  );
  tableTop.position.set(1.4, 0.78, -7.8);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  scene.add(tableTop);

  const glassInlay = new THREE.Mesh(
    new RoundedBoxGeometry(3.4, 0.024, 0.86, 2, 0.01),
    new THREE.MeshPhysicalMaterial({
      color: '#0ea5e9',
      transparent: true,
      opacity: 0.45,
      roughness: 0.06,
      clearcoat: 1.0,
    })
  );
  glassInlay.position.set(1.4, 0.835, -7.8);
  scene.add(glassInlay);

  for (const px of [0.3, 2.5]) {
    const pedestal = new THREE.Mesh(
      new RoundedBoxGeometry(0.45, 0.74, 0.95, 2, 0.04),
      frameMat
    );
    pedestal.position.set(px, 0.37, -7.8);
    pedestal.castShadow = true;
    scene.add(pedestal);
  }

  // Conference Speakerphone + Power Grommets + Water Carafe
  const speakerphone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.23, 0.05, 24),
    trimMat
  );
  speakerphone.position.set(1.4, 0.865, -7.8);
  scene.add(speakerphone);

  const speakerLed = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.135, 24),
    new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide })
  );
  speakerLed.rotation.x = -Math.PI / 2;
  speakerLed.position.set(1.4, 0.892, -7.8);
  scene.add(speakerLed);

  const carafe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.075, 0.22, 16),
    glassWallMat
  );
  carafe.position.set(2.35, 0.95, -7.75);
  scene.add(carafe);

  // Suspended acoustic walnut ceiling baffle cloud over Boardroom
  for (let i = 0; i < 9; i++) {
    const baffle = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.14, 2.8),
      slatMat
    );
    baffle.position.set(-0.2 + i * 0.4, 3.48, -7.8);
    scene.add(baffle);
  }

  // Place settings (water glass + tablet/notebook) at each Boardroom seat
  const glassTumblerMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    transparent: true,
    opacity: 0.42,
    roughness: 0.05,
    clearcoat: 1,
  });
  const notebookMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 });
  for (const seat of BOARDROOM_SEATS) {
    const angle = Math.atan2(1.4 - seat.x, -7.8 - seat.z);
    createChairHD(scene, seat.x, seat.z, angle, '#1d4ed8', true);

    const inwardX = Math.sin(angle);
    const inwardZ = Math.cos(angle);
    const note = new THREE.Mesh(
      new RoundedBoxGeometry(0.24, 0.014, 0.18, 2, 0.004),
      notebookMat
    );
    note.position.set(seat.x + inwardX * 0.56, 0.845, seat.z + inwardZ * 0.56);
    note.rotation.y = angle;
    scene.add(note);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.026, 0.09, 12),
      glassTumblerMat
    );
    glass.position.set(
      seat.x + inwardX * 0.56 + Math.cos(angle) * 0.18,
      0.885,
      seat.z + inwardZ * 0.56 - Math.sin(angle) * 0.18
    );
    scene.add(glass);
  }

  // Boardroom 4K Presentation Display + Soundbar
  const screenFrame = new THREE.Mesh(
    new RoundedBoxGeometry(4.1, 1.95, 0.12, 2, 0.025),
    trimMat
  );
  screenFrame.position.set(1.4, 2.08, -13.7);
  screenFrame.castShadow = true;
  scene.add(screenFrame);

  const boardTex = trackTex(createBoardroomScreenTexture(anisotropy));
  const screenGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.86, 1.72),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  screenGlow.position.set(1.4, 2.08, -13.63);
  scene.add(screenGlow);

  const soundbar = new THREE.Mesh(
    new RoundedBoxGeometry(1.9, 0.09, 0.1, 2, 0.02),
    frameMat
  );
  soundbar.position.set(1.4, 1.0, -13.68);
  scene.add(soundbar);

  // Engineering Sprint Kanban Whiteboard on West Wall
  const wbFrame = new THREE.Mesh(
    new RoundedBoxGeometry(0.1, 1.68, 3.48, 2, 0.02),
    frameMat
  );
  wbFrame.position.set(-19.72, 1.9, 6.8);
  scene.add(wbFrame);

  const wbTex = trackTex(createWhiteboardTexture(anisotropy));
  const wbPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.28, 1.48),
    new THREE.MeshStandardMaterial({ map: wbTex, roughness: 0.28, metalness: 0.05 })
  );
  wbPlane.rotation.y = Math.PI / 2;
  wbPlane.position.set(-19.66, 1.9, 6.8);
  scene.add(wbPlane);

  // Server Room Racks: Perforated Glass Fronts, Blade Chassis, Fiber Trays & Telemetry Ring
  const rackPositions: Array<[number, number]> = [
    [10.5, -11.5],
    [13.0, -11.5],
    [15.5, -11.5],
    [10.5, -6.5],
    [15.5, -6.5],
  ];
  const rackMat = new THREE.MeshStandardMaterial({
    color: '#070b14',
    roughness: 0.38,
    metalness: 0.78,
  });
  const rackGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#0f172a',
    transparent: true,
    opacity: 0.38,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1,
  });

  for (const [rx, rz] of rackPositions) {
    const rack = new THREE.Mesh(new RoundedBoxGeometry(1.32, 2.58, 1.02, 2, 0.03), rackMat);
    rack.position.set(rx, 1.29, rz);
    rack.castShadow = true;
    scene.add(rack);

    const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.42, 0.02), rackGlassMat);
    frontDoor.position.set(rx, 1.29, rz + 0.52);
    scene.add(frontDoor);

    for (let b = 0; b < 6; b++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.2, 0.04),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.68, roughness: 0.3 })
      );
      blade.position.set(rx, 0.4 + b * 0.36, rz + 0.49);
      scene.add(blade);
    }

    for (let i = 0; i < 5; i++) {
      const ledColor = i % 3 === 0 ? 0x22c55e : i % 3 === 1 ? 0x38bdf8 : 0xf59e0b;
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.04, 0.05),
        new THREE.MeshBasicMaterial({ color: ledColor })
      );
      led.position.set(rx - 0.36 + (i % 4) * 0.24, 0.56 + i * 0.36, rz + 0.53);
      scene.add(led);
      serverLeds.push(led);
    }
  }

  // Overhead Server Cable Ladder Tray + Cyan Fiber Trunk
  const cableTray = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 0.1, 0.58),
    new THREE.MeshStandardMaterial({ color: '#0284c7', metalness: 0.72, roughness: 0.3 })
  );
  cableTray.position.set(13.0, 2.78, -11.5);
  scene.add(cableTray);

  // Server Room NOC Telemetry Wall Screen
  const srvScreenFrame = new THREE.Mesh(
    new RoundedBoxGeometry(2.8, 1.35, 0.1, 2, 0.02),
    trimMat
  );
  srvScreenFrame.position.set(13.0, 2.1, -13.72);
  scene.add(srvScreenFrame);

  const srvScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTex })
  );
  srvScreen.position.set(13.0, 2.1, -13.66);
  scene.add(srvScreen);

  // Subtle Holographic Floor Ring in Server Core Center
  const holoRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.72, 48),
    new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    })
  );
  holoRing.rotation.x = -Math.PI / 2;
  holoRing.position.set(13.0, 0.025, -8.2);
  scene.add(holoRing);
  hologramRings.push(holoRing);

  // Coffee Lounge: Wood-Slat Espresso Bar, Stone Countertop, Dual-Group Espresso Machine, Sofa & Pendant Globes
  const counter = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 1.02, 3.6, 2, 0.03),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.45 })
  );
  counter.position.set(17.8, 0.51, 4.0);
  counter.castShadow = true;
  counter.receiveShadow = true;
  scene.add(counter);

  const counterTop = new THREE.Mesh(
    new RoundedBoxGeometry(1.64, 0.09, 3.74, 2, 0.025),
    new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.16,
      metalness: 0.14,
      envMapIntensity: 1.25,
    })
  );
  counterTop.position.set(17.8, 1.045, 4.0);
  counterTop.castShadow = true;
  scene.add(counterTop);

  // Chrome Dual-Group Espresso Machine
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    metalness: 0.92,
    roughness: 0.14,
    envMapIntensity: 1.5,
  });
  const espresso = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.52, 0.74, 2, 0.04), chromeMat);
  espresso.position.set(17.82, 1.35, 3.6);
  espresso.castShadow = true;
  scene.add(espresso);

  const dripTray = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.62), trimMat);
  dripTray.position.set(17.46, 1.11, 3.6);
  scene.add(dripTray);

  const brewGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.08, 0.24),
    new THREE.MeshBasicMaterial({ color: '#f59e0b' })
  );
  brewGlow.position.set(17.52, 1.42, 3.6);
  scene.add(brewGlow);

  // Dual Portafilter Handles on Espresso Machine
  for (const pz of [3.46, 3.74]) {
    const groupHead = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 14), chromeMat);
    groupHead.position.set(17.5, 1.32, pz);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.16, 10), trimMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(17.4, 1.3, pz);
    scene.add(groupHead, handle);
  }

  // Glass Pastry Display Case on Espresso Bar Counter
  const pastryCase = new THREE.Mesh(
    new RoundedBoxGeometry(0.48, 0.34, 0.62, 2, 0.015),
    glassWallMat
  );
  pastryCase.position.set(17.78, 1.26, 5.25);
  scene.add(pastryCase);

  const pastryMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.72 });
  for (let p = 0; p < 3; p++) {
    const croissant = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.04, 0.08, 6, 10),
      pastryMat
    );
    croissant.rotation.z = Math.PI / 2;
    croissant.position.set(17.78, 1.14, 5.05 + p * 0.2);
    scene.add(croissant);
  }

  // Stacked Ceramic Espresso Cups on Counter
  const cupMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.25 });
  for (let c = 0; c < 3; c++) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.075, 14), cupMat);
    cup.position.set(17.48, 1.13, 4.45 + c * 0.16);
    scene.add(cup);
  }

  // Warm Pendant Globe Lights + Spun Metal Cone Shades over Espresso Bar
  const pendantGlowMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  const shadeMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.78,
    roughness: 0.26,
    side: THREE.DoubleSide,
  });
  for (const pz of [3.1, 4.9]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.0, 8), trimMat);
    cord.position.set(17.4, 3.4, pz);
    scene.add(cord);

    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 20, 1, true), shadeMat);
    shade.position.set(17.4, 2.95, pz);
    scene.add(shade);

    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), pendantGlowMat);
    globe.position.set(17.4, 2.86, pz);
    scene.add(globe);
  }

  // Barstools along Espresso Bar
  for (const sz of [3.0, 4.2, 5.2]) {
    const stoolSeat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.21, 0.08, 20),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.55 })
    );
    stoolSeat.position.set(16.65, 0.7, sz);
    stoolSeat.castShadow = true;
    scene.add(stoolSeat);

    const stoolLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.19, 0.68, 14), frameMat);
    stoolLeg.position.set(16.65, 0.34, sz);
    scene.add(stoolLeg);

    const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 8, 20), frameMat);
    footRing.rotation.x = Math.PI / 2;
    footRing.position.set(16.65, 0.25, sz);
    scene.add(footRing);
  }

  // Plush Rounded Lounge Sofa + Throw Pillows + Coffee Table
  const sofaMat = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.85 });
  const sofaBackMat = new THREE.MeshStandardMaterial({ color: '#115e59', roughness: 0.88 });
  const sofaBase = new THREE.Mesh(new RoundedBoxGeometry(2.45, 0.42, 1.15, 3, 0.08), sofaMat);
  sofaBase.position.set(16.5, 0.22, 10.5);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  scene.add(sofaBase);

  const sofaBack = new THREE.Mesh(new RoundedBoxGeometry(2.45, 0.58, 0.26, 3, 0.08), sofaBackMat);
  sofaBack.position.set(16.5, 0.56, 10.96);
  sofaBack.castShadow = true;
  scene.add(sofaBack);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.52, 1.12, 3, 0.07), sofaBackMat);
    arm.position.set(16.5 + side * 1.14, 0.42, 10.52);
    arm.castShadow = true;
    scene.add(arm);
  }

  for (const px of [15.8, 17.2]) {
    const pillow = new THREE.Mesh(
      new RoundedBoxGeometry(0.38, 0.32, 0.16, 3, 0.05),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.82 })
    );
    pillow.position.set(px, 0.56, 10.7);
    pillow.rotation.x = -0.22;
    pillow.rotation.z = px < 16.5 ? 0.1 : -0.1;
    scene.add(pillow);
  }

  const loungeTable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.56, 0.045, 28),
    glassWallMat
  );
  loungeTable.position.set(16.5, 0.44, 9.1);
  scene.add(loungeTable);

  const loungeTableBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.28, 0.42, 18),
    frameMat
  );
  loungeTableBase.position.set(16.5, 0.21, 9.1);
  scene.add(loungeTableBase);

  // Magazines & coffee cups on Lounge Table
  const mag = new THREE.Mesh(
    new RoundedBoxGeometry(0.28, 0.018, 0.22, 2, 0.004),
    new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.5 })
  );
  mag.position.set(16.38, 0.472, 9.06);
  mag.rotation.y = 0.28;
  scene.add(mag);
  const loungeCup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.07, 14), cupMat);
  loungeCup.position.set(16.68, 0.495, 9.16);
  scene.add(loungeCup);

  // Decorative Multi-Stem Indoor Office Plants in Fluted Planters
  const plantSpots: Array<[number, number]> = [
    [-18.8, -13.0],
    [-4.6, -3.0],
    [-18.8, 12.8],
    [14.4, 2.2],
    [18.8, 12.8],
    [5.8, -13.0],
  ];
  for (const [px, pz] of plantSpots) {
    createOfficePlantHD(scene, px, pz);
  }

  // Main Lobby Reception Kiosk + Holographic Company Globe (z = 12.6)
  const receptionDesk = new THREE.Mesh(
    new RoundedBoxGeometry(1.5, 1.05, 0.65, 2, 0.04),
    new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.35 })
  );
  receptionDesk.position.set(-2.85, 0.525, 12.65);
  receptionDesk.castShadow = true;
  scene.add(receptionDesk);

  const recTop = new THREE.Mesh(
    new RoundedBoxGeometry(1.56, 0.06, 0.72, 2, 0.02),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.2 })
  );
  recTop.position.set(-2.85, 1.07, 12.65);
  scene.add(recTop);

  const recLed = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.03, 0.03),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' })
  );
  recLed.position.set(-2.85, 0.12, 12.98);
  scene.add(recLed);

  const recScreen = new THREE.Mesh(
    new RoundedBoxGeometry(0.45, 0.3, 0.03, 2, 0.01),
    new THREE.MeshStandardMaterial({ color: '#0ea5e9', emissive: '#0284c7', emissiveIntensity: 0.75 })
  );
  recScreen.position.set(-2.85, 1.24, 12.65);
  recScreen.rotation.x = -0.35;
  scene.add(recScreen);

  // Holographic Globe Pedestal on East side of Main Lobby
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.92, 20), trimMat);
  pedBase.position.set(2.55, 0.46, 12.8);
  pedBase.castShadow = true;
  scene.add(pedBase);

  const holoGlobe = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.36, 1),
    new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true, transparent: true, opacity: 0.8 })
  );
  holoGlobe.position.set(2.55, 1.4, 12.8);
  scene.add(holoGlobe);

  // Executive Credenza Bookcases against North Wall (z = -13.52)
  const bookColors = ['#b91c1c', '#1d4ed8', '#047857', '#d97706', '#4338ca'];
  for (const bx of [-16.5, -12.0, -7.5]) {
    const shelf = new THREE.Mesh(
      new RoundedBoxGeometry(2.1, 1.45, 0.44, 2, 0.03),
      new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.38 })
    );
    shelf.position.set(bx, 0.725, -13.54);
    shelf.castShadow = true;
    scene.add(shelf);

    for (let row = 0; row < 2; row++) {
      for (let b = 0; b < 7; b++) {
        const book = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.24 + (b % 3) * 0.03, 0.26),
          new THREE.MeshStandardMaterial({ color: bookColors[(b + row) % bookColors.length], roughness: 0.65 })
        );
        book.position.set(bx - 0.68 + b * 0.22, 0.52 + row * 0.52, -13.42);
        scene.add(book);
      }
    }
  }

  // Corridor Water Cooler & Network Printer/Copier (against Server South Wall)
  const coolerBody = new THREE.Mesh(
    new RoundedBoxGeometry(0.42, 1.02, 0.42, 2, 0.03),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3 })
  );
  coolerBody.position.set(7.4, 0.51, -1.7);
  coolerBody.castShadow = true;
  scene.add(coolerBody);

  const waterJug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 0.44, 16),
    new THREE.MeshPhysicalMaterial({ color: '#38bdf8', transparent: true, opacity: 0.52, roughness: 0.08 })
  );
  waterJug.position.set(7.4, 1.24, -1.7);
  scene.add(waterJug);

  const printer = new THREE.Mesh(
    new RoundedBoxGeometry(0.86, 0.96, 0.64, 2, 0.03),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.42, metalness: 0.3 })
  );
  printer.position.set(9.6, 0.48, -1.68);
  printer.castShadow = true;
  scene.add(printer);

  const printerTray = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.02, 0.35),
    new THREE.MeshBasicMaterial({ color: '#f8fafc' })
  );
  printerTray.position.set(9.6, 0.98, -1.55);
  scene.add(printerTray);

  // Hexagonal Acoustic Wall Art Panels (Executive North & Lounge East)
  const hexMat1 = new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.78 });
  const hexMat2 = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.78 });
  for (let i = 0; i < 6; i++) {
    const hex = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.05, 6),
      i % 2 === 0 ? hexMat1 : hexMat2
    );
    hex.rotation.x = Math.PI / 2;
    hex.position.set(-14.2 + i * 0.45, 2.25 + (i % 2) * 0.26, -13.76);
    scene.add(hex);
  }

  // Physical Dome / Bullet CCTV Security Cameras mounted inside ceiling corners
  for (const preset of CCTV_CAMERAS.slice(1, 5)) {
    const camGroup = new THREE.Group();
    camGroup.position.set(preset.position.x * 0.96, 3.28, preset.position.z * 0.96);
    camGroup.lookAt(preset.lookAt.x, preset.lookAt.y, preset.lookAt.z);

    const mountStalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.03, 0.35, 10),
      frameMat
    );
    mountStalk.position.set(preset.position.x * 0.96, 3.47, preset.position.z * 0.96);
    scene.add(mountStalk);

    const housing = new THREE.Mesh(
      new RoundedBoxGeometry(0.24, 0.2, 0.42, 2, 0.04),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.7, roughness: 0.25 })
    );
    camGroup.add(housing);

    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.08, 16),
      new THREE.MeshPhysicalMaterial({ color: '#020617', roughness: 0.08, clearcoat: 1 })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, -0.01, 0.21);
    camGroup.add(lens);

    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    led.position.set(0.08, 0.075, 0.22);
    camGroup.add(led);
    cctvLeds.push(led);
    scene.add(camGroup);
  }

  // Workstation Builder Closure
  const deskBuilder = (
    x: number,
    z: number,
    facing: number,
    screenTexture: THREE.CanvasTexture,
    agentId: string,
    accentColor: string,
    isExecutive: boolean
  ): THREE.Mesh[] => {
    const forwardX = Math.sin(facing);
    const forwardZ = Math.cos(facing);

    createChairHD(scene, x, z, facing, isExecutive ? '#0f172a' : '#1e293b', isExecutive);

    const deskGroup = new THREE.Group();
    deskGroup.position.set(x + forwardX * 0.85, 0, z + forwardZ * 0.85);
    deskGroup.rotation.y = facing;

    const registerDeskPick = (mesh: THREE.Object3D) => {
      mesh.userData.agentId = agentId;
      pickMeshes.push(mesh);
    };

    // Rounded Beveled Desk Surface (Executive Walnut vs Engineering Slate-Oak)
    const deskTopMat = isExecutive
      ? new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.28, metalness: 0.14 })
      : new THREE.MeshStandardMaterial({ map: oakTex, color: '#cbd5e1', roughness: 0.38, metalness: 0.16 });

    const top = new THREE.Mesh(new RoundedBoxGeometry(1.72, 0.07, 0.84, 3, 0.02), deskTopMat);
    top.position.y = 0.76;
    top.castShadow = true;
    top.receiveShadow = true;
    deskGroup.add(top);

    // Subtle Accent Edge Strip under desk front
    const deskTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.015, 0.015),
      new THREE.MeshBasicMaterial({ color: accentColor })
    );
    deskTrim.position.set(0, 0.72, -0.41);
    deskGroup.add(deskTrim);

    // Desk Mat + RGB Mechanical Keyboard + Sculpted Mouse
    const deskMatMesh = new THREE.Mesh(
      new RoundedBoxGeometry(1.04, 0.012, 0.46, 2, 0.005),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.88 })
    );
    deskMatMesh.position.set(0, 0.8, -0.08);
    deskGroup.add(deskMatMesh);

    const kbMesh = new THREE.Mesh(
      new RoundedBoxGeometry(0.36, 0.018, 0.13, 2, 0.005),
      new THREE.MeshStandardMaterial({ map: keyboardTex, roughness: 0.45, metalness: 0.25 })
    );
    kbMesh.position.set(-0.08, 0.814, -0.22);
    deskGroup.add(kbMesh);

    const mouse = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.026, 0.042, 6, 12),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.32, metalness: 0.2 })
    );
    mouse.rotation.x = Math.PI / 2;
    mouse.position.set(0.34, 0.814, -0.18);
    deskGroup.add(mouse);

    // Brushed Aluminum 3D Virtual Laptop
    const laptopChassisMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      metalness: 0.85,
      roughness: 0.22,
      envMapIntensity: 1.3,
    });
    const laptopBase = new THREE.Mesh(
      new RoundedBoxGeometry(0.46, 0.018, 0.31, 2, 0.006),
      laptopChassisMat
    );
    laptopBase.position.set(-0.02, 0.808, -0.05);
    laptopBase.castShadow = true;
    registerDeskPick(laptopBase);
    deskGroup.add(laptopBase);

    const keybed = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.006, 0.14),
      new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.55 })
    );
    keybed.position.set(-0.02, 0.818, -0.02);
    deskGroup.add(keybed);

    const trackpad = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.004, 0.085),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.28 })
    );
    trackpad.position.set(-0.02, 0.818, -0.14);
    deskGroup.add(trackpad);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(-0.02, 0.815, 0.104);
    lidPivot.rotation.x = -0.28;
    deskGroup.add(lidPivot);

    const lidCover = new THREE.Mesh(
      new RoundedBoxGeometry(0.46, 0.295, 0.015, 2, 0.005),
      laptopChassisMat
    );
    lidCover.position.set(0, 0.148, 0);
    lidCover.castShadow = true;
    registerDeskPick(lidCover);
    lidPivot.add(lidCover);

    const laptopScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.43, 0.26),
      new THREE.MeshBasicMaterial({ map: screenTexture })
    );
    laptopScreen.position.set(0, 0.148, -0.01);
    laptopScreen.rotation.y = Math.PI;
    registerDeskPick(laptopScreen);
    lidPivot.add(laptopScreen);

    // Architectural Steel Desk Frame + Modesty Panel
    const legMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.8,
      roughness: 0.28,
    });
    const legL = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.74, 0.7, 2, 0.015), legMat);
    legL.position.set(-0.76, 0.37, 0);
    legL.castShadow = true;
    const legR = legL.clone();
    legR.position.set(0.76, 0.37, 0);
    deskGroup.add(legL, legR);

    const modesty = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.28, 0.025), trimMat);
    modesty.position.set(0, 0.56, 0.28);
    deskGroup.add(modesty);

    // Under-Desk Drawer Pedestal + Aluminum Handles
    const drawerCab = new THREE.Mesh(
      new RoundedBoxGeometry(0.38, 0.58, 0.54, 2, 0.02),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.22 })
    );
    drawerCab.position.set(0.51, 0.31, 0.04);
    drawerCab.castShadow = true;
    deskGroup.add(drawerCab);
    for (let d = 0; d < 3; d++) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.014, 0.02), frameMat);
      handle.position.set(0.51, 0.16 + d * 0.17, -0.235);
      deskGroup.add(handle);
    }

    // Notebook & Pen on Desk Left Corner
    const deskNote = new THREE.Mesh(
      new RoundedBoxGeometry(0.2, 0.015, 0.26, 2, 0.004),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 })
    );
    deskNote.position.set(-0.56, 0.805, -0.18);
    deskNote.rotation.y = 0.12;
    deskGroup.add(deskNote);

    const pen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.7, roughness: 0.25 })
    );
    pen.rotation.x = Math.PI / 2;
    pen.rotation.z = -0.25;
    pen.position.set(-0.44, 0.806, -0.18);
    deskGroup.add(pen);

    // Articulated Dual VESA Monitor Arm + Ultra-Thin Bezel Displays
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.42, 14), legMat);
    pole.position.set(0, 0.99, 0.28);
    deskGroup.add(pole);

    const screens: THREE.Mesh[] = [laptopScreen];
    for (const offsetX of [-0.41, 0.41]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.028, 0.03), frameMat);
      arm.position.set(offsetX * 0.5, 1.12, 0.26);
      arm.rotation.y = offsetX < 0 ? 0.15 : -0.15;
      deskGroup.add(arm);

      const bezel = new THREE.Mesh(
        new RoundedBoxGeometry(0.6, 0.37, 0.032, 2, 0.01),
        new THREE.MeshStandardMaterial({ color: '#020617', metalness: 0.65, roughness: 0.24 })
      );
      bezel.position.set(offsetX, 1.15, 0.22);
      bezel.rotation.y = offsetX < 0 ? 0.22 : -0.22;
      bezel.castShadow = true;
      registerDeskPick(bezel);
      deskGroup.add(bezel);

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.33),
        new THREE.MeshBasicMaterial({ map: screenTexture })
      );
      screen.position.set(0, 0, -0.02);
      screen.rotation.y = Math.PI;
      registerDeskPick(screen);
      bezel.add(screen);
      screens.push(screen);
    }

    // Coffee Mug on Desk Corner
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.032, 0.08, 14),
      new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.35 })
    );
    mug.position.set(0.64, 0.84, -0.22);
    mug.castShadow = true;
    deskGroup.add(mug);

    // Warm Architectural Desk Lamp for Executive Suite desks
    if (isExecutive) {
      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 14), legMat);
      lampBase.position.set(-0.68, 0.81, 0.14);
      const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 8), legMat);
      lampStem.position.set(-0.68, 0.98, 0.14);
      const lampShade = new THREE.Mesh(
        new THREE.ConeGeometry(0.1, 0.09, 14),
        new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: '#fbbf24',
          emissiveIntensity: 0.55,
          roughness: 0.3,
        })
      );
      lampShade.position.set(-0.64, 1.15, 0.1);
      lampShade.rotation.z = -0.35;
      deskGroup.add(lampBase, lampStem, lampShade);
    }

    scene.add(deskGroup);
    return screens;
  };

  return {
    serverLeds,
    cctvLeds,
    textures,
    hologramRings,
    holoGlobe,
    deskBuilder,
  };
}

function createChairHD(
  scene: THREE.Scene,
  x: number,
  z: number,
  facing: number,
  color: string,
  hasHeadrest: boolean
): void {
  const chair = new THREE.Group();
  chair.position.set(x, 0, z);
  chair.rotation.y = facing;

  const cushionMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.08,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    metalness: 0.85,
    roughness: 0.2,
    envMapIntensity: 1.3,
  });

  const seat = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.085, 0.5, 3, 0.025), cushionMat);
  seat.position.y = 0.46;
  seat.castShadow = true;
  chair.add(seat);

  const back = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.56, 0.075, 3, 0.025), cushionMat);
  back.position.set(0, 0.76, -0.22);
  back.rotation.x = -0.09;
  back.castShadow = true;
  chair.add(back);

  if (hasHeadrest) {
    const headrest = new THREE.Mesh(
      new RoundedBoxGeometry(0.28, 0.14, 0.065, 2, 0.02),
      cushionMat
    );
    headrest.position.set(0, 1.12, -0.25);
    headrest.rotation.x = 0.08;
    chair.add(headrest);
  }

  // Ergonomic Armrests + Vertical Supports
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.04), metalMat);
    post.position.set(side * 0.26, 0.55, -0.04);
    chair.add(post);

    const arm = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.035, 0.34, 2, 0.01), cushionMat);
    arm.position.set(side * 0.26, 0.65, -0.01);
    chair.add(arm);
  }

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.38, 12), metalMat);
  stem.position.y = 0.24;
  chair.add(stem);

  // 5-star Caster Base with Wheels
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI * 2 * i) / 5;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.03, 0.26), metalMat);
    spoke.rotation.y = a;
    spoke.position.set(Math.sin(a) * 0.13, 0.055, Math.cos(a) * 0.13);
    chair.add(spoke);

    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.024, 10),
      new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.7 })
    );
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.sin(a) * 0.25, 0.026, Math.cos(a) * 0.25);
    chair.add(wheel);
  }

  scene.add(chair);
}

function createOfficePlantHD(scene: THREE.Scene, x: number, z: number): void {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.21, 0.48, 22),
    new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.38, metalness: 0.08 })
  );
  pot.position.y = 0.24;
  pot.castShadow = true;
  group.add(pot);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.295, 0.022, 10, 24),
    new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.35 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.48;
  group.add(rim);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.03, 18),
    new THREE.MeshStandardMaterial({ color: '#3f2e21', roughness: 0.95 })
  );
  soil.position.y = 0.46;
  group.add(soil);

  const stemMat = new THREE.MeshStandardMaterial({ color: '#365314', roughness: 0.8 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.58 });
  const leafMatAlt = new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.52 });

  // Natural river-pebble mulch over soil
  const pebbleMat = new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.75 });
  for (let p = 0; p < 7; p++) {
    const a = (Math.PI * 2 * p) / 7;
    const peb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.036, 0), pebbleMat);
    peb.scale.set(1.2, 0.55, 1.0);
    peb.position.set(Math.cos(a) * 0.16, 0.48, Math.sin(a) * 0.16);
    group.add(peb);
  }

  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI * 2 * i) / 12 + (i % 2) * 0.15;
    const isOuter = i % 2 === 0;
    const height = isOuter ? 0.42 + (i % 3) * 0.1 : 0.62 + (i % 3) * 0.12;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, height, 8), stemMat);
    const radial = isOuter ? 0.1 : 0.05;
    stem.position.set(Math.cos(angle) * radial, 0.46 + height * 0.42, Math.sin(angle) * radial);
    stem.rotation.z = -Math.cos(angle) * (isOuter ? 0.36 : 0.16);
    stem.rotation.x = Math.sin(angle) * (isOuter ? 0.36 : 0.16);
    group.add(stem);

    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(isOuter ? 0.18 : 0.145, 12, 10),
      i % 2 === 0 ? leafMat : leafMatAlt
    );
    leaf.scale.set(0.58, 1.48, 0.18);
    const leafDist = isOuter ? 0.24 : 0.13;
    leaf.position.set(
      Math.cos(angle) * leafDist,
      0.54 + height * 0.76,
      Math.sin(angle) * leafDist
    );
    leaf.rotation.z = -Math.cos(angle) * (isOuter ? 0.75 : 0.35);
    leaf.rotation.x = Math.sin(angle) * (isOuter ? 0.75 : 0.35);
    leaf.castShadow = true;
    group.add(leaf);
  }

  scene.add(group);
}

function createFloorTextMesh(
  text: string,
  width: number,
  anisotropy: number,
  trackTex: <T extends THREE.Texture>(t: T) => T
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.46)';
  ctx.font = 'bold 48px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 64);

  const texture = trackTex(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.min(width, 9), 1.1),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true })
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
