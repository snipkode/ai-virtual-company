import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BOARDROOM_SEATS,
  CCTV_CAMERAS,
  OFFICE_WALLS,
  OFFICE_ZONES,
} from '../../../shared/officeLayout';
import { COMPANY_ROSTER } from '../../../shared/roster';
import type { AgentActivityState, AgentRuntimeState, CctvCameraPreset } from '../../../shared/types';

interface CharacterRig {
  id: string;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  statusRing: THREE.Mesh;
  monitorScreens: THREE.Mesh[];
  labelSprite: THREE.Sprite;
  speechSprite: THREE.Sprite;
  lastSpeechText: string | null;
  targetPos: THREE.Vector3;
  targetRotY: number;
  activity: AgentActivityState;
  walkPhase: number;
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
  private rafId = 0;
  private lastFrameMs = performance.now();
  private resizeObserver: ResizeObserver;
  private onSelectAgentCallback?: (agentId: string | null) => void;
  private onSelectCameraCallback?: (cameraId: string) => void;

  constructor(
    container: HTMLElement,
    callbacks?: {
      onSelectAgent?: (agentId: string | null) => void;
      onSelectCamera?: (cameraId: string) => void;
    }
  ) {
    this.container = container;
    this.onSelectAgentCallback = callbacks?.onSelectAgent;
    this.onSelectCameraCallback = callbacks?.onSelectCamera;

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

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.95);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xe2e8f0, 1.35);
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

    // Subtle zone ceiling fill lights
    const zoneLights: Array<[number, number, number, number, number]> = [
      [-11, 5.5, -8, 0x38bdf8, 0.6],
      [1.4, 5.5, -7.8, 0x818cf8, 0.7],
      [13, 5.5, -8, 0x22d3ee, 0.55],
      [-9, 5.5, 7, 0x60a5fa, 0.65],
      [9, 5.5, 7, 0x34d399, 0.55],
    ];
    for (const [x, y, z, color, intensity] of zoneLights) {
      const pt = new THREE.PointLight(color, intensity, 20, 1.5);
      pt.position.set(x, y, z);
      this.scene.add(pt);
    }
  }

  private buildOfficeEnvironment(): void {
    // Base concrete floor
    const baseFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 34),
      new THREE.MeshStandardMaterial({
        color: '#0b1120',
        roughness: 0.85,
        metalness: 0.15,
      })
    );
    baseFloor.rotation.x = -Math.PI / 2;
    baseFloor.receiveShadow = true;
    this.scene.add(baseFloor);

    // Subtle architectural floor grid
    const grid = new THREE.GridHelper(40, 40, 0x1e293b, 0x111827);
    grid.position.y = 0.005;
    this.scene.add(grid);

    // Department Zone Carpets + Floor Labels
    for (const zone of OFFICE_ZONES) {
      const w = zone.x2 - zone.x1;
      const d = zone.z2 - zone.z1;
      const cx = (zone.x1 + zone.x2) / 2;
      const cz = (zone.z1 + zone.z2) / 2;

      const carpet = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshStandardMaterial({
          color: zone.floorColor,
          roughness: 0.9,
          metalness: 0.08,
        })
      );
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(cx, 0.01, cz);
      carpet.receiveShadow = true;
      this.scene.add(carpet);

      const borderEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, d));
      const border = new THREE.LineSegments(
        borderEdges,
        new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.75 })
      );
      border.position.set(cx, 0.02, cz);
      this.scene.add(border);

      const labelMesh = this.createFloorTextMesh(zone.label, w * 0.75);
      labelMesh.position.set(cx, 0.025, zone.z2 - 0.75);
      this.scene.add(labelMesh);
    }

    // Walls & Glass Partitions
    const solidWallMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.7,
      metalness: 0.25,
    });
    const glassWallMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.2,
      roughness: 0.15,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.4,
      metalness: 0.6,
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

      if (w.glass) {
        const topRail = new THREE.Mesh(
          new THREE.BoxGeometry(w.width, 0.08, w.depth + 0.04),
          frameMat
        );
        topRail.position.set(w.x, w.height, w.z);
        this.scene.add(topRail);
      }
    }

    // Boardroom Conference Table & Chairs
    const tableTop = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.1, 2.2),
      new THREE.MeshStandardMaterial({ color: '#3b2f2f', roughness: 0.35, metalness: 0.2 })
    );
    tableTop.position.set(1.4, 0.78, -7.8);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    this.scene.add(tableTop);

    const tableBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.74, 0.9),
      frameMat
    );
    tableBase.position.set(1.4, 0.37, -7.8);
    this.scene.add(tableBase);

    for (const seat of BOARDROOM_SEATS) {
      const angle = Math.atan2(1.4 - seat.x, -7.8 - seat.z);
      this.createChair(seat.x, seat.z, angle, '#1e40af');
    }

    // Boardroom Wall Presentation Screen
    const screenFrame = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 1.7, 0.1),
      new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.7, roughness: 0.3 })
    );
    screenFrame.position.set(1.4, 2.1, -13.7);
    this.scene.add(screenFrame);

    const screenGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.3, 1.45),
      new THREE.MeshBasicMaterial({ color: '#0ea5e9' })
    );
    screenGlow.position.set(1.4, 2.1, -13.63);
    this.scene.add(screenGlow);

    // Server Room Racks with blinking LEDs
    const rackPositions: Array<[number, number]> = [
      [10.5, -11.5],
      [13.0, -11.5],
      [15.5, -11.5],
      [10.5, -6.5],
      [15.5, -6.5],
    ];
    const rackMat = new THREE.MeshStandardMaterial({
      color: '#090d16',
      roughness: 0.5,
      metalness: 0.65,
    });
    for (const [rx, rz] of rackPositions) {
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.5, 1.0), rackMat);
      rack.position.set(rx, 1.25, rz);
      rack.castShadow = true;
      this.scene.add(rack);

      for (let i = 0; i < 4; i++) {
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.05, 0.04),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x22c55e : 0x38bdf8 })
        );
        led.position.set(rx - 0.35 + i * 0.22, 0.7 + i * 0.42, rz + 0.52);
        this.scene.add(led);
        this.serverLeds.push(led);
      }
    }

    // Coffee Lounge Counter, Espresso Machine & Sofa
    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.0, 3.6),
      new THREE.MeshStandardMaterial({ color: '#44403c', roughness: 0.5 })
    );
    counter.position.set(17.8, 0.5, 4.0);
    counter.castShadow = true;
    this.scene.add(counter);

    const espresso = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.55, 0.7),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.8, roughness: 0.25 })
    );
    espresso.position.set(17.8, 1.28, 3.6);
    this.scene.add(espresso);

    const sofa = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.65, 1.2),
      new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.85 })
    );
    sofa.position.set(16.5, 0.33, 10.5);
    sofa.castShadow = true;
    this.scene.add(sofa);

    // Decorative Indoor Office Plants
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
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.6, roughness: 0.3 })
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

    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), mat);
    seat.position.y = 0.46;
    chair.add(seat);

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.08), mat);
    back.position.set(0, 0.74, -0.22);
    chair.add(back);

    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.22, 0.44, 8),
      new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7 })
    );
    leg.position.y = 0.22;
    chair.add(leg);

    this.scene.add(chair);
  }

  private createOfficePlant(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.22, 0.45, 10),
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.8 })
    );
    pot.position.y = 0.22;
    group.add(pot);

    const leaves = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.45, 0),
      new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.85 })
    );
    leaves.position.y = 0.75;
    leaves.castShadow = true;
    group.add(leaves);

    this.scene.add(group);
  }

  private createDeskForAgent(
    x: number,
    z: number,
    facing: number,
    accentColor: string
  ): THREE.Mesh[] {
    const forwardX = Math.sin(facing);
    const forwardZ = Math.cos(facing);

    this.createChair(x, z, facing, '#1e293b');

    const deskGroup = new THREE.Group();
    deskGroup.position.set(x + forwardX * 0.85, 0, z + forwardZ * 0.85);
    deskGroup.rotation.y = facing;

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.08, 0.82),
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.2 })
    );
    top.position.y = 0.76;
    top.castShadow = true;
    top.receiveShadow = true;
    deskGroup.add(top);

    const legMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.7 });
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.7), legMat);
    legL.position.set(-0.72, 0.37, 0);
    const legR = legL.clone();
    legR.position.set(0.72, 0.37, 0);
    deskGroup.add(legL, legR);

    // Dual Monitors
    const screens: THREE.Mesh[] = [];
    for (const offsetX of [-0.34, 0.34]) {
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.36, 0.04),
        new THREE.MeshStandardMaterial({ color: '#020617', metalness: 0.5 })
      );
      bezel.position.set(offsetX, 1.04, 0.16);
      bezel.rotation.y = offsetX < 0 ? 0.12 : -0.12;
      deskGroup.add(bezel);

      const screenMat = new THREE.MeshBasicMaterial({ color: accentColor });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.3), screenMat);
      screen.position.set(0, 0, -0.025);
      screen.rotation.y = Math.PI;
      bezel.add(screen);
      screens.push(screen);
    }

    this.scene.add(deskGroup);
    return screens;
  }

  private buildCharacters(): void {
    for (const bp of COMPANY_ROSTER) {
      const monitorScreens = this.createDeskForAgent(
        bp.deskPos.x,
        bp.deskPos.z,
        bp.deskFacing,
        bp.accentColor
      );

      const root = new THREE.Group();
      root.position.set(bp.deskPos.x, 0, bp.deskPos.z);
      root.rotation.y = bp.deskFacing;

      const statusRing = new THREE.Mesh(
        new THREE.RingGeometry(0.32, 0.42, 24),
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

      const pantsMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.8 });
      const shirtMat = new THREE.MeshStandardMaterial({ color: bp.shirtColor, roughness: 0.65 });
      const skinMat = new THREE.MeshStandardMaterial({ color: bp.skinColor, roughness: 0.6 });
      const hairMat = new THREE.MeshStandardMaterial({ color: bp.hairColor, roughness: 0.75 });
      const accentMat = new THREE.MeshStandardMaterial({
        color: bp.accentColor,
        emissive: bp.accentColor,
        emissiveIntensity: 0.25,
      });

      // Legs
      const makeLeg = (offsetX: number) => {
        const pivot = new THREE.Group();
        pivot.position.set(offsetX, 0.65, 0);
        const legMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.16), pantsMat);
        legMesh.position.y = -0.31;
        legMesh.castShadow = true;
        legMesh.userData.agentId = bp.id;
        this.pickMeshes.push(legMesh);
        pivot.add(legMesh);
        return pivot;
      };
      const leftLeg = makeLeg(-0.1);
      const rightLeg = makeLeg(0.1);
      bodyGroup.add(leftLeg, rightLeg);

      // Torso
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), shirtMat);
      torso.position.y = 0.94;
      torso.castShadow = true;
      torso.userData.agentId = bp.id;
      this.pickMeshes.push(torso);
      bodyGroup.add(torso);

      // Role Accent Lanyard / Tie
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.03), accentMat);
      tie.position.set(0, 0.95, 0.13);
      bodyGroup.add(tie);

      // Arms
      const makeArm = (offsetX: number) => {
        const pivot = new THREE.Group();
        pivot.position.set(offsetX, 1.18, 0);
        const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, 0.13), shirtMat);
        sleeve.position.y = -0.22;
        sleeve.castShadow = true;
        sleeve.userData.agentId = bp.id;
        this.pickMeshes.push(sleeve);
        pivot.add(sleeve);

        const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), skinMat);
        hand.position.y = -0.46;
        pivot.add(hand);
        return pivot;
      };
      const leftArm = makeArm(-0.28);
      const rightArm = makeArm(0.28);
      bodyGroup.add(leftArm, rightArm);

      // Head + Hair
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), skinMat);
      head.position.y = 1.4;
      head.castShadow = true;
      head.userData.agentId = bp.id;
      this.pickMeshes.push(head);
      bodyGroup.add(head);

      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3), hairMat);
      hair.position.y = 1.54;
      bodyGroup.add(hair);

      // Role Label Sprite
      const labelSprite = this.createBadgeSprite(bp.title, bp.accentColor);
      labelSprite.position.set(0, 1.95, 0);
      root.add(labelSprite);

      // Speech Bubble Sprite (hidden until needed)
      const speechSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false })
      );
      speechSprite.position.set(0, 2.38, 0);
      speechSprite.scale.set(2.8, 0.65, 1);
      speechSprite.visible = false;
      root.add(speechSprite);

      this.scene.add(root);

      this.rigs.set(bp.id, {
        id: bp.id,
        root,
        bodyGroup,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        statusRing,
        monitorScreens,
        labelSprite,
        speechSprite,
        lastSpeechText: null,
        targetPos: new THREE.Vector3(bp.deskPos.x, 0, bp.deskPos.z),
        targetRotY: bp.deskFacing,
        activity: 'idle',
        walkPhase: 0,
      });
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

  public syncAgents(agents: AgentRuntimeState[]): void {
    for (const agent of agents) {
      const rig = this.rigs.get(agent.id);
      if (!rig) continue;

      rig.targetPos.set(agent.position.x, 0, agent.position.z);
      rig.targetRotY = agent.rotationY;
      rig.activity = agent.activity;
      rig.walkPhase = agent.walkCyclePhase;

      const ringMat = rig.statusRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(ACTIVITY_COLORS[agent.activity] ?? 0x64748b);

      // Glow monitors when agent is actively working/reviewing
      const isWorking = agent.activity === 'working' || agent.activity === 'reviewing';
      for (const scr of rig.monitorScreens) {
        (scr.material as THREE.MeshBasicMaterial).color.set(
          isWorking ? agent.accentColor : '#1e293b'
        );
      }

      this.updateSpeechSprite(rig, agent.speechBubble);
    }
  }

  public setCameraPreset(preset: CctvCameraPreset): void {
    this.activeCameraId = preset.id;
    this.quadMode = false;
    this.followSelected = false;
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
      rig.root.position.lerp(rig.targetPos, Math.min(1, dt * 12));

      // Shortest angle interpolation
      let diff = rig.targetRotY - rig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.root.rotation.y += diff * Math.min(1, dt * 10);

      if (rig.activity === 'walking') {
        const swing = Math.sin(rig.walkPhase) * 0.62;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.x = -swing * 0.75;
        rig.rightArm.rotation.x = swing * 0.75;
        rig.bodyGroup.position.y = Math.abs(Math.cos(rig.walkPhase)) * 0.05;
      } else if (rig.activity === 'working' || rig.activity === 'reviewing') {
        rig.leftLeg.rotation.x = -0.35;
        rig.rightLeg.rotation.x = -0.35;
        rig.leftArm.rotation.x = -0.75 + Math.sin(now * 0.012) * 0.06;
        rig.rightArm.rotation.x = -0.75 + Math.cos(now * 0.012) * 0.06;
        rig.bodyGroup.position.y = -0.14;
      } else {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftArm.rotation.x = Math.sin(now * 0.002) * 0.04;
        rig.rightArm.rotation.x = -Math.sin(now * 0.002) * 0.04;
        rig.bodyGroup.position.y = Math.sin(now * 0.003) * 0.015;
      }
    }

    // Selection ring & PTZ auto-tracking
    if (this.selectedAgentId) {
      const sel = this.rigs.get(this.selectedAgentId);
      if (sel) {
        this.selectionRing.position.x = sel.root.position.x;
        this.selectionRing.position.z = sel.root.position.z;
        this.selectionRing.scale.setScalar(1 + Math.sin(now * 0.006) * 0.08);

        if (this.followSelected && !this.quadMode) {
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
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
