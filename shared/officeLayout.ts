import type { CctvCameraPreset, Vec2, ZoneId } from './types.js';

export const OFFICE_BOUNDS = {
  minX: -20,
  maxX: 20,
  minZ: -14,
  maxZ: 14,
  cellSize: 0.5,
} as const;

export interface WallRect {
  id: string;
  x: number; // center x
  z: number; // center z
  width: number;
  depth: number;
  height: number;
  glass?: boolean;
}

export interface ZoneRect {
  id: ZoneId;
  label: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  floorColor: string;
}

export const OFFICE_ZONES: ZoneRect[] = [
  {
    id: 'executive_suite',
    label: 'EXECUTIVE SUITE',
    x1: -19.5,
    z1: -13.5,
    x2: -4,
    z2: -2.2,
    floorColor: '#1e293b',
  },
  {
    id: 'boardroom',
    label: 'GLASS BOARDROOM',
    x1: -3.8,
    z1: -13.5,
    x2: 6.5,
    z2: -2.2,
    floorColor: '#172554',
  },
  {
    id: 'server_room',
    label: 'DATA & DEVOPS CORE',
    x1: 6.7,
    z1: -13.5,
    x2: 19.5,
    z2: -2.2,
    floorColor: '#0f172a',
  },
  {
    id: 'engineering_bullpen',
    label: 'ENGINEERING BULLPEN',
    x1: -19.5,
    z1: 1.5,
    x2: 2.5,
    z2: 13.5,
    floorColor: '#1e2433',
  },
  {
    id: 'business_hub',
    label: 'BUSINESS & MARKETING HUB',
    x1: 2.8,
    z1: 1.5,
    x2: 13.5,
    z2: 13.5,
    floorColor: '#1f2937',
  },
  {
    id: 'lounge',
    label: 'COFFEE LOUNGE & COLLAB',
    x1: 13.8,
    z1: 1.5,
    x2: 19.5,
    z2: 13.5,
    floorColor: '#27272a',
  },
];

// Interior partitions with generous doorways for smooth A* pathfinding
export const OFFICE_WALLS: WallRect[] = [
  // Outer perimeter walls (with 4.8m Main Lobby Entrance opening at x=0, z=14)
  { id: 'outer-n', x: 0, z: -14, width: 40, depth: 0.4, height: 3.6 },
  { id: 'outer-s-w', x: -11.2, z: 14, width: 17.6, depth: 0.4, height: 3.6 },
  { id: 'outer-s-e', x: 11.2, z: 14, width: 17.6, depth: 0.4, height: 3.6 },
  { id: 'outer-w', x: -20, z: 0, width: 0.4, depth: 28, height: 3.6 },
  { id: 'outer-e', x: 20, z: 0, width: 0.4, depth: 28, height: 3.6 },

  // Executive suite south glass partition (doorway around x = -11.5)
  { id: 'exec-s-1', x: -16.5, z: -2.2, width: 6.6, depth: 0.2, height: 2.9, glass: true },
  { id: 'exec-s-2', x: -6.8, z: -2.2, width: 5.6, depth: 0.2, height: 2.9, glass: true },

  // Executive <-> Boardroom divider (doorway at z = -7.5)
  { id: 'exec-board-1', x: -3.9, z: -11.2, width: 0.2, depth: 4.6, height: 2.9, glass: true },
  { id: 'exec-board-2', x: -3.9, z: -4.2, width: 0.2, depth: 4.0, height: 2.9, glass: true },

  // Boardroom south glass wall (doorway around x = 1.5)
  { id: 'board-s-1', x: -1.8, z: -2.2, width: 4.0, depth: 0.2, height: 2.9, glass: true },
  { id: 'board-s-2', x: 4.8, z: -2.2, width: 3.6, depth: 0.2, height: 2.9, glass: true },

  // Boardroom <-> Server room divider (solid wall)
  { id: 'board-srv', x: 6.6, z: -8.0, width: 0.25, depth: 11.6, height: 3.2 },

  // Server room south partition (doorway around x = 13)
  { id: 'srv-s-1', x: 9.0, z: -2.2, width: 4.6, depth: 0.25, height: 3.2 },
  { id: 'srv-s-2', x: 17.4, z: -2.2, width: 4.8, depth: 0.25, height: 3.2 },

  // Engineering <-> Business Hub half-wall glass divider (doorway around z = 7.5)
  { id: 'eng-biz-1', x: 2.65, z: 3.8, width: 0.2, depth: 4.4, height: 1.6, glass: true },
  { id: 'eng-biz-2', x: 2.65, z: 11.4, width: 0.2, depth: 4.8, height: 1.6, glass: true },
];

export interface ObstacleFootprint {
  x: number;
  z: number;
  width: number;
  depth: number;
}

