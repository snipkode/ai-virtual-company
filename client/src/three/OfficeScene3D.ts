import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  BOARDROOM_SEATS,
  CCTV_CAMERAS,
  OFFICE_BOUNDS,
  OFFICE_ZONES,
} from '../../../shared/officeLayout';
import type { AgentRuntimeState, CctvCameraPreset } from '../../../shared/types';
import {
  ACTIVITY_COLORS,
  type CharacterRig,
  type GhostObserverRig,
  buildCharactersHD,
  buildGhostObserverHD,
} from './OfficeCharacterBuilder';
import {
  type AnimatedGateOrDoor,
  buildDoorsAndSecurityGatesHD,
} from './OfficeDoorGateBuilder';
import { buildOfficeEnvironmentHD } from './OfficeEnvironmentBuilder';
import { type SkyUniforms, buildOfficeExteriorHD } from './OfficeExteriorBuilder';
import { type RoofMode, buildOfficeRoofAndFacadeHD } from './OfficeRoofBuilder';
import { OfficeSpatialAudio } from './OfficeSpatialAudio';
import {
  ELEVATOR_BOUNDS,
  FLOOR_ELEVATIONS,
  FLOOR_HEIGHT,
  NUM_FLOORS,
  ROOFTOP_FLOOR_Y,
  buildStairAndElevatorHD,
  resolveStaircaseElevation,
} from './OfficeStairElevatorBuilder';
import { createSpeechTexture, drawAgentScreenCanvas } from './OfficeTextures';
import { buildUpperFloorsHD } from './OfficeUpperFloorsBuilder';

export type { RoofMode };
export type AtmosphereMode = 'auto' | 'day' | 'sunset' | 'night';
export type GhostCameraMode = 'chase' | 'first_person' | 'orbit';
export type EmployeeFollowMode = 'off' | 'ptz' | 'chase' | 'first_person';

interface RooftopBreakState {
  phase: 'ground' | 'to_lift' | 'riding_up' | 'to_terrace' | 'at_terrace' | 'to_lift_down' | 'riding_down';
  spotIndex: number;
  walkPhase: number;
}

const ROOFTOP_BREAK_SPOTS: ReadonlyArray<{ x: number; z: number; rotY: number }> = [
  { x: 11.2, z: 5.8, rotY: 0.4 },
  { x: 11.2, z: 8.8, rotY: -0.4 },
  { x: 15.2, z: 5.8, rotY: -0.4 },
  { x: 15.2, z: 8.8, rotY: 0.4 },
  { x: 16.0, z: 4.5, rotY: Math.PI / 2 },
];

const ROOFTOP_BREAK_ELIGIBLE = new Set([
  'ceo',
  'cto',
  'cpo',
  'cmo',
  'uiux',
  'frontend',
  'fullstack',
  'architect',
  'qa',
  'project_mgr',
  'biz_analyst',
]);

