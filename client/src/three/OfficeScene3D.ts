import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BOARDROOM_SEATS,
  CCTV_CAMERAS,
  OFFICE_BOUNDS,
  OFFICE_WALLS,
  OFFICE_ZONES,
} from '../../../shared/officeLayout';
import { COMPANY_ROSTER } from '../../../shared/roster';
import type { AgentActivityState, AgentRuntimeState, CctvCameraPreset } from '../../../shared/types';

interface CharacterRig {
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

interface GhostObserverRig {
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
  walkPhase: number;
  targetRotY: number;
}

const ACTIVITY_COLORS: Record<AgentActivityState, number> = {
  idle: 0x64748b,
  walking: 0x38bdf8,
  working: 0x22c55e,
  meeting: 0xf59e0b,
  reviewing: 0xa855f7,
  deploying: 0xef4444,
  break: 0x10b981,
};

export class OfficeScene3D {
  private readonly container: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly primaryCamera: THREE.PerspectiveCamera;
  private readonly quadCameras: THREE.PerspectiveCamera[] = [];
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private readonly rigs = new Map<string, CharacterRig>();
  private readonly pickMeshes: THREE.Object3D[] = [];
  private readonly serverLeds: THREE.Mesh[] = [];
  private readonly cctvLeds: THREE.Mesh[] = [];
  private readonly selectionRing: THREE.Mesh;

  private activeCameraId = 'cam-01';
  private quadMode = false;
  private selectedAgentId: string | null = null;
  private followSelected = false;
  private ghostMode = false;
  private ghostRig!: GhostObserverRig;
  private lastGhostZone = '';
  private readonly pressedKeys = new Set<string>();
  private ghostVirtualInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
  };
  private rafId = 0;
  private lastFrameMs = performance.now();
  private resizeObserver: ResizeObserver;
  private onSelectAgentCallback?: (agentId: string | null) => void;
  private onSelectCameraCallback?: (cameraId: string) => void;
  private onGhostZoneChangeCallback?: (zoneLabel: string) => void;

  constructor(
    container: HTMLElement,
    callbacks?: {
      onSelectAgent?: (agentId: string | null) => void;
      onSelectCamera?: (cameraId: string) => void;
      onGhostZoneChange?: (zoneLabel: string) => void;
    }
  ) {
    this.container = container;
    this.onSelectAgentCallback = callbacks?.onSelectAgent;
    this.onSelectCameraCallback = callbacks?.onSelectCamera;
    this.onGhostZoneChangeCallback = callbacks?.onGhostZoneChange;

    this.scene.background = new THREE.Color('#060b14');
    this.scene.fog = new THREE.FogExp2('#060b14', 0.011);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    const initialPreset = CCTV_CAMERAS[0];
    this.primaryCamera = new THREE.PerspectiveCamera(
      initialPreset.fov,
      width / height,
      0.1,
      140
    );
    this.primaryCamera.position.set(
      initialPreset.position.x,
      initialPreset.position.y,
      initialPreset.position.z
    );

    // 4 dedicated cameras for Quad-Cam 2x2 CCTV matrix (CAM-02..CAM-05)
    for (const preset of CCTV_CAMERAS.slice(1, 5)) {
      const cam = new THREE.PerspectiveCamera(preset.fov, width / height, 0.1, 140);
      cam.position.set(preset.position.x, preset.position.y, preset.position.z);
      cam.lookAt(preset.lookAt.x, preset.lookAt.y, preset.lookAt.z);
      this.quadCameras.push(cam);
    }

    this.controls = new OrbitControls(this.primaryCamera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 46;
    this.controls.target.set(
      initialPreset.lookAt.x,
      initialPreset.lookAt.y,
      initialPreset.lookAt.z
    );
    this.controls.update();

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.62, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.03;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.setupLighting();
    this.buildOfficeEnvironment();
    this.buildCharacters();
    this.buildGhostObserver();

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.35);
    keyLight.position.set(-14, 24, 16);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 70;
    keyLight.shadow.camera.left = -24;
    keyLight.shadow.camera.right = 24;
    keyLight.shadow.camera.top = 20;
    keyLight.shadow.camera.bottom = -20;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // Architectural rim light for crisp 3D depth
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(18, 12, -16);
    this.scene.add(rimLight);

    // Subtle zone ceiling fill lights + warm lounge accent
    const zoneLights: Array<[number, number, number, number, number]> = [
      [-11, 5.2, -8, 0xfef3c7, 0.65],
      [1.4, 5.2, -7.8, 0x93c5fd, 0.75],
      [13, 5.2, -8, 0x22d3ee, 0.6],
      [-9, 5.2, 7, 0x60a5fa, 0.7],
      [8, 5.2, 7, 0x6ee7b7, 0.6],
      [16.5, 3.8, 7.2, 0xfbbf24, 0.85],
    ];
    for (const [x, y, z, color, intensity] of zoneLights) {
      const pt = new THREE.PointLight(color, intensity, 20, 1.45);
      pt.position.set(x, y, z);
      this.scene.add(pt);
    }
  }