// Physical furniture footprints blocked in navigation grid
export const STATIC_OBSTACLES: ObstacleFootprint[] = [
  // Boardroom Conference Table
  { x: 1.4, z: -7.8, width: 4.4, depth: 2.2 },
  // Server Racks in Server Room
  { x: 10.5, z: -11.5, width: 1.4, depth: 1.2 },
  { x: 13.0, z: -11.5, width: 1.4, depth: 1.2 },
  { x: 15.5, z: -11.5, width: 1.4, depth: 1.2 },
  { x: 10.5, z: -6.5, width: 1.4, depth: 1.2 },
  { x: 15.5, z: -6.5, width: 1.4, depth: 1.2 },
  // Coffee counter & lounge sofa
  { x: 17.8, z: 4.0, width: 1.6, depth: 3.6 },
  { x: 16.5, z: 10.5, width: 2.4, depth: 1.4 },
  // Central Staircase & Panoramic Glass Elevator Core (Ground -> Rooftop)
  { x: 4.7, z: -0.7, width: 3.3, depth: 2.6 },
];

export const BOARDROOM_SEATS: Vec2[] = [
  { x: -0.2, z: -9.5 },
  { x: 1.4, z: -9.5 },
  { x: 3.0, z: -9.5 },
  { x: -0.2, z: -6.1 },
  { x: 1.4, z: -6.1 },
  { x: 3.0, z: -6.1 },
  { x: -1.4, z: -7.8 },
  { x: 4.2, z: -7.8 },
];

export const LOUNGE_SPOTS: Vec2[] = [
  { x: 15.5, z: 4.0 },
  { x: 15.5, z: 6.2 },
  { x: 16.5, z: 8.6 },
  { x: 14.8, z: 10.2 },
  { x: 18.0, z: 8.0 },
];

export const SERVER_CHECK_SPOTS: Vec2[] = [
  { x: 10.5, z: -9.5 },
  { x: 13.0, z: -9.5 },
  { x: 15.5, z: -9.5 },
  { x: 13.0, z: -6.5 },
];

export const CCTV_CAMERAS: CctvCameraPreset[] = [
  {
    id: 'cam-01',
    code: 'CAM-01',
    label: 'MAIN FLOOR OVERVIEW',
    zone: 'overview',
    position: { x: -32, y: 26, z: 30 },
    lookAt: { x: 0, y: 6.5, z: 0 },
    fov: 46,
  },
  {
    id: 'cam-02',
    code: 'CAM-02',
    label: 'EXEC SUITE & BOARDROOM',
    zone: 'executive_suite',
    position: { x: -18.5, y: 8.2, z: -1.5 },
    lookAt: { x: -5.5, y: 1.0, z: -8.5 },
    fov: 52,
  },
  {
    id: 'cam-03',
    code: 'CAM-03',
    label: 'ENGINEERING BULLPEN',
    zone: 'engineering_bullpen',
    position: { x: -18.8, y: 8.0, z: 13.2 },
    lookAt: { x: -6.5, y: 0.9, z: 6.5 },
    fov: 54,
  },
  {
    id: 'cam-04',
    code: 'CAM-04',
    label: 'BUSINESS, OPS & LOUNGE',
    zone: 'business_hub',
    position: { x: 19.2, y: 8.0, z: 13.2 },
    lookAt: { x: 9.0, y: 0.9, z: 6.2 },
    fov: 54,
  },
  {
    id: 'cam-05',
    code: 'CAM-05',
    label: 'DATA CENTER & BOARDROOM',
    zone: 'server_room',
    position: { x: 19.0, y: 7.5, z: -13.0 },
    lookAt: { x: 6.0, y: 1.0, z: -6.8 },
    fov: 52,
  },
  {
    id: 'cam-06',
    code: 'CAM-06',
    label: 'ROOFTOP & HELIPAD',
    zone: 'overview',
    position: { x: -23.5, y: 24.5, z: 18.5 },
    lookAt: { x: 0, y: 14.8, z: 0 },
    fov: 48,
  },
  {
    // Elevated exterior viewpoint at Floor-2 height, looking across the
    // south grounds toward the facade so outdoor agents stay in frame.
    id: 'cam-07',
    code: 'CAM-07',
    label: 'FLOOR 2 PERIMETER',
    zone: 'overview',
    position: { x: 17, y: 6.5, z: 25 },
    lookAt: { x: -4, y: 2.5, z: 6 },
    fov: 52,
  },
  {
    // Elevated exterior viewpoint at Floor-3 height, opposite corner.
    id: 'cam-08',
    code: 'CAM-08',
    label: 'FLOOR 3 PERIMETER',
    zone: 'overview',
    position: { x: -17, y: 10, z: 25 },
    lookAt: { x: 4, y: 2.5, z: 6 },
    fov: 52,
  },
];