function shortestAngleDiff(from: number, to: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function dampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

const PIXEL_RATIO_STEPS = [2, 1.5, 1.25, 1, 0.75];

export class OfficeScene3D {
  private frameRateCap = 0;
  private lastRenderMs = 0;
  private readonly container: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly primaryCamera: THREE.PerspectiveCamera;
  private readonly quadCameras: THREE.PerspectiveCamera[] = [];
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private readonly rigs: Map<string, CharacterRig>;
  private readonly pickMeshes: THREE.Object3D[] = [];
  private readonly serverLeds: THREE.Mesh[];
  private readonly cctvLeds: THREE.Mesh[];
  private readonly hologramRings: THREE.Mesh[];
  private readonly fanRotors: THREE.Group[];
  private readonly heliGroup: THREE.Group;
  private readonly heliMainRotor: THREE.Group;
  private readonly heliTailRotor: THREE.Group;
  private readonly holoGlobe: THREE.Mesh;
  private readonly beaconLeds: THREE.Mesh[];
  private readonly windsock: THREE.Group;
  private readonly skyUniforms: SkyUniforms;
  private readonly skylineMaterials: THREE.MeshStandardMaterial[];
  private readonly groundMaterial: THREE.MeshStandardMaterial;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private readonly spatialAudio = new OfficeSpatialAudio();
  private readonly rooftopBreakStates = new Map<string, RooftopBreakState>();
  private readonly cabGroup: THREE.Group;
  private readonly cabFloorLed: THREE.Mesh;
  private readonly cabFloorButtons: THREE.Mesh[];
  private readonly cabDoorLeft: THREE.Mesh;
  private readonly cabDoorRight: THREE.Mesh;
  private readonly doorGateItems: Array<{ item: AnimatedGateOrDoor; openAmount: number; wasOpen: boolean }> = [];
  private readonly setRoofModeFn: (mode: RoofMode) => void;
  private readonly setUpperRoofModeFn: (mode: RoofMode) => void;
  private readonly envTextures: THREE.Texture[];
  private readonly selectionRing: THREE.Mesh;

  private activeCameraId = 'cam-01';
  private quadMode = false;
  private hdMode = false;
  private pixelRatioLevel = 1;
  private frameEmaMs = 16.7;
  private lastQualityCheckMs = 0;
  private roofMode: RoofMode = 'full';
  private atmosphereMode: AtmosphereMode = 'night';
  private simHourUtc = 22;
  private heliHoverLift = 0;
  private elevatorY = 0;
  private elevatorTargetY = 0;
  private elevatorDoorOpen = 1;
  private ghostRidingElevator = false;
  private justExitedElevator = false;
  private elevatorDwellMs = 0;
  private lastGhostOnRooftop = false;
  private lastGhostFloor = 1;
  private lastGhostRiding = false;
  private selectedAgentId: string | null = null;
  private followMode: EmployeeFollowMode = 'off';
  private ghostMode = false;
  private ghostCameraMode: GhostCameraMode = 'chase';
  private fpYaw = Math.PI;
  private fpPitch = -0.05;
  private targetFpYaw = Math.PI;
  private targetFpPitch = -0.05;
  private empFpYawOffset = 0;
  private empFpPitch = -0.04;
  private targetEmpFpYawOffset = 0;
  private targetEmpFpPitch = -0.04;
  private empSmoothedYaw = 0;
  private empSmoothedEyeY = 1.54;
  private ghostVelX = 0;
  private ghostVelZ = 0;
  private ghostGroundY = 0;
  private ghostJumpOffset = 0;
  private ghostVelY = 0;
  private ghostJumpsUsed = 0;
  private ghostJumpSquash = 0;
  private camGlide: {
    pos: THREE.Vector3;
    target: THREE.Vector3;
    fov: number;
  } | null = null;
  private isPointerLooking = false;
  private pointerDownPos = { x: 0, y: 0 };
  private lastPointerPos = { x: 0, y: 0 };
  private isUserOrbiting = false;
  private ghostRig: GhostObserverRig;
  private lastGhostZone = '';
  private readonly pressedKeys = new Set<string>();
  private ghostVirtualInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jump: false,
  };
  private rafId = 0;
  private lastFrameMs = performance.now();
  private resizeObserver: ResizeObserver;
  private onSelectAgentCallback?: (agentId: string | null) => void;
  private onSelectCameraCallback?: (cameraId: string) => void;
  private onGhostZoneChangeCallback?: (zoneLabel: string) => void;
  private onGhostFloorChangeCallback?: (onRooftop: boolean) => void;
  private onGhostFloorLevelChangeCallback?: (floorNumber: number, riding: boolean) => void;

  constructor(
    container: HTMLElement,
    callbacks?: {
      onSelectAgent?: (agentId: string | null) => void;
      onSelectCamera?: (cameraId: string) => void;
      onGhostZoneChange?: (zoneLabel: string) => void;
      onGhostFloorChange?: (onRooftop: boolean) => void;
      onGhostFloorLevelChange?: (floorNumber: number, riding: boolean) => void;
    }
  ) {
    this.container = container;
    this.onSelectAgentCallback = callbacks?.onSelectAgent;
    this.onSelectCameraCallback = callbacks?.onSelectCamera;
    this.onGhostZoneChangeCallback = callbacks?.onGhostZoneChange;
    this.onGhostFloorChangeCallback = callbacks?.onGhostFloorChange;
    this.onGhostFloorLevelChangeCallback = callbacks?.onGhostFloorLevelChange;

    this.scene.background = new THREE.Color('#050a14');
    this.scene.fog = new THREE.FogExp2('#071022', 0.0052);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_STEPS[this.pixelRatioLevel] ?? 1.5);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    // Physically Based Image-Based Lighting (IBL) via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.52;
    roomEnv.dispose();
    pmrem.dispose();

    const maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const initialPreset = CCTV_CAMERAS[0];
    this.primaryCamera = new THREE.PerspectiveCamera(
      initialPreset.fov,
      width / height,
      0.1,
      260
    );
    this.primaryCamera.position.set(
      initialPreset.position.x,
      initialPreset.position.y,
      initialPreset.position.z
    );

    // 4 dedicated cameras for Quad-Cam 2x2 CCTV matrix (CAM-02..CAM-05)
    for (const preset of CCTV_CAMERAS.slice(1, 5)) {
      const cam = new THREE.PerspectiveCamera(preset.fov, width / height, 0.1, 260);
      cam.position.set(preset.position.x, preset.position.y, preset.position.z);
      cam.lookAt(preset.lookAt.x, preset.lookAt.y, preset.lookAt.z);
      this.quadCameras.push(cam);
    }

    // HD Post-Processing Pipeline: MSAA RenderTarget + RenderPass + Subtle Bloom + ToneMapped OutputPass
    const msaaTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, msaaTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.primaryCamera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.24, // gentle cinematic bloom strength
      0.32, // radius
      0.92 // high threshold so only true emissives glow
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.controls = new OrbitControls(this.primaryCamera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.panSpeed = 0.75;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 90;
    this.controls.target.set(
      initialPreset.lookAt.x,
      initialPreset.lookAt.y,
      initialPreset.lookAt.z
    );
    this.controls.update();

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.64, 40),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.032;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.setupLighting();

    const envResult = buildOfficeEnvironmentHD(this.scene, maxAnisotropy, this.pickMeshes);
    this.serverLeds = envResult.serverLeds;
    this.cctvLeds = envResult.cctvLeds;
    this.hologramRings = envResult.hologramRings;
    this.holoGlobe = envResult.holoGlobe;
    this.envTextures = envResult.textures;

    const roofResult = buildOfficeRoofAndFacadeHD(this.scene, maxAnisotropy);
    this.fanRotors = roofResult.fanRotors;
    this.heliGroup = roofResult.heliGroup;
    this.heliMainRotor = roofResult.heliMainRotor;
    this.heliTailRotor = roofResult.heliTailRotor;
    this.beaconLeds = roofResult.beaconLeds;
    this.windsock = roofResult.windsock;
    this.setRoofModeFn = roofResult.setRoofMode;
    this.envTextures.push(...roofResult.textures);

    roofResult.roofGroup.position.y = ROOFTOP_FLOOR_Y - 3.92;

    const upperFloors = buildUpperFloorsHD(this.scene, maxAnisotropy);
    this.setUpperRoofModeFn = upperFloors.setUpperRoofMode;
    this.envTextures.push(...upperFloors.textures);

    const exteriorResult = buildOfficeExteriorHD(this.scene, maxAnisotropy);
    this.skyUniforms = exteriorResult.skyUniforms;
    this.skylineMaterials = exteriorResult.skylineMaterials;
    this.groundMaterial = exteriorResult.groundMaterial;
    this.envTextures.push(...exteriorResult.textures);

    const stairElev = buildStairAndElevatorHD(this.scene, maxAnisotropy);
    this.cabGroup = stairElev.cabGroup;
    this.cabFloorLed = stairElev.cabFloorLed;
    this.cabFloorButtons = stairElev.cabFloorButtons;
    this.cabDoorLeft = stairElev.doorLeft;
    this.cabDoorRight = stairElev.doorRight;
    this.envTextures.push(...stairElev.textures);

    const doorsResult = buildDoorsAndSecurityGatesHD(this.scene);
    for (const item of doorsResult.items) {
      this.doorGateItems.push({ item, openAmount: 0, wasOpen: false });
    }
    this.envTextures.push(...doorsResult.textures);

    this.syncQuadCameraViews();

    this.rigs = buildCharactersHD(
      this.scene,
      maxAnisotropy,
      this.pickMeshes,
      envResult.deskBuilder,
      (rig) => this.renderAgentScreenTexture(rig, performance.now(), true)
    );
    this.ghostRig = buildGhostObserverHD(this.scene);

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.controls.addEventListener('start', this.handleOrbitStart);
    this.controls.addEventListener('end', this.handleOrbitEnd);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xf8fafc, 1.45);
    this.keyLight.position.set(-16, 28, 18);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 70;
    this.keyLight.shadow.camera.left = -24;
    this.keyLight.shadow.camera.right = 24;
    this.keyLight.shadow.camera.top = 20;
    this.keyLight.shadow.camera.bottom = -20;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);

    // Architectural rim light for crisp 3D depth & metallic edge highlights
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(18, 12, -16);
    this.scene.add(rimLight);

    // Warm/cool architectural zone accent lights
    const zoneLights: Array<[number, number, number, number, number]> = [
      [-11, 4.8, -8, 0xfef3c7, 0.75],
      [1.4, 4.8, -7.8, 0x93c5fd, 0.85],
      [13, 4.8, -8, 0x22d3ee, 0.72],
      [-9, 4.8, 7, 0x60a5fa, 0.8],
      [8, 4.8, 7, 0x6ee7b7, 0.7],
      [16.8, 3.4, 6.2, 0xfbbf24, 0.95],
    ];
    for (const [x, y, z, color, intensity] of zoneLights) {
      const pt = new THREE.PointLight(color, intensity, 22, 1.4);
      pt.position.set(x, y, z);
      this.scene.add(pt);
    }
  }

  private detectGhostZone(x: number, z: number, y = 0): string {
    if (y >= 13.5) {
      if (x >= 2.8 && x <= 6.6 && z >= -2.3 && z <= 1.6) return 'ROOFTOP PENTHOUSE';
      if (x < -5.5 && z < 0) return 'ROOFTOP HELIPAD';
      if (x < -4.5 && z >= 1.0) return 'ROOFTOP SOLAR FARM';
      if (x > 7.5 && z < -1.0) return 'ROOFTOP HVAC YARD';
      if (x > 7.5 && z >= 2.0) return 'ROOFTOP SKY GARDEN';
      return 'ROOFTOP PROMENADE';
    }
    if (y >= 9.5) {
      return x < 0 ? '4F VIP PENTHOUSE LOUNGE' : '4F WELLNESS & SKY BISTRO';
    }
    if (y >= 5.8) {
      return x < 0 ? '3F BRIEFING THEATER' : '3F WAR ROOM & BROADCAST';
    }
    if (y >= 2.2) {
      return x < 0 ? '2F R&D INNOVATION LAB' : '2F MOTION & GPU STUDIO';
    }
    if (z > 13.8) return 'MAIN LOBBY ENTRANCE';
    const found = OFFICE_ZONES.find(
      (zn) => x >= zn.x1 && x <= zn.x2 && z >= zn.z1 && z <= zn.z2
    );
    return found ? found.label : 'CENTRAL CORRIDOR';
  }

  private getNearestFloorNumber(y: number): number {
    const idx = Math.max(0, Math.min(NUM_FLOORS, Math.round(y / FLOOR_HEIGHT)));
    return idx + 1;
  }

  private updateCabFloorButtons(targetFloorNumber: number): void {
    this.cabFloorButtons.forEach((btn, idx) => {
      const mat = btn.material as THREE.MeshBasicMaterial;
      if (idx + 1 === targetFloorNumber) {
        mat.color.setHex(this.ghostRidingElevator ? 0xf59e0b : 0x22d3ee);
      } else {
        mat.color.setHex(0x334155);
      }
    });
  }

  private syncGhostFloorNotifications(y: number, riding: boolean, force = false): void {
    const floorNumber = this.getNearestFloorNumber(y);
    const onRoof = y >= ROOFTOP_FLOOR_Y - 1.2;
    if (force || onRoof !== this.lastGhostOnRooftop) {
      this.lastGhostOnRooftop = onRoof;
      this.onGhostFloorChangeCallback?.(onRoof);
    }
    if (force || floorNumber !== this.lastGhostFloor || riding !== this.lastGhostRiding) {
      this.lastGhostFloor = floorNumber;
      this.lastGhostRiding = riding;
      this.updateCabFloorButtons(floorNumber);
      this.onGhostFloorLevelChangeCallback?.(floorNumber, riding);
    }
  }

  public selectGhostElevatorFloor(floorNumber: number): void {
    if (!this.ghostMode) {
      this.setGhostMode(true);
    }
    const clampedFloor = Math.max(1, Math.min(FLOOR_ELEVATIONS.length, Math.round(floorNumber)));
    const gr = this.ghostRig;
    const currentFloor = this.getNearestFloorNumber(gr.root.position.y);
    const startY = FLOOR_ELEVATIONS[currentFloor - 1];
    const targetY = FLOOR_ELEVATIONS[clampedFloor - 1];

    const prevX = gr.root.position.x;
    const prevY = gr.root.position.y;
    const prevZ = gr.root.position.z;
    const dx = ELEVATOR_BOUNDS.cx - prevX;
    const dy = startY - prevY;
    const dz = ELEVATOR_BOUNDS.cz - prevZ;

    gr.root.position.set(ELEVATOR_BOUNDS.cx, startY, ELEVATOR_BOUNDS.cz);
    gr.targetRotY = 0;
    this.ghostGroundY = startY;
    this.ghostJumpOffset = 0;
    this.ghostVelY = 0;
    this.ghostJumpsUsed = 0;
    this.ghostJumpSquash = 0;
    gr.haloRing.position.y = 0.03;
    if (this.ghostCameraMode !== 'first_person') {
      this.primaryCamera.position.x += dx;
      this.primaryCamera.position.y += dy;
      this.primaryCamera.position.z += dz;
      this.controls.target.x += dx;
      this.controls.target.y += dy;
      this.controls.target.z += dz;
    }

    this.elevatorY = startY;
    this.elevatorTargetY = targetY;
    this.justExitedElevator = false;
    this.elevatorDwellMs = 500;

    if (Math.abs(targetY - startY) < 0.05) {
      this.ghostRidingElevator = false;
      this.syncGhostFloorNotifications(targetY, false, true);
      this.updateCabFloorButtons(clampedFloor);
      return;
    }

    this.ghostRidingElevator = true;
    this.syncGhostFloorNotifications(startY, true, true);
    this.updateCabFloorButtons(clampedFloor);
  }

  public triggerGhostElevator(floorNumber?: number): void {
    if (typeof floorNumber === 'number') {
      this.selectGhostElevatorFloor(floorNumber);
      return;
    }
    const currentFloor = this.getNearestFloorNumber(this.ghostRig.root.position.y);
    const nextFloor = currentFloor < FLOOR_ELEVATIONS.length ? currentFloor + 1 : 1;
    this.selectGhostElevatorFloor(nextFloor);
  }

  private resetGhostJumpState(): void {
    this.ghostJumpOffset = 0;
    this.ghostVelY = 0;
    this.ghostJumpsUsed = 0;
    this.ghostJumpSquash = 0;
    this.ghostRig.root.position.y = this.ghostGroundY;
    this.ghostRig.haloRing.position.y = 0.03;
    this.ghostRig.leftArm.rotation.z = 0;
    this.ghostRig.rightArm.rotation.z = 0;
  }

  private launchGhostJump(velocity: number, jumpsUsed: number, isDoubleJump: boolean): void {
    this.ghostVelY = velocity;
    this.ghostJumpsUsed = jumpsUsed;
    this.ghostJumpSquash = 0;
    this.spatialAudio.playJumpSound(isDoubleJump);
  }

  public triggerGhostJump(): void {
    if (!this.ghostMode || this.ghostRidingElevator) return;
    if (this.ghostJumpOffset <= 0.04) {
      this.launchGhostJump(5.4, 1, false);
    } else if (this.ghostJumpsUsed < 2) {
      this.launchGhostJump(4.9, 2, true);
    }
  }

  public triggerAgentJump(agentId: string): void {
    const rig = this.rigs.get(agentId);
    if (!rig) return;
    if (rig.jumpOffset <= 0.04) {
      rig.jumpVelY = 4.9;
      rig.jumpSquash = 0;
      this.spatialAudio.playJumpSound(false);
    }
  }

  public triggerAllAgentsJump(): void {
    let jumped = false;
    for (const rig of this.rigs.values()) {
      if (rig.jumpOffset <= 0.04) {
        rig.jumpVelY = 4.6 + (rig.animSeed % 7) * 0.12;
        rig.jumpSquash = 0;
        jumped = true;
      }
    }
    if (jumped) {
      this.spatialAudio.playJumpSound(false);
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Space') {
      if (this.ghostMode) {
        e.preventDefault();
        if (!e.repeat) {
          this.triggerGhostJump();
        }
        this.pressedKeys.add('Space');
        return;
      }
      if (this.followMode !== 'off' && this.selectedAgentId) {
        e.preventDefault();
        if (!e.repeat) {
          this.triggerAgentJump(this.selectedAgentId);
        }
        return;
      }
    }
    if (e.code === 'KeyE' && this.ghostMode) {
      e.preventDefault();
      this.triggerGhostElevator();
      return;
    }
    if (this.ghostMode && /^Digit[1-5]$/.test(e.code)) {
      e.preventDefault();
      this.selectGhostElevatorFloor(Number(e.code.slice(-1)));
      return;
    }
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
      jump: false,
    };
  };

  public setGhostVirtualInput(
    patch: Partial<{
      forward: boolean;
      backward: boolean;
      left: boolean;
      right: boolean;
      sprint: boolean;
      jump: boolean;
    }>
  ): void {
    const jumpPressedNow = Boolean(patch.jump) && !this.ghostVirtualInput.jump;
    this.ghostVirtualInput = { ...this.ghostVirtualInput, ...patch };
    if (jumpPressedNow) {
      this.triggerGhostJump();
    }
  }

  private handleOrbitStart = (): void => {
    this.isUserOrbiting = true;
    this.camGlide = null;
  };

  private handleOrbitEnd = (): void => {
    this.isUserOrbiting = false;
  };

  private restoreAllAvatarVisibility(): void {
    this.ghostRig.bodyGroup.visible = true;
    this.ghostRig.orbitRing.visible = true;
    for (const rig of this.rigs.values()) {
      rig.bodyGroup.visible = true;
      rig.labelSprite.visible = true;
    }
  }

  public setGhostCameraMode(mode: GhostCameraMode): void {
    this.ghostCameraMode = mode;
    if (!this.ghostMode) return;

    this.restoreAllAvatarVisibility();
    const gp = this.ghostRig.root.position;

    if (mode === 'first_person') {
      this.controls.enabled = false;
      this.camGlide = null;
      this.fpYaw = this.ghostRig.root.rotation.y;
      this.targetFpYaw = this.fpYaw;
      this.fpPitch = -0.03;
      this.targetFpPitch = -0.03;
      this.ghostRig.bodyGroup.visible = false;
      this.ghostRig.orbitRing.visible = false;
      this.primaryCamera.fov = 62;
      this.primaryCamera.updateProjectionMatrix();
    } else {
      this.controls.enabled = true;
      this.controls.minDistance = 2.2;
      this.controls.maxDistance = 10;
      this.controls.maxPolarAngle = Math.PI * 0.48;
      const behindX = Math.sin(this.ghostRig.root.rotation.y) * 4.4;
      const behindZ = Math.cos(this.ghostRig.root.rotation.y) * 4.4;
      this.camGlide = {
        pos: new THREE.Vector3(gp.x - behindX, gp.y + 2.7, gp.z - behindZ),
        target: new THREE.Vector3(gp.x, gp.y + 1.28, gp.z),
        fov: 54,
      };
    }
  }

  public setGhostMode(enabled: boolean): void {
    this.ghostMode = enabled;
    this.ghostRig.root.visible = enabled;
    this.restoreAllAvatarVisibility();

    if (enabled) {
      this.quadMode = false;
      this.followMode = 'off';
      this.ghostGroundY = this.ghostRig.root.position.y;
      this.resetGhostJumpState();
      this.setGhostCameraMode(this.ghostCameraMode);

      const gp = this.ghostRig.root.position;
      const zone = this.detectGhostZone(gp.x, gp.z, this.ghostGroundY);
      this.lastGhostZone = zone;
      this.onGhostZoneChangeCallback?.(zone);
      this.syncGhostFloorNotifications(this.ghostGroundY, this.ghostRidingElevator, true);
    } else {
      this.resetGhostJumpState();
      this.controls.enabled = true;
      this.controls.minDistance = 4;
      this.controls.maxDistance = 54;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      const preset =
        CCTV_CAMERAS.find((c) => c.id === this.activeCameraId) ?? CCTV_CAMERAS[0];
      if (preset) {
        this.setCameraPreset(preset);
      }
    }
  }

  private resolveCameraView(preset: CctvCameraPreset): {
    x: number;
    y: number;
    z: number;
    lx: number;
    ly: number;
    lz: number;
    fov: number;
  } {
    // When full roof is closed, position indoor zone CCTV cameras beneath the ceiling (y = 3.22)
    if (this.roofMode === 'full') {
      switch (preset.id) {
        case 'cam-02':
          return { x: -18.8, y: 3.22, z: -2.8, lx: -8.5, ly: 1.0, lz: -9.2, fov: 66 };
        case 'cam-03':
          return { x: -18.8, y: 3.22, z: 13.0, lx: -7.5, ly: 0.9, lz: 6.2, fov: 68 };
        case 'cam-04':
          return { x: 18.8, y: 3.22, z: 13.0, lx: 9.2, ly: 0.9, lz: 6.2, fov: 68 };
        case 'cam-05':
          return { x: 18.8, y: 3.22, z: -12.8, lx: 11.5, ly: 1.0, lz: -7.8, fov: 66 };
      }
    }
    return {
      x: preset.position.x,
      y: preset.position.y,
      z: preset.position.z,
      lx: preset.lookAt.x,
      ly: preset.lookAt.y,
      lz: preset.lookAt.z,
      fov: preset.fov,
    };
  }

  private syncQuadCameraViews(): void {
    const presets = CCTV_CAMERAS.slice(1, 5);
    for (let i = 0; i < this.quadCameras.length; i++) {
      const preset = presets[i];
      if (!preset) continue;
      const view = this.resolveCameraView(preset);
      const cam = this.quadCameras[i];
      cam.fov = view.fov;
      cam.position.set(view.x, view.y, view.z);
      cam.lookAt(view.lx, view.ly, view.lz);
      cam.updateProjectionMatrix();
    }
  }

  public setAtmosphereMode(mode: AtmosphereMode): void {
    this.atmosphereMode = mode;
  }

  public syncSimTime(simTimeIso: string): void {
    const d = new Date(simTimeIso);
    if (!Number.isNaN(d.getTime())) {
      this.simHourUtc = d.getUTCHours() + d.getUTCMinutes() / 60;
    }
  }

  public setAudioEnabled(enabled: boolean): void {
    this.spatialAudio.setEnabled(enabled);
  }

  public setRoofMode(mode: RoofMode): void {
    this.roofMode = mode;
    this.setRoofModeFn(mode);
    this.setUpperRoofModeFn(mode);
    this.syncQuadCameraViews();

    if (!this.ghostMode && !this.quadMode && this.followMode === 'off') {
      const active = CCTV_CAMERAS.find((c) => c.id === this.activeCameraId);
      if (active && ['cam-02', 'cam-03', 'cam-04', 'cam-05'].includes(active.id)) {
        const view = this.resolveCameraView(active);
        this.camGlide = {
          pos: new THREE.Vector3(view.x, view.y, view.z),
          target: new THREE.Vector3(view.lx, view.ly, view.lz),
          fov: view.fov,
        };
      }
    }
  }

  public setFrameRateCap(fps: number): void {
    this.frameRateCap = fps > 0 ? fps : 0;
  }

  public setHdMode(enabled: boolean): void {
    this.hdMode = enabled;
    const dpr = enabled
      ? Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_STEPS[this.pixelRatioLevel] ?? 1.5)
      : 1;
    this.renderer.setPixelRatio(dpr);
    this.composer.setPixelRatio(dpr);
    this.scene.environmentIntensity = enabled ? 0.52 : 0.25;
    this.handleResize();
  }

  private updateSpeechSprite(rig: CharacterRig, text: string | null): void {
    if (rig.lastSpeechText === text) return;
    rig.lastSpeechText = text;
    if (!text) {
      rig.speechSprite.visible = false;
      return;
    }

    const oldMap = rig.speechSprite.material.map;
    if (oldMap) oldMap.dispose();
    rig.speechSprite.material.map = createSpeechTexture(text);
    rig.speechSprite.material.needsUpdate = true;
    rig.speechSprite.visible = true;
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

    drawAgentScreenCanvas(rig.screenCtx, rig, blinkFrame);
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
      const lastEntry =
        agent.logs && agent.logs.length > 0 ? agent.logs[agent.logs.length - 1] : null;
      rig.latestLog = lastEntry ? lastEntry.message : '';

      const ringMat = rig.statusRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(ACTIVITY_COLORS[agent.activity] ?? 0x64748b);

      this.renderAgentScreenTexture(rig, now);
      this.updateSpeechSprite(
        rig,
        agent.speechExpiresAt && now > agent.speechExpiresAt ? null : agent.speechBubble
      );
    }
  }

  public focusAgentLaptop(agentId: string): void {
    const rig = this.rigs.get(agentId);
    if (!rig) return;

    this.restoreAllAvatarVisibility();
    this.controls.enabled = true;
    this.selectedAgentId = agentId;
    this.selectionRing.visible = true;
    this.quadMode = false;
    this.followMode = 'off';
    if (this.ghostMode) {
      this.ghostMode = false;
      this.ghostRig.root.visible = false;
    }
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 46;
    this.controls.maxPolarAngle = Math.PI * 0.46;

    const fwdX = Math.sin(rig.deskFacing);
    const fwdZ = Math.cos(rig.deskFacing);
    const rightX = Math.cos(rig.deskFacing);
    const rightZ = -Math.sin(rig.deskFacing);

    const deskX = rig.deskPos.x + fwdX * 0.8;
    const deskZ = rig.deskPos.z + fwdZ * 0.8;

    this.camGlide = {
      pos: new THREE.Vector3(
        deskX - fwdX * 1.15 + rightX * 0.56,
        1.64,
        deskZ - fwdZ * 1.15 + rightZ * 0.56
      ),
      target: new THREE.Vector3(deskX, 0.96, deskZ),
      fov: 36,
    };
  }

  public setCameraPreset(preset: CctvCameraPreset): void {
    this.restoreAllAvatarVisibility();
    this.controls.enabled = true;
    this.activeCameraId = preset.id;
    this.quadMode = false;
    this.followMode = 'off';
    if (this.ghostMode) {
      this.ghostMode = false;
      this.ghostRig.root.visible = false;
    }
    this.controls.minDistance = 4;
    this.controls.maxDistance = 54;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    const view = this.resolveCameraView(preset);
    this.camGlide = {
      pos: new THREE.Vector3(view.x, view.y, view.z),
      target: new THREE.Vector3(view.lx, view.ly, view.lz),
      fov: view.fov,
    };
  }

  public setQuadMode(enabled: boolean): void {
    this.quadMode = enabled;
    if (enabled) {
      this.restoreAllAvatarVisibility();
      this.controls.enabled = true;
      this.followMode = 'off';
      if (this.ghostMode) {
        this.ghostMode = false;
        this.ghostRig.root.visible = false;
      }
    }
  }

  public setSelectedAgent(agentId: string | null): void {
    const changed = this.selectedAgentId !== agentId;
    this.selectedAgentId = agentId;
    this.selectionRing.visible = Boolean(agentId);
    if (!agentId) {
      this.setFollowMode('off');
    } else if (changed && this.followMode !== 'off') {
      this.setFollowMode(this.followMode);
    }
  }

  public setFollowMode(mode: EmployeeFollowMode): void {
    this.followMode = mode;
    this.restoreAllAvatarVisibility();

    if (mode === 'off') {
      if (!this.ghostMode) {
        this.controls.enabled = true;
        this.controls.minDistance = 4;
        this.controls.maxDistance = 46;
        this.controls.maxPolarAngle = Math.PI * 0.46;
        const preset =
          CCTV_CAMERAS.find((c) => c.id === this.activeCameraId) ?? CCTV_CAMERAS[0];
        if (preset) {
          this.primaryCamera.fov = preset.fov;
          this.primaryCamera.updateProjectionMatrix();
        }
      }
      return;
    }

    if (this.ghostMode) {
      this.ghostMode = false;
      this.ghostRig.root.visible = false;
    }
    this.quadMode = false;

    const sel = this.selectedAgentId ? this.rigs.get(this.selectedAgentId) : null;
    if (!sel) return;

    if (mode === 'first_person') {
      this.controls.enabled = false;
      this.camGlide = null;
      this.empFpYawOffset = 0;
      this.targetEmpFpYawOffset = 0;
      this.empFpPitch = -0.05;
      this.targetEmpFpPitch = -0.05;
      this.empSmoothedYaw = sel.root.rotation.y;
      const isSeated =
        sel.activity === 'working' ||
        sel.activity === 'reviewing' ||
        sel.activity === 'meeting';
      this.empSmoothedEyeY = isSeated ? 1.24 : 1.54;
      sel.bodyGroup.visible = false;
      sel.labelSprite.visible = false;
      this.primaryCamera.fov = 62;
      this.primaryCamera.updateProjectionMatrix();
    } else if (mode === 'chase') {
      this.controls.enabled = true;
      this.controls.minDistance = 1.8;
      this.controls.maxDistance = 10;
      this.controls.maxPolarAngle = Math.PI * 0.48;

      const yaw = sel.root.rotation.y;
      const pos = sel.root.position;
      this.camGlide = {
        pos: new THREE.Vector3(
          pos.x - Math.sin(yaw) * 3.1,
          2.25,
          pos.z - Math.cos(yaw) * 3.1
        ),
        target: new THREE.Vector3(pos.x, 1.22, pos.z),
        fov: 54,
      };
    } else {
      // 'ptz'
      this.camGlide = null;
      this.controls.enabled = true;
      this.controls.minDistance = 4;
      this.controls.maxDistance = 54;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      const preset =
        CCTV_CAMERAS.find((c) => c.id === this.activeCameraId) ?? CCTV_CAMERAS[0];
      if (preset) {
        this.primaryCamera.fov = preset.fov;
        this.primaryCamera.updateProjectionMatrix();
      }
    }
  }

  private isFirstPersonActive(): boolean {
    return (
      (this.ghostMode && !this.quadMode && this.ghostCameraMode === 'first_person') ||
      (!this.ghostMode &&
        !this.quadMode &&
        this.followMode === 'first_person' &&
        Boolean(this.selectedAgentId))
    );
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
    this.lastPointerPos = { x: event.clientX, y: event.clientY };

    if (this.quadMode) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const relX = (event.clientX - rect.left) / rect.width;
      const relY = (event.clientY - rect.top) / rect.height;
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

    if (this.isFirstPersonActive()) {
      this.isPointerLooking = true;
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.isPointerLooking) return;
    const dx = event.clientX - this.lastPointerPos.x;
    const dy = event.clientY - this.lastPointerPos.y;
    this.lastPointerPos = { x: event.clientX, y: event.clientY };

    if (this.ghostMode && this.ghostCameraMode === 'first_person') {
      this.targetFpYaw -= dx * 0.0032;
      this.targetFpPitch = Math.max(
        -0.58,
        Math.min(0.58, this.targetFpPitch - dy * 0.0026)
      );
    } else if (!this.ghostMode && this.followMode === 'first_person') {
      this.targetEmpFpYawOffset = Math.max(
        -1.25,
        Math.min(1.25, this.targetEmpFpYawOffset - dx * 0.0032)
      );
      this.targetEmpFpPitch = Math.max(
        -0.55,
        Math.min(0.48, this.targetEmpFpPitch - dy * 0.0026)
      );
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    this.isPointerLooking = false;
    if (this.quadMode) return;

    const moveDist = Math.hypot(
      event.clientX - this.pointerDownPos.x,
      event.clientY - this.pointerDownPos.y
    );
    if (moveDist > 6) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      return;
    }

    const relX = (event.clientX - rect.left) / rect.width;
    const relY = (event.clientY - rect.top) / rect.height;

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
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.primaryCamera.aspect = w / h;
    this.primaryCamera.updateProjectionMatrix();
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.08, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;

    // Adaptive quality: if frames stay slow, step pixel ratio down (never up).
    this.frameEmaMs = this.frameEmaMs * 0.95 + dt * 1000 * 0.05;
    if (now - this.lastQualityCheckMs > 2000) {
      this.lastQualityCheckMs = now;
      if (this.frameEmaMs > 26 && this.pixelRatioLevel < PIXEL_RATIO_STEPS.length - 1) {
        this.pixelRatioLevel += 1;
        const ratio = Math.min(
          window.devicePixelRatio || 1,
          PIXEL_RATIO_STEPS[this.pixelRatioLevel] ?? 1
        );
        this.renderer.setPixelRatio(ratio);
        this.composer.setPixelRatio(ratio);
        this.handleResize();
      }
    }

    // Blink server & CCTV LEDs authentically
    const blinkOn = Math.floor(now / 550) % 2 === 0;
    for (let i = 0; i < this.serverLeds.length; i++) {
      this.serverLeds[i].visible = (i + (blinkOn ? 1 : 0)) % 2 === 0;
    }
    for (const led of this.cctvLeds) {
      led.visible = blinkOn;
    }
    for (const led of this.beaconLeds) {
      led.visible = blinkOn;
    }
    for (let i = 0; i < this.fanRotors.length; i++) {
      this.fanRotors[i].rotation.y += dt * (4.5 + (i % 2) * 1.4);
    }

    // 4D Atmosphere Lighting & Sky Dome Blending (Night / Sunset / Day / Auto UTC)
    let resolvedAtmos: 'day' | 'sunset' | 'night' = 'night';
    if (this.atmosphereMode === 'auto') {
      const h = this.simHourUtc;
      if (h >= 7.5 && h < 16.5) resolvedAtmos = 'day';
      else if ((h >= 5.5 && h < 7.5) || (h >= 16.5 && h < 19.0)) resolvedAtmos = 'sunset';
      else resolvedAtmos = 'night';
    } else {
      resolvedAtmos = this.atmosphereMode;
    }

    const atmosDamp = dampFactor(2.4, dt);
    const targetSkyTop =
      resolvedAtmos === 'day'
        ? new THREE.Color('#1d4ed8')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#1e1b4b')
          : new THREE.Color('#02050e');
    const targetSkyMid =
      resolvedAtmos === 'day'
        ? new THREE.Color('#60a5fa')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#9a3412')
          : new THREE.Color('#09162e');
    const targetSkyBot =
      resolvedAtmos === 'day'
        ? new THREE.Color('#bae6fd')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#f59e0b')
          : new THREE.Color('#162b4d');
    const targetSunCol =
      resolvedAtmos === 'day'
        ? new THREE.Color('#fffbeb')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#fb923c')
          : new THREE.Color('#93c5fd');
    const targetSunDir =
      resolvedAtmos === 'day'
        ? new THREE.Vector3(-0.35, 0.85, 0.4).normalize()
        : resolvedAtmos === 'sunset'
          ? new THREE.Vector3(-0.75, 0.22, 0.55).normalize()
          : new THREE.Vector3(-0.4, 0.55, 0.5).normalize();

    this.skyUniforms.uTopColor.value.lerp(targetSkyTop, atmosDamp);
    this.skyUniforms.uMidColor.value.lerp(targetSkyMid, atmosDamp);
    this.skyUniforms.uBottomColor.value.lerp(targetSkyBot, atmosDamp);
    this.skyUniforms.uSunColor.value.lerp(targetSunCol, atmosDamp);
    this.skyUniforms.uSunDir.value.lerp(targetSunDir, atmosDamp).normalize();
    const targetStars = resolvedAtmos === 'night' ? 1.0 : resolvedAtmos === 'sunset' ? 0.25 : 0.0;
    this.skyUniforms.uStarIntensity.value +=
      (targetStars - this.skyUniforms.uStarIntensity.value) * atmosDamp;

    if (this.scene.fog instanceof THREE.FogExp2) {
      const targetFogCol =
        resolvedAtmos === 'day'
          ? new THREE.Color('#7db4e0')
          : resolvedAtmos === 'sunset'
            ? new THREE.Color('#3b2232')
            : new THREE.Color('#071022');
      const targetFogDens =
        resolvedAtmos === 'day' ? 0.0028 : resolvedAtmos === 'sunset' ? 0.0042 : 0.0052;
      this.scene.fog.color.lerp(targetFogCol, atmosDamp);
      this.scene.fog.density += (targetFogDens - this.scene.fog.density) * atmosDamp;
    }

    const targetHemiSky =
      resolvedAtmos === 'day'
        ? new THREE.Color('#f0f9ff')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#fed7aa')
          : new THREE.Color('#dbeafe');
    const targetHemiInt = resolvedAtmos === 'day' ? 1.25 : resolvedAtmos === 'sunset' ? 0.92 : 0.72;
    this.hemiLight.color.lerp(targetHemiSky, atmosDamp);
    this.hemiLight.intensity += (targetHemiInt - this.hemiLight.intensity) * atmosDamp;

    const targetKeyCol =
      resolvedAtmos === 'day'
        ? new THREE.Color('#fffbeb')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#fdba74')
          : new THREE.Color('#f8fafc');
    const targetKeyInt = resolvedAtmos === 'day' ? 2.25 : resolvedAtmos === 'sunset' ? 1.95 : 1.45;
    const targetKeyPos =
      resolvedAtmos === 'day'
        ? new THREE.Vector3(-14, 34, 18)
        : resolvedAtmos === 'sunset'
          ? new THREE.Vector3(-28, 13, 20)
          : new THREE.Vector3(-16, 28, 18);
    this.keyLight.color.lerp(targetKeyCol, atmosDamp);
    this.keyLight.intensity += (targetKeyInt - this.keyLight.intensity) * atmosDamp;
    this.keyLight.position.lerp(targetKeyPos, atmosDamp);

    const targetEnvInt =
      !this.hdMode
        ? 0.25
        : resolvedAtmos === 'day'
          ? 0.85
          : resolvedAtmos === 'sunset'
            ? 0.68
            : 0.52;
    this.scene.environmentIntensity +=
      (targetEnvInt - this.scene.environmentIntensity) * atmosDamp;

    const targetBloom = resolvedAtmos === 'day' ? 0.12 : resolvedAtmos === 'sunset' ? 0.21 : 0.24;
    this.bloomPass.strength += (targetBloom - this.bloomPass.strength) * atmosDamp;

    const targetSkylineEmissive =
      resolvedAtmos === 'day' ? 0.16 : resolvedAtmos === 'sunset' ? 0.68 : 0.95;
    for (const mat of this.skylineMaterials) {
      mat.emissiveIntensity += (targetSkylineEmissive - mat.emissiveIntensity) * atmosDamp;
    }
    const targetGround =
      resolvedAtmos === 'day'
        ? new THREE.Color('#1e293b')
        : resolvedAtmos === 'sunset'
          ? new THREE.Color('#181929')
          : new THREE.Color('#09101d');
    this.groundMaterial.color.lerp(targetGround, atmosDamp);

    // Helicopter Event Hover Patrol when any AI agent is deploying
    let anyDeploying = false;
    for (const rig of this.rigs.values()) {
      if (rig.activity === 'deploying') {
        anyDeploying = true;
        break;
      }
    }
    const targetLift = anyDeploying ? 1.45 : 0;
    this.heliHoverLift += (targetLift - this.heliHoverLift) * dampFactor(1.8, dt);
    const heliSpeedScale = 1 + this.heliHoverLift * 5.5;
    this.heliMainRotor.rotation.y += dt * (1.6 * heliSpeedScale);
    this.heliTailRotor.rotation.x += dt * (5.2 * heliSpeedScale);
    this.heliGroup.position.y =
      4.1 +
      this.heliHoverLift +
      (this.heliHoverLift > 0.1 ? Math.sin(now * 0.0022) * 0.16 : 0);
    this.heliGroup.rotation.y =
      0.48 + (this.heliHoverLift > 0.1 ? Math.sin(now * 0.0009) * 0.18 : 0);

    this.holoGlobe.rotation.y += dt * 0.75;
    this.windsock.rotation.y = Math.sin(now * 0.0018) * 0.28 + 0.35;
    for (const ring of this.hologramRings) {
      ring.scale.setScalar(1 + Math.sin(now * 0.003) * 0.06);
    }

    // Smooth character interpolation, Rooftop Sky Garden breaks & limb animation
    for (const rig of this.rigs.values()) {
      if (
        rig.id === this.selectedAgentId ||
        rig.activity === 'working' ||
        rig.activity === 'reviewing'
      ) {
        this.renderAgentScreenTexture(rig, now);
      }

      let rb = this.rooftopBreakStates.get(rig.id);
      if (!rb) {
        const spotIdx = Math.abs(rig.id.charCodeAt(0) + rig.id.length) % ROOFTOP_BREAK_SPOTS.length;
        rb = { phase: 'ground', spotIndex: spotIdx, walkPhase: 0 };
        this.rooftopBreakStates.set(rig.id, rb);
      }

      const eligibleForRoof = ROOFTOP_BREAK_ELIGIBLE.has(rig.id);
      if (rig.activity === 'break' && eligibleForRoof && rb.phase === 'ground') {
        rb.phase = 'to_lift';
      } else if (
        rig.activity !== 'break' &&
        (rb.phase === 'to_terrace' || rb.phase === 'at_terrace' || rb.phase === 'riding_up')
      ) {
        rb.phase = 'to_lift_down';
      } else if (rig.activity !== 'break' && rb.phase === 'to_lift') {
        rb.phase = 'ground';
      }

      let visualWalkOverride = false;
      if (rb.phase !== 'ground') {
        const curPos = rig.root.position;
        const moveToward = (tx: number, ty: number, tz: number, speed: number): boolean => {
          const dx = tx - curPos.x;
          const dz = tz - curPos.z;
          const distXZ = Math.hypot(dx, dz);
          const dy = ty - curPos.y;
          if (distXZ > 0.05) {
            rig.targetRotY = Math.atan2(dx, dz);
            const step = Math.min(distXZ, speed * dt);
            curPos.x += (dx / distXZ) * step;
            curPos.z += (dz / distXZ) * step;
            rb!.walkPhase += dt * 9;
            visualWalkOverride = true;
          }
          if (Math.abs(dy) > 0.02) {
            const stepY = Math.min(Math.abs(dy), 1.9 * dt) * Math.sign(dy);
            curPos.y += stepY;
          }
          return distXZ <= 0.1 && Math.abs(dy) <= 0.05;
        };

        if (rb.phase === 'to_lift') {
          if (moveToward(ELEVATOR_BOUNDS.cx, 0, ELEVATOR_BOUNDS.cz, 2.7)) {
            rb.phase = 'riding_up';
          }
        } else if (rb.phase === 'riding_up') {
          rig.targetRotY = 0;
          if (moveToward(ELEVATOR_BOUNDS.cx, ROOFTOP_FLOOR_Y, ELEVATOR_BOUNDS.cz, 1.5)) {
            rb.phase = 'to_terrace';
          }
        } else if (rb.phase === 'to_terrace') {
          const spot = ROOFTOP_BREAK_SPOTS[rb.spotIndex];
          const waypointX = curPos.x < 7.6 ? 7.8 : spot.x;
          const waypointZ = curPos.z < 2.2 ? 2.4 : spot.z;
          if (
            curPos.x < 7.6 || curPos.z < 2.2
              ? moveToward(waypointX, ROOFTOP_FLOOR_Y, waypointZ, 2.4)
              : moveToward(spot.x, ROOFTOP_FLOOR_Y, spot.z, 2.4)
          ) {
            rb.phase = 'at_terrace';
          }
        } else if (rb.phase === 'at_terrace') {
          const spot = ROOFTOP_BREAK_SPOTS[rb.spotIndex];
          rig.targetRotY = spot.rotY;
          curPos.y = ROOFTOP_FLOOR_Y;
        } else if (rb.phase === 'to_lift_down') {
          if (
            curPos.x > 6.8 || curPos.z > 2.2
              ? moveToward(5.65, ROOFTOP_FLOOR_Y, 1.8, 2.6)
              : moveToward(ELEVATOR_BOUNDS.cx, ROOFTOP_FLOOR_Y, ELEVATOR_BOUNDS.cz, 2.6)
          ) {
            rb.phase = 'riding_down';
          }
        } else if (rb.phase === 'riding_down') {
          rig.targetRotY = 0;
          if (moveToward(ELEVATOR_BOUNDS.cx, 0, ELEVATOR_BOUNDS.cz, 1.5)) {
            rb.phase = 'ground';
          }
        }
      } else {
        const distDesk = Math.hypot(
          rig.targetPos.x - rig.deskPos.x,
          rig.targetPos.z - rig.deskPos.z
        );
        let desiredX = rig.targetPos.x;
        let desiredZ = rig.targetPos.z;
        if (rig.activity === 'idle' && distDesk < 0.35) {
          const rightX = Math.cos(rig.deskFacing);
          const rightZ = -Math.sin(rig.deskFacing);
          desiredX -= rightX * 0.48;
          desiredZ -= rightZ * 0.48;
        }
        rig.root.position.lerp(new THREE.Vector3(desiredX, 0, desiredZ), Math.min(1, dt * 12));
      }

      const isAtBoardSeat =
        rb.phase === 'ground' &&
        BOARDROOM_SEATS.some(
          (s) => Math.hypot(rig.targetPos.x - s.x, rig.targetPos.z - s.z) < 0.45
        );
      const isSeatedPose =
        rb.phase === 'ground' &&
        (rig.activity === 'working' ||
          rig.activity === 'reviewing' ||
          (rig.activity === 'meeting' && isAtBoardSeat));

      let diff = rig.targetRotY - rig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.root.rotation.y += diff * Math.min(1, dt * 10);

      rig.coffeeCup.visible = rig.activity === 'break';

      // Natural desynchronized blinking, breathing, gaze saccades & 6D micro-expressions
      const tSec = now * 0.001 + rig.animSeed;
      const blinkCycle = tSec % 4.3;
      const blinkAmt =
        blinkCycle > 4.12 ? Math.sin(((blinkCycle - 4.12) / 0.18) * Math.PI) : 0;
      const lidScaleY = 0.22 + blinkAmt * 0.85;
      rig.leftEyelid.scale.y = lidScaleY;
      rig.rightEyelid.scale.y = lidScaleY;
      const breath = Math.sin(tSec * 2.1);
      const isTalking = rig.speechSprite.visible;

      // Expressive lip-sync jaw articulation when talking
      const lipOpen = isTalking
        ? Math.max(0, Math.sin(tSec * 16.5) * 0.55 + Math.sin(tSec * 23.0) * 0.45)
        : 0;
      rig.mouthJaw.position.y = -0.058 - lipOpen * 0.0065;
      rig.mouthJaw.rotation.x = lipOpen * 0.18;

      // Saccadic eye gaze tracking & eyebrow expression
      const gazeStep = Math.floor(tSec * 1.45);
      const gazeX =
        Math.sin(gazeStep * 2.31) * (rig.activity === 'working' ? 0.0042 : 0.003);
      const gazeY =
        Math.cos(gazeStep * 1.73) * (rig.activity === 'working' ? 0.0018 : 0.0022);
      rig.leftIris.position.x = -0.042 + gazeX;
      rig.rightIris.position.x = 0.042 + gazeX;
      rig.leftIris.position.y = 0.018 + gazeY;
      rig.rightIris.position.y = 0.018 + gazeY;

      const browOffset = isTalking
        ? 0.0028 + Math.sin(tSec * 3.8) * 0.0015
        : rig.activity === 'working' || rig.activity === 'reviewing'
          ? -0.0015
          : breath * 0.0008;
      rig.leftBrow.position.y = 0.048 + browOffset;
      rig.rightBrow.position.y = 0.048 + browOffset;

      // Celebratory hop when entering deploying + vertical jump physics
      const isDeployingNow = rig.activity === 'deploying';
      if (isDeployingNow && !rig.wasDeploying && rig.jumpOffset <= 0.04) {
        rig.jumpVelY = 4.6;
        rig.jumpSquash = 0;
      }
      rig.wasDeploying = isDeployingNow;

      if (rig.jumpOffset > 0 || rig.jumpVelY > 0) {
        rig.jumpVelY -= 15.5 * dt;
        rig.jumpOffset += rig.jumpVelY * dt;
        if (rig.jumpOffset <= 0) {
          rig.jumpOffset = 0;
          if (rig.jumpVelY < -1.8) {
            rig.jumpSquash = Math.min(1, Math.abs(rig.jumpVelY) / 6.0);
          }
          rig.jumpVelY = 0;
        }
      }
      rig.jumpSquash = Math.max(0, rig.jumpSquash - dt * 5.2);

      const isAirborne = rig.jumpOffset > 0.02;
      if (isAirborne) {
        const airFactor = Math.min(1, rig.jumpOffset / 0.32);
        const rising = rig.jumpVelY >= 0;
        rig.leftLeg.rotation.x = -0.36 * airFactor;
        rig.rightLeg.rotation.x = 0.24 * airFactor;
        rig.leftKnee.rotation.x = 0.78 * airFactor;
        rig.rightKnee.rotation.x = (rising ? 0.48 : 0.22) * airFactor;
        rig.leftAnkle.rotation.x = 0.22 * airFactor;
        rig.rightAnkle.rotation.x = -0.15 * airFactor;

        rig.leftArm.rotation.x = rising ? -0.95 : -0.45;
        rig.rightArm.rotation.x = rising ? -0.95 : -0.45;
        rig.leftElbow.rotation.x = -0.48;
        rig.rightElbow.rotation.x = -0.48;
        rig.leftWrist.rotation.x = 0.08;
        rig.rightWrist.rotation.x = 0.08;
        rig.leftWrist.rotation.z = -0.16;
        rig.rightWrist.rotation.z = 0.16;

        rig.waistPivot.rotation.y = 0;
        rig.waistPivot.rotation.z = 0;
        rig.leftClavicle.rotation.z = -0.06;
        rig.rightClavicle.rotation.z = 0.06;
        rig.leftClavicle.rotation.y = 0;
        rig.rightClavicle.rotation.y = 0;
        rig.torsoGroup.rotation.y = 0;
        rig.torsoGroup.rotation.x = rising ? -0.05 : 0.08;
        rig.neckPivot.rotation.y = 0;
        rig.headGroup.rotation.y = 0;
        rig.headGroup.rotation.x = rising ? -0.06 : 0.06;
        rig.headGroup.rotation.z = 0;
        rig.hairFlowPivot.rotation.x = rising ? 0.14 : -0.18;
        rig.hairFlowPivot.rotation.z = 0;
        rig.bodyGroup.position.y = rig.jumpOffset;
      } else if (rig.activity === 'walking' || visualWalkOverride) {
        const wp = visualWalkOverride ? rb.walkPhase : rig.walkPhase;
        const swing = Math.sin(wp) * 0.56;
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftKnee.rotation.x = Math.max(0, -Math.cos(wp) * 0.55);
        rig.rightKnee.rotation.x = Math.max(0, Math.cos(wp) * 0.55);
        rig.leftAnkle.rotation.x = Math.cos(wp) * 0.24;
        rig.rightAnkle.rotation.x = -Math.cos(wp) * 0.24;

        rig.leftArm.rotation.x = -swing * 0.65;
        rig.rightArm.rotation.x = swing * 0.65;
        rig.leftElbow.rotation.x = -0.28 + Math.sin(wp) * 0.08;
        rig.rightElbow.rotation.x = -0.28 - Math.sin(wp) * 0.08;
        rig.leftWrist.rotation.x = Math.sin(wp) * 0.1;
        rig.rightWrist.rotation.x = -Math.sin(wp) * 0.1;
        rig.leftWrist.rotation.z = 0.06;
        rig.rightWrist.rotation.z = -0.06;

        rig.waistPivot.rotation.y = Math.sin(wp) * 0.07;
        rig.waistPivot.rotation.z = Math.cos(wp) * 0.035;
        rig.leftClavicle.rotation.y = -Math.sin(wp) * 0.06;
        rig.rightClavicle.rotation.y = -Math.sin(wp) * 0.06;
        rig.leftClavicle.rotation.z = 0;
        rig.rightClavicle.rotation.z = 0;

        rig.torsoGroup.rotation.y = Math.sin(wp) * 0.06;
        rig.torsoGroup.rotation.x = 0.05;
        rig.neckPivot.rotation.y = -rig.torsoGroup.rotation.y * 0.45;
        rig.headGroup.rotation.y = -rig.waistPivot.rotation.y * 0.45;
        rig.headGroup.rotation.x = Math.abs(Math.cos(wp)) * 0.03;
        rig.headGroup.rotation.z = -rig.waistPivot.rotation.z * 0.5;
        rig.hairFlowPivot.rotation.x = 0.08 + Math.abs(Math.cos(wp)) * 0.09;
        rig.hairFlowPivot.rotation.z = Math.sin(wp) * 0.06;
        rig.bodyGroup.position.y = Math.abs(Math.cos(wp)) * 0.045;
      } else if (isSeatedPose) {
        rig.leftLeg.rotation.x = -1.32;
        rig.rightLeg.rotation.x = -1.32;
        rig.leftKnee.rotation.x = 1.32;
        rig.rightKnee.rotation.x = 1.32;
        rig.leftAnkle.rotation.x = 0.04;
        rig.rightAnkle.rotation.x = 0.04;
        rig.waistPivot.rotation.z = 0;

        if (rig.activity === 'meeting') {
          rig.leftArm.rotation.x = -0.28;
          rig.rightArm.rotation.x = isTalking ? -0.52 : -0.42;
          rig.leftElbow.rotation.x = -0.55;
          rig.rightElbow.rotation.x =
            -0.65 + Math.sin(tSec * (isTalking ? 5.8 : 3.2)) * (isTalking ? 0.24 : 0.12);
          rig.leftWrist.rotation.x = 0.08;
          rig.rightWrist.rotation.x = isTalking ? Math.sin(tSec * 6.4) * 0.22 : 0.05;
          rig.leftWrist.rotation.z = 0;
          rig.rightWrist.rotation.z = isTalking ? Math.cos(tSec * 4.5) * 0.14 : 0;

          rig.waistPivot.rotation.y = Math.sin(tSec * 0.8) * 0.04;
          rig.leftClavicle.rotation.z = -breath * 0.02;
          rig.rightClavicle.rotation.z = breath * 0.02 + (isTalking ? 0.03 : 0);
          rig.leftClavicle.rotation.y = 0;
          rig.rightClavicle.rotation.y = 0;

          rig.torsoGroup.rotation.x = 0.02 + breath * 0.015;
          rig.neckPivot.rotation.y = Math.sin(tSec * 0.9) * 0.08;
          rig.headGroup.rotation.y = Math.sin(tSec * 1.4) * 0.18;
          rig.headGroup.rotation.x = isTalking ? Math.sin(tSec * 4.2) * 0.06 : 0;
          rig.headGroup.rotation.z = Math.sin(tSec * 1.1) * 0.03;
        } else {
          // Natural asynchronous typing cadence + wrist keystrokes + dual-monitor glance
          const typeBurst = Math.max(0.25, 0.7 + 0.3 * Math.sin(tSec * 1.1));
          rig.leftArm.rotation.x = -0.38;
          rig.rightArm.rotation.x = -0.38;
          rig.leftElbow.rotation.x = -0.94 + Math.sin(tSec * 14.5) * 0.055 * typeBurst;
          rig.rightElbow.rotation.x = -0.94 + Math.cos(tSec * 15.3) * 0.055 * typeBurst;
          rig.leftWrist.rotation.x = Math.sin(tSec * 18.2) * 0.14 * typeBurst;
          rig.rightWrist.rotation.x = Math.cos(tSec * 17.4) * 0.14 * typeBurst;
          rig.leftWrist.rotation.z = Math.sin(tSec * 3.1) * 0.05;
          rig.rightWrist.rotation.z = Math.cos(tSec * 2.6) * 0.08;

          rig.waistPivot.rotation.y = Math.sin(tSec * 0.55) * 0.03;
          rig.leftClavicle.rotation.z = -0.025 - breath * 0.018;
          rig.rightClavicle.rotation.z = 0.025 + breath * 0.018;
          rig.leftClavicle.rotation.y = 0.04;
          rig.rightClavicle.rotation.y = -0.04;

          rig.torsoGroup.rotation.x = 0.055 + breath * 0.012;
          rig.neckPivot.rotation.y = Math.sin(tSec * 0.7) * 0.07;
          rig.headGroup.rotation.y =
            Math.sin(tSec * 0.9) * 0.14 + Math.sin(tSec * 2.3) * 0.04;
          rig.headGroup.rotation.x = 0.08 + Math.sin(tSec * 1.3) * 0.03;
          rig.headGroup.rotation.z = Math.sin(tSec * 0.8) * 0.025;
        }
        rig.hairFlowPivot.rotation.x = breath * 0.015;
        rig.hairFlowPivot.rotation.z = 0;
        rig.torsoGroup.rotation.y = 0;
        rig.bodyGroup.position.y = -0.255;
      } else if (rig.activity === 'break') {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftKnee.rotation.x = 0;
        rig.rightKnee.rotation.x = 0;
        rig.leftAnkle.rotation.x = 0;
        rig.rightAnkle.rotation.x = 0;
        rig.leftArm.rotation.x = 0.05;
        rig.leftElbow.rotation.x = -0.15;
        rig.leftWrist.rotation.x = 0.06;
        rig.leftWrist.rotation.z = 0;

        // Subtle coffee cup sip gesture
        const sipWave = Math.max(0, Math.sin(tSec * 0.9));
        rig.rightArm.rotation.x = -0.45 - sipWave * 0.18;
        rig.rightElbow.rotation.x = -0.85 - sipWave * 0.25 + Math.sin(tSec * 2.4) * 0.06;
        rig.rightWrist.rotation.x = sipWave * 0.24;
        rig.rightWrist.rotation.z = 0;

        rig.waistPivot.rotation.y = Math.sin(tSec * 0.9) * 0.04;
        rig.waistPivot.rotation.z = Math.sin(tSec * 0.6) * 0.018;
        rig.leftClavicle.rotation.z = -breath * 0.02;
        rig.rightClavicle.rotation.z = breath * 0.02;
        rig.leftClavicle.rotation.y = 0;
        rig.rightClavicle.rotation.y = 0;

        rig.torsoGroup.rotation.y = Math.sin(tSec * 1.2) * 0.05;
        rig.torsoGroup.rotation.x = breath * 0.012;
        rig.neckPivot.rotation.y = Math.sin(tSec * 1.1) * 0.06;
        rig.headGroup.rotation.y = Math.sin(tSec * 1.6) * 0.12;
        rig.headGroup.rotation.x = Math.sin(tSec * 2.4) * 0.04 - sipWave * 0.06;
        rig.headGroup.rotation.z = Math.sin(tSec * 0.7) * 0.025;
        rig.hairFlowPivot.rotation.x = breath * 0.02;
        rig.hairFlowPivot.rotation.z = 0;
        rig.bodyGroup.position.y = breath * 0.01;
      } else {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.leftKnee.rotation.x = 0;
        rig.rightKnee.rotation.x = 0;
        rig.leftAnkle.rotation.x = 0;
        rig.rightAnkle.rotation.x = 0;

        rig.leftArm.rotation.x = Math.sin(tSec * 1.6) * 0.04;
        rig.rightArm.rotation.x = isTalking
          ? -0.35 + Math.sin(tSec * 4.5) * 0.12
          : -Math.sin(tSec * 1.6) * 0.04;
        rig.leftElbow.rotation.x = -0.14;
        rig.rightElbow.rotation.x =
          rig.activity === 'deploying'
            ? -0.45 + Math.sin(tSec * 5.2) * 0.1
            : isTalking
              ? -0.62 + Math.sin(tSec * 5.8) * 0.18
              : -0.14;
        rig.leftWrist.rotation.x = Math.sin(tSec * 1.3) * 0.05;
        rig.rightWrist.rotation.x = isTalking ? Math.sin(tSec * 7.2) * 0.22 : -Math.sin(tSec * 1.3) * 0.05;
        rig.leftWrist.rotation.z = 0;
        rig.rightWrist.rotation.z = isTalking ? Math.cos(tSec * 5.0) * 0.15 : 0;

        rig.waistPivot.rotation.y = Math.sin(tSec * 0.8) * 0.035;
        rig.waistPivot.rotation.z = Math.sin(tSec * 0.5) * 0.015;
        rig.leftClavicle.rotation.z = -breath * 0.022;
        rig.rightClavicle.rotation.z = breath * 0.022;
        rig.leftClavicle.rotation.y = 0;
        rig.rightClavicle.rotation.y = 0;

        rig.torsoGroup.rotation.y = Math.sin(tSec * 1.1) * 0.04;
        rig.torsoGroup.rotation.x = breath * 0.012;
        rig.neckPivot.rotation.y = Math.sin(tSec * 0.9) * 0.05;
        rig.headGroup.rotation.y = Math.sin(tSec * 1.3) * 0.14;
        rig.headGroup.rotation.x = isTalking ? Math.sin(tSec * 4.0) * 0.05 : 0;
        rig.headGroup.rotation.z = Math.sin(tSec * 0.75) * 0.025;
        rig.hairFlowPivot.rotation.x = breath * 0.015;
        rig.hairFlowPivot.rotation.z = 0;
        rig.bodyGroup.position.y = breath * 0.01 - rig.jumpSquash * 0.09;
      }
      if (!isAirborne && rig.jumpSquash > 0.01) {
        rig.leftKnee.rotation.x += rig.jumpSquash * 0.38;
        rig.rightKnee.rotation.x += rig.jumpSquash * 0.38;
      }
      rig.labelSprite.position.y = 2.02 + rig.jumpOffset;
      rig.speechSprite.position.y = 2.47 + rig.jumpOffset;
      rig.statusRing.scale.setScalar(Math.max(0.65, 1 - rig.jumpOffset * 0.25));
    }

    // Ghost Observer Roam Mode update (3rd-Person Chase / 1st-Person POV / Free Orbit)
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
      const gx = gr.root.position.x;
      const gy = this.ghostGroundY;
      const gz = gr.root.position.z;

      // Elevator proximity & floor-selection vertical ride logic
      const inElevatorCabXZ =
        Math.abs(gx - ELEVATOR_BOUNDS.cx) < 0.56 &&
        Math.abs(gz - ELEVATOR_BOUNDS.cz) < 0.6;
      const nearElevator =
        Math.hypot(gx - ELEVATOR_BOUNDS.cx, gz - (ELEVATOR_BOUNDS.cz + 0.7)) < 2.2 &&
        Math.abs(this.elevatorY - gy) < 0.6;

      if (!inElevatorCabXZ) {
        this.justExitedElevator = false;
        this.elevatorDwellMs = 0;
      }

      // Animate Elevator Doors & Cab Position
      const targetDoorOpen = this.ghostRidingElevator
        ? 0
        : nearElevator || inElevatorCabXZ
          ? 1
          : 0.35;
      this.elevatorDoorOpen +=
        (targetDoorOpen - this.elevatorDoorOpen) * dampFactor(8, dt);
      const doorSlide = this.elevatorDoorOpen * 0.32;
      this.cabDoorLeft.position.x = -ELEVATOR_BOUNDS.halfW * 0.44 - doorSlide;
      this.cabDoorRight.position.x = ELEVATOR_BOUNDS.halfW * 0.44 + doorSlide;

      const ledMat = this.cabFloorLed.material as THREE.MeshBasicMaterial;
      if (this.ghostRidingElevator) {
        ledMat.color.setHex(0xf59e0b);
        if (this.elevatorDoorOpen < 0.12) {
          const prevElevY = this.elevatorY;
          const dir = Math.sign(this.elevatorTargetY - this.elevatorY);
          const distRem = Math.abs(this.elevatorTargetY - this.elevatorY);
          const stepY = Math.min(distRem, Math.max(0.45, Math.min(2.4, distRem * 2.5)) * dt);
          this.elevatorY += dir * stepY;

          const dy = this.elevatorY - prevElevY;
          this.ghostGroundY = this.elevatorY;
          this.ghostJumpOffset = 0;
          this.ghostVelY = 0;
          gr.root.position.y = this.elevatorY;
          if (this.ghostCameraMode !== 'first_person' && !this.camGlide) {
            this.primaryCamera.position.y += dy;
            this.controls.target.y += dy;
          }

          this.syncGhostFloorNotifications(this.elevatorY, true);

          if (Math.abs(this.elevatorTargetY - this.elevatorY) < 0.015) {
            const snapDy = this.elevatorTargetY - this.elevatorY;
            this.elevatorY = this.elevatorTargetY;
            this.ghostGroundY = this.elevatorY;
            gr.root.position.y = this.elevatorY;
            if (this.ghostCameraMode !== 'first_person' && !this.camGlide) {
              this.primaryCamera.position.y += snapDy;
              this.controls.target.y += snapDy;
            }
            this.ghostRidingElevator = false;
            this.justExitedElevator = true;
            this.elevatorDwellMs = 0;
            this.spatialAudio.playElevatorChime();

            const zone = this.detectGhostZone(gx, gz, this.elevatorY);
            if (zone !== this.lastGhostZone) {
              this.lastGhostZone = zone;
              this.onGhostZoneChangeCallback?.(zone);
            }
            this.syncGhostFloorNotifications(this.elevatorY, false, true);
          }
        }
      } else {
        ledMat.color.setHex(0x22c55e);
        // Summon elevator smoothly if Ghost approaches elevator from a different floor
        if (nearElevator && Math.abs(this.elevatorY - gy) > 0.5) {
          const callTarget = FLOOR_ELEVATIONS[this.getNearestFloorNumber(gy) - 1];
          this.elevatorY += (callTarget - this.elevatorY) * dampFactor(3.5, dt);
        }
      }
      this.cabGroup.position.y = this.elevatorY + 0.02;

      const isInputMoving = !this.ghostRidingElevator && (fwd !== 0 || strafe !== 0);
      if (isInputMoving) {
        this.camGlide = null;
      }

      // Smooth velocity inertia so start/stop walking never jerks the camera
      let targetVx = 0;
      let targetVz = 0;
      if (isInputMoving) {
        const camDir = new THREE.Vector3();
        if (this.ghostCameraMode === 'first_person') {
          camDir.set(Math.sin(this.fpYaw), 0, Math.cos(this.fpYaw));
        } else {
          camDir.subVectors(this.controls.target, this.primaryCamera.position);
          camDir.y = 0;
          if (camDir.lengthSq() < 0.0001) camDir.set(0, 0, -1);
          camDir.normalize();
        }

        const camRight = new THREE.Vector3(-camDir.z, 0, camDir.x);
        const moveVec = new THREE.Vector3()
          .addScaledVector(camDir, fwd)
          .addScaledVector(camRight, strafe)
          .normalize();

        const speed = sprinting ? 5.6 : 3.2;
        targetVx = moveVec.x * speed;
        targetVz = moveVec.z * speed;

        gr.targetRotY =
          this.ghostCameraMode === 'first_person'
            ? this.targetFpYaw
            : Math.atan2(moveVec.x, moveVec.z);
      } else if (this.ghostCameraMode === 'first_person') {
        gr.targetRotY = this.targetFpYaw;
      }

      const velDamp = dampFactor(9.5, dt);
      this.ghostVelX += (targetVx - this.ghostVelX) * velDamp;
      this.ghostVelZ += (targetVz - this.ghostVelZ) * velDamp;
      const actualSpeed = Math.hypot(this.ghostVelX, this.ghostVelZ);
      const isActuallyMoving = !this.ghostRidingElevator && actualSpeed > 0.08;

      const prevRootY = gr.root.position.y;
      let nextX = gr.root.position.x;
      let nextZ = gr.root.position.z;

      if (isActuallyMoving) {
        const prevX = gr.root.position.x;
        const prevGroundY = this.ghostGroundY;
        const prevZ = gr.root.position.z;
        const candX = Math.max(
          OFFICE_BOUNDS.minX + 0.7,
          Math.min(OFFICE_BOUNDS.maxX - 0.7, prevX + this.ghostVelX * dt)
        );
        const maxZAllow =
          prevGroundY < 1.0 && Math.abs(candX) < 1.75
            ? OFFICE_BOUNDS.maxZ + 1.25
            : OFFICE_BOUNDS.maxZ - 0.7;
        const candZ = Math.max(
          OFFICE_BOUNDS.minZ + 0.7,
          Math.min(maxZAllow, prevZ + this.ghostVelZ * dt)
        );

        const canWalkPoint = (tx: number, tz: number): { ok: boolean; y: number } => {
          if (prevGroundY >= 2.9) {
            // Prevent falling into Boardroom Skylight Atrium on Rooftop
            if (tx >= -3.95 && tx <= 6.55 && tz >= -12.65 && tz <= -2.35) {
              return { ok: false, y: prevGroundY };
            }
          }
          const stair = resolveStaircaseElevation(tx, tz, prevGroundY);
          return { ok: stair.allowed, y: stair.y };
        };

        let targetGroundY = prevGroundY;
        const fullCheck = canWalkPoint(candX, candZ);
        if (fullCheck.ok) {
          nextX = candX;
          nextZ = candZ;
          targetGroundY = fullCheck.y;
        } else {
          const slideX = canWalkPoint(candX, prevZ);
          if (slideX.ok) {
            nextX = candX;
            targetGroundY = slideX.y;
          } else {
            const slideZ = canWalkPoint(prevX, candZ);
            if (slideZ.ok) {
              nextZ = candZ;
              targetGroundY = slideZ.y;
            }
          }
        }

        this.ghostGroundY =
          prevGroundY + (targetGroundY - prevGroundY) * dampFactor(18, dt);
        const dx = nextX - prevX;
        const dz = nextZ - prevZ;

        if (this.ghostCameraMode !== 'first_person' && !this.camGlide) {
          this.primaryCamera.position.x += dx;
          this.primaryCamera.position.z += dz;
          this.controls.target.x += dx;
          this.controls.target.z += dz;
        }

        const zone = this.detectGhostZone(nextX, nextZ, this.ghostGroundY);
        if (zone !== this.lastGhostZone) {
          this.lastGhostZone = zone;
          this.onGhostZoneChangeCallback?.(zone);
        }
        this.syncGhostFloorNotifications(this.ghostGroundY, false);
      }

      // Vertical jump & continuous hop ("loncat-loncat") physics
      const jumpHeld =
        this.pressedKeys.has('Space') || this.ghostVirtualInput.jump;
      if (!this.ghostRidingElevator) {
        if (this.ghostJumpOffset > 0 || this.ghostVelY > 0) {
          this.ghostVelY -= 16.0 * dt;
          this.ghostJumpOffset += this.ghostVelY * dt;
          if (this.ghostJumpOffset <= 0) {
            this.ghostJumpOffset = 0;
            if (this.ghostVelY < -1.8) {
              this.ghostJumpSquash = Math.min(1, Math.abs(this.ghostVelY) / 6.5);
              this.spatialAudio.playLandSound();
            }
            this.ghostVelY = 0;
            this.ghostJumpsUsed = 0;
            if (jumpHeld) {
              this.launchGhostJump(5.2, 1, false);
            }
          }
        } else if (jumpHeld) {
          this.launchGhostJump(5.4, 1, false);
        }
      }
      this.ghostJumpSquash = Math.max(0, this.ghostJumpSquash - dt * 5.4);

      const nextRootY = this.ghostGroundY + this.ghostJumpOffset;
      const rootDy = nextRootY - prevRootY;
      gr.root.position.set(nextX, nextRootY, nextZ);

      if (
        Math.abs(rootDy) > 0.0001 &&
        this.ghostCameraMode !== 'first_person' &&
        !this.camGlide
      ) {
        this.primaryCamera.position.y += rootDy;
        this.controls.target.y += rootDy;
      }

      // Limb animation: Airborne Jump > Walking > Idle + Landing Squash
      if (this.ghostJumpOffset > 0.02) {
        const airFactor = Math.min(1, this.ghostJumpOffset / 0.35);
        const rising = this.ghostVelY >= 0;
        const dblBoost = this.ghostJumpsUsed >= 2 ? 0.16 : 0;
        gr.leftLeg.rotation.x = (-0.38 - dblBoost) * airFactor;
        gr.rightLeg.rotation.x = 0.24 * airFactor;
        gr.leftKnee.rotation.x = (0.78 + dblBoost) * airFactor;
        gr.rightKnee.rotation.x = (rising ? 0.45 : 0.2) * airFactor;
        gr.leftArm.rotation.x = rising ? -0.88 : -0.45;
        gr.rightArm.rotation.x = rising ? -0.88 : -0.45;
        gr.leftArm.rotation.z = -0.28;
        gr.rightArm.rotation.z = 0.28;
        gr.leftElbow.rotation.x = -0.55;
        gr.rightElbow.rotation.x = -0.55;
        gr.bodyGroup.position.y = 0.06;
      } else if (isActuallyMoving) {
        gr.walkPhase += dt * Math.max(4, actualSpeed * 2.2);

        const swing = Math.sin(gr.walkPhase) * 0.52;
        gr.leftLeg.rotation.x = swing;
        gr.rightLeg.rotation.x = -swing;
        gr.leftKnee.rotation.x =
          Math.max(0, -Math.cos(gr.walkPhase) * 0.48) + this.ghostJumpSquash * 0.36;
        gr.rightKnee.rotation.x =
          Math.max(0, Math.cos(gr.walkPhase) * 0.48) + this.ghostJumpSquash * 0.36;
        gr.leftArm.rotation.x = -swing * 0.6;
        gr.rightArm.rotation.x = swing * 0.6;
        gr.leftArm.rotation.z *= 0.84;
        gr.rightArm.rotation.z *= 0.84;
        gr.leftElbow.rotation.x = -0.3;
        gr.rightElbow.rotation.x = -0.3;
        gr.bodyGroup.position.y =
          0.06 + Math.abs(Math.cos(gr.walkPhase)) * 0.035 - this.ghostJumpSquash * 0.1;
      } else {
        gr.leftLeg.rotation.x *= 0.86;
        gr.rightLeg.rotation.x *= 0.86;
        gr.leftKnee.rotation.x =
          gr.leftKnee.rotation.x * 0.86 + this.ghostJumpSquash * 0.4;
        gr.rightKnee.rotation.x =
          gr.rightKnee.rotation.x * 0.86 + this.ghostJumpSquash * 0.4;
        gr.leftArm.rotation.x *= 0.86;
        gr.rightArm.rotation.x *= 0.86;
        gr.leftArm.rotation.z *= 0.84;
        gr.rightArm.rotation.z *= 0.84;
        gr.bodyGroup.position.y =
          0.07 + Math.sin(now * 0.0028) * 0.025 - this.ghostJumpSquash * 0.1;
      }

      if (this.ghostCameraMode === 'first_person') {
        // Silky damped mouse-look & rock-steady horizon (zero head-bob to prevent dizziness)
        const lookDamp = dampFactor(14, dt);
        this.fpYaw += shortestAngleDiff(this.fpYaw, this.targetFpYaw) * lookDamp;
        this.fpPitch += (this.targetFpPitch - this.fpPitch) * lookDamp;

        gr.root.rotation.y = this.fpYaw;
        const eyeY = gr.root.position.y + 1.54;
        const cosPitch = Math.cos(this.fpPitch);
        const curGx = gr.root.position.x;
        const curGz = gr.root.position.z;
        const desiredEye = new THREE.Vector3(curGx, eyeY, curGz);
        this.primaryCamera.position.lerp(desiredEye, dampFactor(18, dt));
        this.primaryCamera.lookAt(
          this.primaryCamera.position.x + Math.sin(this.fpYaw) * cosPitch * 6,
          this.primaryCamera.position.y + Math.sin(this.fpPitch) * 6,
          this.primaryCamera.position.z + Math.cos(this.fpYaw) * cosPitch * 6
        );
      } else {
        const gDiff = shortestAngleDiff(gr.root.rotation.y, gr.targetRotY);
        gr.root.rotation.y += gDiff * dampFactor(10, dt);

        if (
          this.ghostCameraMode === 'chase' &&
          !this.camGlide &&
          !this.isUserOrbiting &&
          isInputMoving &&
          (fwd > 0 || strafe !== 0)
        ) {
          // Gentle, stabilized behind-shoulder chase follow
          const targetCenter = new THREE.Vector3(
            gr.root.position.x,
            gr.root.position.y + 1.28,
            gr.root.position.z
          );
          this.controls.target.lerp(targetCenter, dampFactor(7.5, dt));

          const offsetX = this.primaryCamera.position.x - this.controls.target.x;
          const offsetZ = this.primaryCamera.position.z - this.controls.target.z;
          const horizDist = Math.max(2.0, Math.hypot(offsetX, offsetZ));
          const curAngle = Math.atan2(offsetX, offsetZ);
          const behindAngle = Math.atan2(
            -Math.sin(gr.root.rotation.y),
            -Math.cos(gr.root.rotation.y)
          );
          const chaseRate = fwd > 0 ? 2.1 : 1.35;
          const nextAngle =
            curAngle +
            shortestAngleDiff(curAngle, behindAngle) * dampFactor(chaseRate, dt);
          this.primaryCamera.position.x =
            this.controls.target.x + Math.sin(nextAngle) * horizDist;
          this.primaryCamera.position.z =
            this.controls.target.z + Math.cos(nextAngle) * horizDist;
        }
      }

      // Keep halo ring projected onto the ground below Ghost while airborne
      gr.haloRing.position.y = 0.03 - this.ghostJumpOffset;
      const haloJumpScale = Math.max(0.55, 1 - this.ghostJumpOffset * 0.32);
      gr.haloRing.scale.setScalar((1 + Math.sin(now * 0.004) * 0.06) * haloJumpScale);
      gr.orbitRing.rotation.z =
        now * (this.ghostJumpOffset > 0.02 ? (this.ghostJumpsUsed >= 2 ? 0.007 : 0.0035) : 0.0012);
    }

    // Selection ring & Employee tracking (PTZ / 3rd Chase / 1st POV)
    if (this.selectedAgentId) {
      const sel = this.rigs.get(this.selectedAgentId);
      if (sel) {
        this.selectionRing.position.set(
          sel.root.position.x,
          sel.root.position.y + 0.032,
          sel.root.position.z
        );
        this.selectionRing.scale.setScalar(
          (1 + Math.sin(now * 0.005) * 0.06) * Math.max(0.65, 1 - sel.jumpOffset * 0.25)
        );

        if (this.followMode !== 'off' && !this.quadMode && !this.ghostMode) {
          if (this.followMode === 'first_person') {
            const isSeated =
              sel.jumpOffset < 0.02 &&
              (sel.activity === 'working' ||
                sel.activity === 'reviewing' ||
                sel.activity === 'meeting');
            const targetEyeY = sel.root.position.y + sel.jumpOffset + (isSeated ? 1.24 : 1.54);
            this.empSmoothedEyeY +=
              (targetEyeY - this.empSmoothedEyeY) * dampFactor(4.5, dt);

            if (sel.activity === 'walking' && !this.isPointerLooking) {
              this.targetEmpFpYawOffset +=
                (0 - this.targetEmpFpYawOffset) * dampFactor(2.4, dt);
            }

            const lookDamp = dampFactor(12, dt);
            this.empFpYawOffset +=
              (this.targetEmpFpYawOffset - this.empFpYawOffset) * lookDamp;
            this.empFpPitch += (this.targetEmpFpPitch - this.empFpPitch) * lookDamp;

            // Smoothly follow body heading only (ignore idle head bob/sway to prevent dizziness)
            this.empSmoothedYaw +=
              shortestAngleDiff(this.empSmoothedYaw, sel.root.rotation.y) *
              dampFactor(4.0, dt);
            const gazeYaw = this.empSmoothedYaw + this.empFpYawOffset;
            const cosPitch = Math.cos(this.empFpPitch);
            const desiredEye = new THREE.Vector3(
              sel.root.position.x + Math.sin(this.empSmoothedYaw) * 0.08,
              this.empSmoothedEyeY,
              sel.root.position.z + Math.cos(this.empSmoothedYaw) * 0.08
            );

            this.primaryCamera.position.lerp(desiredEye, dampFactor(10, dt));
            this.primaryCamera.lookAt(
              this.primaryCamera.position.x + Math.sin(gazeYaw) * cosPitch * 6,
              this.primaryCamera.position.y + Math.sin(this.empFpPitch) * 6,
              this.primaryCamera.position.z + Math.cos(gazeYaw) * cosPitch * 6
            );
          } else if (this.followMode === 'chase' && !this.camGlide) {
            const desiredTarget = new THREE.Vector3(
              sel.root.position.x,
              sel.root.position.y + sel.jumpOffset + 1.2,
              sel.root.position.z
            );
            this.controls.target.lerp(desiredTarget, dampFactor(6.5, dt));

            if (!this.isUserOrbiting) {
              const offsetX = this.primaryCamera.position.x - this.controls.target.x;
              const offsetZ = this.primaryCamera.position.z - this.controls.target.z;
              const horizDist = Math.max(
                2.2,
                Math.min(5.5, Math.hypot(offsetX, offsetZ))
              );
              const curAngle = Math.atan2(offsetX, offsetZ);
              const behindAngle = Math.atan2(
                -Math.sin(sel.root.rotation.y),
                -Math.cos(sel.root.rotation.y)
              );
              const nextAngle =
                curAngle +
                shortestAngleDiff(curAngle, behindAngle) * dampFactor(2.4, dt);
              this.primaryCamera.position.x =
                this.controls.target.x + Math.sin(nextAngle) * horizDist;
              this.primaryCamera.position.z =
                this.controls.target.z + Math.cos(nextAngle) * horizDist;
              this.primaryCamera.position.y +=
                (sel.root.position.y + sel.jumpOffset + 2.25 - this.primaryCamera.position.y) *
                dampFactor(3.5, dt);
            }
          } else if (this.followMode === 'ptz') {
            const desiredTarget = new THREE.Vector3(
              sel.root.position.x,
              sel.root.position.y + sel.jumpOffset + 1.1,
              sel.root.position.z
            );
            this.controls.target.lerp(desiredTarget, dampFactor(4.5, dt));
          }
        }
      }
    }

    // Smooth camera glide transitions between CCTV presets / modes
    if (this.camGlide && !this.quadMode && this.controls.enabled) {
      const glideAlpha = dampFactor(7.2, dt);
      this.primaryCamera.position.lerp(this.camGlide.pos, glideAlpha);
      this.controls.target.lerp(this.camGlide.target, glideAlpha);
      if (Math.abs(this.primaryCamera.fov - this.camGlide.fov) > 0.05) {
        this.primaryCamera.fov +=
          (this.camGlide.fov - this.primaryCamera.fov) * glideAlpha;
        this.primaryCamera.updateProjectionMatrix();
      }
      if (
        this.primaryCamera.position.distanceTo(this.camGlide.pos) < 0.04 &&
        this.controls.target.distanceTo(this.camGlide.target) < 0.04
      ) {
        this.primaryCamera.position.copy(this.camGlide.pos);
        this.controls.target.copy(this.camGlide.target);
        this.primaryCamera.fov = this.camGlide.fov;
        this.primaryCamera.updateProjectionMatrix();
        this.camGlide = null;
      }
    }

    // Proximity auto-open/close for all Doors & Security Turnstile Gates (1F & Rooftop)
    const doorDamp = dampFactor(9, dt);
    const gxDoor = this.ghostRig.root.position.x;
    const gyDoor = this.ghostRig.root.position.y;
    const gzDoor = this.ghostRig.root.position.z;
    for (const entry of this.doorGateItems) {
      const { item } = entry;
      let shouldOpen = false;
      if (
        this.ghostMode &&
        Math.abs(gyDoor - item.y) < 1.2 &&
        Math.hypot(gxDoor - item.x, gzDoor - item.z) < item.triggerRadius
      ) {
        shouldOpen = true;
      } else {
        for (const rig of this.rigs.values()) {
          if (
            Math.abs(rig.root.position.y - item.y) < 1.2 &&
            Math.hypot(rig.root.position.x - item.x, rig.root.position.z - item.z) <
              item.triggerRadius
          ) {
            shouldOpen = true;
            break;
          }
        }
      }
      if (shouldOpen && !entry.wasOpen) {
        const camDist = Math.hypot(
          this.primaryCamera.position.x - item.x,
          this.primaryCamera.position.y - item.y,
          this.primaryCamera.position.z - item.z
        );
        this.spatialAudio.playDoorWhoosh(camDist);
      }
      entry.wasOpen = shouldOpen;
      entry.openAmount += ((shouldOpen ? 1 : 0) - entry.openAmount) * doorDamp;
      item.update(entry.openAmount, shouldOpen);
    }

    this.spatialAudio.updateListener(this.primaryCamera.position);

    if (this.frameRateCap > 0) {
      if (now - this.lastRenderMs < 1000 / this.frameRateCap) return;
      this.lastRenderMs = now;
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
      if (this.controls.enabled) {
        this.controls.update();
      }
      this.renderer.setViewport(0, 0, w, h);
      if (this.hdMode) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.primaryCamera);
      }
    }
  };

  public getActiveCameraId(): string {
    return this.activeCameraId;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.controls.removeEventListener('start', this.handleOrbitStart);
    this.controls.removeEventListener('end', this.handleOrbitEnd);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    for (const tex of this.envTextures) {
      tex.dispose();
    }
    for (const rig of this.rigs.values()) {
      rig.screenTexture.dispose();
      rig.labelSprite.material.map?.dispose();
      rig.speechSprite.material.map?.dispose();
    }
    this.spatialAudio.dispose();
    this.envRenderTarget.dispose();
    this.composer.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    // Release the GL context explicitly so repeated 2D↔3D switches do not
    // exhaust the browser's WebGL context limit (black screen on recreate).
    this.renderer.forceContextLoss();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