  private createCanvasTexture(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D) => void
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    draw(ctx);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  private buildOfficeEnvironment(): void {
    // Polished terrazzo/concrete corridor floor with procedural tile texture
    const tileTex = this.createCanvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = '#0d1526';
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#18243d';
      ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, 128, 128);
      ctx.strokeRect(128, 0, 128, 128);
      ctx.strokeRect(0, 128, 128, 128);
      ctx.strokeRect(128, 128, 128, 128);
    });
    tileTex.repeat.set(14, 10);

    const baseFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 34),
      new THREE.MeshStandardMaterial({
        map: tileTex,
        roughness: 0.42,
        metalness: 0.18,
      })
    );
    baseFloor.rotation.x = -Math.PI / 2;
    baseFloor.receiveShadow = true;
    this.scene.add(baseFloor);

    // Acoustic textured carpets + glowing zone LED perimeter strips
    const zoneAccentMap: Record<string, number> = {
      executive_suite: 0xf59e0b,
      boardroom: 0x6366f1,
      server_room: 0x06b6d4,
      engineering_bullpen: 0x3b82f6,
      business_hub: 0x10b981,
      lounge: 0xf59e0b,
    };

    const carpetTex = this.createCanvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      for (let y = 0; y < 128; y += 8) {
        for (let x = (y % 16 === 0 ? 0 : 4); x < 128; x += 8) {
          ctx.fillRect(x, y, 4, 4);
        }
      }
    });
    carpetTex.repeat.set(8, 6);

    for (const zone of OFFICE_ZONES) {
      const w = zone.x2 - zone.x1;
      const d = zone.z2 - zone.z1;
      const cx = (zone.x1 + zone.x2) / 2;
      const cz = (zone.z1 + zone.z2) / 2;

      const carpet = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshStandardMaterial({
          color: zone.floorColor,
          map: carpetTex,
          roughness: 0.88,
          metalness: 0.05,
        })
      );
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(cx, 0.01, cz);
      carpet.receiveShadow = true;
      this.scene.add(carpet);

      const accentHex = zoneAccentMap[zone.id] ?? 0x38bdf8;
      const borderEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, d));
      const border = new THREE.LineSegments(
        borderEdges,
        new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.55,
        })
      );
      border.position.set(cx, 0.022, cz);
      this.scene.add(border);

      const labelMesh = this.createFloorTextMesh(zone.label, w * 0.75);
      labelMesh.position.set(cx, 0.026, zone.z2 - 0.75);
      this.scene.add(labelMesh);
    }

    // Architectural Walls, Baseboards & Glass Mullion Partitions
    const solidWallMat = new THREE.MeshStandardMaterial({
      color: '#182234',
      roughness: 0.65,
      metalness: 0.22,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.4,
      metalness: 0.55,
    });
    const glassWallMat = new THREE.MeshPhysicalMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.18,
      roughness: 0.08,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.35,
      metalness: 0.68,
    });

    for (const w of OFFICE_WALLS) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w.width, w.height, w.depth),
        w.glass ? glassWallMat : solidWallMat
      );
      mesh.position.set(w.x, w.height / 2, w.z);
      mesh.castShadow = !w.glass;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Baseboard trim
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(w.width + 0.02, 0.14, w.depth + 0.04),
        trimMat
      );
      base.position.set(w.x, 0.07, w.z);
      this.scene.add(base);

      if (w.glass) {
        const topRail = new THREE.Mesh(
          new THREE.BoxGeometry(w.width, 0.09, w.depth + 0.06),
          frameMat
        );
        topRail.position.set(w.x, w.height, w.z);
        this.scene.add(topRail);

        // Vertical aluminum mullions
        const span = Math.max(w.width, w.depth);
        const count = Math.max(2, Math.floor(span / 2.2));
        for (let i = 0; i <= count; i++) {
          const offset = -span / 2 + (span * i) / count;
          const mullion = new THREE.Mesh(
            new THREE.BoxGeometry(0.06, w.height, 0.08),
            frameMat
          );
          mullion.position.set(
            w.width >= w.depth ? w.x + offset : w.x,
            w.height / 2,
            w.width >= w.depth ? w.z : w.z + offset
          );
          this.scene.add(mullion);
        }
      }
    }

    // Suspended Linear Ceiling Light Fixtures
    const fixturePositions: Array<[number, number, number]> = [
      [-12, -8.5, 8],
      [1.4, -7.8, 5],
      [-9, 6.6, 12],
      [8.2, 6.6, 7],
    ];
    for (const [fx, fz, len] of fixturePositions) {
      const fixture = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.06, 0.22),
        new THREE.MeshBasicMaterial({ color: '#e0f2fe' })
      );
      fixture.position.set(fx, 3.85, fz);
      this.scene.add(fixture);
    }

    // Boardroom Conference Table (Walnut + Glass Center Inlay + Speakerphone)
    const tableTop = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.1, 2.2),
      new THREE.MeshStandardMaterial({ color: '#452c1e', roughness: 0.32, metalness: 0.15 })
    );
    tableTop.position.set(1.4, 0.78, -7.8);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    this.scene.add(tableTop);

    const glassInlay = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 0.02, 0.9),
      new THREE.MeshPhysicalMaterial({ color: '#0ea5e9', transparent: true, opacity: 0.4, roughness: 0.1 })
    );
    glassInlay.position.set(1.4, 0.835, -7.8);
    this.scene.add(glassInlay);

    const tableBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.74, 0.85),
      frameMat
    );
    tableBase.position.set(1.4, 0.37, -7.8);
    this.scene.add(tableBase);

    // Tabletop conference speakerphone & notebooks
    const speakerphone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.05, 16),
      new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.7 })
    );
    speakerphone.position.set(1.4, 0.86, -7.8);
    this.scene.add(speakerphone);

    for (const seat of BOARDROOM_SEATS) {
      const angle = Math.atan2(1.4 - seat.x, -7.8 - seat.z);
      this.createChair(seat.x, seat.z, angle, '#1d4ed8');
    }

    // Boardroom Wall Presentation Display with Live Telemetry Texture
    const screenFrame = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, 1.85, 0.12),
      new THREE.MeshStandardMaterial({ color: '#020617', metalness: 0.75, roughness: 0.25 })
    );
    screenFrame.position.set(1.4, 2.05, -13.7);
    this.scene.add(screenFrame);

    const boardTex = this.createCanvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = '#061224';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('AI VIRTUAL COMPANY // EXEC TELEMETRY', 24, 38);
      const bars = [120, 155, 138, 178, 195, 225];
      bars.forEach((h, idx) => {
        ctx.fillStyle = idx === bars.length - 1 ? '#10b981' : '#0ea5e9';
        ctx.fillRect(36 + idx * 72, 225 - h * 0.65, 42, h * 0.65);
      });
    });
    const screenGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.75, 1.62),
      new THREE.MeshBasicMaterial({ map: boardTex })
    );
    screenGlow.position.set(1.4, 2.05, -13.62);
    this.scene.add(screenGlow);

    // Engineering Sprint Kanban Whiteboard on West Wall
    const wbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 1.6, 3.4),
      frameMat
    );
    wbFrame.position.set(-19.72, 1.9, 6.8);
    this.scene.add(wbFrame);

    const wbTex = this.createCanvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('SPRINT BOARD · ENGINEERING', 22, 30);
      const cols = ['#38bdf8', '#a855f7', '#22c55e'];
      for (let c = 0; c < 3; c++) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.strokeRect(18 + c * 162, 46, 150, 194);
        ctx.fillStyle = cols[c];
        for (let r = 0; r < 3; r++) {
          ctx.fillRect(28 + c * 162, 60 + r * 54, 130, 38);
        }
      }
    });
    const wbPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.4),
      new THREE.MeshBasicMaterial({ map: wbTex })
    );
    wbPlane.rotation.y = Math.PI / 2;
    wbPlane.position.set(-19.65, 1.9, 6.8);
    this.scene.add(wbPlane);

    // Server Room Racks with Blade Units, Cable Trays & Blinking LEDs
    const rackPositions: Array<[number, number]> = [
      [10.5, -11.5],
      [13.0, -11.5],
      [15.5, -11.5],
      [10.5, -6.5],
      [15.5, -6.5],
    ];
    const rackMat = new THREE.MeshStandardMaterial({
      color: '#090d16',
      roughness: 0.45,
      metalness: 0.7,
    });
    for (const [rx, rz] of rackPositions) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.55, 1.0), rackMat);
      rack.position.set(rx, 1.275, rz);
      rack.castShadow = true;
      this.scene.add(rack);

      // Horizontal server blades
      for (let b = 0; b < 5; b++) {
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 0.24, 0.04),
          new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.6 })
        );
        blade.position.set(rx, 0.45 + b * 0.42, rz + 0.51);
        this.scene.add(blade);
      }

      for (let i = 0; i < 4; i++) {
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.045, 0.05),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x22c55e : 0x38bdf8 })
        );
        led.position.set(rx - 0.35 + i * 0.22, 0.7 + i * 0.42, rz + 0.535);
        this.scene.add(led);
        this.serverLeds.push(led);
      }
    }

    // Overhead Server Cable Tray
    const cableTray = new THREE.Mesh(
      new THREE.BoxGeometry(7.0, 0.1, 0.55),
      new THREE.MeshStandardMaterial({ color: '#0284c7', metalness: 0.6, roughness: 0.4 })
    );
    cableTray.position.set(13.0, 2.75, -11.5);
    this.scene.add(cableTray);

    // Coffee Lounge: Wood-Slat Espresso Bar, Chrome Machine, Sofa + Pillows + Coffee Table
    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.02, 3.6),
      new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.5 })
    );
    counter.position.set(17.8, 0.51, 4.0);
    counter.castShadow = true;
    this.scene.add(counter);

    const counterTop = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.08, 3.7),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.25, metalness: 0.1 })
    );
    counterTop.position.set(17.8, 1.04, 4.0);
    this.scene.add(counterTop);

    const espresso = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.55, 0.72),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.88, roughness: 0.2 })
    );
    espresso.position.set(17.8, 1.35, 3.6);
    this.scene.add(espresso);

    const brewGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.1, 0.22),
      new THREE.MeshBasicMaterial({ color: '#f59e0b' })
    );
    brewGlow.position.set(17.48, 1.4, 3.6);
    this.scene.add(brewGlow);

    // Barstools along espresso bar
    for (const sz of [3.0, 4.2, 5.2]) {
      const stoolSeat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.07, 14),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 })
      );
      stoolSeat.position.set(16.65, 0.68, sz);
      this.scene.add(stoolSeat);

      const stoolLeg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.18, 0.66, 10),
        frameMat
      );
      stoolLeg.position.set(16.65, 0.33, sz);
      this.scene.add(stoolLeg);
    }

    // Lounge Sofa + Accent Pillows + Glass Coffee Table
    const sofaBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.42, 1.15),
      new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.82 })
    );
    sofaBase.position.set(16.5, 0.22, 10.5);
    sofaBase.castShadow = true;
    this.scene.add(sofaBase);

    const sofaBack = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.55, 0.24),
      new THREE.MeshStandardMaterial({ color: '#115e59', roughness: 0.85 })
    );
    sofaBack.position.set(16.5, 0.55, 10.95);
    this.scene.add(sofaBack);

    for (const px of [15.75, 17.25]) {
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.3, 0.14),
        new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.8 })
      );
      pillow.position.set(px, 0.54, 10.72);
      pillow.rotation.x = -0.22;
      this.scene.add(pillow);
    }

    const loungeTable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.05, 18),
      new THREE.MeshPhysicalMaterial({ color: '#bae6fd', transparent: true, opacity: 0.45, roughness: 0.1 })
    );
    loungeTable.position.set(16.5, 0.42, 9.0);
    this.scene.add(loungeTable);

    // Decorative Multi-Leaf Indoor Office Plants
    const plantSpots: Array<[number, number]> = [
      [-18.8, -13.0],
      [-4.6, -3.0],
      [-18.8, 12.8],
      [14.4, 2.2],
      [18.8, 12.8],
    ];
    for (const [px, pz] of plantSpots) {
      this.createOfficePlant(px, pz);
    }

    // Physical CCTV Camera Housing Domes in the 3D scene
    for (const preset of CCTV_CAMERAS.slice(1)) {
      const camGroup = new THREE.Group();
      camGroup.position.set(preset.position.x * 0.96, 3.3, preset.position.z * 0.96);
      camGroup.lookAt(preset.lookAt.x, preset.lookAt.y, preset.lookAt.z);

      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.2, 0.42),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.65, roughness: 0.28 })
      );
      camGroup.add(housing);

      const led = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xef4444 })
      );
      led.position.set(0.08, 0.08, 0.22);
      camGroup.add(led);
      this.cctvLeds.push(led);
      this.scene.add(camGroup);
    }
  }

  private createChair(x: number, z: number, facing: number, color: string): void {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = facing;

    const cushionMat = new THREE.MeshStandardMaterial({ color, roughness: 0.68 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.78, roughness: 0.25 });

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.075, 0.48), cushionMat);
    seat.position.y = 0.46;
    seat.castShadow = true;
    chair.add(seat);

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.07), cushionMat);
    back.position.set(0, 0.75, -0.22);
    back.rotation.x = -0.08;
    back.castShadow = true;
    chair.add(back);

    // Ergonomic Armrests
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.34), metalMat);
      arm.position.set(side * 0.25, 0.64, -0.02);
      chair.add(arm);
    }

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.4, 8), metalMat);
    stem.position.y = 0.23;
    chair.add(stem);

    // 5-star caster base
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.24), metalMat);
      spoke.rotation.y = (Math.PI * 2 * i) / 5;
      spoke.position.set(
        Math.sin(spoke.rotation.y) * 0.12,
        0.04,
        Math.cos(spoke.rotation.y) * 0.12
      );
      chair.add(spoke);
    }

    this.scene.add(chair);
  }

  private createOfficePlant(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.2, 0.45, 14),
      new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.5 })
    );
    pot.position.y = 0.225;
    pot.castShadow = true;
    group.add(pot);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: '#3f2e21', roughness: 0.95 })
    );
    soil.position.y = 0.44;
    group.add(soil);

    const leafMat = new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.75 });
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * 2 * i) / 6;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), leafMat);
      leaf.scale.set(0.65, 1.35, 0.35);
      leaf.position.set(
        Math.cos(angle) * 0.16,
        0.72 + (i % 2) * 0.16,
        Math.sin(angle) * 0.16
      );
      leaf.rotation.z = -Math.cos(angle) * 0.45;
      leaf.rotation.x = Math.sin(angle) * 0.45;
      leaf.castShadow = true;
      group.add(leaf);
    }

    this.scene.add(group);
  }

  private createDeskForAgent(
    x: number,
    z: number,
    facing: number,
    screenTexture: THREE.CanvasTexture,
    agentId: string
  ): THREE.Mesh[] {
    const forwardX = Math.sin(facing);
    const forwardZ = Math.cos(facing);

    this.createChair(x, z, facing, '#1e293b');

    const deskGroup = new THREE.Group();
    deskGroup.position.set(x + forwardX * 0.85, 0, z + forwardZ * 0.85);
    deskGroup.rotation.y = facing;

    const registerDeskPick = (mesh: THREE.Object3D) => {
      mesh.userData.agentId = agentId;
      this.pickMeshes.push(mesh);
    };

    // Warm slate/oak top
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(1.66, 0.07, 0.82),
      new THREE.MeshStandardMaterial({ color: '#3b4252', roughness: 0.42, metalness: 0.18 })
    );
    top.position.y = 0.76;
    top.castShadow = true;
    top.receiveShadow = true;
    deskGroup.add(top);

    // Desk Mat + Wireless Mouse
    const mat = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.012, 0.44),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 })
    );
    mat.position.set(0, 0.8, -0.1);
    deskGroup.add(mat);

    const mouse = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.025, 0.04, 4, 8),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.4 })
    );
    mouse.rotation.x = Math.PI / 2;
    mouse.position.set(0.32, 0.812, -0.14);
    deskGroup.add(mouse);

    // Physical 3D Virtual Laptop centered in front of the agent
    const laptopChassisMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.78,
      roughness: 0.25,
    });
    const laptopBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.016, 0.31),
      laptopChassisMat
    );
    laptopBase.position.set(-0.03, 0.806, -0.15);
    laptopBase.castShadow = true;
    registerDeskPick(laptopBase);
    deskGroup.add(laptopBase);

    const keybed = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.006, 0.14),
      new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.55 })
    );
    keybed.position.set(-0.03, 0.816, -0.12);
    deskGroup.add(keybed);

    const trackpad = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.004, 0.085),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.3 })
    );
    trackpad.position.set(-0.03, 0.816, -0.24);
    deskGroup.add(trackpad);

    // Hinged laptop lid tilted open (~106°) so screen is visible from behind/above
    const lidPivot = new THREE.Group();
    lidPivot.position.set(-0.03, 0.814, 0.004);
    lidPivot.rotation.x = -0.28;
    deskGroup.add(lidPivot);

    const lidCover = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.29, 0.014),
      laptopChassisMat
    );
    lidCover.position.set(0, 0.145, 0);
    lidCover.castShadow = true;
    registerDeskPick(lidCover);
    lidPivot.add(lidCover);

    const laptopScreenMat = new THREE.MeshBasicMaterial({ map: screenTexture });
    const laptopScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.43, 0.255),
      laptopScreenMat
    );
    laptopScreen.position.set(0, 0.145, -0.009);
    laptopScreen.rotation.y = Math.PI;
    registerDeskPick(laptopScreen);
    lidPivot.add(laptopScreen);

    // Steel legs
    const legMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.75 });
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.74, 0.68), legMat);
    legL.position.set(-0.74, 0.37, 0);
    const legR = legL.clone();
    legR.position.set(0.74, 0.37, 0);
    deskGroup.add(legL, legR);

    // Dual Monitors + Stands sharing Live Virtual Screen CanvasTexture
    const screens: THREE.Mesh[] = [laptopScreen];
    for (const offsetX of [-0.39, 0.39]) {
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.05, 0.25, 8),
        legMat
      );
      stand.position.set(offsetX, 0.88, 0.24);
      deskGroup.add(stand);

      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.36, 0.036),
        new THREE.MeshStandardMaterial({ color: '#020617', metalness: 0.55 })
      );
      bezel.position.set(offsetX, 1.12, 0.2);
      bezel.rotation.y = offsetX < 0 ? 0.18 : -0.18;
      registerDeskPick(bezel);
      deskGroup.add(bezel);

      const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.53, 0.31), screenMat);
      screen.position.set(0, 0, -0.022);
      screen.rotation.y = Math.PI;
      registerDeskPick(screen);
      bezel.add(screen);
      screens.push(screen);
    }

    this.scene.add(deskGroup);
    return screens;
  }

  private buildCharacters(): void {
    for (const bp of COMPANY_ROSTER) {
      const isFemale = bp.gender === 'female';
      const app = bp.appearance;

      const screenCanvas = document.createElement('canvas');
      screenCanvas.width = 320;
      screenCanvas.height = 200;
      const screenCtx = screenCanvas.getContext('2d')!;
      const screenTexture = new THREE.CanvasTexture(screenCanvas);
      screenTexture.colorSpace = THREE.SRGBColorSpace;

      const monitorScreens = this.createDeskForAgent(
        bp.deskPos.x,
        bp.deskPos.z,
        bp.deskFacing,
        screenTexture,
        bp.id
      );

      const root = new THREE.Group();
      root.position.set(bp.deskPos.x, 0, bp.deskPos.z);
      root.rotation.y = bp.deskFacing;

      const statusRing = new THREE.Mesh(
        new THREE.RingGeometry(0.32, 0.42, 28),
        new THREE.MeshBasicMaterial({
          color: ACTIVITY_COLORS.idle,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      statusRing.rotation.x = -Math.PI / 2;
      statusRing.position.y = 0.02;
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
      const pantsMat = new THREE.MeshStandardMaterial({
        color: pantsColor,
        roughness: 0.78,
        metalness: 0.05,
      });
      const shoeMat = new THREE.MeshStandardMaterial({
        color: isHoodie ? '#e2e8f0' : '#09090b',
        roughness: isHoodie ? 0.55 : 0.3,
        metalness: isHoodie ? 0.05 : 0.28,
      });
      const jacketMat = new THREE.MeshStandardMaterial({
        color: bp.shirtColor,
        roughness: isHoodie ? 0.85 : 0.65,
        metalness: 0.06,
      });
      const innerShirtMat = new THREE.MeshStandardMaterial({
        color: app.outfitStyle === 'creative_turtleneck' ? '#1e293b' : '#f8fafc',
        roughness: 0.58,
      });
      const skinMat = new THREE.MeshStandardMaterial({
        color: bp.skinColor,
        roughness: 0.52,
        metalness: 0.02,
      });
      const hairMat = new THREE.MeshStandardMaterial({
        color: bp.hairColor,
        roughness: 0.68,
        metalness: 0.08,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: bp.accentColor,
        emissive: bp.accentColor,
        emissiveIntensity: 0.24,
        roughness: 0.35,
      });
      const metalMat = new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        metalness: 0.88,
        roughness: 0.18,
      });

      const registerPick = (mesh: THREE.Object3D) => {
        mesh.userData.agentId = bp.id;
        this.pickMeshes.push(mesh);
      };

      // Articulated Legs
      const legSpread = isFemale ? 0.082 : 0.098;
      const thighRadius = isFemale ? 0.066 : 0.074;
      const makeLeg = (offsetX: number) => {
        const hipPivot = new THREE.Group();
        hipPivot.position.set(offsetX, 0.76, 0);

        const thigh = new THREE.Mesh(
          new THREE.CapsuleGeometry(thighRadius, 0.24, 6, 12),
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
          new THREE.CapsuleGeometry(thighRadius * 0.8, 0.25, 6, 12),
          pantsMat
        );
        calf.position.y = -0.17;
        calf.castShadow = true;
        registerPick(calf);
        kneePivot.add(calf);

        const shoe = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.05, 0.1, 6, 10),
          shoeMat
        );
        shoe.rotation.x = Math.PI / 2;
        shoe.position.set(0, -0.36, 0.045);
        shoe.scale.set(isFemale ? 0.92 : 1.08, 1.0, 0.72);
        shoe.castShadow = true;
        kneePivot.add(shoe);

        return { hipPivot, kneePivot };
      };
      const leftLegParts = makeLeg(-legSpread);
      const rightLegParts = makeLeg(legSpread);
      bodyGroup.add(leftLegParts.hipPivot, rightLegParts.hipPivot);

      // Pelvis / Waistline
      const pelvis = new THREE.Mesh(
        new THREE.CylinderGeometry(
          isFemale ? 0.145 : 0.165,
          isFemale ? 0.17 : 0.16,
          0.12,
          16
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
          0.032,
          16
        ),
        new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.35 })
      );
      belt.position.y = 0.84;
      belt.scale.set(1.12, 1, 0.77);
      bodyGroup.add(belt);

      const buckle = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.035, 0.02),
        metalMat
      );
      buckle.position.set(0, 0.84, 0.128);
      bodyGroup.add(buckle);

      // Torso Group & Cool Stylish Outfit
      const torsoGroup = new THREE.Group();
      torsoGroup.position.set(0, 0.85, 0);
      bodyGroup.add(torsoGroup);

      this.buildOutfitTorso(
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

      // Articulated Arms
      const shoulderX = isFemale ? 0.212 : 0.246;
      const armRadius = isFemale ? 0.045 : 0.054;
      const makeArm = (offsetX: number, addWatch: boolean) => {
        const shoulderPivot = new THREE.Group();
        shoulderPivot.position.set(offsetX, 0.46, 0);

        const shoulderCap = new THREE.Mesh(
          new THREE.SphereGeometry(armRadius * 1.28, 12, 10),
          jacketMat
        );
        shoulderPivot.add(shoulderCap);

        const upperArm = new THREE.Mesh(
          new THREE.CapsuleGeometry(armRadius, 0.18, 6, 10),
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
          new THREE.CapsuleGeometry(armRadius * 0.86, 0.17, 6, 10),
          jacketMat
        );
        forearm.position.y = -0.11;
        forearm.castShadow = true;
        registerPick(forearm);
        elbowPivot.add(forearm);

        if (addWatch) {
          const watch = new THREE.Mesh(
            new THREE.CylinderGeometry(armRadius * 0.96, armRadius * 0.96, 0.025, 12),
            metalMat
          );
          watch.position.y = -0.18;
          elbowPivot.add(watch);
        }

        const hand = new THREE.Mesh(
          new THREE.SphereGeometry(armRadius * 0.82, 10, 10),
          skinMat
        );
        hand.position.y = -0.23;
        hand.scale.set(0.9, 1.2, 0.75);
        elbowPivot.add(hand);

        return { shoulderPivot, elbowPivot };
      };

      const leftArmParts = makeArm(-shoulderX, app.accessory === 'watch');
      const rightArmParts = makeArm(shoulderX, false);
      torsoGroup.add(leftArmParts.shoulderPivot, rightArmParts.shoulderPivot);

      // Coffee Cup attached to Right Hand
      const coffeeCup = new THREE.Group();
      coffeeCup.position.set(0, -0.24, 0.05);
      const mug = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.03, 0.075, 10),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 })
      );
      coffeeCup.add(mug);
      coffeeCup.visible = false;
      rightArmParts.elbowPivot.add(coffeeCup);

      // Neck & Unique Sculpted Head
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(
          isFemale ? 0.044 : 0.054,
          isFemale ? 0.052 : 0.062,
          0.09,
          12
        ),
        skinMat
      );
      neck.position.set(0, 0.52, 0);
      torsoGroup.add(neck);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.66, 0);
      torsoGroup.add(headGroup);

      this.buildFacialDetails(
        headGroup,
        bp.gender,
        app,
        skinMat,
        hairMat,
        metalMat,
        accentMat,
        registerPick
      );
      this.buildHairStyle(headGroup, app.hairStyle, hairMat, accentMat);

      // Role Label Sprite
      const labelSprite = this.createBadgeSprite(bp.title, bp.accentColor);
      labelSprite.position.set(0, 1.98, 0);
      root.add(labelSprite);

      // Speech Bubble Sprite (hidden until needed)
      const speechSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false })
      );
      speechSprite.position.set(0, 2.42, 0);
      speechSprite.scale.set(2.8, 0.65, 1);
      speechSprite.visible = false;
      root.add(speechSprite);

      this.scene.add(root);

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
      this.renderAgentScreenTexture(initialRig, performance.now(), true);
      this.rigs.set(bp.id, initialRig);
    }
  }

  private buildGhostObserver(): void {
    const root = new THREE.Group();
    root.position.set(0, 0, 0.2);
    root.visible = false;

    const ghostBodyMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.15,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const ghostTrimMat = new THREE.MeshStandardMaterial({
      color: 0xa5f3fc,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.0,
      roughness: 0.18,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    const haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.52, 32),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
      })
    );
    haloRing.rotation.x = -Math.PI / 2;
    haloRing.position.y = 0.03;
    root.add(haloRing);

    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const makeGhostLeg = (offsetX: number) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(offsetX, 0.76, 0);

      const thigh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.068, 0.24, 6, 10),
        ghostBodyMat
      );
      thigh.position.y = -0.18;
      hipPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.37, 0);
      hipPivot.add(kneePivot);

      const calf = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.056, 0.25, 6, 10),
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
      new THREE.CylinderGeometry(0.16, 0.155, 0.12, 16),
      ghostBodyMat
    );
    pelvis.position.y = 0.79;
    pelvis.scale.set(1.12, 1, 0.76);
    bodyGroup.add(pelvis);

    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.85, 0);
    bodyGroup.add(torsoGroup);

    const chest = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.162, 0.48, 18),
      ghostBodyMat
    );
    chest.position.y = 0.25;
    chest.scale.set(1.08, 1, 0.68);
    torsoGroup.add(chest);

    const coreBeacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      ghostTrimMat
    );
    coreBeacon.position.set(0, 0.3, 0.14);
    torsoGroup.add(coreBeacon);

    const makeGhostArm = (offsetX: number) => {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(offsetX, 0.46, 0);

      const upperArm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.05, 0.18, 6, 10),
        ghostBodyMat
      );
      upperArm.position.y = -0.13;
      shoulderPivot.add(upperArm);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.25, 0);
      shoulderPivot.add(elbowPivot);

      const forearm = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.044, 0.17, 6, 10),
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

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.142, 18, 16),
      ghostBodyMat
    );
    head.scale.set(0.95, 1.06, 1.0);
    headGroup.add(head);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.055, 0.06),
      ghostTrimMat
    );
    visor.position.set(0, 0.02, 0.118);
    headGroup.add(visor);

    const badge = this.createBadgeSprite('OBSERVER · GHOST', '#22d3ee');
    badge.position.set(0, 2.02, 0);
    root.add(badge);

    this.scene.add(root);

    this.ghostRig = {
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
      walkPhase: 0,
      targetRotY: Math.PI,
    };
  }

  private detectGhostZone(x: number, z: number): string {
    const found = OFFICE_ZONES.find(
      (zn) => x >= zn.x1 && x <= zn.x2 && z >= zn.z1 && z <= zn.z2
    );
    return found ? found.label : 'CENTRAL CORRIDOR';
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight'
    ) {
      if (this.ghostMode) e.preventDefault();
      this.pressedKeys.add(e.code);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.pressedKeys.clear();
    this.ghostVirtualInput = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
    };
  };

  public setGhostVirtualInput(
    patch: Partial<{
      forward: boolean;
      backward: boolean;
      left: boolean;
      right: boolean;
      sprint: boolean;
    }>
  ): void {
    this.ghostVirtualInput = { ...this.ghostVirtualInput, ...patch };
  }

  public setGhostMode(enabled: boolean): void {
    this.ghostMode = enabled;
    this.ghostRig.root.visible = enabled;

    if (enabled) {
      this.quadMode = false;
      this.followSelected = false;
      this.primaryCamera.fov = 60;
      this.primaryCamera.updateProjectionMatrix();

      const gp = this.ghostRig.root.position;
      this.controls.minDistance = 2.2;
      this.controls.maxDistance = 10;
      this.controls.maxPolarAngle = Math.PI * 0.48;
      this.controls.target.set(gp.x, 1.25, gp.z);
      const behindX = Math.sin(this.ghostRig.root.rotation.y) * 4.4;
      const behindZ = Math.cos(this.ghostRig.root.rotation.y) * 4.4;
      this.primaryCamera.position.set(gp.x - behindX, 3.0, gp.z - behindZ);
      this.controls.update();

      const zone = this.detectGhostZone(gp.x, gp.z);
      this.lastGhostZone = zone;
      this.onGhostZoneChangeCallback?.(zone);
    } else {
      this.controls.minDistance = 4;
      this.controls.maxDistance = 46;
      this.controls.maxPolarAngle = Math.PI * 0.46;
      const preset =
        CCTV_CAMERAS.find((c) => c.id === this.activeCameraId) ?? CCTV_CAMERAS[0];
      if (preset) {
        this.setCameraPreset(preset);
      }
    }
  }

  private buildOutfitTorso(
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
      new THREE.CylinderGeometry(topRadius, waistRadius, 0.48, 18),
      jacketMat
    );
    chest.position.y = 0.25;
    chest.scale.set(1.08, 1, 0.68);
    chest.castShadow = true;
    registerPick(chest);
    torsoGroup.add(chest);

    if (outfitStyle === 'executive_suit' || outfitStyle === 'smart_blazer') {
      // Inner Shirt + Lapels
      const shirtInsert = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.032, 0.26, 10),
        innerShirtMat
      );
      shirtInsert.position.set(0, 0.36, 0.092);
      shirtInsert.scale.set(1.05, 1, 0.45);
      torsoGroup.add(shirtInsert);

      for (const side of [-1, 1]) {
        const lapel = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.22, 0.025),
          jacketMat
        );
        lapel.position.set(side * 0.06, 0.37, 0.115);
        lapel.rotation.z = side * 0.22;
        torsoGroup.add(lapel);
      }

      if (outfitStyle === 'executive_suit') {
        if (!isFemale) {
          const tie = new THREE.Mesh(
            new THREE.ConeGeometry(0.03, 0.26, 4),
            accentMat
          );
          tie.rotation.z = Math.PI;
          tie.position.set(0, 0.3, 0.122);
          tie.scale.set(1, 1, 0.4);
          torsoGroup.add(tie);
        }
        // Pocket square
        const pocketSq = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.025, 0.015),
          accentMat
        );
        pocketSq.position.set(-0.085, 0.36, 0.118);
        torsoGroup.add(pocketSq);
      }
    } else if (outfitStyle === 'tech_hoodie') {
      // Sculpted Back Hood + Zipper + Glowing Drawstrings
      const hood = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.042, 8, 16, Math.PI * 1.25),
        jacketMat
      );
      hood.rotation.x = Math.PI * 0.38;
      hood.rotation.z = -0.38;
      hood.position.set(0, 0.47, -0.055);
      torsoGroup.add(hood);

      const zipper = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.44, 0.015),
        metalMat
      );
      zipper.position.set(0, 0.25, 0.126);
      torsoGroup.add(zipper);

      for (const side of [-1, 1]) {
        const cord = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.006, 0.15, 6),
          accentMat
        );
        cord.position.set(side * 0.028, 0.39, 0.13);
        torsoGroup.add(cord);
      }
    } else if (outfitStyle === 'creative_turtleneck') {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.064, 0.07, 0.09, 14),
        innerShirtMat
      );
      collar.position.set(0, 0.5, 0.005);
      torsoGroup.add(collar);

      // Minimalist chest panel
      const vestPanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.36, 0.03),
        innerShirtMat
      );
      vestPanel.position.set(0, 0.29, 0.105);
      torsoGroup.add(vestPanel);
    } else if (outfitStyle === 'tactical_vest') {
      const vestMat = new THREE.MeshStandardMaterial({
        color: '#09090b',
        roughness: 0.5,
        metalness: 0.3,
      });
      const vestBody = new THREE.Mesh(
        new THREE.CylinderGeometry(topRadius * 1.03, waistRadius * 1.04, 0.34, 16),
        vestMat
      );
      vestBody.position.y = 0.27;
      vestBody.scale.set(1.09, 1, 0.72);
      torsoGroup.add(vestBody);

      for (const side of [-1, 1]) {
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.04, 0.12),
          accentMat
        );
        strap.position.set(side * 0.11, 0.48, 0);
        torsoGroup.add(strap);
      }
    }

    // Silk scarf accessory
    if (accessory === 'scarf') {
      const scarfRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.072, 0.024, 8, 18),
        accentMat
      );
      scarfRing.rotation.x = Math.PI / 2;
      scarfRing.position.set(0, 0.49, 0.01);
      torsoGroup.add(scarfRing);

      const scarfTail = new THREE.Mesh(
        new THREE.BoxGeometry(0.048, 0.18, 0.018),
        accentMat
      );
      scarfTail.position.set(0.035, 0.38, 0.115);
      scarfTail.rotation.z = -0.15;
      torsoGroup.add(scarfTail);
    }

    // Corporate ID Badge
    const idBadge = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.075, 0.012),
      new THREE.MeshBasicMaterial({ color: '#f8fafc' })
    );
    idBadge.position.set(0.095, 0.24, 0.124);
    torsoGroup.add(idBadge);
  }

  private buildFacialDetails(
    headGroup: THREE.Group,
    gender: 'male' | 'female',
    app: typeof COMPANY_ROSTER[number]['appearance'],
    skinMat: THREE.Material,
    hairMat: THREE.Material,
    metalMat: THREE.Material,
    accentMat: THREE.Material,
    registerPick: (mesh: THREE.Object3D) => void
  ): void {
    const isFemale = gender === 'female';
    const skull = new THREE.Mesh(
      new THREE.SphereGeometry(0.138, 20, 18),
      skinMat
    );
    skull.scale.set(isFemale ? 0.88 : 0.94, 1.07, 0.96);
    skull.castShadow = true;
    registerPick(skull);
    headGroup.add(skull);

    // Ears
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 8, 8),
        skinMat
      );
      ear.position.set(side * (isFemale ? 0.118 : 0.126), -0.01, -0.005);
      ear.scale.set(0.55, 1.08, 0.72);
      headGroup.add(ear);

      if (app.accessory === 'earrings') {
        const stud = new THREE.Mesh(
          new THREE.SphereGeometry(0.011, 8, 8),
          accentMat
        );
        stud.position.set(side * 0.124, -0.032, 0.002);
        headGroup.add(stud);
      }
    }

    // Nose
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(isFemale ? 0.015 : 0.019, 0.044, 6),
      skinMat
    );
    nose.rotation.x = Math.PI * 0.42;
    nose.position.set(0, -0.015, 0.135);
    headGroup.add(nose);

    // Expressive Eyes + Colored Iris + Catchlight + Eyelashes/Brows
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    const irisMat = new THREE.MeshBasicMaterial({ color: app.eyeColor });
    const pupilMat = new THREE.MeshBasicMaterial({ color: '#020617' });

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.02, 10, 8),
        eyeWhiteMat
      );
      eye.position.set(side * 0.043, 0.018, 0.117);
      eye.scale.set(1.05, isFemale ? 0.95 : 0.82, 0.55);
      headGroup.add(eye);

      const iris = new THREE.Mesh(
        new THREE.SphereGeometry(0.012, 8, 8),
        irisMat
      );
      iris.position.set(side * 0.043, 0.018, 0.125);
      headGroup.add(iris);

      const pupil = new THREE.Mesh(
        new THREE.SphereGeometry(0.007, 8, 8),
        pupilMat
      );
      pupil.position.set(side * 0.043, 0.018, 0.128);
      headGroup.add(pupil);

      // Subtle glossy catchlight
      const glint = new THREE.Mesh(
        new THREE.SphereGeometry(0.003, 6, 6),
        eyeWhiteMat
      );
      glint.position.set(side * 0.043 + 0.004, 0.022, 0.131);
      headGroup.add(glint);

      if (isFemale) {
        const lash = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, 0.006, 0.008),
          pupilMat
        );
        lash.position.set(side * 0.043, 0.032, 0.124);
        headGroup.add(lash);
      }

      const brow = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, isFemale ? 0.006 : 0.009, 0.01),
        hairMat
      );
      brow.position.set(side * 0.043, 0.047, 0.121);
      brow.rotation.z = side * (isFemale ? -0.14 : -0.06);
      headGroup.add(brow);
    }

    // Lips / Mouth
    const lipMat = new THREE.MeshStandardMaterial({
      color: app.lipColor,
      roughness: isFemale ? 0.35 : 0.65,
    });
    const lips = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.007, 0.028, 4, 8),
      lipMat
    );
    lips.rotation.z = Math.PI / 2;
    lips.position.set(0, -0.056, 0.124);
    headGroup.add(lips);

    // Male Facial Hair Variations
    if (!isFemale && app.facialHair && app.facialHair !== 'none') {
      if (app.facialHair === 'beard') {
        const beard = new THREE.Mesh(
          new THREE.SphereGeometry(0.134, 16, 12, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.42),
          hairMat
        );
        beard.scale.set(0.95, 1.08, 0.99);
        beard.position.set(0, -0.012, 0.008);
        headGroup.add(beard);
      } else if (app.facialHair === 'goatee') {
        const goatee = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.025, 0.035, 4, 8),
          hairMat
        );
        goatee.position.set(0, -0.075, 0.112);
        headGroup.add(goatee);
      } else if (app.facialHair === 'stubble') {
        const stubbleMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          transparent: true,
          opacity: 0.38,
          roughness: 0.9,
        });
        const stubble = new THREE.Mesh(
          new THREE.SphereGeometry(0.135, 14, 10, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.36),
          stubbleMat
        );
        stubble.scale.set(0.95, 1.06, 0.98);
        stubble.position.set(0, -0.01, 0.006);
        headGroup.add(stubble);
      }
    }

    // Glasses / Cyber Visor
    if (app.glasses && app.glasses !== 'none') {
      if (app.glasses === 'visor') {
        const visorMat = new THREE.MeshPhysicalMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.68,
          metalness: 0.4,
          roughness: 0.1,
        });
        const visor = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.042, 0.04),
          visorMat
        );
        visor.position.set(0, 0.02, 0.132);
        headGroup.add(visor);
      } else {
        const frameMat = new THREE.MeshStandardMaterial({
          color: '#0f172a',
          metalness: 0.85,
          roughness: 0.2,
        });
        for (const side of [-1, 1]) {
          const rim =
            app.glasses === 'round'
              ? new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.004, 6, 16), frameMat)
              : new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.036, 0.007), frameMat);
          rim.position.set(side * 0.043, 0.018, 0.134);
          if (app.glasses === 'rectangular') {
            (rim as THREE.Mesh).material = new THREE.MeshStandardMaterial({
              color: '#0f172a',
              wireframe: true,
            });
          }
          headGroup.add(rim);
        }
        const bridge = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, 0.005, 0.006),
          frameMat
        );
        bridge.position.set(0, 0.02, 0.134);
        headGroup.add(bridge);
      }
    }

    // Support Headset Accessory
    if (app.accessory === 'headset') {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.145, 0.009, 6, 18, Math.PI),
        metalMat
      );
      band.position.set(0, 0.02, 0);
      headGroup.add(band);

      const earCup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.022, 12),
        metalMat
      );
      earCup.rotation.z = Math.PI / 2;
      earCup.position.set(-0.138, 0, 0);
      headGroup.add(earCup);

      const micBoom = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.004, 0.11, 6),
        metalMat
      );
      micBoom.rotation.z = Math.PI * 0.36;
      micBoom.rotation.y = 0.45;
      micBoom.position.set(-0.085, -0.045, 0.095);
      headGroup.add(micBoom);
    }
  }

  private buildHairStyle(
    headGroup: THREE.Group,
    style: typeof COMPANY_ROSTER[number]['appearance']['hairStyle'],
    hairMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    const baseCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.144, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    baseCap.scale.set(0.95, 1.05, 0.99);
    baseCap.rotation.x = -0.18;
    baseCap.position.y = 0.012;
    headGroup.add(baseCap);

    switch (style) {
      case 'sleek_bun': {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), hairMat);
        bun.position.set(0, 0.055, -0.145);
        headGroup.add(bun);
        break;
      }
      case 'high_ponytail': {
        const tie = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.009, 6, 12), accentMat);
        tie.position.set(0, 0.085, -0.13);
        tie.rotation.x = 0.5;
        headGroup.add(tie);
        const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.16, 6, 10), hairMat);
        tail.position.set(0, -0.02, -0.165);
        tail.rotation.x = 0.25;
        headGroup.add(tail);
        break;
      }
      case 'bob_cut':
      case 'asym_bob': {
        const backBob = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.12, 6, 12), hairMat);
        backBob.position.set(0, -0.03, -0.065);
        backBob.scale.set(1.28, 1, 0.78);
        headGroup.add(backBob);
        if (style === 'asym_bob') {
          const sideBang = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), hairMat);
          sideBang.position.set(0.075, 0.065, 0.095);
          sideBang.rotation.z = -0.35;
          headGroup.add(sideBang);
        }
        break;
      }
      case 'wavy_long': {
        const drape = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.22, 6, 12), hairMat);
        drape.position.set(0, -0.08, -0.075);
        drape.scale.set(1.3, 1, 0.72);
        headGroup.add(drape);
        break;
      }
      case 'pompadour': {
        const pomp = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.1, 6, 10), hairMat);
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
          const curl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), hairMat);
          curl.position.set(dx, dy, dz);
          headGroup.add(curl);
        }
        break;
      }
      case 'exec_sweep': {
        const sweep = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.085), hairMat);
        sweep.position.set(0.015, 0.128, 0.042);
        sweep.rotation.z = -0.1;
        headGroup.add(sweep);
        break;
      }
      case 'slick_back': {
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.16), hairMat);
        ridge.position.set(0, 0.135, -0.01);
        headGroup.add(ridge);
        break;
      }
      case 'short_crop':
      default:
        break;
    }
  }

  private createBadgeSprite(title: string, accentColor: string): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 56;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 44, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 128, 29);

    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
    );
    sprite.scale.set(1.75, 0.38, 1);
    return sprite;
  }

  private updateSpeechSprite(rig: CharacterRig, text: string | null): void {
    if (rig.lastSpeechText === text) return;
    rig.lastSpeechText = text;
    if (!text) {
      rig.speechSprite.visible = false;
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 420;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(8, 8, 404, 72, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '600 20px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const trimmed = text.length > 34 ? text.slice(0, 33) + '…' : text;
    ctx.fillText(trimmed, 210, 44);

    const oldMap = rig.speechSprite.material.map;
    if (oldMap) oldMap.dispose();
    rig.speechSprite.material.map = new THREE.CanvasTexture(canvas);
    rig.speechSprite.material.needsUpdate = true;
    rig.speechSprite.visible = true;
  }

  private createFloorTextMesh(text: string, width: number): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 32);

    const texture = new THREE.CanvasTexture(canvas);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(width, 9), 1.1),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true })
    );
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  private renderAgentScreenTexture(
    rig: CharacterRig,
    nowMs: number,
    force = false
  ): void {
    const blinkFrame = Math.floor(nowMs / 650) % 2;
    const key = `${rig.activity}|${rig.statusNote}|${rig.latestLog}|${rig.hasTask ? 1 : 0}|${blinkFrame}`;
    if (!force && rig.lastScreenHash === key) return;
    if (!force && nowMs - rig.lastScreenDrawMs < 500) return;

    rig.lastScreenHash = key;
    rig.lastScreenDrawMs = nowMs;

    const ctx = rig.screenCtx;
    const isWorking =
      rig.activity === 'working' ||
      rig.activity === 'reviewing' ||
      rig.activity === 'deploying';

    // Background IDE / Terminal canvas
    ctx.fillStyle = isWorking ? '#06101e' : '#090e1a';
    ctx.fillRect(0, 0, 320, 200);

    // Top OS Window Header Bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 320, 28);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(14, 14, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(26, 14, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(38, 14, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${rig.id}@avc-os`, 52, 14);

    // Status Pill
    const badgeColor = isWorking
      ? '#22c55e'
      : rig.activity === 'meeting'
        ? '#f59e0b'
        : '#38bdf8';
    ctx.fillStyle = badgeColor;
    ctx.fillRect(236, 6, 74, 16);
    ctx.fillStyle = '#020617';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(rig.activity.toUpperCase().slice(0, 8), 273, 14);

    // Focus Line + Accent Rule
    ctx.textAlign = 'left';
    ctx.fillStyle = rig.accentColor;
    ctx.fillRect(10, 36, 4, 24);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px monospace';
    const focus = rig.statusNote.slice(0, 30);
    ctx.fillText(focus, 20, 48);

    // Code / Terminal Streaming Lines
    const lines = [
      `$ avc-agent --role=${rig.id} --live`,
      isWorking
        ? `> exec: ${rig.latestLog || rig.statusNote}`
        : `~ standby: ${rig.latestLog || 'awaiting next sprint dispatch'}`,
      isWorking
        ? 'const pipeline = await buildAndVerify(task);'
        : 'status: workstation synced // telemetry ok',
      isWorking ? 'tests: [PASS] lint: [OK] docker: [READY]' : 'idle: monitor energy saver active',
    ];

    lines.forEach((line, idx) => {
      ctx.fillStyle = idx === 1 ? '#34d399' : idx === 2 ? '#7dd3fc' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.fillText(line.slice(0, 38), 12, 82 + idx * 24);
    });

    // Prompt + Blinking Cursor
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`> ${blinkFrame === 0 ? '_' : '█'}`, 12, 178);

    // Accent Glow Border
    ctx.strokeStyle = isWorking ? rig.accentColor : '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 318, 198);

    rig.screenTexture.needsUpdate = true;
  }

  public syncAgents(agents: AgentRuntimeState[]): void {
    const now = performance.now();
    for (const agent of agents) {
      const rig = this.rigs.get(agent.id);
      if (!rig) continue;

      rig.targetPos.set(agent.position.x, 0, agent.position.z);
      rig.targetRotY = agent.rotationY;
      rig.activity = agent.activity;
      rig.walkPhase = agent.walkCyclePhase;
      rig.statusNote = agent.statusNote;
      rig.hasTask = Boolean(agent.currentTaskId);
      const lastEntry = agent.logs && agent.logs.length > 0 ? agent.logs[agent.logs.length - 1] : null;
      rig.latestLog = lastEntry ? lastEntry.message : '';

      const ringMat = rig.statusRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(ACTIVITY_COLORS[agent.activity] ?? 0x64748b);

      this.renderAgentScreenTexture(rig, now);
      this.updateSpeechSprite(rig, agent.speechBubble);
    }
  }

  public focusAgentLaptop(agentId: string): void {
    const rig = this.rigs.get(agentId);
    if (!rig) return;

    this.selectedAgentId = agentId;
    this.selectionRing.visible = true;
    this.quadMode = false;
    this.followSelected = false;

    const fwdX = Math.sin(rig.deskFacing);
    const fwdZ = Math.cos(rig.deskFacing);
    const rightX = Math.cos(rig.deskFacing);
    const rightZ = -Math.sin(rig.deskFacing);

    const deskX = rig.deskPos.x + fwdX * 0.8;
    const deskZ = rig.deskPos.z + fwdZ * 0.8;

    this.primaryCamera.fov = 36;
    this.primaryCamera.position.set(
      deskX - fwdX * 1.15 + rightX * 0.56,
      1.64,
      deskZ - fwdZ * 1.15 + rightZ * 0.56
    );
    this.controls.target.set(deskX, 0.96, deskZ);
    this.primaryCamera.updateProjectionMatrix();
    this.controls.update();
  }

  public setCameraPreset(preset: CctvCameraPreset): void {
    this.activeCameraId = preset.id;
    this.quadMode = false;
    this.followSelected = false;
    if (this.ghostMode) {
      this.ghostMode = false;
      this.ghostRig.root.visible = false;
      this.controls.minDistance = 4;
      this.controls.maxDistance = 46;
      this.controls.maxPolarAngle = Math.PI * 0.46;
    }
    this.primaryCamera.fov = preset.fov;
    this.primaryCamera.position.set(
      preset.position.x,
      preset.position.y,
      preset.position.z
    );
    this.controls.target.set(preset.lookAt.x, preset.lookAt.y, preset.lookAt.z);
    this.primaryCamera.updateProjectionMatrix();
    this.controls.update();
  }

  public setQuadMode(enabled: boolean): void {
    this.quadMode = enabled;
    if (enabled && this.ghostMode) {
      this.ghostMode = false;
      this.ghostRig.root.visible = false;
    }
  }

  public setSelectedAgent(agentId: string | null): void {
    this.selectedAgentId = agentId;
    this.selectionRing.visible = Boolean(agentId);
  }

  public setFollowSelected(follow: boolean): void {
    this.followSelected = follow;
  }

  private handlePointerDown = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const relX = (event.clientX - rect.left) / rect.width;
    const relY = (event.clientY - rect.top) / rect.height;

    if (this.quadMode) {
      // Clicking a quadrant switches directly to that CCTV camera
      const col = relX < 0.5 ? 0 : 1;
      const row = relY < 0.5 ? 0 : 1;
      const idx = row * 2 + col;
      const preset = CCTV_CAMERAS[idx + 1];
      if (preset) {
        this.setCameraPreset(preset);
        this.onSelectCameraCallback?.(preset.id);
      }
      return;
    }

    this.pointer.x = relX * 2 - 1;
    this.pointer.y = -(relY * 2 - 1);
    this.raycaster.setFromCamera(this.pointer, this.primaryCamera);
    const hits = this.raycaster.intersectObjects(this.pickMeshes, false);

    if (hits.length > 0) {
      const agentId = hits[0].object.userData.agentId as string | undefined;
      if (agentId) {
        this.setSelectedAgent(agentId);
        this.onSelectAgentCallback?.(agentId);
      }
    }
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.primaryCamera.aspect = w / h;
    this.primaryCamera.updateProjectionMatrix();
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.08, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;

    // Blink server & CCTV LEDs authentically
    const blinkOn = Math.floor(now / 550) % 2 === 0;
    for (let i = 0; i < this.serverLeds.length; i++) {
      this.serverLeds[i].visible = (i + (blinkOn ? 1 : 0)) % 2 === 0;
    }
    for (const led of this.cctvLeds) {
      led.visible = blinkOn;
    }

    // Smooth character interpolation & procedural limb animation
    for (const rig of this.rigs.values()) {
      // Refresh selected / active virtual laptop screen animation smoothly
      if (
        rig.id === this.selectedAgentId ||
        rig.activity === 'working' ||
        rig.activity === 'reviewing'
      ) {
        this.renderAgentScreenTexture(rig, now);
      }

      // Compute visual target (if standing idle right at desk chair, step cleanly beside chair instead of clipping seat)
      const distDesk = Math.hypot(
        rig.targetPos.x - rig.deskPos.x,
        rig.targetPos.z - rig.deskPos.z
      );
      const isAtBoardSeat = BOARDROOM_SEATS.some(
        (s) => Math.hypot(rig.targetPos.x - s.x, rig.targetPos.z - s.z) < 0.45
      );
      const isSeatedPose =
        rig.activity === 'working' ||
        rig.activity === 'reviewing' ||
        (rig.activity === 'meeting' && isAtBoardSeat);

      let desiredX = rig.targetPos.x;
      let desiredZ = rig.targetPos.z;
      if (rig.activity === 'idle' && distDesk < 0.35) {
        const rightX = Math.cos(rig.deskFacing);
        const rightZ = -Math.sin(rig.deskFacing);
        desiredX -= rightX * 0.48;
        desiredZ -= rightZ * 0.48;
      }

      rig.root.position.lerp(new THREE.Vector3(desiredX, 0, desiredZ), Math.min(1, dt * 12));

      // Shortest angle interpolation
      let diff = rig.targetRotY - rig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.root.rotation.y += diff * Math.min(1, dt * 10);

      rig.coffeeCup.visible = rig.activity === 'break';

      if (rig.activity === 'walking') {
        const swing = Math.sin(rig.walkPhase) * 0.56;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftKnee.rotation.x = Math.max(0, -Math.cos(rig.walkPhase) * 0.55);
        rig.rightKnee.rotation.x = Math.max(0, Math.cos(rig.walkPhase) * 0.55);

        rig.leftArm.rotation.x = -swing * 0.65;
        rig.rightArm.rotation.x = swing * 0.65;
        rig.leftElbow.rotation.x = -0.28;
        rig.rightElbow.rotation.x = -0.28;

        rig.torsoGroup.rotation.y = Math.sin(rig.walkPhase) * 0.08;
        rig.torsoGroup.rotation.x = 0.05;
        rig.headGroup.rotation.y = -rig.torsoGroup.rotation.y * 0.6;
        rig.bodyGroup.position.y = Math.abs(Math.cos(rig.walkPhase)) * 0.045;
      } else if (isSeatedPose) {
        // Seated ergonomic posture (typing at laptop or discussing in boardroom chair)
        rig.leftLeg.rotation.x = -1.32;
        rig.rightLeg.rotation.x = -1.32;
        rig.leftKnee.rotation.x = 1.32;
        rig.rightKnee.rotation.x = 1.32;

        if (rig.activity === 'meeting') {
          rig.leftArm.rotation.x = -0.28;
          rig.rightArm.rotation.x = -0.42;
          rig.leftElbow.rotation.x = -0.55;
          rig.rightElbow.rotation.x = -0.65 + Math.sin(now * 0.004) * 0.16;
          rig.torsoGroup.rotation.x = 0.02;
          rig.headGroup.rotation.y = Math.sin(now * 0.0018) * 0.22;
        } else {
          rig.leftArm.rotation.x = -0.38;
          rig.rightArm.rotation.x = -0.38;
          rig.leftElbow.rotation.x = -0.94 + Math.sin(now * 0.015) * 0.07;
          rig.rightElbow.rotation.x = -0.94 + Math.cos(now * 0.015) * 0.07;
          rig.torsoGroup.rotation.x = 0.06;
          rig.headGroup.rotation.y = Math.sin(now * 0.0014) * 0.14;
        }
        rig.torsoGroup.rotation.y = 0;
        rig.bodyGroup.position.y = -0.26;
      } else if (rig.activity === 'break') {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftKnee.rotation.x = 0;
        rig.rightKnee.rotation.x = 0;
        rig.leftArm.rotation.x = 0.05;
        rig.leftElbow.rotation.x = -0.15;
        rig.rightArm.rotation.x = -0.45;
        rig.rightElbow.rotation.x = -0.85 + Math.sin(now * 0.0025) * 0.08;
        rig.torsoGroup.rotation.y = Math.sin(now * 0.0015) * 0.06;
        rig.torsoGroup.rotation.x = 0;
        rig.headGroup.rotation.y = Math.sin(now * 0.002) * 0.12;
        rig.bodyGroup.position.y = Math.sin(now * 0.003) * 0.012;
      } else {
        // Standing beside desk / standing huddle / deploying at server rack
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftKnee.rotation.x = 0;
        rig.rightKnee.rotation.x = 0;
        rig.leftArm.rotation.x = Math.sin(now * 0.002) * 0.05;
        rig.rightArm.rotation.x = -Math.sin(now * 0.002) * 0.05;
        rig.leftElbow.rotation.x = -0.14;
        rig.rightElbow.rotation.x =
          rig.activity === 'deploying'
            ? -0.45 + Math.sin(now * 0.006) * 0.1
            : -0.14;
        rig.torsoGroup.rotation.y = Math.sin(now * 0.0012) * 0.05;
        rig.torsoGroup.rotation.x = 0;
        rig.headGroup.rotation.y = Math.sin(now * 0.0015) * 0.14;
        rig.bodyGroup.position.y = Math.sin(now * 0.003) * 0.015;
      }
    }

    // GTA-style Ghost Observer Roam Mode update
    if (this.ghostMode && !this.quadMode) {
      const fwd =
        (this.pressedKeys.has('KeyW') ||
        this.pressedKeys.has('ArrowUp') ||
        this.ghostVirtualInput.forward
          ? 1
          : 0) -
        (this.pressedKeys.has('KeyS') ||
        this.pressedKeys.has('ArrowDown') ||
        this.ghostVirtualInput.backward
          ? 1
          : 0);
      const strafe =
        (this.pressedKeys.has('KeyD') ||
        this.pressedKeys.has('ArrowRight') ||
        this.ghostVirtualInput.right
          ? 1
          : 0) -
        (this.pressedKeys.has('KeyA') ||
        this.pressedKeys.has('ArrowLeft') ||
        this.ghostVirtualInput.left
          ? 1
          : 0);
      const sprinting =
        this.pressedKeys.has('ShiftLeft') ||
        this.pressedKeys.has('ShiftRight') ||
        this.ghostVirtualInput.sprint;

      const gr = this.ghostRig;
      if (fwd !== 0 || strafe !== 0) {
        const camDir = new THREE.Vector3();
        camDir.subVectors(this.controls.target, this.primaryCamera.position);
        camDir.y = 0;
        if (camDir.lengthSq() < 0.0001) camDir.set(0, 0, -1);
        camDir.normalize();

        const camRight = new THREE.Vector3(-camDir.z, 0, camDir.x);
        const moveVec = new THREE.Vector3()
          .addScaledVector(camDir, fwd)
          .addScaledVector(camRight, strafe)
          .normalize();

        const speed = sprinting ? 6.4 : 3.6;
        const prevX = gr.root.position.x;
        const prevZ = gr.root.position.z;
        const nextX = Math.max(
          OFFICE_BOUNDS.minX + 0.7,
          Math.min(OFFICE_BOUNDS.maxX - 0.7, prevX + moveVec.x * speed * dt)
        );
        const nextZ = Math.max(
          OFFICE_BOUNDS.minZ + 0.7,
          Math.min(OFFICE_BOUNDS.maxZ - 0.7, prevZ + moveVec.z * speed * dt)
        );

        const dx = nextX - prevX;
        const dz = nextZ - prevZ;
        gr.root.position.set(nextX, 0, nextZ);
        this.primaryCamera.position.x += dx;
        this.primaryCamera.position.z += dz;
        this.controls.target.x += dx;
        this.controls.target.z += dz;

        gr.targetRotY = Math.atan2(moveVec.x, moveVec.z);
        gr.walkPhase += dt * (sprinting ? 13 : 9);

        const swing = Math.sin(gr.walkPhase) * 0.56;
        gr.leftLeg.rotation.x = swing;
        gr.rightLeg.rotation.x = -swing;
        gr.leftKnee.rotation.x = Math.max(0, -Math.cos(gr.walkPhase) * 0.52);
        gr.rightKnee.rotation.x = Math.max(0, Math.cos(gr.walkPhase) * 0.52);
        gr.leftArm.rotation.x = -swing * 0.65;
        gr.rightArm.rotation.x = swing * 0.65;
        gr.leftElbow.rotation.x = -0.3;
        gr.rightElbow.rotation.x = -0.3;
        gr.bodyGroup.position.y = 0.06 + Math.abs(Math.cos(gr.walkPhase)) * 0.04;

        const zone = this.detectGhostZone(nextX, nextZ);
        if (zone !== this.lastGhostZone) {
          this.lastGhostZone = zone;
          this.onGhostZoneChangeCallback?.(zone);
        }
      } else {
        gr.leftLeg.rotation.x *= 0.85;
        gr.rightLeg.rotation.x *= 0.85;
        gr.leftKnee.rotation.x *= 0.85;
        gr.rightKnee.rotation.x *= 0.85;
        gr.leftArm.rotation.x *= 0.85;
        gr.rightArm.rotation.x *= 0.85;
        gr.bodyGroup.position.y = 0.07 + Math.sin(now * 0.0032) * 0.03;
      }

      let gDiff = gr.targetRotY - gr.root.rotation.y;
      while (gDiff > Math.PI) gDiff -= Math.PI * 2;
      while (gDiff < -Math.PI) gDiff += Math.PI * 2;
      gr.root.rotation.y += gDiff * Math.min(1, dt * 12);
      gr.haloRing.scale.setScalar(1 + Math.sin(now * 0.005) * 0.08);
    }

    // Selection ring & PTZ auto-tracking
    if (this.selectedAgentId) {
      const sel = this.rigs.get(this.selectedAgentId);
      if (sel) {
        this.selectionRing.position.x = sel.root.position.x;
        this.selectionRing.position.z = sel.root.position.z;
        this.selectionRing.scale.setScalar(1 + Math.sin(now * 0.006) * 0.08);

        if (this.followSelected && !this.quadMode && !this.ghostMode) {
          const desiredTarget = new THREE.Vector3(
            sel.root.position.x,
            1.1,
            sel.root.position.z
          );
          this.controls.target.lerp(desiredTarget, Math.min(1, dt * 5));
        }
      }
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;

    if (this.quadMode && w > 1 && h > 1) {
      this.renderer.setScissorTest(true);
      const halfW = Math.floor(w / 2);
      const halfH = Math.floor(h / 2);
      const quadrants: Array<[number, number]> = [
        [0, halfH],
        [halfW, halfH],
        [0, 0],
        [halfW, 0],
      ];

      for (let i = 0; i < 4; i++) {
        const [vx, vy] = quadrants[i];
        const cam = this.quadCameras[i];
        cam.aspect = halfW / Math.max(1, halfH);
        cam.updateProjectionMatrix();
        this.renderer.setViewport(vx, vy, halfW, halfH);
        this.renderer.setScissor(vx, vy, halfW, halfH);
        this.renderer.render(this.scene, cam);
      }
      this.renderer.setScissorTest(false);
    } else {
      this.controls.update();
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, this.primaryCamera);
    }
  };

  public getActiveCameraId(): string {
    return this.activeCameraId;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    for (const rig of this.rigs.values()) {
      rig.screenTexture.dispose();
    }
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
