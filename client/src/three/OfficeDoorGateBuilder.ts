import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface AnimatedGateOrDoor {
  x: number;
  y: number;
  z: number;
  triggerRadius: number;
  update: (openAmount: number, isOpen: boolean) => void;
}

export interface DoorGateBuildResult {
  items: AnimatedGateOrDoor[];
  textures: THREE.Texture[];
}

interface SlidingDoorConfig {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  rotY: number;
  wallTopY?: number;
  isSecurity?: boolean;
  label?: string;
}

function createDoorSignTexture(text: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#06101f';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 88);

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(38, 48, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 270, 48, 410);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildDoorsAndSecurityGatesHD(scene: THREE.Scene): DoorGateBuildResult {
  const items: AnimatedGateOrDoor[] = [];
  const textures: THREE.Texture[] = [];

  const frameMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.85,
    roughness: 0.24,
    envMapIntensity: 1.3,
  });
  const securityFrameMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.88,
    roughness: 0.28,
  });
  const glassDoorMat = new THREE.MeshPhysicalMaterial({
    color: '#a5f3fc',
    transparent: true,
    opacity: 0.34,
    roughness: 0.06,
    metalness: 0.12,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const securityGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#0284c7',
    transparent: true,
    opacity: 0.45,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.92,
    roughness: 0.16,
  });

  const buildSlidingDoor = (cfg: SlidingDoorConfig): void => {
    const group = new THREE.Group();
    group.position.set(cfg.x, cfg.y, cfg.z);
    group.rotation.y = cfg.rotY;

    const halfW = cfg.width / 2;
    const doorH = Math.min(cfg.height, 2.45);
    const panelW = halfW * 0.96;
    const fMat = cfg.isSecurity ? securityFrameMat : frameMat;
    const gMat = cfg.isSecurity ? securityGlassMat : glassDoorMat;

    // Jamb Posts + Header Lintel
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, cfg.height, 0.24),
        fMat
      );
      jamb.position.set(side * halfW, cfg.height / 2, 0);
      jamb.castShadow = true;
      group.add(jamb);
    }

    const header = new THREE.Mesh(
      new RoundedBoxGeometry(cfg.width + 0.16, 0.14, 0.26, 2, 0.02),
      fMat
    );
    header.position.set(0, doorH + 0.07, 0);
    header.castShadow = true;
    group.add(header);

    // Transom glass above sliding door if wall is taller
    const topH = (cfg.wallTopY ?? cfg.height) - (doorH + 0.14);
    if (topH > 0.12) {
      const transom = new THREE.Mesh(new THREE.BoxGeometry(cfg.width, topH, 0.06), gMat);
      transom.position.set(0, doorH + 0.14 + topH / 2, 0);
      group.add(transom);
    }

    // Optional Illuminated Overhead Signage
    if (cfg.label) {
      const tex = createDoorSignTexture(cfg.label, cfg.isSecurity ? '#f59e0b' : '#38bdf8');
      textures.push(tex);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(cfg.width * 0.72, 2.5), 0.36),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
      );
      sign.position.set(0, doorH + 0.32, 0.14);
      group.add(sign);
    }

    // Left & Right Sliding Glass Leaves with Chrome Handles
    const makeLeaf = (side: -1 | 1) => {
      const leaf = new THREE.Group();
      leaf.position.set(side * (panelW / 2), doorH / 2, 0);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(panelW, doorH - 0.04, 0.04), gMat);
      leaf.add(glass);

      const railTop = new THREE.Mesh(new THREE.BoxGeometry(panelW, 0.06, 0.06), fMat);
      railTop.position.y = doorH / 2 - 0.04;
      const railBot = new THREE.Mesh(new THREE.BoxGeometry(panelW, 0.08, 0.06), fMat);
      railBot.position.y = -doorH / 2 + 0.04;
      leaf.add(railTop, railBot);

      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.56, 10),
        chromeMat
      );
      handle.position.set(-side * (panelW * 0.4), 0, 0.04);
      leaf.add(handle);

      const handleBack = handle.clone();
      handleBack.position.z = -0.04;
      leaf.add(handleBack);

      group.add(leaf);
      return leaf;
    };

    const leftLeaf = makeLeaf(-1);
    const rightLeaf = makeLeaf(1);

    // Keycard / Biometric Badge Scanner Pillar + Status LED
    const ledMat = new THREE.MeshBasicMaterial({
      color: cfg.isSecurity ? 0xf59e0b : 0x38bdf8,
    });
    const reader = new THREE.Mesh(
      new RoundedBoxGeometry(0.09, 0.18, 0.06, 2, 0.01),
      securityFrameMat
    );
    reader.position.set(-halfW - 0.1, 1.24, 0.14);
    group.add(reader);

    const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), ledMat);
    statusLed.position.set(-halfW - 0.1, 1.28, 0.17);
    group.add(statusLed);

    const statusLedBack = statusLed.clone();
    statusLedBack.position.z = -0.17;
    group.add(statusLedBack);

    scene.add(group);

    const slideDist = panelW * 0.88;
    const baseLeftX = -panelW / 2;
    const baseRightX = panelW / 2;

    items.push({
      x: cfg.x,
      y: cfg.y,
      z: cfg.z,
      triggerRadius: Math.max(2.4, halfW + 1.0),
      update: (openAmount, isOpen) => {
        leftLeaf.position.x = baseLeftX - openAmount * slideDist;
        rightLeaf.position.x = baseRightX + openAmount * slideDist;
        ledMat.color.setHex(
          isOpen ? 0x22c55e : cfg.isSecurity ? 0xf59e0b : 0x38bdf8
        );
      },
    });
  };

  // ==========================================================
  // 1. MAIN BUILDING ENTRANCE DOORS (x = 0, z = 14)
  // ==========================================================
  buildSlidingDoor({
    x: 0,
    y: 0,
    z: 14,
    width: 4.8,
    height: 3.6,
    rotY: 0,
    wallTopY: 3.6,
    label: 'MAIN LOBBY // AI HQ',
  });

  // ==========================================================
  // 2. MAIN LOBBY SECURITY TURNSTILE SPEED-GATE (x = 0, z = 12.75)
  // ==========================================================
  const gateGroup = new THREE.Group();
  gateGroup.position.set(0, 0, 12.75);

  const gatePedestalMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    metalness: 0.88,
    roughness: 0.22,
    envMapIntensity: 1.4,
  });
  const flapGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.52,
    roughness: 0.06,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });
  const gateLedMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // 3 Brushed Pedestal Housings forming 2 Pass-Through Security Lanes
  for (const px of [-1.25, 0, 1.25]) {
    const pod = new THREE.Mesh(
      new RoundedBoxGeometry(0.22, 1.02, 1.18, 2, 0.04),
      gatePedestalMat
    );
    pod.position.set(px, 0.51, 0);
    pod.castShadow = true;
    gateGroup.add(pod);

    const topAccent = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.95), gateLedMat);
    topAccent.position.set(px, 1.03, 0);
    gateGroup.add(topAccent);

    // RFID Badge Tap Pad on top
    const tapPad = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.02, 0.18, 2, 0.01), chromeMat);
    tapPad.position.set(px, 1.03, 0.45);
    gateGroup.add(tapPad);
  }

  // Animated Swing-Barrier Acrylic Flaps for Left & Right Lanes
  const makeFlapPivot = (pivotX: number, dir: 1 | -1) => {
    const pivot = new THREE.Group();
    pivot.position.set(pivotX, 0.62, 0);
    const wing = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.62, 0.03, 2, 0.01), flapGlassMat);
    wing.position.set(dir * 0.25, 0, 0);
    pivot.add(wing);
    gateGroup.add(pivot);
    return pivot;
  };

  const flapL1 = makeFlapPivot(-1.14, 1);
  const flapL2 = makeFlapPivot(-0.11, -1);
  const flapR1 = makeFlapPivot(0.11, 1);
  const flapR2 = makeFlapPivot(1.14, -1);

  scene.add(gateGroup);
  items.push({
    x: 0,
    y: 0,
    z: 12.75,
    triggerRadius: 2.8,
    update: (openAmount, isOpen) => {
      const swing = openAmount * (Math.PI * 0.48);
      flapL1.rotation.y = swing;
      flapL2.rotation.y = -swing;
      flapR1.rotation.y = swing;
      flapR2.rotation.y = -swing;
      gateLedMat.color.setHex(isOpen ? 0x22c55e : 0x38bdf8);
    },
  });

  // ==========================================================
  // 3. INTERIOR ROOM SLIDING GLASS DOORS & SERVER SECURITY GATE
  // ==========================================================
  // Executive Suite South Doorway (x: -13.2 .. -9.6, z: -2.2)
  buildSlidingDoor({
    x: -11.4,
    y: 0,
    z: -2.2,
    width: 3.6,
    height: 2.9,
    rotY: 0,
    wallTopY: 2.9,
    label: 'EXECUTIVE SUITE',
  });

  // Executive <-> Boardroom Doorway (x: -3.9, z: -8.9 .. -6.2)
  buildSlidingDoor({
    x: -3.9,
    y: 0,
    z: -7.55,
    width: 2.7,
    height: 2.9,
    rotY: Math.PI / 2,
    wallTopY: 2.9,
  });

  // Boardroom South Doorway (x: 0.2 .. 3.0, z: -2.2)
  buildSlidingDoor({
    x: 1.6,
    y: 0,
    z: -2.2,
    width: 2.8,
    height: 2.9,
    rotY: 0,
    wallTopY: 2.9,
    label: 'GLASS BOARDROOM',
  });

  // Data & DevOps Core High-Security Biometric Gate (x: 11.3 .. 15.0, z: -2.2)
  buildSlidingDoor({
    x: 13.15,
    y: 0,
    z: -2.2,
    width: 3.7,
    height: 3.2,
    rotY: 0,
    wallTopY: 3.2,
    isSecurity: true,
    label: 'DATA CORE // SECURE GATE',
  });

  // Engineering <-> Business Hub Half-Height Access Gate (x: 2.65, z: 6.0 .. 9.0)
  buildSlidingDoor({
    x: 2.65,
    y: 0,
    z: 7.5,
    width: 3.0,
    height: 1.6,
    rotY: Math.PI / 2,
    wallTopY: 1.6,
  });

  // ==========================================================
  // 4. ROOFTOP PENTHOUSE ENTRANCE DOOR & SKY GARDEN GATE
  // ==========================================================
  // Rooftop Penthouse Sliding Glass Doors (x: 4.7, z: 1.4, y: 3.92)
  buildSlidingDoor({
    x: 4.7,
    y: 3.92,
    z: 1.4,
    width: 3.3,
    height: 2.15,
    rotY: 0,
    wallTopY: 2.15,
    label: 'ROOFTOP ACCESS',
  });

  // Rooftop Sky Garden Terrace Glass Gate (x: 7.82, z: 3.8, y: 3.96)
  buildSlidingDoor({
    x: 7.82,
    y: 3.96,
    z: 3.8,
    width: 2.2,
    height: 1.15,
    rotY: Math.PI / 2,
    wallTopY: 1.15,
  });

  return { items, textures };
}
